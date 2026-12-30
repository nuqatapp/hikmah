'use client';
// A button for fast tapping: the letters and the numbered squares of the word games.
//
// A normal button counts a tap when the finger lifts, and phones give that "click" to one finger at a time. When
// two thumbs overlap, the second letter was lost. Here every finger counts the moment it touches (Areej, 30 Dec 2026).
import {useRef,type ComponentProps} from 'react';

// A phone sends its "click" right after the finger lifts. Within this time it is the same tap, not a new one.
const SAME_TAP_MS=700;

// onPress does the work and may return a way to undo it. The undo runs when the touch turns out to be a scroll.
// A mouse, a keyboard and a screen reader still use the normal click.
export function TouchButton({onPress,disabled,...rest}:Omit<ComponentProps<'button'>,'onClick'>&{onPress:()=>(()=>void)|void}){
 const fingers=useRef(new Map<number,(()=>void)|void>()),lifted=useRef(-SAME_TAP_MS);
 return <button {...rest} disabled={disabled}
  onPointerDown={event=>{if(!disabled&&event.pointerType!=='mouse')fingers.current.set(event.pointerId,onPress())}}
  onPointerUp={event=>{if(fingers.current.delete(event.pointerId))lifted.current=performance.now()}}
  onPointerCancel={event=>{const undo=fingers.current.get(event.pointerId);fingers.current.delete(event.pointerId);undo?.()}}
  onClick={event=>{if(event.detail===0||performance.now()-lifted.current>=SAME_TAP_MS)onPress()}}/>;
}
