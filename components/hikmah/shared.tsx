'use client';
// Shared by all screens: the data shapes the backend sends, and small pieces used in many places.
// "t" everywhere means t('English','Arabic') and returns the words for the current language.
import Link from 'next/link';
import { Select,SelectContent,SelectItem,SelectTrigger,SelectValue } from '@/components/ui/select';
import { type Kind,type Locale,type Puzzle } from '@/lib/game/rules';
import {gameErrorText} from '@/lib/game/transport';
export type View='home'|'play'|'multiplayer'|'profile'|'leaderboard'|'settings'|'admin';
export type ActiveGame={id:string;kind:Kind;mode:'solo'|'multi'};
export type Profile={id:string;name:string;username:string;country:string;city:string;age_group:string;locale:Locale;avatar:string|null;balance:number;isAdmin:boolean};
export type Player={user:string;name:string;avatar:string|null;wins:number;last_seen:number;left_at:number|null;forfeited?:boolean;done?:boolean};
export type RoomState={next?:{id:string;seated:boolean;open:boolean}|null;room:{id:string;code:string;kind:Kind;locale:Locale;mode:'solo'|'multi';status:string;host:string;total:number;maxPlayers?:number;awayMs?:number;resultMs?:number;forfeit?:boolean};round:{id:string;number:number;startedAt:number;endedAt:number|null;winner:string|null;outcome:string|null;puzzle:Puzzle;solution:string|null;explanation:string|null;submitted:boolean;passed?:boolean;guessesLeft:number|null;submittedChoice:number|null;correctChoice:number|null;deadline:number|null}|null;players:Player[];serverTime:number;me:string;profile:Profile|null;history:{number:number;winner:string|null;outcome:string}[]};
export type PuzzleLanguage=Locale|'auto';
export type Props={locale:Locale;t:(en:string,ar:string)=>string;questionLocale:Locale;puzzleLanguage:PuzzleLanguage;changePuzzleLanguage:(value:PuzzleLanguage)=>void;profile:Profile|null;signed:boolean;refresh:()=>Promise<void>;onProfileChange?:(profile:Profile|null)=>void};
// True when the backend refused a new game because too many are open. The words must match lib/game/errors.ts.
export function isActiveGameConflict(message:string) {
 return message==='You have too many games in progress. Finish or leave one first.';
}
// An error message, with a link to the open game when that is the problem.
export function StartGameError({error,t,active}:{error:string;t:Props['t'];active:ActiveGame[]}) {
 if(!isActiveGameConflict(error))return <>{gameErrorText(error,t)}</>;
 const game=active[0];
 return <div className="flex-row">
  <span>{gameErrorText(error,t)}</span>
  {game&&<Link className="play-link underline" href={'/play?id='+encodeURIComponent(game.id)}>{t('Resume game','تابع اللعبة')}</Link>}
 </div>;
}
export {gameApi as api,gameErrorText} from '@/lib/game/transport';
// The name of a game in the given language.
export function title(k:Kind,l:Locale){return {letters:l==='ar'?'الحروف الناقصة':'Missing Letters',mcq:l==='ar'?'اختيار من متعدد':'Multiple Choice',cryptogram:l==='ar'?'الشفرة':'Cryptogram'}[k]}
// A player's photo, or the first letter of their name.
export function avatar(p:{name:string;avatar?:string|null}){return p.avatar?<img className="avatar" src={'/api/avatar?key='+encodeURIComponent(p.avatar)} alt=""/>:<span className="avatar">{p.name?.slice(0,1).toUpperCase()||'H'}</span>}
// Grey bars shown while something loads.
export function Loading({t}:{t:Props['t']}){return <div className="panel" role="status" aria-label={t("Loading","جارٍ التحميل")}><div className="skeleton" style={{width:'40%'}}/><div className="skeleton"/><div className="skeleton" style={{width:'70%'}}/></div>}
// A drop-down list.
export function Picker({value,onChange,items,label}:{value:string;onChange:(v:string)=>void;items:[string,string][];label:string}){return <Select value={value} onValueChange={onChange}><SelectTrigger aria-label={label}><SelectValue/></SelectTrigger><SelectContent>{items.map(([v,t])=><SelectItem key={v} value={v}>{t}</SelectItem>)}</SelectContent></Select>}
// The language of the puzzles, which can differ from the language of the site.
export function PuzzleLanguagePicker({t,puzzleLanguage,changePuzzleLanguage}:Pick<Props,'t'|'puzzleLanguage'|'changePuzzleLanguage'>){
 return <Picker label={t('Puzzle language','لغة الألغاز')} value={puzzleLanguage}
  onChange={value=>changePuzzleLanguage(value as PuzzleLanguage)}
  items={[['auto',t('Website language','لغة الموقع')],['en','English'],['ar','العربية']]}/>;
}
// The badge earned by winning matches with friends. Change the steps here.
export function badgeName(wins:number,t:Props['t']){return wins>=50?t('Diamond','ماسي'):wins>=25?t('Platinum','بلاتيني'):wins>=10?t('Gold','ذهبي'):wins>=5?t('Silver','فضي'):wins>=1?t('Bronze','برونزي'):t('Curious mind','عقل فضولي')}
// 1, 2 or 3 as Easy, Medium or Hard.
export function difficultyName(level:unknown,t:Props['t']){return Number(level)===1?t('Easy','سهل'):Number(level)===3?t('Hard','صعب'):t('Medium','متوسط')}
export const kinds:Kind[]=['letters','mcq','cryptogram'];
