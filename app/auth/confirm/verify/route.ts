// POST /auth/confirm/verify: does the confirming for the page above it.
import {serverAuth} from '@/lib/supabase/server';
import {cookies} from 'next/headers';
import {createClient} from '@supabase/supabase-js';
import {authConfig,safeNext} from '@/lib/supabase/config';
import {noteAuthFailure} from '@/lib/monitoring/health';
import {emailChangeDestination} from '@/lib/supabase/email-change';
import {readSignupMarker,recoveryCookie,recoveryCookieOptions,recoveryWindowSeconds,signupBrowserCookie,validEmailTokenHash} from '@/lib/supabase/email-token';

// Checks the request came from this site, asks Supabase to accept the email token, then signs the player in
// (sign-up), opens the reset page (password reset) or reports the result (email change).
export async function POST(request:Request) {
  const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer'};
  const fail=()=>new Response(null,{status:303,headers:{...headers,Location:'/login?error=callback'}});
  const host=request.headers.get('host')||new URL(request.url).host;
  try {
    const origin=request.headers.get('origin');
    if(!origin||new URL(origin).host!==host)return new Response('Forbidden',{status:403,headers});
  }catch{return new Response('Forbidden',{status:403,headers})}
  if(!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))return fail();
  if(Number(request.headers.get('content-length'))>4096)return new Response('Request too large',{status:413,headers});
  try {
    const body=await request.text();
    if(body.length>4096)return new Response('Request too large',{status:413,headers});
    const form=new URLSearchParams(body),token=form.get('token_hash')||'',type=form.get('type');
    if(!validEmailTokenHash(token)||(type!=='email'&&type!=='recovery'&&type!=='email_change'))return fail();
    const client=await serverAuth();
    if(!client)return fail();
    if(type==='email_change'){
      // Confirm in an isolated client: an email-change link confirms the change in any browser
      // and never signs this browser in or replaces the session it already has.
      const config=authConfig();
      if(!config)return fail();
      const verifier=createClient(config.url,config.key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
      const {data,error}=await verifier.auth.verifyOtp({token_hash:token,type});
      const current=(await client.auth.getUser()).data.user;
      // Someone else is signed in here: the change is done, but its result is not theirs to see.
      if(!error&&current&&data.session&&data.user?.id!==current.id)return new Response(null,{status:303,headers:{...headers,Location:'/'}});
      // Supabase answers the first of two required confirmations without a session.
      const state=error?'expired':data.session?'changed':'pending';
      return new Response(null,{status:303,headers:{...headers,Location:emailChangeDestination(state,!!current)}});
    }
    const jar=await cookies();
    const marker=readSignupMarker(jar.get(signupBrowserCookie)?.value);
    let verifiedUserId:string|undefined;
    if(form.get('automatic')==='1'){
      const expected=marker?.userId;
      const config=authConfig();
      if(type!=='email'||!config)return fail();
      // Automatic confirmation must never replace a session. Without the marker of a
      // signup in this browser it is allowed only when nobody is signed in here.
      if(!expected&&(await client.auth.getUser()).data.user)return fail();
      // Verify in an isolated client. A token for a different account must
      // never replace this browser's session during automatic confirmation.
      const verifier=createClient(config.url,config.key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
      const {data,error}=await verifier.auth.verifyOtp({token_hash:token,type});
      if(error||!data.session||!data.user||(expected&&data.user.id!==expected)){await noteAuthFailure('confirm_failed',new URL(request.url).origin);return fail()}
      const {error:sessionError}=await client.auth.setSession(data.session);
      if(sessionError)return fail();
      verifiedUserId=data.user.id;
    }else{
      const {data,error}=await client.auth.verifyOtp({token_hash:token,type});
      if(error){await noteAuthFailure('confirm_failed',new URL(request.url).origin);return fail()}
      verifiedUserId=data.user?.id;
    }
    if(type==='email'&&jar.has(signupBrowserCookie))jar.set(signupBrowserCookie,'',{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax',path:'/',maxAge:0});
    if(type==='recovery'){
      if(!verifiedUserId)return fail();
      jar.set(recoveryCookie,verifiedUserId,{...recoveryCookieOptions,maxAge:recoveryWindowSeconds});
    }
    const next=marker&&verifiedUserId===marker.userId?safeNext(marker.next):'/';
    return new Response(null,{status:303,headers:{...headers,Location:type==='recovery'?'/reset-password':next}});
  }catch{return fail()}
}
