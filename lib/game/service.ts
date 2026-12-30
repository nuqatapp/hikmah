// The heart of the game: rooms, rounds, answers, HR points and players. It runs only in the backend.
//
// The life of a game:
//   createRoom   deals the puzzles and saves the room
//   startRoom    (friends only) the host starts the match
//   roomState    what a screen asks for again and again; it calls advance first
//   advance      moves the game on: closes a round, opens the next, removes players who are away
//   submit       checks an answer and pays HR
//   rematch      (friends only) Play again
//
// Two players can act in the same instant, so every write repeats its condition inside the SQL
// ("... AND ended_at IS NULL"). Keep that habit: it is what stops double wins and double HR.
import {gameErrorCode} from './errors';
import {database} from '@/db/raw';
import {identity} from './actor';
export {identity} from './actor';
import seeds from './seed.json';
import {createHash} from 'node:crypto';
import {snapshot,publicPuzzle,checkAnswer,solution,reward,nameKey,guessKey,wrongGuesses,estimateDifficulty,dealByDifficulty,asDifficulty,ROUND_SECONDS,POINTS,type Kind,type Locale,type Content,type Snapshot} from './rules';
// A problem the player should be told about. Put the text in errors.ts too, or Arabic players will see it in English.
export class GameError extends Error{code:string;constructor(message:string,public status=400){super(message);this.code=gameErrorCode(message)}}
// The current time in milliseconds. All times in the database use it.
const now=()=>Date.now();const uid=()=>crypto.randomUUID();
// The first row, or null.
export async function one(sql:string,...args:any[]){return database().prepare(sql).bind(...args).first<any>();}
// All rows.
export async function many(sql:string,...args:any[]){return (await database().prepare(sql).bind(...args).all<any>()).results;}
// Runs a command.
export async function run(sql:string,...args:any[]){return database().prepare(sql).bind(...args).run();}
// Runs several commands in order. The surrounding transaction saves all of them or none.
export async function batch(stmts:[string,any[]][]){return database().batch(stmts.map(([q,a])=>database().prepare(q).bind(...a)));}
// Puts the 80 starter puzzles (seed.json) into an empty database. Does nothing after the first time.
export async function init(){if(await one("SELECT value FROM site_settings WHERE key='seed_v1'"))return;const c=seeds as Content[];for(let i=0;i<c.length;i+=25)await batch(c.slice(i,i+25).map(x=>['INSERT OR IGNORE INTO content(id,kind,locale,prompt,answer,choices,clues,explanation,difficulty) VALUES(?,?,?,?,?,?,?,?,?)',[x.id,x.kind,x.locale,x.prompt,x.answer,JSON.stringify(x.choices),JSON.stringify(x.clues),x.explanation,estimateDifficulty(x)]]));await run("INSERT OR IGNORE INTO site_settings(key,value) VALUES('seed_v1','1')");}
// Whether another player already has this display name.
export async function nameTaken(name:string,except=''){return !!await one('SELECT id FROM profiles WHERE name_key=? AND id!=?',nameKey(name),except);}
// A new account whose name is already held (a common Google name, or a signup race) gets the next free numbered variant.
async function freeName(base:string){
 for(let n=1;n<=50;n++){const name=n===1?base:base.slice(0,39-String(n).length)+' '+n;if(!await nameTaken(name))return name;}
 return base.slice(0,31)+' '+uid().slice(0,8);
}
// Finds the player's profile, or creates it with 20 HR on their first visit.
export async function ensureProfile(u:Awaited<ReturnType<typeof identity>>){if(!u.signed)return null;
 const existing=await profile(u.id);
 if(existing){
  if(u.authUserId&&!existing.auth_user_id){await run('UPDATE profiles SET auth_user_id=? WHERE id=? AND auth_user_id IS NULL',u.authUserId,u.id);existing.auth_user_id=u.authUserId;}
  return existing;
 }
 const name=await freeName(u.name);
 await batch([
 ["INSERT OR IGNORE INTO profiles(id,name,name_key,created_at) VALUES(?,?,?,?)",[u.id,name,nameKey(name),now()]],
 ["INSERT OR IGNORE INTO wallet(id,user,amount,reason,created_at) SELECT ?,?,20,'Welcome',? WHERE EXISTS(SELECT 1 FROM profiles WHERE id=?)",['welcome:'+u.id,u.id,now(),u.id]],
 ]);
 if(u.authUserId)await run('UPDATE profiles SET auth_user_id=? WHERE id=? AND auth_user_id IS NULL',u.authUserId,u.id);
 return profile(u.id);
}
// Whether this player is the administrator. There is one, stored in site_settings.
export async function isAdmin(id:string){const a=await one("SELECT value FROM site_settings WHERE key='admin_user'");return a?.value===id;}
// A profile with its HR balance, which is the sum of the wallet.
export async function profile(id:string){const p=await one("SELECT p.*,(SELECT COALESCE(SUM(w.amount),0) FROM wallet w WHERE w.user=p.id) AS balance,EXISTS(SELECT 1 FROM site_settings s WHERE s.key='admin_user' AND s.value=p.id) AS is_admin FROM profiles p WHERE p.id=?",id);if(!p)return null;const {is_admin,name_key:_key,...fields}=p;return {...fields,isAdmin:!!is_admin};}
// The signed-in player, or an error for guests and suspended accounts.
export async function requireAccount(){const u=await identity();if(!u.signed)throw new GameError('Sign in to continue.',401);const p=await ensureProfile(u);if(p?.banned)throw new GameError('This account is suspended.',403);return u;}
// The administrator, or an error for everyone else.
export async function requireAdmin(){const u=await requireAccount();if(!await isAdmin(u.id))throw new GameError('Administrator access required.',403);return u;}
// A database row as a puzzle.
function contentRow(r:any):Content{return {...r,difficulty:asDifficulty(r.difficulty),choices:JSON.parse(r.choices),clues:JSON.parse(r.clues)};}
export const MAX_OPEN_GAMES=20;
export const MAX_PLAYERS=5;
// How long a player's screen may stay silent during a match before they count as having left.
export const AWAY_MS=120_000;
// Between two rounds of a match: how long the answer shows, then how long the next puzzle waits before it opens.
// Areej chose 3 seconds in all (30 Dec 2026). The screens read RESULT_MS from the room, so they never disagree.
export const RESULT_MS=2000;
export const READY_MS=1000;
const PASS='pass';
// Whether the player gave up this round.
const passed=(attempt:{correct:unknown;answer:unknown}|null|undefined)=>!!attempt&&!Number(attempt.correct)&&(attempt.answer===PASS||String(attempt.answer).endsWith(':'+PASS));
// True when this player can do nothing more in the round.
function lockedOut(kind:Kind,attempt:{correct:unknown;answer:unknown}|null|undefined){return !!attempt&&(kind==='mcq'||wrongGuesses(attempt).count>=3);}
// Room codes are read aloud and typed on phones: six characters, none that look alike (no 0 O 1 I B 8 S 5 Z 2).
const CODE_ALPHABET='ACDEFGHJKLMNPQRTUVWXY34679';
// A room code.
function randomCode(){const bytes=new Uint32Array(6);crypto.getRandomValues(bytes);return Array.from(bytes,value=>CODE_ALPHABET[value%CODE_ALPHABET.length]).join('');}
// A room code nobody is using.
async function freeCode(){for(let attempt=0;attempt<8;attempt++){const code=randomCode();if(!await one('SELECT 1 AS used FROM rooms WHERE code=?',code))return code;}return uid().replace(/-/g,'').slice(0,8).toUpperCase();}
// Removes the spaces and dashes people type in a code.
const tidyCode=(value:string)=>value.trim().replace(/[\s-]/g,'');
// A match with friends is nine rounds; a solo game is ten puzzles.
export const MATCH_ROUNDS=9;
// Whether this is one of our games, in one of our languages.
const validGame=(kind:unknown,locale:unknown)=>['mcq','letters','cryptogram'].includes(kind as string)&&['en','ar'].includes(locale as string);
// A wide draw in preference order (puzzles this player has not met first, then chance), dealt easy to hard.
async function dealPuzzles(kind:string,locale:string,mode:'solo'|'multi',user:string){
 const total=mode==='multi'?MATCH_ROUNDS:10;
 const rows=dealByDifficulty(await many('SELECT c.* FROM content c WHERE c.active=1 AND c.kind=? AND c.locale=? ORDER BY EXISTS(SELECT 1 FROM rounds rr JOIN attempts a ON a.round=rr.id WHERE rr.content_id=c.id AND a.user=?),random() LIMIT 150',kind,locale,user),total);
 if(rows.length<(mode==='multi'?MATCH_ROUNDS:1))throw new GameError('Not enough puzzles in this language yet.');
 return rows;
}
// The commands that save the dealt puzzles as the room's rounds.
function roundInserts(room:string,rows:any[],firstStart:number|null):[string,any[]][]{return rows.map((c,i)=>['INSERT INTO rounds(id,room,number,content_id,snapshot,started_at) VALUES(?,?,?,?,?,?)',[uid(),room,i+1,c.id,JSON.stringify(snapshot(contentRow(c))),i===0?firstStart:null]]);}
// Players may keep several games open at once; a high cap only stops runaway room creation.
async function requireOpenSlot(user:string){
 const open=await one("SELECT COUNT(*) AS n FROM rooms r JOIN members m ON m.room=r.id WHERE m.user=? AND m.left_at IS NULL AND r.status IN ('waiting','active')",user);
 if(open.n>=MAX_OPEN_GAMES)throw new GameError('You have too many games in progress. Finish or leave one first.');
}
// Starts a solo game at once, or opens a waiting room for friends. Guests may only play solo.
export async function createRoom(kind:Kind,locale:Locale,mode:'solo'|'multi',u:Awaited<ReturnType<typeof identity>>){if(!validGame(kind,locale))throw new GameError('Choose a game and language.');if(mode==='multi'&&!u.signed)throw new GameError('Sign in to play with friends.',401);
 await requireOpenSlot(u.id);
 const rows=await dealPuzzles(kind,locale,mode,u.id);
 const id=uid(),code=await freeCode(),t=now();
 await batch([['INSERT INTO rooms(id,code,kind,locale,mode,host,status,round,total,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',[id,code,kind,locale,mode,u.id,mode==='solo'?'active':'waiting',mode==='solo'?1:0,rows.length,t,t]],['INSERT INTO members(room,user,joined_at,last_seen) VALUES(?,?,?,?)',[id,u.id,t,t]],...roundInserts(id,rows,mode==='solo'?t:null)]);return {id,code};
}
// Joins a friend's room by its code.
export async function joinRoom(code:string,u:Awaited<ReturnType<typeof identity>>){if(!u.signed)throw new GameError('Sign in to join a room.',401);code=tidyCode(code);const r=await one("SELECT * FROM rooms WHERE (code=? OR id=?) AND mode='multi'",code.toUpperCase(),code);if(!r)throw new GameError('Room not found.',404);return enterRoom(r,u.id);}
// Seats a player at a room that has not started, up to the player cap. Someone already seated stays where they are.
async function enterRoom(r:{id:string;status:string},user:string){
 const member=await one('SELECT * FROM members WHERE room=? AND user=?',r.id,user);if(member&&!member.left_at)return {id:r.id};if(r.status!=='waiting')throw new GameError('This match has already started.');
 await run("INSERT INTO members(room,user,joined_at,last_seen,left_at) SELECT ?,?,?,?,NULL WHERE (SELECT COUNT(*) FROM members WHERE room=? AND left_at IS NULL)<? AND EXISTS(SELECT 1 FROM rooms WHERE id=? AND status='waiting') ON CONFLICT(room,user) DO UPDATE SET left_at=NULL,last_seen=excluded.last_seen",r.id,user,now(),now(),r.id,MAX_PLAYERS,r.id);
 const added=await one('SELECT * FROM members WHERE room=? AND user=? AND left_at IS NULL',r.id,user);if(!added)throw new GameError('Room is full.');return {id:r.id};}
