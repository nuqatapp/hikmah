// GET /auth/callback: where Google sign-in and older email links return to with a one-time code.
import {serverAuth} from '@/lib/supabase/server';
import {safeNext} from '@/lib/supabase/config';
import {cookies} from 'next/headers';
import {recoveryCookie,recoveryCookieOptions,recoveryWindowSeconds} from '@/lib/supabase/email-token';
import {noteAuthFailure} from '@/lib/monitoring/health';
import {emailChangeDestination,emailChangeReturn} from '@/lib/supabase/email-change';
// Swaps the code for a signed-in session, then sends the player to the page they came from.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const client = await serverAuth();
  const emailChange = safeNext(url.searchParams.get('next')) === emailChangeReturn;
  const leave = (Location: string) => new Response(null, {status: 303, headers: {Location, 'Cache-Control': 'no-store'}});
  if (code && client) {
    const {data, error} = await client.auth.exchangeCodeForSession(code);
    if (!error) {
      // A code is issued for an email-change link only once the change is complete.
      if (emailChange) return leave(emailChangeDestination('changed', true));
      const next = safeNext(url.searchParams.get('next'));
      // A reset link that returns through this callback opens the reset page for a short time.
      if (next === '/reset-password' && data.user?.id) (await cookies()).set(recoveryCookie, data.user.id, {...recoveryCookieOptions, maxAge: recoveryWindowSeconds});
      return new Response(null, {status: 303, headers: {Location: next, 'Cache-Control': 'no-store'}});
    }
  }
  // An email-change link opened in another browser, or the first of two confirmations, has no usable
  // code here. It is not a failed sign-in: say what happened instead of showing a sign-in error.
  if (emailChange) {
    const signedIn = !!(client && (await client.auth.getUser()).data.user);
    return leave(emailChangeDestination(url.searchParams.has('error') || url.searchParams.has('error_code') ? 'expired' : 'opened', signedIn));
  }
  // Already signed in: a code that no longer works was most likely used a moment ago
  // (a host can carry it over to the next page). Go on to the page instead of
  // showing a sign-in error, which would bounce a signed-in visitor between pages.
  if (code && client && (await client.auth.getUser()).data.user) return leave(safeNext(url.searchParams.get('next')));
  // A request without a code is a stray visit, not a failed sign-in.
  if (code) await noteAuthFailure('callback_failed',url.origin);
  return new Response(null, {status: 303, headers: {Location: '/login?error=callback', 'Cache-Control': 'no-store'}});
}
