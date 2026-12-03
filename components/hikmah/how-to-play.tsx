'use client';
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
        <DialogDescription>{t('Solo: 10 puzzles at your own pace. Multiplayer: 5 rounds, identical puzzles, first correct solution wins each round. Most round wins takes the match. Equal scores are a draw.','فردي: 10 ألغاز على مهلك. متعدد اللاعبين: 5 جولات وألغاز متطابقة. أول حل صحيح يفوز بالجولة، والأكثر فوزًا بالجولات يفوز بالمباراة. النقاط المتساوية تعني التعادل.')}</DialogDescription>
      </DialogHeader>
      <p className="muted">{t('Multiplayer round limits: 45 seconds for Multiple Choice, 90 for Missing Letters and 180 for Cryptogram. Incorrect quiz answers end your attempt for that round. Unsolved rounds award no points.','حد الجولة: 45 ثانية للاختيار المتعدد، و90 للحروف الناقصة، و180 للشفرة. إجابة الاختيار المتعدد الخاطئة تنهي محاولتك في الجولة. الجولة التي لا يحلها أحد لا تمنح نقاطًا.')}</p>
      <p className="muted">{t('Returning players reconnect to the current round. An absent host is replaced after 45 seconds.','يعود اللاعب إلى الجولة الحالية عند إعادة الاتصال. يتم استبدال المضيف الغائب بعد 45 ثانية.')}</p>
    </DialogContent>
  </Dialog>;
}
