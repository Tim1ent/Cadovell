import {useMobileAccounts} from './useMobileAccounts.js';
const mobile=import.meta.env.MODE==='mobile';
import {useEffect,useRef,useState} from 'react';
import {PROVIDER_NAMES} from './cloud-music.js';
import './web-accounts.css';

const local=import.meta.env.MODE!=='mobile' && ['localhost','127.0.0.1','[::1]'].includes(location.hostname) && !!crypto.randomUUID;
const client=local?crypto.randomUUID():null;

export function likedPlaylist(lists) {
  return lists.find(list=>list.id==='likes') ||
    lists.find(list=>!list.saved && /^(?:.*喜欢的音乐|我喜欢(?:的(?:歌曲|音乐)?)?|红心歌单|我的最爱)$/.test(list.name.trim()));
}

async function request(provider,action,params={}) {
  const response=await fetch('/api/web-music',{
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({client,provider,action,...params}),
    keepalive:action==='disconnect',
  });
  const result=await response.json().catch(()=>null);
  if(!response.ok || !result) throw Error(result?.error || '本机连接不可用，请检查 Cadovell 服务。');
  return result;
}

export const useWebAccounts=mobile
  ? (_,onLost,onError,onSongs)=>useMobileAccounts(onLost,onError,onSongs,likedPlaylist)
  : useDesktopAccounts;
function useDesktopAccounts(onClock,onLost,onError,onSongs) {
  const [accounts,setAccounts]=useState({});
  const current=useRef({});
  const callbacks=useRef({});
  const imports=useRef({});
  const clockProvider=useRef(null);
  callbacks.current={onClock,onLost,onError,onSongs};
  function update(provider,data) {
    const next={...current.current,[provider]:{...current.current[provider],...data}};
    current.current=next;
    setAccounts(next);
  }
  async function importLibrary(provider, token, revision, lists) {
    const job={token,revision};
    imports.current[provider]=job;
    const currentJob=()=>imports.current[provider]===job && current.current[provider]?.token===token;
    const favorite=likedPlaylist(lists);
    if (!favorite) {
      update(provider,{importProgress:{state:'missing'}});
      return;
    }
    update(provider,{importProgress:{state:'loading'}});
    try {
      const {songs}=await request(provider,'songs',{id:favorite.id,firstFavorites:true});
      if (!currentJob()) return;
      const first=songs.slice(0,20);
      callbacks.current.onSongs(provider,favorite,first);
      update(provider,{importProgress:{state:'ready',count:first.length}});
    } catch {
      if (currentJob()) update(provider,{importProgress:{state:'failed'}});
    }
  }
  async function run(provider,action,params) {
    const state=current.current[provider];
    if(action==='disconnect'){
      if(clockProvider.current===provider)clockProvider.current=null;
      delete imports.current[provider];
      update(provider,{phase:'closed',lists:[],token:null,clock:null,qr:null,error:''});
      onLost(provider);
      return request(provider,action).catch(e=>onError(e.message));
    }
    const token=action==='login'?{}:state?.token;
    if(action==='login') update(provider,{phase:'starting',token,error:'',lists:[],qr:null,syncState:null});
    try {
      const result=await request(provider,action,params);
      if(current.current[provider]?.token!==token) return;
      if(result.phase==='closed'){
        if(clockProvider.current===provider)clockProvider.current=null;
        delete imports.current[provider];
        update(provider,{phase:'closed',lists:[],token:null,clock:null,qr:null,error:'平台连接已结束，请重新扫码。'});
        callbacks.current.onLost(provider);
        return;
      }
      if(result.phase){
        if(result.phase==='waiting' && state?.phase==='connected') {
          delete imports.current[provider];
          callbacks.current.onLost(provider);
        }
        update(provider,result);
      }
      if (result.phase==='connected' && result.syncState==='ready' &&
        imports.current[provider]?.revision!==result.libraryRevision) {
        void importLibrary(provider,token,result.libraryRevision,result.lists);
      }
      if(result.clock){
        if(result.clock.playing)clockProvider.current=provider;
        else if(clockProvider.current===provider)clockProvider.current=null;
        callbacks.current.onClock(provider,result.clock);
      }
      if(result.stopped){
        if(clockProvider.current===provider)clockProvider.current=null;
        callbacks.current.onClock(provider,{id:result.stopped,stopped:true});
      }
      if(action==='stop' && clockProvider.current===provider)clockProvider.current=null;
      return result;
    } catch(error) {
      if(current.current[provider]?.token!==token)return;
      if(action==='login')update(provider,{phase:'closed',token:null,error:error.message});
      else if(action==='status')update(provider,{error:error.message});
      else throw error;
    }
  }
  useEffect(()=>{
    if(!local)return;
    const pending=new Set();
    const timer=setInterval(()=>{
      for(const [provider,state] of Object.entries(current.current)){
        if(!state.token || state.phase==='starting'||pending.has(provider)) continue;
        pending.add(provider);
        void run(provider,'status').finally(()=>pending.delete(provider));
      }
    },1000);
    let clockPending=false;
    const clockTimer=setInterval(()=>{
      const provider=clockProvider.current;
      if(!provider || clockPending || document.visibilityState==='hidden')return;
      clockPending=true;
      void run(provider,'clock').catch(()=>{}).finally(()=>{clockPending=false;});
    },160);
    const release=()=>{
      imports.current={};
      for(const [provider,state] of Object.entries(current.current)){
        if(state.token) void request(provider,'disconnect').catch(()=>{});
      }
    };
    window.addEventListener('pagehide',release);
    return ()=>{clearInterval(timer);clearInterval(clockTimer);window.removeEventListener('pagehide',release);release();};
  },[]);
  return {accounts,run,local};
}

