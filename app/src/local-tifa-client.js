import { tifaInputText } from './tifa-text.js';
let statusPromise,statusAt=0;
export function localTifaAvailable(){
  if(!statusPromise||Date.now()-statusAt>5000){
    statusAt=Date.now();
    statusPromise=fetch('/api/local-alignment/status',{signal:AbortSignal.timeout(1500)}).then(async r=>r.ok&&(await r.json()).available===true).catch(()=>false);
  }
  return statusPromise;
}
export async function analyzeLocalTifa({blob,remote,words,signal,onProgress=()=>{},useCache=true}){
  signal?.throwIfAborted();
  let body,headers;
  const reference=words.map(w=>({text:tifaInputText(w.text),time:w.time,breakBefore:!!w.breakBefore}));
  if(remote){body=JSON.stringify({remote,words:reference,useCache});headers={'content-type':'application/json'};}
  else{body=new FormData();body.append('audio',blob,'audio.bin');body.append('reference',JSON.stringify({words:reference,useCache}));}
  const response=await fetch('/api/local-alignment/jobs',{method:'POST',headers,body,signal});
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.id) {
    const error = new Error(data?.error || '本机逐词服务暂时不可用。');
    error.status = response.status;
    if (data?.retryable === true) error.retryable = true;
    throw error;
  }
  const endpoint=`/api/local-alignment/jobs/${data.id}`;
  const cancel=()=>fetch(endpoint,{method:'DELETE',keepalive:true}).catch(()=>{});
  signal?.addEventListener('abort',cancel,{once:true});
  try{
    signal?.throwIfAborted();
    for(;;){
      const reply=await fetch(endpoint,{signal,cache:'no-store'}),state=await reply.json();
      if(!reply.ok)throw new Error(state.error||'本机任务读取失败。');
      if(state.stage==='ready')return {...state.result,words:state.result.words.map((word,i)=>({...word,text:words[i].text,spaceBefore:words[i].spaceBefore}))};
      if(state.stage==='error'||state.stage==='cancelled')throw new Error(state.error||'本机对齐已取消。');
      onProgress({stage:state.stage,progress:state.progress,engine:'tifa'});
      await new Promise((resolve,reject)=>{
        const abort=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);reject(new DOMException('Cancelled','AbortError'));};
        const timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},600);
        signal?.addEventListener('abort',abort,{once:true});
      });
    }
  }finally{signal?.removeEventListener('abort',cancel);if(signal?.aborted)cancel();}
}
