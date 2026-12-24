import {restoreSongs,importSongsFromFiles} from './desktop-library.js';
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowClockwise,
  Plus,
  X,
  CaretRight,
  Play,
  Pause,
  Shuffle,
  Repeat,
  SpeakerHigh,
  SpeakerLow,
  GearSix,
  Subtitles,
  LockSimple,
  LockSimpleOpen,
  Waveform,
  MusicNotes,
  DotsSix,
  Heart,
} from "@phosphor-icons/react";
import {
  formatTime,
  wheelAngleDelta,
  clamp,
} from "./player.js";
import {
  FINISHES,
  WHEEL_SOUNDS,
  normalizePreferences,
  nextPreset,
  ALL_FONTS as LYRIC_FONTS,
} from "./preferences.js";
import { WheelSoundEngine } from "./wheel-sounds.js";
import { CadovellLogo } from './CadovellLogo.jsx';
import { useVocalSeparation } from './useVocalSeparation.js';
import { trackAudioKey } from './stem-playback.js';
import {cleanLyricRows} from './lyric-content.js';
import {accentForPaper} from './lyric-emphasis.js';
import {lyricChoiceKey,loadWordChoices,saveWordChoices,normalizeWordChoice} from './lyric-choices.js';
import {NativeArtwork} from './NativeArtwork.jsx';
import {NativeBattery} from './NativeBattery.jsx';
import { useWheelFeedback } from './useWheelFeedback.js';
import { neteaseRequest, useNeteaseAccount } from './netease-account.js';
import {SongImport} from './SongImport.jsx';
import {loadImportDraft,saveImportDraft,planSongImport,planPublicPlaylist} from './song-import.js';
import {loadSongFavorites,saveSongFavorites,isSongFavorite,toggleSongFavorite} from './song-favorites.js';
import { useGravityOrientation } from "./useGravityOrientation.js";
import { likedPlaylist, useWebAccounts } from "./WebAccounts.jsx";
import { createPlatformClock } from "./platform-clock.js";
import {useFloatingSettings} from './useFloatingSettings.js';
import { lyricLayout, lyricViewport, normalizeLyricOffset } from "./lyrics.js";
import {useCoverFont} from './useCoverFont.js';
import { LyricsSurface } from "./LyricsSurface.jsx";
import { useDesktopFloating } from './useDesktopFloating.js';
import { useAutomaticLyrics, automaticLyricsEnabled, autoLyricsBusy, autoLyricsLabel } from './useAutomaticLyrics.js';
import { freshPreparedAudio } from './prepared-audio.js';
import {useSavedAudio} from './useSavedAudio.js';
import {
  loadRemoteTracks,
  musicRequest,
  platformSongUrl,
  resolvePlayableAudio,
  saveRemoteTracks,
  storedRemoteTrack,
} from "./cloud-music.js";
import {
  attachTrackLyrics,
  mergeTrackLyrics,
  LYRIC_TIMING_VERSION,
} from "./track-lyrics.js";
import {
  withConcurrency,
} from "./local-lyrics.js";

