'use client';
import {useRouter} from 'next/navigation';
import {SignInLink} from './sign-in-link';
import { type Kind } from '@/lib/game/rules';
import { ArrowRight,KeyRound,Plus,Users } from 'lucide-react';
import { useEffect,useState } from 'react';
import {gameErrorText, api,isActiveGameConflict,kinds,Loading,Picker,PuzzleLanguagePicker,StartGameError,title,type ActiveGame,type Props } from './shared';
export function SignIn({t}:{t:Props['t']}){return <div className="panel empty"><KeyRound size={30} style={{margin:'auto'}}/><h2 style={{marginTop:20}}>{t('Your next chapter starts here.','تبدأ رحلتك هنا.')}</h2><p>{t('Sign in to play with friends, keep your progress and earn HR.','سجّل الدخول للعب مع الأصدقاء وحفظ تقدمك وكسب HR.')}</p><SignInLink className="btn" target="_top">{t('Sign in','تسجيل الدخول')}<ArrowRight size={16}/></SignInLink></div>}
export function Lobby({t,locale,signed,questionLocale,puzzleLanguage,changePuzzleLanguage,refresh,active}:Props&{active:ActiveGame[]}){const router=useRouter();const [kind,setKind]=useState<Kind>('letters'),[code,setCode]=useState(''),[rooms,setRooms]=useState<any[]>([]),[error,setError]=useState(''),[loadError,setLoadError]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true);useEffect(()=>{const k=new URLSearchParams(window.location.search).get('kind');if(kinds.includes(k as Kind))setKind(k as Kind);const c=new URLSearchParams(window.location.search).get('code');if(c)setCode(c)},[]);useEffect(()=>{
 if(!signed)return;
 let active=true,inFlight=false;
 let timer:ReturnType<typeof setTimeout>;
 async function load(){
  if(!active||inFlight||document.hidden)return;
  inFlight=true;
  try{
   const result=await api('lobby');
   if(active){setRooms(result.rooms);setLoadError('')}
  }catch(error){if(active)setLoadError((error as Error).message)}
  finally{
   inFlight=false;
   if(active){
    setLoading(false);
    if(!document.hidden)timer=setTimeout(load,5000);
   }
  }
 }
 function onVisibilityChange(){
  clearTimeout(timer);
  if(!document.hidden)void load();
 }
 document.addEventListener('visibilitychange',onVisibilityChange);
 void load();
 return()=>{active=false;clearTimeout(timer);document.removeEventListener('visibilitychange',onVisibilityChange)};
},[signed]);async function act(action:string,body:any){setBusy(true);setError('');try{const d=await api(action,body);router.push('/play?id='+d.id)}catch(e){
 const message=(e as Error).message;
 if(isActiveGameConflict(message))await refresh();
 setError(message);
 setBusy(false);
}}
 const head=<div className="section-head"><div><p className="eyebrow">{t('A FRIENDLY CHALLENGE','تحدٍ مع الأصدقاء')}</p><h1>{t('Play together.','العبوا معًا.')}</h1></div><Users size={32}/></div>;
 if(!signed)return <div className="stack">{head}<SignIn t={t}/></div>;return <div className="stack">{head}<p className="muted">{t('Five identical puzzles. First correct solution wins the round. Most rounds won takes the match.','خمسة ألغاز متطابقة. أول حل صحيح يفوز بالجولة. الأكثر فوزًا بالجولات يفوز بالمباراة.')}</p>{error&&<div className="notice error" role="alert"><StartGameError error={error} t={t} active={active}/></div>}{loadError&&<div className="notice error" role="alert">{gameErrorText(loadError,t)}</div>}<div className="form-grid"><section className="panel stack"><h2>{t('Start a room','أنشئ غرفة')}</h2><label className="field">{t('Game','اللعبة')}<Picker value={kind} onChange={v=>setKind(v as Kind)} label="Game" items={kinds.map(k=>[k,title(k,locale)])}/></label><label className="field">{t('Puzzle language','لغة الألغاز')}<PuzzleLanguagePicker t={t} puzzleLanguage={puzzleLanguage} changePuzzleLanguage={changePuzzleLanguage}/></label><p className="muted" style={{fontSize:14}}>{t('2 to 8 players. Invite your friends with a room code.','من لاعبين إلى ٨ لاعبين. ادعُ أصدقاءك باستخدام رمز الغرفة.')}</p><button className="btn" disabled={busy} onClick={()=>act('create',{kind,locale:questionLocale,mode:'multi'})}><Plus size={16}/>{t('Create room','إنشاء غرفة')}</button></section><section className="panel stack"><h2>{t('Have an invitation?','لديك دعوة؟')}</h2><label className="field">{t('Room code','رمز الغرفة')}<input value={code} maxLength={36} placeholder="A1B2C3D4" dir="ltr" onChange={e=>setCode(e.target.value.toUpperCase())} onKeyDown={e=>e.key==='Enter'&&code&&act('join',{code})}/></label><p className="muted" style={{fontSize:14}}>{t('Enter the code your host shared. Join before the first round begins.','أدخل الرمز الذي شاركه المضيف وانضم قبل بدء الجولة الأولى.')}</p><button className="btn outline" disabled={busy||!code} onClick={()=>act('join',{code})}>{t('Join room','انضمام للغرفة')}<ArrowRight size={16}/></button></section></div><div className="section-head" style={{marginTop:12,marginBottom:0}}><h2>{t('Open rooms','الغرف المتاحة')}</h2><span className="label">{rooms.length} {t('waiting','بانتظار اللاعبين')}</span></div>{loading?<Loading t={t}/>:rooms.length===0?<div className="panel empty"><p>{t('No rooms waiting yet. Create the first one.','لا توجد غرف متاحة. أنشئ أول غرفة.')}</p></div>:<div className="panel table-scroll"><table className="data-table"><thead><tr><th>{t('Host','المضيف')}</th><th>{t('Game','اللعبة')}</th><th>{t('Players','اللاعبون')}</th><th/></tr></thead><tbody>{rooms.map(r=><tr key={r.id}><td>{r.host_name}<br/><small>{r.code}</small></td><td>{title(r.kind,locale)}<br/><small>{r.locale==='en'?'English':'العربية'}</small></td><td>{r.players}/8</td><td><button className="btn outline" disabled={busy||r.players>=8} onClick={()=>act('join',{code:r.id})}>{t('Join','انضمام')}</button></td></tr>)}</tbody></table></div>}</div>
}
