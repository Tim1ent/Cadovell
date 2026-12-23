// Original local implementation of an elastic wordmark. Not React Bits Pro code.
import {useEffect,useRef} from 'react';
import './cadovell-logo.css';
const TEXT='Cadovell';
export function CadovellLogo(){
  const root=useRef(null),letters=useRef([]),frame=useRef(0),drag=useRef(null),reduced=useRef(false);
  const bodies=useRef(Array.from(TEXT,()=>({x:0,y:0,vx:0,vy:0})));
  const tickTime=useRef(0),wasDragged=useRef(false);
  function draw(){
    bodies.current.forEach((b,i)=>{
      const element=letters.current[i];if(!element)return;
      const pull=Math.min(1,Math.hypot(b.x,b.y)/90);
      element.style.transform=`translate3d(${b.x}px,${b.y}px,0) rotate(${Math.max(-20,Math.min(20,b.y*.2))}deg) scale(${1+pull*.2},${1-pull*.08})`;
      element.style.color=pull>.02?`color-mix(in oklab, currentColor ${100-pull*45}%, #548ab1)`:'';
    });
  }
  function step(now){
    const dt=Math.min(.025,(now-(tickTime.current||now-16))/1000);tickTime.current=now;
    let energy=0;const hold=drag.current;
    bodies.current.forEach((b,i)=>{
      let tx=0,ty=0;
      if(hold){const weight=Math.exp(-Math.abs(i-hold.index)*.68);const ahead=hold.dx>=0?i>=hold.index:i<=hold.index;tx=hold.dx*(ahead?1:weight);ty=hold.dy*weight;}
      if(reduced.current){b.x=tx;b.y=ty;b.vx=b.vy=0;}
      else{
        b.vx+=((tx-b.x)*260-b.vx*19)*dt;b.vy+=((ty-b.y)*260-b.vy*19)*dt;
        b.x=Math.max(-110,Math.min(110,b.x+b.vx*dt));b.y=Math.max(-75,Math.min(75,b.y+b.vy*dt));
      }
      energy+=Math.abs(b.x-tx)+Math.abs(b.y-ty)+Math.abs(b.vx)*.03+Math.abs(b.vy)*.03;
    });draw();
    if(hold||energy>.04)frame.current=requestAnimationFrame(step);
    else{bodies.current.forEach(b=>{b.x=b.y=b.vx=b.vy=0;});draw();frame.current=0;tickTime.current=0;}
  }
  function run(){if(!frame.current){tickTime.current=0;frame.current=requestAnimationFrame(step);}}
  function release(event,cancel=false){
    const hold=drag.current;if(!hold||event.pointerId!==hold.id)return;
    if(!cancel&&!reduced.current&&performance.now()-hold.last<90){
      bodies.current.forEach((b,i)=>{const weight=Math.exp(-Math.abs(i-hold.index)*.68);const ahead=hold.dx>=0?i>=hold.index:i<=hold.index;b.vx=hold.vx*(ahead?1:weight);b.vy=hold.vy*weight;});
    }
    wasDragged.current=hold.moved;drag.current=null;root.current?.releasePointerCapture?.(hold.id);run();
  }
  useEffect(()=>{
    const query=matchMedia('(prefers-reduced-motion: reduce)');reduced.current=query.matches;
    const change=()=>{reduced.current=query.matches;};query.addEventListener('change',change);
    const reset=()=>{drag.current=null;bodies.current.forEach(b=>{b.x=b.y=b.vx=b.vy=0;});cancelAnimationFrame(frame.current);frame.current=0;draw();};
    window.addEventListener('blur',reset);
    return()=>{cancelAnimationFrame(frame.current);query.removeEventListener('change',change);window.removeEventListener('blur',reset);};
  },[]);
  return <button ref={root} className="wordmark cadovell-logo" aria-label="Cadovell 弹性Logo" title="拖动字母，松手回弹" onPointerDown={e=>{
    if(!e.isPrimary||e.button!==0)return;
    const index=Number(e.target.dataset.letter);if(!Number.isInteger(index))return;
    e.currentTarget.setPointerCapture(e.pointerId);wasDragged.current=false;
    drag.current={id:e.pointerId,index,startX:e.clientX,startY:e.clientY,px:e.clientX,py:e.clientY,last:performance.now(),vx:0,vy:0,dx:0,dy:0,moved:false};run();
  }} onPointerMove={e=>{
    const d=drag.current;if(!d||d.id!==e.pointerId)return;
    const now=performance.now(),dt=Math.max(.008,(now-d.last)/1000);
    d.vx=Math.max(-1100,Math.min(1100,(e.clientX-d.px)/dt));d.vy=Math.max(-900,Math.min(900,(e.clientY-d.py)/dt));
    d.dx=95*Math.tanh((e.clientX-d.startX)/95);d.dy=60*Math.tanh((e.clientY-d.startY)/60);
    d.moved ||= Math.hypot(e.clientX-d.startX,e.clientY-d.startY)>3;
    d.px=e.clientX;d.py=e.clientY;d.last=now;
  }} onPointerUp={e=>release(e)} onPointerCancel={e=>release(e,true)} onLostPointerCapture={e=>release(e,true)} onClick={e=>{
    if(wasDragged.current&&e.detail>0){wasDragged.current=false;return;}
    wasDragged.current=false;
    if(reduced.current)return;
    bodies.current.forEach((b,i)=>{b.vy=-130*Math.exp(-Math.abs(i-2)*.65);});run();
  }}>
    {Array.from(TEXT,(letter,i)=><span key={i} ref={e=>{letters.current[i]=e;}} className="elastic-letter" data-letter={i} aria-hidden="true">{letter}</span>)}
  </button>;
}
