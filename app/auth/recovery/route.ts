// POST /auth/recovery: closes the password-reset window after the new password is saved.
import {cookies} from 'next/headers';
import {recoveryCookie,recoveryCookieOptions} from '@/lib/supabase/email-token';
// Called once the new password is saved: the reset page closes again straight away.
export async function POST(request: Request) {
  const origin = request.headers.get('origin');
  const host = request.headers.get('host') || new URL(request.url).host;
  try {
    if (!origin || new URL(origin).host !== host) return new Response('Forbidden', {status: 403});
  } catch { return new Response('Forbidden', {status: 403}); }
  (await cookies()).set(recoveryCookie, '', {...recoveryCookieOptions, maxAge: 0});
  return new Response(null, {status: 204, headers: {'Cache-Control': 'no-store'}});
}
