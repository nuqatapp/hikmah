// Helpers for the links in our emails, and for the short-lived cookies around sign-up and password reset.

// Whether a token from an email link has the right shape.
export function validEmailTokenHash(value:unknown):value is string {
  // Supabase can prefix hashes with pkce_. Keep the opaque value unchanged;
  // Supabase, rather than this shape check, verifies authenticity and expiry.
  return typeof value==='string'&&/^[A-Za-z0-9_-]{32,256}$/.test(value);
}

// Reads the cookie that remembers who signed up in this browser and where they wanted to go. An older and
// a newer form are both understood.
export function readSignupMarker(value:string|undefined):{userId:string;next:string|null}|null{
  if(!value)return null;
  if(/^[a-f0-9-]{36}$/i.test(value))return {userId:value,next:null};
  try{
    const parsed=JSON.parse(value);
    if(typeof parsed?.userId==='string'&&typeof parsed.next==='string')return parsed;
  }catch{}
  return null;
}

export const signupBrowserCookie=process.env.NODE_ENV==='production'?'__Host-hikmah_signup':'hikmah_signup';

// Set when a password-reset link is opened. The reset page needs it, so being
// signed in is not enough to choose a new password without the current one.
export const recoveryCookie=process.env.NODE_ENV==='production'?'__Host-hikmah_recovery':'hikmah_recovery';
export const recoveryWindowSeconds=900;
export const recoveryCookieOptions={httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax' as const,path:'/'};
