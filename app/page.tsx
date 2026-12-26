// Page /: the home page. The screen is components/hikmah/home.tsx.
import Hikmah from '@/app/hikmah';
import {getCurrentUser} from '@/lib/auth';
import {redirect} from 'next/navigation';
import {safeNext} from '@/lib/supabase/config';
export const dynamic='force-dynamic';
// Some email links land here instead of on /auth/callback, so those are sent on first.
export default async function Page({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const params=await searchParams;
 // Some hosts copy the old query onto a redirect to "/", so a signed-in visitor
 // can arrive with a used code or an old error. That is a leftover, not a new
 // sign-in: show the home page and let the page tidy the address bar.
 // Sending it on again would run the same code twice and loop between pages.
 const user=await getCurrentUser();
 if(!user){
  // Some provider email templates return to Site URL rather than the callback.
  // Keep the same PKCE exchange and safe redirect validation for those links.
  if(typeof params.code==='string'&&params.code){
   const next=typeof params.next==='string'?safeNext(params.next):'/';
   redirect('/auth/callback?'+new URLSearchParams({code:params.code,next}));
  }
  if(typeof params.error==='string')redirect('/login?error=callback');
 }
 return <Hikmah view='home' signedInitially={!!user}/>;
}
