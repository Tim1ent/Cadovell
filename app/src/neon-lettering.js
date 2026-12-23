import {NEON_PALETTE} from './neon-palette.js';

// Impact stays on the user's device. Anton is the bundled OFL fallback.
export const NEON_DISPLAY_FONT='"Cadovell Neon Display", "Anton", "Microsoft YaHei", "PingFang SC", sans-serif';
export function neonStretch(context){
  context.font=`400 100px ${NEON_DISPLAY_FONT}`;
  context.wordSpacing='-3px';
  const ink=context.measureText('HONG KONG');
  return (ink.actualBoundingBoxLeft+ink.actualBoundingBoxRight)/(ink.actualBoundingBoxAscent+ink.actualBoundingBoxDescent)*279/281;
}
export function neonMetrics(context,text,fontSize,stretch){
  // Keep measurement and drawing in the same 100px coordinate system.
  // Small-font hinting rounded up after fitting can otherwise clip tall glyphs.
  context.font=`400 100px ${NEON_DISPLAY_FONT}`;
  context.wordSpacing='-3px';
  const ink=context.measureText(text),factor=fontSize/100;
  return {text,fontSize,stretch,width:Math.max(.1,(ink.actualBoundingBoxLeft+ink.actualBoundingBoxRight)*factor),
    inkHeight:Math.max(.1,(ink.actualBoundingBoxAscent+ink.actualBoundingBoxDescent)*stretch*factor),
    lineHeight:fontSize*1.4*stretch,left:ink.actualBoundingBoxLeft*factor,ascent:ink.actualBoundingBoxAscent*factor,
    boxAscent:ink.fontBoundingBoxAscent*factor,boxDescent:ink.fontBoundingBoxDescent*factor,advance:ink.width*factor};
}
const clamp=v=>Math.max(0,Math.min(1,v));
function hsl(rgb){
  const [r,g,b]=rgb.map(v=>v/255),max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min,l=(max+min)/2;
  const h=!d?0:max===r?((g-b)/d+6)%6:max===g?(b-r)/d+2:(r-g)/d+4;
  return [h/6,d?d/(1-Math.abs(2*l-1)):0,l];
}
function rgb([h,s,l]){
  h=((h%1)+1)%1;s=clamp(s);l=clamp(l);
  const a=s*Math.min(l,1-l),f=n=>{const k=(n+h*12)%12;return Math.round(255*(l-a*Math.max(-1,Math.min(k-3,9-k,1))));};
  return [f(0),f(8),f(4)];
}
export function neonColor(source,ink){
  const channels=ink.match(/[\d.]+/g)?.slice(0,3).map(Number);
  const target=ink.startsWith('#')?[1,3,5].map(i=>parseInt(ink.slice(i,i+2),16)):channels;
  if(!target||target.length<3||target.some(v=>!Number.isFinite(v)))return source;
  const base=hsl([248,62,54]),to=hsl(target),from=hsl(source);
  return rgb([from[0]+to[0]-base[0],from[1]*to[1]/base[1],to[2]+(from[2]-base[2])*(to[2]<.12?.4:1)]);
}

export function drawNeonWord(canvas,metrics,ink,pixelRatio=1,weight=0){
  const {text,width,inkHeight:height,fontSize,stretch,left,ascent}=metrics;
  const bandHeight=metrics.bandHeight??height,bandOffset=metrics.bandOffset??0;
  // Bound pixel work for very large desktop windows. Draw only on actual changes.
  const ratio=Math.min(2,pixelRatio,Math.sqrt(2400000/((width+6)*(height+6)))),pad=3;
  const w=Math.ceil((width+pad*2)*ratio),h=Math.ceil((height+pad*2)*ratio);
  canvas.width=w;canvas.height=h;canvas.style.width=width+pad*2+'px';canvas.style.height=height+pad*2+'px';
  const mask=canvas.ownerDocument.createElement('canvas');mask.width=w;mask.height=h;
  const m=mask.getContext('2d',{willReadFrequently:true});
  const factor=fontSize/100;
  m.font=`400 100px ${NEON_DISPLAY_FONT}`;m.wordSpacing='-3px';m.translate(pad*ratio,pad*ratio);m.scale(ratio*factor,stretch*ratio*factor);
  m.fillStyle='white';m.fillText(text,left/factor,ascent/factor);
  if(weight){
    m.globalCompositeOperation=weight<0?'destination-out':'source-over';
    m.lineJoin='round';
    m.lineWidth=Math.min(5/(factor*Math.max(1,stretch)),Math.abs(weight)*(weight<0?.022:.047));
    m.strokeText(text,left/factor,ascent/factor);
  }
  const fill=canvas.ownerDocument.createElement('canvas');fill.width=w;fill.height=h;
  const f=fill.getContext('2d',{willReadFrequently:true}),gradient=f.createLinearGradient(0,(pad-bandOffset)*ratio,0,(pad+bandHeight-bandOffset)*ratio);
  NEON_PALETTE.forEach((color,i)=>gradient.addColorStop(i/(NEON_PALETTE.length-1),`rgb(${neonColor(color,ink).join(',')})`));
  f.fillStyle=gradient;f.fillRect(0,0,w,h);f.globalCompositeOperation='destination-in';f.drawImage(mask,0,0);
  const alpha=m.getImageData(0,0,w,h).data,lit=f.getImageData(0,0,w,h);
  // Edge lighting scales with letter height, so short/long words share a finish.
  const edge=bandHeight/279*1.4*ratio,cream=neonColor([244,209,185],ink),warm=neonColor([246,112,88],ink);
  for(let y=0;y<h;y++){let distance=0;for(let col=0;col<w;col++){
    const i=(y*w+col)*4;if(alpha[i+3]<100){distance=0;continue;}distance++;
    const amount=Math.max(0,1-distance/(edge*2)),light=distance<edge?cream:warm;
    if(amount)for(let k=0;k<3;k++)lit.data[i+k]=Math.round(lit.data[i+k]*(1-amount)+light[k]*amount);
  }}
  f.putImageData(lit,0,0);
  const x=canvas.getContext('2d');x.shadowColor=`rgb(${cream.join(',')})`;x.shadowBlur=.6*ratio;x.shadowOffsetX=-.7*ratio;x.drawImage(mask,0,0);x.shadowColor='transparent';x.drawImage(fill,0,0);
}
