// The sign-in client for the website's server. It reads the login from the visitor's cookies.
import 'server-only';
import {createServerClient} from '@supabase/ssr';
import {cookies} from 'next/headers';
import {authConfig} from './config';
// Creates the client, or null when sign-in is not set up.
export async function serverAuth() {
  const config = authConfig();
  if (!config) return null;
  const jar = await cookies();
  return createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll(values) {
        try { for (const {name, value, options} of values) jar.set(name, value, options); }
        catch { /* Server Component cookies are refreshed by proxy.ts. */ }
      },
    },
  });
}
