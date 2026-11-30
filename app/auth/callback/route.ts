import {serverAuth} from '@/lib/supabase/server';
import {safeNext} from '@/lib/supabase/config';
import {cookies} from 'next/headers';
import {recoveryCookie,recoveryCookieOptions,recoveryWindowSeconds} from '@/lib/supabase/email-token';
import {noteAuthFailure} from '@/lib/monitoring/health';
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const client = await serverAuth();
  if (code && client) {
    const {data, error} = await client.auth.exchangeCodeForSession(code);
    if (!error) {
      const next = safeNext(url.searchParams.get('next'));
      // A reset link that returns through this callback opens the reset page for a short time.
      if (next === '/reset-password' && data.user?.id) (await cookies()).set(recoveryCookie, data.user.id, {...recoveryCookieOptions, maxAge: recoveryWindowSeconds});
      return new Response(null, {status: 303, headers: {Location: next, 'Cache-Control': 'no-store'}});
    }
  }
  // A request without a code is a stray visit, not a failed sign-in.
  if (code) await noteAuthFailure('callback_failed',url.origin);
  return new Response(null, {status: 303, headers: {Location: '/login?error=callback', 'Cache-Control': 'no-store'}});
}
