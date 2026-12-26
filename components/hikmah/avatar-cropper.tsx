'use client';
// The "Adjust your photo" window: drag, zoom and save a square photo.
import {Dialog,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {Check,ZoomIn,ZoomOut} from 'lucide-react';
import {useEffect,useRef,useState} from 'react';
import type {Props} from './shared';

// The exported square. The server refuses anything larger.
const OUTPUT=512,VIEW=280,PREVIEW=72,MAX_ZOOM=4;
type Crop={x:number;y:number;zoom:number};
type Source={image:HTMLImageElement;width:number;height:number};

// Half the visible square, in image pixels. Zoom 1 fits the short side exactly.
const reach=(s:Source,zoom:number)=>Math.min(s.width,s.height)/(2*zoom);
// Keeps the photo inside the frame, so no empty edge can show.
function clamp(s:Source,c:Crop):Crop{
  const zoom=Math.min(MAX_ZOOM,Math.max(1,c.zoom)),half=reach(s,zoom);
  return {zoom,x:Math.min(s.width-half,Math.max(half,c.x)),y:Math.min(s.height-half,Math.max(half,c.y))};
}
// Draws the chosen square of the photo onto a canvas of the given size.
function paint(canvas:HTMLCanvasElement|null,s:Source,c:Crop,size:number){
  const context=canvas?.getContext('2d');
  if(!canvas||!context)return false;
  if(canvas.width!==size)canvas.width=canvas.height=size;
  const half=reach(s,c.zoom);
  // An opaque backdrop keeps transparent PNGs from turning black in JPEG fallback.
  context.fillStyle='#fff';context.fillRect(0,0,size,size);
  context.imageSmoothingQuality='high';
  context.drawImage(s.image,c.x-half,c.y-half,half*2,half*2,0,0,size,size);
  return true;
}
// Turns the canvas into a picture file.
const encode=(canvas:HTMLCanvasElement,type:string)=>new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,type,0.9));

