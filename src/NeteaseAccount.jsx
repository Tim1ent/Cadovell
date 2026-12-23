import { useEffect, useRef, useState } from 'react';
import { ArrowClockwise, CaretLeft, CaretRight, Browser, SignOut, Plus, Check, Play, Stop, MagnifyingGlass, X } from '@phosphor-icons/react';
import { neteaseRequest } from './netease-account.js';
import { useNeteasePlaylistSearch } from './useNeteasePlaylistSearch.js';
import './netease-account.css';
const LOGIN_COPY={opening:'正在打开网易云官网…',waiting:'请在网易云官网选择手机号或网易邮箱登录',verifying:'正在确认官网登录状态…',expired:'登录窗口已超时，可以重新打开',cancelled:'已取消登录',authorized:'已连接网易云，正在同步歌单'};
export function NeteaseAccount({connection,onImport,onAccountChange,onOfficialPlay,importDraft=[],openImportDraft,importedSongs=[]}) {
  const {account,error:connectionError,refresh,setAccount}=connection;
  const [error,setError]=useState(''),[busy,setBusy]=useState(false),[playlist,setPlaylist]=useState(null),[listBusy,setListBusy]=useState(false);
  const [query, setQuery] = useState('');
  const [searchPage, setSearchPage] = useState(0);
  const songList = useRef(null), searchInput = useRef(null);
  const mounted=useRef(false),request=useRef(null),listRequest=useRef(null),wasLoggedIn=useRef(!!account?.loggedIn);
  const loginState=account?.browserLogin,connecting=['opening','waiting','verifying'].includes(loginState?.stage);
  const h5=account?.flow==='h5';
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;request.current?.abort();listRequest.current?.abort();};},[]);
  async function login(){
    request.current?.abort();const controller=new AbortController();request.current=controller;
    setBusy(true);setError('');
    try{
      const route=h5?'web/start':connecting?`browser/${loginState.id}/focus`:'browser';
      const data=await neteaseRequest(route,{},AbortSignal.any([controller.signal,AbortSignal.timeout(25000)]));
      if(controller.signal.aborted)return;
      if(h5)window.location.assign(data.authorizationUrl);
      else setAccount(v=>({...v,browserLogin:data}));
    }
    catch(e){if(!controller.signal.aborted)setError(e.message);}
    finally{if(request.current===controller && mounted.current)setBusy(false);}
  }
  useEffect(()=>{
    if(account?.loggedIn&&!wasLoggedIn.current)onAccountChange();
    if(!account?.loggedIn&&wasLoggedIn.current) closePlaylist();
    wasLoggedIn.current=!!account?.loggedIn;
  },[account?.loggedIn]);
  async function cancelLogin(){setBusy(true);setError('');try{await neteaseRequest(`browser/${loginState.id}`,undefined,undefined,'DELETE');await refresh();}catch(e){if(mounted.current)setError(e.message);}finally{if(mounted.current)setBusy(false);}}
  async function action(route){
    setBusy(true);setError('');
    try{const data=await neteaseRequest(route,{});if(!mounted.current)return;setAccount(data);if(route==='logout'){closePlaylist();onAccountChange(true);}else await refresh();}
    catch(e){if(mounted.current)setError(e.message);}
    finally{if(mounted.current)setBusy(false);}
  }
  async function officialPlayback(song, offset){
    setBusy(true);setError('');
    try{
      const body=song?{playlistId:playlist.id,offset,remoteId:song.remoteId}:{};
      const data=await neteaseRequest(song?'official/play':'official/stop',body);
      setAccount(current=>current?.official?{...current,officialSong:data.song}:current);
      if(song)onOfficialPlay?.();
    }catch(e){if(mounted.current)setError(e.message);}
    finally{if(mounted.current)setBusy(false);}
  }
  async function openPlaylist(id,offset=0){
    listRequest.current?.abort();const controller=new AbortController();listRequest.current=controller;
    setListBusy(true);setError('');
    try{
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(25000)]);
      const data=await neteaseRequest(`playlists/${id}?offset=${offset}`,undefined,signal);
      if(!controller.signal.aborted){
        setPlaylist(data);
        if(songList.current) songList.current.scrollTop = 0;
      }
    }
    catch(e){if(!controller.signal.aborted)setError(e.message);}
    finally{if(listRequest.current===controller&&mounted.current)setListBusy(false);}
  }
  function closePlaylist() {
    listRequest.current?.abort();
    setListBusy(false);
    setPlaylist(null);
    setQuery('');
    setSearchPage(0);
  }
  function changeSearch(value) {
    setQuery(value);
    setSearchPage(0);
    if (songList.current) songList.current.scrollTop = 0;
  }
  const library=account?.library,sync=account?.sync;
  const search = useNeteasePlaylistSearch(account?.loggedIn ? playlist : null, library?.updatedAt, query);
  const pageSize=playlist?.pageSize||100;
  const total = search.searching ? search.matches.length : playlist?.total ?? 0;
  const offset = search.searching ? Math.min(searchPage, Math.max(0, Math.ceil(total / pageSize) - 1)) * pageSize : playlist?.offset ?? 0;
  const rows = search.searching
    ? search.matches.slice(offset, offset + pageSize)
    : playlist?.songs.map(song => ({song, offset})) ?? [];
  function changePage(direction) {
    if (search.searching) {
      setSearchPage(offset / pageSize + direction);
      if (songList.current) songList.current.scrollTop = 0;
    } else void openPlaylist(playlist.id, offset + direction * pageSize);
  }
  return <section className="netease-account" aria-label="网易云账号与歌单">
    <div className="section-label"><span>网易云音乐</span><span>{account?.official?'官方授权已连接':account?.loggedIn?'账号已连接':account?.available===false?'公开歌单免登录':'连接你的音乐'}</span></div>
    {account?.available===false?<p className="netease-description">在网易云打开公开歌单，选择「分享 → 复制链接」，粘贴到下方。分享链接不含会员播放权限。</p>:!account?.loggedIn?<>
      <p className="netease-description">{h5?'在网易云官方页面授权后，返回这里查看你的歌单。':'使用手机号或网易邮箱登录，自动同步创建与收藏的歌单。'}</p>
      <button className="import-button" onClick={login} disabled={busy||account?.available!==true}><Browser size={18}/><span>{busy?'连接中…':connecting?'返回网易云登录窗口':'直接登录网易云'}</span></button>
      {loginState&&<div className="netease-login-state"><p role="status">{loginState.message||LOGIN_COPY[loginState.stage]||'登录未完成，请重新打开窗口。'}</p>{connecting&&<button onClick={cancelLogin} disabled={busy}>取消登录</button>}</div>}
      {!h5&&<p className="panel-footnote">会在这台电脑打开独立的官网窗口。完成后自动连接；账号凭证保存在本机。</p>}
    </>:<>
      <div className="netease-profile"><div>{account.profile.avatar&&<img src={account.profile.avatar} alt="" referrerPolicy="no-referrer"/>}<span><strong>{account.profile.nickname}</strong><small>{account.membership.label}</small></span></div><button aria-label="退出网易云账号" title="退出账号" onClick={()=>action('logout')} disabled={busy}><SignOut size={17}/></button></div>
      <div className="netease-sync"><span role="status">{sync?.stage==='syncing'?`正在同步 ${sync.completed} / ${sync.total||'…'} 个歌单`:library?`${library.playlists.length} 个歌单${library.totalSongs===undefined?'':` · ${library.totalSongs} 首歌曲`}`:sync?.stage==='error'?'歌单暂不可用':'正在准备歌单'}</span><button onClick={()=>action('sync')} disabled={busy||sync?.stage==='syncing'} aria-label="同步网易云歌单"><ArrowClockwise size={14}/></button></div>
      {account.officialSong&&<div className="netease-sync"><span role="status">本机播放 · {account.officialSong.title}</span><button disabled={busy} onClick={()=>officialPlayback()} aria-label="停止网易云本机播放"><Stop size={14}/></button></div>}
      {sync?.error&&<p className="netease-warning" role="status">{sync.error}</p>}
      {playlist?<div className="netease-library">
        <button className="netease-back" onClick={closePlaylist}><CaretLeft size={13}/>全部歌单</button>
        <div className="netease-playlist-title"><strong>{playlist.name}</strong><small>{playlist.total} 首{playlist.stale?' · 上次同步':''}</small></div>
        <div className="netease-search">
          <MagnifyingGlass size={15} aria-hidden="true"/>
          <input ref={searchInput} type="search" aria-label="搜索歌名或歌手" placeholder="搜索歌名或歌手" value={query} maxLength={160} onChange={event=>changeSearch(event.target.value)}/>
          {query&&<button type="button" aria-label="清空歌曲搜索" onClick={()=>{changeSearch('');searchInput.current?.focus();}}><X size={14} aria-hidden="true"/></button>}
        </div>
        {search.searching&&<div className="netease-search-status">
          <span role="status">{search.loading?'正在搜索完整歌单…':search.error||`找到 ${total} 首歌曲`}</span>
          {search.canRetry&&<button type="button" onClick={search.retrySearch}>重试</button>}
        </div>}
        <div ref={songList} className="netease-song-list" aria-label={playlist.name} aria-busy={listBusy||search.loading}>
          {rows.map(({song, offset: songOffset})=>{const imported=importedSongs.includes(song.id);return <div className="netease-song-row" key={song.id}>
            <button className="netease-song-play" onClick={()=>onImport(song)} aria-label={`导入 ${song.title} 到 iPod`}><span><strong>{song.title}</strong><small>{song.artist}</small></span></button>
            {account.officialPlayer&&song.officialPlayable&&<button className="netease-song-add" disabled={busy} aria-label={`网易云本机播放 ${song.title}`} title="通过网易云在本机播放" onClick={()=>officialPlayback(song, songOffset)}><Play size={15}/></button>}
            <button className="netease-song-add" aria-label={imported?`${song.title} 已导入 iPod`:`导入 iPod ${song.title}`} title={imported?'已导入 iPod':'直接导入 iPod'} onClick={()=>onImport(song)}>{imported?<Check size={15}/>:<Plus size={15}/>}</button>
          </div>;})}
          {search.searching
            ? !total&&!search.loading&&!search.error&&<p className="panel-footnote">未找到匹配的歌曲。</p>
            : !total&&<p className="panel-footnote">{playlist.stale?'歌单尚未读取成功，请重新同步。':'歌单里还没有歌曲。'}</p>}
        </div>
        {total>pageSize&&<div className="netease-pagination"><button disabled={listBusy||!offset} onClick={()=>changePage(-1)} aria-label="上一页歌曲"><CaretLeft size={14}/></button><span>{Math.floor(offset/pageSize)+1} / {Math.ceil(total/pageSize)}</span><button disabled={listBusy||offset+pageSize>=total} onClick={()=>changePage(1)} aria-label="下一页歌曲"><CaretRight size={14}/></button></div>}
      </div>:<div className="netease-playlists" aria-label="已同步的网易云歌单" aria-busy={listBusy}>{library?.playlists.map(p=><button key={p.id} disabled={listBusy} onClick={()=>openPlaylist(p.id)}>{p.cover?<img src={p.cover} alt="" referrerPolicy="no-referrer"/>:<span className="netease-cover"/>}<span><strong>{p.name}</strong><small>{p.trackCount} 首{p.stale?' · 待更新':p.owned?' · 创建':' · 收藏'}</small></span><CaretRight size={13}/></button>)}</div>}
      {importDraft.length>0&&<button className="import-draft-link" onClick={openImportDraft}>查看导入草稿 · {importDraft.length} 首</button>}
      {!playlist&&<p className="panel-footnote">打开时自动检查更新。登录不会改变当前播放。</p>}
    </>}
    {(error||connectionError)&&<p className="cloud-error" role="alert">{error||connectionError}</p>}
  </section>;
}
