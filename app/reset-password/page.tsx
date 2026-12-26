// Page /reset-password: choose a new password after opening the link in the reset email.
import {redirect} from 'next/navigation';
import {cookies} from 'next/headers';
import {getCurrentUser} from '@/lib/auth';
import {recoveryCookie} from '@/lib/supabase/email-token';
import {AuthForm} from '@/components/hikmah/auth-form';
export const dynamic = 'force-dynamic';
export default async function ResetPasswordPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login?error=callback');
  // Only someone who just opened a reset link for this account may choose a new password here.
  // Anyone else who is signed in changes it in Settings, where the current password is required.
  if ((await cookies()).get(recoveryCookie)?.value !== user.authUserId) redirect('/settings#account');
  return <AuthForm configured google={false} next="/" reset />;
}
