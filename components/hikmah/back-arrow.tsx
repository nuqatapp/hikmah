'use client';
import Link from 'next/link';
import {ArrowLeft,ArrowRight} from 'lucide-react';

// One back arrow for the whole site, so every page leaves the same way.
// It sits at the start of the line and points back: left in English, right in Arabic.
export function BackIcon({arabic,size=20}:{arabic:boolean;size?:number}) {
  return arabic?<ArrowRight size={size} aria-hidden="true"/>:<ArrowLeft size={size} aria-hidden="true"/>;
}

// A round arrow button for pages without the main menu (sign in, legal pages, email links).
export function BackArrow({href,arabic,label}:{href:string;arabic:boolean;label:string}) {
  return <Link href={href} className="icon-btn auth-back" aria-label={label} title={label}><BackIcon arabic={arabic}/></Link>;
}
