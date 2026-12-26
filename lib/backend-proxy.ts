// The bridge between the website and the game backend. Only the website's server holds the private key, so the
// browser never talks to the backend directly.
import 'server-only';
import {backendToken,clientKey} from './request-guard';
import {siteIdentity} from './site-identity';
import {noteBackendVersion} from './monitoring/backend-version';
import {reportServerFailure} from './monitoring/server';

export type BackendResource='game' | 'avatar' | 'signup-consent' | 'signup-guard' | 'email-guard' | 'health-event';
// Checks the request came from our own pages, adds the key and the player's checked identity, sends it on, and
// passes the answer back. Any failure becomes one friendly "temporarily unavailable" message.
export async function proxyBackend(request: Request, resource: BackendResource, proof?:string) {
  let stage='configuration';
  try {
    const url = new URL(request.url);
    if (request.method === 'POST') {
      const origin = request.headers.get('origin');
      // Next.js can construct request.url with its internal listener hostname.
      // The HTTP Host represents the public host used by the browser.
      if (origin) {
        let allowed = false;
        try {
          const source = new URL(origin);
          allowed = ['http:', 'https:'].includes(source.protocol)
            && source.host === (request.headers.get('host') || url.host);
        } catch {}
        if (!allowed) return Response.json({error: 'Request origin is not allowed.'}, {status: 403});
      }
    }
    const base = process.env.HIKMAH_PREVIEW_BACKEND_URL || process.env.HIKMAH_BACKEND_URL;
    // The preview can use its own private credential without changing Production.
    const token=backendToken();
    if (!base || !token) throw new Error('The backend connection is not configured.');
    if(!/^[a-f0-9]{64}$/.test(token))throw Object.assign(new Error('The backend credential format is invalid.'),{name:'CredentialFormatError'});
    const target = new URL(base);
    target.search = url.search;
    target.searchParams.set('resource', resource);
    target.searchParams.set('method', request.method);
    const limit = resource === 'avatar' ? 5_300_000 : 40_000;
    if (Number(request.headers.get('content-length')) > limit) return Response.json({error: 'Request is too large.'}, {status: 413});
    const body = request.method === 'POST' ? await request.arrayBuffer() : undefined;
    if ((body?.byteLength || 0) > limit) return Response.json({error: 'Request is too large.'}, {status: 413});
    stage='identity';
    const actor = resource.startsWith('signup-')||resource==='email-guard'||resource==='health-event'?null:await siteIdentity();
    stage='upstream';
    const response = await fetch(target, {
      method: 'POST',
      headers: {
        'x-hikmah-server-token': token,
        'x-hikmah-client':clientKey(request,token),
        ...(resource==='signup-guard'&&proof&&{'x-hikmah-proof':proof}),
        // Keep SQL-heavy execution beside the project's Frankfurt database.
        // This removes the per-query transatlantic round trips from Netlify.
        'x-region': process.env.HIKMAH_BACKEND_REGION || 'eu-central-1',
        ...(actor&&{'x-hikmah-actor':encodeURIComponent(JSON.stringify(actor))}),
        'content-type': request.headers.get('content-type') || 'application/json',
      },
      body,
      signal: AbortSignal.timeout(25_000),
    });
    const headers = new Headers({
      'Content-Type': response.headers.get('content-type') || 'application/json',
      'Cache-Control': resource === 'avatar' && request.method === 'GET' && response.ok ? 'private, max-age=86400' : 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    const retry=response.headers.get('retry-after');
    if(retry)headers.set('Retry-After',retry);
    const version=response.headers.get('x-hikmah-backend-version');
    if(version)headers.set('X-Hikmah-Backend-Version',version);
    noteBackendVersion(version);
    if(!response.ok)headers.set('X-Hikmah-Error-Stage','backend');
    // A crashed or timed-out function cannot report itself, so the proxy does.
    if(response.status>=500)await reportServerFailure(new Error('Game backend responded with a server error'),{tags:{stage:'backend',resource,upstream_status:String(response.status)},fingerprint:['backend-status',resource,String(response.status)]});
    return new Response(response.body, {status: response.status, headers});
  } catch(error) {
    // Stage and error class only: never log credentials, headers, player data or bodies.
    console.error('Hikmah proxy failure',{stage,errorClass:error instanceof Error?error.name:'unknown'});
    await reportServerFailure(error,{tags:{stage,resource},fingerprint:['proxy-failure',stage,error instanceof Error?error.name:'unknown']});
    const cause=(error as {cause?:{code?:unknown}})?.cause?.code;
    const headers=new Headers({'X-Hikmah-Error-Stage':stage,'X-Hikmah-Error-Type':error instanceof Error?error.name:'unknown'});
    if(typeof cause==='string'&&/^[A-Z_]{1,60}$/.test(cause))headers.set('X-Hikmah-Error-Code',cause);
    return Response.json({error: 'The game service is temporarily unavailable. Please try again.'}, {status: 503,headers});
  }
}
