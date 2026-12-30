// Runs the BUILT backend file against a real Postgres database, with the live migrations applied. Used by GitHub's checks.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import postgres from 'postgres';
import {handleBackend} from '../supabase/functions/hikmah-api/index.js';

const url=new URL(process.env.HIKMAH_TEST_DATABASE_URL||'');
assert(['127.0.0.1','localhost'].includes(url.hostname)&&url.pathname==='/hikmah_test',
  'Use an empty local hikmah_test database.');
process.env.SUPABASE_DB_URL=url.href;
const sql=postgres(url.href,{max:1});
const token='8'.repeat(64);

async function request(actor,action,body,query={}){
  const target=new URL('https://backend.invalid');
  target.search=new URLSearchParams({resource:'game',method:body?'POST':'GET',action,...query});
  return handleBackend(new Request(target,{
    method:'POST',
    headers:{'x-hikmah-server-token':token,'x-hikmah-actor':encodeURIComponent(JSON.stringify(actor)),
      'x-hikmah-client':'9'.repeat(64),'content-type':'application/json'},
    body:body?JSON.stringify({action,...body}):undefined,
  }));
}

try{
  await sql.unsafe(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE supabase_auth_admin;
    CREATE SCHEMA auth; CREATE TABLE auth.users (id uuid PRIMARY KEY);`);
  const directory=new URL('../supabase/migrations/',import.meta.url);
  for(const file of (await readdir(directory)).filter(name=>name.endsWith('.sql')).sort()){
    const migration=await readFile(new URL(file,directory),'utf8');
    await sql.begin(tx=>tx.unsafe(migration));
  }
  const digest=createHash('sha256').update(token).digest('hex');
  await sql`INSERT INTO hikmah.server_credentials (id,token_hash) VALUES ('ci',${digest})`;
  async function signupTicket(email,proof){
    const result=await handleBackend(new Request('https://backend.invalid/?resource=signup-guard&method=POST',{
      method:'POST',headers:{'x-hikmah-server-token':token,'x-hikmah-client':'7'.repeat(64),'x-hikmah-proof':proof,'content-type':'application/json'},
      body:JSON.stringify({email}),
    }));
    assert.equal(result.status,200);
    return (await result.json()).ticket;
  }
  async function signupHook(email,ticket){
    const event={user:{email,app_metadata:{provider:'email'},user_metadata:{hikmah_signup_ticket:ticket}}};
    return sql.begin(async tx=>{
      await tx`SET LOCAL ROLE supabase_auth_admin`;
      const [{result}]=await tx`SELECT hikmah.require_verified_email_signup(${tx.json(event)}::jsonb) AS result`;
      return result;
    });
  }
  const email='approved@example.invalid';
  const ticket=await signupTicket(email,'4'.repeat(64));
  assert.equal((await signupHook(email,null)).error.http_code,403);
  assert.equal((await signupHook('different@example.invalid',ticket)).error.http_code,403);
  assert.deepEqual(await signupHook(email,ticket),{});
  assert.equal((await signupHook(email,ticket)).error.http_code,403);
  const expired=await signupTicket(email,'5'.repeat(64));
  const expiredKey='admit:'+createHash('sha256').update(email+':'+expired).digest('hex');
  await sql`UPDATE hikmah.site_settings SET value=${String(Date.now()-1000)} WHERE key=${expiredKey}`;
  assert.equal((await signupHook(email,expired)).error.http_code,403);
  console.log('Passed PostgreSQL signup hook approval, email binding, replay and expiry checks.');

  const adminId='11111111-1111-4111-8111-111111111111';
  const playerId='22222222-2222-4222-8222-222222222222';
  const admin={id:'sb_'+adminId,authUserId:adminId,name:'CI admin',signed:true};
  const player={id:'sb_'+playerId,authUserId:playerId,name:'CI player',signed:true};
  await sql`INSERT INTO auth.users(id) VALUES (${adminId}),(${playerId})`;
  const consent={version:'2026-11-13',accepted:true,legalCapacity:true,capacity:'self'};
  assert.equal((await request(admin,'consent',consent)).status,200);
  assert.equal((await request(player,'consent',consent)).status,200);
  const guest={id:'g_00000000-0000-4000-8000-000000000001',name:'CI guest',signed:false};
  await sql`INSERT INTO hikmah.site_settings(key,value) VALUES ('admin_user',${admin.id})`;

  assert.equal((await request(guest,'admin')).status,401);
  assert.equal((await request(player,'admin')).status,403);
  const response=await request(admin,'admin');
  assert.equal(response.status,200);
  const {content}=await response.json();
  assert(content.length>=80);
  const puzzle=content.find(item=>item.active===1);
  assert.equal((await request(player,'archive',{id:puzzle.id,active:false})).status,403);
  assert.equal((await request(admin,'archive',{id:puzzle.id,active:false})).status,200);
  assert.equal((await sql`SELECT active FROM hikmah.content WHERE id=${puzzle.id}`)[0].active,0);
  assert.equal((await request(admin,'archive',{id:puzzle.id,active:true})).status,200);
  assert.equal((await sql`SELECT active FROM hikmah.content WHERE id=${puzzle.id}`)[0].active,1);

  assert.equal((await request(player,'ban',{id:admin.id,banned:true})).status,403);
  assert.equal((await request(admin,'ban',{id:admin.id,banned:true})).status,400);
  assert.equal((await request(admin,'ban',{id:player.id,banned:true})).status,200);
  assert.equal((await request(player,'create',{kind:'mcq',locale:'en',mode:'solo'})).status,403);
  assert.equal((await request(admin,'ban',{id:player.id,banned:false})).status,200);
  const create=await request(player,'create',{kind:'mcq',locale:'en',mode:'solo'});
  assert.equal(create.status,200);
  const {id}=await create.json();
  const [round]=await sql`SELECT id,snapshot FROM hikmah.rounds WHERE room=${id} AND number=1`;
  const snapshot=JSON.parse(round.snapshot);
  const answer=await request(player,'answer',{id,roundId:round.id,answer:Number(snapshot.answer)});
  assert.equal(answer.status,200);
  assert.equal((await answer.json()).reward,7);

  // Display names are unique across accounts, whatever the letter case.
  const rename=(actor,name)=>request(actor,'profile',{name,locale:'en'});
  const taken=await rename(player,'ci ADMIN');
  assert.equal(taken.status,400);assert.equal((await taken.json()).code,'name_taken');
  assert.equal((await rename(player,'CI player')).status,200,'saving your own name is allowed');
  assert.equal((await rename(player,'Renamed player')).status,200);
  assert.equal((await rename(admin,'CI player')).status,200,'a released name can be taken');
  assert.equal((await rename(admin,'CI admin')).status,200);assert.equal((await rename(player,'CI player')).status,200);
  const guardName=name=>handleBackend(new Request('https://backend.invalid/?resource=signup-guard&method=POST',{method:'POST',
    headers:{'x-hikmah-server-token':token,'x-hikmah-client':'6'.repeat(64),'x-hikmah-proof':'6'.repeat(64),'content-type':'application/json'},body:JSON.stringify({email:'new@example.invalid',name})}));
  const takenSignup=await guardName(' ci player ');
  assert.equal(takenSignup.status,409);assert.equal((await takenSignup.json()).code,'name_taken');
  assert.equal((await guardName('Fresh nickname')).status,200);
  await assert.rejects(sql`UPDATE hikmah.profiles SET name_key=(SELECT name_key FROM hikmah.profiles WHERE id=${admin.id}) WHERE id=${player.id}`,/profiles_name_key/,'the database itself refuses a duplicate');

  // Difficulty: the migration adds the column with its range check, seeded puzzles carry an estimate,
  // and the puzzle editor stores the administrator's level or estimates one.
  const levels=await sql`SELECT kind,count(DISTINCT difficulty)::int AS n,min(difficulty)::int AS low,max(difficulty)::int AS high FROM hikmah.content GROUP BY kind ORDER BY kind`;
  assert.deepEqual(levels.map(row=>[row.kind,row.low,row.high]),[['cryptogram',1,3],['letters',1,3],['mcq',2,2]]);
  await assert.rejects(sql`UPDATE hikmah.content SET difficulty=4 WHERE id=(SELECT id FROM hikmah.content LIMIT 1)`,/content_difficulty/);
  const levelPuzzle={kind:'letters',locale:'en',prompt:'Fortune favors the bold.',answer:'bold',choices:[],clues:[],explanation:'',active:1};
  const saved=await request(admin,'content',{content:{...levelPuzzle,difficulty:3}});
  assert.equal(saved.status,200);
  const savedId=(await saved.json()).id;
  assert.equal((await sql`SELECT difficulty FROM hikmah.content WHERE id=${savedId}`)[0].difficulty,3,'the chosen level is kept');
  assert.equal((await request(admin,'content',{content:{...levelPuzzle,id:savedId,difficulty:0}})).status,200);
  assert.equal((await sql`SELECT difficulty FROM hikmah.content WHERE id=${savedId}`)[0].difficulty,1,'automatic: a four-letter word is easy');
  assert.equal((await request(player,'content',{content:levelPuzzle})).status,403);
  await sql`DELETE FROM hikmah.content WHERE id=${savedId}`;

  // The public leaderboard lists verified, unsuspended accounts only.
  const board=async period=>(await (await request(guest,'leaderboard',null,{period})).json()).rows;
  await sql`INSERT INTO hikmah.profiles(id,name,created_at) VALUES ('multiplayer-test-ci-a','Integration ci-a',${Date.now()})`;
  await sql`INSERT INTO hikmah.attempts(id,round,"user",correct,answer,elapsed,created_at) VALUES ('ci-legacy-attempt',${round.id},'multiplayer-test-ci-a',1,'0',1000,${Date.now()})`;
  for(const period of ['week','all']){const rows=await board(period);assert.deepEqual(rows.map(row=>[row.rank,row.name,row.solved,row.points]),[[1,'CI player',1,10]],'unverified profiles stay off the '+period+' board');
    // Open to guests, so it carries no account id at all.
    assert.deepEqual(Object.keys(rows[0]).sort(),['avatar','name','points','rank','solved']);assert.equal(JSON.stringify(rows).includes(player.id),false);}
  assert.equal((await request(admin,'ban',{id:player.id,banned:true})).status,200);
  assert.deepEqual(await board('all'),[],'suspended accounts stay off the board');
  assert.equal((await request(admin,'ban',{id:player.id,banned:false})).status,200);
  assert.equal((await board('all')).length,1);
  await sql`DELETE FROM hikmah.attempts WHERE id='ci-legacy-attempt'`;
  await sql`DELETE FROM hikmah.profiles WHERE id='multiplayer-test-ci-a'`;
  const created=await request(player,'create',{kind:'mcq',locale:'ar',mode:'multi'});
  assert.equal(created.status,200);
  const match=await created.json();
  assert.equal((await request(admin,'room',null,{id:match.id})).status,403);
  // Rooms are invite only: no list of waiting rooms is served, and an invitation shows only the join card.
  assert.match(match.code,/^[ACDEFGHJKLMNPQRTUVWXY34679]{6}$/);
  assert.deepEqual(await (await request(admin,'lobby')).json(),{rooms:[]});
  const inviteResponse=await request(admin,'invite',null,{code:match.code.toLowerCase()});
  assert.equal(inviteResponse.status,200);
  assert.deepEqual((await inviteResponse.json()).invite,{id:null,code:match.code,kind:'mcq',locale:'ar',hostName:'CI player',players:1,member:false,state:'open'});
  assert.equal((await request(guest,'invite',null,{code:match.code})).status,401);
  assert.equal((await request(admin,'invite',null,{code:'ZZZZZZ'})).status,404);
  // Wrong room codes are counted per player: 30 an hour, then refused. Real rooms and other players are unaffected.
  for(let n=0;n<28;n++)assert.equal((await request(admin,n%2?'join':'invite',n%2?{code:'ZZZZZ'+'ACDEFGHJKLMNPQRTUVWXY34679'[n%26]}:null,n%2?{}:{code:'YYYYY'+'ACDEFGHJKLMNPQRTUVWXY34679'[n%26]})).status,404);
  assert.equal((await request(admin,'invite',null,{code:match.code})).status,200,'a real code costs nothing');
  assert.equal((await request(admin,'join',{code:'ZZZZZZ'})).status,404,'miss 30');
  const refused=await request(admin,'join',{code:'ZZZZZZ'});
  assert.equal(refused.status,429);assert.equal((await refused.json()).code,'over_request_rate_limit');assert.ok(Number(refused.headers.get('retry-after'))>0);
  assert.equal((await request(admin,'invite',null,{code:match.code})).status,429,'past the ceiling even a real code waits');
  assert.equal((await request(player,'invite',null,{code:match.code})).status,200,'another player is unaffected');
  assert.equal((await sql`SELECT count(*)::int AS n FROM hikmah.site_settings WHERE key LIKE ${'guard:%:code-miss:%'} AND key LIKE ${'%'+admin.id+'%'}`)[0].n,0,'the counter key does not contain the account id');
  await sql`DELETE FROM hikmah.site_settings WHERE key LIKE ${'guard:%:code-miss:%'}`;
  const joined=await request(admin,'join',{code:match.code});
  assert.equal(joined.status,200);
  assert.equal((await joined.json()).id,match.id);
  assert.equal((await request(admin,'start',{id:match.id})).status,403);
  const started=await request(player,'start',{id:match.id});
  assert.equal(started.status,200);
  const host=await started.json();
  // Player card: members of the room only, and never more than the public fields.
  // Players are named by their label for this room, never by account id.
  const label=host.state.me;
  assert.match(label,/^p_[a-f0-9]{24}$/);
  assert.equal(JSON.stringify({...host.state,profile:null}).includes('sb_'),false,'no account id in the room state');
  assert.equal((await request(admin,'room-player',null,{id:match.id,player:player.id})).status,404,'an account id is not accepted');
  const cardResponse=await request(admin,'room-player',null,{id:match.id,player:label});
  assert.equal(cardResponse.status,200);
  const card=(await cardResponse.json()).player;
  assert.deepEqual(Object.keys(card).sort(),['avatar','name','solved','wins']);
  assert.equal(card.name,'CI player');assert.equal(card.solved,1);
  assert.equal((await request(guest,'room-player',null,{id:match.id,player:label})).status,403);
  assert.equal((await request(admin,'room-player',null,{id:match.id,player:'sb_33333333-3333-4333-8333-333333333333'})).status,404);
  const member=await request(admin,'room',null,{id:match.id});
  assert.equal(member.status,200);
  assert.deepEqual((await member.json()).round.puzzle,host.state.round.puzzle);
  const first=host.state.round;
  assert.equal(first.correctChoice,null);
  await new Promise(resolve=>setTimeout(resolve,Math.max(0,first.startedAt-Date.now())+50));

  const [stored]=await sql`SELECT snapshot FROM hikmah.rounds WHERE id=${first.id}`;
  const correctChoice=Number(JSON.parse(stored.snapshot).answer);
  const results=await Promise.all([player,admin].map(actor=>
    request(actor,'answer',{id:match.id,roundId:first.id,answer:correctChoice})));
  assert(results.every(result=>result.ok));
  const moves=await Promise.all(results.map(result=>result.json()));
  assert.equal(moves.filter(move=>move.correct).length,1);
  assert(moves.every(move=>move.state.round.correctChoice===correctChoice));
  const rewards=await sql`SELECT amount FROM hikmah.wallet WHERE id=${'reward:'+first.id}`;
  assert.equal(rewards.length,1);
  assert(rewards[0].amount>0);
  console.log('Passed PostgreSQL admin authorization, solo rewards, and a two-account multiplayer race with one reward.');

  // Five phones at one table ask for the next puzzle in the same instant. Nobody gets an error, everyone gets the
  // same puzzle, and it opens about 3 seconds after the right answer.
  const table=[admin,player];
  for(const digit of ['3','4','5']){
    const authUserId=[8,4,4,4,12].map((length,part)=>part===2?'4'+digit.repeat(3):part===3?'8'+digit.repeat(3):digit.repeat(length)).join('-');
    const extra={id:'sb_'+authUserId,authUserId,name:'CI player '+digit,signed:true};
    await sql`INSERT INTO auth.users(id) VALUES (${authUserId})`;
    assert.equal((await request(extra,'consent',consent)).status,200);table.push(extra);
  }
  const five=await (await request(admin,'create',{kind:'letters',locale:'ar',mode:'multi'})).json();
  for(const friend of table.slice(1))assert.equal((await request(friend,'join',{code:five.code})).status,200);
  let turn=(await (await request(admin,'start',{id:five.id})).json()).state.round;
  for(let n=1;n<=3;n++){
    await new Promise(resolve=>setTimeout(resolve,Math.max(0,turn.startedAt-Date.now())+20));
    const [kept]=await sql`SELECT snapshot FROM hikmah.rounds WHERE id=${turn.id}`;
    const solved=await (await request(table[n],'answer',{id:five.id,roundId:turn.id,answer:JSON.parse(kept.snapshot).answer})).json();
    assert.equal(solved.correct,true);
    const {endedAt}=solved.state.round,{resultMs}=solved.state.room;
    await new Promise(resolve=>setTimeout(resolve,endedAt+resultMs-Date.now()+5));
    const asked=await Promise.all(table.map(friend=>request(friend,'room',null,{id:five.id})));
    assert.deepEqual(asked.map(result=>result.status),[200,200,200,200,200],'five phones asking at once');
    const seen=(await Promise.all(asked.map(result=>result.json()))).map(state=>state.round);
    assert(seen.every(round=>round.number===n+1&&round.id===seen[0].id&&round.startedAt===seen[0].startedAt));
    const gap=seen[0].startedAt-endedAt;assert(gap>=3000&&gap<3600,'the wait was '+gap+' ms');
    turn=seen[0];
  }
  console.log('Passed PostgreSQL five-player rounds: the next puzzle opens about 3 seconds after the right answer.');

  // Health: counted failures, release header on every response, administrator-only summary.
  const {BACKEND_VERSION}=await import('../supabase/functions/hikmah-api/index.js');
  const raw=(query,init={})=>handleBackend(new Request('https://backend.invalid/?'+new URLSearchParams(query),{method:'POST',...init,headers:{'x-hikmah-server-token':token,'content-type':'application/json',...init.headers}}));
  const rejected=await handleBackend(new Request('https://backend.invalid/',{method:'GET'}));
  assert.equal(rejected.status,405);assert.equal(rejected.headers.get('X-Hikmah-Backend-Version'),BACKEND_VERSION);
  const counters=async()=>Number((await sql`SELECT COALESCE(SUM(value::int),0) AS n FROM hikmah.site_settings WHERE key LIKE 'health:h:%'`)[0].n);
  const countersBefore=await counters();
  const unknown=await raw({resource:'game',method:'GET',action:'dashboard'},{headers:{'x-hikmah-server-token':'6'.repeat(64)}});
  assert.equal(unknown.status,401);assert.equal(unknown.headers.get('X-Hikmah-Backend-Version'),BACKEND_VERSION);
  assert.equal(await counters(),countersBefore,'callers without the server credential cannot write counters');
  assert.equal((await request(guest,'health')).status,401);
  assert.equal((await request(player,'health')).status,403);
  assert.equal((await raw({resource:'health-event',method:'POST'},{body:JSON.stringify({reason:'confirm_failed'})})).status,200);
  assert.equal((await raw({resource:'health-event',method:'POST'},{body:JSON.stringify({reason:'player@example.invalid'})})).status,400);
  assert.equal((await request(player,'not-a-real-action '+player.id,{})).status,404);
  const ran=await raw({resource:'maintenance',method:'POST'});
  assert.equal(ran.status,200);assert.equal(ran.headers.get('X-Hikmah-Backend-Version'),BACKEND_VERSION);
  const healthResponse=await request(admin,'health');
  assert.equal(healthResponse.status,200);assert.equal(healthResponse.headers.get('X-Hikmah-Backend-Version'),BACKEND_VERSION);
  const health=await healthResponse.json();
  const count=(kind,resource,action,status)=>health.failures.filter(row=>row.kind===kind&&row.resource===resource&&row.action===action&&row.status===status).reduce((total,row)=>total+row.count,0);
  assert.equal(count('auth','game','admin',401),1);assert.equal(count('auth','game','admin',403),1);
  assert.equal(count('auth','game','health',401),1);assert.equal(count('auth','game','health',403),1);
  assert.equal(count('game','game','ban',400),1);assert.equal(count('auth','site','confirm_failed',0),1);
  assert.equal(count('game','game','other',404),1,'unknown actions are counted under a fixed label');
  assert.equal(health.maintenance.ok,true);assert(Math.abs(health.maintenance.at-Date.now())<60_000);
  const healthRows=JSON.stringify(await sql`SELECT key,value FROM hikmah.site_settings WHERE key LIKE 'health:%'`);
  for(const value of [adminId,playerId,guest.id,'example.invalid','9'.repeat(64),token])assert(!healthRows.includes(value),'health rows hold no identifiers');
  await sql`INSERT INTO hikmah.site_settings(key,value) VALUES ('health:h:2020-01-01T00:game:game:create:503','4')`;
  assert.equal((await raw({resource:'maintenance',method:'POST'})).status,200);
  assert.equal((await sql`SELECT 1 FROM hikmah.site_settings WHERE key LIKE 'health:h:2020%'`).length,0,'old counters are pruned');
  console.log('Passed PostgreSQL health counters, maintenance status, pruning, release header and administrator-only access.');
}finally{
  await sql.end();
}
