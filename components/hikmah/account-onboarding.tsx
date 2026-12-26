'use client';
// The first-visit step after signing in: choose a nickname if needed, accept the terms, then play.
import {useEffect,useState,type FormEvent} from 'react';
import Link from 'next/link';
import {AccountConsentFields,consentFromForm} from './account-consent-fields';
import {gameErrorText,api,type Props,type Profile} from './shared';

// A new account from a sign-in provider such as Google starts with a neutral name like "Player 2".
// The player chooses their nickname here first, with their Google name offered in the box, so their
// real name is never shown to other players unless they keep it on purpose.
import {neutralName,saveFirstVisit} from '@/lib/account-first-visit';

// Shown by app/hikmah.tsx until the current terms are accepted. The nickname box appears only for a neutral name.
// consentDone: the terms were accepted earlier but the nickname was not saved (for example the page
// was reloaded after the name was refused). Then only the nickname is asked for.
export function AccountOnboarding({t,profile,onProfileChange,onAccepted,consentDone=false}:{t:Props['t'];profile:Profile|null;onProfileChange:(profile:Profile|null)=>void;onAccepted:()=>Promise<void>;consentDone?:boolean}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const [suggested,setSuggested]=useState<string|null>(null);
 const askName=!!profile&&neutralName.test(profile.name);
 useEffect(()=>{
  if(!askName)return;
  let live=true;
  fetch('/api/account/suggested-name',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(d=>{if(live&&typeof d?.name==='string')setSuggested(d.name)}).catch(()=>{});
  return()=>{live=false};
 },[askName]);
 const nicknameField=askName&&<label className="field">{t('Your nickname','اسمك المستعار')}
    <input key={suggested??''} name="nickname" autoComplete="nickname" required minLength={2} maxLength={40} defaultValue={suggested??''} aria-describedby="nickname-hint"/>
    <span className="muted" id="nickname-hint" style={{fontSize:13}}>{t('Other players will see this name on the leaderboard and in games. Keep it or change it. For a child, choose a nickname, not their real name.','سيرى اللاعبون الآخرون هذا الاسم في المتصدرين وفي الألعاب. أبقِه أو غيّره. للطفل اختر اسمًا مستعارًا وليس اسمه الحقيقي.')}</span>
   </label>;
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();setBusy(true);setError('');
  const form=new FormData(event.currentTarget);
  try{
   // Terms first, then the nickname: see lib/account-first-visit.ts.
   const saved=await saveFirstVisit(api,{consentDone,consent:consentDone?undefined:consentFromForm(form),nickname:askName?String(form.get('nickname')||''):null,locale:profile?.locale||'en'});
   if(saved)onProfileChange(saved as Profile);
   await onAccepted();
  }
  catch(e){setError((e as Error).message)}
  finally{setBusy(false)}
 }
 if(consentDone)return <section className="panel stack play-wrap"><h1>{t('Choose your nickname.','اختر اسمك المستعار.')}</h1>
  <form className="stack" onSubmit={submit}>
   {nicknameField}
   {error&&<p role="alert" className="notice error">{gameErrorText(error,t)}</p>}
   <button className="btn" disabled={busy}>{busy?t('Saving…','جارٍ الحفظ…'):t('Save and continue','حفظ ومتابعة')}</button>
  </form>
  <form action="/auth/signout" method="post"><button className="back-link">{t('Sign out and play as a guest','الخروج واللعب كضيف')}</button></form>
 </section>;
 return <section className="panel stack play-wrap"><h1>{t('A little care before we play.','خطوة اطمئنان قبل اللعب.')}</h1>
  <p>{t('The game welcomes all ages. The account must be managed by someone who can legally consent, or by the player’s legal guardian. We do not need an exact date of birth.','اللعبة ترحب بجميع الأعمار. يدير الحساب من يملك أهلية الموافقة أو الولي النظامي للاعب. لا نحتاج إلى تاريخ ميلاد دقيق.')}</p>
  <form className="stack" onSubmit={submit}>
   {nicknameField}
   <AccountConsentFields t={t}/>
   <p className="muted">{t('Guardians can review, export or erase the account data in Settings, or contact support.','يمكن للأولياء مراجعة بيانات الحساب أو تنزيلها أو محوها من الإعدادات أو عبر الدعم.')}</p>
   {error&&<p role="alert" className="notice error">{gameErrorText(error,t)}</p>}
   <button className="btn" disabled={busy}>{busy?t('Saving…','جارٍ الحفظ…'):t('Save and continue','حفظ ومتابعة')}</button>
  </form>
  <Link className="back-link" href="/settings">{t('Account and data controls','أدوات الحساب والبيانات')}</Link>
  <form action="/auth/signout" method="post"><button className="back-link">{t('Sign out and play as a guest','الخروج واللعب كضيف')}</button></form>
 </section>;
}
