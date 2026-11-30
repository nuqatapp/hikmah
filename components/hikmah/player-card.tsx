'use client';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {BookOpen,Trophy} from 'lucide-react';
import {useEffect,useState} from 'react';
import {api,avatar,badgeName,gameErrorText,type Player,type Props} from './shared';

type Card={name:string;username:string|null;avatar:string|null;solved:number;wins:number};

// A small card for someone at the same table. The backend answers only for
// members of this room and returns nothing beyond what is shown here.
export function PlayerCard({roomId,player,onClose,returnFocus,t}:{roomId:string;player:Player|null;onClose:()=>void;returnFocus?:()=>void;t:Props['t']}) {
  const [loaded,setLoaded]=useState<{user:string;card?:Card;error?:string}|null>(null);
  const user=player?.user;
  useEffect(()=>{
    if(!user)return;
    let active=true;
    api('room-player',undefined,{id:roomId,player:user})
      .then(result=>{if(active)setLoaded({user,card:result.player})})
      .catch(error=>{if(active)setLoaded({user,error:(error as Error).message})});
    return()=>{active=false};
  },[roomId,user]);
  const current=loaded&&loaded.user===user?loaded:null,card=current?.card;
  return <Dialog open={!!player} onOpenChange={open=>{if(!open)onClose()}}>
    <DialogContent style={{maxWidth:380}} onCloseAutoFocus={event=>{if(returnFocus){event.preventDefault();returnFocus()}}}>
      <DialogHeader>
        <div className="flex-row">{player&&avatar({name:player.name,avatar:card?.avatar??player.avatar})}<div>
          <DialogTitle>{card?.name||player?.name}</DialogTitle>
          {card?.username&&<p className="muted" dir="ltr" style={{fontSize:14}}>@{card.username}</p>}
        </div></div>
        <DialogDescription>{t('Player at this table','لاعب على هذه الطاولة')}</DialogDescription>
      </DialogHeader>
      {current?.error?<p className="notice error" role="alert">{gameErrorText(current.error,t)}</p>
        :!card?<p className="muted" role="status">{t('Loading…','جارٍ التحميل…')}</p>
        :<><span className="label" style={{justifySelf:'start'}}>{badgeName(card.wins,t)}</span>
          <div className="stats-grid" style={{gridTemplateColumns:'1fr 1fr'}}>
            <div className="stat"><BookOpen size={19}/><strong>{card.solved}</strong><span>{t('Puzzles solved','الألغاز المحلولة')}</span></div>
            <div className="stat"><Trophy size={19}/><strong>{card.wins}</strong><span>{t('Matches won','المباريات التي فاز بها')}</span></div>
          </div></>}
    </DialogContent>
  </Dialog>;
}
