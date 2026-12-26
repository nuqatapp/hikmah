// One place for Hikmah's password rule. Change it here and every form, hint,
// error message and the signup route follow.
//
// The rule must match Supabase Authentication > Sign In / Providers > Email:
//   Minimum password length: 8
//   Password requirements: "Letters and digits"
// Supabase is the real gatekeeper. This copy only lets the app explain the rule
// clearly before Supabase rejects a password. If the two ever differ, players
// see a wrong message, so change both together.
//
// Supabase counts only English (Latin) letters A to Z and digits 0 to 9 for
// "Letters and digits", so an Arabic-only password is refused. The message says so.

export const PASSWORD_MIN=8;
export const PASSWORD_MAX=128;

export type PasswordProblem='too_short'|'too_long'|'weak_password';

/** Returns what is wrong with a new password, or null when it meets the rule. */
export function passwordProblem(password:string):PasswordProblem|null {
  if(password.length<PASSWORD_MIN)return 'too_short';
  if(password.length>PASSWORD_MAX)return 'too_long';
  if(!/[A-Za-z]/.test(password)||!/[0-9]/.test(password))return 'weak_password';
  return null;
}

/** The rule in both languages, for hints under password fields and for errors. */
export const PASSWORD_RULE_TEXT:[string,string]=[
  `At least ${PASSWORD_MIN} characters, with at least one English letter and one number.`,
  `${PASSWORD_MIN} أحرف على الأقل، وتتضمن حرفًا إنجليزيًا واحدًا ورقمًا واحدًا على الأقل.`,
];
