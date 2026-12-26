// Page /multiplayer (Play together). The screen is components/hikmah/lobby.tsx.
import Hikmah from '@/app/hikmah';
import {getCurrentUser} from '@/lib/auth';
export const dynamic='force-dynamic';
export default async function Page(){const user=await getCurrentUser();return <Hikmah view='multiplayer' signedInitially={!!user}/>;}
