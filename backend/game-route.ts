// The game backend's menu. Every request from the site names an "action", and this file sends it to the right rule.
// The rules themselves are in lib/game/service.ts. To add an action: add it here, and add its name to the list in
// backend/health.ts so its failures are counted under its own name.
import {NextRequest,NextResponse} from './http';
import {init,identity,dashboard,createRoom,joinRoom,rematch,configureRoom,inviteInfo,startRoom,leaveRoom,roomState,roomPlayer,playerStats,submit,passRound,advance,requireAccount,requireAdmin,one,many,run,batch,profile,nameTaken,GameError} from '@/lib/game/service';
import {type Kind,type Locale,normalize,nameKey,estimateDifficulty} from '@/lib/game/rules';
import {healthSummary} from './health';
import {accountConsent,requireAccountConsent,acceptAccountConsent,exportAccountData,requestAccountErasure} from '@/lib/game/privacy';
export const dynamic='force-dynamic';
// A JSON answer that is never cached.
function json(data:unknown,status=200){return NextResponse.json(data,{status,headers:{'Cache-Control':'no-store'}})}
// Turns a known game error into a clear answer. Anything unexpected is passed up and reported as a fault.
function error(e:unknown){if(e instanceof GameError)return json({error:e.message,code:e.code},e.status);throw e}
// Actions that read: export, dashboard, room, room-player, lobby, invite, leaderboard, profile, admin, health.
export async function GET(req:NextRequest){try{await init();const q=req.nextUrl.searchParams,action=q.get('action')||'dashboard';const u=await identity();
 if(action==='export')return json(await exportAccountData());
 if(action==='dashboard')return json({...await dashboard(u),consent:await accountConsent(u)});
 if(u.signed){await requireAccount();await requireAccountConsent(u)}
 if(action==='room')return json(await roomState(q.get('id')||'',u));
 if(action==='room-player')return json({player:await roomPlayer(q.get('id')||'',q.get('player')||'',u)});
 // Rooms are invite only: there is no public list. Older open tabs still poll this action, so it answers with none.
 if(action==='lobby'){await requireAccount();return json({rooms:[]});}
 if(action==='invite'){await requireAccount();return json({invite:await inviteInfo(q.get('code')||'',u)});}
 // Public ranking: only verified accounts that are not suspended. Legacy or test profiles without a verified login never appear.
 if(action==='leaderboard'){const week=q.get('period')!=='all';// No account id leaves this endpoint: it is open to guests. Rows carry their rank instead.
  return json({rows:(await many("SELECT p.name,p.avatar,COUNT(*) AS solved,SUM(CASE r.kind WHEN 'mcq' THEN 10 WHEN 'letters' THEN 15 ELSE 20 END) AS points FROM (SELECT a.user,rr.content_id,MIN(a.created_at) AS first_solved FROM attempts a JOIN rounds rr ON rr.id=a.round WHERE a.correct=1 GROUP BY a.user,rr.content_id) a JOIN content r ON r.id=a.content_id JOIN profiles p ON p.id=a.user WHERE a.first_solved>=? AND p.auth_user_id IS NOT NULL AND p.banned=0 GROUP BY p.id ORDER BY points DESC,solved DESC,p.name LIMIT 50",week?Date.now()-604800000:0)).map((row,index)=>({rank:index+1,...row}))});}
 if(action==='profile'){const a=await requireAccount();return json({profile:await profile(a.id),stats:await playerStats(a.id),history:await many("SELECT r.id,r.kind,r.mode,r.status,r.created_at,COUNT(CASE WHEN rr.winner=? THEN 1 END) AS solved,r.total FROM rooms r JOIN members m ON m.room=r.id LEFT JOIN rounds rr ON rr.room=r.id WHERE m.user=? GROUP BY r.id,m.user ORDER BY r.created_at DESC LIMIT 30",a.id,a.id),wallet:await many('SELECT amount,reason,created_at FROM wallet WHERE user=? ORDER BY created_at DESC LIMIT 40',a.id)});}
 if(action==='admin'){await requireAdmin();return json({content:await many('SELECT * FROM content ORDER BY kind,locale,id'),reports:await many('SELECT r.*,c.prompt FROM reports r LEFT JOIN content c ON c.id=r.content_id ORDER BY r.created_at DESC LIMIT 100'),users:await many('SELECT id,name,banned,created_at FROM profiles ORDER BY created_at DESC LIMIT 100')});}
 if(action==='health'){await requireAdmin();return json(await healthSummary());}
 throw new GameError('Unknown request.',404);
 }catch(e){return error(e)}}
