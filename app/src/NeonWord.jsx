import {useLayoutEffect,useRef} from 'react';
import {drawNeonWord,NEON_DISPLAY_FONT} from './neon-lettering.js';

export function NeonWord({metrics,weight=0}){
  const ref=useRef(null),last=useRef('');
  useLayoutEffect(()=>{
    const canvas=ref.current;if(!canvas)return;
    const view=canvas.ownerDocument.defaultView;if(!view)return;
    const ink=view.getComputedStyle(canvas).color;
    const key=JSON.stringify([metrics,ink,view.devicePixelRatio,weight]);
    if(last.current===key)return;last.current=key;
    drawNeonWord(canvas,metrics,ink,view.devicePixelRatio||1,weight);
  });
  const {text,width,inkHeight,fontSize,stretch,left,ascent,boxAscent,boxDescent}=metrics;
  const baseline=(fontSize*1.4-boxAscent-boxDescent)/2+boxAscent;
  return <span className="neon-word" style={{width,height:inkHeight}}>
    <span className="neon-word-source" style={{fontFamily:NEON_DISPLAY_FONT,fontSize,lineHeight:1.4,fontWeight:400,wordSpacing:'-.03em',left,
      top:(ascent-baseline)*stretch,transform:`scaleY(${stretch})`}}>{text}</span>
    <canvas ref={ref} aria-hidden="true" style={{filter:`blur(${Math.max(.18,(metrics.bandHeight??inkHeight)/387*.7)}px)`}} />
  </span>;
}
