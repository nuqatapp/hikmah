// The main game test: plays all 80 starter puzzles and full games against a small local database.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const esbuild=await import('esbuild');
const tmp=mkdtempSync(join(tmpdir(),'hikmah-test-'));
const sql=new DatabaseSync(':memory:');
for(const f of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+f,'utf8'));
// The production Postgres schema adds a verified Auth identity mapping.
sql.exec('ALTER TABLE profiles ADD COLUMN auth_user_id TEXT; CREATE UNIQUE INDEX profile_auth_user ON profiles(auth_user_id); ALTER TABLE profiles ADD COLUMN name_key TEXT; CREATE UNIQUE INDEX profiles_name_key ON profiles(name_key);');
class Statement{constructor(q,args=[]){this.q=q;this.args=args}bind(...args){return new Statement(this.q,args)}async first(){return sql.prepare(this.q).get(...this.args)||null}async all(){return {results:sql.prepare(this.q).all(...this.args)}}async run(){return {meta:sql.prepare(this.q).run(...this.args)}}}
let serial=Promise.resolve();
globalThis.__db={prepare:q=>new Statement(q),batch:ss=>{const result=serial.then(async()=>{sql.exec('BEGIN');try{const out=[];for(const s of ss)out.push(await s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}});serial=result.catch(()=>{});return result}};
await esbuild.build({entryPoints:['lib/game/service.ts'],outfile:join(tmp,'service.mjs'),bundle:true,platform:'node',format:'esm',plugins:[{name:'local-test-adapters',setup(b){b.onResolve({filter:/^(@\/db\/raw|@\/app\/chatgpt-auth|next\/headers)$/},args=>({path:args.path,namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},args=>({contents:args.path==='@/db/raw'?'export function database(){return globalThis.__db}':args.path==='next/headers'?'export async function cookies(){return {get(){return {value:"g_00000000-0000-0000-0000-000000000000"}},set(){}}}':'export async function getChatGPTUser(){return null}'}))}}]});
await esbuild.build({entryPoints:['lib/game/rules.ts'],outfile:join(tmp,'rules.mjs'),bundle:true,platform:'node',format:'esm'});
const s=await import(pathToFileURL(join(tmp,'service.mjs')).href),rules=await import(pathToFileURL(join(tmp,'rules.mjs')).href);
let clock=1700000000000;const original=Date.now;Date.now=()=>clock;
const a={id:'test-alice',name:'Alice',signed:true},b={id:'test-bob',name:'Bob',signed:true},guest={id:'g_00000000-0000-0000-0000-000000000000',name:'Guest',signed:false};
function solve(snapshot){return snapshot.kind==='mcq'?Number(snapshot.answer):snapshot.kind==='letters'?snapshot.answer:Object.fromEntries(Object.entries(snapshot.codes).map(([letter,code])=>[code,letter]));}
try{
await s.init();assert.equal((await s.many('SELECT id FROM content')).length,80);
await s.ensureProfile(a);await s.ensureProfile(a);await s.ensureProfile(b);assert.equal((await s.profile(a.id)).balance,20);assert.equal((await s.profile(b.id)).balance,20);
assert.equal(await s.isAdmin(a.id),false,'first signup must not become administrator');
const mapped={id:'sb_11111111-1111-4111-8111-111111111111',authUserId:'11111111-1111-4111-8111-111111111111',name:'Mapped',signed:true};
await s.ensureProfile(mapped);await s.ensureProfile(mapped);
// Display names are unique: a second account with a held name gets the next free numbered variant.
assert.equal(rules.nameKey(' أَحمد   علي '),rules.nameKey('احمد علي'));assert.equal(rules.nameKey('Alice'),rules.nameKey('aLICE'));
const twins=[{id:'test-alice-2',name:'alice',signed:true},{id:'test-alice-3',name:'ALICE',signed:true},{id:'test-long',name:'L'.repeat(40),signed:true},{id:'test-long-2',name:'L'.repeat(40),signed:true}];
for(const twin of twins)await s.ensureProfile(twin);
assert.deepEqual(await Promise.all(twins.map(async twin=>(await s.profile(twin.id)).name)),['alice 2','ALICE 3','L'.repeat(40),'L'.repeat(38)+' 2']);
assert.equal((await s.profile(twins[0].id)).balance,20);assert(!('name_key' in await s.profile(a.id)));
assert.equal(await s.nameTaken('ALICE'),true);assert.equal(await s.nameTaken('Alice',a.id),false,'keeping your own name is allowed');assert.equal(await s.nameTaken('Someone new'),false);
assert.equal((await s.profile(mapped.id)).auth_user_id,mapped.authUserId);
assert.equal((await s.profile(mapped.id)).balance,20,'mapping cannot duplicate welcome credit');
for(const c of JSON.parse(readFileSync('lib/game/seed.json','utf8'))){const snap=rules.snapshot(c),pub=rules.publicPuzzle(snap);assert(rules.checkAnswer(snap,solve(snap)),c.id);assert(!rules.checkAnswer(snap,c.kind==='mcq'?-1:c.kind==='letters'?'invalid':{}));assert(!('answer' in pub));if(c.kind==='cryptogram'){assert.equal(pub.prompt,'');assert(!JSON.stringify(pub).includes('cipherMap'));}if(c.kind==='letters')assert(pub.prompt.includes('_____'),c.id);}
await assert.rejects(()=>s.createRoom('mcq','en','multi',guest),/Sign in/);
let roundsChecked=0;
for(const kind of ['letters','mcq','cryptogram'])for(const locale of ['en','ar']){
 const solo=await s.createRoom(kind,locale,'solo',a);assert.equal((await s.roomState(solo.id,a)).room.total,10);
 for(let n=1;n<=10;n++){const state=await s.roomState(solo.id,a),rd=await s.one('SELECT * FROM rounds WHERE id=?',state.round.id);clock+=4000;const before=(await s.profile(a.id)).balance;const result=await s.submit(solo.id,rd.id,solve(JSON.parse(rd.snapshot)),a);assert(result.correct);await s.submit(solo.id,rd.id,solve(JSON.parse(rd.snapshot)),a);assert.equal((await s.profile(a.id)).balance,before+7,'duplicate reward');await s.advance(solo.id,a.id,true);roundsChecked++;}
 assert.equal((await s.roomState(solo.id,a)).room.status,'finished');
 const multi=await s.createRoom(kind,locale,'multi',a);await s.joinRoom(multi.code,b);await assert.rejects(()=>s.startRoom(multi.id,b.id),/host/);await s.startRoom(multi.id,a.id);
 for(let n=1;n<=9;n++){clock+=4000;const sa=await s.roomState(multi.id,a),sb=await s.roomState(multi.id,b);assert.deepEqual(sa.round.puzzle,sb.round.puzzle,'identical puzzles');const rd=await s.one('SELECT * FROM rounds WHERE id=?',sa.round.id);const prior=await s.one('SELECT 1 FROM attempts a JOIN rounds rr ON rr.id=a.round WHERE a.user=? AND a.correct=1 AND rr.content_id=?',a.id,rd.content_id);const move=await s.submit(multi.id,rd.id,solve(JSON.parse(rd.snapshot)),a);assert.equal(move.reward,prior?0:7);const second=await s.submit(multi.id,rd.id,solve(JSON.parse(rd.snapshot)),b);assert(!second.correct,'second solver cannot win');assert.equal((await s.one('SELECT COUNT(*) n FROM wallet WHERE id=?','reward:'+rd.id)).n,prior?0:1);clock+=6100;await s.advance(multi.id,b.id);roundsChecked++;}
 const result=await s.roomState(multi.id,b);assert.equal(result.room.status,'finished');assert.equal(result.players.find(p=>p.user===s.publicId(multi.id,a.id)).wins,9);
 // No account id reaches another player: every id in the room state is a label for this table only.
 const text=JSON.stringify({...result,profile:null}),mine=s.publicId(multi.id,b.id);
 assert.equal(text.includes(a.id),false,'the other player\'s account id is not in the room state');
 assert.equal(text.includes(b.id),false,'ids are labels, even for the reader');
 assert.equal(result.me,mine);assert.match(mine,/^p_[a-f0-9]{24}$/);
 assert.equal(result.room.host,s.publicId(multi.id,a.id));
 assert.deepEqual(result.history.map(h=>h.winner),Array(9).fill(s.publicId(multi.id,a.id)));
 assert.notEqual(s.publicId(solo.id,a.id),s.publicId(multi.id,a.id),'a different label at every table');
}
// Simultaneous correct submissions still award one round and one reward.
// Player card: only someone at the same table may ask, only about someone at that table, and only these fields come back.
const table=await s.createRoom('mcq','en','multi',a);await s.joinRoom(table.code,b);
const bLabel=s.publicId(table.id,b.id);
const seen=await s.roomPlayer(table.id,bLabel,a);
await assert.rejects(()=>s.roomPlayer(table.id,b.id,a),error=>error.status===404,'an account id is not accepted in place of the room label');
assert.deepEqual(Object.keys(seen).sort(),['avatar','name','solved','wins']);assert.equal(seen.name,'Bob');assert.equal(typeof seen.solved,'number');assert.equal(typeof seen.wins,'number');
await assert.rejects(()=>s.roomPlayer(table.id,bLabel,mapped),error=>error.status===403,'someone outside the room is refused');
await assert.rejects(()=>s.roomPlayer(table.id,bLabel,guest),error=>error.status===403);
await assert.rejects(()=>s.roomPlayer(table.id,s.publicId(table.id,mapped.id),a),error=>error.status===404,'a profile outside the room cannot be looked up');
assert.deepEqual(Object.keys(await s.playerStats(a.id)).sort(),['games','solved','wins']);
// --- Difficulty: every game is dealt from easy to hard -------------------------------------------------
{
 assert.deepEqual(rules.difficultyPlan(5),[1,1,2,2,3]);
 assert.deepEqual(rules.difficultyPlan(10),[1,1,1,1,2,2,2,3,3,3]);
 assert.deepEqual(rules.difficultyPlan(1),[1]);
 const est=(kind,locale,answer,prompt='')=>rules.estimateDifficulty({kind,locale,answer,prompt});
 assert.deepEqual(['will','grape','silver','leveler','sufficient'].map(w=>est('letters','en',w)),[1,2,2,3,3]);
 assert.deepEqual(['طير','كلمة','تصفق','الحجر','الظريف'].map(w=>est('letters','ar',w)),[1,2,2,2,3]);
 assert.equal(est('mcq','en','1','Anything at all'),2);
 assert.deepEqual([est('cryptogram','en','','Time is money'),est('cryptogram','en','','A stitch in time saves nine'),est('cryptogram','en','','The pen is mightier than the sword')],[1,2,3]);
 // Dealing keeps the caller's preference order inside each level, and falls back to the nearest level in a thin pool.
 const pool=[3,1,2,3,1,2,1,3,2,1].map((difficulty,i)=>({id:'p'+i,difficulty}));
 assert.deepEqual(rules.dealByDifficulty(pool,5).map(p=>p.id),['p1','p4','p2','p5','p0']);
 assert.deepEqual(rules.dealByDifficulty([{id:'a',difficulty:3},{id:'b',difficulty:3},{id:'c'}],3).map(p=>p.id),['c','a','b'],'no level 1 available: the easiest on hand goes first; a missing level counts as medium');
 assert.deepEqual(rules.dealByDifficulty(pool,50).length,10);
 // A real game: levels never go down, the board shows the level, and the answer still stays private.
 for(const [kind,mode,total] of [['letters','solo',10],["cryptogram","multi",9],['mcq','solo',10]]){
  const room=await s.createRoom(kind,'en',mode,a);
  const levels=(await s.many('SELECT snapshot FROM rounds WHERE room=? ORDER BY number',room.id)).map(r=>JSON.parse(r.snapshot).difficulty);
  assert.equal(levels.length,total);assert.deepEqual(levels,[...levels].sort(),kind+' is dealt easy to hard');
  if(kind!=='mcq')assert.ok(levels[0]<levels[levels.length-1],kind+' ramps up');
  if(mode==='solo'){const st=await s.roomState(room.id,a);assert.equal(st.round.puzzle.difficulty,levels[0]);}
  await s.leaveRoom(room.id,a.id);
 }
}
// --- Match rules -------------------------------------------------------------------------------------
const c=twins[0];
async function begin(kind,...players){const m=await s.createRoom(kind,'en','multi',players[0]);for(const p of players.slice(1))await s.joinRoom(m.code,p);await s.startRoom(m.id,players[0].id);clock+=4000;return m;}
async function current(m,u){const st=await s.roomState(m.id,u),rd=st.round&&await s.one('SELECT * FROM rounds WHERE id=?',st.round.id);return {st,rd,snap:rd&&JSON.parse(rd.snapshot)};}
// The results pause, then the short countdown into the next round.
async function nextRound(m,...players){await wait(m,6100,...players);await wait(m,2500,...players);}
{
 // Between two rounds: 2 seconds to see the answer, then the next puzzle opens 1 second later. 3 seconds in all.
 const m=await begin('letters',a,b),{rd,snap,st}=await current(m,a);
 assert.equal(st.room.resultMs,2000,'the screens are told how long the answer shows');
 assert((await s.submit(m.id,rd.id,solve(snap),a)).correct);const ended=clock;
 clock=ended+1999;assert.equal((await s.roomState(m.id,b)).round.number,1,'the answer stays for 2 full seconds');
 clock=ended+2000;const next=(await s.roomState(m.id,b)).round;
 assert.equal(next.number,2);assert.equal(next.startedAt-ended,3000,'3 seconds from the right answer to the next puzzle');
 const early=await s.one('SELECT * FROM rounds WHERE id=?',next.id);
 await assert.rejects(()=>s.submit(m.id,next.id,solve(JSON.parse(early.snapshot)),b),/not started yet/,'nobody can answer before it opens');
 clock=next.startedAt;assert((await s.submit(m.id,next.id,solve(JSON.parse(early.snapshot)),b)).correct);
 await s.leaveRoom(m.id,b.id);
}
const wrongChoice=snap=>(Number(snap.answer)+1)%snap.choices.length;
// Everyone polls like an open screen does, so nobody counts as disconnected while time passes.
async function wait(m,ms,...players){for(let left=ms;left>0;left-=Math.min(left,10000)){clock+=Math.min(left,10000);for(const p of players)await s.roomState(m.id,p);}}
{
 // Two players and one leaves: the match ends there and the player who stayed takes it, whatever the score.
 const before={a:(await s.playerStats(a.id)).wins,b:(await s.playerStats(b.id)).wins};
 const m=await begin('mcq',a,b),{rd,snap}=await current(m,a);
 assert((await s.submit(m.id,rd.id,solve(snap),b)).correct);
 await nextRound(m,a,b);
 const second=(await current(m,a)).st;assert.equal(second.round.number,2);
 await s.leaveRoom(m.id,b.id);
 const end=await s.roomState(m.id,a);
 assert.equal(end.room.status,'finished','a match does not go on with one player');
 assert.equal(end.room.forfeit,true);assert.equal(end.round.outcome,'forfeit');
 assert.deepEqual(end.players.map(p=>[p.name,p.wins,p.forfeited]),[['Alice',0,false],['Bob',1,true]]);
 assert.equal((await s.playerStats(a.id)).wins,before.a+1,'the player who stayed takes the match with no rounds won');
 assert.equal((await s.playerStats(b.id)).wins,before.b,'the leaver does not, despite winning a round');
 await assert.rejects(()=>s.roomState(m.id,b),error=>error.status===403&&/no longer in this match/.test(error.message)&&error.code==='match_left','the leaver is out of the room and is told why');
 // Leaving the results screen afterwards is not a forfeit.
 await s.leaveRoom(m.id,a.id);
 assert.equal((await s.playerStats(a.id)).wins,before.a+1);
}
{
 // Three players and one leaves: two remain, so the match carries on and is decided by rounds.
 const before={a:(await s.playerStats(a.id)).wins,c:(await s.playerStats(c.id)).wins,b:(await s.playerStats(b.id)).wins};
 const m=await begin('mcq',a,b,c);
 for(let n=1;n<=9;n++){
  const {st,rd,snap}=await current(m,a);assert.equal(st.round.number,n);assert.equal(st.room.status,'active');
  // Bob takes round 1 and leaves; Alice takes rounds 2 and 3; nobody takes the rest.
  if(n===1)assert((await s.submit(m.id,rd.id,solve(snap),b)).correct);
  else if(n<=3)assert((await s.submit(m.id,rd.id,solve(snap),a)).correct);
  else{await s.submit(m.id,rd.id,wrongChoice(snap),a);await s.submit(m.id,rd.id,wrongChoice(snap),c);assert.equal((await s.roomState(m.id,a)).round.outcome,'no_correct','both players still here have answered, so the round closes without waiting for the one who left');}
  if(n===1){await wait(m,6100,a,b,c);await s.leaveRoom(m.id,b.id);await wait(m,2500,a,c);}
  else await nextRound(m,a,c);
 }
 const end=await s.roomState(m.id,c);
 assert.equal(end.room.status,'finished');assert.equal(end.room.forfeit,false);
 assert.deepEqual(end.players.map(p=>[p.wins,p.forfeited]),[[2,false],[0,false],[1,true]]);
 assert.equal((await s.playerStats(a.id)).wins,before.a+1);assert.equal((await s.playerStats(c.id)).wins,before.c);assert.equal((await s.playerStats(b.id)).wins,before.b);
}
{
 // Missing Letters: once every player has used three guesses the round closes at once and shows the answer.
 const m=await begin('letters',a,b),{rd}=await current(m,a);
 for(const guess of ['!','?','#'])await s.submit(m.id,rd.id,guess,a);
 let st=await s.roomState(m.id,a);assert.equal(st.round.guessesLeft,0);assert.equal(st.round.endedAt,null,'the other player still has guesses');assert.equal(st.round.solution,null);
 for(const guess of ['!','?'])await s.submit(m.id,rd.id,guess,b);
 const last=await s.submit(m.id,rd.id,'#',b);assert.equal(last.guessesLeft,0);
 st=await s.roomState(m.id,b);
 assert.equal(st.round.outcome,'no_correct');assert.equal(st.round.winner,null);assert.equal(typeof st.round.solution,'string');
 assert(st.round.endedAt<st.round.deadline,'closed well before the clock ran out');
 // Passing: a player gives up the round. One pass locks that player; when the whole table has passed the round closes.
 await nextRound(m,a,b);
 const next=await current(m,a);assert.equal(next.st.round.number,2);
 assert.deepEqual(await s.passRound(m.id,next.rd.id,a),{passed:true});
 st=await s.roomState(m.id,a);assert.equal(st.round.passed,true);assert.equal(st.round.guessesLeft,0);assert.equal(st.round.submitted,true);assert.equal(st.round.endedAt,null);
 await assert.rejects(()=>s.submit(m.id,next.rd.id,next.snap.answer,a),/No guesses left/,'a pass is final for that round');
 assert.deepEqual(await s.passRound(m.id,next.rd.id,a),{passed:false},'passing twice changes nothing');
 assert.equal((await s.roomState(m.id,b)).round.passed,false);
 await s.passRound(m.id,next.rd.id,b);
 st=await s.roomState(m.id,b);assert.equal(st.round.outcome,'no_correct');assert.equal(st.round.winner,null);assert.equal(st.round.solution,next.snap.answer);
 assert.deepEqual(st.players.map(p=>p.wins),[0,0],'nobody scores a passed round');
 // The clock: a round nobody finishes closes exactly at its deadline, however late a screen asks.
 await nextRound(m,a,b);
 const third=await current(m,a);assert.equal(third.st.round.number,3);
 await wait(m,100000,a,b);
 const timed=await s.one('SELECT * FROM rounds WHERE id=?',third.rd.id);
 assert.equal(timed.outcome,'timeout');assert.equal(timed.ended_at,timed.started_at+90000,'stamped at the deadline, not at the late poll');
 assert.equal((await s.roomState(m.id,a)).round.number,4,'and the next round has already begun');
 // Disconnected: a screen silent for two minutes of play has left. With one player remaining the match is over.
 // Nobody can put another player out: there is no such action, for the host or anyone else.
 assert.equal(typeof s.removeAway,'undefined');
 await wait(m,100000,a);
 assert.equal((await s.roomState(m.id,a)).room.status,'active','100 seconds of silence is not enough');
 assert.equal((await s.roomState(m.id,a)).room.awayMs,120000);
 await wait(m,25000,a);
 const alone=await s.roomState(m.id,a);
 assert.equal(alone.room.status,'finished');assert.equal(alone.room.forfeit,true);
 assert.deepEqual(alone.players.map(p=>[p.name,p.forfeited]),[['Alice',false],['Bob',true]]);
 await assert.rejects(()=>s.roomState(m.id,b),error=>error.status===403);
 await s.leaveRoom(m.id,a.id);
}
{
 // Three at the table and one goes silent: after two minutes that player is out and the other two play on.
 const three=await begin('cryptogram',a,b,c);
 await wait(three,100000,a,c);
 let st=await s.roomState(three.id,c);assert.deepEqual(st.players.map(p=>!!p.left_at),[false,false,false]);
 await wait(three,25000,a,c);
 st=await s.roomState(three.id,c);assert.equal(st.room.status,'active');assert.deepEqual(st.players.filter(p=>p.left_at).map(p=>p.name),['Bob']);
 await s.leaveRoom(three.id,c.id);await s.leaveRoom(three.id,a.id);
}
{
 // Quiz: a pass counts as that player's answer. Passing is for matches only.
 const m=await begin('mcq',a,b),{rd,snap}=await current(m,a);
 await s.submit(m.id,rd.id,wrongChoice(snap),a);
 assert.deepEqual(await s.passRound(m.id,rd.id,b),{passed:true});
 const st=await s.roomState(m.id,b);assert.equal(st.round.outcome,'no_correct');assert.equal(st.round.passed,true);assert.equal(st.round.submittedChoice,null);
 await s.leaveRoom(m.id,b.id);await s.leaveRoom(m.id,a.id);
 const alone=await s.createRoom('letters','en','solo',a),round=(await s.roomState(alone.id,a)).round;
 await assert.rejects(()=>s.passRound(alone.id,round.id,a),/matches with friends/);
 await s.leaveRoom(alone.id,a.id);
 // A table seats five.
 const full=await s.createRoom('mcq','en','multi',a),seats=[1,2,3,4].map(n=>({id:'test-seat-'+n,name:'Seat '+n,signed:true}));
 for(const seat of seats)await s.joinRoom(full.code,seat);
 assert.equal((await s.inviteInfo(full.code,b)).state,'full');assert.equal((await s.inviteInfo(full.code,b)).players,5);
 await assert.rejects(()=>s.joinRoom(full.code,b),/Room is full/);
 assert.equal((await s.roomState(full.id,a)).room.maxPlayers,5);
 for(const seat of seats)await s.leaveRoom(full.id,seat.id);await s.leaveRoom(full.id,a.id);
}
// Invites: friendly six-character codes, a join card for signed-in friends, and old eight-character codes still work.
assert.match(table.code,/^[ACDEFGHJKLMNPQRTUVWXY34679]{6}$/);
const invited=await s.inviteInfo(' '+table.code.toLowerCase().slice(0,3)+'-'+table.code.toLowerCase().slice(3)+' ',mapped);
assert.deepEqual(invited,{id:null,code:table.code,kind:'mcq',locale:'en',hostName:'Alice',players:2,member:false,state:'open'});
assert.deepEqual([(await s.inviteInfo(table.code,a)).state,(await s.inviteInfo(table.code,a)).id],['member',table.id]);
await assert.rejects(()=>s.inviteInfo(table.code,guest),error=>error.status===401,'guests sign in before seeing an invitation');
await assert.rejects(()=>s.inviteInfo('ZZZZZZ',a),error=>error.status===404);
await s.run("UPDATE rooms SET code='A1B2C3D4' WHERE id=?",table.id);
assert.equal((await s.joinRoom('a1b2c3d4',mapped)).id,table.id,'old eight-character codes keep working');
assert.equal((await s.joinRoom(' A1B2-C3D4 ',mapped)).id,table.id);
await s.leaveRoom(table.id,mapped.id);
await s.startRoom(table.id,a.id);assert.equal((await s.inviteInfo('A1B2C3D4',mapped)).state,'started');
await s.leaveRoom(table.id,b.id);await s.leaveRoom(table.id,a.id);
const race=await s.createRoom('cryptogram','en','multi',a);await s.joinRoom(race.code,b);await s.startRoom(race.id,a.id);clock+=4000;
let raceState=await s.roomState(race.id,a),raceRound=await s.one('SELECT * FROM rounds WHERE id=?',raceState.round.id);const correctAnswer=solve(JSON.parse(raceRound.snapshot));
const competing=await Promise.all([s.submit(race.id,raceRound.id,correctAnswer,a),s.submit(race.id,raceRound.id,correctAnswer,b)]);assert.equal(competing.filter(x=>x.correct).length,1);assert.equal((await s.one('SELECT COUNT(*) n FROM wallet WHERE id=?','reward:'+raceRound.id)).n,competing.some(move=>move.reward>0)?1:0);await s.leaveRoom(race.id,a.id);await s.leaveRoom(race.id,b.id);
// Wrong quiz answers lock the user out, then a timeout advances the match.
const wrong=await s.createRoom('mcq','en','multi',a);await s.joinRoom(wrong.code,b);await s.startRoom(wrong.id,a.id);clock+=4000;let st=await s.roomState(wrong.id,a),rd=await s.one('SELECT * FROM rounds WHERE id=?',st.round.id),snap=JSON.parse(rd.snapshot);
const wrongIndex=(Number(snap.answer)+1)%snap.choices.length;
await s.submit(wrong.id,rd.id,wrongIndex,a);
assert.equal((await s.roomState(wrong.id,a)).round.submittedChoice,wrongIndex);
assert.equal((await s.roomState(wrong.id,b)).round.submittedChoice,null);
assert.equal((await s.roomState(wrong.id,a)).round.correctChoice,null);
await assert.rejects(()=>s.submit(wrong.id,rd.id,Number(snap.answer),a),/already answered/);await wait(wrong,50000,a,b);st=await s.roomState(wrong.id,b);assert.equal(st.history[0].outcome,'timeout');assert.equal((await s.one('SELECT ended_at-started_at AS ran FROM rounds WHERE id=?',rd.id)).ran,45000);if(st.round.number===1){assert.equal(st.round.correctChoice,Number(snap.answer));await nextRound(wrong,a,b);}st=await s.roomState(wrong.id,b);assert.equal(st.round.number,2);
// The host's screen goes silent: after two minutes they are out, the remaining player becomes host and takes the match.
await wait(wrong,125000,b);st=await s.roomState(wrong.id,b);assert.equal(st.room.host,s.publicId(wrong.id,b.id),'host failover');assert.equal(st.room.status,'finished');assert.equal(st.room.forfeit,true);await s.leaveRoom(wrong.id,b.id);
// Skip charging is atomic and cannot repeat.
const skip=await s.createRoom('letters','en','solo',b);st=await s.roomState(skip.id,b);let balance=(await s.profile(b.id)).balance;await s.submit(skip.id,st.round.id,null,b,true);await s.submit(skip.id,st.round.id,null,b,true);assert.equal((await s.profile(b.id)).balance,balance-5);await s.leaveRoom(skip.id,b.id);
// Guest play works without a wallet and cannot access someone else's game.
const g=await s.createRoom('letters','en','solo',guest);st=await s.roomState(g.id,guest);await assert.rejects(()=>s.roomState(g.id,a),/Join/);rd=await s.one('SELECT * FROM rounds WHERE id=?',st.round.id);await s.submit(g.id,rd.id,solve(JSON.parse(rd.snapshot)),guest);assert.equal((await s.one('SELECT COUNT(*) n FROM wallet WHERE user=?',guest.id)).n,0);
assert.deepEqual((await s.dashboard(guest)).active.map(room=>room.id),[g.id]);
assert.deepEqual((await s.dashboard({...guest,id:'g_other'})).active,[]);
// A second, different game can start while the first is still open.
const parallel=await s.createRoom('mcq','ar','solo',guest);
assert.deepEqual((await s.dashboard(guest)).active.map(room=>room.id).sort(),[g.id,parallel.id].sort());
await s.leaveRoom(parallel.id,guest.id);
const resumed=await s.roomState(g.id,guest);
assert.equal(resumed.round.id,st.round.id);
assert.equal(resumed.round.outcome,'solved');
await s.leaveRoom(g.id,guest.id);
assert.deepEqual((await s.dashboard(guest)).active,[]);
const replacement=await s.createRoom('mcq','ar','solo',guest);
assert.notEqual(replacement.id,g.id);
assert.deepEqual((await s.dashboard(guest)).active.map(room=>room.id),[replacement.id]);
await s.leaveRoom(replacement.id,guest.id);
const word=await s.createRoom('letters','en','solo',guest);
const wordRound=(await s.roomState(word.id,guest)).round;
clock+=26*86400_000;
// A wrong guess costs one life; the identical answer sent again (double tap, retry after reload) costs nothing.
const first=await s.submit(word.id,wordRound.id,'!',guest);assert.equal(first.guessesLeft,2);assert.equal(first.repeated,undefined);
for(let i=0;i<3;i++){const again=await s.submit(word.id,wordRound.id,' ! ',guest);assert.deepEqual(again,{correct:false,guessesLeft:2,repeated:true});}
assert.equal((await s.roomState(word.id,guest)).round.guessesLeft,2);
assert.equal((await s.submit(word.id,wordRound.id,'?',guest)).guessesLeft,1);
// Going back to an earlier wrong answer is a new guess: only an immediate repeat is free.
assert.equal((await s.roomState(word.id,guest)).round.endedAt,null);
assert.equal((await s.submit(word.id,wordRound.id,'!',guest)).guessesLeft,0);
assert.equal((await s.roomState(word.id,guest)).round.outcome,'incorrect');
assert.equal((await s.one('SELECT elapsed FROM attempts WHERE round=?',wordRound.id)).elapsed,2147483647);
// Cryptogram: same mapping twice is one guess, whatever the key order or letter case.
const code=await s.createRoom('cryptogram','en','solo',guest);
const codeRound=(await s.roomState(code.id,guest)).round;
assert.equal((await s.submit(code.id,codeRound.id,{1:'a',2:'b'},guest)).guessesLeft,2);
assert.deepEqual(await s.submit(code.id,codeRound.id,{2:'B',1:'A'},guest),{correct:false,guessesLeft:2,repeated:true});
assert.equal((await s.submit(code.id,codeRound.id,{1:'a',2:'c'},guest)).guessesLeft,1);
// A row written before this rule holds the count alone and still reads as that many guesses.
await s.run("UPDATE attempts SET answer='2' WHERE round=?",codeRound.id);
assert.equal((await s.roomState(code.id,guest)).round.guessesLeft,1);
assert.equal((await s.submit(code.id,codeRound.id,{1:'a',2:'c'},guest)).guessesLeft,0);
assert.equal((await s.roomState(code.id,guest)).round.outcome,'incorrect');
await s.leaveRoom(code.id,guest.id);
{
 // Play again: everyone still at the finished table moves to one new waiting room with a new code and fresh scores.
 const d={id:'test-dana',name:'Dana',signed:true};await s.ensureProfile(d);
 const m=await begin('mcq',a,b,c,d);
 await assert.rejects(()=>s.rematch(m.id,a),/not over yet/,'not while the match is running');
 for(let n=1;n<=9;n++){const {rd,snap}=await current(m,a);assert((await s.submit(m.id,rd.id,solve(snap),a)).correct);if(n<9)await nextRound(m,a,b,c,d);}
 await wait(m,6100,a,b,c,d);
 assert.equal((await s.roomState(m.id,a)).room.status,'finished');
 // Dana closed the results screen a minute ago: she is not moved, but can still follow her friends.
 clock+=40000;await s.roomState(m.id,a);await s.roomState(m.id,b);await s.roomState(m.id,c);
 assert.equal((await s.roomState(m.id,a)).next,null,'no new room before anyone asks');
 const first=await s.rematch(m.id,b),second=await s.rematch(m.id,a);
 assert.equal(first.id,second.id,'every press reaches the same room');assert.equal(first.id,s.rematchId(m.id));
 const fresh=await s.roomState(first.id,a),old=await s.one('SELECT code FROM rooms WHERE id=?',m.id);
 assert.equal(fresh.room.status,'waiting');assert.notEqual(fresh.room.code,old.code,'a new room code');assert.match(fresh.room.code,/^[ACDEFGHJKLMNPQRTUVWXY34679]{6}$/);
 assert.equal(fresh.room.kind,'mcq');assert.equal(fresh.room.total,9);assert.equal(fresh.room.host,s.publicId(first.id,a.id),'the host stays host');
 assert.deepEqual(fresh.players.map(p=>p.wins),[0,0,0],'scores start again');assert.equal(fresh.history.length,0);
 assert.equal((await s.many('SELECT user FROM members WHERE room=? AND left_at IS NULL',first.id)).length,3,'Alice, Bob and Charlie are seated');
 assert.equal((await s.roomState(m.id,c)).next.seated,true,'the results screen sends seated players on');
 const late=(await s.roomState(m.id,d)).next;assert.equal(late.seated,false);assert.equal(late.open,true);
 assert.equal((await s.rematch(m.id,d)).id,first.id,'a player who was away joins by pressing Play again');
 // New friends join with the new code while the room waits.
 const e={id:'test-erin',name:'Erin',signed:true};await s.ensureProfile(e);
 await assert.rejects(()=>s.joinRoom(old.code,e),/already started/,'the old code stays locked');
 assert.equal((await s.joinRoom(fresh.room.code,e)).id,first.id);
 assert.equal((await s.roomState(first.id,a)).players.length,5);
 // The host picks another game: the puzzles are dealt again, everyone stays seated.
 await assert.rejects(()=>s.configureRoom(first.id,b.id,'letters','ar'),/Only the host/);
 await assert.rejects(()=>s.configureRoom(first.id,a.id,'chess','en'),/Choose a game/);
 await s.configureRoom(first.id,a.id,'letters','ar');
 const changed=await s.roomState(first.id,b);
 assert.equal(changed.room.kind,'letters');assert.equal(changed.room.locale,'ar');assert.equal(changed.room.total,9);assert.equal(changed.players.length,5);
 const rounds=await s.many('SELECT c.kind,c.locale FROM rounds r JOIN content c ON c.id=r.content_id WHERE r.room=?',first.id);
 assert.equal(rounds.length,9);assert(rounds.every(x=>x.kind==='letters'&&x.locale==='ar'),'only the new game is dealt');
 // Starting locks the room exactly as before.
 await s.startRoom(first.id,a.id);
 await assert.rejects(()=>s.configureRoom(first.id,a.id,'mcq','en'),/already started/);
 await assert.rejects(()=>s.rematch(first.id,a),/not over yet/);
 // Opening a Play again room counts against the open-game cap; taking a seat in one that exists does not.
 const capped=await begin('mcq',e,b);for(let n=1;n<=9;n++){const {rd,snap}=await current(capped,e);await s.submit(capped.id,rd.id,solve(snap),e);if(n<9)await nextRound(capped,e,b);}await wait(capped,6100,e,b);
 assert.equal((await s.roomState(capped.id,e)).room.status,'finished');
 const held=[];while((await s.one("SELECT COUNT(*) AS n FROM rooms r JOIN members m ON m.room=r.id WHERE m.user=? AND m.left_at IS NULL AND r.status IN ('waiting','active')",e.id)).n<s.MAX_OPEN_GAMES)held.push(await s.createRoom('mcq','en','solo',e));
 await assert.rejects(()=>s.rematch(capped.id,e),/too many games/,'no new room past the cap');
 const opened=await s.rematch(capped.id,b);assert.equal((await s.roomState(opened.id,b)).room.status,'waiting','another player at the table can still open it');
 for(const h of held)await s.leaveRoom(h.id,e.id);
}
console.log(JSON.stringify({passed:true,seedPuzzles:80,completedRounds:roundsChecked,coverage:['all games and languages','solo and two-player races','identical puzzle snapshots','first solver wins','simultaneous submissions','duplicate reward prevention','guest resume, leave and isolation','wrong-answer lockout','repeat guess costs nothing','match ends when one player remains','three-player forfeit','round closes when all are out of guesses','passing','deadline stamping','two minute disconnect','five-player cap','easy to hard dealing','timeout','host recovery','play again with a new code','host changes the game before the start','skip charging','fresh migration']}));
}finally{Date.now=original;sql.close();rmSync(tmp,{recursive:true,force:true})}
