// The first visit of a Google account, run against a pretend game server that behaves like the live
// one: it refuses a profile change until the account terms are accepted (26 Dec 2026, Areej's sign-up
// with Google ended on "Review the account terms and guardian choices before playing with an account.").
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const dir=mkdtempSync(join(tmpdir(),'hikmah-first-visit-'));
try{
 await build({entryPoints:['lib/account-first-visit.ts'],outfile:join(dir,'first-visit.mjs'),bundle:true,platform:'node',format:'esm'});
 const {saveFirstVisit,needsNicknameOnly,neutralName}=await import(pathToFileURL(join(dir,'first-visit.mjs')).href);
 const consentRequired='Review the account terms and guardian choices before playing with an account.';
 function pretendServer({refuseName}={}){
  const state={consents:0,name:'Player 7',calls:[]};
  const api=async(action,body)=>{
   state.calls.push(action);
   if(action==='consent'){state.consents=Math.max(state.consents,1);return {accepted:true}}// INSERT OR IGNORE: one record
   if(action==='profile'){
    if(!state.consents)throw new Error(consentRequired);
    if(refuseName?.(body.name))throw new Error('That nickname is already taken.');
    state.name=body.name;return {profile:{name:body.name}};
   }
   throw new Error('unexpected '+action);
  };
  return {api,state};
 }
 const consent={version:'x',capacity:'self',accepted:true,legalCapacity:true};
 // 1. First visit: terms then nickname, and the nickname is saved.
 let server=pretendServer();
 assert.deepEqual(await saveFirstVisit(server.api,{consent,nickname:' suhail ',locale:'en',consentDone:false}),{name:'suhail'});
 assert.deepEqual(server.state.calls,['consent','profile']);assert.equal(server.state.name,'suhail');
 // 2. The old order (nickname first) is what the live server refuses.
 server=pretendServer();await assert.rejects(()=>server.api('profile',{name:'suhail'}),new RegExp(consentRequired));
 // 3. Terms saved, nickname refused: the error reaches the page, the public name stays neutral, a retry works.
 let taken=true;server=pretendServer({refuseName:()=>taken});
 await assert.rejects(()=>saveFirstVisit(server.api,{consent,nickname:'suhail',locale:'ar',consentDone:false}),/already taken/);
 assert.equal(server.state.consents,1);assert.match(server.state.name,neutralName,'the provider name is never shown without a choice');
 taken=false;
 assert.deepEqual(await saveFirstVisit(server.api,{consent,nickname:'suhail2',locale:'ar',consentDone:false}),{name:'suhail2'});
 assert.equal(server.state.consents,1,'saving the terms twice keeps one record');
 // 4. Reload after a refused nickname: the terms are already accepted, so only the nickname is asked for.
 assert.equal(needsNicknameOnly({signed:true,consentAccepted:true,name:'Player 7',providerName:'Suhail Ahmed'}),true);
 server=pretendServer();server.state.consents=1;
 assert.deepEqual(await saveFirstVisit(server.api,{nickname:'suhail',locale:'en',consentDone:true}),{name:'suhail'});
 assert.deepEqual(server.state.calls,['profile']);
 // 5. Who is not asked again: email accounts (no provider name), named players, guests, and before the terms.
 assert.equal(needsNicknameOnly({signed:true,consentAccepted:true,name:'Player 7',providerName:null}),false);
 assert.equal(needsNicknameOnly({signed:true,consentAccepted:true,name:'suhail',providerName:'Suhail Ahmed'}),false);
 assert.equal(needsNicknameOnly({signed:false,consentAccepted:false,name:'Player 7',providerName:'Suhail Ahmed'}),false);
 assert.equal(needsNicknameOnly({signed:true,consentAccepted:false,name:'Player 7',providerName:'Suhail Ahmed'}),false);
 assert.equal(needsNicknameOnly({signed:true,consentAccepted:true,name:'Player 7',providerName:undefined}),false,'wait for the provider check');
 // 6. A player who already has a name gives only the terms.
 server=pretendServer();await saveFirstVisit(server.api,{consent,nickname:null,locale:'en',consentDone:false});assert.deepEqual(server.state.calls,['consent']);
 console.log('Passed: Google first visit saves terms before the nickname, a refused nickname keeps the step and the neutral name, retry works, reload asks only for the nickname, email accounts are not asked.');
}finally{rmSync(dir,{recursive:true,force:true})}
