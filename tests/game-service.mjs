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
 for(let n=1;n<=5;n++){clock+=4000;const sa=await s.roomState(multi.id,a),sb=await s.roomState(multi.id,b);assert.deepEqual(sa.round.puzzle,sb.round.puzzle,'identical puzzles');const rd=await s.one('SELECT * FROM rounds WHERE id=?',sa.round.id);const prior=await s.one('SELECT 1 FROM attempts a JOIN rounds rr ON rr.id=a.round WHERE a.user=? AND a.correct=1 AND rr.content_id=?',a.id,rd.content_id);const move=await s.submit(multi.id,rd.id,solve(JSON.parse(rd.snapshot)),a);assert.equal(move.reward,prior?0:7);const second=await s.submit(multi.id,rd.id,solve(JSON.parse(rd.snapshot)),b);assert(!second.correct,'second solver cannot win');assert.equal((await s.one('SELECT COUNT(*) n FROM wallet WHERE id=?','reward:'+rd.id)).n,prior?0:1);clock+=6100;await s.advance(multi.id,b.id);roundsChecked++;}
 const result=await s.roomState(multi.id,b);assert.equal(result.room.status,'finished');assert.equal(result.players.find(p=>p.user===s.publicId(multi.id,a.id)).wins,5);
 // No account id reaches another player: every id in the room state is a label for this table only.
 const text=JSON.stringify({...result,profile:null}),mine=s.publicId(multi.id,b.id);
 assert.equal(text.includes(a.id),false,'the other player\'s account id is not in the room state');
 assert.equal(text.includes(b.id),false,'ids are labels, even for the reader');
 assert.equal(result.me,mine);assert.match(mine,/^p_[a-f0-9]{24}$/);
 assert.equal(result.room.host,s.publicId(multi.id,a.id));
 assert.deepEqual(result.history.map(h=>h.winner),Array(5).fill(s.publicId(multi.id,a.id)));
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
// Leaving before the end gives up the match. The rounds already won stay on the board, but the leaver cannot win.
async function matchWithLeaver(stayerWinsOne){
 const m=await s.createRoom('mcq','en','multi',a);await s.joinRoom(m.code,b);await s.startRoom(m.id,a.id);
 for(let n=1;n<=5;n++){
  clock+=4000;const st=await s.roomState(m.id,a),rd=await s.one('SELECT * FROM rounds WHERE id=?',st.round.id),snap=JSON.parse(rd.snapshot);
  assert.equal(st.round.number,n);
  if(n===1){assert((await s.submit(m.id,rd.id,solve(snap),b)).correct);}
  else if(n===2&&stayerWinsOne){assert((await s.submit(m.id,rd.id,solve(snap),a)).correct);}
  else{assert.equal((await s.submit(m.id,rd.id,(Number(snap.answer)+1)%snap.choices.length,a)).correct,false);
   // Everyone still at the table has answered, so the next poll closes the round.
   assert.equal((await s.roomState(m.id,a)).round.outcome,'no_correct');}
  clock+=6100;
  // Bob takes round 1, then walks away while the match is still running.
  if(n===1){await s.advance(m.id,b.id);await s.leaveRoom(m.id,b.id);}
  await s.roomState(m.id,a);
 }
 return m;
}
{
 const before={a:(await s.playerStats(a.id)).wins,b:(await s.playerStats(b.id)).wins};
 // One round each: before this rule it was a draw, or a win for the leaver when the stayer won nothing.
 const m=await matchWithLeaver(true),st=await s.roomState(m.id,a);
 assert.equal(st.room.status,'finished');
 assert.deepEqual(st.players.map(p=>[p.name,p.wins,p.forfeited]),[['Alice',1,false],['Bob',1,true]],'the player who stayed is listed first; the leaver keeps the round but is marked');
 assert.equal((await s.playerStats(a.id)).wins,before.a+1,'the player who stayed takes the match');
 assert.equal((await s.playerStats(b.id)).wins,before.b,'the leaver does not');
 // Leaving the results screen afterwards is not a forfeit.
 await s.leaveRoom(m.id,a.id);
 assert.equal((await s.playerStats(a.id)).wins,before.a+1);
 assert.equal((await s.one("SELECT CASE WHEN m.left_at IS NOT NULL AND NOT (r.status='finished' AND m.left_at>=r.updated_at) THEN 1 ELSE 0 END AS f FROM members m JOIN rooms r ON r.id=m.room WHERE m.room=? AND m.user=?",m.id,a.id)).f,0);
 // The leaver won the only round: nobody takes the match.
 const none=await matchWithLeaver(false),end=await s.roomState(none.id,a);
 assert.equal(end.room.status,'finished');
 assert.deepEqual(end.players.map(p=>[p.name,p.wins,p.forfeited]),[['Alice',0,false],['Bob',1,true]]);
 assert.equal((await s.playerStats(a.id)).wins,before.a+1);assert.equal((await s.playerStats(b.id)).wins,before.b,'a leaver never takes the match');
 await s.leaveRoom(none.id,a.id);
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
await assert.rejects(()=>s.submit(wrong.id,rd.id,Number(snap.answer),a),/already answered/);clock+=50000;st=await s.roomState(wrong.id,b);assert.equal(st.round.outcome,'timeout');assert.equal(st.round.correctChoice,Number(snap.answer));clock+=6100;st=await s.roomState(wrong.id,b);assert.equal(st.round.number,2);assert.equal(st.room.host,s.publicId(wrong.id,b.id),'host failover');await s.leaveRoom(wrong.id,a.id);await s.leaveRoom(wrong.id,b.id);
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
console.log(JSON.stringify({passed:true,seedPuzzles:80,completedRounds:roundsChecked,coverage:['all games and languages','solo and two-player races','identical puzzle snapshots','first solver wins','simultaneous submissions','duplicate reward prevention','guest resume, leave and isolation','wrong-answer lockout','repeat guess costs nothing','leaver forfeits the match','timeout','host recovery','skip charging','fresh migration']}));
}finally{Date.now=original;sql.close();rmSync(tmp,{recursive:true,force:true})}
