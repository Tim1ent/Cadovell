import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Link, Plus, SpinnerGap, MagnifyingGlass, Play, QrCode } from "@phosphor-icons/react";
import {
  readSharedMusic,
  PROVIDER_NAMES,
  storedRemoteTrack,
} from "./cloud-music.js";

const profileKey = 'cadovell:public-netease-profile';
function savedProfile() {
  try {
    const id = localStorage.getItem(profileKey);
    return /^[0-9]{1,16}$/.test(id) ? id : null;
  } catch { return null; }
}
export function CloudImport({ onImport, active = true, onPlaylist, songs = [], onPlaySong }) {
  const [profile, setProfile] = useState(null);
  const scanInput = useRef(null);
  const [readingCode, setReadingCode] = useState(false);
  const [listLimit, setListLimit] = useState(40);
  const [profileId, setProfileId] = useState(savedProfile);
  const [link, setLink] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const pending = useRef(null);
  const latestImport = useRef(onPlaylist);
  latestImport.current = onPlaylist;
  const [summary, setSummary] = useState('');
  const [retrying, setRetrying] = useState(false);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(50);
  const search = query.trim().toLowerCase();
  const matches = search ? songs.filter(song =>
    [song.title, song.artist, song.publicPlaylist.name].some(field => field.toLowerCase().includes(search))
  ) : songs;
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (!active) {
      pending.current?.abort();
      setBusy(false);
    }
  }, [active]);
  useEffect(() => {
    const id = savedProfile();
    if (active && id) load('https://music.163.com/user/home?id='+id, true);
  }, [active]);
  function disconnect() {
    pending.current?.abort();
    pending.current = null;
    try { localStorage.removeItem(profileKey); } catch {}
    setProfile(null);
    setProfileId(null);
    setBusy(false);
    setError('');
    setSummary('');
  }
  async function scan(event) {
    const image = event.target.files?.[0];
    event.target.value = '';
    if (!image || busy || readingCode) return;
    setReadingCode(true);
    setError('');
    setSummary('');
    const controller = new AbortController();
    pending.current = controller;
    try {
      const { decodeShare } = await import('./share-code.js');
      const url = await decodeShare(image);
      if (!controller.signal.aborted) await load(url);
    } catch (error) {
      if (!controller.signal.aborted) setError(error.message || '请重新选择分享码图片。');
    } finally {
      setReadingCode(false);
    }
  }
  async function load(value, refreshing = false) {
    pending.current?.abort();
    setError("");
    setSummary('');
    setRetrying(false);
    setBusy(true);
    const controller = new AbortController();
    pending.current = controller;
    try {
      const data = await readSharedMusic(value, controller.signal, () => setRetrying(true));
      if (controller.signal.aborted) return;
      if (data.profile) {
        setProfile(data.profile);
        setListLimit(40);
        setProfileId(data.profile.id);
        try { localStorage.setItem(profileKey, data.profile.id); } catch {}
        if (!refreshing) setLink('');
        return;
      }
      if (data.playlist) {
        const {name, total, songs: rows} = data.playlist;
        const count = latestImport.current(data.playlist);
        const missing = Math.max(0, total - rows.length);
        setSummary(`《${name}》新增 ${count} 首，已在曲库 ${rows.length - count} 首。` +
          (missing ? `另有 ${missing} 首未能读取。` : ''));
        setQuery('');
        setLimit(50);
        setLink('');
        return;
      }
      const track = storedRemoteTrack(data.track);
      if (!track) throw new Error("平台返回的歌曲信息不完整。");
      onImport(track);
    } catch (e) {
      if (!controller.signal.aborted)
        setError(
          e.message === "Failed to fetch"
            ? "网络连接失败，请稍后重试。"
            : e.message,
        );
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <>
    <input ref={scanInput} type="file" hidden accept="image/*" aria-label="选择分享码图片" onChange={scan}/>
    <button type="button" className="import-button" disabled={busy || readingCode} onClick={()=>scanInput.current.click()}>
      <QrCode size={18}/>{readingCode && !busy ? '正在识别…' : '从相册识别音乐分享码'}
    </button>
    {profileId && <section className="netease-account">
      <div className="web-library-title">
        <strong>网易云公开歌单 {profile ? '· '+profile.lists.length : ''}</strong>
        <button type="button" disabled={busy} onClick={()=>load('https://music.163.com/user/home?id='+profileId,true)}>刷新</button>
        <button type="button" onClick={disconnect}>断开</button>
      </div>
      <div className="netease-playlists">
        {profile?.lists.slice(0,listLimit).map(row=><button type="button" key={row.id} disabled={busy}
          onClick={()=>load('https://music.163.com/playlist?id='+row.id)}>
          <span><strong>{row.name}</strong><small>{row.saved?'收藏':'创建'} · {row.count} 首</small></span>
          <Plus size={14} aria-label="导入歌单"/>
        </button>)}
        {profile?.lists.length>listLimit && <button type="button" onClick={()=>setListLimit(n=>n+40)}>更多歌单</button>}
      </div>
      {profile && !profile.lists.length && <p role="status">这个主页没有可见的公开歌单。</p>}
      {profile?.more && <small>仅显示前 2000 条中的公开歌单</small>}
    </section>}
    <form className="cloud-import" onSubmit={event=>{event.preventDefault();load(link);}} aria-busy={busy}>
      <label className="section-label" htmlFor="cloud-link">
        <span>从音乐平台导入</span>
        <span>网易云 / QQ 音乐 / 酷狗</span>
      </label>
      <div className="cloud-link-field">
        <Link size={15} aria-hidden="true" />
        <input
          id="cloud-link"
          aria-label="音乐平台分享链接"
          value={link}
          onChange={(e) => {
            setLink(e.target.value);
            setError("");
          }}
          placeholder="粘贴网易云主页、歌单或单曲链接"
          disabled={busy}
          maxLength={2048}
          autoComplete="off"
          spellCheck="false"
        />
      </div>
      <button
        className="import-button cloud-submit"
        disabled={busy || !link.trim()}
        type="submit"
      >
        {busy ? (
          <SpinnerGap size={16} className="cloud-spinner" />
        ) : (
          <Plus size={16} />
        )}
        <span>{busy ? (retrying ? "正在重试…" : "正在读取…") : /user\/home|个人主页/i.test(link) ? "同步公开歌单" : /playlist|歌单/i.test(link) ? "导入歌单" : "导入"}</span>
      </button>
      {error && (
        <p className="cloud-error" role="alert">
          {error}
        </p>
      )}
      {summary && <p className="panel-footnote" role="status">{summary}</p>}
    </form>
    {songs.length > 0 && <section className="netease-account">
      <div className="section-label"><span>已导入的歌单歌曲</span><span>{matches.length} 首</span></div>
      <div className="netease-search">
        <MagnifyingGlass size={15} aria-hidden="true"/>
        <input type="search" placeholder="搜索歌名、歌手或歌单" aria-label="搜索已导入的歌单歌曲"
          value={query} onChange={e => {setQuery(e.target.value); setLimit(50);}} />
        {query && <button type="button" aria-label="清空搜索" onClick={() => setQuery('')}>×</button>}
      </div>
      <div className="netease-song-list" key={search}>
        {matches.slice(0,limit).map(song => <div key={song.id} className="netease-song-row">
          <button className="netease-song-play" type="button" onClick={() => onPlaySong(song.id)}>
            <span><strong>{song.title}</strong><small>{song.artist} · {song.publicPlaylist.name}</small></span>
            {song.vip && <small>VIP</small>}<Play size={14}/>
          </button>
        </div>)}
        {matches.length > limit && <button type="button" onClick={() => setLimit(n => n + 50)}>显示更多</button>}
      </div>
    </section>}
    </>
  );
}
export function CloudSource({ track, state, onPlay, onBind, onRemove, open }) {
  const ref = useRef(null),
    name = PROVIDER_NAMES[track.provider];
  const busy = state?.id === track.id && state.status === "loading";
  const restricted = !track.boundLocal && state?.id === track.id && state.status === "restricted";
  const panel = useRef(null);
  useEffect(() => {
    if (open && restricted && track.publicPlaylist) {
      const frame = requestAnimationFrame(() => {
        const source = panel.current;
        const scroll = source?.closest('.settings-scroll');
        if (!scroll) return;
        const rect = source.getBoundingClientRect();
        const bounds = scroll.getBoundingClientRect();
        if (rect.top < bounds.top || rect.bottom > bounds.bottom) {
          scroll.scrollTop += rect.top - bounds.top - 8;
        }
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [open, restricted, track.id, track.publicPlaylist]);
  const message = track.boundLocal
    ? "已关联本地音频，仅在本次打开期间可用。"
    : restricted
      ? track.vip && track.publicPlaylist
        ? `这是${name} VIP 歌曲，当前分享链接没有播放权限。可在原平台使用会员账号收听，或关联本地音频。`
        : state.message
    : track.savedAudio?.stage === 'ready'
      ? "已保存到本机，可直接播放。"
    : track.savedAudio?.stage === 'saving'
      ? "正在自动保存完整音频到本机…"
    : track.savedAudio?.stage === 'error'
      ? "尚未保存到本机。" + track.savedAudio.error
    : state?.id === track.id
      ? state.message
      : "播放时将从原平台获取可用音源。";
  return (
    <div className="cloud-source" ref={panel}>
      <div className="section-label">
        <span>{name}</span>
        <span>{track.boundLocal ? "本地播放" : track.savedAudio?.stage === 'ready' ? "本机已保存" : "链接收藏"}</span>
      </div>
      <p className="cloud-source-state" role="status">
        {message}
      </p>
      <div className="cloud-actions">
        <button onClick={restricted ? () => ref.current.click() : onPlay} disabled={busy}>
          {restricted ? "关联本地音频" : busy ? "连接中…" : "在此播放"}
        </button>
        {track.sourceUrl&&<a href={track.sourceUrl} target="_blank" rel="noopener noreferrer">
          原平台播放
          <ArrowUpRight size={12} />
        </a>}
      </div>
      {!restricted && (
        <button className="cloud-bind" onClick={() => ref.current.click()}>
          {track.boundLocal ? "更换关联音频" : "关联本地音频"}
        </button>
      )}
      <input
        ref={ref}
        type="file"
        className="file-input"
        accept="audio/*,.mp3,.flac,.m4a,.wav,.ogg,.opus"
        aria-label="关联本地音频"
        onChange={onBind}
      />
      <button className="cloud-remove" onClick={onRemove}>
        移除这首歌曲
      </button>
    </div>
  );
}
