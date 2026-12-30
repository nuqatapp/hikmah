// Two pretend phones play a match in a real Chrome, against the private local copy (tests/local-preview.mjs).
// Checks that fast and overlapping taps all count, once each, that scrolling over the letters adds nothing, and that
// the next puzzle reaches both phones before it opens, about 3 seconds after the right answer.
// Needs Google Chrome. Set CHROME_PATH when it is not called google-chrome.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const seeds=JSON.parse(readFileSync('lib/game/seed.json','utf8'));
// The first line of a program's output that matches.
function firstMatch(stream,pattern){return new Promise((resolve,reject)=>{let text='';const timer=setTimeout(()=>reject(new Error('No '+pattern+' in: '+text.slice(-600))),60_000);
 stream.on('data',data=>{text+=data;const found=text.match(pattern);if(found){clearTimeout(timer);resolve(found)}})})}

const site=spawn(process.execPath,['tests/local-preview.mjs'],{stdio:['pipe','pipe','inherit']});
const profile=mkdtempSync(join(tmpdir(),'hikmah-chrome-'));
let chrome;
try{
 const info=JSON.parse((await firstMatch(site.stdout,/^\{"preview".*\}$/m))[0]);
 chrome=spawn(process.env.CHROME_PATH||'google-chrome',['--headless=new','--no-sandbox','--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:['ignore','ignore','pipe']});
 const socket=new WebSocket((await firstMatch(chrome.stderr,/DevTools listening on (ws:\S+)/))[1]);
 await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject});
 const answers=new Map();let serial=0;
 socket.onmessage=({data})=>{const message=JSON.parse(data),wait=answers.get(message.id);if(!wait)return;answers.delete(message.id);if(message.error)wait.reject(new Error(message.error.message));else wait.resolve(message.result)};
 const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{answers.set(++serial,{resolve,reject});socket.send(JSON.stringify({id:serial,method,params,sessionId}))});

 // One phone: its own cookies, a phone-sized touch screen, signed in as one of the pretend players.
 async function phone(email){
  const {browserContextId}=await send('Target.createBrowserContext');
  const {targetId}=await send('Target.createTarget',{url:'about:blank',browserContextId});
  const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
  const call=(method,params)=>send(method,params,sessionId);
  await call('Page.enable');await call('Runtime.enable');
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:3,mobile:true});
  await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
  await call('Emulation.setFocusEmulationEnabled',{enabled:true});
  const run=async expression=>{const {result,exceptionDetails}=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(exceptionDetails)throw new Error(exceptionDetails.exception?.description||exceptionDetails.text);return result.value};
  const until=async(expression,what,ms=60_000)=>{const end=Date.now()+ms;for(;;){const value=await run(expression).catch(()=>null);if(value)return value;if(Date.now()>end)throw new Error('Waited too long for '+what+': '+await run('document.body.innerText.slice(0,500)').catch(()=>''));await sleep(20)}};
  const open=async(path,ready,what)=>{await call('Page.navigate',{url:info.preview+path});await until(ready,what)};
  const game=(action,body)=>run(`fetch('/api/game',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(${JSON.stringify({action,...body})})}).then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.error);return d})`);
  const room=id=>run(`fetch('/api/game?action=room&id=${id}').then(r=>r.json())`);
  // Fingers on the glass. "points" is every finger that is touching now.
  const touch=(type,points)=>call('Input.dispatchTouchEvent',{type,touchPoints:points});
  // The middle of an element, after bringing it into view.
  const spot=async(selector,index=0)=>run(`(()=>{const e=document.querySelectorAll(${JSON.stringify(selector)})[${index}];e.scrollIntoView({block:'center',behavior:'instant'});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  // Two thumbs: the second one lands before the first one lifts.
  const overlap=async(first,second)=>{const a={...first,id:1},b={...second,id:2};await touch('touchStart',[a]);await sleep(15);await touch('touchStart',[a,b]);await sleep(15);await touch('touchEnd',[b]);await sleep(15);await touch('touchEnd',[])};
  const tap=async point=>{await touch('touchStart',[{...point,id:1}]);await sleep(10);await touch('touchEnd',[])};
  await open('/login?mode=signin',`!!document.querySelector('input[name=password]')`,'the sign-in form');
  await sleep(1500);
  await run(`(()=>{const set=(name,value)=>{const e=document.querySelector('input[name='+name+']');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,value);e.dispatchEvent(new Event('input',{bubbles:true}))};set('email',${JSON.stringify(email)});set('password',${JSON.stringify(info.fixturePassword)});document.querySelector('input[name=password]').form.requestSubmit()})()`);
  await until(`!location.pathname.startsWith('/login')&&document.readyState==='complete'`,'signing in as '+email);
  return {call,run,until,open,game,room,touch,spot,overlap,tap};
 }
 const alice=await phone(info.fixtureUsers[0]),bob=await phone(info.fixtureUsers[1]);
 const KEYS='.keyboard button:not([aria-label])',ERASE='.keyboard button[aria-label]';
 const typed=who=>who.run(`Array.from(document.querySelectorAll('.tiles .tile'),e=>e.textContent).join('')`);
 const keys=who=>who.run(`Array.from(document.querySelectorAll(${JSON.stringify(KEYS)}),e=>e.textContent)`);
 const ready=who=>who.until(`!!document.querySelector(${JSON.stringify(KEYS)})&&!document.querySelector(${JSON.stringify(KEYS)}).disabled`,'the letters to open');
 async function clear(who){while(await typed(who)){await who.tap(await who.spot(ERASE));await sleep(30)}}
 async function match(kind,locale){
  const {id,code}=await alice.game('create',{kind,locale,mode:'multi'});await bob.game('join',{code});await alice.game('start',{id});
  await Promise.all([alice,bob].map(who=>who.open('/play?id='+id,`!!document.querySelector('.puzzle-panel')`,'the puzzle')));
  await Promise.all([ready(alice),ready(bob)]);return id;
 }

 // What a phone does with ordinary buttons. This is why letters were lost. Printed, not required.
 await alice.run(`(()=>{const box=document.createElement('div');box.id='plain';box.style.cssText='position:fixed;top:200px;left:20px;z-index:99999';window.plainClicks=0;for(let i=0;i<2;i++){const b=document.createElement('button');b.style.cssText='width:80px;height:80px';b.onclick=()=>window.plainClicks++;box.append(b)}document.body.append(box)})()`);
 await alice.overlap(await alice.spot('#plain button',0),await alice.spot('#plain button',1));await sleep(400);
 console.log('Ordinary buttons counted '+await alice.run('window.plainClicks')+' of 2 overlapping taps.');
 await alice.run(`document.getElementById('plain').remove()`);

 for(const locale of ['ar','en']){
  const id=await match('letters',locale);
  const bank=await keys(alice);
  // Two thumbs at once, and the order of the touches is kept.
  await alice.overlap(await alice.spot(KEYS,1),await alice.spot(KEYS,0));await sleep(100);
  assert.equal(await typed(alice),bank[1]+bank[0],'both overlapping letters count, in order');
  await sleep(400);assert.equal(await typed(alice),bank[1]+bank[0],'the click that follows a touch adds nothing');
  // One tap on the eraser removes one letter.
  await alice.tap(await alice.spot(ERASE));await sleep(400);
  assert.equal(await typed(alice),bank[1],'one tap erases one letter');
  await clear(alice);
  // Very fast taps, one after the other.
  const spots=[await alice.spot(KEYS,0),await alice.spot(KEYS,1),await alice.spot(KEYS,2)];
  for(const point of spots)await alice.tap(point);
  await sleep(100);assert.equal(await typed(alice),bank.slice(0,3).join(''),'fast taps all count');
  await clear(alice);
  // A finger that starts on a letter and scrolls the page.
  const from=await alice.spot(KEYS,0),top=await alice.run('scrollY');
  await alice.touch('touchStart',[{...from,id:1}]);
  for(let step=1;step<=12;step++){await alice.touch('touchMove',[{x:from.x,y:from.y+step*12*(top>150?1:-1),id:1}]);await sleep(16)}
  await alice.touch('touchEnd',[]);await sleep(500);
  assert.notEqual(await alice.run('scrollY'),top,'the page still scrolls from the letters');
  assert.equal(await typed(alice),'','scrolling over the letters adds nothing');
  // A keyboard and a mouse still use the normal click.
  await alice.run(`document.querySelectorAll(${JSON.stringify(KEYS)})[2].focus()`);
  for(const type of ['keyDown','keyUp'])await alice.call('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:type==='keyDown'?'\r':undefined});
  await sleep(100);assert.equal(await typed(alice),bank[2],'Enter on a letter counts once');
  await alice.run(`document.querySelectorAll(${JSON.stringify(KEYS)})[1].click()`);await sleep(100);
  assert.equal(await typed(alice),bank[2]+bank[1],'a click from a screen reader counts');

  // Rounds: each phone wins in turn by typing the answer with overlapping thumbs.
  for(let n=1;n<=3;n++){
   const who=n%2?bob:alice;
   await Promise.all([ready(alice),ready(bob)]);await clear(who);
   const {round}=await who.room(id),letters=await keys(who),word=Array.from(seeds.find(item=>item.id===round.puzzle.id).answer.replace(/\s/g,''));
   const used=new Set(),norm=value=>value.normalize('NFKC').replace(/[\u064B-\u065F\u0670\u0640]/g,'').replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').toUpperCase();
   const order=word.map(letter=>{const at=letters.findIndex((key,i)=>!used.has(i)&&norm(key)===norm(letter));assert(at>=0,'letter '+letter+' is on the keyboard');used.add(at);return at});
   for(let i=0;i<order.length;i+=2){const first=await who.spot(KEYS,order[i]);if(order[i+1]===undefined)await who.tap(first);else await who.overlap(first,await who.spot(KEYS,order[i+1]))}
   await sleep(60);assert.equal(norm(await typed(who)),norm(word.join('')),'the whole word is typed');
   // Note when each phone shows the next puzzle and when its letters open.
   for(const each of [alice,bob])await each.run(`(()=>{const old=document.querySelector('.puzzle-panel h2').textContent;window.shown=window.opened=0;const timer=setInterval(()=>{const h=document.querySelector('.puzzle-panel h2'),k=document.querySelector(${JSON.stringify(KEYS)});if(h&&h.textContent!==old){window.shown||=Date.now();if(k&&!k.disabled){window.opened=Date.now();clearInterval(timer)}}},10)})()`);
   await who.tap(await who.spot('.puzzle-panel > .btn'));
   await Promise.all([alice,bob].map(each=>each.until('window.opened','the next puzzle',15_000)));
   const after=await who.room(id),ended=after.history.at(-1).ended_at,gap=after.round.startedAt-ended;
   assert.equal(after.round.number,n+1);assert(gap>=3000&&gap<3700,'the next puzzle opened after '+gap+' ms');
   for(const each of [alice,bob]){const times=await each.run('({shown:window.shown,opened:window.opened})');assert(times.shown<after.round.startedAt,'the puzzle arrived before the round opened');assert(times.opened-ended<4300,'letters opened after '+(times.opened-ended)+' ms')}
   console.log(locale+' round '+n+': next puzzle opened '+gap+' ms after the right answer.');
  }
  await bob.game('leave',{id});
 }
 // Cryptogram: a square and a letter tapped together. The letter goes into the square that was touched first.
 const id=await match('cryptogram','ar');
 const squares=await alice.run(`Array.from(document.querySelectorAll('.tile.cipher'),e=>e.querySelector('small').textContent)`),other=squares.findIndex(code=>code!==squares[0]);
 const letter=(await keys(alice))[3];
 await alice.run(`document.querySelectorAll('.keyboard')[0].scrollIntoView({block:'end',behavior:'instant'})`);
 const at=selector=>alice.run(`(()=>{const r=${selector}.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
 const square=await at(`document.querySelectorAll('.tile.cipher')[${other}]`),key=await at(`document.querySelectorAll(${JSON.stringify(KEYS)})[3]`);
 if(square.y>0){await alice.overlap(square,key);await sleep(400);
  assert.equal(await alice.run(`document.querySelectorAll('.tile.cipher')[${other}].firstChild.textContent`),letter,'the letter lands in the chosen square')}
 else console.log('The square and the letters do not fit on one phone screen, so they were not tapped together.');
 await bob.game('leave',{id});
 console.log('Passed: overlapping and fast taps all count once, scrolling adds nothing, keyboard and click still work, and both phones get the next puzzle in time.');
}finally{
 chrome?.kill();site.stdin.write('stop\n');await sleep(500);site.kill();
 rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
