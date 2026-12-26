// How the screens talk to the backend, and how its errors become words in the right language.
import {gameErrors} from './errors';
import type {Locale} from './rules';
import {noteBackendVersion} from '../monitoring/backend-version';

const clientErrors=[
 ['The game service is temporarily unavailable. Please try again.','خدمة اللعبة غير متاحة مؤقتًا. حاول مرة أخرى.'],
 ['Could not reach the game. Check your connection and try again.','تعذر الاتصال باللعبة. تحقق من اتصالك وحاول مرة أخرى.'],
 ['Could not complete the request. Please try again.','تعذر تنفيذ الطلب. حاول مرة أخرى.'],
 ['You were away for more than 2 minutes, so you left this match.','غبت أكثر من دقيقتين، فخرجت من هذه المباراة.'],
 ['Choose a photo up to 25 MB.','اختر صورة بحجم لا يتجاوز 25 ميغابايت.'],
] as const;

// Stored errors must follow a later language switch without resending a game move.
export function gameErrorText(message:string,t:(en:string,ar:string)=>string){
 const known=[...clientErrors,...Object.values(gameErrors)].find(([en,ar])=>message===en||message===ar);
 return known?t(known[0],known[1]):message;
}

// A failure where we cannot tell whether the server finished the work.
// "slow" means the request ran long or timed out, so the server may still be finishing it.
export type UnclearFailure=Error&{unclear:true;slow:boolean};
export const isUnclearFailure=(error:unknown):error is UnclearFailure=>!!error&&(error as UnclearFailure).unclear===true;

// Reads (no body) are safe to repeat, so a short hiccup such as a server
// waking up is retried quietly. A move or a new game (a body) is sent once:
// never automatically replay a possibly committed move. Callers that can check
// the result first, such as starting a game, decide for themselves.
const readRetryWaits=[300,900];
const slowAfterMs=8_000;
const wait=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));

export async function gameApi(action:string,body?:Record<string,unknown>,query?:Record<string,string>,locale?:Locale){
 for(let attempt=0;;attempt++){
  try{return await gameRequest(action,body,query,locale)}
  catch(error){
   if(body||!isUnclearFailure(error)||error.slow||attempt>=readRetryWaits.length)throw error;
   await wait(readRetryWaits[attempt]);
  }
 }
}

async function gameRequest(action:string,body?:Record<string,unknown>,query?:Record<string,string>,locale?:Locale){
 const ar=()=>(locale||(typeof document!=='undefined'?document.documentElement.lang:'en'))==='ar';
 const unclear=(message:string,slow:boolean)=>Object.assign(new Error(message),{unclear:true as const,slow});
 const unavailable=(slow:boolean)=>unclear(ar()?'خدمة اللعبة غير متاحة مؤقتًا. حاول مرة أخرى.':'The game service is temporarily unavailable. Please try again.',slow);
 const started=Date.now();
 const tookLong=()=>Date.now()-started>=slowAfterMs;
 let response:Response;
 try{
  response=await fetch('/api/game'+(body?'':'?'+new URLSearchParams({action,...query})),{
   ...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...body})}:{cache:'no-store' as RequestCache}),
   signal:AbortSignal.timeout(30_000),
  });
 }catch(error){
  const timedOut=error instanceof Error&&['TimeoutError','AbortError'].includes(error.name);
  throw unclear(ar()?'تعذر الاتصال باللعبة. تحقق من اتصالك وحاول مرة أخرى.':'Could not reach the game. Check your connection and try again.',timedOut||tookLong());
 }
 noteBackendVersion(response.headers.get('X-Hikmah-Backend-Version'));
 // The site's own proxy marks a backend timeout; 504 is a gateway timeout.
 const slow=()=>tookLong()||response.status===504||['TimeoutError','AbortError'].includes(response.headers.get('X-Hikmah-Error-Type')||'');
 if(response.status>=500)throw unavailable(slow());
 let data;
 try{data=await response.json()}catch{throw unavailable(slow())}
 if(!response.ok){
   const translated=typeof data?.code==='string'&&Object.hasOwn(gameErrors,data.code)?gameErrors[data.code as keyof typeof gameErrors]:undefined;
   throw Object.assign(new Error(translated?.[0]||data?.error||(ar()?'تعذر تنفيذ الطلب. حاول مرة أخرى.':'Could not complete the request. Please try again.')),{status:response.status,code:data?.code});
 }
 return data;
}
