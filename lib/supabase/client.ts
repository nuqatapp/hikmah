'use client';
// The sign-in client for the browser. It uses the public key, which cannot read any game table.
import {createBrowserClient} from '@supabase/ssr';
import {authConfig} from './config';
// Creates the client.
export function browserAuth() {
  const config = authConfig();
  if (!config) throw new Error('Sign-in is not configured.');
  return createBrowserClient(config.url, config.key);
}
