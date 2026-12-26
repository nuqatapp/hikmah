'use client';
// The frame around every game screen: the menu on top, the links at the bottom, and the chosen screen between them.
// Each page in app/ gives a "view" name, and this file opens the matching screen from components/hikmah/.
import Link from 'next/link';
import {SignInLink} from '@/components/hikmah/sign-in-link';
import { Admin } from '@/components/hikmah/admin';
import { Home } from '@/components/hikmah/home';
import { Journey } from '@/components/hikmah/journey';
import { Leaderboard } from '@/components/hikmah/leaderboard';
import { Lobby } from '@/components/hikmah/lobby';
import { Play } from '@/components/hikmah/play';
import { Preferences } from '@/components/hikmah/preferences';
import { api,gameErrorText,kinds,title,type ActiveGame,type Profile,type PuzzleLanguage,type View } from '@/components/hikmah/shared';
import { type Locale } from '@/lib/game/rules';
import {readPreference,writePreference,useUiLocale} from '@/components/hikmah/use-locale';
import {LegalLinks} from '@/components/hikmah/legal-links';
import {BrandLogo} from '@/components/hikmah/brand-logo';
import {StorageNotice} from '@/components/hikmah/storage-notice';
import {AccountOnboarding} from '@/components/hikmah/account-onboarding';
import {neutralName,needsNicknameOnly} from '@/lib/account-first-visit';
import {AccountMenu} from '@/components/hikmah/account-menu';
import { ArrowRight,Coins,Moon,Settings,Sun,User } from 'lucide-react';
import { useCallback,useEffect,useRef,useState } from 'react';
import {cleanHomeAddress} from '@/lib/auth-leftovers';
// Loads the player's dashboard once and hands it to the open screen. A signed-in player who has not accepted
// the current terms sees AccountOnboarding first, on every screen except Settings. A Google player whose
// nickname was never saved is asked for it again (see lib/account-first-visit.ts).
export default function Hikmah({view='home',signedInitially=false,invite}:{view?:View;signedInitially?:boolean;invite?:string}){
 const {locale,setLocale,dark,setDark}=useUiLocale();
 const [puzzleLanguage,setPuzzleLanguage]=useState<PuzzleLanguage>('auto'),[data,setData]=useState<any>(null),[error,setError]=useState('');
 const [erasure,setErasure]=useState('');
 const t=(en:string,ar:string)=>locale==='ar'?ar:en;
 const checked=useRef(0);
 const refresh=useCallback(async()=>{checked.current=Date.now();try{const d=await api('dashboard');setData(d);setError('')}catch(e){setError((e as Error).message)}},[]);
 useEffect(()=>{const saved=readPreference('hikmah_question_language','');
  // Previously English was saved automatically, while Arabic required a choice.
  setPuzzleLanguage(saved==='en'||saved==='ar'||saved==='auto'?saved:readPreference('hikmah_questions','')==='ar'?'ar':'auto');
  const tidy=cleanHomeAddress(window.location.href);if(tidy)window.history.replaceState(null,'',tidy);
  const status=new URLSearchParams(window.location.search).get('erasure');if(status==='completed'||status==='pending'){setErasure(status);const url=new URL(window.location.href);url.searchParams.delete('erasure');window.history.replaceState(null,'',url.pathname+url.search+url.hash)}refresh()},[refresh]);

 useEffect(()=>{const context=(document as any).modelContext;if(!context?.registerTool)return;const lifecycle=new AbortController();try{Promise.resolve(context.registerTool({name:'start_solo_game',title:'Start a Hikmah solo game',description:'Create a ten-puzzle solo game and open its play screen. Existing active solo games must be finished or left first.',inputSchema:{type:'object',properties:{game:{type:'string',enum:['letters','mcq','cryptogram']},language:{type:'string',enum:['en','ar']}},required:['game','language'],additionalProperties:false},annotations:{readOnlyHint:false},async execute(input:any){if(!input||!kinds.includes(input.game)||!['en','ar'].includes(input.language))throw new Error('Choose a valid game and language.');const result=await api('create',{kind:input.game,locale:input.language,mode:'solo'});window.location.assign('/play?id='+result.id);return {id:result.id,status:'created',path:'/play?id='+result.id};}},{signal:lifecycle.signal})).catch(()=>{})}catch{}return()=>lifecycle.abort()},[]);
 useEffect(()=>{
  const onPageShow=(event:PageTransitionEvent)=>{if(event.persisted)void refresh()};
  // A tab left open keeps the account state from when it loaded. Check again when
  // the visitor comes back to it, at most once a minute.
  const onVisible=()=>{if(document.visibilityState!=='visible'||Date.now()-checked.current<60_000)return;void refresh()};
  window.addEventListener('pageshow',onPageShow);
  document.addEventListener('visibilitychange',onVisible);
  window.addEventListener('focus',onVisible);
  return()=>{window.removeEventListener('pageshow',onPageShow);document.removeEventListener('visibilitychange',onVisible);window.removeEventListener('focus',onVisible)};
 },[refresh]);
 const active:ActiveGame[]=data?.active||[];
 // The server already knows whether this visitor has a session. Until the profile
 // arrives, a signed-in visitor must not be offered "Sign in".
 const signed=data?.signedIn??signedInitially;const p:Profile|null=data?.profile||null;
 // A Google player whose nickname was never saved (for example the page was reloaded after the name was
 // refused) still has the neutral "Player N" name. Ask for the nickname again. Hikmah's own email accounts
 // chose their nickname at sign-up, so the server offers no provider name for them and they are not asked.
 const [providerName,setProviderName]=useState<string|null|undefined>(undefined);
 const nameMissing=signed&&!!data?.consent?.accepted&&!!p&&neutralName.test(p.name);
 useEffect(()=>{if(!nameMissing||providerName!==undefined)return;let live=true;fetch('/api/account/suggested-name',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(d=>{if(live)setProviderName(typeof d?.name==='string'?d.name:null)}).catch(()=>{if(live)setProviderName(null)});return()=>{live=false}},[nameMissing,providerName]);
 const askNicknameOnly=needsNicknameOnly({signed,consentAccepted:!!data?.consent?.accepted,name:p?.name,providerName})&&view!=='settings';
 const onProfileChange=useCallback((profile:Profile|null)=>setData((previous:any)=>({...previous,profile})),[]);
 const questionLocale=puzzleLanguage==='auto'?locale:puzzleLanguage;
 // Remembers the language of the puzzles. It can differ from the language of the buttons.
 function changePuzzleLanguage(value:PuzzleLanguage){
  setPuzzleLanguage(value);
  writePreference('hikmah_question_language',value);
 }
 const props={locale,t,questionLocale,puzzleLanguage,changePuzzleLanguage,profile:p,signed,refresh,onProfileChange};
 return <div className="shell" dir={locale==='ar'?'rtl':'ltr'}><a className="skip-link" href="#main-content">{t('Skip to content','انتقل إلى المحتوى')}</a><header className="topbar"><Link className="brand" href="/" aria-label={t("Hikmah home","حكمة — الرئيسية")}><BrandLogo arabic={locale==='ar'}/></Link><nav className="nav" aria-label={t('Main navigation','القائمة الرئيسية')}>{([['home','/',t('The games','الألعاب')],['multiplayer','/multiplayer',t('Play together','العب مع الأصدقاء')],['leaderboard','/leaderboard',t('Leaderboard','المتصدرون')],['profile','/profile',t('My journey','رحلتي')]] as string[][]).map(([v,href,name])=><Link key={v} className={view===v?'active':''} aria-current={view===v?'page':undefined} href={href}>{name}</Link>)}</nav>{!signed&&<div className="auth-links"><SignInLink signup className="btn" target="_top">{t('Sign up','إنشاء حساب')}</SignInLink><SignInLink className="btn outline" target="_top">{t('Sign in','دخول')}</SignInLink></div>}<div className="top-actions"><button className="icon-btn" onClick={()=>setLocale(locale==='en'?'ar':'en')} aria-label={t('Switch to Arabic','التغيير إلى الإنجليزية')}>{locale==='en'?'ع':'EN'}</button><button className="icon-btn hide-mobile" onClick={()=>setDark(!dark)} aria-label={t('Toggle dark theme','تغيير المظهر')}>{dark?<Sun size={17}/>:<Moon size={17}/>}</button>{p?<Link className="balance" href="/profile"><Coins size={15}/><strong>{p.balance}</strong> HR</Link>:signed?<Link className="btn outline" href="/profile" aria-label={t('My journey','رحلتي')} aria-busy={!data}><User size={15}/><span className="account-label">{t('My journey','رحلتي')}</span></Link>:null}{p?<AccountMenu t={t} profile={p} arabic={locale==='ar'}/>:<Link className="icon-btn" href="/settings" aria-label={t('Settings','الإعدادات')}><Settings size={16}/></Link>}</div></header><main className="main" id="main-content" tabIndex={-1}>{erasure&&<div className="notice" role="status" style={{marginBottom:24}}>{erasure==='completed'?t('Your account and game data have been deleted.','تم حذف حسابك وبيانات اللعب.'):t('Your game data has been removed. Login or file cleanup is still pending and will be retried. Contact Nuqat.app@gmail.com if you need help.','تمت إزالة بيانات اللعب. لا يزال حذف بيانات الدخول أو الملفات قيد المعالجة وستعاد المحاولة. للمساعدة تواصل عبر Nuqat.app@gmail.com.')} <button onClick={()=>setErasure('')}>{t('Dismiss','إغلاق')}</button></div>}{error&&<div className="notice error service-notice" role="alert"><span>{gameErrorText(error,t)}</span><button onClick={refresh}>{t('Retry','إعادة المحاولة')}</button></div>}{signed&&view!=='play'&&view!=='settings'&&active.length>0&&<section className="notice unfinished" aria-label={t('Games in progress','الألعاب الجارية')}>
  <strong>{t('Pick up where you left off','كمّل من وين وقفت')}</strong>
  <div className="flex-row">{active.map(game=><Link key={game.id} href={'/play?id='+encodeURIComponent(game.id)}>
   {t('Resume game','تابع اللعبة')} · {title(game.kind,locale)} · {game.mode==='multi'?t('Friends','الأصدقاء'):t('Solo','فردي')}<ArrowRight size={16}/>
  </Link>)}</div>
 </section>}{signed&&data?.consent&&!data.consent.accepted&&view!=='settings'?<AccountOnboarding t={t} profile={p} onProfileChange={onProfileChange} onAccepted={refresh}/>:askNicknameOnly?<AccountOnboarding t={t} profile={p} onProfileChange={onProfileChange} onAccepted={refresh} consentDone/>:view==='home'?<Home {...props} active={active}/>:view==='play'?<Play {...props}/>:view==='multiplayer'?<Lobby {...props} active={active} invite={invite}/>:view==='leaderboard'?<Leaderboard {...props}/>:view==='profile'?<Journey {...props}/>:view==='settings'?<Preferences {...props} dark={dark} setDark={setDark} setLocale={setLocale}/>:<Admin {...props}/>}</main><footer className="footer"><span>Hikmah / حكمة</span>{p?.isAdmin&&<Link href="/admin">{t('Administration','الإدارة')}</Link>}<LegalLinks arabic={locale==='ar'}/></footer><StorageNotice arabic={locale==='ar'}/></div>
}
