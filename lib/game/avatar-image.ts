// Avatars are visible to other players, so nothing a camera or editor embeds
// may reach storage. This rebuilds each file from its picture data alone:
// EXIF (including GPS), XMP, ICC profiles, comments and any trailing bytes are
// dropped. It runs in the Supabase Edge Function, so it is plain TypeScript
// with no native image library.

export const AVATAR_MAX_SIDE=512;
export type AvatarProblem='format'|'dimensions'|'metadata';
// A photo we will not store, and why.
export class AvatarImageError extends Error{constructor(public problem:AvatarProblem){super('Avatar image rejected: '+problem)}}
export type AvatarImage={bytes:Uint8Array;type:'image/png'|'image/jpeg'|'image/webp';ext:'png'|'jpg'|'webp';width:number;height:number};
type Parsed={type:AvatarImage['type'];ext:AvatarImage['ext'];width:number;height:number;parts:Uint8Array[];metadata:boolean};

// Stops with an AvatarImageError.
const bad=(problem:AvatarProblem='format'):never=>{throw new AvatarImageError(problem)};
// Reads letters from the file.
const ascii=(b:Uint8Array,at:number,length:number)=>String.fromCharCode(...b.subarray(at,at+length));
// Reads a 4-byte number, biggest part first (PNG).
const u32be=(b:Uint8Array,at:number)=>((b[at]<<24)|(b[at+1]<<16)|(b[at+2]<<8)|b[at+3])>>>0;
// Reads a 4-byte number, smallest part first (WebP).
const u32le=(b:Uint8Array,at:number)=>((b[at+3]<<24)|(b[at+2]<<16)|(b[at+1]<<8)|b[at])>>>0;
// Reads a 3-byte number, smallest part first (WebP).
const u24le=(b:Uint8Array,at:number)=>b[at]|(b[at+1]<<8)|(b[at+2]<<16);
// Glues the kept pieces into one file.
function join(parts:Uint8Array[]){
  const out=new Uint8Array(parts.reduce((sum,part)=>sum+part.length,0));
  let at=0;for(const part of parts){out.set(part,at);at+=part.length}
  return out;
}

// PNG: keep the picture chunks and the transparency table. Text, time, EXIF,
// ICC and animation chunks are left out; decoders treat all of them as optional.
const PNG_KEEP=new Set(['IHDR','PLTE','tRNS','IDAT','IEND']);
function png(b:Uint8Array):Parsed{
  const parts=[b.subarray(0,8)];let at=8,width=0,height=0,metadata=false,ended=false,data=false;
  while(at+12<=b.length){
    const length=u32be(b,at),name=ascii(b,at+4,4),end=at+12+length;
    if(end>b.length)bad();
    if(at===8){if(name!=='IHDR'||length!==13)bad();width=u32be(b,16);height=u32be(b,20)}
    if(PNG_KEEP.has(name)){parts.push(b.subarray(at,end));if(name==='IDAT')data=true}else metadata=true;
    at=end;
    if(name==='IEND'){ended=true;break}
  }
  if(!ended||!data||!width||!height)bad();
  if(at!==b.length)metadata=true;
  return {type:'image/png',ext:'png',width,height,parts,metadata};
}

// JPEG: keep the tables, frame and scan segments. APP0 (JFIF density) and
// APP14 (Adobe colour transform) change how pixels decode and carry no
// personal data. Every other APPn (EXIF, XMP, ICC, MPF, IPTC) and COM goes.
function jpeg(b:Uint8Array):Parsed{
  const parts=[b.subarray(0,2)];let at=2,width=0,height=0,metadata=false,ended=false;
  while(at+2<=b.length){
    if(b[at]!==0xff)bad();
    const marker=b[at+1];
    if(marker===0xff){at++;continue}
    if(marker===0xd9){parts.push(b.subarray(at,at+2));at+=2;ended=true;break}
    if(marker===0x01||(marker>=0xd0&&marker<=0xd7)){parts.push(b.subarray(at,at+2));at+=2;continue}
    if(at+4>b.length)bad();
    const length=(b[at+2]<<8)|b[at+3],end=at+2+length;
    if(length<2||end>b.length)bad();
    const frame=marker>=0xc0&&marker<=0xcf&&marker!==0xc4&&marker!==0xc8&&marker!==0xcc;
    if(frame){if(length<7)bad();height=(b[at+5]<<8)|b[at+6];width=(b[at+7]<<8)|b[at+8]}
    const app=marker>=0xe0&&marker<=0xef;
    if(marker===0xfe||(app&&marker!==0xe0&&marker!==0xee))metadata=true;
    else parts.push(b.subarray(at,end));
    at=end;
    if(marker===0xda){
      // Entropy-coded data runs to the next real marker; stuffed zeros and restarts stay inside it.
      let scan=at;
      while(scan+1<b.length&&!(b[scan]===0xff&&b[scan+1]!==0&&b[scan+1]!==0xff&&!(b[scan+1]>=0xd0&&b[scan+1]<=0xd7)))scan++;
      if(scan+1>=b.length)bad();
      parts.push(b.subarray(at,scan));at=scan;
    }
  }
  if(!ended||!width||!height)bad();
  if(at!==b.length)metadata=true;
  return {type:'image/jpeg',ext:'jpg',width,height,parts,metadata};
}

