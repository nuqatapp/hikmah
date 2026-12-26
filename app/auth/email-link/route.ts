// POST /auth/email-link: sends a confirmation email again, or a password-reset email.
import {proxyBackend} from '@/lib/backend-proxy';
import {backendToken,keyedDigest} from '@/lib/request-guard';
import {serverAuth} from '@/lib/supabase/server';
import {safeNext} from '@/lib/supabase/config';

// Sends the two emails a visitor can request again and again: the signup
// confirmation and the password reset. Both pass a per-visitor and
// per-address limit first, so the form cannot be used to flood an inbox.
const headers={'Cache-Control':'no-store'};
// A JSON answer that is never cached.
const reply=(body:object,status=200)=>Response.json(body,{status,headers});
// The answer when a visitor or an address has asked for too many emails.
const limited=()=>reply({code:'over_email_send_rate_limit',error:'Email requests are temporarily limited. Try again later.'},429);

// Checks the request, applies the email limits, then asks Supabase to send the email.
export async function POST(request:Request) {
  const origin=request.headers.get('origin');
  const host=request.headers.get('host')||new URL(request.url).host;
  try {
    const source=new URL(origin||'');
    if(!['http:','https:'].includes(source.protocol)||source.host!==host)return reply({error:'Forbidden'},403);
  } catch {return reply({error:'Forbidden'},403)}
  if(!request.headers.get('content-type')?.startsWith('application/json'))return reply({error:'Invalid request.'},400);
  if(Number(request.headers.get('content-length'))>4096)return reply({error:'Request too large.'},413);
  let input;
  try {
    const body=await request.text();
    if(body.length>4096)return reply({error:'Request too large.'},413);
    input=JSON.parse(body);
  } catch {return reply({error:'Invalid request.'},400)}
  const kind=input?.kind,email=typeof input?.email==='string'?input.email.trim():'';
  if((kind!=='resend'&&kind!=='reset')||!email||email.length>254)return reply({error:'Invalid request.'},400);
  const token=backendToken();
  if(token){
    // The backend counts a keyed digest; it never receives the address itself.
    const guard=await proxyBackend(new Request(request.url,{method:'POST',headers:{'x-nf-client-connection-ip':request.headers.get('x-nf-client-connection-ip')||'','content-type':'application/json'},
      body:JSON.stringify({address:keyedDigest(token,'email-limit',email.toLowerCase())})}),'email-guard');
    if(guard.status===429)return limited();
    // Any other answer (a backend release without this guard, or an outage) must not
    // block account recovery. The email provider's own sending limits still apply.
  }
  const client=await serverAuth();
  if(!client)return reply({code:'network',error:'Email is temporarily unavailable.'},503);
  const callback=new URL('/auth/callback',origin!);
  callback.searchParams.set('next',kind==='reset'?'/reset-password':safeNext(typeof input.next==='string'?input.next:null));
  const {error}=kind==='reset'
    ?await client.auth.resetPasswordForEmail(email,{redirectTo:callback.toString()})
    :await client.auth.resend({type:'signup',email,options:{emailRedirectTo:callback.toString()}});
  if(error){
    if(error.code==='over_email_send_rate_limit'||error.code==='over_request_rate_limit')return limited();
    return reply({code:typeof error.code==='string'?error.code:'network',error:'The email could not be sent.'},502);
  }
  // The same answer whether or not the address has an account.
  return reply({ok:true});
}