// Square crop behind a round mask. Drawing to a canvas and exporting it is what
// drops the camera's metadata: only pixels leave the device.
export function AvatarCropper({file,t,onCancel,onSave}:{file:File;t:Props['t'];onCancel:()=>void;onSave:(photo:File)=>Promise<void>}) {
  const [source,setSource]=useState<Source|null>(null),[failed,setFailed]=useState(false),[saving,setSaving]=useState(false);
  const [crop,setCrop]=useState<Crop>({x:0,y:0,zoom:1});
  const stage=useRef<HTMLCanvasElement>(null),preview=useRef<HTMLCanvasElement>(null);
  const pointers=useRef(new Map<number,{x:number;y:number}>()),pinch=useRef<{distance:number;zoom:number}|null>(null);
  useEffect(()=>{
    const url=URL.createObjectURL(file),image=new Image();
    let active=true;
    // The browser applies the photo's EXIF rotation while decoding.
    image.onload=()=>{
      if(!active)return;
      if(!image.naturalWidth||!image.naturalHeight){setFailed(true);return}
      setSource({image,width:image.naturalWidth,height:image.naturalHeight});
      setCrop({x:image.naturalWidth/2,y:image.naturalHeight/2,zoom:1});
    };
    image.onerror=()=>{if(active)setFailed(true)};
    image.src=url;
    // Dropping the handlers and source first stops a half-loaded photo from logging a failed request.
    return()=>{active=false;image.onload=image.onerror=null;image.removeAttribute('src');URL.revokeObjectURL(url)};
  },[file]);
  useEffect(()=>{
    if(!source)return;
    const scale=Math.min(2,window.devicePixelRatio||1);
    paint(stage.current,source,crop,Math.round(VIEW*scale));
    paint(preview.current,source,crop,Math.round(PREVIEW*scale));
  },[source,crop]);
  const change=(next:(c:Crop)=>Crop)=>{if(source&&!saving)setCrop(c=>clamp(source,next(c)))};
  // One on-screen pixel covers this many image pixels at the current zoom.
  const step=(c:Crop)=>source?reach(source,c.zoom)*2/(stage.current?.clientWidth||VIEW):1;
  const spread=()=>{const [a,b]=[...pointers.current.values()];return Math.hypot(a.x-b.x,a.y-b.y)};
  // Finger or mouse down. Two fingers start a pinch to zoom.
  function down(event:React.PointerEvent<HTMLCanvasElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId,{x:event.clientX,y:event.clientY});
    pinch.current=pointers.current.size===2?{distance:spread(),zoom:crop.zoom}:null;
  }
  // Moves the photo with one finger, zooms with two.
  function move(event:React.PointerEvent<HTMLCanvasElement>) {
    const last=pointers.current.get(event.pointerId);
    if(!last)return;
    pointers.current.set(event.pointerId,{x:event.clientX,y:event.clientY});
    const start=pinch.current;
    if(pointers.current.size===2&&start){const distance=spread();if(start.distance>0)change(c=>({...c,zoom:start.zoom*distance/start.distance}))}
    else if(pointers.current.size===1){const dx=event.clientX-last.x,dy=event.clientY-last.y;change(c=>({...c,x:c.x-dx*step(c),y:c.y-dy*step(c)}))}
  }
  // Finger or mouse up.
  function up(event:React.PointerEvent<HTMLCanvasElement>) {pointers.current.delete(event.pointerId);pinch.current=null}
  // The same controls from the keyboard: arrows move, plus and minus zoom.
  function keys(event:React.KeyboardEvent) {
    const by={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
    if(by){event.preventDefault();change(c=>({...c,x:c.x+by[0]*step(c)*12,y:c.y+by[1]*step(c)*12}))}
    else if(event.key==='+'||event.key==='='){event.preventDefault();change(c=>({...c,zoom:c.zoom+0.1}))}
    else if(event.key==='-'){event.preventDefault();change(c=>({...c,zoom:c.zoom-0.1}))}
  }
  // Makes the final 512 by 512 photo and hands it to profile-form.tsx to upload.
  async function save() {
    if(!source||saving)return;
    setSaving(true);
    try {
      const canvas=document.createElement('canvas');
      if(!paint(canvas,source,crop,OUTPUT)){setFailed(true);return}
      // Browsers that cannot write WebP hand back PNG or nothing, so fall back to JPEG.
      let blob=await encode(canvas,'image/webp');
      if(blob?.type!=='image/webp')blob=await encode(canvas,'image/jpeg');
      if(!blob){setFailed(true);return}
      await onSave(new File([blob],blob.type==='image/webp'?'avatar.webp':'avatar.jpg',{type:blob.type}));
    } finally {setSaving(false)}
  }
  return <Dialog open onOpenChange={open=>{if(!open&&!saving)onCancel()}}>
    <DialogContent style={{maxWidth:380}} showCloseButton={false}>
      <DialogHeader>
        <DialogTitle>{t('Adjust your photo','اضبط صورتك')}</DialogTitle>
        <DialogDescription>{t('Drag to move the photo and zoom until it fits the circle.','اسحب لتحريك الصورة وكبّرها حتى تناسب الدائرة.')}</DialogDescription>
      </DialogHeader>
      {failed?<p className="notice error" role="alert">{t('This photo could not be opened. Try another one.','تعذر فتح هذه الصورة. جرّب صورة أخرى.')}</p>
        :<div className="stack" style={{justifyItems:'center'}}>
          <div className="crop-stage" aria-busy={!source}>
            <canvas ref={stage} tabIndex={0} role="img" aria-label={t('Photo crop area. Use the arrow keys to move the photo and plus or minus to zoom.','منطقة قص الصورة. استخدم أسهم لوحة المفاتيح لتحريك الصورة وعلامتي الزائد والناقص للتكبير والتصغير.')}
              onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={keys}
              onWheel={event=>change(c=>({...c,zoom:c.zoom*(event.deltaY<0?1.08:1/1.08)}))}/>
            <span className="crop-mask" aria-hidden="true"/>
          </div>
          {/* The slider always grows left to right, so the icons keep that order in Arabic too. */}
          <label className="crop-zoom" dir="ltr"><ZoomOut size={18} aria-hidden="true"/>
            <input type="range" min={1} max={MAX_ZOOM} step={0.01} value={crop.zoom} disabled={!source||saving}
              aria-label={t('Zoom','التكبير')} onChange={event=>change(c=>({...c,zoom:Number(event.target.value)}))}/>
            <ZoomIn size={18} aria-hidden="true"/></label>
          <div className="flex-row"><canvas ref={preview} className="crop-preview" aria-hidden="true"/><span className="muted" style={{fontSize:14}}>{t('This is how other players will see it.','هكذا سيراها اللاعبون الآخرون.')}</span></div>
        </div>}
      <DialogFooter>
        <button type="button" className="btn outline" disabled={saving} onClick={onCancel}>{t('Cancel','إلغاء')}</button>
        {!failed&&<button type="button" className="btn" disabled={!source||saving} onClick={save}><Check size={16}/>{t('Save photo','حفظ الصورة')}</button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
