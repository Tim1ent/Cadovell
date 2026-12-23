import {regionWords,usableRegion} from './cover-regions.js';
import {ALL_FONTS} from './preferences.js';
import {coverBytes} from './cover-colors.js';

const root='/cover-fonts/';
function canvas(w,h){
  const c=document.createElement('canvas');
  c.width=w;c.height=h;
  return c.getContext('2d',{willReadFrequently:true});
}

// Compare normalized ink maps, allowing light lettering on dark covers.
// Average into small cells to tolerate anti-aliasing and compression.
function signature(ctx,x,y,w,h,small=canvas(192,66)){
  const cols=64,rows=22, out=new Float32Array(cols*rows);
  small.clearRect(0,0,cols*3,rows*3);
  small.drawImage(ctx.canvas,x,y,w,h,0,0,cols*3,rows*3);
  const data=small.getImageData(0,0,cols*3,rows*3).data;
  let sum=0;
  for(let j=0;j<rows*3;j++)for(let i=0;i<cols*3;i++){
    const p=(j*cols*3+i)*4;
    const v=(data[p]*.3+data[p+1]*.59+data[p+2]*.11)/9;
    out[Math.floor(j/3)*cols+Math.floor(i/3)]+=v;sum+=v;
  }
  const mean=sum/out.length;
  let norm=0;
  for(let i=0;i<out.length;i++){out[i]-=mean;norm+=out[i]**2;}
  if(norm<out.length*25){
    // Colour contrast can survive even if the grayscale rendering is flat.
    let peak=0;
    for(let channel=0;channel<3;channel++){
      const values=new Float32Array(out.length);let total=0,energy=0;
      for(let i=0;i<data.length;i+=4){
        const pos=i/4,x=pos%(cols*3),y=Math.floor(pos/(cols*3));
        values[Math.floor(y/3)*cols+Math.floor(x/3)]+=data[i+channel]/9;
        total+=data[i+channel]/9;
      }
      for(let i=0;i<values.length;i++){values[i]-=total/out.length;energy+=values[i]**2;}
      if(energy>peak){peak=energy;out.set(values);}
    }
    if(peak<out.length)return null;
    norm=peak;
  }
  const length=Math.sqrt(norm);
  for(let i=0;i<out.length;i++)out[i]/=length;
  return out;
}

const availability=new Map();
function hasFont(font){
  if(!availability.has(font.id)){
    const face=new FontFace('check-'+font.id,'local("'+font.family.split(',')[0].replaceAll('\"','')+'")');
    availability.set(font.id,face.load().then(()=>true,()=>false));
  }
  return availability.get(font.id);
}