// WebP: keep the bitstream (and its alpha plane). EXIF, XMP, ICCP and unknown
// chunks go, and the VP8X feature flags are cleared to match. Animations are
// refused because every frame would need the same treatment.
function webp(b:Uint8Array):Parsed{
  const chunks:{name:string;data:Uint8Array}[]=[];let at=12,metadata=false;
  const limit=Math.min(b.length,8+u32le(b,4));
  if(limit!==b.length)metadata=true;
  while(at+8<=limit){
    const name=ascii(b,at,4),length=u32le(b,at+4),end=at+8+length;
    if(end>limit)bad();
    chunks.push({name,data:b.subarray(at+8,end)});
    at=end+(length&1);
  }
  if(chunks.some(chunk=>chunk.name==='ANIM'||chunk.name==='ANMF'))bad();
  const keep=chunks.filter(chunk=>['VP8X','ALPH','VP8 ','VP8L'].includes(chunk.name));
  if(keep.length!==chunks.length)metadata=true;
  const stream=keep.find(chunk=>chunk.name==='VP8 '||chunk.name==='VP8L');
  if(!stream||keep.filter(chunk=>chunk.name==='VP8 '||chunk.name==='VP8L').length!==1)return bad();
  let width=0,height=0;const d=stream.data;
  if(stream.name==='VP8 '){
    if(d.length<10||d[3]!==0x9d||d[4]!==0x01||d[5]!==0x2a)bad();
    width=(d[6]|(d[7]<<8))&0x3fff;height=(d[8]|(d[9]<<8))&0x3fff;
  }else{
    if(d.length<5||d[0]!==0x2f)bad();
    const bits=u32le(d,1);width=(bits&0x3fff)+1;height=((bits>>>14)&0x3fff)+1;
  }
  const header=keep.find(chunk=>chunk.name==='VP8X');
  if(header){
    if(keep[0]!==header||header.data.length!==10)bad();
    if(header.data[0]&0x2e)metadata=true;
    const clean=header.data.slice();clean[0]&=0x10;header.data=clean;
    // The canvas may not claim a different size from the picture it holds.
    if(u24le(clean,4)+1!==width||u24le(clean,7)+1!==height)bad();
  }
  const body:Uint8Array[]=[];
  for(const chunk of keep){
    const head=new Uint8Array(8);
    for(let i=0;i<4;i++)head[i]=chunk.name.charCodeAt(i);
    new DataView(head.buffer).setUint32(4,chunk.data.length,true);
    body.push(head,chunk.data);
    if(chunk.data.length&1)body.push(new Uint8Array(1));
  }
  const riff=new Uint8Array(12);
  riff.set([0x52,0x49,0x46,0x46]);riff.set([0x57,0x45,0x42,0x50],8);
  new DataView(riff.buffer).setUint32(4,4+body.reduce((sum,part)=>sum+part.length,0),true);
  return {type:'image/webp',ext:'webp',width,height,parts:[riff,...body],metadata};
}

// Works out the picture type from its first bytes, not from its name.
function parse(b:Uint8Array):Parsed{
  if(b.length>=24&&u32be(b,0)===0x89504e47&&u32be(b,4)===0x0d0a1a0a)return png(b);
  if(b.length>=4&&b[0]===0xff&&b[1]===0xd8&&b[2]===0xff)return jpeg(b);
  if(b.length>=20&&ascii(b,0,4)==='RIFF'&&ascii(b,8,4)==='WEBP')return webp(b);
  return bad();
}

/** True when the file carries anything besides its picture data. */
export function hasImageMetadata(bytes:Uint8Array){return parse(bytes).metadata}

/** Returns a metadata-free copy, or throws AvatarImageError. Never returns the input bytes unchecked. */
export function sanitizeAvatar(input:Uint8Array):AvatarImage{
  const parsed=parse(input);
  if(parsed.width>AVATAR_MAX_SIDE||parsed.height>AVATAR_MAX_SIDE)bad('dimensions');
  const bytes=join(parsed.parts);
  // Second pass over the rebuilt file: refuse to store it if anything survived.
  const check=parse(bytes);
  if(check.metadata||check.width!==parsed.width||check.height!==parsed.height)bad('metadata');
  return {bytes,type:parsed.type,ext:parsed.ext,width:parsed.width,height:parsed.height};
}