// The room a finished match continues in. Its id is derived from the finished room, so every player who presses
// Play again reaches the same new room and a second press can never open another one.
export function rematchId(room:string){const h=createHash('sha256').update('rematch\n'+room).digest('hex');return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20,32)].join('-');}
// Players whose results screen has checked in this recently are still here and move to the new room together.
export const PRESENT_MS=30_000;
// Play again: the first player to ask opens a waiting room with a new code, same game and language, and seats everyone
// still at the finished table. The host stays host when still here. Scores start from zero because the rounds are new.
// A player who was not moved (screen closed at the time) takes a seat when they press it, while the new room is waiting.
export async function rematch(id:string,u:Awaited<ReturnType<typeof identity>>){
 const r=await memberRoom(id,u.id);
 if(r.mode!=='multi'||r.status!=='finished')throw new GameError('This match is not over yet.');
 const next=rematchId(id);
 let room=await one('SELECT id,status FROM rooms WHERE id=?',next);
 if(!room){
  // Opening a room counts against the same cap as creating one, so old matches cannot be used to open rooms without limit.
  await requireOpenSlot(u.id);
  const t=now();
  const stay=(await many('SELECT user FROM members WHERE room=? AND left_at IS NULL AND (user=? OR last_seen>=?) ORDER BY joined_at',id,u.id,t-PRESENT_MS)).slice(0,MAX_PLAYERS);
  const host=stay.some(m=>m.user===r.host)?r.host:u.id;
  const rows=await dealPuzzles(r.kind,r.locale,'multi',host),code=await freeCode();
  await batch([['INSERT INTO rooms(id,code,kind,locale,mode,host,status,round,total,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',[next,code,r.kind,r.locale,'multi',host,'waiting',0,rows.length,t,t]],...stay.map(m=>['INSERT INTO members(room,user,joined_at,last_seen) VALUES(?,?,?,?)',[next,m.user,t,t]] as [string,any[]]),...roundInserts(next,rows,null)]);
  room={id:next,status:'waiting'};
 }
 return enterRoom(room,u.id);
}
// Before the start the host may switch the game or the puzzle language. The puzzles are dealt again for the new choice.
export async function configureRoom(id:string,user:string,kind:unknown,locale:unknown){
 const r=await memberRoom(id,user);
 if(r.mode!=='multi'||r.host!==user)throw new GameError('Only the host can change the game.',403);
 if(r.status!=='waiting')throw new GameError('This match has already started.');
 if(!validGame(kind,locale))throw new GameError('Choose a game and language.');
 if(kind===r.kind&&locale===r.locale)return;
 const rows=await dealPuzzles(kind as string,locale as string,'multi',user);
 await batch([['DELETE FROM rounds WHERE room=?',[id]],['UPDATE rooms SET kind=?,locale=?,total=?,updated_at=? WHERE id=?',[kind,locale,rows.length,now(),id]],...roundInserts(id,rows,null)]);
}
// What an invited, signed-in friend sees before joining: who is hosting, which game, and how many are in.
export async function inviteInfo(code:string,u:Awaited<ReturnType<typeof identity>>){if(!u.signed)throw new GameError('Sign in to join a room.',401);const r=await one("SELECT r.id,r.code,r.kind,r.locale,r.status,COALESCE(p.name,'Player') AS host_name,(SELECT COUNT(*) FROM members m WHERE m.room=r.id AND m.left_at IS NULL) AS players,EXISTS(SELECT 1 FROM members m WHERE m.room=r.id AND m.user=? AND m.left_at IS NULL) AS member FROM rooms r LEFT JOIN profiles p ON p.id=r.host WHERE r.code=? AND r.mode='multi'",u.id,tidyCode(code).toUpperCase());if(!r)throw new GameError('Room not found.',404);const member=!!r.member;return {id:member?r.id:null,code:r.code,kind:r.kind,locale:r.locale,hostName:r.host_name,players:r.players,member,state:member&&['waiting','active'].includes(r.status)?'member':r.status!=='waiting'?'started':r.players>=MAX_PLAYERS?'full':'open'};}
// The room, but only for someone who is in it.
async function memberRoom(id:string,user:string){const r=await one('SELECT r.*,m.left_at AS member_left FROM rooms r JOIN members m ON m.room=r.id WHERE r.id=? AND m.user=?',id,user);
 // Someone who was at this table and is not any more gets told why, instead of being asked to join.
 if(r?.member_left&&r.mode==='multi')throw new GameError('You are no longer in this match. Players who leave, or lose their connection for 2 minutes, are out.',403);
 if(!r||r.member_left)throw new GameError('Join this room to continue.',403);return r;}
