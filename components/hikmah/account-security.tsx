'use client';
import {createClient} from '@supabase/supabase-js';
import {useEffect,useState, type FormEvent} from 'react';
import {browserAuth} from '@/lib/supabase/client';
import {authConfig} from '@/lib/supabase/config';
import {emailChangeReturn,emailChangeState,emailChangeText} from '@/lib/supabase/email-change';
import type {Props} from './shared';

type Account={email:string;pending:string;password:boolean};
// A notice keeps both languages (or the error code) so it follows a language switch while visible.
type Notice={done:[string,string]}|{code:string}|null;
const failure=(error:unknown):Notice=>({code:String((error as {code?:unknown})?.code||'')});
const coded=(code:string)=>Object.assign(new Error(code),{code});

function message(code:string,t:Props['t']) {
  if(code==='wrong_password'||code==='current_password_mismatch'||code==='invalid_credentials')return t('The current password is not correct.','كلمة المرور الحالية غير صحيحة.');
  if(code==='mismatch')return t('The new passwords do not match.','كلمتا المرور الجديدتان غير متطابقتين.');
  if(code==='too_short'||code==='weak_password')return t('Use a new password of at least 8 characters.','استخدم كلمة مرور جديدة من 8 أحرف على الأقل.');
  if(code==='same_password')return t('Choose a password different from the current one.','اختر كلمة مرور مختلفة عن الحالية.');
  if(code==='same_email')return t('This is already your email.','هذا هو بريدك الحالي بالفعل.');
  if(code==='email_exists'||code==='email_address_invalid'||code==='email_address_not_authorized'||code==='validation_failed')return t('This email cannot be used. Try a different address.','لا يمكن استخدام هذا البريد. جرّب عنوانًا آخر.');
  if(code==='over_email_send_rate_limit'||code==='over_request_rate_limit')return t('Too many requests. Try again later.','طلبات كثيرة. حاول لاحقًا.');
  if(code==='reauthentication_needed'||code==='session_not_found'||code==='session_expired')return t('For your security, sign out, sign in again, then retry.','لحماية حسابك، سجّل الخروج ثم الدخول مجددًا وأعد المحاولة.');
  return t('Could not save the change. Check your connection and try again.','تعذّر حفظ التغيير. تحقق من اتصالك وحاول مرة أخرى.');
}

// The current password is checked in a separate client that stores nothing,
// so a wrong guess can never replace or end the signed-in session.
async function confirmPassword(email:string,password:string) {
  const config=authConfig();
  if(!config)throw coded('unavailable');
  const verifier=createClient(config.url,config.key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'hikmah-password-check'}});
  const {error}=await verifier.auth.signInWithPassword({email,password});
  if(error)throw coded(error.status===400?'wrong_password':String(error.code||'unavailable'));
  await verifier.auth.signOut({scope:'local'}).catch(()=>{});
}

async function readAccount():Promise<Account|null> {
  try {
    const {data:{user}}=await browserAuth().auth.getUser();
    if(!user)return null;
    const providers=(user.app_metadata?.providers as string[]|undefined)||[user.app_metadata?.provider];
    return {email:user.email||'',pending:user.new_email||'',password:providers.includes('email')};
  } catch {return null}
}

