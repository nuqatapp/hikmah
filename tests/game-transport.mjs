// Checks lib/game/transport.ts: each request is sent once, and errors come back in the right language.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const dir=mkdtempSync(join(tmpdir(),'hikmah-transport-')),originalFetch=globalThis.fetch,originalDocument=globalThis.document;
try{
 await build({entryPoints:['lib/game/transport.ts','lib/game/start-game.ts'],outdir:dir,outExtension:{'.js':'.mjs'},bundle:true,platform:'node',format:'esm'});
 const {gameApi,gameErrorText}=await import(pathToFileURL(join(dir,'transport.mjs')).href);
 const {startGame}=await import(pathToFileURL(join(dir,'start-game.mjs')).href);
 const en=(a,b)=>a,ar=(a,b)=>b;
 const english='The game service is temporarily unavailable. Please try again.';
 const arabic=gameErrorText(english,ar);
 assert(/[\u0600-\u06ff]/.test(arabic));assert.equal(gameErrorText(arabic,en),english);
 assert.equal(gameErrorText('Choose a game and language.',ar),'اختر لعبة ولغة.');
 let calls=0;let mode='success';let sent;
 globalThis.fetch=async(url,options)=>{calls++;sent={url,options};if(mode==='offline')throw new TypeError('internal network detail');if(mode==='html')return new Response('<h1>private upstream detail</h1>',{status:502});if(mode==='bad-json')return new Response('bad json');if(mode==='validation')return Response.json({error:'Choose a game and language.'},{status:400});if(mode==='unavailable')return Response.json({error:'internal service detail'},{status:503});return Response.json({state:{round:2},correct:true})};
 assert.deepEqual(await gameApi('answer',{id:'room',answer:'test'},undefined,'en'),{state:{round:2},correct:true});
 assert.equal(sent.options.method,'POST');assert.equal(JSON.parse(sent.options.body).action,'answer');
 for(const scenario of ['offline','html','bad-json','unavailable'])for(const locale of ['en','ar']){
  mode=scenario;const before=calls;
  await assert.rejects(()=>gameApi('answer',{answer:'test'},undefined,locale),error=>{assert(!error.message.includes('internal')&&!error.message.includes('<h1>')&&!error.message.includes('Unexpected token'));assert(locale==='ar'?/[\u0600-\u06ff]/.test(error.message):/game/.test(error.message));return true});
  assert.equal(calls,before+1,'a failed move must not be replayed automatically');
 }
 mode='validation';await assert.rejects(()=>gameApi('create',{},undefined,'en'),/Choose a game and language/);
 mode='success';await gameApi('room',undefined,{id:'room'},'en');assert.match(sent.url,/action=room/);assert.match(sent.url,/id=room/);
 globalThis.document={documentElement:{lang:'en'}};
 globalThis.fetch=async()=>{document.documentElement.lang='ar';return new Response('unavailable',{status:503})};
 await assert.rejects(()=>gameApi('dashboard'),error=>/[\u0600-\u06ff]/.test(error.message),'a pending request must use the current UI language when it fails');
 document.documentElement.lang='en';
 // Reads are repeated quietly after a short failure, but not after a clear answer.
 globalThis.fetch=async()=>{calls++;return calls===1?new Response('waking up',{status:503}):Response.json({ok:true})};
 calls=0;assert.deepEqual(await gameApi('dashboard',undefined,undefined,'en'),{ok:true});assert.equal(calls,2,'a read retries after a short failure');
 globalThis.fetch=async()=>{calls++;return Response.json({error:'Choose a game and language.'},{status:400})};
 calls=0;await assert.rejects(()=>gameApi('dashboard',undefined,undefined,'en'),/Choose a game/);assert.equal(calls,1,'a clear refusal is not retried');
 globalThis.fetch=async()=>{calls++;return new Response('gateway timeout',{status:504})};
 calls=0;await assert.rejects(()=>gameApi('dashboard',undefined,undefined,'en'));assert.equal(calls,1,'a timed out read is not repeated');
 // Starting a game: never two games from one press.
 const noPause=async()=>{};
 const server=(script)=>{const log=[];globalThis.fetch=async(url,options)=>{const action=options?.body?JSON.parse(options.body).action:new URL(url,'http://x').searchParams.get('action');log.push(action);return script(action,log)};return log};
 const input={kind:'mcq',locale:'en',mode:'solo'};
 // 1. The first try made the game but its answer was lost: open that game, do not make another.
 let log=server((action)=>action==='create'?new Response('waking up',{status:503}):Response.json({active:[{id:'old',kind:'mcq',mode:'solo'},{id:'new',kind:'mcq',mode:'solo'}]}));
 assert.deepEqual(await startGame(input,['old'],noPause),{id:'new',code:undefined});assert.deepEqual(log,['create','dashboard']);
 // 2. Nothing was made and the failure was quick: ask once more.
 log=server((action,l)=>action==='create'?(l.filter(a=>a==='create').length===1?new Response('waking up',{status:503}):Response.json({id:'second',code:'ABC'})):Response.json({active:[]}));
 assert.deepEqual(await startGame(input,[],noPause),{id:'second',code:'ABC'});assert.deepEqual(log,['create','dashboard','create']);
 // 3. The first try timed out, so it may still finish: never send a second create.
 log=server((action)=>action==='create'?Response.json({error:'x'},{status:503,headers:{'X-Hikmah-Error-Type':'TimeoutError'}}):Response.json({active:[]}));
 await assert.rejects(()=>startGame(input,[],noPause),/temporarily unavailable/);assert.deepEqual(log,['create','dashboard']);
 // 4. A clear refusal is shown as it is, with no second try.
 log=server(()=>Response.json({error:'You have too many games in progress. Finish or leave one first.'},{status:400}));
 await assert.rejects(()=>startGame(input,[],noPause),/too many games/);assert.deepEqual(log,['create']);
 // 5. A game of another kind or one shown before the press is not mistaken for the new one.
 log=server((action,l)=>action==='create'?(l.filter(a=>a==='create').length===1?new Response('x',{status:502}):Response.json({id:'fresh'})):Response.json({active:[{id:'old',kind:'mcq',mode:'solo'},{id:'other',kind:'letters',mode:'solo'}]}));
 assert.equal((await startGame(input,['old'],noPause)).id,'fresh');
 console.log('Passed: localized connection/service errors, safe non-JSON handling, no automatic move replay, quiet read retries, one game per Play press, authoritative state and validation messages preserved.');
}finally{globalThis.fetch=originalFetch;if(originalDocument===undefined)delete globalThis.document;else globalThis.document=originalDocument;rmSync(dir,{recursive:true,force:true})}