// The host starts the match. The first round opens 3 seconds later, so everyone is ready.
export async function startRoom(id:string,user:string){const r=await memberRoom(id,user);if(r.host!==user)throw new GameError('Only the host can start the match.',403);if((await one('SELECT COUNT(*) AS n FROM members WHERE room=? AND left_at IS NULL',id)).n<2)throw new GameError('At least two players are needed.');const t=now()+3000;await batch([["UPDATE rooms SET status='active',round=1,updated_at=? WHERE id=? AND status='waiting'",[now(),id]],["UPDATE rounds SET started_at=? WHERE room=? AND number=1 AND started_at IS NULL AND EXISTS(SELECT 1 FROM rooms WHERE id=? AND status='active')",[t,id,id]]]);}
// The player pressed Leave.
export async function leaveRoom(id:string,user:string){await memberRoom(id,user);await removeMember(id,user,now());}
// Takes a player out of a room, whether they pressed Leave or stayed disconnected too long.
// A match needs two players: when one is left in a running match it ends there and that player takes it.
async function removeMember(id:string,user:string,t:number){
 await run('UPDATE members SET left_at=? WHERE room=? AND user=? AND left_at IS NULL',t,id,user);
 const r=await one('SELECT * FROM rooms WHERE id=?',id),rest=await many('SELECT user FROM members WHERE room=? AND left_at IS NULL ORDER BY joined_at',id);
 if(!rest.length){await run("UPDATE rooms SET status='abandoned',updated_at=? WHERE id=? AND status!='finished'",t,id);return;}
 if(r.host===user)await run('UPDATE rooms SET host=? WHERE id=?',rest[0].user,id);
 // The departure is stamped just before the finish, so the leaver reads as having left before the end
 // and the player who stayed can leave the results screen in the same instant without forfeiting.
 if(r.mode==='multi'&&r.status==='active'&&rest.length===1)await batch([
  ['UPDATE members SET left_at=? WHERE room=? AND user=?',[t-1,id,user]],
  ["UPDATE rounds SET ended_at=?,outcome='forfeit' WHERE room=? AND number=? AND ended_at IS NULL",[t,id,r.round]],
  ["UPDATE rooms SET status='finished',updated_at=? WHERE id=? AND status='active'",[t,id]],
 ]);
}
// Moves a game on. There is no timer on the server: each time a player's screen asks for the room, this looks at
// the clock and does whatever is due. "manual" is the Next button in a solo game.
export async function advance(id:string,user:string,manual=false){const r=await memberRoom(id,user);const t=now();await run('UPDATE members SET last_seen=? WHERE room=? AND user=? AND last_seen<?',t,id,user,t-(r.mode==='multi'?5000:3600000));
 // An active participant takes over an absent host after a grace period.
 if(r.mode==='multi')await run('UPDATE rooms SET host=? WHERE id=? AND host!=? AND EXISTS(SELECT 1 FROM members WHERE room=? AND user=rooms.host AND (last_seen<? OR left_at IS NOT NULL))',user,id,user,id,t-45000);
 if(r.status!=='active')return;
 let rd=await one('SELECT * FROM rounds WHERE room=? AND number=?',id,r.round);if(!rd?.started_at)return;
 if(r.mode==='multi'){
  // Someone whose screen has been silent for two minutes of play has left the match. Whoever is still here notices.
  if(t>=rd.started_at){
   const gone=await many('SELECT user FROM members WHERE room=? AND left_at IS NULL AND user!=? AND last_seen<?',id,user,t-AWAY_MS);
   for(const member of gone)await removeMember(id,member.user,t);
   if(gone.length&&(await one('SELECT status FROM rooms WHERE id=?',id)).status!=='active')return;
   if(gone.length)rd=await one('SELECT * FROM rounds WHERE id=?',rd.id);
  }
  if(!rd.ended_at){
   const deadline=rd.started_at+ROUND_SECONDS[r.kind as Kind]*1000;
   // The round closes at its deadline, not at whenever a screen next asks, so a late poll adds no waiting.
   if(t>=deadline)await run("UPDATE rounds SET ended_at=?,outcome='timeout' WHERE id=? AND ended_at IS NULL",deadline,rd.id);
   else{
    // Nobody still at the table can answer: out of guesses, answered the quiz, or passed. No point waiting for the clock.
    const players=await many('SELECT user FROM members WHERE room=? AND left_at IS NULL',id),attempts=await many('SELECT user,correct,answer FROM attempts WHERE round=?',rd.id);
    if(players.length&&players.every(p=>lockedOut(r.kind as Kind,attempts.find(a=>a.user===p.user))))await run("UPDATE rounds SET ended_at=?,outcome='no_correct' WHERE id=? AND ended_at IS NULL",t,rd.id);
   }
   rd=await one('SELECT * FROM rounds WHERE id=?',rd.id);
  }
 }
 if(!rd.ended_at)return;
 if(r.mode==='solo'&&!manual)return;
 if(r.mode==='multi'&&t<rd.ended_at+RESULT_MS)return;
 if(r.round>=r.total){await run("UPDATE rooms SET status='finished',updated_at=? WHERE id=? AND round=? AND status='active'",t,id,r.round);return;}
 await batch([['UPDATE rooms SET round=round+1,updated_at=? WHERE id=? AND round=? AND status=\'active\'',[t,id,r.round]],['UPDATE rounds SET started_at=? WHERE room=? AND number=? AND started_at IS NULL AND EXISTS(SELECT 1 FROM rooms WHERE id=? AND round=?)',[t+(r.mode==='multi'?READY_MS:0),id,r.round+1,id,r.round+1]]]);
}
// Other players never see an account id: it contains the login id and would be a permanent tracking key.
// Inside a room each player is known by a label derived from the room and the account, so it is stable for
// that table, different at every other table, and cannot be turned back into the account id.
// Leaving a match before it finishes gives it up: the rounds already won stay on the scoreboard, but that player
// cannot take the match. Leaving the results screen afterwards changes nothing. Expects members as m and rooms as r.
const FORFEITED="(m.left_at IS NOT NULL AND NOT (r.status='finished' AND m.left_at>=r.updated_at))";
// The label other players see instead of an account id.
export function publicId(room:string,user:string|null|undefined){return user?'p_'+createHash('sha256').update(room+'\n'+user).digest('hex').slice(0,24):null;}
// Everything one player's screen needs to draw the game. Answers are included only after the round has ended.
export async function roomState(id:string,u:Awaited<ReturnType<typeof identity>>){await advance(id,u.id);const r=await memberRoom(id,u.id);const rd=await one('SELECT * FROM rounds WHERE room=? AND number=?',id,r.round);const players=(await many("SELECT m.user,m.last_seen,m.left_at,COALESCE(p.name,'Guest') AS name,p.avatar,(SELECT COUNT(*) FROM rounds rr WHERE rr.room=m.room AND rr.winner=m.user) AS wins,CASE WHEN "+FORFEITED+" THEN 1 ELSE 0 END AS forfeited FROM members m JOIN rooms r ON r.id=m.room LEFT JOIN profiles p ON p.id=m.user WHERE m.room=? ORDER BY forfeited,wins DESC,m.joined_at",id)).map(p=>({...p,forfeited:!!p.forfeited}));const pub=(user:string|null)=>publicId(id,user);let round=null;if(rd){const s=JSON.parse(rd.snapshot) as Snapshot;const attempt=await one('SELECT correct,answer FROM attempts WHERE round=? AND user=?',rd.id,u.id);round={id:rd.id,number:rd.number,startedAt:rd.started_at,endedAt:rd.ended_at,winner:pub(rd.winner),outcome:rd.outcome,puzzle:publicPuzzle(s),solution:rd.ended_at?solution(s):null,explanation:rd.ended_at?s.explanation:null,submitted:!!attempt&&(r.kind==='mcq'||wrongGuesses(attempt).count>=3),guessesLeft:r.kind==='mcq'?null:Math.max(0,3-wrongGuesses(attempt).count),passed:passed(attempt),submittedChoice:attempt&&r.kind==='mcq'&&/^\d+$/.test(attempt.answer)?Number(attempt.answer):null,correctChoice:r.kind==='mcq'&&rd.ended_at?Number(s.answer):null,deadline:r.mode==='multi'?rd.started_at+ROUND_SECONDS[r.kind as Kind]*1000:null};}
 // Who has nothing left to do this round (answered, out of guesses or passed). It says nothing about what they answered.
 const turns=new Set<string>(rd&&r.mode==='multi'&&!rd.ended_at?(await many('SELECT user,correct,answer FROM attempts WHERE round=?',rd.id)).filter(a=>lockedOut(r.kind as Kind,a)).map(a=>a.user):[]);
 // One player left standing after the others walked away: that player takes the match whatever the score.
 const staying=players.filter(p=>!p.forfeited);
 // After a match, the room Play again opened. A player already seated there is taken to it.
 const nextRoom=r.mode==='multi'&&r.status==='finished'?await one('SELECT r.id,r.status,m.left_at,m.user AS seated FROM rooms r LEFT JOIN members m ON m.room=r.id AND m.user=? WHERE r.id=?',u.id,rematchId(id)):null;
 return {next:nextRoom?{id:nextRoom.id,seated:!!nextRoom.seated&&!nextRoom.left_at,open:nextRoom.status==='waiting'}:null,room:{id:r.id,code:r.code,kind:r.kind,locale:r.locale,mode:r.mode,status:r.status,host:pub(r.host),total:r.total,maxPlayers:MAX_PLAYERS,awayMs:AWAY_MS,resultMs:RESULT_MS,forfeit:r.mode==='multi'&&r.status==='finished'&&staying.length===1&&players.length>1},round,players:players.map(p=>({...p,user:pub(p.user),done:turns.has(p.user)})),serverTime:now(),me:pub(u.id),profile:u.signed?await profile(u.id):null,history:(await many('SELECT number,winner,outcome,ended_at FROM rounds WHERE room=? AND ended_at IS NOT NULL ORDER BY number',id)).map(h=>({...h,winner:pub(h.winner)}))};
}
// Checks an answer. The first correct one wins the round, and HR is paid only the first time a player solves that
// puzzle. Word games allow 3 guesses, Multiple Choice allows 1. With "skip", it takes 5 HR and ends the round (solo).
export async function submit(id:string,roundId:string,answer:unknown,u:Awaited<ReturnType<typeof identity>>,skip=false){await advance(id,u.id);const r=await memberRoom(id,u.id);const rd=await one('SELECT * FROM rounds WHERE room=? AND number=?',id,r.round);if(!rd||rd.id!==roundId||r.status!=='active')throw new GameError('The round has changed.');if(rd.ended_at)return {correct:rd.winner===u.id,closed:true};const t=now();if(!rd.started_at||t<rd.started_at)throw new GameError('The round has not started yet.');if(skip&&(r.mode!=='solo'||!u.signed))throw new GameError('Skips are available in signed-in solo play.');const s=JSON.parse(rd.snapshot) as Snapshot;
 if(r.kind==='mcq'&&await one('SELECT id FROM attempts WHERE round=? AND user=?',rd.id,u.id))throw new GameError('You have already answered this round.');
 if(skip){const n=uid();await batch([["UPDATE rounds SET ended_at=?,outcome='skipped',nonce=? WHERE id=? AND ended_at IS NULL AND (SELECT COALESCE(SUM(amount),0) FROM wallet WHERE user=?)>=5",[t,n,rd.id,u.id]],["INSERT OR IGNORE INTO wallet(id,user,amount,reason,created_at) SELECT ?,?,-5,'Skip',? WHERE EXISTS(SELECT 1 FROM rounds WHERE id=? AND nonce=?)",['skip:'+rd.id,u.id,t,rd.id,n]]]);if((await one('SELECT nonce FROM rounds WHERE id=?',rd.id)).nonce!==n)throw new GameError('You need 5 HR to skip.');return {skipped:true};}
 const correct=checkAnswer(s,answer),elapsed=Math.min(t-rd.started_at,2147483647),nonce=uid();
 if(r.kind!=='mcq'){
  const attempt=await one('SELECT correct,answer FROM attempts WHERE round=? AND user=?',rd.id,u.id);
  const {count:guesses,last}=wrongGuesses(attempt);
  if(guesses>=3)throw new GameError('No guesses left this round.');
  if(!correct){
   // The same wrong answer again (a double tap, a retry after a reload) is not a new guess.
   const key=guessKey(r.kind as Kind,answer);
   if(guesses>0&&key&&key===last)return {correct:false,guessesLeft:3-guesses,repeated:true};
   await run('INSERT INTO attempts(id,round,user,correct,answer,elapsed,created_at) VALUES(?,?,?,0,?,?,?) ON CONFLICT(round,user) DO UPDATE SET answer=excluded.answer,elapsed=excluded.elapsed,created_at=excluded.created_at',uid(),rd.id,u.id,(guesses+1)+':'+key,elapsed,t);
   if(r.mode==='solo'&&guesses===2)await run("UPDATE rounds SET ended_at=?,outcome='incorrect' WHERE id=? AND ended_at IS NULL",t,rd.id);
   return {correct:false,guessesLeft:2-guesses};
  }
 }
 const prior=u.signed&&await one('SELECT 1 FROM attempts a JOIN rounds rr ON rr.id=a.round WHERE a.user=? AND a.correct=1 AND rr.content_id=? LIMIT 1',u.id,rd.content_id);
 if(correct){const q:[string,any[]][]=[['UPDATE rounds SET ended_at=?,winner=?,outcome=\'solved\',nonce=? WHERE id=? AND ended_at IS NULL AND started_at<=?',[t,u.id,nonce,rd.id,t]],['INSERT INTO attempts(id,round,user,correct,answer,elapsed,created_at) SELECT ?,?,?,1,?,?,? WHERE EXISTS(SELECT 1 FROM rounds WHERE id=? AND nonce=?) ON CONFLICT(round,user) DO UPDATE SET correct=1,answer=excluded.answer,elapsed=excluded.elapsed,created_at=excluded.created_at',[uid(),rd.id,u.id,JSON.stringify(answer),elapsed,t,rd.id,nonce]]];if(u.signed&&!prior)q.push(["INSERT OR IGNORE INTO wallet(id,user,amount,reason,created_at) SELECT ?,?,?,'Correct answer',? WHERE EXISTS(SELECT 1 FROM rounds WHERE id=? AND nonce=?)",['reward:'+rd.id,u.id,reward(elapsed),t,rd.id,nonce]]);await batch(q);const won=(await one('SELECT nonce FROM rounds WHERE id=?',rd.id))?.nonce===nonce;return {correct:won,reward:won&&u.signed&&!prior?reward(elapsed):0};}
 const q:[string,any[]][]=[['INSERT OR IGNORE INTO attempts(id,round,user,correct,answer,elapsed,created_at) SELECT ?,?,?,0,?,?,? WHERE EXISTS(SELECT 1 FROM rounds WHERE id=? AND ended_at IS NULL)',[uid(),rd.id,u.id,JSON.stringify(answer),elapsed,t,rd.id]]];if(r.mode==='solo')q.push(["UPDATE rounds SET ended_at=?,outcome='incorrect' WHERE id=? AND ended_at IS NULL",[t,rd.id]]);await batch(q);return {correct:false};
}
// In a match a player may give up on a round. It uses up their turn; when everyone at the table has, the round
// closes at once with no winner and the answer is shown. The puzzle does not come back.
export async function passRound(id:string,roundId:string,u:Awaited<ReturnType<typeof identity>>){await advance(id,u.id);const r=await memberRoom(id,u.id);if(r.mode!=='multi')throw new GameError('Passing is for matches with friends.');const rd=await one('SELECT * FROM rounds WHERE room=? AND number=?',id,r.round);if(!rd||rd.id!==roundId||r.status!=='active')throw new GameError('The round has changed.');if(rd.ended_at)return {passed:false,closed:true};const t=now();if(!rd.started_at||t<rd.started_at)throw new GameError('The round has not started yet.');
 const attempt=await one('SELECT correct,answer FROM attempts WHERE round=? AND user=?',rd.id,u.id);
 if(lockedOut(r.kind as Kind,attempt))return {passed:false};
 await run('INSERT INTO attempts(id,round,user,correct,answer,elapsed,created_at) VALUES(?,?,?,0,?,?,?) ON CONFLICT(round,user) DO UPDATE SET answer=excluded.answer,elapsed=excluded.elapsed,created_at=excluded.created_at',uid(),rd.id,u.id,r.kind==='mcq'?PASS:'3:'+PASS,Math.min(t-rd.started_at,2147483647),t);
 return {passed:true};
}
// Counts for one player: puzzles solved, games played, and matches won with friends.
const STATS="SELECT (SELECT COUNT(*) FROM attempts WHERE user=? AND correct=1) AS solved,(SELECT COUNT(*) FROM members WHERE user=?) AS games,(SELECT COUNT(*) FROM rooms r WHERE r.mode='multi' AND r.status='finished' AND ((SELECT COUNT(*) FROM rounds WHERE room=r.id AND winner=?)>0 OR EXISTS(SELECT 1 FROM members m WHERE m.room=r.id AND "+FORFEITED+")) AND EXISTS(SELECT 1 FROM members m WHERE m.room=r.id AND m.user=? AND NOT "+FORFEITED+") AND NOT EXISTS(SELECT 1 FROM members m WHERE m.room=r.id AND m.user!=? AND NOT "+FORFEITED+" AND (SELECT COUNT(*) FROM rounds WHERE room=r.id AND winner=m.user)>=(SELECT COUNT(*) FROM rounds WHERE room=r.id AND winner=?))) AS wins";
// Those counts.
export async function playerStats(id:string):Promise<{solved:number;games:number;wins:number}>{return one(STATS,id,id,id,id,id,id);}
// What one player may see of another: only someone at the same table, and only these fields.
export async function roomPlayer(id:string,playerId:string,u:Awaited<ReturnType<typeof identity>>){await memberRoom(id,u.id);// The caller names a player by the room label it was given, never by account id.
 const p=(await many('SELECT m.user,p.name,p.avatar FROM members m JOIN profiles p ON p.id=m.user WHERE m.room=?',id)).find(row=>publicId(id,row.user)===playerId);if(!p)throw new GameError('Player not found.',404);const stats=await playerStats(p.user);return {name:p.name,avatar:p.avatar||null,solved:stats.solved,wins:stats.wins};}
// What every page asks for first: the profile, unfinished games, and how many puzzles there are.
export async function dashboard(u:Awaited<ReturnType<typeof identity>>){await init();const p=await ensureProfile(u);return {profile:p,signedIn:u.signed,stats:u.signed?await one("SELECT COUNT(*) AS answered,COALESCE(SUM(correct),0) AS correct FROM attempts WHERE user=?",u.id):null,active:await many("SELECT r.id,r.kind,r.mode,r.code FROM rooms r JOIN members m ON m.room=r.id WHERE m.user=? AND m.left_at IS NULL AND r.status IN ('waiting','active') AND (r.mode='solo' OR ?=1) ORDER BY r.created_at DESC",u.id,u.signed?1:0),counts:await many('SELECT kind,locale,COUNT(*) AS n FROM content WHERE active=1 GROUP BY kind,locale')};}
