'use client';
// The game screen (/play): the waiting room, the puzzle and the results.
// The server decides who is right and when time is up. This screen shows it and asks for news.
import {HowToPlay} from './how-to-play';
import Link from 'next/link';
import { AlertDialog,AlertDialogAction,AlertDialogCancel,AlertDialogContent,AlertDialogDescription,AlertDialogFooter,AlertDialogHeader,AlertDialogTitle,AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle } from '@/components/ui/dialog';
import { normalize,reward,type Puzzle,type Token } from '@/lib/game/rules';
import {isPuzzleKey} from '@/lib/game/input';
import { ArrowRight,Check,CheckCircle2,Clock,Copy,Delete,Flag,RotateCcw,Share2,SkipForward,Trophy } from 'lucide-react';
import { useCallback,useEffect,useRef,useState } from 'react';
import {useRouter} from 'next/navigation';
import {gameErrorText, api,avatar,difficultyName,kinds,Loading,Picker,title,type Props,type RoomState } from './shared';
import {PlayerCard} from './player-card';
import {MatchBar} from './match-bar';
import {BackIcon} from './back-arrow';
import {TouchButton} from './touch-button';
// Guests keep nothing (Areej, 26 Dec 2026). A guest whose game page loads from scratch (a refresh, the
// address opened again, or the browser's back button after leaving the site) starts clean. Only the first
// game screen after the page loaded can be such a load: moving between pages inside the site does not
// reload the document, so it never counts.
let firstGameScreen=true;
// True only when this game page itself was loaded again, so a guest's old game can end.
function pageWasRefreshed(id:string){
 if(!firstGameScreen)return false;
 firstGameScreen=false;
 try{
  const entry=performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined;
  if(!entry)return false;
  const url=new URL(entry.name);
  return url.pathname==='/play'&&url.searchParams.get('id')===id;
 }catch{return false}
}
// How long to wait before asking for the room again. While an answer is showing, every phone asks at the moment the
// next puzzle is due, so all of them hold it before the round opens. The few random milliseconds keep the phones of
// one table from asking in the very same instant.
function nextAsk(state:RoomState|null){
 const {room,round}=state||{};
 if(room?.status!=='active'||!round?.endedAt||!room.resultMs)return 1200;
 const due=round.endedAt+room.resultMs-state!.serverTime+Math.random()*150;
 return Math.min(1200,Math.max(250,due));
}
// The whole screen for one room. "state" is the last answer from the server. A friends room asks again
// about every second. A solo game asks only after a move.
export function Play(props:Props){
 const {t,locale}=props;
 const [id,setId]=useState(''),[state,setState]=useState<RoomState|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[clock,setClock]=useState(Date.now()),[offset,setOffset]=useState(0),[copied,setCopied]=useState<''|'code'|'invite'>('');
 const [pollError,setPollError]=useState(''),[card,setCard]=useState<string|null>(null);
 const stopped=useRef(false),cardOpener=useRef<HTMLButtonElement|null>(null);
 const request=useRef(0),actionPending=useRef(false),latestState=useRef<RoomState|null>(null),resultHeading=useRef<HTMLHeadingElement>(null);
 // Moves this screen to another room (Play again) without a page load. The address follows so a reload stays put.
 const switchRoom=useCallback((next:string)=>{window.history.replaceState(window.history.state,'','/play?id='+encodeURIComponent(next));request.current++;latestState.current=null;stopped.current=false;setState(null);setError('');setPollError('');setCard(null);setId(next)},[]);
 // A results screen whose player was seated in the Play again room goes straight there.
 const acceptState=useCallback((next:RoomState)=>{if(next.next?.seated){switchRoom(next.next.id);return}latestState.current=next;setState(next);setOffset(next.serverTime-Date.now());setPollError('')},[switchRoom]);
 // Guest HR is counted on screen only, with the same amounts an account earns. Nothing is stored.
 const [guestHr,setGuestHr]=useState(0),[guestReset,setGuestReset]=useState(false);
 const counted=useRef(new Set<string>());
 useEffect(()=>{
  const room=new URLSearchParams(window.location.search).get('id')||'';
  if(room&&!props.signed&&pageWasRefreshed(room)){
   // Close the old guest game on the server so it does not stay open, then show a clean start.
   void api('leave',{id:room}).catch(()=>{});
   window.history.replaceState(window.history.state,'','/play');
   setGuestReset(true);return;
  }
  setId(room);
 },[props.signed]);
 // During a running friends match, leaving by the back arrow, the top menu or the logo first explains
 // the 2-minute away rule (Areej, 26 Dec 2026). leaveTo holds where the player asked to go.
 const router=useRouter();
 const [leaveTo,setLeaveTo]=useState<string|null>(null);
 const runningMatch=!!state&&state.room.mode==='multi'&&state.room.status==='active'&&state.players.some(p=>p.user===state.me&&!p.left_at);
 useEffect(()=>{
  if(!runningMatch)return;
  const guard=(event:MouseEvent)=>{
   if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
   const link=(event.target as Element|null)?.closest?.('.topbar a[href]') as HTMLAnchorElement|null;
   if(!link||link.target==='_blank')return;
   const url=new URL(link.href,window.location.href);
   if(url.origin!==window.location.origin)return;
   event.preventDefault();event.stopPropagation();
   setLeaveTo(url.pathname+url.search+url.hash);
  };
  document.addEventListener('click',guard,true);
  return()=>document.removeEventListener('click',guard,true);
 },[runningMatch]);
 const load=useCallback(async()=>{
  if(!id||actionPending.current||document.hidden)return;
  const seq=++request.current;
  try{const d=await api('room',undefined,{id});if(seq===request.current)acceptState(d)}
  catch(e){if(seq===request.current){const failure=e as Error & {status?:number};stopped.current=[401,403,404].includes(failure.status||0);
   // A player who was in a running match and is suddenly refused was away too long.
   const dropped=failure.status===403&&latestState.current?.room.mode==='multi'&&latestState.current.room.status==='active';
   setPollError(dropped?'You were away for more than 2 minutes, so you left this match.':failure.message)}}
 },[id,acceptState]);
 useEffect(()=>{
  if(!id)return;let active=true;let timer:ReturnType<typeof setTimeout>;
  let polling=false,afterMatch=0;
  stopped.current=false;
  const poll=async()=>{
   if(!active||polling||document.hidden||stopped.current)return;
   const before=latestState.current;
   polling=true;await load();polling=false;
   const current=latestState.current;
   // After a match the results screen keeps checking, more slowly and for up to ten minutes, so Play again
   // pressed by anyone at the table brings everyone along.
   const over=current?.room?.status==='finished';
   if(over)afterMatch++;
   if(active&&!document.hidden&&!stopped.current&&current?.room?.mode!=='solo'&&current?.room?.status!=='abandoned'&&!(over&&afterMatch>200))timer=setTimeout(poll,over?3000:current===before?1200:nextAsk(current));
  };
  const visibility=()=>{clearTimeout(timer);if(!document.hidden)void poll()};
  document.addEventListener('visibilitychange',visibility);
  void poll();return()=>{active=false;clearTimeout(timer);request.current++;document.removeEventListener('visibilitychange',visibility)};
 },[id,load]);
 useEffect(()=>{const timer=setInterval(()=>setClock(Date.now()),250);return()=>clearInterval(timer)},[]);
 useEffect(()=>{if(state&&(state.room.status==='finished'||state.room.status==='abandoned'||(state.round?.endedAt&&state.room.mode==='solo')))resultHeading.current?.focus()},[state?.round?.id,state?.round?.endedAt,state?.room.mode,state?.room.status]);
 // Sends one move (answer, skip, next, leave and so on) and shows the server's reply. One move at a time.
 async function action(name:string,extra:Record<string,unknown>={}){
  if(actionPending.current)return;
  actionPending.current=true;request.current++;setBusy(true);setError('');
  try{
   const result=await api(name,{id,...extra});
   if(name==='leave'){window.location.assign('/');return result}
   if(name==='answer'&&!props.signed&&result?.correct&&typeof extra.roundId==='string'&&!counted.current.has(extra.roundId)){
    const started=latestState.current?.round?.startedAt;
    counted.current.add(extra.roundId);
    if(started)setGuestHr(n=>n+reward(Math.max(0,Date.now()+offset-started)));
   }
   if(result.state){request.current++;acceptState(result.state);props.onProfileChange?.(result.state.profile)}
   else{actionPending.current=false;await load()}
   return result;
  }catch(e){setError((e as Error).message);throw e}
  finally{actionPending.current=false;setBusy(false)}
 }
 // Opens a new room for the same players and moves this screen to it.
 async function playAgain(){
  if(actionPending.current)return;
  actionPending.current=true;setBusy(true);setError('');
  try{const result=await api('rematch',{id});switchRoom(result.id)}
  catch(e){setError((e as Error).message)}
  finally{actionPending.current=false;setBusy(false)}
 }
 // Shows "Copied" for two and a half seconds.
 function flash(what:'code'|'invite'){setCopied(what);setTimeout(()=>setCopied(''),2500)}
 // Copies the room code. If the phone refuses, the code stays on screen to copy by hand.
 async function copyCode(){try{await navigator.clipboard.writeText(state?.room.code||'');flash('code')}catch{setError(t('Copy the room code shown below.','انسخ رمز الغرفة الظاهر أدناه.'))}}
 // Phones open their own share sheet (WhatsApp, Messages, Snapchat). Elsewhere the invitation is copied.
 async function share(){
  const code=state?.room.code||'',url=window.location.origin+'/j/'+code;
  const text=t('Challenge me on Hikmah! Join with code '+code+' or the link','تحدّني في حكمة! ادخل بالرمز '+code+' أو الرابط');
  if(typeof navigator.share==='function'){try{await navigator.share({text,url});return}catch(failure){if((failure as Error).name==='AbortError')return}}
  try{await navigator.clipboard.writeText(text+' '+url);flash('invite')}catch{setError(t('Copy the room code shown below.','انسخ رمز الغرفة الظاهر أدناه.'))}
 }
 if(guestReset)return <div className="panel empty stack"><h2>{t('Your guest game has ended.','انتهت لعبتك كضيف.')}</h2><p>{t('Guest games and HR are not saved when the page refreshes. Go back home to start a new game, or sign up to keep your HR.','لا تُحفظ ألعاب الضيف ونقاط HR عند تحديث الصفحة. ارجع للرئيسية لتبدأ لعبة جديدة، أو أنشئ حسابًا لتحتفظ بنقاطك.')}</p><div className="flex-row" style={{justifyContent:'center'}}><Link className="btn" href="/">{t('Back to home','العودة للرئيسية')}</Link><Link href="/login?mode=signup&next=%2F" className="btn outline">{t('Sign up','إنشاء حساب')}</Link></div></div>;
 if(!id)return <div className="panel empty"><h2>{t('Choose a game to begin.','اختر لعبة للبدء.')}</h2><Link className="btn" href="/" style={{marginTop:20}}>{t('The games','الألعاب')}</Link></div>;
 if(!state)return <div className="play-wrap">{pollError?<div className="notice error">{gameErrorText(pollError,t)}<button className="btn outline" onClick={()=>{stopped.current=false;void load()}}>{t('Retry','إعادة المحاولة')}</button><Link href="/multiplayer">{t('Return to rooms','العودة للغرف')}</Link></div>:<Loading t={t}/>}</div>;
 const {room,round,players,me}=state,isMulti=room.mode==='multi',serverNow=clock+offset,won=players.find(p=>p.user===round?.winner),meP=players.find(p=>p.user===me);const ended=room.status==='finished'||room.status==='abandoned';
 // Before the match starts, someone who left the room is simply gone: the lobby lists only who is here now.
 const present=players.filter(p=>!p.left_at),table=room.status==='waiting'?present:players;
 // Players at the table whose screens have gone silent. Everyone sees the countdown; they leave by themselves when it runs out.
 const awayLeft=(p:{last_seen:number})=>Math.max(0,Math.ceil(((room.awayMs||120000)-(serverNow-p.last_seen))/1000));
 const awayClock=(p:{last_seen:number})=>{const n=awayLeft(p);return Math.floor(n/60)+':'+String(n%60).padStart(2,'0')};
 const away=isMulti&&room.status==='active'?players.filter(p=>!p.left_at&&p.user!==me&&serverNow-p.last_seen>10000):[];
 // Only players who stayed to the end can take the match; someone who left keeps their round wins on the board but not the result.
 const contenders=players.filter(p=>!p.forfeited),best=Math.max(0,...contenders.map(p=>p.wins)),leaders=room.forfeit?contenders:best>0?contenders.filter(p=>p.wins===best):[];
 // The way back. During a running match, going back does not leave at once, but after 2 minutes away
 // the player is out of the match, so the arrow says so first (Areej, 26 Dec 2026).
 const backHref=isMulti?'/multiplayer':'/',backText=isMulti?t('Play together','العب مع الأصدقاء'):t('The games','الألعاب'),arabic=locale==='ar';
 const inMatch=runningMatch;
 const back=<>{inMatch?<button className="back-link" onClick={()=>setLeaveTo(backHref)}><BackIcon arabic={arabic} size={15}/>{backText}</button>:<Link className="back-link" href={backHref}><BackIcon arabic={arabic} size={15}/>{backText}</Link>}
  <AlertDialog open={inMatch&&!!leaveTo} onOpenChange={open=>{if(!open)setLeaveTo(null)}}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{t('Leave the page during the match?','مغادرة الصفحة أثناء المباراة؟')}</AlertDialogTitle><AlertDialogDescription>{t('The match keeps going without you. If you are away for more than 2 minutes, you leave the match. Your completed rounds stay saved.','المباراة تستمر بدونك. إذا غبت أكثر من دقيقتين تخرج من المباراة. تبقى نتائج جولاتك المكتملة محفوظة.')}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>{t('Stay in the match','البقاء في المباراة')}</AlertDialogCancel><AlertDialogAction onClick={()=>{const to=leaveTo;setLeaveTo(null);if(to)router.push(to)}}>{t('Leave the page','مغادرة الصفحة')}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog></>;
 const guestNote=!props.signed&&!isMulti&&<div className="notice guest-note" role="status"><p><strong>{t('Playing as a guest','تلعب كضيف')} · <span dir="ltr">{guestHr} HR</span></strong></p><p>{t('Guest games and HR are lost when you refresh or close the page. Sign up to keep your HR.','تضيع ألعاب الضيف ونقاط HR عند تحديث الصفحة أو إغلاقها. أنشئ حسابًا لتحتفظ بنقاطك.')}</p><div className="notice-actions"><Link href="/login?mode=signup&next=%2F" className="btn">{t('Sign up','إنشاء حساب')}</Link></div></div>;
 return <>{back}{!ended&&guestNote}{(error||pollError)&&<div className="notice error" role="alert" style={{marginBottom:20}}>{gameErrorText(error||pollError,t)}</div>}<p className="sr-only" role="status">{busy?t('Saving your move…','جارٍ حفظ خطوتك…'):round?.endedAt&&round.solution?t('Correct answer: ','الإجابة الصحيحة: ')+round.solution:''}</p><div className={isMulti?'room-layout':'play-wrap'}><div>{room.status==='waiting'?<div className="panel stack"><p className="eyebrow">{t('YOUR ROOM IS READY','غرفتك جاهزة')}</p><h1 style={{fontSize:40}}>{title(room.kind,locale)}</h1><p>{t('Invite your friends. A little friendly competition awaits.','ادعُ أصدقاءك واستعدوا للتحدي.')}</p><div><p className="muted" style={{fontSize:14}}>{t('Room code','رمز الغرفة')}</p><div className="room-code" dir="ltr">{room.code}</div></div><div className="flex-row"><button className="btn" onClick={share}><Share2 size={16}/>{copied==='invite'?t('Invitation copied','تم نسخ الدعوة'):t('Invite friends','ادعُ أصدقاءك')}</button><button className="btn outline" onClick={copyCode}><Copy size={16}/>{copied==='code'?t('Copied','تم النسخ'):t('Copy code','نسخ الرمز')}</button></div><p className="sr-only" role="status">{copied==='invite'?t('Invitation copied','تم نسخ الدعوة'):copied==='code'?t('Copied','تم النسخ'):''}</p><section className="lobby-roster" aria-labelledby="lobby-roster-heading"><h2 id="lobby-roster-heading" className="eyebrow">{t('In the room','في الغرفة')} <span dir="ltr">{present.length} / {room.maxPlayers||5}</span></h2><ul aria-live="polite">{present.map(p=><li key={p.user}>{avatar(p)}<span><strong>{p.name}{p.user===me?' ('+t('you','أنت')+')':''}</strong><small className="muted">{p.user===room.host?t('Host','المضيف'):t('Player','لاعب')}</small></span></li>)}</ul>{present.length<2&&<p className="muted" style={{fontSize:14}}>{t('Waiting for friends to join. They appear here as soon as they do.','بانتظار انضمام أصدقائك. سيظهرون هنا فور انضمامهم.')}</p>}</section>{me===room.host?<div className="room-setup"><label className="field">{t('Game','اللعبة')}<Picker label={t('Game','اللعبة')} value={room.kind} onChange={kind=>action('configure',{kind,locale:room.locale}).catch(()=>{})} items={kinds.map(k=>[k,title(k,locale)])}/></label><label className="field">{t('Puzzle language','لغة الألغاز')}<Picker label={t('Puzzle language','لغة الألغاز')} value={room.locale} onChange={value=>action('configure',{kind:room.kind,locale:value}).catch(()=>{})} items={[['en','English'],['ar','العربية']]}/></label></div>:<p className="muted" style={{fontSize:14}}>{t('Puzzle language: ','لغة الألغاز: ')}{room.locale==='ar'?'العربية':'English'}</p>}<div className="notice">{t(room.total+' rounds, the same puzzle for everyone. The first correct answer wins the round. A round ends when the timer runs out, or sooner if everyone is out of tries or skips it. If only one player is left, the match ends and that player wins.',room.total+' جولات واللغز نفسه للجميع. أول إجابة صحيحة تفوز بالجولة. تنتهي الجولة بانتهاء الوقت، أو قبله إذا نفدت محاولات الجميع أو تخطّوها. إذا بقي لاعب واحد تنتهي المباراة ويفوز.')}</div>{me===room.host?<button className="btn" disabled={busy||present.length<2} onClick={()=>action('start').catch(()=>{})}>{t('Start match','ابدأ المباراة')}<ArrowRight size={16}/></button>:<p className="muted">{t('Waiting for the host to start.','بانتظار المضيف لبدء المباراة.')}</p>}</div>:ended?<div className="panel results"><Trophy size={42} style={{margin:'auto'}}/><p className="eyebrow" style={{marginTop:24}}>{t('MATCH COMPLETE','اكتملت المباراة')}</p><h1 ref={resultHeading} tabIndex={-1}>{isMulti?(leaders.length===1?(leaders[0].user===me?t('You win!','فزت!'):t(leaders[0].name+' wins.','الفائز: '+leaders[0].name)):leaders.length>1?t('A shared victory.','تعادل.'):t('No winner this time.','لا يوجد فائز هذه المرة.')):t('A little wiser.','حكمة جديدة.')}</h1>{room.forfeit&&<p className="muted">{t('The other players left, so the match ended early.','غادر بقية اللاعبين، فانتهت المباراة مبكرًا.')}</p>}<div className="result-num">{meP?.wins||0}<span style={{fontSize:26,opacity:.5}}> / {room.total}</span></div><p className="muted">{t('rounds solved','جولات محلولة')}</p><p style={{margin:'20px 0'}}>{state.profile?t('Your progress and HR have been saved.','تم حفظ تقدمك ومكافآت HR.'):<><strong>{t('You won '+guestHr+' HR as a guest.','ربحت '+guestHr+' HR كضيف.')}</strong> {t('Guest results are not saved, and this one is gone when you leave this page. Sign up so your next games keep their HR.','نتائج الضيف لا تُحفظ، وستضيع هذه النتيجة عند مغادرة الصفحة. أنشئ حسابًا لتحتفظ ألعابك القادمة بنقاطها.')}</>}</p>{!state.profile&&<div className="flex-row" style={{justifyContent:'center',marginBottom:16}}><Link href="/login?mode=signup&next=%2F" className="btn">{t('Sign up','إنشاء حساب')}</Link></div>}<div className="flex-row" style={{justifyContent:'center'}}>{isMulti?state.next&&!state.next.open?<Link className="btn" href="/multiplayer">{t('New room','غرفة جديدة')}<RotateCcw size={16}/></Link>:<button className="btn" disabled={busy} onClick={()=>void playAgain()}>{state.next?t('Join your friends','انضم لأصدقائك'):t('Play again','العب مجددًا')}<RotateCcw size={16}/></button>:<Link className="btn" href="/">{t('Back to home','العودة للرئيسية')}</Link>}<Link className="btn outline" href="/profile">{t('My journey','رحلتي')}</Link></div></div>:round?<>{away.map(p=><div className="notice away-notice" role="status" key={p.user}>
  <span><strong>{p.name}</strong> {t('lost connection. They leave the match in','انقطع اتصاله. يخرج من المباراة خلال')} <strong dir="ltr">{awayClock(p)}</strong>{t(' if they do not come back.',' إن لم يعد.')}</span>
 </div>)}{isMulti?<MatchBar t={t} locale={locale} state={state} serverNow={serverNow}/>:<><div className="game-status"><span>{title(room.kind,locale)} <span className="muted">/ {round.number} {t('of','من')} {room.total}</span></span><div className="flex-row"><Clock size={16}/><span>{round.deadline?Math.max(0,Math.ceil((round.deadline-serverNow)/1000)):Math.max(0,Math.floor(((round.endedAt||serverNow)-round.startedAt)/1000))}{t('s',' ث')}</span></div></div><div className="game-status"><div className="progress-dots">{Array.from({length:room.total},(_,i)=><span className={i<round.number?'done':''} key={i}/>)}</div><span className="muted" style={{fontSize:12}}>{room.locale==='en'?'English':'العربية'}</span></div></>}<PuzzleBoard key={round.id} puzzle={round.puzzle} t={t} disabled={busy||!!round.endedAt||round.submitted||serverNow<round.startedAt} onSubmit={answer=>action('answer',{roundId:round.id,answer})} ended={!!round.endedAt} pending={busy} guessesLeft={round.guessesLeft} submittedChoice={round.submittedChoice} correctChoice={round.correctChoice}/>{serverNow<round.startedAt&&<div className="notice" style={{marginTop:16}}>{t('Get ready','استعد')}... {Math.ceil((round.startedAt-serverNow)/1000)}</div>}{round.endedAt?<div className="panel stack" style={{marginTop:18}}><div className="flex-row"><CheckCircle2 size={23}/><h2 ref={resultHeading} tabIndex={-1} style={{fontSize:26}}>{round.winner?(isMulti?t((won?.name||'Player')+' solved it first.','أول من حل اللغز: '+(won?.name||'لاعب')):t('Well discovered.','أحسنت.')):round.outcome==='skipped'?t('A new thought awaits.','حكمة أخرى بانتظارك.'):isMulti?(round.outcome==='timeout'?t('Time is up. Nobody solved it.','انتهى الوقت. لم يحلّها أحد.'):t('Nobody solved it. No points this round.','لم يحلّها أحد. لا نقاط في هذه الجولة.')):t('A lesson for next time.','حكمة للمرة القادمة.')}</h2></div><p dir={room.locale==='ar'?'rtl':'ltr'}>{isMulti&&!round.winner&&<span className="muted" dir={locale==='ar'?'rtl':'ltr'}>{t('The answer: ','الإجابة: ')}</span>}{round.solution}</p>{round.explanation&&<p className="muted" dir={room.locale==='ar'?'rtl':'ltr'}>{round.explanation}</p>}{isMulti?<p className="muted">{t('Next round in','الجولة التالية خلال')} {Math.max(0,Math.ceil((round.endedAt+(room.resultMs||6000)-serverNow)/1000))}{t('s',' ث')}</p>:<button className="btn" disabled={busy} onClick={()=>action('next').catch(()=>{})}>{busy?t('Preparing…','جارٍ التحضير…'):round.number>=room.total?t('View results','عرض النتائج'):t('Next puzzle','اللغز التالي')}<ArrowRight size={16}/></button>}</div>:<div className="flex-row spread" style={{marginTop:20}}>{!isMulti&&state.profile?<button className="btn outline" disabled={busy||state.profile.balance<5} onClick={()=>action('skip',{roundId:round.id}).catch(()=>{})}>{t('Skip','تخطي')} · 5 HR</button>:<span className="muted" style={{fontSize:14}}>{round.passed?t('You skipped this round. Waiting for the others.','تخطّيت هذه الجولة. بانتظار البقية.'):round.submitted?(round.guessesLeft===0?t('No guesses left. Wait for the round to finish.','نفدت محاولاتك. انتظر انتهاء الجولة.'):t('Answer received. Waiting for the round to finish.','تم استلام الإجابة. بانتظار انتهاء الجولة.')):isMulti?t('First correct solution wins.','أول حل صحيح يفوز.'):t('Take your time.','خذ وقتك.')}</span>}{isMulti&&!round.submitted&&serverNow>=round.startedAt&&<button className="btn outline" disabled={busy} title={t('Give up this round. It ends early if everyone skips, with no points.','تتنازل عن هذه الجولة. تنتهي مبكرًا إذا تخطّاها الجميع، بلا نقاط.')} onClick={()=>action('pass',{roundId:round.id}).catch(()=>{})}><SkipForward size={16} aria-hidden="true"/>{t('Skip round','تخطي الجولة')}</button>}<Report puzzle={round.puzzle} t={t} signed={props.signed}/></div>}</>:<Loading t={t}/>}<div className="flex-row" style={{marginTop:24}}><HowToPlay t={t}/><AlertDialog><AlertDialogTrigger asChild><button className="back-link">{t('Leave game','مغادرة اللعبة')}</button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{t('Leave this game?','مغادرة هذه اللعبة؟')}</AlertDialogTitle><AlertDialogDescription>{inMatch?t('You will be out of this match and cannot come back to it. ','ستخرج من هذه المباراة ولن تستطيع العودة إليها. '):''}{t('Completed rounds and earned HR will remain saved.','ستبقى نتائج الجولات المكتملة ومكافآت HR محفوظة.')}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>{t('Stay','البقاء')}</AlertDialogCancel><AlertDialogAction onClick={()=>action('leave').catch(()=>{})}>{t('Leave','مغادرة')}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog></div></div>{isMulti&&<aside className="panel" style={{alignSelf:'start'}}><p className="eyebrow">{t('AT THE TABLE','اللاعبون')}</p>{table.map(p=><button type="button" className="player-row player-open" key={p.user} onClick={event=>{cardOpener.current=event.currentTarget;setCard(p.user)}} aria-haspopup="dialog" aria-label={t('View player: ','عرض اللاعب: ')+p.name}>{avatar(p)}<div style={{flex:1}}><strong style={{fontSize:14}}>{p.name}{p.user===me?' ('+t('you','أنت')+')':''}</strong><p className="muted" style={{fontSize:12}}>{p.left_at?t('Left','غادر'):room.status==='active'&&p.user!==me&&serverNow-p.last_seen>10000?t('Connection lost · leaves in ','انقطع الاتصال · يغادر خلال ')+awayClock(p):room.status==='active'&&round&&!round.endedAt&&p.done?t('Done this round','أنهى هذه الجولة'):p.user===room.host?t('Host','المضيف'):t('Player','لاعب')}</p></div><span>{p.wins}</span></button>)}<PlayerCard roomId={room.id} player={players.find(p=>p.user===card)||null} onClose={()=>setCard(null)} returnFocus={()=>cardOpener.current?.focus()} t={t}/><p className="muted" style={{fontSize:12,marginTop:20}}>{t('One round, one winner. Tied match scores share the result.','كل جولة لها فائز واحد. عند تساوي النقاط تنتهي المباراة بالتعادل.')}</p></aside>}</div></>
}
// One puzzle of any of the three games. It collects the answer and passes it up. It never knows the
// right answer before the round ends.
export function PuzzleBoard({puzzle:p,t,disabled,onSubmit,ended,pending=false,guessesLeft=null,submittedChoice=null,correctChoice=null}:{puzzle:Puzzle;t:Props['t'];disabled:boolean;onSubmit:(v:unknown)=>Promise<any>;ended:boolean;pending?:boolean;guessesLeft?:number|null;submittedChoice?:number|null;correctChoice?:number|null}){
 const boardHeading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{boardHeading.current?.focus()},[p.id]);
 const [choice,setChoice]=useState<number|null>(null),[letters,setLetters]=useState<number[]>([]),[mappings,setMappings]=useState<Record<string,string>>({}),[selected,setSelected]=useState<number|null>(p.tokens?.find(t=>t.code)?.code||null),[message,setMessage]=useState(''),[rejected,setRejected]=useState<string|null>(null);
 const enter=useCallback((c:string)=>{if(disabled)return;if(p.kind==='letters'){if(c==='Backspace'){setLetters(a=>a.slice(0,-1));return}setLetters(a=>{const i=p.bank?.findIndex((v,i)=>normalize(v)===normalize(c)&&!a.includes(i))??-1;return i>=0&&a.length<(p.length||0)?[...a,i]:a})}else if(p.kind==='cryptogram'&&selected){if(c==='Backspace'||c==='Delete')setMappings(m=>({...m,[selected]:''}));else if(/^\p{L}$/u.test(c))setMappings(m=>({...m,[selected]:normalize(c)}))}},[disabled,p,selected]);
 // The same as enter, for a finger on a key. It returns how to take the key back, for a touch that becomes a scroll.
 function pressKey(c:string,index?:number){
  if(disabled)return;
  if(p.kind==='letters'){
   if(index===undefined){const last=letters.at(-1);enter(c);return()=>setLetters(a=>last===undefined||a.includes(last)||a.length>=(p.length||0)?a:[...a,last])}
   if(letters.includes(index)||letters.length>=(p.length||0))return;
   setLetters(a=>!a.includes(index)&&a.length<(p.length||0)?[...a,index]:a);
   return()=>setLetters(a=>a.filter(i=>i!==index));
  }
  if(!selected)return;
  const code=selected,old=mappings[code]||'',next=c==='Backspace'?'':normalize(c);
  enter(c);
  return()=>setMappings(m=>(m[code]||'')===next?{...m,[code]:old}:m);
 }
 // Lets a computer keyboard fill the tiles, unless the player is typing somewhere else.
 function onPuzzleKey(e:React.KeyboardEvent<HTMLDivElement>){if(disabled||(e.target as HTMLElement).closest('input,textarea,select,[contenteditable=true],[role=dialog],[role=alertdialog]'))return;if(isPuzzleKey(e.key,p.kind,e.metaKey||e.ctrlKey||e.altKey)){e.preventDefault();enter(e.key)}}
 // The answer as it would be sent. A wrong guess is remembered so the identical answer cannot be sent twice and cost another guess.
 // The button is only aria-disabled then: it keeps focus, so typing a new answer still works.
 const word=letters.map(i=>p.bank?.[i]).join(''),attempt=p.kind==='letters'?word:p.kind==='cryptogram'?JSON.stringify(Object.entries(mappings).filter(([,v])=>v).sort()):null;
 const repeat=attempt!==null&&attempt===rejected;
 // Sends the answer. A wrong guess leaves the letters in place, so the player can fix them.
 async function submitAnswer(){if(repeat)return;setMessage('');try{const result=await onSubmit(p.kind==='mcq'?choice:p.kind==='letters'?word:mappings);if(result&&!result.correct&&!result.closed){setRejected(attempt);setMessage(p.kind==='mcq'?t('Not quite. Wait for the round result.','ليست الإجابة الصحيحة. انتظر نتيجة الجولة.'):t('Not quite. Change your answer and try again.','ليس تمامًا. غيّر إجابتك وحاول مجددًا.'))}}catch{}}
 // One Cryptogram square: a plain sign, or a numbered box the player can select.
 function tile(token:Token,i:number){if(token.code===null)return <span key={i}>{token.symbol}</span>;return <TouchButton key={i} aria-label={t('Code ','الرمز ')+token.code+', '+(mappings[token.code]||t('empty','فارغ'))} aria-pressed={selected===token.code} disabled={disabled} className={'tile cipher '+(selected===token.code?'selected':'')} onPress={()=>{if(disabled)return;const old=selected;setSelected(token.code);return()=>setSelected(now=>now===token.code?old:now)}}>{mappings[token.code]||''}<small>{token.code}</small></TouchButton>}
 // Keeps each word's squares together, so a word never breaks across two lines.
 function tokenWords(tokens:Token[]){const words:Token[][]=[[]];tokens.forEach(t=>{if(t.code===null&&t.symbol===' ')words.push([]);else words[words.length-1].push(t)});return words.map((w,i)=><span className="word-group" key={i}>{w.map(tile)}</span>)}
 const full=p.kind==='mcq'?choice!==null:p.kind==='letters'?letters.length===p.length:p.tokens?.every(t=>t.code===null||mappings[t.code]);
 return <div className="panel puzzle-panel" onKeyDown={onPuzzleKey} aria-busy={pending} lang={p.locale} dir={p.locale==='ar'?'rtl':'ltr'}><p className="eyebrow">{p.kind==='mcq'?t('CHOOSE THE RIGHT ANSWER','اختر الإجابة الصحيحة'):p.kind==='letters'?t('COMPLETE THE PROVERB','أكمل المثل'):t('EVERY NUMBER HIDES A LETTER','وراء كل رقم حرف')}{p.difficulty&&<span className={'level level-'+p.difficulty}> · {difficultyName(p.difficulty,t)}</span>}</p>{p.kind!=='cryptogram'?<h2 ref={boardHeading} tabIndex={-1}>{p.prompt}</h2>:<h2 ref={boardHeading} tabIndex={-1} className="sr-only">{t('Solve the cryptogram','حل الشفرة')}</h2>}{p.kind==='mcq'?<div className="choices" role="group" aria-label={t('Answer choices','خيارات الإجابة')}>{p.choices.map((c,i)=>{
   const correct=correctChoice===i, wrong=submittedChoice===i&&!correct;
   const selected=(submittedChoice??choice)===i;
   const style=correct?'correct':wrong?'incorrect':selected&&!ended?'selected':'';
   return <button key={i} className={'choice '+style} aria-pressed={selected} disabled={disabled} onClick={()=>setChoice(i)}>
     <b>{String.fromCharCode(65+i)}</b><span>{c}</span>
     {correct&&<strong>{t('✓ Correct','✓ صحيح')}</strong>}{wrong&&<strong>{t('✗ Incorrect','✗ خطأ')}</strong>}
   </button>;
 })}</div>:p.kind==='letters'?<><div className="tiles">{Array.from({length:p.length||0},(_,i)=><button aria-label={t('Clear letter ','حذف الحرف ')+(i+1)+': '+(letters[i]!==undefined?p.bank?.[letters[i]]:t('empty','فارغ'))} key={i} disabled={disabled} aria-disabled={letters[i]===undefined} className="tile" onClick={()=>setLetters(a=>a.filter((_,j)=>j!==i))}>{letters[i]!==undefined?p.bank?.[letters[i]]:''}</button>)}</div><div className="keyboard">{p.bank?.map((c,i)=><TouchButton key={i} disabled={disabled} aria-disabled={letters.includes(i)} style={{opacity:letters.includes(i)?.4:1}} onPress={()=>pressKey(c,i)}>{c}</TouchButton>)}<TouchButton aria-label={t('Remove last letter','حذف آخر حرف')} onPress={()=>pressKey('Backspace')} disabled={disabled}><Delete size={16} style={{margin:'auto'}}/></TouchButton></div></>:<><div className="cipher-board">{tokenWords(p.tokens||[])}</div><div style={{maxWidth:560,margin:'auto'}}>{p.clues?.map((c,i)=><div className="clue-row" key={i}><span>{c.hint}</span><span className="word-group">{c.tokens.map(tile)}</span></div>)}</div>{!ended&&<><p className="muted" style={{marginTop:20,fontSize:14}}>{t('Select a numbered tile, then type a letter. Matching numbers update together.','اختر خانة مرقمة ثم اكتب حرفًا. تتحدث جميع الخانات التي تحمل الرقم نفسه.')}</p><div className="keyboard">{Array.from(p.locale==='ar'?'ابتثجحخدذرزسشصضطظعغفقكلمنهويءؤئة':'ABCDEFGHIJKLMNOPQRSTUVWXYZ').map(c=><TouchButton disabled={disabled} key={c} onPress={()=>pressKey(c)}>{c}</TouchButton>)}<TouchButton disabled={disabled} onPress={()=>pressKey('Backspace')} aria-label={t('Delete letter','حذف الحرف')}><Delete size={16} style={{margin:'auto'}}/></TouchButton></div></>}</>}{!ended&&<button className="btn" style={{minWidth:200,opacity:repeat?.5:undefined}} disabled={disabled||!full} aria-disabled={repeat||undefined} onClick={submitAnswer}>{pending?t('Checking…','جارٍ التحقق…'):t('Check answer','تحقق من الإجابة')}<Check size={17}/></button>}{guessesLeft!==null&&!ended&&<p role="status">{t('Guesses left','المحاولات المتبقية')} · {guessesLeft}</p>}{message&&!ended&&<p role="status" className="notice" style={{marginTop:20}}>{message}</p>}</div>
}
// The "Report a puzzle" link and its form, for signed-in players. Reports appear in /admin.
export function Report({puzzle,t,signed}:{puzzle:Puzzle;t:Props['t'];signed:boolean}){const [open,setOpen]=useState(false),[message,setMessage]=useState(''),[status,setStatus]=useState(''),[busy,setBusy]=useState(false);if(!signed)return null;async function send(){setBusy(true);try{await api('report',{contentId:puzzle.id,message});setStatus(t('Report received. Thank you.','تم استلام البلاغ. شكرًا.'));setMessage('')}catch(e){setStatus((e as Error).message)}finally{setBusy(false)}}return <><button className="play-link muted" style={{fontWeight:400,fontSize:12}} onClick={()=>setOpen(true)}><Flag size={13}/>{t('Report a puzzle','الإبلاغ عن لغز')}</button><Dialog open={open} onOpenChange={setOpen}><DialogContent><DialogHeader><DialogTitle>{t('Something not quite right?','هل توجد مشكلة؟')}</DialogTitle><DialogDescription>{t('Tell us about an incorrect answer, unclear clue or translation.','أخبرنا عن إجابة خاطئة أو تلميح غير واضح أو مشكلة في الترجمة.')}</DialogDescription></DialogHeader><label className="field">{t('Your feedback','ملاحظتك')}<textarea value={message} rows={4} maxLength={1000} onChange={e=>setMessage(e.target.value)}/></label>{status&&<p role="status">{status}</p>}<button className="btn" disabled={busy||message.trim().length<5} onClick={send}>{t('Send report','إرسال البلاغ')}</button></DialogContent></Dialog></>}