async function compare(ctx,word){
  const {x0,y0,x1,y1}=word.bbox,w=x1-x0,h=y1-y0;
  const ink=signature(ctx,x0,y0,w,h);
  if(!ink)return [];
  const han=/\p{Script=Han}/u.test(word.text);
  const fonts=ALL_FONTS.filter(f=>han?f.han||['huiwen','sans'].includes(f.id):
    f.latin||['condensed','sans','mono'].includes(f.id));
  const ranked=[];
  const sample=canvas(Math.min(8192,Math.max(1800,word.text.length*100)),200),small=canvas(192,66);
  for(const font of fonts){
    if((font.local||['cover-kai','cover-fang'].includes(font.id))&&!await hasFont(font))continue;
    const css=(font.weight||400)+' 72px '+font.family;
    try{await document.fonts.load(css,word.text);}catch{continue;}
    sample.font=css;
    let peak=-Infinity;
    for(const tracking of (word.text.length===1?[0]:han?[0,6,12]:[0,-1,-2,-3,-4,-5,-6,2,4])){
      sample.letterSpacing=tracking+'px';
      const m=sample.measureText(word.text);
      const sw=m.actualBoundingBoxLeft+m.actualBoundingBoxRight;
      const sh=m.actualBoundingBoxAscent+m.actualBoundingBoxDescent;
      if(sw<4||sh<4||sw>sample.canvas.width-12)continue;
      sample.fillStyle='white';sample.fillRect(0,0,sw+12,sh+12);
      sample.fillStyle='black';sample.fillText(word.text,5+m.actualBoundingBoxLeft,5+m.actualBoundingBoxAscent);
      const target=signature(sample,5,5,sw,sh,small);
      if(!target)continue;
      let dot=0;
      for(let i=0;i<ink.length;i++)dot+=ink[i]*target[i];
      const score=Math.abs(dot)-.24*Math.abs(Math.log((sw/sh)/(w/h)));
      peak=Math.max(peak,score-Math.abs(tracking)*.003);
    }
    // Re-render small lettering near the original pixel size to retain hinting and serifs.
    if(word.native&&w<900&&h>5){
      sample.letterSpacing='0px';
      const ref=sample.measureText(word.text);
      const px=Math.round(72*w/Math.max(1,ref.actualBoundingBoxLeft+ref.actualBoundingBoxRight));
      for(let size=Math.max(6,px-2);size<=Math.min(125,px+2);size++){
        sample.font=(font.weight||400)+' '+size+'px '+font.family;
        const m=sample.measureText(word.text);
        const sw=m.actualBoundingBoxLeft+m.actualBoundingBoxRight,sh=m.actualBoundingBoxAscent+m.actualBoundingBoxDescent;
        if(Math.abs(sw-w)>4||Math.abs(sh-h)>4)continue;
        sample.fillStyle='white';sample.fillRect(0,0,w+20,h+20);
        sample.fillStyle='black';sample.fillText(word.text,5+m.actualBoundingBoxLeft,5+m.actualBoundingBoxAscent);
        // Canvas text metrics include fractional side bearings. Match the actual
        // bitmap rather than treating those bearings as part of the printed word.
        const area=sample.getImageData(0,0,w+15,h+15);
        let l=area.width,t=area.height,right=0,bottom=0;
        for(let i=0;i<area.data.length;i+=4){
          if(area.data[i]>=229)continue;
          const x=i/4%area.width,y=Math.floor(i/4/area.width);
          l=Math.min(l,x);t=Math.min(t,y);right=Math.max(right,x+1);bottom=Math.max(bottom,y+1);
        }
        if(l>=right||t>=bottom)continue;
        const target=signature(sample,l,t,right-l,bottom-t,small);
        if(!target)continue;
        let dot=0;
        for(let i=0;i<ink.length;i++)dot+=ink[i]*target[i];
        peak=Math.max(peak,Math.abs(dot)-.012*(Math.abs(w-(right-l))+Math.abs(h-(bottom-t))));
      }
    }
    if(Number.isFinite(peak))ranked.push({id:font.id,score:peak});
  }
  return ranked.sort((a,b)=>b.score-a.score);
}

function labels(blocks){
  const words=[];
  for(const block of blocks||[])for(const para of block.paragraphs)for(const line of para.lines){
    const chars=line.words.filter(w=>/^\p{Script=Han}+$/u.test(w.text));
    if(chars.length>1&&chars.length===line.words.length)words.push({...line,text:chars.map(c=>c.text).join('')});
    else words.push(...line.words);
  }
  return words.filter(({bbox:b,text,confidence})=>confidence>=55&&b.y1-b.y0>=8&&b.x1-b.x0>=6&&
    /[\p{L}\p{N}]/u.test(text)&&(text.length>1||confidence>=93));
}

// Recover coloured lettering that vanishes in a grayscale OCR pass.
function inkLayer(ctx){
  const {width,height}=ctx.canvas;
  const image=ctx.getImageData(0,0,width,height),p=image.data;
  const bins=new Uint32Array(4096);
  for(let i=0;i<p.length;i+=4){
    const r=p[i],g=p[i+1],b=p[i+2];
    if(Math.max(r,g,b)>165&&Math.max(r,g,b)-Math.min(r,g,b)>105)
      bins[(r>>4)*256+(g>>4)*16+(b>>4)]++;
  }
  const key=bins.indexOf(Math.max(...bins));
  if(bins[key]<180)return null;
  const r=(key>>8)*16+8,g=((key>>4)&15)*16+8,b=(key&15)*16+8;
  for(let i=0;i<p.length;i+=4){
    const near=(p[i]-r)**2+(p[i+1]-g)**2+(p[i+2]-b)**2<85**2;
    p[i]=p[i+1]=p[i+2]=near?0:255;
  }
  const out=canvas(width+48,height+48);
  out.fillStyle='#fff';out.fillRect(0,0,width+48,height+48);
  out.putImageData(image,24,24);
  return out;
}

