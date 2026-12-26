// /api/game: the one address every screen uses to talk to the game backend.
// Almost everything is passed straight on to backend/game-route.ts through lib/backend-proxy.ts.
import {proxyBackend} from '@/lib/backend-proxy';
import {getCurrentUser} from '@/lib/auth';
export const dynamic='force-dynamic';
// Reads (dashboard, room, leaderboard, profile). "export" is special: the player's login email is added
// here, because the game backend does not store it.
export async function GET(request:Request){
 if(new URL(request.url).searchParams.get('action')!=='export')return proxyBackend(request,'game');
 const user=await getCurrentUser();
 if(!user)return Response.json({error:'Sign in to export your data.'},{status:401});
 const response=await proxyBackend(request,'game');
 if(!response.ok)return response;
 return Response.json({...await response.json(),identity:{id:user.authUserId,email:user.email,nickname:user.displayName}},{headers:{'Cache-Control':'private, no-store','Content-Disposition':'attachment; filename="hikmah-data.json"','X-Content-Type-Options':'nosniff'}});
}
// Every action that changes something: create, join, answer, skip, leave, report and so on.
export const POST=(request:Request)=>proxyBackend(request,'game');
