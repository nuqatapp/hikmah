// Avatar privacy: nothing a camera embeds may reach storage. Run with: node tests/avatar-privacy.mjs
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import sharp from 'sharp';
const esbuild=await import('esbuild');
const tmp=mkdtempSync(join(tmpdir(),'hikmah-avatar-'));
// The real upload handler runs against an in-memory bucket and a one-row profile table.
const stored=new Map();let profile={id:'u1',avatar:null};
globalThis.__avatarTest={
 bucket:{put:async(key,bytes,options)=>{stored.set(key,{bytes:Uint8Array.from(bytes),type:options.httpMetadata.contentType})},delete:async key=>{stored.delete(key)},get:async()=>null},
 profile:async()=>profile,run:async(sql,key)=>{profile={...profile,avatar:/avatar=NULL/.test(sql)?null:key}},
};
const mocks={
 '@/db/raw':'export const bucket=()=>globalThis.__avatarTest.bucket',
 '@/lib/game/privacy':'export async function requireAccountConsent(){}',
 '@/lib/game/service':`import {gameErrorCode} from './lib/game/errors';
  export class GameError extends Error{constructor(message,status=400){super(message);this.status=status;this.code=gameErrorCode(message)}}
  export const requireAccount=async()=>({id:'u1'}),one=async()=>null,run=(...a)=>globalThis.__avatarTest.run(...a),profile=()=>globalThis.__avatarTest.profile()`,
};
await esbuild.build({entryPoints:['backend/avatar-route.ts'],outfile:join(tmp,'route.mjs'),bundle:true,platform:'node',format:'esm',alias:{'@/lib/game/avatar-image':'./lib/game/avatar-image.ts'},
 plugins:[{name:'mocks',setup(b){b.onResolve({filter:/^@\/(db\/raw|lib\/game\/(privacy|service))$/},a=>({path:a.path,namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path],resolveDir:process.cwd()}))}}]});
await esbuild.build({entryPoints:['lib/game/avatar-image.ts'],outfile:join(tmp,'image.mjs'),bundle:true,platform:'node',format:'esm'});
const route=await import(pathToFileURL(join(tmp,'route.mjs')).href);
const {sanitizeAvatar,hasImageMetadata,AvatarImageError}=await import(pathToFileURL(join(tmp,'image.mjs')).href);

// A phone-style photo: GPS position, camera model, XMP packet and a colour profile.
const gps={IFD0:{Make:'HikmahCam',Model:'Test Phone',Software:'camera 1.0'},IFD3:{GPSLatitudeRef:'N',GPSLatitude:'24/1 42/1 4896/100',GPSLongitudeRef:'E',GPSLongitude:'46/1 40/1 3108/100'}};
const xmp='<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" dc:creator="Private Person"/></rdf:RDF></x:xmpmeta>';
const picture=(side,height=side)=>sharp({create:{width:side,height,channels:3,background:{r:200,g:90,b:40}}})
 .composite([{input:Buffer.from(`<svg width="${side}" height="${height}"><circle cx="${side/2}" cy="${height/2}" r="${Math.min(side,height)/3}" fill="#1565c0"/></svg>`)}])
 .withExif(gps).withXmp(xmp).withIccProfile('srgb');
const formats={jpg:image=>image.jpeg({quality:90}),png:image=>image.png(),webp:image=>image.webp({quality:90})};
const pixels=async bytes=>(await sharp(bytes).raw().toBuffer()).toString('base64');
const has=(bytes,text)=>Buffer.from(bytes).includes(Buffer.from(text,'latin1'));
async function upload(bytes,name){
 const body=new FormData();body.append('avatar',new File([bytes],name));
 const response=await route.POST(new (class extends Request{get nextUrl(){return new URL(this.url)}})('https://hikmah.test/api/avatar',{method:'POST',body}));
 return {status:response.status,...await response.json()};
}

for(const [ext,encode] of Object.entries(formats)){
 const original=await encode(picture(512)).toBuffer(),before=await sharp(original).metadata();
 // Guard the fixture itself: the test is meaningless unless the upload really carries the data.
 assert.ok(before.exif&&has(original,'HikmahCam'),ext+' fixture carries EXIF');
 assert.ok(before.xmp&&before.icc,ext+' fixture carries XMP and ICC');
 assert.equal(hasImageMetadata(original),true);
 const result=await upload(original,'photo.'+ext);
 assert.equal(result.status,200,ext+' upload accepted');
 const file=stored.get(result.avatar);
 assert.ok(file&&result.avatar.endsWith('.'+ext));
 const after=await sharp(file.bytes).metadata();
 assert.equal(after.exif,undefined,ext+' stored file has no EXIF');
 assert.equal(after.xmp,undefined,ext+' stored file has no XMP');
 assert.equal(after.icc,undefined,ext+' stored file has no ICC profile');
 for(const leak of ['Exif','HikmahCam','Test Phone','Private Person','xmpmeta','ICC_PROFILE'])assert.equal(has(file.bytes,leak),false,ext+' stored file does not contain '+leak);
 assert.equal(hasImageMetadata(file.bytes),false);
 assert.ok(after.width<=512&&after.height<=512,ext+' stored file is at most 512x512');
 assert.notDeepEqual(file.bytes,new Uint8Array(original),ext+' original bytes are never stored');
 assert.equal(await pixels(file.bytes),await pixels(original),ext+' picture is unchanged');
}
// Replacing a photo removes the previous file.
assert.equal(stored.size,1);