// Actions that change something. A signed-in player must be allowed to play (not suspended, terms accepted) first;
// only accepting the terms and deleting the account skip that check.
export async function POST(req:NextRequest){try{const origin=req.headers.get('origin');if(origin&&origin!==req.nextUrl.origin)throw new GameError('Request origin is not allowed.',403);if(Number(req.headers.get('content-length'))>40000)throw new GameError('Request is too large.');const b:any=await req.json();if(!b||typeof b!=='object'||typeof b.action!=='string')throw new GameError('Invalid request.');await init();const u=await identity();if(u.signed&&!['delete','consent'].includes(b.action)){await requireAccount();await requireAccountConsent(u)}
 switch(b.action){
 case 'create':return json(await createRoom(b.kind as Kind,b.locale as Locale,b.mode==='multi'?'multi':'solo',u));
 case 'join':return json(await joinRoom(String(b.code||''),u));
 case 'start':await startRoom(String(b.id),u.id);return json({ok:true,state:await roomState(String(b.id),u)});
 case 'leave':await leaveRoom(String(b.id),u.id);break;
 // After a match: one shared new room with a new code for everyone still at the table.
 case 'rematch':return json(await rematch(String(b.id),u));
 case 'configure':await configureRoom(String(b.id),u.id,b.kind,b.locale);return json({ok:true,state:await roomState(String(b.id),u)});
 case 'answer':return json({...await submit(String(b.id),String(b.roundId),b.answer,u),state:await roomState(String(b.id),u)});
 case 'skip':return json({...await submit(String(b.id),String(b.roundId),null,u,true),state:await roomState(String(b.id),u)});
 case 'pass':return json({...await passRound(String(b.id),String(b.roundId),u),state:await roomState(String(b.id),u)});
 case 'next':await advance(String(b.id),u.id,true);return json({ok:true,state:await roomState(String(b.id),u)});
 case 'profile':{const a=await requireAccount();const name=String(b.name||'').trim();if(name.length<2||name.length>40)throw new GameError('Display name must be 2 to 40 characters.');/* The display name is the only public name. profiles.username is kept as stored and no longer read or written. */if(await nameTaken(name,a.id))throw new GameError('Display name already used.');await run("UPDATE profiles SET name=?,name_key=?,country='',city='',age_group='',locale=? WHERE id=?",name,nameKey(name),b.locale==='ar'?'ar':'en',a.id);return json({profile:await profile(a.id)});}
 case 'report':{const a=await requireAccount();const message=String(b.message||'').trim();if(message.length<5||message.length>1000)throw new GameError('Describe the issue in 5 to 1,000 characters.');if(!await one('SELECT id FROM content WHERE id=?',b.contentId))throw new GameError('Puzzle not found.');if(await one('SELECT id FROM reports WHERE user=? AND content_id=? AND created_at>?',a.id,b.contentId,Date.now()-60000))throw new GameError('This report was already sent.');await run('INSERT INTO reports(id,user,content_id,message,created_at) VALUES(?,?,?,?,?)',crypto.randomUUID(),a.id,b.contentId,message,Date.now());break;}
 case 'content':{await requireAdmin();const c=b.content;if(!c||!['mcq','letters','cryptogram'].includes(c.kind)||!['en','ar'].includes(c.locale))throw new GameError('Choose a valid game and language.');if(typeof c.prompt!=='string'||c.prompt.trim().length<3||c.prompt.length>600)throw new GameError('Puzzle text must be 3 to 600 characters.');const choices=Array.isArray(c.choices)?c.choices:[],clues=Array.isArray(c.clues)?c.clues:[];if(choices.some((x:any)=>typeof x!=='string'||!x.trim()||x.length>300))throw new GameError('Enter valid answer choices.');if(c.kind==='mcq'&&(choices.length<2||choices.length>4||!Number.isInteger(Number(c.answer))||Number(c.answer)<0||Number(c.answer)>=choices.length))throw new GameError('Enter 2 to 4 choices and a valid correct-answer number.');if(c.kind==='letters'&&(!c.answer||!c.prompt.toLowerCase().includes(String(c.answer).toLowerCase())||/\s/.test(c.answer)||String(c.answer).length>20))throw new GameError('The missing answer must be one word present in the proverb.');if(c.kind==='cryptogram'&&(clues.length<1||clues.length>12||clues.some((x:any)=>!x.word||!x.hint||String(x.word).length>40||String(x.hint).length>150)))throw new GameError('Add 1 to 12 valid word clues.');const id=c.id||crypto.randomUUID(),answer=c.kind==='cryptogram'?c.prompt.trim():String(c.answer);
  // The administrator's choice of level, or an estimate from the puzzle's size when none is given.
  const difficulty=[1,2,3].includes(Number(c.difficulty))?Number(c.difficulty):estimateDifficulty({kind:c.kind,locale:c.locale,prompt:c.prompt.trim(),answer});
  await run('INSERT INTO content(id,kind,locale,prompt,answer,choices,clues,explanation,active,difficulty) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,locale=excluded.locale,prompt=excluded.prompt,answer=excluded.answer,choices=excluded.choices,clues=excluded.clues,explanation=excluded.explanation,active=excluded.active,difficulty=excluded.difficulty',id,c.kind,c.locale,c.prompt.trim(),answer,JSON.stringify(choices),JSON.stringify(clues),String(c.explanation||'').slice(0,1000),c.active===0?0:1,difficulty);return json({id});}
 case 'ban':{const admin=await requireAdmin();if(b.id===admin.id)throw new GameError('You cannot suspend your own account.');await run('UPDATE profiles SET banned=? WHERE id=?',b.banned?1:0,String(b.id));break;}
 case 'archive':await requireAdmin();await run('UPDATE content SET active=? WHERE id=?',b.active?1:0,String(b.id));break;
 case 'resolve':await requireAdmin();if(!['open','reviewing','resolved','rejected'].includes(b.status))throw new GameError('Invalid report status.');await run('UPDATE reports SET status=? WHERE id=?',b.status,String(b.id));break;
 case 'consent':return json({consent:await acceptAccountConsent(b)});
 case 'delete':return json(await requestAccountErasure(b.confirm));
 default:throw new GameError('Unknown action.',404);
 }return json({ok:true});}catch(e){return error(e)}}
