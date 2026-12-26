// The first visit of an account made with a sign-in provider such as Google.
// Kept apart from the page so it can be tested against a server that behaves like the live one.

// A new provider account starts with a neutral public name such as "Player 2".
export const neutralName=/^Player( \d+)?$/;

type Api=(action:string,body?:Record<string,unknown>)=>Promise<unknown>;

// Saves the first-visit choices in the order the game server needs:
// 1. the terms and guardian choices (the server refuses a profile change before them),
// 2. the nickname, if one is still needed.
// Saving the terms again on a retry is harmless: the server keeps the first record.
// If the nickname is refused, this throws and the player stays on the step; their public
// name stays the neutral "Player N", so their provider name is never shown without their choice.
export async function saveFirstVisit(api:Api,{consent,nickname,locale,consentDone}:{consent?:Record<string,unknown>;nickname?:string|null;locale:string;consentDone:boolean}){
 if(!consentDone)await api('consent',consent);
 if(typeof nickname==='string'){
  const saved=await api('profile',{name:nickname.trim(),locale}) as {profile?:unknown}|null;
  return saved?.profile??null;
 }
 return null;
}

// After the terms are accepted, a provider account whose nickname was never saved (for example the
// page was reloaded after the name was refused) is asked for its nickname again. Hikmah's own email
// accounts chose their nickname at sign-up and have no provider name, so they are never asked.
export function needsNicknameOnly({signed,consentAccepted,name,providerName}:{signed:boolean;consentAccepted:boolean;name:string|null|undefined;providerName:string|null|undefined}){
 return signed&&consentAccepted&&!!name&&neutralName.test(name)&&typeof providerName==='string';
}