// Remove photo: the profile goes back to no avatar and the stored file is deleted.
{
 assert.ok(profile.avatar&&stored.has(profile.avatar));
 const body=new FormData();body.append('remove','1');
 const response=await route.POST(new (class extends Request{get nextUrl(){return new URL(this.url)}})('https://hikmah.test/api/avatar',{method:'POST',body}));
 assert.equal(response.status,200);assert.deepEqual(await response.json(),{avatar:null});
 assert.equal(stored.size,0,'the file is gone');
 // Removing again, with nothing to remove, is harmless.
 const again=new FormData();again.append('remove','1');
 assert.equal((await route.POST(new (class extends Request{get nextUrl(){return new URL(this.url)}})('https://hikmah.test/api/avatar',{method:'POST',body:again}))).status,200);
 profile={...profile,avatar:null};
 await upload(await formats.webp(picture(64)).toBuffer(),'next.webp');assert.equal(stored.size,1);
}
// Anything larger than 512 on either side is refused and nothing is written.
for(const [width,height] of [[513,512],[512,513],[4000,3000]]){
 const before=stored.size,result=await upload(await picture(width,height).jpeg().toBuffer(),'big.jpg');
 assert.equal(result.status,400);assert.equal(result.code,'image_dimensions');assert.equal(stored.size,before);
}
// Bytes appended after the end of the image are dropped.
const clean=sanitizeAvatar(await picture(64).png().toBuffer()).bytes;
for(const [ext,encode] of Object.entries(formats)){
 const base=await encode(sharp({create:{width:64,height:64,channels:3,background:'#888'}})).toBuffer();
 const out=sanitizeAvatar(Buffer.concat([base,Buffer.from('lat=24.7,lng=46.6')])).bytes;
 assert.equal(has(out,'lat=24.7'),false,ext+' trailing bytes removed');
}
// A file that is already clean passes through byte for byte.
assert.deepEqual(sanitizeAvatar(clean).bytes,clean);
// Small non-square images are allowed; a WebP with transparency keeps its alpha plane.
const alpha=await sharp({create:{width:300,height:200,channels:4,background:{r:10,g:200,b:90,alpha:0.4}}}).withExif(gps).webp({quality:80}).toBuffer();
const alphaOut=sanitizeAvatar(alpha);
assert.deepEqual([alphaOut.width,alphaOut.height],[300,200]);
assert.equal((await sharp(alphaOut.bytes).metadata()).hasAlpha,true);
assert.equal(await pixels(alphaOut.bytes),await pixels(alpha));
const lossless=await sharp({create:{width:40,height:30,channels:3,background:'#123456'}}).withExif(gps).webp({lossless:true}).toBuffer();
assert.equal((await sharp(sanitizeAvatar(lossless).bytes).metadata()).exif,undefined);
// Animations, other formats, truncated and empty files are refused.
const two=Buffer.alloc(32*64*3);two.fill(255,0,32*32*3);
const frames=await sharp(two,{raw:{width:32,height:64,channels:3,pageHeight:32}}).webp({loop:0,delay:[100,100]}).toBuffer();
assert.ok(has(frames,'ANMF'),'animation fixture is animated');
const gif=await sharp({create:{width:8,height:8,channels:3,background:'#fff'}}).gif().toBuffer();
const whole=await picture(64).jpeg().toBuffer();
for(const [label,bytes] of [['animated webp',frames],['gif',gif],['truncated jpeg',whole.subarray(0,whole.length-40)],['truncated png',clean.subarray(0,clean.length-20)],['empty',new Uint8Array(0)],['text',Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')]]){
 assert.throws(()=>sanitizeAvatar(new Uint8Array(bytes)),AvatarImageError,label+' is refused');
 assert.equal((await upload(bytes,'x')).code,'image_format',label+' upload is refused');
}
rmSync(tmp,{recursive:true,force:true});
console.log('Avatar privacy checks passed.');

// The one-off storage script: same outcome for photos uploaded before this release.
const {reprocess}=await import(pathToFileURL(join(process.cwd(),'scripts/reprocess-avatars.mjs')).href);
// A sideways phone photo (EXIF orientation 6), 4000x3000, with GPS.
const legacy=await sharp({create:{width:4000,height:3000,channels:3,background:'#fff'}}).composite([{input:Buffer.from('<svg width="4000" height="3000"><rect width="2000" height="3000" fill="#c00"/></svg>')}]).withExif(gps).withMetadata({orientation:6}).jpeg().toBuffer();
assert.ok(has(legacy,'HikmahCam')&&(await sharp(legacy).metadata()).orientation===6);
const fixed=await reprocess(legacy,'jpg'),fixedMeta=await sharp(fixed).metadata();
assert.equal(fixedMeta.exif,undefined);assert.equal(hasImageMetadata(fixed),false);assert.equal(has(fixed,'HikmahCam'),false);
// Turned upright before the rotation tag is dropped: portrait, red half on top.
assert.deepEqual([fixedMeta.width,fixedMeta.height],[384,512]);
const top=await sharp(fixed).extract({left:192,top:60,width:1,height:1}).raw().toBuffer(),bottom=await sharp(fixed).extract({left:192,top:450,width:1,height:1}).raw().toBuffer();
assert.ok(top[0]>180&&top[1]<60,'upright: red on top');assert.ok(bottom[0]>200&&bottom[1]>200,'upright: white below');
for(const format of ['png','webp']){
 const old=await formats[format](picture(900,600)).toBuffer(),out=await reprocess(old,format),meta=await sharp(out).metadata();
 assert.equal(meta.format,format);assert.deepEqual([meta.width,meta.height],[512,341]);assert.equal(hasImageMetadata(out),false);
}
// Already clean and small: left untouched, so a second run changes nothing.
assert.equal(await reprocess(fixed,'jpg'),null);
console.log('Avatar reprocessing checks passed.');
