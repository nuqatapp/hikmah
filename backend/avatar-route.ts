// Profile photos in the backend: show one, upload one, remove one.
// The picture files are in private Supabase Storage. The profile row only holds the file's path.
import {NextRequest,NextResponse} from './http';
import {requireAccount,one,run,profile,GameError} from '@/lib/game/service';
import {bucket} from '@/db/raw';
import {requireAccountConsent} from '@/lib/game/privacy';
import {sanitizeAvatar,AvatarImageError} from '@/lib/game/avatar-image';
export const dynamic='force-dynamic';
// Sends a photo, but only if some profile uses it right now. Old or guessed paths get "Not found".
export async function GET(req:NextRequest){try{const key=req.nextUrl.searchParams.get('key');if(!key||!/^avatars\/[a-f0-9-]+\.(png|jpg|webp)$/.test(key))return new Response('Not found',{status:404});if(!await one('SELECT id FROM profiles WHERE avatar=?',key))return new Response('Not found',{status:404});const file=await bucket().get(key);if(!file)return new Response('Not found',{status:404});return new Response(file.body,{headers:{'Content-Type':file.httpMetadata?.contentType||'image/png','Cache-Control':'public, max-age=86400','X-Content-Type-Options':'nosniff'}});}catch(e){throw e}}
// Uploads or removes your own photo. Needs a signed-in account that has accepted the terms.
export async function POST(req:NextRequest){try{const origin=req.headers.get('origin');if(origin&&origin!==req.nextUrl.origin)throw new GameError('Invalid request.',403);const u=await requireAccount();await requireAccountConsent(u);if(Number(req.headers.get('content-length'))>5300000)throw new GameError('Maximum image size is 5 MB.');const data=await req.formData(),f=data.get('avatar');
// Remove photo: back to the initial letter. The file is deleted once the profile change commits.
if(data.get('remove')==='1'){const old=await profile(u.id);await run('UPDATE profiles SET avatar=NULL WHERE id=?',u.id);if(old?.avatar)await bucket().delete(old.avatar);return NextResponse.json({avatar:null});}
if(!(f instanceof File)||f.size>5*1024*1024)throw new GameError('Choose an image up to 5 MB.');let image;try{image=sanitizeAvatar(new Uint8Array(await f.arrayBuffer()))}catch(e){if(!(e instanceof AvatarImageError))throw e;throw new GameError(e.problem==='dimensions'?'Crop the photo to 512 by 512 pixels or smaller.':e.problem==='metadata'?'This photo could not be cleaned of hidden details. Try another one.':'Use a PNG, JPEG or WebP image.')}
// Only the rebuilt, metadata-free bytes are ever written to storage.
const key='avatars/'+crypto.randomUUID()+'.'+image.ext;await bucket().put(key,image.bytes,{httpMetadata:{contentType:image.type}});const p=await profile(u.id);await run('UPDATE profiles SET avatar=? WHERE id=?',key,u.id);if(p?.avatar)await bucket().delete(p.avatar);return NextResponse.json({avatar:key});}catch(e){if(!(e instanceof GameError))throw e;return NextResponse.json({error:e.message,code:e.code},{status:e instanceof GameError?e.status:503})}}
