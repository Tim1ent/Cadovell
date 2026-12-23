import {useEffect} from 'react';
import './wheel-feedback.css';
export function useWheelFeedback(ref,landscape){
 useEffect(()=>{
  const wheel=ref.current;if(!wheel)return;
  let pointer=null,held=null,hover=null,keyboard=null;
  const keys={menu:[0,-1],previous:[-1,0],next:[1,0],play:[0,1],center:[0,0]};
  const keyOf=target=>Object.keys(keys).find(key=>target?.closest?.(`.wheel-${key}`));
  function paint(key,pressed=false,event){
   let [x,y]=keys[key]||[0,0];
   if(!key&&event){const b=wheel.getBoundingClientRect();x=(event.clientX-b.left-b.width/2)/(b.width/2);y=(event.clientY-b.top-b.height/2)/(b.height/2);if(landscape)[x,y]=[-y,x];const d=Math.max(1,Math.hypot(x,y));x/=d;y/=d;}
   const active=!!key||!!event,center=key==='center';
   wheel.dataset.feedback=active?(pressed?'pressed':'hover'):'rest';wheel.dataset.key=key||'ring';
   // A tightly seated rigid ring: no lateral slip or lifted opposite edge.
   // Hover barely changes the seam; actual pressure has sub-pixel travel.
   wheel.style.setProperty('--wheel-rx',`${pressed&&!center?-y*.16:0}deg`);
   wheel.style.setProperty('--wheel-ry',`${pressed&&!center?x*.16:0}deg`);
   wheel.style.setProperty('--wheel-dx','0px');
   wheel.style.setProperty('--wheel-dy','0px');
   wheel.style.setProperty('--wheel-z',`${active&&!center?(pressed?-.48:-.025):0}px`);
   wheel.style.setProperty('--cap-z',`${center?(pressed?-.55:-.025):0}px`);
  }
  const over=e=>{if(!e.isPrimary||e.pointerType==='touch')return;hover=keyOf(e.target);if(pointer===null)paint(hover,false,e);};
  const down=e=>{if(!e.isPrimary||e.button!==0||pointer!==null)return;pointer=e.pointerId;held=keyOf(e.target);paint(held,true,e);};
  const move=e=>{if(!e.isPrimary)return;if(pointer===e.pointerId)paint(wheel.classList.contains('is-turning')?null:held,true,e);else if(e.pointerType!=='touch'){hover=keyOf(e.target);paint(hover,false,e);}};
  const up=e=>{if(e.pointerId!==pointer)return;pointer=null;held=null;const b=wheel.getBoundingClientRect(),inside=e.clientX>=b.left&&e.clientX<=b.right&&e.clientY>=b.top&&e.clientY<=b.bottom;if(e.pointerType!=='touch'&&inside){hover=keyOf(document.elementFromPoint(e.clientX,e.clientY));paint(hover,false,e);}else{hover=null;paint(null);}};
  const leave=()=>{hover=null;if(pointer===null&&!keyboard)paint(null);};
  const reset=()=>{pointer=null;held=null;keyboard=null;hover=null;paint(null);};
  const focus=e=>{if(pointer===null&&e.target.matches(':focus-visible'))paint(keyOf(e.target));};
  const blur=e=>{if(!wheel.contains(e.relatedTarget)&&pointer===null)paint(null);};
  const keydown=e=>{if(![' ','Enter'].includes(e.key)||e.repeat)return;keyboard=keyOf(e.target);if(keyboard)paint(keyboard,true);};
  const keyup=e=>{if(![' ','Enter'].includes(e.key)||!keyboard)return;const key=keyboard;keyboard=null;paint(key);};
  const bindings=[[wheel,'pointerover',over],[wheel,'pointermove',move],[wheel,'pointerdown',down],[window,'pointerup',up],[window,'pointercancel',reset],[wheel,'lostpointercapture',up],[wheel,'pointerleave',leave],[wheel,'focusin',focus],[wheel,'focusout',blur],[wheel,'keydown',keydown],[window,'keyup',keyup],[window,'blur',reset]];
  bindings.forEach(([target,type,fn])=>target.addEventListener(type,fn));paint(null);
  return()=>{bindings.forEach(([target,type,fn])=>target.removeEventListener(type,fn));reset();};
 },[ref,landscape]);
}
