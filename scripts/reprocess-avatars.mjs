// One-off: rebuild every stored avatar without metadata and at most 512x512.
//
// Avatars uploaded before the avatar-privacy release were stored byte for byte
// and can still carry EXIF (including GPS position), XMP and ICC data.
//
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/reprocess-avatars.mjs           # report only
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/reprocess-avatars.mjs --apply   # rewrite files
//
// Each file keeps its path and format, so no database row changes. The photo is
// decoded, turned upright from its EXIF rotation, scaled to fit 512x512 and
// encoded again; sharp writes no metadata unless asked. The result must pass
// the same check the upload route applies, or the file is left alone and
// reported. Safe to run again: clean files are skipped. Never prints file
// contents, keys or player identifiers other than the storage path.
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {env,argv,exit} from 'node:process';
import {build} from 'esbuild';
import sharp from 'sharp';

const BUCKET='hikmah-avatars',FOLDER='avatars',SIDE=512;
const tmp=mkdtempSync(join(tmpdir(),'hikmah-reprocess-'));
await build({entryPoints:['lib/game/avatar-image.ts'],outfile:join(tmp,'image.mjs'),bundle:true,platform:'node',format:'esm',logLevel:'silent'});
const {sanitizeAvatar,hasImageMetadata}=await import(pathToFileURL(join(tmp,'image.mjs')).href);
rmSync(tmp,{recursive:true,force:true});

/** Returns null when the stored bytes are already clean and small enough. */
export async function reprocess(bytes,format){
  const meta=await sharp(bytes).metadata();
  // Rotation counts as a reason to rebuild: stripping the tag alone would turn the photo on its side.
  const clean=!hasImageMetadata(bytes)&&meta.width<=SIDE&&meta.height<=SIDE&&(meta.orientation||1)===1;
  if(clean)return null;
  if((meta.pages||1)>1)throw new Error('animated image');
  const image=sharp(bytes).rotate().resize(SIDE,SIDE,{fit:'inside',withoutEnlargement:true});
  const output=await (format==='png'?image.png():format==='webp'?image.webp({quality:90}):image.jpeg({quality:90,mozjpeg:false})).toBuffer();
  // The upload route's own check has the final word.
  return sanitizeAvatar(new Uint8Array(output)).bytes;
}

// Goes through every stored photo and reports, or with --apply cleans, the ones that need it.
async function main(){
  const base=env.SUPABASE_URL,key=env.SUPABASE_SERVICE_ROLE_KEY,apply=argv.includes('--apply');
  if(!base||!key){console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');exit(2)}
  const headers={Authorization:'Bearer '+key,apikey:key};
  const call=async(path,init={})=>{
    const response=await fetch(base+'/storage/v1/object/'+path,{...init,headers:{...headers,...init.headers},signal:AbortSignal.timeout(30_000)});
    if(!response.ok)throw new Error('storage responded '+response.status);
    return response;
  };
  const names=[];
  for(let offset=0;;offset+=100){
    const page=await (await call('list/'+BUCKET,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prefix:FOLDER,limit:100,offset,sortBy:{column:'name',order:'asc'}})})).json();
    names.push(...page.filter(item=>item.id).map(item=>item.name));
    if(page.length<100)break;
  }
  const totals={clean:0,rewritten:0,pending:0,failed:0};
  for(const name of names){
    const path=FOLDER+'/'+name,format=name.split('.').pop();
    try{
      if(!/^[a-f0-9-]+\.(png|jpg|webp)$/.test(name))throw new Error('unexpected file name');
      const original=new Uint8Array(await (await call(BUCKET+'/'+path)).arrayBuffer());
      const output=await reprocess(original,format);
      if(!output){totals.clean++;continue}
      if(!apply){totals.pending++;console.log('needs cleaning  '+path);continue}
      await call(BUCKET+'/'+path,{method:'PUT',headers:{'Content-Type':format==='png'?'image/png':format==='webp'?'image/webp':'image/jpeg','x-upsert':'true'},body:output});
      // Read it back: the stored copy, not the local one, is what must be clean.
      const stored=new Uint8Array(await (await call(BUCKET+'/'+path)).arrayBuffer());
      if(hasImageMetadata(stored))throw new Error('stored copy still has metadata');
      totals.rewritten++;console.log('cleaned         '+path);
    }catch(error){totals.failed++;console.error('FAILED          '+path+'  '+error.message)}
  }
  console.log(JSON.stringify({mode:apply?'apply':'report only',files:names.length,...totals}));
  if(totals.failed)exit(1);
}
if(import.meta.url===pathToFileURL(argv[1]||'').href)await main();