export async function detectCoverFont(cover,signal,hints=[],crop){
  const bytes=await coverBytes(cover,signal);
  let image=await createImageBitmap(bytes);
  if(crop){
    const [x,y,w,h]=crop;
    const clipped=await createImageBitmap(image,Math.floor(x*image.width),Math.floor(y*image.height),Math.max(1,Math.floor(w*image.width)),Math.max(1,Math.floor(h*image.height)));
    image.close();
    image=clipped;
  }
  const scale=850/Math.max(image.width,image.height);
  const ctx=canvas(Math.max(1,Math.round(image.width*scale)),Math.max(1,Math.round(image.height*scale)));
  ctx.drawImage(image,0,0,ctx.canvas.width,ctx.canvas.height);
  const factor=Math.min(1,2560/Math.max(image.width,image.height));
  const source=canvas(Math.max(1,Math.round(image.width*factor)),Math.max(1,Math.round(image.height*factor)));
  source.drawImage(image,0,0,source.canvas.width,source.canvas.height);
  image.close();
  signal.throwIfAborted();
  const [base,regions]=await Promise.allSettled([scanPage(ctx,signal,!!crop),regionWords(source,signal)]);
  signal.throwIfAborted();
  const words=[...(base.value||[]),...(regions.value||[])];
  if(!words.length&&(base.status==='rejected'||regions.status==='rejected'))throw base.reason||regions.reason;
  return chooseMatches(words,signal,hints);
}

async function scanPage(ctx,signal,focused){
  const {default:ocr}=await import(/* @vite-ignore */ root+'tesseract.esm.min.js');
  signal.throwIfAborted();
  const worker=await ocr.createWorker(['eng','chi_sim'],1,{
    workerPath:root+'worker.min.js',workerBlobURL:false,corePath:root.slice(0,-1),
    langPath:root.slice(0,-1),cacheMethod:'none',errorHandler:()=>{}
  });
  try{
    signal.throwIfAborted();
    await worker.setParameters({tessedit_pageseg_mode:focused?'7':'11'});
    const scan=async(target=ctx,pad=0)=>{
      signal.throwIfAborted();
      return labels((await worker.recognize(target.canvas,{},{blocks:true})).data.blocks).map(w=>{
        const {x0,y0,x1,y1}=w.bbox,W=target.canvas.width-2*pad,H=target.canvas.height-2*pad;
        return {...w,target,bounds:[(x0-pad)/W,(y0-pad)/H,(x1-pad)/W,(y1-pad)/H]};
      });
    };
    const words=await scan();
    signal.throwIfAborted();
    if(!words.some(w=>w.confidence>75 && w.bbox.y1-w.bbox.y0>35 && w.text.length>=3 && usableRegion({text:w.text,confidence:1,prob:1}))){
      const ink=inkLayer(ctx);
      if(ink)words.push(...await scan(ink,24));
      if(!words.some(w=>w.confidence>80&&w.text.length>=3&&usableRegion({text:w.text,confidence:1,prob:1}))){
        const inverted=canvas(ctx.canvas.width,ctx.canvas.height);
        inverted.filter='invert(1) contrast(1.35)';
        inverted.drawImage(ctx.canvas,0,0);
        words.push(...await scan(inverted));
      }
      if(!words.length){
        await worker.setParameters({tessedit_pageseg_mode:'6'});
        const reduced=canvas(Math.round(ctx.canvas.width*.6)||1,Math.round(ctx.canvas.height*.6)||1);
        reduced.drawImage(ctx.canvas,0,0,reduced.canvas.width,reduced.canvas.height);
        words.push(...await scan(reduced));
        if(!words.length){
          await worker.setParameters({tessedit_pageseg_mode:'7'});
          words.push(...await scan(reduced));
        }
      }
    }
    return words;
  }finally{await worker.terminate();}
}

