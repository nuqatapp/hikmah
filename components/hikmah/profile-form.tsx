'use client';
import {Check,Upload} from 'lucide-react';
import {useState} from 'react';
import {AvatarCropper} from './avatar-cropper';
import {api,avatar,gameErrorText,type Profile,type Props} from './shared';

// Photo and display name, the single public name. Lives in Settings; My journey links here.
export function ProfileForm({t,profile,refresh}:Pick<Props,'t'|'refresh'>&{profile:Profile}) {
  const [name,setName]=useState(profile.name||'');
  const [uploaded,setUploaded]=useState<string|null>(null),[busy,setBusy]=useState(false);
  // The chosen file never leaves the device: only the cropped square is uploaded.
  const [picked,setPicked]=useState<File|null>(null);
  const photo=uploaded||profile.avatar;
  // A notice keeps both languages (or the error itself) so it follows a language switch while visible.
  const [notice,setNotice]=useState<{saved:[string,string]}|{error:string}|null>(null);
  async function save(event:React.FormEvent) {
    event.preventDefault();setBusy(true);setNotice(null);
    try {
      // The stored username is sent back untouched so a backend older than
      // 2026-12-02-one-name, which still writes that column, does not blank it.
      await api('profile',{name,username:profile.username||'',locale:profile.locale});
      await refresh();
      setNotice({saved:['Profile saved.','تم حفظ الملف.']});
    } catch(error) {setNotice({error:(error as Error).message})}
    finally {setBusy(false)}
  }
  function pick(input:HTMLInputElement) {
    const file=input.files?.[0];
    // Clearing the input lets the same photo be chosen again after a cancel.
    input.value='';
    if(!file)return;
    setNotice(null);
    if(file.size>25*1024*1024){setNotice({error:'Choose a photo up to 25 MB.'});return}
    setPicked(file);
  }
  async function upload(file:File) {
    setBusy(true);setNotice(null);
    try {
      const body=new FormData();body.append('avatar',file);
      const response=await fetch('/api/avatar',{method:'POST',body});
      const result:{avatar?:string;error?:string}=await response.json();
      if(!response.ok||!result.avatar)throw new Error(result.error||'The game service is temporarily unavailable. Please try again.');
      setUploaded(result.avatar);void refresh();
      setNotice({saved:['Photo updated.','تم تحديث الصورة.']});
    } catch(error) {setNotice({error:(error as Error).message})}
    finally {setBusy(false);setPicked(null)}
  }
  return <form onSubmit={save} className="stack">
    <div className="flex-row">{avatar({name,avatar:photo})}<label className="btn outline"><Upload size={16}/>{t('Change photo','تغيير الصورة')}<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={busy} onChange={event=>pick(event.target)}/></label><span className="muted" style={{fontSize:12}}>PNG / JPG / WebP</span></div>
    {picked&&<AvatarCropper file={picked} t={t} onCancel={()=>setPicked(null)} onSave={upload}/>}
    <p className="muted">{t('Your nickname and optional photo can be seen by other players. Avoid real names, contact details and photos that identify a child.','قد يرى اللاعبون اسمك المستعار وصورتك الاختيارية. تجنب الأسماء الحقيقية وبيانات التواصل والصور التي تعرّف بالطفل.')}</p>
    <div className="form-grid">
      <label className="field">{t('Display name','الاسم الظاهر')}<input value={name} required minLength={2} maxLength={40} autoComplete="nickname" onChange={event=>setName(event.target.value)}/></label>
    </div>
    {notice&&('error' in notice?<div className="notice error" role="alert">{gameErrorText(notice.error,t)}</div>:<div className="notice" role="status">{t(...notice.saved)}</div>)}
    <button type="submit" className="btn" disabled={busy} style={{justifySelf:'start'}}><Check size={16}/>{t('Save profile','حفظ الملف')}</button>
  </form>;
}
