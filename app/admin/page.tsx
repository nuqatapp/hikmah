// Page /admin: the administrator screens (puzzles, reports, players, health). The check that the visitor
// is an administrator happens in the game backend, not here.
import Hikmah from '@/app/hikmah';
import {getCurrentUser} from '@/lib/auth';
export const dynamic='force-dynamic';
export default async function Page(){const user=await getCurrentUser();return <Hikmah view='admin' signedInitially={!!user}/>;}
