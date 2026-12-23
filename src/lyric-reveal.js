// Adapted from Animate.css 3.7.2 by Daniel Eden (MIT, public/licenses/animate-css-MIT.txt).
// Shorter travel and reduced overshoot keep adjacent words readable.
const motion={
  flip:{offset:[0,.4,.6,.8,1],transform:[82,-15,8,-3,0].map(x=>'perspective(7em) rotateX('+x+'deg)')},
  elastic:{offset:[0,.3,.4,.5,.65,.75,1],transform:['scale(.78)','scale(1.13,.82)','scale(.88,1.13)','scale(1.09,.91)','scale(.96,1.04)','scale(1.03,.97)','scale(1)']},
  jack:{offset:[0,.5,.7,1],transform:['scale(.25) rotate(24deg)','rotate(-8deg)','rotate(3deg)','scale(1)']},
  streak:{offset:[0,.6,.8,1],transform:['translateX(.42em) skewX(-30deg)','skewX(16deg)','skewX(-5deg)','translateX(0)']},
};
export const transformsWord=mode=>Object.hasOwn(motion,mode);
export const REVEALS = [
  ['instant','瞬显'], ['fade','淡入'], ['rise','上浮'], ['focus','模糊聚焦'], ['wipe','横向揭示'],
  ['flip','翻牌'], ['elastic','橡皮筋'], ['jack','旋转弹出'], ['streak','疾速滑入'],
];

export function revealWord(node, mode, {gap=.4, delay=0, preview=false}={}) {
  const view=node.ownerDocument.defaultView;
  if(!node.animate || view.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  let frames;
  const opacity=[preview?0:.15,1];
  switch(mode){
    case 'fade': frames={opacity};break;
    case 'rise':
      // Preserve inline spacing and the absolute offsets of neon lettering.
      frames=node.style.position==='absolute'
        ? {opacity,translate:['0 .18em','0 0']}
        : {opacity,top:['.18em','0em']};
      break;
    case 'focus':
      frames={opacity,filter:['blur(.085em)',view.getComputedStyle(node).filter]};
      break;
    case 'wipe': {
      const rtl=node.closest('[dir]')?.dir==='rtl';
      frames={maskImage:['linear-gradient(black,black)','linear-gradient(black,black)'],
        maskRepeat:['no-repeat','no-repeat'],maskPosition:[rtl?'right':'left',rtl?'right':'left'],
        maskSize:[preview?'0% 100%':'6% 100%','100% 100%']};
      break;
    }
    case 'flip':case 'elastic':case 'jack':case 'streak': {
      // Arabic joining and very long wrapping words need to stay inline.
      const effect=motion[mode];
      frames=node.dataset.inline ? {opacity} : effect.offset.map((offset,i)=>({
        offset,transform:effect.transform[i],opacity:i===0?opacity[0]:1,
        ...(mode==='jack'?{transformOrigin:'50% 95%'}:{})
      }));
      break;
    }
    default:
      if(!preview)return;
      frames={opacity:[0,1]};
  }
  const duration=mode==='instant'?1:Math.min(transformsWord(mode)?360:mode==='fade'?180:260,Math.max(45,gap*800));
  return node.animate(frames,{duration,delay,easing:transformsWord(mode)?'linear':'cubic-bezier(.2,.65,.24,1)',fill:'backwards'});
}
