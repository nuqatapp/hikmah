// Outcome of an email-change confirmation link, carried in the address as ?email=<state>.
// changed: the new email is active. pending: one of two confirmations is done.
// opened: the link was used but this browser cannot tell the result. expired: the link no longer works.
export type EmailChangeState='changed'|'pending'|'opened'|'expired';
type Translate=(en:string,ar:string)=>string;

// Where the hosted Supabase email-change link returns: the PKCE callback, marked through `next`.
export const emailChangeReturn='/settings?email=check';

// The state from the address, or null when it is not one we know.
export function emailChangeState(value:unknown):EmailChangeState|null {
  return value==='changed'||value==='pending'||value==='opened'||value==='expired'?value:null;
}

// Signed-in browsers see the result in Settings; anyone else is asked to sign in first.
export function emailChangeDestination(state:EmailChangeState,signedIn:boolean) {
  return signedIn?'/settings?email='+state+'#account':'/login?'+new URLSearchParams({next:'/settings#account',email:state});
}

// The words for each state, in the current language.
export function emailChangeText(state:EmailChangeState,t:Translate,signedIn:boolean) {
  if(state==='changed')return signedIn?t('Your email has been changed.','تم تغيير بريدك الإلكتروني.'):t('Your email has been changed. Sign in with your new email.','تم تغيير بريدك الإلكتروني. سجّل الدخول ببريدك الجديد.');
  if(state==='pending')return t('First confirmation done. Open the link sent to your other email address to finish the change.','تم التأكيد الأول. افتح الرابط المرسل إلى عنوان بريدك الآخر لإكمال التغيير.');
  if(state==='expired')return t('This confirmation link is invalid or has expired. Request the email change again from Settings.','رابط التأكيد غير صالح أو انتهت صلاحيته. اطلب تغيير البريد مجددًا من الإعدادات.');
  return signedIn?t('Confirmation link opened. Your current email is shown below. If another confirmation email was sent to your other address, open that link too.','تم فتح رابط التأكيد. بريدك الحالي ظاهر أدناه. إذا وصلتك رسالة تأكيد أخرى على عنوانك الآخر فافتح رابطها أيضًا.'):t('Confirmation link opened. Sign in to see your current email in Settings. If your new email does not work yet, sign in with the old one.','تم فتح رابط التأكيد. سجّل الدخول لترى بريدك الحالي في الإعدادات. إذا لم يعمل بريدك الجديد بعد فسجّل الدخول بالقديم.');
}
