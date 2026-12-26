'use client';
// Shown when a page crashes while it is open: "Something went wrong" with a Try again button.
import * as Sentry from '@sentry/nextjs';
import {useEffect} from 'react';
import {StatusPage} from '@/components/hikmah/status-page';
export default function ErrorPage({error,reset}:{error:unknown;reset:()=>void}){
  // Rendering errors caught by this boundary never reach the global handlers.
  useEffect(()=>{Sentry.captureException(error)},[error]);
  return <StatusPage retry={reset}/>;
}
