// The front door of the game backend. It runs inside Supabase as an Edge Function, next to the database.
//
// Order of work for each request: check the site's private key, handle the few system requests (sign-up limits,
// email limits, daily clean-up), work out who the player is, apply limits, then hand over to backend/game-route.ts
// or backend/avatar-route.ts inside one database transaction.
//
// This is the source. `pnpm run build:backend` packs it into supabase/functions/hikmah-api/index.js. Never edit
// that built file by hand.
import {createHash} from 'node:crypto';
import {run,nameTaken} from '../lib/game/service';
import {reserveRequest,codeMissesExceeded,recordCodeMiss} from './request-guard';
import {env} from 'node:process';
import {createConnection, withDatabase} from '../db/raw';
import {actorContext, type Actor} from '../lib/game/actor';
import {recordAccountConsent} from '../lib/game/privacy';
import {GameError} from '../lib/game/service';
import {NextRequest} from './http';
import * as game from './game-route';
import * as avatar from './avatar-route';
import {finishErasure,runPrivacyMaintenance} from './privacy-jobs';
import {recordFailure,siteAuthReasons,type RequestMeta} from './health';
import {reportBackendFailure} from './monitoring';
import {BACKEND_VERSION} from './version';

export {BACKEND_VERSION};

// True when the player details sent by the site have exactly the shape we expect: a guest id, or an account id
// that matches its Supabase login.
function validActor(value: any): value is Actor {
  return value && typeof value.id === 'string' && value.id.length > 0 && value.id.length <= 200 &&
    typeof value.name === 'string' && value.name.length <= 200 && typeof value.signed === 'boolean' &&
    (value.signed ? !value.id.startsWith('g_') : /^g_[a-f0-9-]{36}$/.test(value.id)) &&
    (value.authUserId === undefined || (value.signed && typeof value.authUserId === 'string' &&
      /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value.authUserId) && value.id === 'sb_' + value.authUserId));
}

// Every response carries the release, including errors, so each caller can
// tag its own error reports and the Health tab can detect a stale deployment.
export async function handleBackend(request: Request): Promise<Response> {
  const meta:RequestMeta={resource:'',action:''};
  const response=await route(request,meta);
  // Only requests that passed the server credential check are counted.
  if(meta.sql&&response.status>=400)await recordFailure(meta.sql,meta,response.status);
  try{response.headers.set('X-Hikmah-Backend-Version',BACKEND_VERSION);return response}
  catch{const headers=new Headers(response.headers);headers.set('X-Hikmah-Backend-Version',BACKEND_VERSION);return new Response(response.body,{status:response.status,headers})}
}

