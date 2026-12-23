const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
export function floatingLimits(view){
 const width=Math.max(1,view.width-24),height=Math.max(1,view.height-24);
 return {width:Math.min(390,width),height:Math.min(720,height),minWidth:Math.min(300,width),minHeight:Math.min(300,height),gap:Math.min(12,view.width/4,view.height/4)};
}
export function floatingRect(anchor,view){
 const l=floatingLimits(view),w=clamp(2*Math.min(anchor.x-l.gap,view.width-l.gap-anchor.x),l.minWidth,l.width),h=clamp(2*Math.min(anchor.y-l.gap,view.height-l.gap-anchor.y),l.minHeight,l.height);
 return {x:clamp(anchor.x-w/2,l.gap,view.width-l.gap-w),y:clamp(anchor.y-h/2,l.gap,view.height-l.gap-h),width:w,height:h};
}
export function approachRect(current,target,dt){
 const a=1-Math.exp(-Math.min(64,dt)/65);
 return Object.fromEntries(['x','y','width','height'].map(k=>[k,Math.abs(current[k]-target[k])<.12?target[k]:current[k]+(target[k]-current[k])*a]));
}
