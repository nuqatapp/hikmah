// Hourly limits that stop abuse: sign-ups, new games, emails and wrong room codes.
// Counters are rows in site_settings. They hold a scrambled key, never an address or an account id.
import {one} from '../lib/game/service';

// Hourly ceilings. 'email' counts confirmation and reset emails per visitor, 'address' per recipient (a keyed digest).
const LIMITS={signup:3,create:12,email:5,address:3} as const;
// Wrong room codes per player per hour. Codes are six characters from 26, so guessing is hopeless at this
// rate, while a player who mistypes a code a few times never notices the limit. Only misses are counted:
// joining real rooms, however often, costs nothing.
export const CODE_MISSES=30;
// The name of one player's wrong-code counter for this hour.
const missCounter=(who:string,now:number)=>'guard:'+new Date(now).toISOString().slice(0,10)+':code-miss:'+Math.floor(now/3600_000)+':'+who;
// Returns a "too many requests" answer when the player is over the limit, otherwise null.
export async function codeMissesExceeded(who:string,now=Date.now()){
  const row=await one('SELECT value FROM site_settings WHERE key=?',missCounter(who,now));
  if(Number(row?.value||0)<CODE_MISSES)return null;
  return Response.json({code:'over_request_rate_limit',error:'Too many requests. Try again later.'},{status:429,headers:{'Retry-After':String(3600-Math.floor(now/1000)%3600)}});
}
// Adds one wrong code to the player's counter.
export async function recordCodeMiss(who:string,now=Date.now()){
  await one("INSERT INTO site_settings(key,value) VALUES(?,'1') ON CONFLICT(key) DO UPDATE SET value=CAST(CAST(site_settings.value AS INTEGER)+1 AS TEXT) RETURNING value",missCounter(who,now));
}
// Takes one place under a limit. Returns null when allowed, or the answer to send back when it is not.
// Sign-up also needs a solved robot check, and each solved check works only once.
export async function reserveRequest(op:keyof typeof LIMITS,client:string|null,proof?:string|null,now=Date.now()){
  if(!client||!/^[a-f0-9]{64}$/.test(client))return Response.json({error:'Request verification unavailable.'},{status:503});
  const size=3600, hour=Math.floor(now/(size*1000)),limit=LIMITS[op];
  // The private settings table already has a unique key and the server-only grant.
  // Upsert under the unique key serializes reservations from separate server instances.
  const counter='guard:'+new Date(now).toISOString().slice(0,10)+':'+op+':'+hour+':'+client;
  const row=await one(`INSERT INTO site_settings(key,value) VALUES(?,'1')
    ON CONFLICT(key) DO UPDATE SET value=CAST(CAST(site_settings.value AS INTEGER)+1 AS TEXT)
    WHERE CAST(site_settings.value AS INTEGER)<? RETURNING value`,counter,limit);
  if(!row)return Response.json({code:'over_request_rate_limit',error:'Too many requests. Try again later.'},{status:429,headers:{'Retry-After':String(size-Math.floor(now/1000)%size)}});
  if(op==='signup'){
    if(!proof||!/^[a-f0-9]{64}$/.test(proof))return Response.json({code:'captcha',error:'Complete verification again.'},{status:400});
    // A proof may straddle midnight. Use its signature as the unique key and retain its use for 24 hours.
    const used=await one("INSERT INTO site_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING RETURNING value",'proof:'+proof,String(now));
    if(!used)return Response.json({code:'captcha',error:'Complete verification again.'},{status:400});
  }
  return null;
}
