'use client';
// The page that opens from an email link: confirm the email, reset the password or change the email.
import {useEffect,useRef} from 'react';
import {BrandLogo} from './brand-logo';
import Link from 'next/link';
import {useUiLocale} from './use-locale';
import {BackArrow} from './back-arrow';
// "automatic" sends the form by itself, so a player in the same browser does not press a button.
export function EmailConfirmation({token,type,automatic}:{token:string;type:string;automatic:boolean}) {
  const {locale,setLocale}=useUiLocale(),ar=locale==='ar';
  const t=(en:string,arabic:string)=>ar?arabic:en;
  const valid=!!token&&(type==='email'||type==='recovery'||type==='email_change');
  const recovery=type==='recovery',change=type==='email_change';
  const form=useRef<HTMLFormElement>(null);
  const submitted=useRef(false);
  useEffect(()=>{
    if(automatic&&valid&&form.current&&!submitted.current){
      submitted.current=true;
      form.current.requestSubmit();
    }
  },[automatic,valid]);
  return <main className="shell main" lang={locale} dir={ar?'rtl':'ltr'}><section className="panel stack" style={{maxWidth:480,margin:'0 auto'}}>
    <div className="flex-row spread"><div className="flex-row auth-head"><BackArrow href="/login" arabic={ar} label={t('Back to sign in','العودة إلى تسجيل الدخول')}/><Link href="/" className="brand"><BrandLogo arabic={ar}/></Link></div><button className="btn outline" onClick={()=>setLocale(ar?'en':'ar')}>{ar?'English':'العربية'}</button></div>
    <h1>{recovery?t('Choose a new password.','اختر كلمة مرور جديدة.'):change?t('Confirm your email change','أكد تغيير بريدك الإلكتروني'):automatic&&valid?t('Confirming your email…','جارٍ تأكيد بريدك…'):t('Confirm your email','أكد بريدك الإلكتروني')}</h1>
    {valid?<><p>{change?t('Confirm to change the email of your Hikmah account. Only continue if you requested this change.','أكد لتغيير بريد حسابك في حكمة. تابع فقط إذا كنت أنت من طلب هذا التغيير.'):recovery?t('Continue to reset the password for the account that requested this email.','تابع لإعادة تعيين كلمة مرور الحساب الذي طلب هذه الرسالة.'):t('Confirm your email to finish creating your Hikmah account. Only continue if you requested this email.','أكد بريدك لإكمال إنشاء حسابك في حكمة. تابع فقط إذا كنت أنت من طلب هذه الرسالة.')}</p><form ref={form} action="/auth/confirm/verify" method="post">{automatic&&<input type="hidden" name="automatic" value="1"/>}<input type="hidden" name="token_hash" value={token}/><input type="hidden" name="type" value={type}/><button className="btn" type="submit">{recovery?t('Continue to password reset','المتابعة لتغيير كلمة المرور'):change?t('Confirm email change','تأكيد تغيير البريد'):t('Confirm my email','تأكيد بريدي الإلكتروني')}</button></form></>:<p role="alert">{change?t('This link is incomplete. Request the email change again from Settings.','هذا الرابط غير مكتمل. اطلب تغيير البريد مجددًا من الإعدادات.'):t('This link is incomplete. Request a new email from the sign-in page.','هذا الرابط غير مكتمل. اطلب رسالة جديدة من صفحة الدخول.')}</p>}
    <Link className="back-link" href="/login">{t('Back to sign in','العودة إلى تسجيل الدخول')}</Link>
  </section></main>;
}