function BrowserLibrary({provider,state,run,onSelect}) {
  const [list,setList]=useState(null);
  const [songs,setSongs]=useState(null);
  const [search,setSearch]=useState('');
  const [error,setError]=useState('');
  const [refreshing,setRefreshing]=useState(false);
  const [limit,setLimit]=useState(60);
  const active=state?.token;
  const ready=state?.phase==='connected';
  const name=PROVIDER_NAMES[provider];
  const progress=state?.importProgress;
  useEffect(()=>{if(!ready){setList(null);setSongs(null);setError('');}},[ready]);
  async function command(action,item,params) {
    setError('');
    if(action==='refresh-qr')setRefreshing(true);
    try{
      if(item){setList(item);setSongs(null);setSearch('');setLimit(60);}
      const result=await run(provider,action,item?{id:item.id}:params);
      if(item && result?.songs)setSongs(result.songs);
    }catch(e){setError(e.message);setList(null);}
    finally {if(action==='refresh-qr')setRefreshing(false);}
  }
  const matches=songs?.filter(s=>(s.title+' '+s.artist).toLowerCase().includes(search.trim().toLowerCase()));
  return <div className="web-library">
    <div className="web-library-title">
      <strong>{name}</strong>
      {!active?<button onClick={()=>command('login')} aria-label={name+(mobile?'登录':'扫码登录')}>{mobile?'登录':'扫码登录'}</button>:<>
        {ready&&!list&&<button onClick={()=>command('sync')}>重新同步</button>}
        <button onClick={()=>command('disconnect')}>{ready?'断开':'取消'}</button>
      </>}
    </div>
    {active&&!ready&&<p role="status">{{
      starting:'正在获取二维码…',
      waiting:state.qr?'请用'+name+'或平台指定的 App 扫码确认。':'请刷新二维码后重新扫码。',
      syncing:'已登录，正在读取歌单和收藏…',
    }[state.phase]}</p>}
    {active&&(state.phase==='waiting'||refreshing)&&<div className="web-library-qr" aria-busy={refreshing}>
      {state.qr&&!refreshing&&<img alt={name+'登录二维码'} src={state.qr}/>}
      <button type="button" disabled={refreshing} onClick={()=>command('refresh-qr')}>
        {refreshing?'正在刷新…':'刷新二维码'}
      </button>
    </div>}
    {(error||state?.error)&&<p role="alert">{error||state.error}</p>}
    {ready&&!list&&state.syncState==='empty'&&<p role="status">已登录，未读到歌单。可在平台窗口打开个人音乐页后重新同步。</p>}
    {ready&&!list&&progress&&<p role="status">
      {{loading:'正在导入「我喜欢」的前 20 首…',
        ready:`iPod 已从「我喜欢」导入 ${progress.count} 首。`,
        missing:'平台未显示「我喜欢」。仍可打开其他歌单选歌。',
        failed:'未能读取「我喜欢」，可点重新同步。'}[progress.state]}
    </p>}
    {ready&&!list&&state.syncState==='failed'&&state.lists?.length>0&&<p>当前显示上次同步的歌单。</p>}
    {ready&&!list&&state.lists?.length>0&&<div className="netease-playlists">
      {state.lists.map(item=><button key={item.id} onClick={()=>command('songs',item)}>
        <span><strong>{item.name}</strong></span>
        <small>{item.saved?'收藏':'创建'}{item.count!=null?' · '+item.count+' 首':''}</small>
      </button>)}
    </div>}
    {ready&&list&&<>
      <div className="web-library-title">
        <button onClick={()=>{setList(null);setSongs(null);}} disabled={!songs}>‹ 歌单</button>
        <strong>{list.name}</strong>
        <small>{songs?songs.length+' 首':'读取中…'}</small>
      </div>
      {songs&&<>
        <label className="netease-search"><input type="search" placeholder="搜索歌名或歌手" value={search} onChange={e=>{setSearch(e.target.value);setLimit(60);}}/></label>
        <div className="netease-song-list">
          {matches.slice(0,limit).map(song=><button key={song.remoteId} onClick={()=>onSelect(songs,song)}>
            <span><strong>{song.title}</strong><small>{song.artist}</small></span><small>播放</small>
          </button>)}
          {limit<matches.length&&<button onClick={()=>setLimit(n=>n+60)}>显示更多</button>}
          {!matches.length&&<p>{songs.length?'没有匹配的歌曲':'这个歌单是空的'}</p>}
        </div>
      </>}
    </>}
  </div>;
}

export function WebAccounts({connection,onSelect}) {
  const providers=Object.keys(PROVIDER_NAMES).filter(p=>connection?.local||connection?.accounts[p]?.available);
  if(!providers.length)return null;
  return <section className="netease-account web-accounts">
    <strong>平台账号</strong>
    {providers.map(provider=><BrowserLibrary key={provider} provider={provider} state={connection.accounts[provider]} run={connection.run} onSelect={onSelect}/>)}
    <p className="netease-description">{mobile?'登录后自动同步歌单和喜欢的前 20 首':'扫码确认后自动同步歌单。'}</p>
  </section>;
}