// Does the work for one request. handleBackend above adds the release label and counts failures.
async function route(request: Request, meta: RequestMeta): Promise<Response> {
  if (request.method !== 'POST') return Response.json({error: 'Method not allowed.'}, {status: 405});
  const token = request.headers.get('x-hikmah-server-token');
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return Response.json({error: 'Unauthorized.'}, {status: 401});
  const sql = createConnection();
  try {
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))), b => b.toString(16).padStart(2, '0')).join('');
    // This hash is provisioned privately, never embedded in published source.
    const accepted = await sql`SELECT 1 FROM hikmah.server_credentials WHERE token_hash = ${hash} AND revoked_at IS NULL`;
    if (!accepted.length) return Response.json({error: 'Unauthorized.'}, {status: 401});
    const url = new URL(request.url);
    const resource = url.searchParams.get('resource');
    const method = url.searchParams.get('method');
    meta.sql=sql;meta.resource=resource||'';meta.action=url.searchParams.get('action')||'';
    // Trusted site routes report sign-in failures they handle themselves, by fixed reason only.
    if(resource==='health-event'&&method==='POST'){
      const {reason}=await request.json().catch(()=>({}));
      if(!siteAuthReasons.includes(reason))return Response.json({error:'Invalid request.'},{status:400});
      await recordFailure(sql,{resource:'site',action:reason,kind:'auth'},0);
      meta.sql=undefined;
      return Response.json({ok:true});
    }
    if(resource==='maintenance'&&method==='POST')return Response.json(await runPrivacyMaintenance(sql));
    if(resource==='signup-guard'&&method==='POST'){
      const {email,name}=await request.json();
      if(typeof email!=='string'||email.length>254)return Response.json({error:'Invalid email.'},{status:400});
      return withDatabase(sql,async()=>{
        // Checked before the hourly signup slot is used, so choosing another nickname costs nothing.
        if(typeof name==='string'&&name.trim()&&await nameTaken(name.trim()))return Response.json({code:'name_taken',error:'Display name already used.'},{status:409});
        const blocked=await reserveRequest('signup',request.headers.get('x-hikmah-client'),request.headers.get('x-hikmah-proof'));
        if(blocked)return blocked;
        const ticket=crypto.randomUUID();
        const digest=createHash('sha256').update(email.trim().toLowerCase()+':'+ticket).digest('hex');
        await run('INSERT INTO site_settings(key,value) VALUES(?,?)','admit:'+digest,String(Date.now()+300_000));
        return Response.json({ticket});
      });
    }
    // Caps confirmation and password-reset emails per visitor and per recipient.
    if(resource==='email-guard'&&method==='POST'){
      const {address}=await request.json();
      return withDatabase(sql,async()=>await reserveRequest('email',request.headers.get('x-hikmah-client'))
        ||await reserveRequest('address',typeof address==='string'?address:null)||Response.json({ok:true}));
    }
    // Called only by the trusted site signup handler, never by the game API.
    if(resource==='signup-consent'&&method==='POST'){
      const body=await request.text();
      if(body.length>4096)return Response.json({error:'Request too large.'},{status:413});
      let payload;
      try{payload=JSON.parse(body)}catch{return Response.json({error:'Invalid request.'},{status:400})}
      if(typeof payload?.authUserId!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(payload.authUserId))
        return Response.json({error:'Invalid identity.'},{status:400});
      try{await withDatabase(sql,()=>recordAccountConsent(payload.authUserId,payload.consent,'signup_attestation'))}
      catch(error){if(error instanceof GameError)return Response.json({error:error.message},{status:error.status});throw error}
      return Response.json({ok:true});
    }
    if (!['game', 'avatar'].includes(resource || '') || !['GET', 'POST'].includes(method || '')) return Response.json({error: 'Unknown request.'}, {status: 404});
    const body = method === 'POST' ? await request.arrayBuffer() : undefined;
    const limit = resource === 'avatar' ? 5_300_000 : 40_000;
    if ((body?.byteLength || 0) > limit) return Response.json({error: 'Request is too large.'}, {status: 413});
    let operation='';let confirmation:unknown;
    if(resource==='game'&&body){try{const payload=JSON.parse(new TextDecoder().decode(body));operation=payload.action;confirmation=payload.confirm}catch{return Response.json({error:'Invalid request.'},{status:400})}}
    if(resource==='avatar')meta.action=method!.toLowerCase();
    else if(typeof operation==='string'&&operation)meta.action=operation;
    if(operation==='create'){
      const blocked=await withDatabase(sql,()=>reserveRequest('create',request.headers.get('x-hikmah-client')));
      if(blocked)return blocked;
    }
    const actorHeader = request.headers.get('x-hikmah-actor');
    let actor: Actor;
    try { actor = JSON.parse(decodeURIComponent(actorHeader || '')); }
    catch { meta.kind='auth'; return Response.json({error: 'Invalid identity.'}, {status: 400}); }
    if (!validActor(actor)) { meta.kind='auth'; return Response.json({error: 'Invalid identity.'}, {status: 400}); }
    if (actor.authUserId) {
      // Explicit links preserve legacy wallets. Never link by display name.
      const [linked] = await sql`SELECT (SELECT id FROM hikmah.profiles WHERE auth_user_id=${actor.authUserId}) AS profile_id,(SELECT status FROM hikmah.account_erasure_jobs WHERE auth_user_id=${actor.authUserId}) AS erasure_status`;
      if(linked?.erasure_status){
        if(operation==='delete'&&confirmation==='DELETE'){
          const completed=await finishErasure(sql,actor.authUserId);
          return Response.json({erasureRequested:true,completed},{status:completed?200:202});
        }
        return Response.json({error:'Account erasure has been requested. Sign out; contact support if you need help.'},{status:403});
      }
      if (linked?.profile_id) actor.id = linked.profile_id;
    }
    // Joining by code and previewing an invitation are how a room code could be guessed, so wrong codes are
    // counted per player and refused past an hourly ceiling. The key is a digest of the account, never the id itself.
    const lookup=resource==='game'&&(operation==='join'||(method==='GET'&&url.searchParams.get('action')==='invite'));
    const seeker=lookup?createHash('sha256').update('code-miss\0'+actor.id).digest('hex'):'';
    if(lookup){const blocked=await withDatabase(sql,()=>codeMissesExceeded(seeker));if(blocked)return blocked;}
    url.searchParams.delete('resource'); url.searchParams.delete('method');
    const handler = (resource === 'game' ? game : avatar)[method as 'GET' | 'POST'];
    const response=await actorContext.run(actor, () => withDatabase(sql, () => {
      const headers = new Headers();
      if (body) {
        headers.set('content-type', request.headers.get('content-type') || 'application/json');
        headers.set('content-length', String(body.byteLength));
      }
      return handler(new NextRequest(url, {method: method!, headers, body}));
    }));
    if(lookup&&response.status===404)await withDatabase(sql,()=>recordCodeMiss(seeker));
    if(operation==='delete'&&response.ok&&actor.authUserId){
      const completed=await finishErasure(sql,actor.authUserId);
      return Response.json({erasureRequested:true,completed},{status:completed?200:202});
    }
    return response;
  } catch (error: any) {
    // Do not log parameter values, tokens, or player answers.
    console.error('Hikmah backend failure', {code: error?.code || 'backend_error', message: error?.message});
    // The report is scrubbed and tagged with fixed vocabulary only.
    await reportBackendFailure(error,{resource:meta.resource,action:meta.action,code:typeof error?.code==='string'&&/^[A-Za-z0-9_]{1,40}$/.test(error.code)?error.code:undefined});
    return Response.json({error: 'The game service is unavailable. Your last saved progress is safe. Try again.'}, {status: 503});
  }
}

// esbuild leaves this runtime entrypoint available to Supabase Edge Functions.
declare const Deno: {serve: (handler: (request: Request) => Promise<Response>) => void};
if (typeof Deno !== 'undefined' && env.SUPABASE_URL) Deno.serve(handleBackend);
