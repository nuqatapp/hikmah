'use client';
// The link behind every "Sign up" and "Sign in" button. It remembers the page the player was on.
import Link from 'next/link';
import {usePathname,useRouter,useSearchParams} from 'next/navigation';
import type {ComponentProps} from 'react';
// Opens the sign-in page, or the sign-up form with `signup`, and returns the player to this page afterwards.
export function SignInLink({signup=false,...props}:Omit<ComponentProps<'a'>,'href'>&{signup?:boolean}){
  const router=useRouter();
  const path=usePathname();
  const search=useSearchParams().toString();
  const next=path+(search?'?'+search:'');
  const page='/login?'+(signup?'mode=signup&':'')+'next=';
  return <Link {...props} target={undefined} href={page+encodeURIComponent(next)} onNavigate={event=>{
    if(!location.hash)return;
    event.preventDefault();
    router.push(page+encodeURIComponent(location.pathname+location.search+location.hash));
  }}/>;
}
