// /api/avatar: GET shows a player's photo, POST uploads or removes your own.
// This file only passes the request on. The work is in backend/avatar-route.ts.
import {proxyBackend} from '@/lib/backend-proxy';
export const dynamic='force-dynamic';
export const GET=(request:Request)=>proxyBackend(request,'avatar');
export const POST=(request:Request)=>proxyBackend(request,'avatar');
