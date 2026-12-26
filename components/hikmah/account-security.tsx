'use client';
// Settings > Account: shows the email, and lets a player change the password or the email.
// Players who signed in with Google see a note instead, because Google manages theirs.
import {createClient} from '@supabase/supabase-js';
import {Eye,EyeOff,KeyRound,Mail} from 'lucide-react';
import {useEffect,useRef,useState, type ComponentProps, type FormEvent} from 'react';
import {browserAuth} from '@/lib/supabase/client';
import {authConfig} from '@/lib/supabase/config';
import {emailChangeReturn,emailChangeState,emailChangeText} from '@/lib/supabase/email-change';
import type {Props} from './shared';
import {PASSWORD_MAX,PASSWORD_MIN,PASSWORD_RULE_TEXT,passwordProblem} from '@/lib/password-rules';

type Account={email:string;pending:string;password:boolean};
// A notice keeps both languages (or the error code) so it follows a language switch while visible.
type Notice={done:[string,string]}|{code:string}|null;
type Open='password'|'email'|null;
// Keeps an error's code, so the message can be shown in either language.
const failure=(error:unknown):Notice=>({code:String((error as {code?:unknown})?.code||'')});
// An error that carries one of the codes handled in message() below.
const coded=(code:string)=>Object.assign(new Error(code),{code});

