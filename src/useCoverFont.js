import {useEffect,useState} from 'react';
const cache=new Map();

export function useCoverFont(src,artist,album){
  const cover=src && src!=='/assets/blue-hour.webp'?src:null;
  const key=JSON.stringify([cover,artist,album]);
  const [result,setResult]=useState(null);
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    if(!cover||cache.has(key))return;
    const controller=new AbortController();
    const timer=setTimeout(async()=>{
      const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(60000)]);
      try{
        const {detectCoverFont}=await import('./cover-match.js');
        signal.throwIfAborted();
        const match=await detectCoverFont(cover,signal,[artist,album]);
        signal.throwIfAborted();
        const entry={key,cover,match,status:match?'ready':'empty'};
        if(cache.size>=48)cache.delete(cache.keys().next().value);
        cache.set(key,entry);
        setResult(entry);
      }catch{
        if(!controller.signal.aborted)setResult({key,cover,status:'error'});
      }
    },650);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[key,cover,artist,album,attempt]);
  if(!cover)return null;
  return cache.get(key) || (result?.key===key?{...result,retry:()=>{setResult(null);retry(i=>i+1);}}:{status:'loading',key,cover});
}
