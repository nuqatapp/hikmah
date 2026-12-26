// Privacy work that must finish even if something fails halfway: deleting accounts, deleting files, and the daily
// clean-up that netlify/functions/privacy-maintenance.mjs starts.
import {env} from 'node:process';
import {bucket,withDatabase,type createConnection} from '../db/raw';
import {one,many,run} from '../lib/game/service';
import {pruneHealth,recordMaintenance} from './health';
import {reportBackendFailure} from './monitoring';

type Connection=ReturnType<typeof createConnection>;
// Whether this login has asked for its account to be deleted.
export async function hasErasureJob(sql:Connection,authId:string) {
  return withDatabase(sql,()=>one('SELECT status FROM account_erasure_jobs WHERE auth_user_id=?',authId));
}
// The last two steps of deleting an account: the photo file, then the Supabase login. The game data is already
// gone by now. Returns false if a step failed; the job stays "pending" and the daily run tries again.
export async function finishErasure(sql:Connection,authId:string) {
  const job=await withDatabase(sql,()=>one('SELECT * FROM account_erasure_jobs WHERE auth_user_id=?',authId));
  if(!job||job.status==='completed')return true;
  let stage='storage_cleanup';
  try{
    // File deletion happens after the game-data transaction commits, with durable retry.
    if(job.avatar_path)await bucket().delete(job.avatar_path);
    stage='auth_cleanup';
    const base=env.SUPABASE_URL,key=env.SUPABASE_SERVICE_ROLE_KEY;
    if(!base||!key)throw new Error('Auth cleanup unavailable.');
    const response=await fetch(base+'/auth/v1/admin/users/'+encodeURIComponent(authId),{method:'DELETE',headers:{Authorization:'Bearer '+key,apikey:key,'Content-Type':'application/json'},body:JSON.stringify({should_soft_delete:false}),signal:AbortSignal.timeout(10_000)});
    if(!response.ok&&response.status!==404)throw new Error('Auth cleanup failed.');
    await withDatabase(sql,()=>run("UPDATE account_erasure_jobs SET status='completed',completed_at=?,avatar_path=NULL,last_error_code=NULL,attempts=attempts+1 WHERE auth_user_id=?",Date.now(),authId));
    return true;
  }catch(error){
    // Stage only: the account identifier never leaves the database.
    await reportBackendFailure(error,{resource:'erasure',stage});
    await withDatabase(sql,()=>run('UPDATE account_erasure_jobs SET attempts=attempts+1,last_error_code=? WHERE auth_user_id=?',stage,authId));
    return false;
  }
}
// The daily clean-up. Records how it went, so the Health tab can show it.
export async function runPrivacyMaintenance(sql:Connection) {
  try{
    const result=await maintain(sql);
    await recordMaintenance(sql,{...result,ok:result.erasureJobsChecked===result.erasureJobsCompleted&&result.storageJobsChecked===result.storageJobsCompleted});
    return result;
  }catch(error){
    await recordMaintenance(sql,{ok:false,failed:true});
    throw error;
  }
}
// The clean-up itself: unfinished file and account deletions, old limit counters, old guest games, matches
// everyone walked away from, and old health counters.
async function maintain(sql:Connection) {
  const files=await withDatabase(sql,()=>many('SELECT path FROM storage_deletion_jobs ORDER BY requested_at LIMIT 20'));
  let filesCompleted=0;
  for(const file of files){
    try{await bucket().delete(file.path);await withDatabase(sql,()=>run('DELETE FROM storage_deletion_jobs WHERE path=?',file.path));filesCompleted++}
    catch{await withDatabase(sql,()=>run('UPDATE storage_deletion_jobs SET attempts=attempts+1 WHERE path=?',file.path))}
  }
  const jobs=await withDatabase(sql,()=>many("SELECT auth_user_id FROM account_erasure_jobs WHERE status='pending' ORDER BY requested_at LIMIT 20"));
  let completed=0;for(const job of jobs)if(await finishErasure(sql,job.auth_user_id))completed++;
  const cutoff=Date.now()-30*86400_000;
  await withDatabase(sql,async()=>{
    await run("DELETE FROM site_settings WHERE key LIKE 'guard:%' AND key<?",'guard:'+new Date(Date.now()-86400_000).toISOString().slice(0,10));
    await run("DELETE FROM site_settings WHERE key LIKE 'proof:%' AND value<?",String(Date.now()-86400_000));
    await run("DELETE FROM site_settings WHERE key LIKE 'admit:%' AND value<?",String(Date.now()));
    const unusedCutoff=Date.now()-86400_000;
    await run("DELETE FROM rooms WHERE substr(host,1,2)='g_' AND mode='solo' AND updated_at<? AND NOT EXISTS(SELECT 1 FROM members m WHERE m.room=rooms.id AND m.last_seen>=?) AND NOT EXISTS(SELECT 1 FROM rounds r JOIN attempts a ON a.round=r.id WHERE r.room=rooms.id)",unusedCutoff,unusedCutoff);
    // SQL LIKE treats '_' as a wildcard; match the literal guest prefix instead.
    await run("DELETE FROM rooms WHERE substr(host,1,2)='g_' AND mode='solo' AND updated_at<? AND NOT EXISTS(SELECT 1 FROM rounds r JOIN attempts a ON a.round=r.id WHERE r.room=rooms.id AND a.created_at>=?)",cutoff,cutoff);
    await run("DELETE FROM attempts WHERE substr(user,1,2)='g_' AND created_at<?",cutoff);
    await run("DELETE FROM account_erasure_jobs WHERE status='completed' AND completed_at<?",cutoff);
    // A match everyone walked away from without pressing Leave would otherwise stay open, and offered as a game to resume, for ever.
    await run("UPDATE rooms SET status='abandoned',updated_at=? WHERE mode='multi' AND status IN ('waiting','active') AND NOT EXISTS(SELECT 1 FROM members m WHERE m.room=rooms.id AND m.left_at IS NULL AND m.last_seen>=?)",Date.now(),Date.now()-3600_000);
    await pruneHealth();
  });
  return {ok:true,erasureJobsChecked:jobs.length,erasureJobsCompleted:completed,storageJobsChecked:files.length,storageJobsCompleted:filesCompleted};
}
