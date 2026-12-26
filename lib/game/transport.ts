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

// One request per action. Never automatically replay a possibly committed move.
export async function gameApi(action:string,body?:Record<string,unknown>,query?:Record<string,string>,locale?:Locale){
 const ar=()=>(locale||(typeof document!=='undefined'?document.documentElement.lang:'en'))==='ar';
 const unavailable=()=>ar()?'خدمة اللعبة غير متاحة مؤقتًا. حاول مرة أخرى.':'The game service is temporarily unavailable. Please try again.';
 let response:Response;
 try{
  response=await fetch('/api/game'+(body?'':'?'+new URLSearchParams({action,...query})),{
   ...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...body})}:{cache:'no-store' as RequestCache}),
   signal:AbortSignal.timeout(30_000),
  });
 }catch{throw new Error(ar()?'تعذر الاتصال باللعبة. تحقق من اتصالك وحاول مرة أخرى.':'Could not reach the game. Check your connection and try again.')}
 noteBackendVersion(response.headers.get('X-Hikmah-Backend-Version'));
 if(response.status>=500)throw new Error(unavailable());
 let data;
 try{data=await response.json()}catch{throw new Error(unavailable())}
 if(!response.ok){
   const translated=typeof data?.code==='string'&&Object.hasOwn(gameErrors,data.code)?gameErrors[data.code as keyof typeof gameErrors]:undefined;
   throw Object.assign(new Error(translated?.[0]||data?.error||(ar()?'تعذر تنفيذ الطلب. حاول مرة أخرى.':'Could not complete the request. Please try again.')),{status:response.status,code:data?.code});
 }
 return data;
}