// The words shown for each error code, in the current language.
function message(code:string,t:Props['t']) {
  if(code==='wrong_password'||code==='current_password_mismatch'||code==='invalid_credentials')return t('The current password is not correct.','كلمة المرور الحالية غير صحيحة.');
  if(code==='mismatch')return t('The new passwords do not match.','كلمتا المرور الجديدتان غير متطابقتين.');
  if(code==='too_short'||code==='too_long'||code==='weak_password')return t(...PASSWORD_RULE_TEXT);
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

// The signed-in email, a new email still waiting to be confirmed, and whether there is a password at all.
async function readAccount():Promise<Account|null> {
  try {
    const {data:{user}}=await browserAuth().auth.getUser();
    if(!user)return null;
    const providers=(user.app_metadata?.providers as string[]|undefined)||[user.app_metadata?.provider];
    return {email:user.email||'',pending:user.new_email||'',password:providers.includes('email')};
  } catch {return null}
}

// A password field with a show or hide button. The button says what it will do and for which field,
// keeps the field's own autocomplete hint, and never submits the form.
function PasswordInput({t,...input}:{t:Props['t']}&ComponentProps<'input'>) {
  const [shown,setShown]=useState(false);
  // Passwords read left to right in both languages, so the field and its button keep that order.
  return <span className="password-field" dir="ltr">
    <input {...input} type={shown?'text':'password'} dir="ltr" spellCheck={false} autoCapitalize="none"/>
    <button type="button" aria-pressed={shown} aria-label={shown?t('Hide password','إخفاء كلمة المرور'):t('Show password','إظهار كلمة المرور')} onClick={()=>setShown(value=>!value)}>{shown?<EyeOff size={18} aria-hidden="true"/>:<Eye size={18} aria-hidden="true"/>}</button>
  </span>;
}

// The whole Account section.
export function AccountSecurity({t}:{t:Props['t']}) {
  const [account,setAccount]=useState<Account|null>(null),[busy,setBusy]=useState(false);
  // Result of an email-change link that returned here, read once from the address.
  const [linkResult,setLinkResult]=useState(()=>typeof window==='undefined'?null:emailChangeState(new URLSearchParams(window.location.search).get('email')));
  const [passwordNotice,setPasswordNotice]=useState<Notice>(null),[emailNotice,setEmailNotice]=useState<Notice>(null);
  const [open,setOpen]=useState<Open>(null);
  const passwordButton=useRef<HTMLButtonElement>(null),emailButton=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    let active=true;
    void readAccount().then(found=>{if(active&&found)setAccount(found)});
    return()=>{active=false};
  },[]);

  // Checks the new password against lib/password-rules.ts, checks the current one, saves, and signs out other devices.
  async function changePassword(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form=event.currentTarget,data=new FormData(form);
    const current=String(data.get('current')||''),next=String(data.get('next')||'');
    setBusy(true);setPasswordNotice(null);
    try {
      const problem=passwordProblem(next);
      if(problem)throw coded(problem);
      if(next!==data.get('confirm'))throw coded('mismatch');
      if(next===current)throw coded('same_password');
      await confirmPassword(account!.email,current);
      const client=browserAuth();
      const {error}=await client.auth.updateUser({password:next,current_password:current});
      if(error)throw error;
      // This device stays signed in; any other device must sign in with the new password.
      await client.auth.signOut({scope:'others'}).catch(()=>{});
      form.reset();setOpen(null);passwordButton.current?.focus();
      setPasswordNotice({done:['Password changed. You are still signed in here; other devices were signed out.','تم تغيير كلمة المرور. ما زلت مسجلاً هنا، وتم تسجيل الخروج من الأجهزة الأخرى.']});
    } catch(error) {setPasswordNotice(failure(error))}
    finally {setBusy(false)}
  }
  // Checks the current password, then asks Supabase to send the confirmation emails. Nothing changes until they are opened.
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
      form.reset();setOpen(null);emailButton.current?.focus();
      const updated=await readAccount();if(updated)setAccount(updated);
      setEmailNotice({done:['Almost done. Open the confirmation email to finish. Your email changes only after you confirm.','بقيت خطوة. افتح رسالة التأكيد لإكمال التغيير. لن يتغير بريدك إلا بعد التأكيد.']});
    } catch(error) {setEmailNotice(failure(error))}
    finally {setBusy(false)}
  }

  const show=(notice:Notice)=>notice&&('code' in notice?<div className="notice error" role="alert">{message(notice.code,t)}</div>:<div className="notice" role="status">{t(...notice.done)}</div>);
  // Both forms stay closed until asked for, and only one is open at a time.
  function toggle(form:Exclude<Open,null>) {
    setPasswordNotice(null);setEmailNotice(null);
    setOpen(current=>current===form?null:form);
  }
  // Cancel discards what was typed and hands focus back to the button that opened the form.
  function cancel() {
    const trigger=open==='password'?passwordButton.current:emailButton.current;
    setPasswordNotice(null);setEmailNotice(null);setOpen(null);
    trigger?.focus();
  }
  if(!account)return <p className="muted" role="status">{t('Loading your account…','جارٍ تحميل حسابك…')}</p>;
  // A success message outlives its closed form; an error stays inside the open one.
  const done=(notice:Notice)=>notice&&'done' in notice?show(notice):null;
  return <>
    <div><span className="muted" style={{fontSize:14}}>{t('Email','البريد الإلكتروني')}</span><p><bdi dir="ltr">{account.email}</bdi></p>
      {linkResult&&<p className={'notice'+(linkResult==='expired'?' error':'')} role={linkResult==='expired'?'alert':'status'}>{emailChangeText(linkResult,t,true)}</p>}
      {account.pending&&linkResult!=='changed'&&<p className="notice" role="status">{t('Waiting for confirmation of ','بانتظار تأكيد ')}<bdi dir="ltr">{account.pending}</bdi>{t('. Check both inboxes.','. تحقق من البريدين.')}</p>}</div>
    {!account.password?<p className="muted">{t('You sign in with Google, so your email and password are managed in your Google account.','تسجّل الدخول عبر جوجل، لذا يُدار بريدك وكلمة مرورك من حسابك في جوجل.')}</p>:<>
      <div className="flex-row">
        <button type="button" ref={passwordButton} className="btn outline" aria-expanded={open==='password'} aria-controls="change-password-form" onClick={()=>toggle('password')}><KeyRound size={16} aria-hidden="true"/>{t('Change password','تغيير كلمة المرور')}</button>
        <button type="button" ref={emailButton} className="btn outline" aria-expanded={open==='email'} aria-controls="change-email-form" onClick={()=>toggle('email')}><Mail size={16} aria-hidden="true"/>{t('Change email','تغيير البريد الإلكتروني')}</button>
      </div>
      {!open&&(done(passwordNotice)||done(emailNotice))}
      {open==='password'&&<form id="change-password-form" onSubmit={changePassword} className="stack" aria-labelledby="change-password">
        <h3 id="change-password">{t('Change password','تغيير كلمة المرور')}</h3>
        <input type="email" name="username" autoComplete="username" value={account.email} readOnly hidden/>
        <div className="form-grid">
          <label className="field">{t('Current password','كلمة المرور الحالية')}<PasswordInput t={t} name="current" autoComplete="current-password" required maxLength={128} autoFocus/></label>
          <span/>
          <label className="field">{t('New password','كلمة المرور الجديدة')}<PasswordInput t={t} name="next" autoComplete="new-password" required minLength={PASSWORD_MIN} maxLength={PASSWORD_MAX} aria-describedby="password-hint"/><span className="muted" id="password-hint" style={{fontSize:12}}>{t(...PASSWORD_RULE_TEXT)}</span></label>
          <label className="field">{t('Confirm new password','تأكيد كلمة المرور الجديدة')}<PasswordInput t={t} name="confirm" autoComplete="new-password" required minLength={PASSWORD_MIN} maxLength={PASSWORD_MAX}/></label>
        </div>
        {show(passwordNotice)}
        <div className="flex-row"><button className="btn" disabled={busy}>{t('Save password','حفظ كلمة المرور')}</button><button type="button" className="btn outline" disabled={busy} onClick={cancel}>{t('Cancel','إلغاء')}</button></div>
      </form>}
      {open==='email'&&<form id="change-email-form" onSubmit={changeEmail} className="stack" aria-labelledby="change-email">
        <h3 id="change-email">{t('Change email','تغيير البريد الإلكتروني')}</h3>
        <div className="form-grid">
          <label className="field">{t('New email','البريد الإلكتروني الجديد')}<input name="email" type="email" dir="ltr" autoComplete="email" required maxLength={254} autoFocus/></label>
          <label className="field">{t('Current password','كلمة المرور الحالية')}<PasswordInput t={t} name="current" autoComplete="current-password" required maxLength={128}/></label>
        </div>
        {show(emailNotice)}
        <div className="flex-row"><button className="btn" disabled={busy}>{t('Send confirmation','إرسال رسالة التأكيد')}</button><button type="button" className="btn outline" disabled={busy} onClick={cancel}>{t('Cancel','إلغاء')}</button></div>
      </form>}
    </>}
  </>;
}
