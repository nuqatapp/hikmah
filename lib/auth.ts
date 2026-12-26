// Who is signed in? Every server page and route asks here, so the answer is the same everywhere.
import 'server-only';
import {cache} from 'react';
import {serverAuth} from './supabase/server';

export type CurrentUser = {
  userId: string;
  authUserId: string;
  displayName: string;
  email: string;
  fullName: string | null;
  /** A sign-in provider's name for the person (for example Google). Shown only as a suggestion the player confirms; never public by itself. */
  suggestedName: string | null;
};

// Auth verifies the session; editable metadata is display text, never authority.
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const client = await serverAuth();
  if (!client) return null;
  const {data: {user}, error} = await client.auth.getUser();
  if (error || !user || user.is_anonymous || !user.email_confirmed_at) return null;
  // Hikmah's own email sign-up stores the nickname the player chose. Other providers, such as Google,
  // store the person's real name. That name is only offered as a suggestion on the first-visit step,
  // where the player keeps or changes it, so it never becomes a public nickname without their say.
  const provider = String(user.app_metadata?.provider || 'email');
  const fromProvider = String(user.user_metadata?.full_name || user.user_metadata?.name || '').trim().slice(0,40);
  const name = (provider === 'email' && fromProvider) || 'Player';
  return {userId: 'sb_' + user.id, authUserId: user.id, displayName: name, fullName: name, email: user.email || '', suggestedName: provider === 'email' ? null : fromProvider || null};
});
