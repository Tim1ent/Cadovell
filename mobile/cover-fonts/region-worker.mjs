import * as ort from './ort.wasm.min.mjs';
ort.env.wasm.numThreads=1;
ort.env.wasm.wasmPaths=new URL('./',self.location.href).href;
const load=name=>ort.InferenceSession.create(new URL('ch_PP-OCRv4_'+name+'_infer.onnx',location.href).href,{executionProviders:['wasm']});
function tensor(canvas,det){
  const {width:w,height:h}=canvas,n=w*h;
  const pixels=canvas.getContext('2d').getImageData(0,0,w,h).data;
  const data=new Float32Array(n*3);
  for(let c=0;c<3;c++){
    const mean=det?[.485,.456,.406][c]:.5,sd=det?[.229,.224,.225][c]:.5;
    for(let j=0;j<n;j++)data[c*n+j]=(pixels[j*4+2-c]/255-mean)/sd;
  }
  return new ort.Tensor('float32',data,[1,3,h,w]);
}
async function run(session,canvas,det){
  const feeds={[session.inputNames[0]]:tensor(canvas,det)};
  return (await session.run(feeds))[session.outputNames[0]];
}
// Connected islands of high text probability in the DB detection map.
function regions(map,width,height){
  const queue=new Uint32Array(map.length),boxes=[];
  for(let start=0;start<map.length;start++){
    if(map[start]<.25)continue;
    let l=width,r=0,t=height,b=0,total=map[start],end=1;
    queue[0]=start;map[start]=0;
    for(let i=0;i<end;i++){
      const p=queue[i],x=p%width,y=Math.floor(p/width);
      l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        const k=p+dy*width+dx;
        if(x+dx>=0&&x+dx<width&&map[k]>=.25){
          total+=map[k];queue[end++]=k;map[k]=0;
        }
      }
    }
    const w=r-l+1,h=b-t+1,prob=total/end;
    if(end<14||prob<.43||Math.min(w,h)<3)continue;
    const pad=Math.ceil(.43*Math.min(w,h));
    const x=Math.max(0,l-pad),y=Math.max(0,t-pad);
    const box={x,y,w:Math.min(width,r+pad+1)-x,h:Math.min(height,b+pad+1)-y,prob};
    boxes.push(box);
  }
  return boxes.sort((a,b)=>b.prob*b.w*b.h-a.prob*a.w*a.h);
}
async function recognize(session,keys,canvas,box,turn,enhance=false){
  const {x,y,w,h}=box,ratio=turn?h/w:w/h;
  const width=Math.min(960,Math.max(16,Math.ceil(48*ratio)));
  const crop=new OffscreenCanvas(Math.max(96,width),48),ctx=crop.getContext('2d');
  ctx.fillStyle='#808080';ctx.fillRect(0,0,crop.width,48);
  ctx.translate(width/2,24);ctx.rotate(turn*Math.PI/2);
  const a=turn?48:width,b=turn?width:48;
  ctx.drawImage(canvas,x,y,w,h,-a/2,-b/2,a,b);
  if(enhance){
    const pixels=ctx.getImageData(0,0,width,48),p=pixels.data;
    // Stretch the most informative channel, including equal-luminance type.
    const ranges=[0,1,2].map(c=>{
      const histogram=new Uint32Array(256);
      for(let i=c;i<p.length;i+=4)histogram[p[i]]++;
      let lo=0,hi=255,left=width,right=width;
      while(lo<255&&(left-=histogram[lo])>0)lo++;
      while(hi>0&&(right-=histogram[hi])>0)hi--;
      return {c,lo,span:hi-lo};
    });
    const {c,lo,span}=ranges.sort((a,b)=>b.span-a.span)[0];
    if(span>5){
      const invert=p[c]<lo+span/2;
      for(let i=0;i<p.length;i+=4){
        const v=(p[i+c]-lo)*255/span;
        p[i]=p[i+1]=p[i+2]=invert?255-v:v;
      }
      ctx.putImageData(pixels,0,0);
    }
  }
  const {data,dims}=await run(session,crop,false);
  let last=-1,sum=0,n=0,text='';
  for(let i=0;i<data.length;i+=dims[2]){
    let arg=0;
    for(let j=1;j<dims[2];j++)if(data[i+j]>data[i+arg])arg=j;
    if(arg&&last!==arg){text+=keys[arg]||'';sum+=data[i+arg];n++;}
    last=arg;
  }
  return {...box,turn,text:text.trim(),confidence:sum/(n||1)};
}
self.onmessage=async({data:image})=>{
  try{
    const detector=await load('det');
    const ratio=832/Math.max(image.width,image.height);
    const dim=n=>Math.max(32,Math.round(n*ratio/32)*32);
    const canvas=new OffscreenCanvas(dim(image.width),dim(image.height));
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);

    const map=await run(detector,canvas,true);
    const boxes=regions(map.data,canvas.width,canvas.height).map(b=>({...b,whole:true}));
    // Overlapping crops give small print a second pass without clipping the main title.
    const width=canvas.width,height=canvas.height;
    const source=new OffscreenCanvas(width*2,height*2);
    source.getContext('2d').drawImage(image,0,0,width*2,height*2);
    image.close();
    const tile=new OffscreenCanvas(width,height),ctx=tile.getContext('2d');
    for(const x of [0,.4])for(const y of [0,.4]){
      ctx.drawImage(source,x*width*2,y*height*2,width*1.2,height*1.2,0,0,width,height);
      const local=await run(detector,tile,true);
      for(const b of regions(local.data,width,height)){
        const margin=Math.max(5,Math.min(b.w,b.h)*.25);
        if((x&&b.x<margin)||(y&&b.y<margin)||(!x&&b.x+b.w>width-margin)||(!y&&b.y+b.h>height-margin))continue;
        const a={x:x*width+b.x*.6,y:y*height+b.y*.6,w:b.w*.6,h:b.h*.6,prob:b.prob};
        if(!boxes.some(t=>{
          const shared=Math.max(0,Math.min(t.x+t.w,a.x+a.w)-Math.max(t.x,a.x))*Math.max(0,Math.min(t.y+t.h,a.y+a.h)-Math.max(t.y,a.y));
          return shared>.65*Math.max(t.w*t.h,a.w*a.h);
        }))boxes.push(a);
      }
    }
    await detector.release();
    const results=[];
    if(boxes.length){
      const [rec,dict]=await Promise.all([load('rec'),fetch('./ppocr_keys_v1.txt').then(r=>r.text())]);
      const keys=['',...dict.trimEnd().split(/\r?\n/),' '];
      for(const raw of boxes){
        const box={...raw,x:Math.round(raw.x*2),y:Math.round(raw.y*2),w:Math.round(raw.w*2),h:Math.round(raw.h*2)};
        const turns=box.h>box.w*1.45?[1,-1]:[0];
        const candidates=[];
        for(const turn of turns){
          const first=raw.whole?{...await recognize(rec,keys,canvas,raw,turn),...box}:await recognize(rec,keys,source,box,turn);
          candidates.push(first);
          if(first.confidence<(raw.whole ? .56 : .83)||!first.text)candidates.push(await recognize(rec,keys,source,box,turn,true));
        }
        const best=candidates.sort((a,b)=>b.confidence-a.confidence)[0];
        results.push({...best, ...raw});
      }
      await rec.release();
    }
    postMessage({results,width,height});
  }catch(e){postMessage({error:String(e.message)})}
};
