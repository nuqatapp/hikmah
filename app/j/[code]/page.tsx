// Page /j/CODE: the link a player sends to invite a friend.
import {redirect} from 'next/navigation';
import Hikmah from '@/app/hikmah';
import {getCurrentUser} from '@/lib/auth';
export const dynamic='force-dynamic';
// Invite link: hikmahgame.com/j/CODE opens a join card. A signed-out friend
// signs in first and lands back on the same card.
export default async function Page({params}:{params:Promise<{code:string}>}) {
  const code=(await params).code.toUpperCase();
  if(!/^[A-Z0-9]{6,8}$/.test(code))redirect('/multiplayer');
  if(!await getCurrentUser())redirect('/login?next='+encodeURIComponent('/j/'+code));
  return <Hikmah view='multiplayer' invite={code} signedInitially/>;
}
