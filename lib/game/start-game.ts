import {gameApi,isUnclearFailure} from './transport';
import type {Kind,Locale} from './rules';

type StartInput={kind:Kind;locale:Locale;mode:'solo'|'multi'};
type OpenGame={id:string;kind:string;mode:string;code?:string};
const wait=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));

// Starts a game with at most one quiet second try, and never two games.
// When the first answer is unclear (for example the game server was still
// waking up), we first look at the player's open games. If the new game is
// there, we open it. Only when it is not there, and the first request was
// quick (so it is not still running), do we ask once more.
// knownIds are the open games the page already showed before the press.
export async function startGame(input:StartInput,knownIds:readonly string[],pause:(ms:number)=>Promise<unknown>=wait){
 try{return await gameApi('create',input)}
 catch(error){
  if(!isUnclearFailure(error))throw error;
  await pause(error.slow?3_000:1_000);
  let found:OpenGame|undefined;
  try{
   const dashboard=await gameApi('dashboard');
   found=(dashboard?.active as OpenGame[]|undefined||[]).find(game=>game.kind===input.kind&&game.mode===input.mode&&!knownIds.includes(game.id));
  }catch{throw error}
  if(found)return {id:found.id,code:found.code};
  if(error.slow)throw error;
  return await gameApi('create',input);
 }
}