export function AccountSecurity({t}:{t:Props['t']}) {
  const [account,setAccount]=useState<Account|null>(null),[busy,setBusy]=useState(false);
  // Result of an email-change link that returned here, read once from the address.
  const [linkResult,setLinkResult]=useState(()=>typeof window==='undefined'?null:emailChangeState(new URLSearchParams(window.location.search).get('email')));
  const [passwordNotice,setPasswordNotice]=useState<Notice>(null),[emailNotice,setEmailNotice]=useState<Notice>(null);
  useEffect(()=>{
    let active=true;
    void readAccount().then(found=>{if(active&&found)setAccount(found)});
    return()=>{active=false};
  },[]);

  async function changePassword(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form=event.currentTarget,data=new FormData(form);
    const current=String(data.get('current')||''),next=String(data.get('next')||'');
    setBusy(true);setPasswordNotice(null);
    try {
      if(next.length<8)throw coded('too_short');
      if(next!==data.get('confirm'))throw coded('mismatch');
      if(next===current)throw coded('same_password');
      await confirmPassword(account!.email,current);
      const client=browserAuth();
      const {error}=await client.auth.updateUser({password:next,current_password:current});
      if(error)throw error;
      // This device stays signed in; any other device must sign in with the new password.
      await client.auth.signOut({scope:'others'}).catch(()=>{});
      form.reset();
      setPasswordNotice({done:['Password changed. You are still signed in here; other devices were signed out.','تم تغيير كلمة المرور. ما زلت مسجلاً هنا، وتم تسجيل الخروج من الأجهزة الأخرى.']});
    } catch(error) {setPasswordNotice(failure(error))}
    finally {setBusy(false)}
  }
  async function changeEmail(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form=event.currentTarget,data=new FormData(form);
    const email=String(data.get('email')||'').trim(),current=String(data.get('current')||'');
    setBusy(true);setEmailNotice(null);setLinkResult(null);
    try {
      if(email.toLowerCase()===account!.email.toLowerCase())throw coded('same_email');
      await confirmPassword(account!.email,current);
      const {error}=await browserAuth().auth.updateUser({email},{emailRedirectTo:window.location.origin+'/auth/callback?next='+encodeURIComponent(emailChangeReturn)});
      if(error)throw error;
      form.reset();const updated=await readAccount();if(updated)setAccount(updated);
      setEmailNotice({done:['Almost done. Open the confirmation email to finish. Your email changes only after you confirm.','بقيت خطوة. افتح رسالة التأكيد لإكمال التغيير. لن يتغير بريدك إلا بعد التأكيد.']});
    } catch(error) {setEmailNotice(failure(error))}
    finally {setBusy(false)}
  }

  const show=(notice:Notice)=>notice&&('code' in notice?<div className="notice error" role="alert">{message(notice.code,t)}</div>:<div className="notice" role="status">{t(...notice.done)}</div>);
  if(!account)return <p className="muted" role="status">{t('Loading your account…','جارٍ تحميل حسابك…')}</p>;
  return <>
    <div><span className="muted" style={{fontSize:14}}>{t('Email','البريد الإلكتروني')}</span><p><bdi dir="ltr">{account.email}</bdi></p>
      {linkResult&&<p className={'notice'+(linkResult==='expired'?' error':'')} role={linkResult==='expired'?'alert':'status'}>{emailChangeText(linkResult,t,true)}</p>}
      {account.pending&&linkResult!=='changed'&&<p className="notice" role="status">{t('Waiting for confirmation of ','بانتظار تأكيد ')}<bdi dir="ltr">{account.pending}</bdi>{t('. Check both inboxes.','. تحقق من البريدين.')}</p>}</div>
    {!account.password?<p className="muted">{t('You sign in with Google, so your email and password are managed in your Google account.','تسجّل الدخول عبر جوجل، لذا يُدار بريدك وكلمة مرورك من حسابك في جوجل.')}</p>:<>
      <form onSubmit={changePassword} className="stack" aria-labelledby="change-password">
        <h3 id="change-password">{t('Change password','تغيير كلمة المرور')}</h3>
        <input type="email" name="username" autoComplete="username" value={account.email} readOnly hidden/>
        <div className="form-grid">
          <label className="field">{t('Current password','كلمة المرور الحالية')}<input name="current" type="password" dir="ltr" autoComplete="current-password" required maxLength={128}/></label>
          <span/>
          <label className="field">{t('New password','كلمة المرور الجديدة')}<input name="next" type="password" dir="ltr" autoComplete="new-password" required minLength={8} maxLength={128} aria-describedby="password-hint"/><span className="muted" id="password-hint" style={{fontSize:12}}>{t('At least 8 characters.','8 أحرف على الأقل.')}</span></label>
          <label className="field">{t('Confirm new password','تأكيد كلمة المرور الجديدة')}<input name="confirm" type="password" dir="ltr" autoComplete="new-password" required minLength={8} maxLength={128}/></label>
        </div>
        {show(passwordNotice)}
        <button className="btn outline" disabled={busy} style={{justifySelf:'start'}}>{t('Change password','تغيير كلمة المرور')}</button>
      </form>
      <form onSubmit={changeEmail} className="stack" aria-labelledby="change-email">
        <h3 id="change-email">{t('Change email','تغيير البريد الإلكتروني')}</h3>
        <div className="form-grid">
          <label className="field">{t('New email','البريد الإلكتروني الجديد')}<input name="email" type="email" dir="ltr" autoComplete="email" required maxLength={254}/></label>
          <label className="field">{t('Current password','كلمة المرور الحالية')}<input name="current" type="password" dir="ltr" autoComplete="current-password" required maxLength={128}/></label>
        </div>
        {show(emailNotice)}
        <button className="btn outline" disabled={busy} style={{justifySelf:'start'}}>{t('Send confirmation','إرسال رسالة التأكيد')}</button>
      </form>
    </>}
  </>;
}
