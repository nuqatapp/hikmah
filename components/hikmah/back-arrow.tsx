'use client';
// The back arrow, in two forms: only the icon, and a round button.
import Link from 'next/link';
import {ArrowLeft} from 'lucide-react';

// One back arrow for the whole site, so every page leaves the same way.
// It sits at the start of the line and points back: left in English, right in Arabic.
// app/playful.css already mirrors arrow icons on right-to-left pages, so the left arrow
// is drawn pointing right in Arabic. `arabic` is kept so callers state the page language.
export function BackIcon({size=20}:{arabic?:boolean;size?:number}) {
  return <ArrowLeft size={size} aria-hidden="true"/>;
}

// A round arrow button for pages without the main menu (sign in, legal pages, email links).
export function BackArrow({href,arabic,label}:{href:string;arabic:boolean;label:string}) {
  return <Link href={href} className="icon-btn auth-back" aria-label={label} title={label}><BackIcon arabic={arabic}/></Link>;
}
