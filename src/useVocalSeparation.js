import {useEffect,useRef,useState} from 'react';
import {trackAudioKey} from './stem-playback.js';
import {retryRequest} from './request-retry.js';

async function separationRequest(url, options = {}) {
  return retryRequest(async () => {
    const readOnly = !options.method || options.method === 'GET';
    const response = await fetch(url, options).catch(error => {
      error.retryable = readOnly;
      throw error;
    });
    const value = await response.json().catch(() => null);
    if (!response.ok || !value) {
      const error = new Error(value?.error || '分离服务暂时没有响应。');
      error.retryable = value?.retryable === true || readOnly && response.status >= 500;
      throw error;
    }
    return value;
  }, { signal: options.signal });
}

export function useVocalSeparation(getPlayingSource){
  const [serviceError,setServiceError]=useState('');
  const [availability,setAvailability]=useState(null);
  const [state,setState]=useState({stage:'idle'});
  const [results,setResults]=useState({});
  const current=useRef(null);
  const preview=useRef(null);
  function stopPreview(){preview.current?.pause();preview.current=null;}
  function cancel(){current.current?.abort();current.current=null;setState({stage:'idle'});}
  useEffect(()=>()=>{current.current?.abort();stopPreview();},[]);
  async function check(){
    try{
      const value=await separationRequest('/api/vocal-separation/status',{cache:'no-store',signal:AbortSignal.timeout(8000)});
      const error=value.available?'':'未找到本机分离组件：'+(value.missing?.join('、')||'UVR5');
      setServiceError(error);setAvailability(!!value.available);return error;
    }catch{const error='无法连接本机分离服务，请从托盘退出后重启客户端';setServiceError(error);setAvailability(false);return error;}
  }
  async function start(track,{useCache=true,source}={}){
    if(current.current)return;
    const controller=new AbortController();current.current=controller;
    stopPreview();
    const {signal}=controller;
    let endpoint;
    const abortJob=()=>{if(endpoint)fetch(endpoint,{method:'DELETE',keepalive:true}).catch(()=>{});};
    signal.addEventListener('abort',abortJob,{once:true});
    setState({stage:'preparing',trackId:track.id,title:track.title});
    try{
      let body,headers;
      const remote=track.provider&&!track.boundLocal;
      const src=remote?(source||getPlayingSource?.(track)):track.src;
      // A cached master is already readable by the native worker. For temporary
      // playback URLs reuse the actual full source before trying a new lookup.
      let blob;
      if(src && (!remote || !new URL(src,location.href).pathname.startsWith('/api/music/cache/'))){
        try{
          const response=await fetch(src,{signal});
          if(response.status===200 && !/text\/|json/i.test(response.headers.get('content-type')||''))blob=await response.blob();
        }catch{signal.throwIfAborted();}
      }
      if(remote&&!blob?.size){
        headers={'content-type':'application/json'};
        body=JSON.stringify({remote:{provider:track.provider,remoteId:track.remoteId},useCache});
      }else{
        if(!blob?.size)throw Error('无法读取这首歌，请重新导入本地文件。');
        if(blob.size>100000000)throw Error('请选择100MB以内的音频。');
        body=new FormData();body.append('audio',blob,'audio');body.append('useCache',String(useCache));
      }
      const value=await separationRequest('/api/vocal-separation/jobs',{method:'POST',headers,body,signal});
      endpoint=`/api/vocal-separation/jobs/${value.id}`;
      if(signal.aborted){abortJob();return;}
      for(;;){
        const job=await separationRequest(endpoint,{signal,cache:'no-store'});
        if(job.stage==='ready'){
          setResults(previous=>Object.fromEntries([...Object.entries(previous).filter(([id])=>id!==track.id).slice(-7),[track.id,{...job.result,sourceKey:trackAudioKey(track)}]]));
          setState({stage:'ready',trackId:track.id});return;
        }
        if(['error','cancelled'].includes(job.stage))throw Error(job.error||'分离已取消。');
        setState({...job,trackId:track.id,title:track.title});
        await new Promise((resolve,reject)=>{
          const onAbort=()=>{clearTimeout(timer);reject(new DOMException('Cancelled','AbortError'));};
          const timer=setTimeout(()=>{signal.removeEventListener('abort',onAbort);resolve();},job.stage==="separating"?400:160);
          signal.addEventListener('abort',onAbort,{once:true});
        });
      }
    }catch(error){if(!signal.aborted)setState({stage:'error',trackId:track.id,error:error.message||'分离失败，请重试。'});}
    finally{signal.removeEventListener('abort',abortJob);if(signal.aborted)abortJob();if(current.current===controller)current.current=null;}
  }
  const invalidate=id=>setResults(previous=>Object.fromEntries(Object.entries(previous).filter(([key])=>key!==id)));
  return {availability,serviceError,check,state,results,start,cancel,preview,stopPreview,invalidate,busy:!['idle','ready','error'].includes(state.stage)};
}
