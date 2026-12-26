// Page /settings. The screen is components/hikmah/preferences.tsx.
import Hikmah from '@/app/hikmah';
import {getCurrentUser} from '@/lib/auth';
export const dynamic='force-dynamic';
export default async function Page(){const user=await getCurrentUser();return <Hikmah view='settings' signedInitially={!!user}/>;}
