'use client';
// The bar above the puzzle during a match with friends: scores, round and clock.
import {Crown,Timer} from 'lucide-react';
import {title,type Props,type RoomState} from './shared';

// Seconds as minutes and seconds, for example 1:05.
const clock=(seconds:number)=>Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');

// Everything a player needs to follow a match at a glance: the score, which round it is,
// how long is left, and the one rule that decides it. Shown above the puzzle for the whole match.
export function MatchBar({t,locale,state,serverNow}:{t:Props['t'];locale:Props['locale'];state:RoomState;serverNow:number}) {
  const {room,players,me}=state,round=state.round!;
  const waiting=serverNow<round.startedAt,ended=!!round.endedAt;
  const total=round.deadline?round.deadline-round.startedAt:0;
  const leftMs=!round.deadline||ended?0:Math.max(0,Math.min(total,round.deadline-serverNow));
  const left=Math.ceil(leftMs/1000),urgent=!waiting&&!ended&&left<=10;
  const best=Math.max(0,...players.filter(p=>!p.forfeited).map(p=>p.wins));
  return <section className="match-bar" aria-label={t('Match status','حالة المباراة')}>
    <div className="match-top">
      <h1 className="match-title">{title(room.kind,locale)}</h1>
      <span>{t('Round','الجولة')} {round.number} {t('of','من')} {room.total}</span>
      <span className="progress-dots" aria-hidden="true">{Array.from({length:room.total},(_,i)=><span className={i<round.number?'done':''} key={i}/>)}</span>
    </div>
    <ul className="scoreboard" aria-label={t('Score: rounds won','النتيجة: الجولات المكسوبة')}>
      {players.map(p=><li key={p.user} className={(p.user===me?'mine ':'')+(p.left_at?'gone':'')}>
        {best>0&&p.wins===best&&!p.forfeited&&<Crown size={15} aria-label={t('In the lead','في الصدارة')}/>}
        <span className="score-name">{p.user===me?t('You','أنت'):p.name}{p.left_at?' · '+t('left','غادر'):''}</span>
        <strong>{p.wins}</strong>
      </li>)}
    </ul>
    <div className={'round-timer'+(urgent?' urgent':'')} role="timer" aria-label={waiting?t('The round is about to start','الجولة على وشك البدء'):ended?t('Round over','انتهت الجولة'):t('Seconds left: '+left,'الثواني المتبقية: '+left)}>
      <Timer size={20} aria-hidden="true"/>
      <span className="timer-track" aria-hidden="true"><span className="timer-fill" style={{width:(waiting?100:total?leftMs/total*100:0)+'%'}}/></span>
      <strong className="timer-num" dir="ltr" aria-hidden="true">{waiting?clock(Math.round(total/1000)):ended?clock(0):clock(left)}</strong>
    </div>
    <p className="match-rule muted">{ended?t('Round over. The next one starts in a moment.','انتهت الجولة. التالية تبدأ بعد لحظات.'):urgent?t('Hurry! The round ends when the timer reaches zero.','أسرع! تنتهي الجولة عند وصول المؤقت إلى الصفر.'):t('The first correct answer wins the round. Whoever wins the most rounds wins the match.','أول إجابة صحيحة تفوز بالجولة. ومن يفوز بأكثر الجولات يفوز بالمباراة.')}</p>
    {/* Said once when ten seconds remain, for players who cannot see the bar. */}
    <p className="sr-only" role="status">{urgent?t('10 seconds left.','بقيت 10 ثوانٍ.'):''}</p>
  </section>;
}