const MAIN_ITEMS = [
  { id: 'music', label: '音乐', Icon: MusicNotes },
  { id: 'favorites', label: '我的收藏', Icon: Heart },
  { id: 'settings', label: '设置', Icon: GearSix },
  { id: 'shuffle', label: '随机播放歌曲', Icon: Shuffle },
];
const PlayerSettings = lazy(() => import('./PlayerSettings.jsx').then(module => ({ default: module.PlayerSettings })));
const PlaybackMix = lazy(() => import('./PlaybackMix.jsx').then(module => ({ default: module.PlaybackMix })));
const firstLoginPreview=new URLSearchParams(location.search).get('first-login')==='1';
const EMPTY_TRACK={id:'empty',title:'',artist:'',album:'',cover:null,src:null,autoLyrics:false};
function loadPreferences() {
  try {
    const value = normalizePreferences(
      JSON.parse(localStorage.getItem("pocket:preferences")),
    );
    if(new URLSearchParams(location.search).get('ui')==='nano')return {...value,lyricsEnabled:false};
    return location.hash === "#lyrics"
      ? { ...value, lyricsEnabled: true }
      : value;
  } catch {
    return normalizePreferences(null);
  }
}
export function App() {
  const [songFavorites,setSongFavorites]=useState(loadSongFavorites),[songScope,setSongScope]=useState('all');
  const [webPlaylists,setWebPlaylists]=useState({});
  const [musicExpanded,setMusicExpanded]=useState(false);
  const [pendingPlaylist,setPendingPlaylist]=useState('');
  useEffect(()=>{if(!saveSongFavorites(songFavorites))setNotice('收藏本次可用，但浏览器暂时无法保存。');},[songFavorites]);
  const [importDraft,setImportDraft]=useState(loadImportDraft),[draftOpen,setDraftOpen]=useState(false),[draftError,setDraftError]=useState('');
  const importJobs=useRef(new Set());
  useEffect(()=>{if(!saveImportDraft(importDraft))setNotice('导入草稿本次可用，但浏览器暂时无法保存。');},[importDraft]);
  useEffect(()=>()=>{importJobs.current.forEach(job=>job.abort());importJobs.current.clear();},[]);
  const separation=useVocalSeparation(item=>sourceRef.current===item.id && remoteState?.id===item.id && remoteState.status==='ready' ? audioRef.current?.src : null);
  const [resumeMix,setResumeMix]=useState(null);
  const [mixOpen,setMixOpen]=useState(false);
  const [mixLoaded,setMixLoaded]=useState(false);
  const mixControlsRef=useRef(null);
  useEffect(()=>{
    if(!mixOpen)return;
    let pointerFocus=false;
    const outside=e=>{if(!mixControlsRef.current?.contains(e.target))setMixOpen(false);};
    // Let toolbar clicks activate before collapsing shifts their positions.
    const pointer=e=>{pointerFocus=true;if(!e.target.closest('.page-tools'))outside(e);};
    const focus=e=>{if(!pointerFocus)outside(e);};
    const click=e=>{outside(e);pointerFocus=false;};
    const escape=e=>{
      if(e.key==='Tab')pointerFocus=false;
      if(e.key!=='Escape')return;
      e.preventDefault();e.stopPropagation();setMixOpen(false);
      mixControlsRef.current?.querySelector('.vocal-tool')?.focus();
    };
    document.addEventListener('pointerdown',pointer,true);
    document.addEventListener('click',click);
    document.addEventListener('focusin',focus,true);
    window.addEventListener('keydown',escape,true);
    return()=>{
      document.removeEventListener('pointerdown',pointer,true);
      document.removeEventListener('click',click);
      document.removeEventListener('focusin',focus,true);
      window.removeEventListener('keydown',escape,true);
    };
  },[mixOpen]);
  const [prefs, setPrefs] = useState(loadPreferences);
  const [wordChoices,setWordChoices]=useState(loadWordChoices);
  const [tracks, setTracks] = useState(loadRemoteTracks),
    [selected, setSelected] = useState(0),
    [active, setActive] = useState(0);
  const [view, setView] = useState("now"),
    [deviceOrientation, setOrientation] = useState(() =>
      !tracks.length ? 'portrait' : prefs.lyricsEnabled
        ? lyricViewport(innerWidth, innerHeight) === "phone-landscape"
          ? "landscape"
          : "portrait"
        : innerWidth < 650
          ? "portrait"
          : "landscape",
    );
  const [viewport, setViewport] = useState({
    width: innerWidth,
    height: innerHeight,
  });
  const [playing, setPlaying] = useState(false),
    [time, setTime] = useState(0),
    [duration, setDuration] = useState(0);
  const [menuIndex, setMenuIndex] = useState(0),
    [control, setControl] = useState("progress");
  const [shuffleMode,setShuffleMode]=useState(false);
  const [dialog, setDialog] = useState(()=>firstLoginPreview || (location.hash==='#web-music' && !prefs.pureMode)),
    [notice, setNotice] = useState(""),
    [hint, setHint] = useState(true),
    [turning, setTurning] = useState(false),
    [clock, setClock] = useState("");
  const [settingsTab, setSettingsTab] = useState(() =>
    firstLoginPreview || ["#import","#web-music"].includes(location.hash) ? "music" : "appearance",
  );
  const neteaseConnection=useNeteaseAccount(import.meta.env.MODE!=='mobile' && dialog && settingsTab==='music' &&
    !['127.0.0.1','localhost','[::1]'].includes(location.hostname));
  const [remoteState, setRemoteState] = useState(null);
  useEffect(()=>{if(dialog||prefs.pureMode)setMixOpen(false);},[dialog,prefs.pureMode]);
  const [unlockVisible,setUnlockVisible]=useState(false);
  const unlockTimer=useRef(null);
  function revealUnlock(){
    if(!prefs.pureMode)return;
    setUnlockVisible(true);clearTimeout(unlockTimer.current);
    unlockTimer.current=setTimeout(()=>setUnlockVisible(false),2500);
  }
  function enterPureMode(){setDialog(false);setPrefs(v=>({...v,pureMode:true}));}
  function exitPureMode(){setPrefs(v=>({...v,pureMode:false}));setUnlockVisible(false);}
  useEffect(()=>{if(prefs.pureMode)revealUnlock();return()=>clearTimeout(unlockTimer.current);},[prefs.pureMode]);
  const [pendingImport, setPendingImport] = useState(null);
  const remoteRequest = useRef(null);
  const autoLyricRequest = useRef(null);
  const alignmentBackups = useRef(new Map());
  const gravity = useGravityOrientation();
  const soundEngine = useRef(null);
  if (!soundEngine.current) soundEngine.current = new WheelSoundEngine();
  const audioRef = useRef(null),
    sourceRef = useRef(null),
    screenRef = useRef(null),
    wheelRef = useRef(null),
    gesture = useRef(null),
    coverGesture = useRef(null),
    suppress = useRef(0),
    wheelTotal = useRef(0),
    urls = useRef([]),
    dialogRef = useRef(null),
    returnFocus = useRef(null),
    ops = useRef({});
  const floatingSettings=useFloatingSettings(dialogRef,dialog);
  useEffect(() => {
    if (!mixLoaded && audioRef.current) audioRef.current.volume = prefs.volume;
  }, [prefs.volume, mixLoaded]);
  const hasTrack=!!tracks[active];
  const lyricsActive = hasTrack && prefs.lyricsEnabled &&
    (!tracks[active].webProvider || !!tracks[active].lyricsSource || !!tracks[active].lyrics?.words?.length);
  const screenLayout = lyricViewport(viewport.width, viewport.height);
  const phonePortrait = screenLayout === "phone-portrait";
  const phoneLyrics = lyricsActive && screenLayout !== "desktop";
  const purePhoneLayout = hasTrack && prefs.pureMode && screenLayout !== "desktop";
  const useLyricLayout = lyricsActive || purePhoneLayout;
  const phonePortraitLayout = phonePortrait && useLyricLayout;
  const orientation = phonePortraitLayout ? prefs.mobileLyricsOrientation : deviceOrientation;
  const track = tracks[active]||EMPTY_TRACK,
    browsed = tracks[selected]||track,
    landscape = orientation === "landscape";
  useEffect(()=>{
    if(import.meta.env.MODE!=='mobile'||!hasTrack||!navigator.mediaSession)return;
    const session=navigator.mediaSession;
    if(window.MediaMetadata)session.metadata=new MediaMetadata({
      title:track.title,artist:track.artist,album:track.album,
      artwork:track.cover?[{src:track.cover}]:[]
    });
    const audio=audioRef.current;
    const controls={
      play:()=>sourceRef.current===track.id?audio.play().catch(()=>setNotice('轻点播放继续')):startTrack(active,false),
      pause:()=>audio.pause(),previoustrack:()=>nextTrack(-1),nexttrack:()=>nextTrack(1),
      seekto:({seekTime})=>{if(Number.isFinite(seekTime)&&audio.readyState)audio.currentTime=seekTime}
    };
    for(const [action,handler] of Object.entries(controls))try{session.setActionHandler(action,handler)}catch{}
    return ()=>{for(const action of Object.keys(controls))try{session.setActionHandler(action,null)}catch{}};
  },[hasTrack,track.id,track.title,track.artist,track.album,track.cover,active,tracks,songScope,shuffleMode]);
  const webPlayback=useRef(null);
  const webDetails=useRef(new Map());
  const webDetailsBatches=useRef(new Map());
  const webLyricsOpened=useRef(false);
  const webClock=useRef(null);
  webClock.current??=createPlatformClock();
  const controlsViaPlatform=import.meta.env.MODE!=='mobile' && !!track.webProvider && !track.boundLocal && sourceRef.current!==track.id;
  const webAccounts=useWebAccounts((provider,clock)=>{
    const target=webPlayback.current;
    if(!target || target.provider!==provider || target.remoteId!==clock.id)return;
    if(clock.stopped){
      webClock.current.reset();
      webPlayback.current=null;
      setPlaying(false);setRemoteState(null);
      setNotice('平台播放已结束，点播放可重新打开。');
      return;
    }
    if(!webClock.current.update(clock))return;
    setTime(clock.time);
    if(clock.duration)setDuration(clock.duration);
    setPlaying(clock.playing);
    const status=clock.trial?'preview':'ready';
    setRemoteState(state=>state?.id===target.id&&state.status===status?state:{id:target.id,status});
  },provider=>{
    webDetailsBatches.current.get(provider)?.abort();
    webDetailsBatches.current.delete(provider);
    for (const [id,job] of webDetails.current) {
      if(job.provider!==provider)continue;
      job.controller.abort();
      webDetails.current.delete(id);
    }
    setWebPlaylists(current=>Object.fromEntries(Object.entries(current).filter(([,list])=>list.provider!==provider)));
    setSongScope(current=>current.startsWith(provider+'/')?'all':current);
    if(!tracks.some(t=>t.webProvider===provider))return;
    const keep=tracks.filter(t=>t.webProvider!==provider);
    if(track.webProvider===provider){
      remoteRequest.current?.abort();
      remoteRequest.current=null;
      sourceRef.current=null;
      audioRef.current?.pause();
      if(audioRef.current?.getAttribute('src')){
        audioRef.current?.removeAttribute('src');
        audioRef.current?.load();
      }
      webPlayback.current=null;
      setTime(0);setDuration(0);setPlaying(false);setRemoteState(null);
      setNotice('平台连接已断开。');
    }
    setTracks(keep);
    setActive(Math.max(0,keep.findIndex(t=>t.id===track.id)));
    setSelected(Math.max(0,keep.findIndex(t=>t.id===browsed.id)));
  },setNotice,(provider,list,songs)=>{
    const incoming=addWebPlaylist(provider,list,songs);
    if(import.meta.env.MODE==='mobile')return;
    webDetailsBatches.current.get(provider)?.abort();
    const batch=new AbortController();
    webDetailsBatches.current.set(provider,batch);
    void withConcurrency(incoming,item=>batch.signal.aborted?undefined:hydrateWebTrack(item),3);
  });
  function addWebPlaylist(provider,list,songs){
    const incoming=makeWebTracks(songs,provider);
    setWebPlaylists(current=>({...current,[provider+'/'+list.id]:{
      provider,name:list.name,tracks:new Set(incoming.map(item=>item.id)),
    }}));
    setTracks(current=>{
      const known=new Set(current.map(item=>item.id));
      const added=[];
      for(const item of incoming) {
        if(known.has(item.id))continue;
        known.add(item.id);
        const original=current.find(track=>track.id===item.id.slice(4) && track.lyrics?.granularity==='word');
        added.push(original ? {...mergeTrackLyrics(item,{
          lyrics:original.lyrics,lyricsSource:original.lyricsSource,lyricsStatus:original.lyricsStatus,
          lyricsChecked:true,
        }),lyricOffsetMs:original.lyricOffsetMs} : item);
      }
      return added.length ? [...current,...added] : current;
    });
    return incoming;
  }
  const platformPlaylists=Object.entries(webAccounts.accounts).flatMap(([provider,account])=>{
    if(account.phase!=='connected'&&account.phase!=='syncing')return [];
    const lists=account.lists||[];
    const favorite=likedPlaylist(lists);
    return [...(favorite?[favorite]:[]),...lists.filter(list=>!list.saved&&list!==favorite)]
      .map(list=>({id:provider+'/'+list.id,label:list===favorite?'我喜欢的音乐':list.name,Icon:MusicNotes,provider,list}));
  });
  const homeItems=hasTrack?[MAIN_ITEMS[0],{id:'now',label:'回到当前音乐',Icon:Play},...MAIN_ITEMS.slice(1)]:MAIN_ITEMS;
  const menuItems=musicExpanded&&platformPlaylists.length ? [
    MAIN_ITEMS[0],{id:'all-music',label:'所有歌曲',Icon:MusicNotes,child:true},
    ...platformPlaylists.map(item=>({...item,child:true})),...homeItems.slice(1),
  ] : homeItems;
  useEffect(()=>{
    if(view!=='menu')return;
    setMenuIndex(index=>Math.min(index,menuItems.length-1));
    document.querySelector('.native-main-menu button.highlight')?.scrollIntoView({block:'nearest'});
  },[view,menuIndex,menuItems.length]);
  const favoriteIndices=useMemo(()=>tracks.map((item,index)=>isSongFavorite(songFavorites,item)?index:-1).filter(i=>i>=0),[tracks,songFavorites]);
  const shownSongIndices=useMemo(()=>{
    if(songScope==='favorites')return favoriteIndices;
    const playlist=webPlaylists[songScope];
    if(!playlist)return tracks.map((_,index)=>index);
    const indexById=new Map(tracks.map((item,index)=>[item.id,index]));
    return [...playlist.tracks].map(id=>indexById.get(id)).filter(index=>index!==undefined);
  },[songScope,favoriteIndices,tracks,webPlaylists]);
  useEffect(()=>{
    if(view==='songs'&&songScope!=='all'&&!shownSongIndices.includes(selected))
      setSelected(shownSongIndices[0]??active);
  },[view,songScope,shownSongIndices,selected,active]);
  function favoriteSong(item){
    if(!hasTrack)return;
    const focused=document.activeElement;
    setSongFavorites(list=>toggleSongFavorite(list,item));
    if(focused?.classList.contains('song-favorite'))requestAnimationFrame(()=>{if(!focused.isConnected)(document.querySelector('.song-select.highlight')||document.querySelector('.song-select')||document.querySelector('.device-menu'))?.focus({preventScroll:true});});
  }
  useWheelFeedback(wheelRef,landscape);
  const layout = lyricLayout(
    viewport.width,
    viewport.height,
    phonePortraitLayout && landscape && !prefs.mobileLyricsInside ? "below" : prefs.lyricsMode,
    landscape,
    prefs.pureMode,
  );
  const insideLyrics = lyricsActive && layout.mode === "inside";
  const lyricsWereEnabled=useRef(prefs.lyricsEnabled);
  const externalLyrics = lyricsActive && layout.mode !== "inside";
  const words = track.lyrics?.words || [];
  const selectableWords=useMemo(()=>cleanLyricRows(track.lyrics?.words||[]),[track.lyrics?.words]);
  const wordChoiceKey=useMemo(()=>lyricChoiceKey(track,selectableWords),[track.id,track.title,track.artist,selectableWords]);
  const wordChoice=useMemo(()=>wordChoices.find(v=>v.key===wordChoiceKey)||normalizeWordChoice(),[wordChoices,wordChoiceKey]);
  function changeWordChoice(value){
    setWordChoices(list=>[...list.filter(v=>v.key!==wordChoiceKey),{key:wordChoiceKey,...normalizeWordChoice(value)}].slice(-64));
  }
  useEffect(()=>{if(!saveWordChoices(wordChoices))setNotice('自选词本次可用，但浏览器暂时无法保存。');},[wordChoices]);
  useEffect(()=>{
    const key=new URLSearchParams(location.search).get('listen');
    const match=key?.match(/^(netease|qq|kugou):([a-zA-Z0-9]{1,24})$/);
    const link=match && platformSongUrl(match[1],match[2]);
    if(!link)return;
    const controller=new AbortController();
    musicRequest('import',{link},controller.signal).then(data=>{if(!controller.signal.aborted){const value=storedRemoteTrack(data.track);if(value)importRemote(value);}}).catch(error=>{if(!controller.signal.aborted)setNotice(error.message);});
    return()=>controller.abort();
  },[]);
  // Shared playlists can contain thousands of songs. Prepare each when selected.
  const preparationTracks = useMemo(() => {
    const activeTrack=tracks[active];
    const readyForAlignment=t=>t.webProvider && (t.webDetailsLoaded || t.lyricsSource || t.boundLocal);
    const foreground=activeTrack&&readyForAlignment(activeTrack)?activeTrack:null;
    // Prepare one imported song at a time before it is selected for playback.
    const background=tracks.find(t=>t!==foreground && readyForAlignment(t) && automaticLyricsEnabled(t) &&
      t.lyrics?.granularity!=='word' && t.lyricsStatus!=='instrumental' &&
      t.autoLyricsState?.stage!=='error');
    return [
      ...[foreground,background].filter(Boolean),
      ...tracks.filter(t=>!t.webProvider && (!t.publicPlaylist || t.id===remoteState?.id || t.boundLocal)),
    ];
  }, [tracks, active, remoteState?.id]);
  useSavedAudio(preparationTracks, setTracks);
  useAutomaticLyrics(preparationTracks, setTracks, {
    id: remoteState?.id,
    status: remoteState?.status,
    src: sourceRef.current === track.id ? audioRef.current?.src : null,
  }, alignmentBackups);
  useEffect(() => {
    if (!pendingImport) return;
    const index = tracks.findIndex((t) => t.id === pendingImport);
    if (index < 0) { setPendingImport(null); return; }
    const next = tracks[index];
    if(webPlayback.current && !next.webProvider){
      void webAccounts.run(webPlayback.current.provider,'stop').catch(e=>setNotice(e.message));
      webPlayback.current=null;setPlaying(false);setRemoteState(null);
    }
    setActive(index); setSelected(index); setView('now');
    if (next.lyricsStatus === 'loading') return;
    if (!next.local && !next.boundLocal && next.autoLyrics && next.lyrics?.granularity !== 'word' && next.lyricsStatus !== 'instrumental' && next.autoLyricsState?.stage !== 'error') return;
    if (next.provider && !next.boundLocal) {
      if (remoteState?.id !== next.id) { startTrack(index, true, true); return; }
      if (remoteState.status === 'loading') return;
      if (remoteState.status !== 'ready' && remoteState.status !== 'preview') { setPendingImport(null); return; }
    }
    setPendingImport(null);
    if (next.provider && !next.boundLocal) {
      const audio = audioRef.current; audio.currentTime = 0;
      audio.play().catch((error) => { if (error.name !== 'AbortError') setNotice('已准备好，点击播放即可。'); });
    } else startTrack(index, true, true);
  }, [pendingImport, tracks, remoteState?.id, remoteState?.status]);
  const retryAutomaticLyrics = () => {
    setTracks(list=>list.map(t=>{
      if(t.id!==track.id)return t;
      const reference=t.lyricsSource?.origin==='aligned'?t.lyricsSource.referenceSource:null;
      const restored=reference?attachTrackLyrics({...t,lyricsSource:reference}):{};
      return {...t,...restored,autoLyrics:true,forceAlignment:true,autoLyricsState:undefined};
    }));
    if (!track.lyrics?.words?.length && !track.lyricsSource?.text) refreshLyrics(track);
  };
  const canSeek = hasTrack && (
    !track.provider ||
    track.boundLocal ||
    (remoteState?.id === track.id &&
      ["ready", "preview"].includes(remoteState.status)));
  const classicScale = Math.max(
    0.3,
    Math.min(
      1.08,
      (viewport.width - (viewport.width < 650 ? 40 : 120)) /
        (landscape ? 676 : 300),
      (viewport.height -
        (viewport.height < 600 ? (landscape ? 100 : 150) : 160)) /
        (landscape ? 300 : 676),
    ),
  );
  const scale = useLyricLayout ? layout.scale : Math.min(
    classicScale,
    import.meta.env.MODE==='mobile' && phonePortrait ? Infinity : viewport.width < 900 ? (viewport.width - 104) / (landscape ? 676 : 300) : Infinity,
  );
  useEffect(() => {
    const resize = () =>
      setViewport({ width: innerWidth, height: innerHeight });
    addEventListener("resize", resize);
    const update = () =>
      setClock(
        new Date().toLocaleTimeString("en-US", {
          hour: "numeric",
          minute: "2-digit",
        }),
      );
    update();
    const interval = setInterval(update, 30000),
      timer = setTimeout(() => setHint(false), 8500);
    return () => {
      removeEventListener("resize", resize);
      clearInterval(interval);
      clearTimeout(timer);
    };
  }, []);
  useEffect(() => {
    const a = audioRef.current;
    return () => {
      a.pause();
      a.removeAttribute("src");
      a.load();
      urls.current.forEach(URL.revokeObjectURL);
      soundEngine.current.dispose();
      remoteRequest.current?.abort();
      autoLyricRequest.current?.abort();
    };
  }, []);
  useEffect(() => {
    localStorage.setItem("pocket:preferences", JSON.stringify(prefs));
  }, [prefs]);
  useEffect(() => {
    try {
      saveRemoteTracks(tracks);
    } catch {
      setNotice("浏览器存储不可用，链接收藏仅本次打开有效。");
    }
  }, [tracks]);
  useEffect(() => {
    if (
      track.provider && !track.webProvider && !track.publicPlaylist && track.lyricsStatus!=='loading' &&
      ((!track.lyricsSource && !track.lyricsChecked) ||
        (["netease", "qq"].includes(track.lyricsSource?.origin) &&
          track.lyricsSource?.timingVersion !== LYRIC_TIMING_VERSION))
    )
      refreshLyrics(track);
    return () => {
      autoLyricRequest.current?.abort();
      autoLyricRequest.current = null;
    };
  }, [track.id]);
  async function refreshLyrics(target = track) {
    autoLyricRequest.current?.abort();
    const controller = new AbortController();
    autoLyricRequest.current = controller;
    const timeout = setTimeout(() => controller.abort(), 16000);
    setTracks((list) =>
      list.map((t) =>
        t.id === target.id ? { ...t, lyricsStatus: "loading" } : t,
      ),
    );
    try {
      const data = await musicRequest(
        "lyrics",
        target.provider
          ? { provider: target.provider, remoteId: target.remoteId, neteaseSongId: target.neteaseSongId }
          : {
              title: target.title,
              artist: target.artist,
              album: target.album,
              duration: target.durationHint || 0,
            },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setTracks((list) =>
        list.map((t) =>
          t.id === target.id
            ? mergeTrackLyrics(t, attachTrackLyrics({ ...t, ...data }))
            : t,
        ),
      );
    } catch {
      if (!controller.signal.aborted)
        setTracks((list) =>
          list.map((t) =>
            t.id === target.id
              ? mergeTrackLyrics(t, { lyricsStatus: "unavailable" })
              : t,
          ),
        );
    } finally {
      clearTimeout(timeout);
      if (autoLyricRequest.current === controller) {
        autoLyricRequest.current = null;
        if (controller.signal.aborted)
          setTracks((list) =>
            list.map((t) =>
              t.id === target.id
                ? mergeTrackLyrics(t, { lyricsStatus: "unavailable" })
                : t,
            ),
          );
      }
    }
  }
  useEffect(() => {
    const d = dialogRef.current;
    if (dialog && !d.open) {
      returnFocus.current = document.activeElement;
      d.show();
    } else if (!dialog && d.open) {
      const restoreFocus=d.contains(document.activeElement);
      d.close();
      if(restoreFocus)returnFocus.current?.focus();
    }
    if (dialog) d.querySelector('.settings-scroll')?.scrollTo({top:0});
  }, [dialog, settingsTab]);
  useEffect(() => {
    if (notice) {
      const t = setTimeout(() => setNotice(""), 4200);
      return () => clearTimeout(t);
    }
  }, [notice]);
  useEffect(() => {
    if (gravity.enabled && gravity.orientation && !phonePortraitLayout)
      setOrientation(gravity.orientation);
  }, [gravity.enabled, gravity.orientation, phonePortraitLayout]);
  const previousPose=useRef(orientation);
  useLayoutEffect(()=>{
    if(previousPose.current===orientation)return;
    previousPose.current=orientation;
    if(landscape && view==='menu' && hasTrack){
      setSelected(active);
      setView('flow');
    }else if(!landscape && view==='flow'){
      setView('menu');
    }
  },[orientation,landscape,view,active,hasTrack]);
  useLayoutEffect(() => {
    if (screenLayout === "phone-landscape" && (prefs.lyricsEnabled || purePhoneLayout))
      setOrientation("landscape");
  }, [screenLayout, prefs.lyricsEnabled, purePhoneLayout]);
  useLayoutEffect(() => {
    // Resolve the lyric/native view before paint for every settings entry.
    if (prefs.lyricsEnabled) {
      if(new URLSearchParams(location.search).has('ui')){
        const url=new URL(location.href);url.searchParams.delete('ui');history.replaceState(null,'',url.pathname+url.search+url.hash);
      }
      if(!lyricsWereEnabled.current)setView('now');
      setHint(false);
    } else {
      if(lyricsWereEnabled.current){
        setControl('progress');
      }
      if(location.hash === "#lyrics")history.replaceState(null, "", location.pathname + location.search);
    }
    lyricsWereEnabled.current=prefs.lyricsEnabled;
  }, [prefs.lyricsEnabled]);
  function toggleLyrics() {
    if(new URLSearchParams(location.search).has('ui')){
      const url=new URL(location.href);url.searchParams.delete('ui');history.replaceState(null,'',url.pathname+url.search+url.hash);
    }
    if (!prefs.lyricsEnabled) {
      setView("now");
    }
    setPrefs((v) => ({ ...v, lyricsEnabled: !v.lyricsEnabled }));
  }
  function openSettings(tab = "appearance") {
    if(prefs.pureMode)return;
    setSettingsTab(tab);
    setDialog(true);
  }
  useEffect(() => {
    const result = location.hash.match(/^#netease-h5-(connected|failed|cancelled)$/)?.[1];
    if (!result) return;
    history.replaceState(null, '', location.pathname + location.search);
    if (!prefs.pureMode) {
      setSettingsTab('music');
      setDialog(true);
    }
    if (result === 'failed') setNotice('网易云网页授权未完成，请确认应用已开通 H5 授权后重试。');
    if (result === 'cancelled') setNotice('已取消网易云授权。');
  }, [prefs.pureMode]);
  function previewSound(id) {
    soundEngine.current.preview(id, prefs.soundVolume);
  }
  function tick() {
    if (!prefs.clicks) return;
    soundEngine.current.tick(prefs.sound, prefs.soundVolume);
  }
  function makeWebTracks(songs,provider){
    return songs.filter(song=>song.provider===provider).map(storedRemoteTrack).filter(Boolean).map(t=>({
      ...t,id:'web:'+t.id,webProvider:t.provider,accountLibrary:true,autoLyrics:import.meta.env.MODE!=='mobile',lyricsChecked:false,
    }));
  }
  async function hydrateWebTrack(item) {
    if (import.meta.env.MODE==='mobile' || !item.sourceUrl || item.webDetailsLoaded || webDetails.current.has(item.id)) return;
    const controller=new AbortController();
    const job={controller,provider:item.provider};
    webDetails.current.set(item.id,job);
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(20000)]);
    try {
      let details;
      try {
        const result=await musicRequest('import',{link:item.sourceUrl},signal);
        if(result.track?.provider===item.provider && result.track.remoteId===item.remoteId)
          details=storedRemoteTrack(result.track);
      } catch {}
      const lyrics=details?.lyricsSource?.text || details?.lyricsStatus==='instrumental' ? details : await musicRequest('lyrics',{
        provider:item.provider,remoteId:item.remoteId,neteaseSongId:item.neteaseSongId,
      },signal).catch(error=>{if(!details)throw error;return details;});
      if(signal.aborted || webDetails.current.get(item.id)!==job)return;
      setTracks(current=>current.map(track=>{
        if(track.id!==item.id)return track;
        const cover=details?.cover;
        const artwork=cover && cover!=='/assets/blue-hour.webp' &&
          (!track.cover || track.cover==='/assets/blue-hour.webp') ? {cover,sourceCover:cover} : {};
        const album=details?.album && details.album!=='My Music' ? details.album : track.album;
        const artist=details?.artist && details.artist!=='未知歌手' ? details.artist : track.artist;
        const updated={...track,...artwork,artist,album,durationHint:track.durationHint||details?.durationHint||0,
          webDetailsLoaded:!!details,platformLyricsChecked:true};
        if(track.lyricsSource)return updated;
        const {lyricsSource,lyricsStatus}=lyrics;
        return mergeTrackLyrics(updated,attachTrackLyrics({...updated,lyricsSource,lyricsStatus,lyricsChecked:true}));
      }));
    } catch {
      // Leave the song playable and retry details when it is selected.
    } finally {
      if(webDetails.current.get(item.id)===job)webDetails.current.delete(item.id);
    }
  }
  function playWebSong(songs,song){
    const candidate=makeWebTracks([song],song.provider)[0];
    if(!candidate)return setNotice('歌曲编号无效。');
    const position=tracks.findIndex(track=>track.id===candidate.id);
    if(position<0)setTracks(current=>current.some(track=>track.id===candidate.id)?current:[...current,candidate]);
    setDialog(false);
    startTrack(position<0?tracks.length:position,true,false,position<0?candidate:tracks[position]);
  }
  async function webCommand(action,extra={}){
    const target=webPlayback.current;
    if(!target)return;
    try{
      await webAccounts.run(target.provider,action,{id:target.remoteId,...extra});
    }catch(error){
      if(webPlayback.current!==target)return;
      if(action==='play'){
        webPlayback.current=null;setPlaying(false);
        setRemoteState({id:target.id,status:'unavailable'});
      }
      setNotice(error.message);
    }
  }
  useEffect(()=>{
    if(!controlsViaPlatform||track.webProvider!=='netease'||remoteState?.id!==track.id||!['ready','preview'].includes(remoteState.status))return;
    const timer=setTimeout(()=>void webCommand('volume',{volume:prefs.volume}),180);
    return ()=>clearTimeout(timer);
  },[track.id,remoteState?.status,prefs.volume,controlsViaPlatform]);
  async function startTrack(index, showNow = true, fromImport = false, override, platformOnly = false) {
    if (!fromImport) setPendingImport(null);
    const next = override || tracks[index],
      a = audioRef.current;
    if (!next) return;
    if(next.webProvider){
      void hydrateWebTrack(next);
      if(!webLyricsOpened.current){
        webLyricsOpened.current=true;
        setPrefs(value=>({...value,lyricsEnabled:true}));
      }
    }
    const previous=webPlayback.current;
    webPlayback.current=null;
    webClock.current.reset();
    if(previous && previous.provider!==next.webProvider)
      void webAccounts.run(previous.provider,'stop').catch(e=>setNotice(e.message));
    remoteRequest.current?.abort();
    remoteRequest.current = null;
    setActive(index);
    setSelected(index);
    setTime(0);
    setControl("progress");
    setNotice('');
    if (showNow) setView("now");
    setHint(false);
    if (next.provider && !next.boundLocal) {
      a.pause();
      a.removeAttribute("src");
      a.load();
      sourceRef.current = null;
      setDuration(next.durationHint || 0);
      const controller = new AbortController();
      remoteRequest.current = controller;
      const timeout = setTimeout(() => controller.abort("timeout"), 240000);
      setRemoteState({
        id: next.id,
        status: "loading",
        message: "正在从原平台获取音源…",
      });
      const currentRequest=()=>remoteRequest.current===controller&&!controller.signal.aborted;
      let platformTried=false;
      let platformError;
      async function playThroughPlatform() {
        if(!currentRequest())return false;
        platformTried=true;
        webPlayback.current=next;
        setPlaying(false);
        try {
          const played=await webAccounts.run(next.webProvider,'play',{id:next.remoteId});
          if(!currentRequest() || webPlayback.current!==next)return false;
          if(played?.clock){
            setNotice('');
            return true;
          }
        } catch(error) {
          platformError=error;
        }
        if(webPlayback.current===next)webPlayback.current=null;
        return false;
      }
      try {
        if(import.meta.env.MODE!=='mobile' && platformOnly){
          if(await playThroughPlatform())return;
          if(!currentRequest())return;
          throw platformError || Error('平台播放器暂未响应，请重试。');
        }
        let preferredAudio=freshPreparedAudio(next);
        if(import.meta.env.MODE==='mobile' && next.webProvider){
          const {accountApi}=await import('./mobile-library.js')
          const ref={remoteId:next.remoteId,neteaseSongId:next.neteaseSongId}
          preferredAudio=await accountApi(next.provider,'web/play',ref,controller.signal)
          if(!currentRequest())return
          if(preferredAudio.src&&!/^https:\/\//i.test(preferredAudio.src))throw Error('无效的播放地址')
          if(preferredAudio.status==='ready'||preferredAudio.status==='preview'){
            void accountApi(next.provider,'web/lyrics',ref,AbortSignal.timeout(8000)).then(data=>{
              if(!data.lyricsSource||sourceRef.current!==next.id)return
              setTracks(rows=>rows.map(t=>t.id===next.id?mergeTrackLyrics(t,attachTrackLyrics({...t,lyricsSource:data.lyricsSource,lyricsChecked:true})):t))
            }).catch(()=>{})
          }
        }
        if(import.meta.env.MODE!=='mobile' && next.webProvider && preferredAudio?.status!=='ready'){
          const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(4500)]);
          preferredAudio=await resolvePlayableAudio(
            {provider:next.provider,remoteId:next.remoteId,neteaseSongId:next.neteaseSongId},signal,
          ).catch(()=>null);
          if(controller.signal.aborted || remoteRequest.current!==controller)return;
        }
        if(next.webProvider && preferredAudio?.status==='ready' && preferredAudio.src && previous?.provider===next.webProvider){
          await webAccounts.run(next.webProvider,'stop').catch(()=>{});
          if(controller.signal.aborted || remoteRequest.current!==controller)return;
        }
        if(import.meta.env.MODE!=='mobile' && next.webProvider && (preferredAudio?.status!=='ready'||!preferredAudio.src)){
          if(await playThroughPlatform())return;
          if(!currentRequest())return;
        }
        const result = preferredAudio ||
          (fromImport ? next.autoLyricsState?.audioResult : null) ||
          await resolvePlayableAudio(
          { provider: next.provider, remoteId: next.remoteId, neteaseSongId: next.neteaseSongId },
          controller.signal,
        );
        if (remoteRequest.current !== controller || controller.signal.aborted)
          return;
        if (!["ready", "preview"].includes(result.status) || !result.src) {
          if(next.webProvider) setNotice(result.message || "这首歌暂时无法播放，请检查平台权限。");
          setRemoteState({
            id: next.id,
            status: result.status === "restricted" && result.retryable === false ? "restricted" : "unavailable",
            message: result.message || "原平台暂未提供播放音源。",
          });
          openSettings("music");
          return;
        }
        if (result.persistent) setTracks(list => list.map(item =>
          item.id === next.id ? {...item, savedAudio: {...result, stage: 'ready'}} : item));
        a.src = result.src;
        sourceRef.current = next.id;
        a.load();
        setRemoteState({
          id: next.id,
          status: result.status,
          message: result.message,
        });
        if (next.webProvider && result.status==='ready') setNotice('');
        if (result.status === "preview")
          setNotice("当前为平台提供的试听片段。");
        if (!(fromImport && next.autoLyrics && next.lyrics?.granularity !== 'word' && next.lyricsStatus !== 'instrumental' && next.autoLyricsState?.stage !== 'error')) {
          let deadline;
          try {
            const start=a.play();
            if(next.webProvider) await Promise.race([start,new Promise((_,reject)=>{
              deadline=setTimeout(()=>reject(Error('音源加载超时。')),7000);
            })]);
            else await start;
          } catch(error) {
            if (!currentRequest() || sourceRef.current !== next.id) return;
            if (error.name === "NotAllowedError") {
              setNotice("音源已就绪，请再按一次播放。");
            } else if (import.meta.env.MODE!=='mobile' && next.webProvider && !platformTried) {
              a.pause();
              a.removeAttribute('src');
              a.load();
              sourceRef.current=null;
              setRemoteState({id:next.id,status:'loading'});
              if(await playThroughPlatform())return;
              if(currentRequest())throw platformError || error;
            } else {
              setRemoteState({
                id: next.id,
                status: "unavailable",
                message: "平台音源暂时无法播放，可重试或在原平台打开。",
              });
              openSettings("music");
            }
          } finally {clearTimeout(deadline);}
        }
      } catch (error) {
        if (
          remoteRequest.current === controller &&
          (!controller.signal.aborted || controller.signal.reason === "timeout")
        ) {
          if(next.webProvider) setNotice(error.message || "这首歌暂时无法播放。");
          setRemoteState({
            id: next.id,
            status: "unavailable",
            message: controller.signal.aborted
              ? "连接超时，可重试或在原平台打开。"
              : error.message || "连接平台失败，请稍后重试。",
          });
          openSettings("music");
        }
      } finally {
        clearTimeout(timeout);
        if (remoteRequest.current === controller) remoteRequest.current = null;
      }
      return;
    }
    setRemoteState(null);
    if (sourceRef.current !== next.id) {
      a.src = next.src;
      sourceRef.current = next.id;
      a.load();
    } else a.currentTime = 0;
    a.play().catch((error) => {
      if (error.name === "AbortError" || sourceRef.current !== next.id) return;
      setPlaying(false);
      setNotice(error.name==="NotAllowedError"?"已导入，轻点播放继续":"这首歌暂时无法播放，请尝试其他音频文件。");
    });
  }
  function togglePlayback() {
    if(!hasTrack)return;
    if(view==='songs'||view==='flow'){
      if(view==='flow'||shownSongIndices.includes(selected))startTrack(selected);
      return;
    }
    if(controlsViaPlatform){
      if(remoteState?.status==='loading'&&remoteRequest.current)return;
      if(!webPlayback.current)return startTrack(active,false);
      if(remoteState?.status!=='loading')void webCommand('toggle');
      return;
    }
    if (track.provider && !track.boundLocal && remoteState?.id === track.id && remoteState.status === "restricted") {
      openSettings("music");
      return;
    }
    if((!track.provider||track.boundLocal)&&sourceRef.current!==track.id){startTrack(active,false);return;}
    const a = audioRef.current;
    if (
      track.provider &&
      !track.boundLocal &&
      (sourceRef.current !== track.id ||
        a.error ||
        remoteState?.status === "unavailable")
    ) {
      startTrack(active, false);
      return;
    }
    if (a.paused) {
      const expected = sourceRef.current;
      a.play().catch((error) => {
        if (error.name !== "AbortError" && sourceRef.current === expected)
          setNotice("请导入可播放的音频文件。");
      });
    } else a.pause();
    setHint(false);
  }
  function nextTrack(d) {
    if(!tracks.length)return;
    const position=shownSongIndices.indexOf(active);
    if(songScope!=='all'&&position>=0){
      const count=shownSongIndices.length;
      const offset=shuffleMode&&d>0?1+Math.floor(Math.random()*Math.max(1,count-1)):d;
      startTrack(shownSongIndices[(position+offset+count)%count],false);
      return;
    }
    const next=shuffleMode&&d>0?(active+1+Math.floor(Math.random()*Math.max(1,tracks.length-1)))%tracks.length:(active+d+tracks.length)%tracks.length;
    startTrack(next, false);
  }
  function step(d) {
    tick();
    setHint(false);
    if(view==='songs'&&songScope!=='all')
      setSelected(v=>shownSongIndices[clamp(shownSongIndices.indexOf(v)+d,0,shownSongIndices.length-1)]??v);
    else if (view === "flow" || view === "songs")
      setSelected((v) => clamp(v + d, 0, tracks.length - 1));
    else if (view === "menu")
      setMenuIndex((v) => clamp(v + d, 0, menuItems.length - 1));
    else if (view === "settings") setMenuIndex((v) => clamp(v + d, 0, settingsRows.length - 1));
    else if (control === "seek") {
      if (!canSeek) return;
      seekInsideLyrics(clamp((controlsViaPlatform?time:audioRef.current.currentTime)+d*3,0,duration||0));
    } else {
      if(controlsViaPlatform && track.webProvider!=='netease')return setNotice('这个平台暂不支持在 Cadovell 调节音量。');
      setControl("volume");
      setPrefs((v) => ({ ...v, volume: clamp(v.volume - d * 0.04, 0, 1) }));
    }
  }
  function showCoverFlow() {
    if (phonePortraitLayout && !landscape) {
      setView("now");
      return;
    }
    setOrientation("landscape");
    setView("flow");
  }
  function menu() {
    tick();
    setHint(false);
    setControl("progress");
    if (view === "menu") {
      if(musicExpanded&&platformPlaylists.length){setMusicExpanded(false);setMenuIndex(0);}
      else showCoverFlow();
    } else if (view === "songs" || view === "settings") {
      setView("menu");
      setMenuIndex(0);
    } else {
      setView("menu");
      if(view==="flow")setOrientation("portrait");
      setMenuIndex(0);
    }
  }
  async function openDevicePlaylist(item) {
    setSongScope(item.id);
    setView('songs');
    setSelected(active);
    setPendingPlaylist(item.id);
    try{
      const result=await webAccounts.run(item.provider,'songs',{id:item.list.id});
      if(result?.songs)addWebPlaylist(item.provider,item.list,result.songs);
    }catch(error){setNotice(error.message);}
    finally{setPendingPlaylist(current=>current===item.id?'':current);}
  }
  function chooseMenu(i) {
    tick();
    const item = menuItems[i];
    if(item?.id==='now'){
      setSelected(active);setControl('progress');setHint(false);setView('now');return;
    }
    if(item?.provider){void openDevicePlaylist(item);return;}
    if(item?.id==='music'&&platformPlaylists.length){
      setMusicExpanded(value=>!value);
      setMenuIndex(0);
      return;
    }
    if (item?.id === 'music' || item?.id==='all-music') {
      setSongScope('all');
      setView("songs");
      setSelected(active);
    } else if(item?.id==='favorites'){
      setSongScope('favorites');setView('songs');setSelected(favoriteIndices.includes(active)?active:favoriteIndices[0]??active);
    } else if (item?.id === 'shuffle') {
      if(!tracks.length)return;
      setShuffleMode(true);
      startTrack(
        (active + 1 + Math.floor(Math.random() * (tracks.length - 1))) %
          tracks.length,
      );
    } else if (item?.id === 'settings') {
      setView("settings");
      setMenuIndex(0);
    }
  }
  function chooseSetting(i) {
    tick();
    if (i === 0) setPrefs((v) => ({ ...v, clicks: !v.clicks }));
    if (i === 1) openSettings("music");
    if (i === 2) showCoverFlow();
  }
  function select() {
    setHint(false);
    if(view==='songs'&&songScope!=='all'&&!shownSongIndices.includes(selected))return;
    if (view === "flow" || view === "songs") startTrack(selected);
    else if (view === "menu") chooseMenu(menuIndex);
    else if (view === "settings") chooseSetting(menuIndex);
    else {
      tick();
      setControl((v) =>
        v === "progress" ? "seek" : v === "seek" ? "volume" : "progress",
      );
    }
  }
  function chooseMobileLyricOrientation(next, showLyrics = true) {
    setPrefs((value) => ({ ...value, lyricsEnabled: showLyrics, mobileLyricsOrientation: next }));
    setOrientation(next);
  }
  function rotate() {
    if (gravity.enabled) {
      gravity.disable();
      setNotice("已切换为手动旋转。");
    }
    const next=landscape?"portrait":"landscape";
    if(phonePortraitLayout)chooseMobileLyricOrientation(next,prefs.lyricsEnabled);
    else setOrientation(next);
    setHint(false);
  }
  function cycleFinish() {
    setPrefs((v) => ({ ...v, finish: nextPreset(FINISHES, v.finish) }));
    setHint(false);
  }
  function cycleSound() {
    const sound = nextPreset(WHEEL_SOUNDS, prefs.sound);
    setPrefs((v) => ({ ...v, sound, clicks: true }));
    previewSound(sound);
    setNotice(WHEEL_SOUNDS.find((s) => s.id === sound).name);
  }
  ops.current = {
    pureMode:prefs.pureMode,exitPureMode,
    step,
    menu,
    select,
    rotate,
    togglePlayback,
    dialog,
    closeSettings:()=>setDialog(false),
    rotateKey: prefs.rotateKey,
    cycleFinish,
    cycleSound,
  };
  useEffect(() => {
    const key = (e) => {
      if(e.key==='Escape' && ops.current.pureMode){e.preventDefault();ops.current.exitPureMode();return;}
      if(e.key==='Escape'&&ops.current.dialog&&!e.defaultPrevented&&!e.isComposing){e.preventDefault();ops.current.closeSettings();return;}
      if (
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.isComposing ||
        e.target.isContentEditable
      )
        return;
      if (e.target.closest?.('.floating-settings,.song-import') || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName))
        return;
      if ([" ", "Enter"].includes(e.key) && e.target.closest("button,a"))
        return;
      const letter = e.key.toUpperCase();
      if ([ops.current.rotateKey, "C", "S"].includes(letter)) {
        e.preventDefault();
        if (e.repeat) return;
        if (letter === ops.current.rotateKey) ops.current.rotate();
        else if (letter === "C") ops.current.cycleFinish();
        else ops.current.cycleSound();
        return;
      }
      if (
        [
          "ArrowLeft",
          "ArrowUp",
          "ArrowRight",
          "ArrowDown",
          " ",
          "Enter",
          "Escape",
        ].includes(e.key)
      )
        e.preventDefault();
      if (e.key === "ArrowLeft" || e.key === "ArrowUp") ops.current.step(-1);
      if (e.key === "ArrowRight" || e.key === "ArrowDown") ops.current.step(1);
      if (e.key === " ") ops.current.togglePlayback();
      if (e.key === "Enter") ops.current.select();
      if (e.key === "Escape") ops.current.menu();
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    const wheel = (e) => {
      e.preventDefault();
      wheelTotal.current += clamp(
        (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) *
          (e.deltaMode === 1 ? 18 : 1),
        -80,
        80,
      );
      if (Math.abs(wheelTotal.current) >= 38) {
        ops.current.step(Math.sign(wheelTotal.current));
        wheelTotal.current = 0;
      }
    };
    const nodes = [screenRef.current, wheelRef.current];
    nodes.forEach((n) =>
      n.addEventListener("wheel", wheel, { passive: false }),
    );
    return () => nodes.forEach((n) => n.removeEventListener("wheel", wheel));
  }, []);
  function wheelDown(e) {
    const b = e.currentTarget.getBoundingClientRect(),
      x = e.clientX - b.left - b.width / 2,
      y = e.clientY - b.top - b.height / 2;
    if (Math.hypot(x, y) < b.width * 0.22 || e.button !== 0) return;
    gesture.current = {
      angle: Math.atan2(y, x),
      total: 0,
      moved: 0,
      cx: b.left + b.width / 2,
      cy: b.top + b.height / 2,
    };
  }
  function wheelMove(e) {
    const g = gesture.current;
    if (!g) return;
    const angle = Math.atan2(e.clientY - g.cy, e.clientX - g.cx),
      d = wheelAngleDelta(g.angle, angle);
    g.angle = angle;
    g.total += d;
    g.moved += Math.abs(d);
    if (g.moved > 0.1) {
      setTurning(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    if (Math.abs(g.total) > 0.32) {
      step(Math.sign(g.total));
      g.total = 0;
    }
  }
  function wheelUp(e) {
    if (gesture.current?.moved > 0.1)
      suppress.current = performance.now() + 250;
    gesture.current = null;
    setTurning(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId);
  }
  const wheelClick = (fn) => (e) => {
    e.stopPropagation();
    if (performance.now() > suppress.current) fn();
  };
  function importSongs(songs){
    const plan=planSongImport(tracks,songs);
    if(plan.error){setDraftError(plan.error);setNotice(plan.error);return false;}
    setTracks(plan.tracks);setDraftError('');
    setNotice(plan.imported?`已导入 ${plan.imported} 首歌曲到 iPod，正在准备歌词。`:'歌曲已在 iPod 中。');
    if(plan.added.length){
      const controller=new AbortController();importJobs.current.add(controller);
      withConcurrency(plan.added,async song=>{
        if(controller.signal.aborted)return;
        let patch;
        try{const data=await musicRequest('lyrics',{provider:song.provider,remoteId:song.remoteId,neteaseSongId:song.neteaseSongId},AbortSignal.any([controller.signal,AbortSignal.timeout(16000)]));patch={...attachTrackLyrics({...song,...data}),lyricsChecked:true,platformLyricsChecked:true};}
        catch{patch={lyricsStatus:'unavailable',lyricsChecked:true,platformLyricsChecked:true};}
        if(!controller.signal.aborted)setTracks(list=>list.map(t=>t.id===song.id&&t.lyricsStatus==='loading'?mergeTrackLyrics(t,patch):t));
      }).finally(()=>importJobs.current.delete(controller));
    }
    return true;
  }
  function confirmSongImport(){if(importDraft.length&&importSongs(importDraft)){setImportDraft([]);setDraftOpen(false);}}
  function importPlaylist(playlist) {
    const plan = planPublicPlaylist(tracks, playlist);
    if (!plan.imported) return 0;
    try {
      saveRemoteTracks(plan.tracks);
    } catch {
      throw new Error('浏览器存储空间不足，无法保存此歌单。请清理空间后重试。');
    }
    setTracks(plan.tracks);
    setSongScope('all');
    setSelected(tracks.length);
    setView('songs');
    setOrientation('portrait');
    setHint(false);
    return plan.imported;
  }
  useEffect(()=>{
    let cancelled=false
    restoreSongs(urls.current).then(rows=>{
      if(!cancelled && rows.length)setTracks(list=>[...list,...rows.filter(r=>!list.some(t=>t.id===r.id))])
    }).catch(()=>setNotice('本地曲库读取失败'))
    return ()=>{cancelled=true}
  },[])
  async function importFiles(event){
    const files=Array.from(event.target.files)
    event.target.value=''
    if(!files.length)return
    let first=true
    try{
      await importSongsFromFiles(files,urls.current,item=>{
        setTracks(list=>list.some(t=>t.id===item.id)?list.map(t=>t.id===item.id?item:t):[...list,item])
        if(first){
          first=false;setDialog(false);setHint(false);setSongScope('all')
          setPrefs(v=>({...v,lyricsEnabled:true}));setPendingImport(item.id)
        }
      })
    }catch(e){setNotice(e.name==='QuotaExceededError'?'磁盘空间不足，无法保存音乐':e.message||'导入失败')}
  }
  function importRemote(value) {
    value = { ...value, autoLyrics:true };
    audioRef.current.pause();
    audioRef.current.currentTime=0;setTime(0);
    const existing = tracks.findIndex((t) => t.id === value.id);
    if (!value.accountLibrary && existing < 0 && tracks.filter((t) => t.provider && !t.accountLibrary && !t.publicPlaylist).length >= 100)
      throw new Error("链接收藏已达100首，请先移除不需要的歌曲。");
    setTracks((v) => {
      const found = v.find((t) => t.id === value.id);
      return found
        ? v.map((t) =>
            t.id === value.id
              ? {
                  ...mergeTrackLyrics(t, value),
                  accountLibrary: !!t.accountLibrary && !!value.accountLibrary,
                  ...(t.boundLocal ? { boundLocal: true, src: t.src } : {}),
                  ...(t.cover.startsWith("blob:") ? { cover: t.cover } : {}),
                }
              : t,
          )
        : [...v, value];
    });
    setSelected(existing >= 0 ? existing : tracks.length);
    setPrefs((v) => ({...v, lyricsEnabled:true}));
    setPendingImport(value.id);
    setView("songs");
    setOrientation("portrait");
    setDialog(false);
    setHint(false);
    setNotice(
      existing >= 0
        ? "已打开这首歌，正在准备播放。"
        : value.lyrics?.words?.length
          ? "正在自动准备歌曲和逐词歌词。"
          : "歌曲已加入，正在准备播放。",
    );
  }
  const liveMix=useRef(null);
  liveMix.current={track,remoteState,playing};
  async function prepareMixMaster(stillCurrent) {
    if(!track.provider||track.boundLocal)return;
    const current=()=>stillCurrent()&&liveMix.current.track.id===track.id;
    while(current()&&remoteRequest.current&&liveMix.current.remoteState?.status==='loading')
      await new Promise(resolve=>setTimeout(resolve,120));
    if(!current())return;
    const master=audioRef.current;
    const live=liveMix.current;
    if(sourceRef.current===track.id&&live.remoteState?.id===track.id&&live.remoteState.status==='ready'&&master.src&&!master.error)return master.src;
    let audio=freshPreparedAudio(live.track);
    if(audio?.status!=='ready'||!audio.src||master.error){
      if(!['netease','qq'].includes(track.provider))throw Error('平台播放未提供完整音频，请关联同版文件');
      audio=await resolvePlayableAudio({provider:track.provider,remoteId:track.remoteId,neteaseSongId:track.neteaseSongId},AbortSignal.timeout(180000));
    }
    if(!current())return;
    if(audio.status!=='ready'||!audio.src)throw Error(audio.status==='preview'?'试听片段无法分离，请关联完整音频':'平台暂未提供完整音频，请关联同版文件');
    const position=webPlayback.current?.id===track.id ? webClock.current.currentTime : sourceRef.current===track.id ? master.currentTime : 0;
    if(webPlayback.current?.id===track.id){
      await webAccounts.run(track.provider,'stop');
      if(!stillCurrent())return;
      webPlayback.current=null;
    }
    master.src=audio.src;
    sourceRef.current=track.id;
    master.currentTime=position||0;
    setRemoteState({id:track.id,status:'ready'});
    if(audio.persistent)setTracks(list=>list.map(t=>t.id===track.id?{...t,savedAudio:{...audio,stage:'ready'}}:t));
    if(liveMix.current.playing)master.play().catch(()=>setNotice('原曲已就绪，点击播放即可'));
    return master.src;
  }
  function bindRemote(event, requestedMode) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (
      !file.size ||
      /\.(ncm|qmc\w*|kgm|kwm)$/i.test(file.name) ||
      !(
        file.type.startsWith("audio/") ||
        /\.(mp3|flac|m4a|wav|ogg|opus|aac)$/i.test(file.name)
      )
    ) {
      setRemoteState({
        id: track.id,
        status: "unavailable",
        message: "请选择可播放的 MP3、FLAC 或 M4A 音频文件。",
      });
      return;
    }
    remoteRequest.current?.abort();
    remoteRequest.current = null;
    if(webPlayback.current?.id===track.id){
      void webAccounts.run(track.provider,'stop').catch(e=>setNotice(e.message));
      webPlayback.current=null;
    }
    const src = URL.createObjectURL(file);
    urls.current.push(src);
    audioRef.current.pause();
    audioRef.current.removeAttribute("src");
    audioRef.current.load();
    sourceRef.current = null;
    setTime(0);
    if(requestedMode)setResumeMix({src,mode:requestedMode});
    setTracks((list) =>
      list.map((t) =>
        t.id === track.id ? { ...t, src, boundLocal: true, autoLyrics:true, autoLyricsState:undefined } : t,
      ),
    );
    setRemoteState({
      id: track.id,
      status: "local",
      message: "已关联本地音频。",
    });
    setPrefs((v) => ({...v,lyricsEnabled:true}));
    setPendingImport(track.id);
  }
  const settingsRows = [
    ["Clicker", prefs.clicks ? "On" : "Off"],
    ["My Collection", ""],
    ["Cover Flow", ""],
  ];
  const coverAnalysis=useCoverFont(track.cover,track.artist,track.album);
  const activeFontId=(prefs.followCoverFont && !coverAnalysis?.match?.review && coverAnalysis?.match?.ids[0]) || prefs.lyricsFont;
  const lyricFont = LYRIC_FONTS.find(font => font.id === activeFontId);
  const insideFontScale = activeFontId === 'neon' ? .45 : 1;
  // Alignment upgrades timing in the background. Never hide an existing lyric
  // source just because a platform only allows playback in its own player.
  const insideLyricProps = {
    words,
    untimedText: track.lyricsSource?.format === 'plain' ? track.lyricsSource.text : undefined,
    processingLabel: autoLyricsBusy(track) ? autoLyricsLabel(track) : null,
    automatic: automaticLyricsEnabled(track),
    timingActionLabel: autoLyricsLabel(track),
    offsetMs: track.lyricOffsetMs || 0,
    granularity: track.lyrics?.granularity || 'word',
    emptyLabel: track.lyricsStatus === 'loading' ? '正在获取歌词…'
      : track.lyricsStatus === 'instrumental' ? '纯音乐，无歌词'
      : track.lyricsStatus === 'untimed' ? '歌词已读取，点击补充时间标记' : undefined,
    audioRef:controlsViaPlatform?webClock:audioRef,
    time,
    playing,
    emphasis: prefs.lyricsEmphasis && (track.lyrics?.kind !== 'demo' || wordChoice.mode === 'manual'),
    emphasisSelection: wordChoice.mode,
    emphasisIndices: wordChoice.indices,
    colorSelection: wordChoice.colorMode,
    colorIndices: wordChoice.colorIndices,
    emphasisScale: prefs.lyricsEmphasisScale,
    normalScale: prefs.lyricsTextScale,
    weight: prefs.lyricsWeight,
    scaleX: prefs.lyricsScaleX,
    scaleY: prefs.lyricsScaleY,
    emphasisFont: prefs.lyricsEmphasisFont,
    emphasisBaseSize: 43.2,
    reveal: prefs.lyricsReveal,
    emphasisMode: prefs.lyricsEmphasisMode,
    emphasisSeed: `${track.provider ? track.id : track.title + '|' + track.artist}|${prefs.lyricsEmphasisSeed}`,
    accent: prefs.lyricsAccent,
    style: {
      fontSize: 43.2 * insideFontScale,
      lineHeight: `${48.816 * insideFontScale}px`,
      fontFamily: lyricFont?.family,
      fontWeight: lyricFont?.weight || 400,
    },
  };
  function seekInsideLyrics(seconds) {
    if (!canSeek) return;
    if(controlsViaPlatform){
      webClock.current.update({time:seconds,duration,playing:false,precise:true,sampledAt:Date.now()});
      void webCommand('seek',{time:seconds});
    }
    else audioRef.current.currentTime = seconds;
    setTime(seconds);
  }
  const isPreview = track.provider && remoteState?.id === track.id && remoteState.status === 'preview';
  const floatingPlayer = useDesktopFloating(() => {
    const { audioRef: _, time: _time, playing: _playing, ...lyricProps } = insideLyricProps;
    const { floatingOrientation, floatingSize, finish, lyricsFont, lyricsBackground, lyricsColor, lyricsOutlineColor } = prefs;
    const audio = audioRef.current;
    const currentTime = controlsViaPlatform ? webClock.current.currentTime : audio?.currentTime ?? time;
    const isPlaying = controlsViaPlatform ? playing : hasTrack && audio && !audio.paused;
    return {
      prefs: { floatingOrientation, floatingSize, finish, lyricsFont:activeFontId, lyricsBackground, lyricsColor, lyricsOutlineColor },
      track: { id: track.id, lyricsStatus: track.lyricsStatus },
      lyricProps,
      hasTrack, isPreview: !!isPreview, time: currentTime, duration, canSeek,
      playing: !!isPlaying, playbackRate: audio?.readyState >= 3 && !audio.seeking ? audio.playbackRate : 0,
    };
  }, command => {
    switch (command.type) {
      case 'toggle': togglePlayback(); break;
      case 'previous': nextTrack(-1); break;
      case 'next': nextTrack(1); break;
      case 'seek': seekInsideLyrics(Math.min(command.time, duration)); break;
    }
  }, prefs.floatingAuto);
  return (
    <>
    <main
      data-mobile={import.meta.env.MODE==="mobile"||undefined}
      onDragStart={e=>{if(!e.target.closest('input,textarea,[contenteditable="true"]'))e.preventDefault();}}
      tabIndex={-1}
      onPointerDownCapture={e=>{if(dialog&&!e.target.closest('.floating-settings')&&dialogRef.current?.contains(document.activeElement))e.currentTarget.focus({preventScroll:true});}}
      data-lyric-font={activeFontId}
      className={`app ${lyricsActive ? "lyrics-active" : ""} ${phoneLyrics ? "phone-lyrics" : ""} ${externalLyrics ? `lyrics-${layout.mode}` : ""} ${prefs.pureMode?'pure-mode':''}`}
      onPointerMove={prefs.pureMode?revealUnlock:undefined}
      onPointerDown={prefs.pureMode?e=>{if(!e.target.closest('.device-frame'))revealUnlock();}:undefined}
      style={{'--lyrics-paper':prefs.lyricsBackground,'--lyrics-ink':prefs.lyricsColor,'--lyrics-outline':prefs.lyricsOutlineColor,'--chrome-ink':accentForPaper('#343631',prefs.lyricsBackground),'--lyrics-font':lyricFont?.family}}
    >
      {navigator.windowControlsOverlay && <div className="desktop-drag-strip" aria-hidden="true"/>}
      <header className="page-header">
        <CadovellLogo />
        <nav className="page-tools" aria-label="播放器工具">
          {webAccounts.local && <div className="vocal-controls" ref={mixControlsRef}>
            <button className={`vocal-tool ${separation.busy?'is-busy':''}`} onClick={()=>{setMixLoaded(true);setMixOpen(v=>!v);}} aria-expanded={mixOpen} aria-controls={mixLoaded?'playback-mix-controls':undefined} aria-label="人声分离" title="人声分离" disabled={!hasTrack}><Waveform size={20} weight="light"/></button>
            {mixLoaded && <Suspense fallback={null}><PlaybackMix key={`${track.id}:${trackAudioKey(track)}`} open={mixOpen} track={track} masterRef={audioRef} onBind={bindRemote} prepareMaster={prepareMixMaster} resume={resumeMix && resumeMix.src===track.src?resumeMix.mode:null} consumeResume={()=>setResumeMix(null)} separation={separation} volume={prefs.volume}/></Suspense>}
          </div>}
          <button onClick={enterPureMode} aria-label="开启纯净模式" title="纯净模式"><LockSimple size={19}/></button>
          <button
            onClick={toggleLyrics}
            aria-label={prefs.lyricsEnabled ? "隐藏歌词" : "显示歌词"}
            aria-pressed={prefs.lyricsEnabled}
            title="歌词开关"
          >
            <Subtitles
              size={20}
              weight={prefs.lyricsEnabled ? "regular" : "light"}
            />
          </button>
          <button
            onClick={rotate}
            aria-label={landscape ? "竖起播放器" : "横放播放器"}
            title={`横竖切换 · ${prefs.rotateKey}`}
          >
            <ArrowClockwise size={19} weight="light" />
          </button>
          <button
            onClick={() => openSettings()}
            aria-label="播放器设置"
            title="外观、声音与操作"
          >
            <GearSix size={20} weight="light" />
          </button>
          <button
            onClick={() => openSettings("music")}
            aria-label="导入音乐与管理收藏"
            title="你的音乐"
          >
            <Plus size={21} weight="light" />
          </button>
          <button className="song-favorite-tool" disabled={!hasTrack} onClick={()=>favoriteSong(track)} aria-label={isSongFavorite(songFavorites,track)?'取消收藏当前歌曲':'收藏当前歌曲'} aria-pressed={isSongFavorite(songFavorites,track)} title={isSongFavorite(songFavorites,track)?'取消收藏当前歌曲':'收藏当前歌曲'}><Heart size={20} weight={isSongFavorite(songFavorites,track)?'fill':'light'}/></button>
        </nav>
      </header>
      {prefs.pureMode && <button className={`pure-unlock ${unlockVisible?'is-visible':''}`} onClick={exitPureMode} aria-label="退出纯净模式"><LockSimpleOpen size={16}/><span>退出纯净模式</span><kbd>Esc</kbd></button>}
      <section className="player-stage" aria-label="iPod 风格音乐播放器">
        {externalLyrics && (
          <LyricsSurface
            key={track.id}
            {...insideLyricProps}
            className="page-lyrics"
            emphasisBaseSize={layout.font}
            flow={layout.mode === "center"}
            emphasisArea={layout.emphasisArea}
            onImport={track.autoLyrics ? retryAutomaticLyrics : () => openSettings("lyrics")}
            style={{
              left: layout.area.left,
              top: layout.area.top,
              width: layout.area.width,
              height: layout.area.height,
              fontSize: layout.font*(activeFontId==="neon"?.45:1),
              fontFamily:lyricFont?.family,
              fontWeight:lyricFont?.weight||400,
              lineHeight: `${layout.lineHeight*(activeFontId==="neon"?.45:1)}px`,
              textAlign: layout.area.align,
            }}
          />
        )}
        <div
          className={`device-frame ${landscape ? "landscape" : "portrait"}`}
          style={{
            "--device-scale": scale,
            ...(useLyricLayout ? { left: layout.x, top: layout.y } :
              import.meta.env.MODE==='mobile' && phonePortrait ? {left:'50%'} : viewport.width < 900 ? { left: (viewport.width - 80) / 2 } : {}),
          }}
          data-orientation={orientation}
          data-view={view}
          data-finish={prefs.finish}
          data-gravity={gravity.enabled ? gravity.status : "off"}
          data-lyrics-mode={prefs.lyricsEnabled ? layout.mode : "off"}
        >
          <img
            className="device-skin"
            src={`/assets/device-${prefs.finish}.webp`}
            fetchPriority="high"
            decoding="async"
            alt={`${FINISHES.find((f) => f.id === prefs.finish).name}铝合金机身，圆形转轮`}
            draggable="false"
          />
          <div className="screen-aperture" ref={screenRef}>
            <div
              className={`lcd-viewport ${!(insideLyrics&&view==='now')?'nano-native':''} ${view === "now" ? "now-theme" : ""} ${insideLyrics && view === "now" ? "lcd-lyrics" : ""}`}
              data-screen={view}
            >
              {!(insideLyrics && view === "now") && (
                <div className="status-bar">
                  {(() => {const Icon=shuffleMode?Shuffle:Repeat;return <Icon
                    size={14}
                    weight="bold"
                    className={view==='flow'||view==='now'?'':'hidden-status'}
                    aria-hidden="true"
                  />;})()}
                  <span>
                    {view === "flow"
                      ? clock
                      : view === "menu"
                        ? "Cadovell"
                        : view === "songs"
                          ? songScope==='favorites'?'我的收藏':"音乐"
                          : view === "settings"
                            ? "设置"
                            : clock}
                  </span>
                  <span className="status-right">
                    {playing ? (
                      <Play size={10} weight="fill" aria-label="正在播放" />
                    ) : (
                      <Pause size={10} weight="fill" aria-label="已暂停" />
                    )}
                    <NativeBattery/>
                  </span>
                </div>
              )}
              {!hasTrack&&(view==='now'||view==='flow')&&<div className="empty-player"><MusicNotes size={34} weight="light"/><button onClick={()=>openSettings('music')}>导入音乐</button></div>}
              {view === "flow" && hasTrack && (
                <div
                  className="cover-flow"
                  onPointerDown={(e) => {
                    coverGesture.current = { x: e.clientX, moved: false };
                  }}
                  onPointerMove={(e) => {
                    const g = coverGesture.current;
                    if (!g) return;
                    if (Math.abs(e.clientX - g.x) > 24 * scale) {
                      step(e.clientX < g.x ? 1 : -1);
                      g.x = e.clientX;
                      g.moved = true;
                    }
                  }}
                  onPointerUp={() => {
                    if (coverGesture.current?.moved)
                      suppress.current = performance.now() + 250;
                    coverGesture.current = null;
                  }}
                  onPointerCancel={() => {
                    coverGesture.current = null;
                  }}
                  onPointerLeave={() => {
                    coverGesture.current = null;
                  }}
                >
                  <div
                    className="cover-perspective"
                    role="listbox"
                    tabIndex={0}
                    aria-label="专辑封面"
                    aria-activedescendant={`cover-${browsed.id}`}
                    onKeyDown={(e) => {
                      if (
                        ["ArrowLeft", "ArrowRight", "Enter"].includes(e.key)
                      ) {
                        e.preventDefault();
                        e.stopPropagation();
                        if (e.key === "Enter") startTrack(selected);
                        else step(e.key === "ArrowLeft" ? -1 : 1);
                      }
                    }}
                  >
                    {tracks.map((item, i) => {
                      const d = i - selected,
                        a = Math.abs(d);
                      if (a > 5) return null;
                      return (
                        <button
                          key={item.id}
                          id={`cover-${item.id}`}
                          role="option"
                          aria-selected={d === 0}
                          aria-label={`${item.title} — ${item.artist}`}
                          tabIndex={-1}
                          className={`flow-cover ${d === 0 ? "selected" : ""}`}
                          style={{
                            "--x":
                              d === 0 ? 0 : Math.sign(d) * (94 + (a - 1) * 34),
                            "--z": d === 0 ? 0 : -a * 11,
                            "--turn": d === 0 ? 0 : -Math.sign(d) * 64,
                            zIndex: 10 - a,
                            opacity: a > 4 ? 0 : 1,
                            visibility: a > 4 ? "hidden" : "visible",
                          }}
                          onClick={() => {
                            if (performance.now() < suppress.current) return;
                            if (d === 0) startTrack(i);
                            else {
                              setSelected(i);
                              tick();
                            }
                          }}
                        >
                          <NativeArtwork src={item.cover} alt="" />
                        </button>
                      );
                    })}
                  </div>
                  <div className="album-label" aria-live="polite">
                    <strong>{browsed.album}</strong>
                    <span>{browsed.artist}</span>
                  </div>
                </div>
              )}
              {view === "now" && insideLyrics && (
                <>
                  {isPreview && <span className="inside-source-badge">试听</span>}
                  <LyricsSurface
                    key={track.id}
                    {...insideLyricProps}
                    className="inside-lyrics"
                    alignEdges={phoneLyrics}
                    onImport={track.autoLyrics ? retryAutomaticLyrics : () => openSettings("lyrics")}
                  />
                  <input
                    className="lyric-progress"
                    type="range"
                    aria-label="歌词播放进度"
                    min="0"
                    max={duration || 48}
                    disabled={!canSeek}
                    step=".1"
                    value={Math.min(time, duration || 48)}
                    style={{ "--fill": `${(100 * time) / (duration || 48)}%` }}
                    onChange={event => seekInsideLyrics(Number(event.currentTarget.value))}
                  />
                </>
              )}
              {view === "now" && hasTrack && !insideLyrics && (
                <div className="now-playing">
                  <button
                    className="now-artwork"
                    onClick={togglePlayback}
                    aria-label={playing ? "暂停播放" : "继续播放"}
                  >
                    <NativeArtwork
                      key={track.cover}
                      src={track.cover}
                      alt={`${track.album} 专辑封面`}
                      draggable="false"
                    />
                  </button>
                  <div className="song-label" aria-live="polite">
                    <span className="native-artist" title={track.artist}>{track.artist}</span>
                    <strong title={track.title}>{track.title}</strong>
                    <span className="native-album" title={track.album}>{track.album}</span>
                    {track.provider && remoteState?.id === track.id && remoteState.status!=='ready' && (
                      <span className="song-source-state">
                        {remoteState.status === "loading"
                          ? "连接中…"
                          : remoteState.status === "preview"
                            ? "试听片段"
                            : remoteState.status === "restricted"
                              ? "需在原平台播放或关联音频"
                              : remoteState.status === "unavailable"
                                ? "音源暂时无法读取"
                              : ""}
                      </span>
                    )}
                  </div>
                  <div
                    className={`playback-strip ${control === "volume" ? "volume-strip" : ""}`}
                  >
                    {control === "volume" ? (
                      <>
                        <SpeakerLow size={14} weight="fill" />
                        <input
                          aria-label="音量"
                          type="range"
                          min="0"
                          max="1"
                          step=".01"
                          value={prefs.volume}
                          onChange={(e) =>
                            setPrefs((v) => ({
                              ...v,
                              volume: Number(e.target.value),
                            }))
                          }
                          style={{ "--fill": `${prefs.volume * 100}%` }}
                        />
                        <SpeakerHigh size={14} weight="fill" aria-hidden="true"/>
                      </>
                    ) : (
                      <>
                        <span>{formatTime(time)}</span>
                        <input
                          aria-label="播放进度"
                          disabled={!canSeek}
                          type="range"
                          min="0"
                          max={duration || 48}
                          step=".1"
                          value={Math.min(time, duration || 48)}
                          onChange={(e) => {
                            const t = Number(e.target.value);
                            seekInsideLyrics(t);
                          }}
                          style={{
                            "--fill": `${(100 * time) / (duration || 48)}%`,
                          }}
                        />
                        <span>-{formatTime(Math.max(0, duration - time))}</span>
                      </>
                    )}
                  </div>
                  {control === "seek" && (
                    <span className="control-caption">Seek</span>
                  )}
                </div>
              )}
              {(view === "menu" || view === "songs" || view === "settings") && (
                <div className={`device-menu ${view==='menu'?'native-main-menu':''}`} data-expanded={view==='menu'&&musicExpanded} key={view} tabIndex={-1}>
                  {view === "menu" &&
                    menuItems.map((item, i) => (
                      <button
                        key={item.id}
                        className={menuIndex === i ? "highlight" : ""}
                        data-playlist-child={item.child || undefined}
                        aria-expanded={item.id==='music'&&platformPlaylists.length?musicExpanded:undefined}
                        onPointerEnter={() => setMenuIndex(i)}
                        onClick={() => chooseMenu(i)}
                      >
                        <span>{item.label}</span>
                        {(menuIndex===i||item.id==='music'&&platformPlaylists.length>0)&&item.id!=='shuffle'&&
                          <CaretRight size={14} weight="bold" style={item.id==='music'&&musicExpanded?{transform:'rotate(90deg)'}:undefined}/>}
                      </button>
                    ))}
                  {view==='songs'&&songScope!=='favorites'&&Object.keys(webPlaylists).length>0&&
                    <select className="ipod-playlist-select" aria-label="iPod 歌单" value={songScope} onChange={event=>setSongScope(event.target.value)}>
                      <option value="all">所有歌曲</option>
                      {Object.entries(webPlaylists).map(([id,list])=><option key={id} value={id}>{list.name}</option>)}
                    </select>}
                  {view === "songs" &&
                    shownSongIndices.map(i => {const item=tracks[i];return (
                      <div className="song-menu-row" key={item.id}>
                      <button
                        className={`song-select ${selected === i ? "highlight" : ""}`}
                        ref={(node) => {
                          if (node && selected === i) {
                            const p = node.closest('.device-menu');
                            if (node.offsetTop < p.scrollTop)
                              p.scrollTop = node.offsetTop;
                            else if (
                              node.offsetTop + node.offsetHeight >
                              p.scrollTop + p.clientHeight
                            )
                              p.scrollTop =
                                node.offsetTop +
                                node.offsetHeight -
                                p.clientHeight;
                          }
                        }}
                        onPointerEnter={() => setSelected(i)}
                        onClick={() => startTrack(i)}
                      >
                        <span>{item.title}</span>
                        {i === active && playing ? (
                          <Play size={11} weight="fill" />
                        ) : (
                          <CaretRight size={14} weight="bold" />
                        )}
                      </button>
                      <button className={`song-favorite ${selected===i?'highlight':''}`} aria-label={`${isSongFavorite(songFavorites,item)?'取消收藏':'收藏'} ${item.title}`} aria-pressed={isSongFavorite(songFavorites,item)} onClick={()=>favoriteSong(item)}><Heart size={13} weight={isSongFavorite(songFavorites,item)?'fill':'regular'}/></button>
                      </div>
                    );})}
                  {view==='songs'&&songScope==='favorites'&&!favoriteIndices.length&&<p className="song-menu-empty">还没有收藏的歌曲</p>}
                  {view==='songs'&&pendingPlaylist&&songScope===pendingPlaylist&&<p className="song-menu-empty" role="status">正在读取歌单…</p>}
                  {view==='songs'&&songScope==='all'&&!tracks.length&&<p className="song-menu-empty">暂无歌曲</p>}
                  {view === "settings" &&
                    settingsRows.map(([label, value], i) => (
                      <button
                        key={label}
                        className={menuIndex === i ? "highlight" : ""}
                        onPointerEnter={() => setMenuIndex(i)}
                        onClick={() => chooseSetting(i)}
                      >
                        <span>{label}</span>
                        <span>
                          {value || <CaretRight size={14} weight="bold" />}
                        </span>
                      </button>
                    ))}
                </div>
              )}
              {view==='menu'&&<div className="native-menu-preview" aria-hidden="true">
                {(() => {const Icon=menuItems[menuIndex]?.Icon||MusicNotes;return <Icon size={48} weight="bold"/>;})()}
                <span>{menuItems[menuIndex]?.provider ? menuItems[menuIndex].label :
                  menuItems[menuIndex]?.id==='now'?track.title:menuItems[menuIndex]?.id==='settings'?'设置':`${menuItems[menuIndex]?.id==='favorites'?favoriteIndices.length:tracks.length} 首歌曲`}</span>
              </div>}
            </div>
          </div>
          <div
            className={`click-wheel ${turning ? "is-turning" : ""}`}
            ref={wheelRef}
            role="group"
            aria-label="圆形转轮：拖动或滚动选歌"
            onPointerDown={wheelDown}
            onPointerMove={wheelMove}
            onPointerUp={wheelUp}
            onPointerCancel={wheelUp}
            style={{'--wheel-ring':`url("/assets/wheels/${prefs.finish}-ring.png")`}}
          >
            <span className="wheel-socket" aria-hidden="true"/>
            <img className="wheel-face" src={`/assets/wheels/${prefs.finish}-ring.webp`} decoding="async" alt="" draggable="false" aria-hidden="true"/>
            <img className="wheel-cap" src={`/assets/wheels/${prefs.finish}-center.webp`} decoding="async" alt="" draggable="false" aria-hidden="true"/>
            <button
              className="wheel-menu"
              aria-label="返回菜单"
              title="MENU · Esc"
              onClick={wheelClick(menu)}
            />
            <button
              className="wheel-previous"
              aria-label="上一首"
              title="上一首"
              onClick={wheelClick(() =>
                view === "flow" || view === "songs" ? step(-1) : nextTrack(-1),
              )}
            />
            <button
              className="wheel-next"
              aria-label="下一首"
              title="下一首"
              onClick={wheelClick(() =>
                view === "flow" || view === "songs" ? step(1) : nextTrack(1),
              )}
            />
            <button
              className="wheel-play" disabled={!hasTrack}
              aria-label={playing ? "暂停" : "播放"}
              title="播放 / 暂停 · Space"
              onClick={wheelClick(togglePlayback)}
            />
            <button
              className="wheel-center"
              aria-label={
                view === "flow" || view === "songs"
                  ? "播放选中歌曲"
                  : "选择 / 切换进度和音量"
              }
              title="选择 · Enter"
              onClick={wheelClick(select)}
            />
          </div>
        </div>
      </section>
      <p className={`usage-hint ${hint ? "visible" : ""}`}>
        {view==="flow" ? "滚动浏览 · 点击封面播放" : "转动转轮 · 按下播放"}
      </p>
      <p className={`notice ${notice ? "visible" : ""}`} role="status">
        {notice}
      </p>
      <SongImport items={importDraft} open={draftOpen} onClose={()=>setDraftOpen(false)} onReorder={setImportDraft} onRemove={song=>{setImportDraft(list=>list.filter(s=>s.id!==song.id));setDraftError('');}} onConfirm={confirmSongImport} error={draftError}/>
      <audio
        ref={audioRef}
        preload="metadata"
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onSeeked={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          if (Number.isFinite(e.currentTarget.duration))
            setDuration(e.currentTarget.duration);
        }}
        onPlaying={() => {
          setPlaying(true);
          if(neteaseConnection.account?.officialSong) {
            void neteaseRequest('official/stop',{}).then(()=>{
              neteaseConnection.setAccount(current=>current?.official?{...current,officialSong:null}:current);
            }).catch(()=>{});
          }
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => nextTrack(1)}
        onError={() => {
          setPlaying(false);
          if (audioRef.current?.getAttribute("src")) {
            if (track.provider && sourceRef.current === track.id) {
              if(import.meta.env.MODE!=='mobile' && track.webProvider&&!track.boundLocal){
                if(!remoteRequest.current)void startTrack(active,false,false,track,true);
                return;
              }
              setRemoteState({
                id: track.id,
                status: "unavailable",
                message: track.boundLocal
                  ? "关联的音频无法播放，请更换音频文件。"
                  : "平台音源暂时无法播放，可重试或在原平台打开。",
              });
              openSettings("music");
            } else setNotice("音频无法读取，请换一个文件。");
          }
        }}
      />
      <dialog
        ref={dialogRef}
        className="collection-dialog floating-settings"
        aria-labelledby="settings-title"
        aria-modal="false"
        onCancel={(e) => {
          e.preventDefault();
          setDialog(false);
        }}
      >
        <div className="settings-window">
        <div className="dialog-heading" {...floatingSettings.headingProps}>
          <button type="button" className="settings-drag-handle" aria-label="移动设置浮窗" aria-describedby="floating-settings-help" {...floatingSettings.handleProps}><DotsSix size={18}/></button>
          <span id="floating-settings-help" className="floating-help">拖动标题栏移动，方向键微调，Shift 加速。双击手柄或按 Home 回到中央。</span>
          <div>
            <h1 id="settings-title">设置</h1>
          </div>
          <button className="settings-close" onClick={() => setDialog(false)} aria-label="关闭音乐收藏">
            <X size={20} weight="light" />
          </button>
        </div>
        <div className="settings-scroll">
        {dialog && <Suspense fallback={<p className="settings-loading" role="status">设置加载中…</p>}><PlayerSettings
          separation={separation}
          onVocalPreview={()=>audioRef.current?.pause()}
          open={dialog}
          tab={settingsTab}
          setTab={setSettingsTab}
          coverAnalysis={coverAnalysis}
          prefs={prefs}
          setPrefs={setPrefs}
          phonePortrait={phonePortrait}
          chooseMobileLyricOrientation={chooseMobileLyricOrientation}
          previewSound={previewSound}
          track={track}
          hasTrack={hasTrack}
          selectableWords={selectableWords}
          wordChoice={wordChoice}
          changeWordChoice={changeWordChoice}
          wordChoiceKey={wordChoiceKey}
          importRemote={importRemote} importFiles={importFiles}
          importPlaylist={importPlaylist}
          playlistTracks={tracks.filter(item => item.publicPlaylist)}
          playPlaylistSong={id => {
            const index = tracks.findIndex(item => item.id === id);
            if (index < 0) return;
            setDialog(false);
            startTrack(index);
          }}
          neteaseConnection={neteaseConnection}
          webAccounts={webAccounts}
          onWebSong={playWebSong}
          onNeteaseImport={song=>importSongs([song])}
          onOfficialNeteasePlay={()=>{
            audioRef.current?.pause();
            if(webPlayback.current){
              void webAccounts.run(webPlayback.current.provider,'stop').catch(e=>setNotice(e.message));
              webPlayback.current=null;setPlaying(false);setRemoteState(null);
            }
          }}
          importDraft={importDraft}
          openImportDraft={()=>setDraftOpen(true)}
          importedSongs={tracks.filter(t=>t.provider&&!t.accountLibrary).map(t=>t.id)}
          onNeteaseChange={(logout)=>{
            remoteRequest.current?.abort();
            setTracks(list=>list.map(t=>t.provider==='netease'?{...t,preparedAudio:undefined,...(t.autoLyricsState?.stage==='error'?{autoLyricsState:undefined}:{})}:t));
            if(logout&&track.provider==='netease'&&!track.boundLocal&&!freshPreparedAudio(track)?.persistent){audioRef.current?.pause();audioRef.current?.removeAttribute('src');audioRef.current?.load();sourceRef.current=null;setRemoteState(null);}
          }}
          refreshLyrics={() => refreshLyrics()}
          retryAutomaticLyrics={retryAutomaticLyrics}
          setLyricOffset={(value) =>
            setTracks((list) =>
              list.map((t) =>
                t.id === track.id
                  ? { ...t, lyricOffsetMs: normalizeLyricOffset(value) }
                  : t,
              ),
            )
          }
          alignmentSrc={track.local || track.boundLocal ? track.src :
            sourceRef.current === track.id && remoteState?.status === 'ready' ? audioRef.current?.currentSrc : null}
          applyAlignment={(source, offset) => {
            if (source.origin === 'aligned' && track.lyricsSource?.origin !== 'aligned')
              alignmentBackups.current.set(track.id, { source:track.lyricsSource, offset:track.lyricOffsetMs || 0 });
            if (source.origin !== 'aligned') alignmentBackups.current.delete(track.id);
            setTracks((list) => list.map((t) => t.id === track.id ? {
              ...t, ...attachTrackLyrics({ ...t, lyricsSource: source }), lyricOffsetMs: offset, autoLyrics:false, autoLyricsState:undefined,
            } : t));
            setNotice(source.origin === 'aligned' ? '本机对齐已应用，请播放试听。' : '已恢复原歌词时间。');
          }}
          alignmentBackup={alignmentBackups.current.get(track.id)}
          enterPureMode={enterPureMode}
          bindRemote={bindRemote}
          gravity={gravity}
          rotate={rotate}
          floatingPlayer={floatingPlayer}
        /></Suspense>}
        </div>
        </div>
      </dialog>
    </main>
    </>
  );
}