async function chooseMatches(words,signal,hints){
    const size=({bounds:[x,y,u,v],confidence})=>Math.sqrt(Math.max(u-x,v-y))*Math.min(u-x,v-y)*confidence;
    const matches=[];
    const seen=[];
    for(const word of words.sort((a,b)=>size(b)-size(a))){
      signal.throwIfAborted();
      const corrected=resolveText(word.text,hints);
      if(seen.some(w=>w.region===word.region&&w.text===word.text&&overlaps(w.bounds,word.bounds)))continue;
      seen.push(word);
      if(word.region)word.text=corrected;
      await new Promise(resolve=>setTimeout(resolve,0));
      const candidates=await compare(word.target,word);
      // A title may have custom tracking or overlap. Compare individual letters
      // as well when the whole word is a weak match.
      const symbols=word.symbols?.filter(s=>/^[A-Z0-9]$/.test(s.text)&&s.bbox.x1-s.bbox.x0>10).slice(0,5);
      if(symbols?.length>=3&&candidates[0]?.score<.74){
        const totals=new Map();
        for(const symbol of symbols){
          for(const c of await compare(word.target,symbol))
            totals.set(c.id,(totals.get(c.id)||0)+c.score);
        }
        for(const c of candidates)c.score=c.score*.35+.65*(totals.get(c.id)||0)/symbols.length;
        candidates.sort((a,b)=>b.score-a.score);
      }
      const score=candidates[0]?.score;
      if(!Number.isFinite(score))continue;
      const textReview=(word.detail&&score<.56)||!!word.uncertain||word.confidence<70||word.text.length===1;
      const fontReview=(score<.96&&score-candidates[1]?.score<.025)||score<(word.text.length<=2 ? .6 : .48)||!/[a-z0-9\p{Script=Han}]/iu.test(word.text);
      const secondary=!usableRegion({text:word.text,confidence:1,prob:1});
      const review=textReview||fontReview||secondary;
      if(!word.region&&score<.28)continue;
      const rank=size(word)*Math.max(.18,score)**2*(word.text.length<3 ? .6 : 1)*(secondary ? .1 : 1);
      const sample=cropPreview(word);
      // Compare typography across engines separately from region area and OCR confidence.
      const margin=Math.min(.15,score-(candidates[1]?.score??score));
      matches.push({quality:score+margin,bounds:word.bounds,text:word.text,ids:candidates.slice(0,3).map(c=>c.id),rank,score,review,textReview,fontReview,sample});
    }
    for(const match of matches){
      const best=matches.reduce((winner,other)=>
        other.text===match.text&&overlaps(match.bounds,other.bounds)&&other.quality>winner.quality?other:winner,match);
      if(best!==match){
        match.ids=best.ids;
        match.score=best.score;
        match.fontReview=best.fontReview;
        match.review=match.textReview||best.fontReview||!usableRegion({text:match.text,confidence:1,prob:1});
      }
    }
    const distinct=[];
    for(const m of matches.sort((a,b)=>Number(a.review)-Number(b.review)||b.rank-a.rank)){
      if(!distinct.some(d=>overlaps(m.bounds,d.bounds)))distinct.push(m);
    }
    if(!distinct.length)return null;
    return {...distinct[0],alternatives:distinct.slice(1)};

}

function overlaps([a,b,c,d],[x,y,u,v]){
  const shared=Math.max(0,Math.min(c,u)-Math.max(a,x))*Math.max(0,Math.min(d,v)-Math.max(b,y));
  return shared>.61*Math.min((c-a)*(d-b),(u-x)*(v-y));
}
const compact=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
// Restore spaces and minor OCR errors only when the lettering supports the metadata.
export function resolveText(text,hints){
  const a=compact(text);
  if(a.length<4)return text;
  for(const hint of hints){
    if(!hint||hint.length>36)continue;
    const b=compact(hint);
    const limit=Math.min(2,Math.floor(Math.min(a.length,b.length)*.2));
    if(b.length>=5&&a.startsWith(b)&&/^[0-9i]{1,4}$/.test(a.slice(b.length))&&hints[1]&&/^\d+$/.test(hints[1])&&a.slice(b.length).replaceAll('i','1')===hints[1])return text.slice(0,b.length)+hints[1];
    if(a.length!==b.length&&Math.min(a.length,b.length)<7)continue;
    if(Math.abs(a.length-b.length)>limit||a.length<5&&a!==b)continue;
    let row=Array.from({length:b.length+1},(_,i)=>i);
    for(let i=0;i<a.length;i++){
      const next=[i+1];
      for(let j=0;j<b.length;j++)next.push(Math.min(row[j+1]+1,next[j]+1,row[j]+Number(a[i]!==b[j])));
      row=next;
    }
    if(row[b.length]<=limit){
      if(text===text.toUpperCase())return hint.toUpperCase();
      if(text===text.toLowerCase())return hint.toLowerCase();
      return hint;
    }
  }
  return text;
}

function cropPreview({target,bbox:{x0,y0,x1,y1}}){
  const w=x1-x0,h=y1-y0,k=Math.min(2,384/w,92/h);
  const preview=canvas(Math.ceil(w*k),Math.ceil(h*k));
  preview.drawImage(target.canvas,x0,y0,w,h,0,0,preview.canvas.width,preview.canvas.height);
  return preview.canvas.toDataURL('image/jpeg',.86);
}
