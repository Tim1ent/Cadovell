import {useLayoutEffect,useRef} from 'react';
import {floatingRect,floatingLimits,approachRect} from './floating-settings.js';

export function useFloatingSettings(dialogRef,open){
 const controller=useRef(null),saved=useRef(null);
 useLayoutEffect(()=>{
  const dialog=dialogRef.current;if(!open||!dialog)return;
  const query=matchMedia('(prefers-reduced-motion: reduce)');let reduced=query.matches;
  const {width,gap}=floatingLimits({width:innerWidth,height:innerHeight});
  const initial={x:innerWidth>=820?innerWidth-width/2-(innerWidth>=1360?120:gap+12):innerWidth/2,y:innerHeight/2};
  let view={width:innerWidth,height:innerHeight},anchor=saved.current||initial;
  let current=floatingRect(anchor,view),frame=0,last=0,drag=null;
  function apply(){for(const [key,value] of Object.entries({left:current.x,top:current.y,width:current.width,height:current.height}))dialog.style[key]=`${value.toFixed(2)}px`;}
  function tick(now){
   frame=0;const dt=last?Math.min(48,now-last):16;last=now;
   // A captured pointer cannot travel above a phone's physical screen. Gentle
   // pressure while held at its boundary keeps compressing to the minimum.
   let pressing=false;
   if(drag){const limits=floatingLimits(view),r=floatingRect(anchor,view);let dx=0,dy=0;
    if(Math.abs(drag.px-drag.x)>4&&r.width>limits.minWidth+.5){if(drag.px<28)dx=-dt*.8;else if(drag.px>view.width-28)dx=dt*.8;}
    if(Math.abs(drag.py-drag.y)>4&&r.height>limits.minHeight+.5){if(drag.py<28)dy=-dt*.8;else if(drag.py>view.height-28)dy=dt*.8;}
    if(dx||dy){drag.anchor.x+=dx;drag.anchor.y+=dy;anchor={x:drag.anchor.x+drag.px-drag.x,y:drag.anchor.y+drag.py-drag.y};saved.current=anchor;pressing=true;}
   }
   const target=floatingRect(anchor,view);
   current=reduced?target:approachRect(current,target,dt);apply();
   const moving=Object.keys(target).some(k=>Math.abs(current[k]-target[k])>.12);
   if(moving||pressing)frame=requestAnimationFrame(tick);else{last=0;dialog.dataset.animating='false';}
  }
  function wake(){if(!frame&&!document.hidden){dialog.dataset.animating='true';frame=requestAnimationFrame(tick);}}
  function stop(){const previous=drag;drag=null;if(previous){try{previous.node.releasePointerCapture(previous.id);}catch{}}dialog.dataset.dragging='false';}
  function reset(){stop();anchor={x:view.width/2,y:view.height/2};saved.current=anchor;wake();}
  function down(e){
   if(!e.isPrimary||e.button!==0||drag)return;
   if(e.target.closest('button,input,select,textarea,a')&&!e.target.closest('.settings-drag-handle'))return;
   e.preventDefault();anchor={x:current.x+current.width/2,y:current.y+current.height/2};
   drag={id:e.pointerId,x:e.clientX,y:e.clientY,px:e.clientX,py:e.clientY,anchor:{...anchor},node:e.currentTarget};drag.node.setPointerCapture(e.pointerId);
   dialog.querySelector('.settings-drag-handle')?.focus({preventScroll:true});dialog.dataset.dragging='true';
  }
  function move(e){if(!drag||e.pointerId!==drag.id)return;e.preventDefault();drag.px=e.clientX;drag.py=e.clientY;anchor={x:drag.anchor.x+e.clientX-drag.x,y:drag.anchor.y+e.clientY-drag.y};saved.current=anchor;wake();}
  function up(e){if(drag&&e.pointerId===drag.id)stop();}
  function key(e){
   if(e.key==='Home'){e.preventDefault();e.stopPropagation();reset();return;}
   const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(!delta)return;
   e.preventDefault();e.stopPropagation();const step=e.shiftKey?40:10;anchor={x:anchor.x+delta[0]*step,y:anchor.y+delta[1]*step};saved.current=anchor;wake();
  }
  function resize(){stop();const previous=view;view={width:innerWidth,height:innerHeight};anchor={x:anchor.x/previous.width*view.width,y:anchor.y/previous.height*view.height};saved.current=anchor;current=floatingRect(anchor,view);apply();wake();}
  function visibility(){if(document.hidden){stop();cancelAnimationFrame(frame);frame=0;last=0;dialog.dataset.animating='false';}else wake();}
  function motion(){reduced=query.matches;wake();}
  controller.current={down,move,up,key,reset};apply();
  addEventListener('resize',resize);addEventListener('blur',stop);document.addEventListener('visibilitychange',visibility);query.addEventListener('change',motion);
  return()=>{stop();cancelAnimationFrame(frame);controller.current=null;removeEventListener('resize',resize);removeEventListener('blur',stop);document.removeEventListener('visibilitychange',visibility);query.removeEventListener('change',motion);dialog.dataset.animating='false';};
 },[open,dialogRef]);
 return {headingProps:{onPointerDown:e=>controller.current?.down(e),onPointerMove:e=>controller.current?.move(e),onPointerUp:e=>controller.current?.up(e),onPointerCancel:e=>controller.current?.up(e),onLostPointerCapture:e=>controller.current?.up(e)},handleProps:{onKeyDown:e=>controller.current?.key(e),onDoubleClick:()=>controller.current?.reset()}};
}
