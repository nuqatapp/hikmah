'use client';
// Play together: create a room, join one with a code, or accept an invite link.
import {useRouter} from 'next/navigation';
import {SignInLink} from './sign-in-link';
import { type Kind } from '@/lib/game/rules';
import Link from 'next/link';
import { ArrowRight,KeyRound,Plus,Users } from 'lucide-react';
import { useEffect,useState } from 'react';
import {gameErrorText, api,isActiveGameConflict,kinds,Loading,Picker,PuzzleLanguagePicker,StartGameError,title,type ActiveGame,type Props } from './shared';
type Invite={id:string|null;code:string;kind:Kind;locale:'en'|'ar';hostName:string;players:number;member:boolean;state:'open'|'member'|'started'|'full'};
// The "sign in first" box. Also used by My journey, Settings and /admin.
export function SignIn({t}:{t:Props['t']}){return <div className="panel empty"><KeyRound size={30} style={{margin:'auto'}}/><h2 style={{marginTop:20}}>{t('Your next chapter starts here.','تبدأ رحلتك هنا.')}</h2><p>{t('Sign in to play with friends, keep your progress and earn HR.','سجّل الدخول للعب مع الأصدقاء وحفظ تقدمك وكسب HR.')}</p><SignInLink className="btn" target="_top">{t('Sign in','تسجيل الدخول')}<ArrowRight size={16}/></SignInLink></div>}
// The page. With an invite code it shows the invitation card, otherwise the two boxes to start or join a room.
export function Lobby({t,locale,signed,questionLocale,puzzleLanguage,changePuzzleLanguage,refresh,active,invite}:Props&{active:ActiveGame[];invite?:string}){
 const router=useRouter();
 const [kind,setKind]=useState<Kind>('letters'),[code,setCode]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [card,setCard]=useState<{invite?:Invite;error?:string}|null>(null);
 useEffect(()=>{const query=new URLSearchParams(window.location.search);const k=query.get('kind');if(kinds.includes(k as Kind))setKind(k as Kind);const c=query.get('code');if(c)setCode(c.toUpperCase())},[]);
 // An invite link shows who is hosting before the friend joins.
 useEffect(()=>{
  if(!invite||!signed)return;
  let live=true;
  api('invite',undefined,{code:invite}).then(result=>{if(live)setCard({invite:result.invite})}).catch(failure=>{if(live)setCard({error:(failure as Error).message})});
  return()=>{live=false};
 },[invite,signed]);
 // Creates or joins a room, then opens it.
 async function act(action:string,body:Record<string,unknown>){setBusy(true);setError('');try{const d=await api(action,body);router.push('/play?id='+d.id)}catch(e){
  const message=(e as Error).message;
  if(isActiveGameConflict(message))await refresh();
  setError(message);
  setBusy(false);
 }}
 const head=<div className="section-head"><div><p className="eyebrow">{t('A FRIENDLY CHALLENGE','تحدٍ مع الأصدقاء')}</p><h1>{invite?t('You are invited.','وصلتك دعوة.'):t('Play together.','العبوا معًا.')}</h1></div><Users size={32}/></div>;
 if(!signed)return <div className="stack">{head}<SignIn t={t}/></div>;
 const problem=error&&<div className="notice error" role="alert"><StartGameError error={error} t={t} active={active}/></div>;
 if(invite){
  const found=card?.invite;
  return <div className="stack">{head}{problem}
   {!card?<Loading t={t}/>:!found?<div className="panel empty"><p role="alert">{card.error==='Room not found.'?t('This invitation is no longer available. Ask your friend for a new one.','هذه الدعوة لم تعد متاحة. اطلب من صديقك دعوة جديدة.'):gameErrorText(card.error||'',t)}</p><Link className="btn outline" href="/multiplayer">{t('Play together','العب مع الأصدقاء')}</Link></div>
   :<section className="panel stack invite-card" aria-labelledby="invite-heading">
     <h2 id="invite-heading">{t(found.hostName+' invited you to play','دعاك '+found.hostName+' للعب')}</h2>
     <dl className="invite-facts">
      <div><dt>{t('Game','اللعبة')}</dt><dd>{title(found.kind,locale)}</dd></div>
      <div><dt>{t('Puzzle language','لغة الألغاز')}</dt><dd>{found.locale==='en'?'English':'العربية'}</dd></div>
      <div><dt>{t('Players','اللاعبون')}</dt><dd>{found.players} / 5</dd></div>
      <div><dt>{t('Room code','رمز الغرفة')}</dt><dd dir="ltr">{found.code}</dd></div>
     </dl>
     {found.state==='started'?<p className="notice" role="status">{t('This match has already started. Ask your friend to create a new room.','بدأت هذه المباراة بالفعل. اطلب من صديقك إنشاء غرفة جديدة.')}</p>
      :found.state==='full'?<p className="notice" role="status">{t('This room is full.','هذه الغرفة ممتلئة.')}</p>
      :<button className="btn" disabled={busy} onClick={()=>act('join',{code:found.code})}>{found.state==='member'?t('Back to the room','العودة إلى الغرفة'):t('Join','انضمام')}<ArrowRight size={16}/></button>}
     <Link className="back-link" href="/multiplayer">{t('Start my own room instead','أنشئ غرفتي بدلًا من ذلك')}</Link>
    </section>}
  </div>;
 }
 return <div className="stack">{head}<p className="muted">{t('Nine identical puzzles. First correct solution wins the round. Most rounds won takes the match.','تسعة ألغاز متطابقة. أول حل صحيح يفوز بالجولة. الأكثر فوزًا بالجولات يفوز بالمباراة.')}</p>{problem}<div className="form-grid"><section className="panel stack"><h2>{t('Start a room','أنشئ غرفة')}</h2><label className="field">{t('Game','اللعبة')}<Picker value={kind} onChange={v=>setKind(v as Kind)} label={t('Game','اللعبة')} items={kinds.map(k=>[k,title(k,locale)])}/></label><label className="field">{t('Puzzle language','لغة الألغاز')}<PuzzleLanguagePicker t={t} puzzleLanguage={puzzleLanguage} changePuzzleLanguage={changePuzzleLanguage}/></label><p className="muted" style={{fontSize:14}}>{t('2 to 5 players. Rooms are private: only friends with your code or link can join.','من لاعبَين إلى 5 لاعبين. الغرف خاصة: لا ينضم إلا من لديه رمزك أو رابطك.')}</p><button className="btn" disabled={busy} onClick={()=>act('create',{kind,locale:questionLocale,mode:'multi'})}><Plus size={16}/>{t('Create room','إنشاء غرفة')}</button></section><section className="panel stack"><h2>{t('Have an invitation?','لديك دعوة؟')}</h2><label className="field">{t('Room code','رمز الغرفة')}<input value={code} maxLength={36} placeholder="ACD347" dir="ltr" autoCapitalize="characters" autoComplete="off" spellCheck={false} onChange={e=>setCode(e.target.value.toUpperCase())} onKeyDown={e=>e.key==='Enter'&&code&&act('join',{code})}/></label><p className="muted" style={{fontSize:14}}>{t('Enter the code your host shared. Join before the first round begins.','أدخل الرمز الذي شاركه المضيف وانضم قبل بدء الجولة الأولى.')}</p><button className="btn outline" disabled={busy||!code} onClick={()=>act('join',{code})}>{t('Join room','انضمام للغرفة')}<ArrowRight size={16}/></button></section></div></div>
}
