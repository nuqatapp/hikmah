// Page /auth/confirm: opened from the links in Hikmah's emails (confirm sign-up, reset password, change email).
import type {Metadata} from 'next';
import {EmailConfirmation} from '@/components/hikmah/email-confirmation';
import {cookies,headers} from 'next/headers';
import {getCurrentUser} from '@/lib/auth';
import {signupBrowserCookie,validEmailTokenHash} from '@/lib/supabase/email-token';

export const dynamic = 'force-dynamic';
// Native POST forms need their Origin for CSRF checks. strict-origin omits the
// entire path/query (including the token) without turning that Origin into null.
export const metadata: Metadata = {title:'Confirm email | Hikmah',referrer:'strict-origin',robots:{index:false,follow:false}};

// Shows a confirm button, or confirms by itself when that is safe. The form posts to ./verify/route.ts.
export default async function ConfirmEmail({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const params=await searchParams;
  const token=validEmailTokenHash(params.token_hash)?params.token_hash:'';
  const type=params.type==='email'||params.type==='recovery'||params.type==='email_change'?params.type:'';
  // Sign in straight from the email link when a person opened it: an email
  // scanner's fetch carries no user gesture and never runs the page script.
  // It must not replace another account's session, so it needs either the
  // HttpOnly marker of a signup in this browser or a browser with nobody signed in.
  const automatic=type==='email'&&!!token&&(await headers()).get('sec-fetch-user')==='?1'
    &&((await cookies()).has(signupBrowserCookie)||!(await getCurrentUser()));
  return <EmailConfirmation token={token} type={type} automatic={automatic}/>;
}
