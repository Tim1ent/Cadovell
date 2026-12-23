import { useEffect, useRef, useState } from 'react';
export async function neteaseRequest(route, body, signal, method) {
  const response = await fetch(`/api/netease/${route}`, {method:method||(body===undefined?'GET':'POST'),cache:'no-store',headers:body===undefined?{}:{'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:signal || AbortSignal.timeout(25000)});
  if (route === 'status' && [403, 404].includes(response.status)) {
    return {available:false,loggedIn:false};
  }
  let data;try{data=await response.json();}catch{throw Error('账号功能需要在这台电脑的 Cadovell 本机服务中使用。');}
  if(!response.ok)throw Error(data.error || '网易云连接失败，请重试。');
  return data;
}
export function useNeteaseAccount(active = true) {
  const [account,setAccount]=useState(null),[error,setError]=useState('');
  const alive=useRef(false),pending=useRef(null);
  async function refresh() {
    if(pending.current)return pending.current.promise;
    const controller=new AbortController();
    const promise=neteaseRequest('status',undefined,AbortSignal.any([controller.signal,AbortSignal.timeout(25000)])).then(data=>{if(alive.current){setAccount(data);setError(data.error||'');}return data;}).catch(e=>{if(alive.current&&!controller.signal.aborted)setError(e.message);}).finally(()=>{if(pending.current?.promise===promise)pending.current=null;});
    pending.current={promise,controller};return promise;
  }
  useEffect(()=>{
    alive.current=true;
    if (active) refresh();
    const timer=setInterval(()=>{if(active && document.visibilityState==='visible')refresh();},60000);
    const visible=()=>{if(active && document.visibilityState==='visible')refresh();};
    document.addEventListener('visibilitychange',visible);
    return()=>{alive.current=false;clearInterval(timer);pending.current?.controller.abort();pending.current=null;document.removeEventListener('visibilitychange',visible);};
  },[active]);
  useEffect(()=>{
    if(account?.sync?.stage!=='syncing'&&!['opening','waiting','verifying'].includes(account?.browserLogin?.stage))return;
    const timer=setInterval(refresh,1500);return()=>clearInterval(timer);
  },[account?.sync?.stage,account?.browserLogin?.stage]);
  return {account,error,refresh,setAccount};
}
