'use client';
// The "How to play" window. If a rule changes in lib/game/service.ts, change these words too.
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle,DialogTrigger} from '@/components/ui/dialog';
import {CircleHelp} from 'lucide-react';
import type {Props} from './shared';

// The rules live next to the games instead of in Settings: one text, opened
// from each home game card and from the play screen.
export function HowToPlay({t,className='back-link'}:{t:Props['t'];className?:string}) {
  return <Dialog>
    <DialogTrigger asChild><button type="button" className={className+' how-to-play'}><CircleHelp size={16} aria-hidden="true"/>{t('How to play','طريقة اللعب')}</button></DialogTrigger>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{t('How to play','طريقة اللعب')}</DialogTitle>
        <DialogDescription>{t('Every game starts with easier puzzles and gets harder as it goes. Solo: 10 puzzles at your own pace. Multiplayer: 9 rounds, identical puzzles, first correct solution wins each round. Most round wins takes the match. Equal scores are a draw.','كل لعبة تبدأ بألغاز أسهل ثم تزداد صعوبة. فردي: 10 ألغاز على مهلك. متعدد اللاعبين: 9 جولات وألغاز متطابقة. أول حل صحيح يفوز بالجولة، والأكثر فوزًا بالجولات يفوز بالمباراة. النقاط المتساوية تعني التعادل.')}</DialogDescription>
      </DialogHeader>
      <p className="muted">{t('Round timers with friends: 45 seconds for Multiple Choice, 90 for Missing Letters and 180 for Cryptogram. A round ends when the timer runs out, or sooner if someone solves it, everyone is out of tries, or everyone skips it. An unsolved round gives no points and shows the answer.','مؤقت الجولة مع الأصدقاء: 45 ثانية للاختيار المتعدد، و90 للحروف الناقصة، و180 للشفرة. تنتهي الجولة بانتهاء الوقت، أو قبله إذا حلّها أحد أو نفدت محاولات الجميع أو تخطّاها الجميع. الجولة التي لا تُحل لا تمنح نقاطًا وتظهر إجابتها.')}</p>
      <p className="muted">{t('Tables seat 2 to 5 players. A player who leaves is out of the match. A player whose connection is lost has 2 minutes to come back, and everyone sees the countdown. If only one player remains, the match ends and that player wins.','الطاولة تتسع من لاعبين إلى 5. من يغادر يخرج من المباراة. ومن ينقطع اتصاله أمامه دقيقتان ليعود، ويرى الجميع العدّ التنازلي. إذا بقي لاعب واحد تنتهي المباراة ويفوز.')}</p>
    </DialogContent>
  </Dialog>;
}
