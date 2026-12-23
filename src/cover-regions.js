// Keep the detector off the playback thread and release its WASM heap on song changes.
async function findRegions(ctx,signal){
  const bitmap=await createImageBitmap(ctx.canvas);
  if(signal.aborted){bitmap.close();signal.throwIfAborted();}
  const workerURL='/cover-fonts/region-worker.mjs';
  const worker=new Worker(workerURL,{type:'module'});
  let abort;
  try{
    return await new Promise((resolve,reject)=>{
      abort=()=>reject(signal.reason);
      signal.addEventListener('abort',abort,{once:true});
      worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data);
      worker.onerror=event=>reject(Error(event.message));
      worker.postMessage(bitmap,[bitmap]);
    });
  }finally{
    signal.removeEventListener('abort',abort);
    worker.terminate();
  }
}

export function usableRegion({text,confidence,prob}){
  const compact=text.replace(/[^a-z0-9\p{Script=Han}]/giu,'');
  if(!compact||prob<.55||/^(?:parenta[li1]?|advisory|explicit(?:content)?|[a-z]{4,10}content|content|records|copyright|www)$/i.test(compact))return false;
  if(/(?:https?:|www\.|\.com\b)/i.test(text))return false;
  return confidence>=(compact.length===1 ? .94 : compact.length===2 ? .68 : .57);
}

// Estimate the ink boundary from the surrounding strip; the detector deliberately
// leaves a margin, which can otherwise make a bold face look too thin.
function tightBox(ctx){
  const {width:w,height:h}=ctx.canvas;
  const px=ctx.getImageData(0,0,w,h).data;
  const frame=[[],[],[]];
  for(let x=0;x<w;x++)for(const y of [0,h-1]){
    for(let k=0;k<3;k++)frame[k].push(px[4*(y*w+x)+k]);
  }
  const bg=frame.map(c=>c.sort((a,b)=>a-b)[w]);
  const cols=new Float32Array(w),rows=new Float32Array(h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=4*(y*w+x);
    const d=Math.max(Math.abs(px[i]-bg[0]),Math.abs(px[i+1]-bg[1]),Math.abs(px[i+2]-bg[2]));
    if(d>26){cols[x]+=d;rows[y]+=d;}
  }
  function limits(values){
    const min=Math.max(...values)*.09;
    let a=0,b=values.length;
    while(a<b&&values[a]<min)a++;
    while(b>a&&values[b-1]<min)b--;
    return b-a<values.length*.48?[0,values.length]:[a,b];
  }
  const [x0,x1]=limits(cols),[y0,y1]=limits(rows);
  return {x0,x1,y0,y1};
}

export async function regionWords(ctx,signal){
  const {width,height,results}=await findRegions(ctx,signal);
  const words=[];
  for(const box of results){
    if(!/[\p{L}\p{N}]/u.test(box.text)||box.prob<.45||box.confidence<.42)continue;
    const {x,y,w,h,turn}=box,sx=ctx.canvas.width/width,sy=ctx.canvas.height/height;
    const canvas=document.createElement('canvas');
    const scale=box.whole?1:2;
    canvas.width=Math.round((turn?h:w)*scale);canvas.height=Math.round((turn?w:h)*scale);
    const target=canvas.getContext('2d',{willReadFrequently:true});
    target.translate(canvas.width/2,canvas.height/2);
    target.rotate(turn*Math.PI/2);
    target.scale(scale,scale);
    target.drawImage(ctx.canvas,x*sx,y*sy,w*sx,h*sy,-w/2,-h/2,w,h);
    target.resetTransform();
    let pixels=target;
    if(!turn&&h*sy<52&&h*sy>=10){
      const native=document.createElement('canvas');
      const left=Math.floor(x*sx),top=Math.floor(y*sy);
      native.width=Math.ceil((x+w)*sx)-left;
      native.height=Math.ceil((y+h)*sy)-top;
      pixels=native.getContext('2d',{willReadFrequently:true});
      pixels.drawImage(ctx.canvas,-left,-top);
    }
    words.push({bounds:[x/width,y/height,(x+w)/width,(y+h)/height],target:pixels,text:box.text,bbox:tightBox(pixels),native:pixels!==target,detail:!box.whole,confidence:100*box.confidence,region:true,uncertain:!usableRegion(box)});
  }
  return words;
}
