import { useEffect, useRef, useState } from 'react';
import { localTifaAvailable } from './local-tifa-client.js';
import { alignedSource } from './audio-alignment.js';
import { analysisErrorMessage } from './recognition.js';
import { lyricWordParts } from './lyrics.js';
import { attachTrackLyrics } from './track-lyrics.js';
import { musicRequest, resolvePlayableAudio } from './cloud-music.js';
import { freshPreparedAudio } from './prepared-audio.js';
const ENGINE_VERSION=14;
export const automaticLyricsEnabled = (track) => !!(track.local || track.provider) && (track.autoLyrics !== false || (!!track.lyricsSource && track.lyrics?.granularity !== 'word'));
export const autoLyricsBusy = (track) => ['fetching','waiting','preparing','download','analysis','retrying'].includes(track?.autoLyricsState?.stage);
export function autoLyricsLabel(track) {
  const state = track.autoLyricsState;
  if (!state) return null;
  if (state.stage === 'error') return state.error;
  if (state.stage === 'fetching') return '正在匹配平台原歌词…';
  if (state.stage === 'download') return '正在准备逐词歌词…';
  if (state.stage === 'retrying') return '正在自动重新准备歌词…';
  if (autoLyricsBusy(track)) return `正在自动对齐歌词…${Number.isFinite(state.progress) ? ` ${Math.round(state.progress)}%` : ''}`;
  return null;
}
export function useAutomaticLyrics(tracks, setTracks, playback, backups) {
  const [canUseTifa,setTifaCheck]=useState(null);
  const hasLegacyAlignment=tracks.some(track=>track.lyricsSource?.origin==='aligned' &&
    !track.lyricsSource.engine && track.lyricsSource.referenceSource);
  useEffect(()=>{
    if (!hasLegacyAlignment) return;
    let alive=true;
    localTifaAvailable().then(async available=>{
      if (!available || !alive) return;
      const engine=await import('./lyric-language.js');
      if (alive) setTifaCheck(()=>engine.canUseTifa);
    }).catch(()=>{});
    return()=>{alive=false;};
  },[hasLegacyAlignment]);
  const pending = useRef(new Map());
  useEffect(() => () => { pending.current.forEach((job) => job.abort()); pending.current.clear(); }, []);
  useEffect(() => {
    for (const [id, job] of pending.current) {
      const current = tracks.find((t) => t.id === id);
      if (!current || !automaticLyricsEnabled(current) || current.lyricsSource !== job.source || current.boundLocal && job.kind==='audio') { job.abort(); pending.current.delete(id); }
    }
    for (const track of tracks) {
      if(canUseTifa && automaticLyricsEnabled(track) && track.lyricsSource?.origin==='aligned' && !track.lyricsSource.engine && track.lyricsSource.referenceSource){
        const original=attachTrackLyrics({...track,lyricsSource:track.lyricsSource.referenceSource});
        if(canUseTifa(original.lyrics?.words)){
          setTracks(list=>list.map(t=>t.id===track.id&&t.lyricsSource===track.lyricsSource?{...t,...original,autoLyricsState:undefined}:t));continue;
        }
      }
      if (automaticLyricsEnabled(track) && track.lyricsSource?.origin==='aligned' && !track.lyricsSource.referenceSource) {
        setTracks((list)=>list.map(t=>t.id===track.id?{...t,lyricsSource:undefined,lyrics:undefined,lyricsChecked:false,lyricsStatus:'unavailable',platformLyricsChecked:false,autoLyricsState:undefined}:t));continue;
      }
      if (automaticLyricsEnabled(track) && track.autoLyricsState?.stage === 'error' && track.autoLyricsState.engineVersion !== ENGINE_VERSION) {
        setTracks((list) => list.map((t) => t.id === track.id ? {...t,autoLyricsState:{stage:'waiting',attempt:0}} : t));
        continue;
      }
      if (!automaticLyricsEnabled(track) || track.lyricsStatus === 'loading' || pending.current.has(track.id) || ['error','retrying'].includes(track.autoLyricsState?.stage)) continue;
      const source=track.lyricsSource;
      const trusted=source?.referenceSource || ['netease','qq','manual','sidecar'].includes(source?.origin);
      if(!track.platformLyricsChecked && !trusted){
        if(!track.provider && (!track.artist || track.artist==='Local collection')){
          setTracks(list=>list.map(t=>t.id===track.id?{...t,platformLyricsChecked:true}:t));continue;
        }
        const controller=new AbortController();controller.source=source;pending.current.set(track.id,controller);
        setTracks(list=>list.map(t=>t.id===track.id?{...t,autoLyricsState:{stage:'fetching'}}:t));
        const body=track.provider?{provider:track.provider,remoteId:track.remoteId}:{title:track.title,artist:track.artist,album:track.album,duration:track.durationHint || 0};
        Promise.resolve().then(()=>{controller.signal.throwIfAborted();return musicRequest('lyrics',body,AbortSignal.any([controller.signal,AbortSignal.timeout(16000)]));}).then(data=>{
          if(controller.signal.aborted)return;
          setTracks(list=>list.map(t=>{
            if(t.id!==track.id || t.lyricsSource!==source)return t;
            const parsed=attachTrackLyrics({...t,...data,lyricsSource:data.lyricsSource});
            const hasLyrics = parsed.lyrics || parsed.lyricsStatus === 'instrumental' ||
              (parsed.lyricsStatus === 'untimed' && !t.lyrics?.words?.length);
            return {...t,...(hasLyrics ? parsed : {}),platformLyricsChecked:true,autoLyricsState:undefined};
          }));
        }).catch(()=>{if(!controller.signal.aborted)setTracks(list=>list.map(t=>t.id===track.id?{...t,platformLyricsChecked:true,autoLyricsState:undefined}:t));})
          .finally(()=>{if(pending.current.get(track.id)===controller)pending.current.delete(track.id);});
        continue;
      }
      if (track.lyrics?.granularity === 'word' || track.lyricsStatus === 'instrumental') {
        if (track.autoLyricsState?.stage !== 'ready') setTracks((list) => list.map((t) => t.id === track.id ? { ...t, autoLyricsState:{stage:'ready'} } : t));
        continue;
      }
      const words = track.lyrics?.words || (track.lyricsSource?.format === 'plain' ? track.lyricsSource.text.split(/\r?\n/u).flatMap(line=>lyricWordParts(line).map((word,i)=>({...word,breakBefore:i===0}))) : []);
      let lastStage, lastUpdate = 0;
      const update = (state) => {
        const now = performance.now();
        if (state.stage === lastStage && now - lastUpdate < 160) return;
        lastStage = state.stage; lastUpdate = now;
        setTracks((list) => list.map((t) => t.id === track.id ? { ...t, autoLyricsState:state } : t));
      };
      const fail = (message, retryable, audioResult) => {
        const attempt = track.autoLyricsState?.attempt || 0;
        update(retryable && attempt < 2
          ? {stage:'retrying',engineVersion:ENGINE_VERSION,attempt:attempt + 1,retryAt:Date.now() + 1000 * 2 ** attempt}
          : {stage:'error',engineVersion:ENGINE_VERSION,attempt,error:message,...(audioResult?{audioResult}:{})});
      };
      if (!words.length) { fail('没有匹配到平台原歌词，已停止听写生成。',!!(track.provider || track.artist && track.artist!=='Local collection'));continue; }
      const prepared=freshPreparedAudio(track);
      const src = track.local || track.boundLocal ? track.src : prepared?.status==='ready'?prepared.src:playback?.id === track.id && playback.status === 'ready' ? playback.src : null;
      const status=prepared?.status || (playback?.id===track.id?playback.status:null);
      const prioritizeNative=!!track.webProvider && !track.boundLocal && !!track.provider;
      if (!src && !prioritizeNative && status === 'preview') { update({stage:'error',engineVersion:ENGINE_VERSION,attempt:0,error:'试听片段无法匹配完整逐词歌词。'}); continue; }
      if (!src && !prioritizeNative && ['restricted','unavailable'].includes(status)) { update({stage:'error',engineVersion:ENGINE_VERSION,attempt:0,error:'平台未提供可读取的完整音频，无法对齐原歌词。'}); continue; }
      if (!src && !prioritizeNative) {
        if(!track.provider || [...pending.current.values()].filter(j=>j.kind==='audio').length>=2)continue;
        const controller=new AbortController();controller.source=source;controller.kind='audio';pending.current.set(track.id,controller);
        update({stage:'preparing',attempt:track.autoLyricsState?.attempt || 0});
        Promise.resolve().then(()=>{controller.signal.throwIfAborted();return resolvePlayableAudio({provider:track.provider,remoteId:track.remoteId},AbortSignal.any([controller.signal,AbortSignal.timeout(240000)]));})
          .then(result=>{
            if(controller.signal.aborted)return;
            const status=['ready','preview'].includes(result.status) && result.src?result.status:'restricted';
            if(status==='restricted'){
              fail(result.message||'平台未提供可读取的完整音频。',false,result);
              return;
            }
            setTracks(list=>list.map(t=>t.id===track.id && t.lyricsSource===source && !t.boundLocal?{...t,preparedAudio:{...result,status,expiresAt:Date.now()+90000},...(result.persistent?{savedAudio:{...result,stage:'ready'}}:{}),autoLyricsState:{stage:'waiting',attempt:track.autoLyricsState?.attempt || 0}}:t));
          }).catch(error=>{if(!controller.signal.aborted)fail(analysisErrorMessage(error),true);})
          .finally(()=>{if(pending.current.get(track.id)===controller)pending.current.delete(track.id);});
        continue;
      }
      const controller = new AbortController();
      controller.source = track.lyricsSource;
      pending.current.set(track.id, controller);
      const attempt = track.autoLyricsState?.attempt || 0;
      const progress = (state) => update({...state,attempt});
      progress({stage:'waiting'});
      const remote=track.provider&&!track.boundLocal&&!prepared?.persistent&&track.savedAudio?.stage!=='ready'?{provider:track.provider,remoteId:track.remoteId}:undefined;
      async function resolveSource(signal) {
        progress({stage:'preparing'});
        const result=await resolvePlayableAudio(remote,AbortSignal.any([signal,AbortSignal.timeout(60000)]));
        if(result.status!=='ready'||!result.src)
          throw Error('未取得可对齐的完整音频。可在歌词设置里关联同版本的本地音频。');
        return result.src;
      }
      import('./alignment-client.js').then(({analyzeAudio}) => analyzeAudio({
        src, words, remote, resolveSource:prioritizeNative?resolveSource:undefined, useCache:!track.forceAlignment,
        signal:controller.signal, onProgress:progress,
      })).then((result) => {
        if (controller.signal.aborted) return;
        const aligned = attachTrackLyrics({ ...track, lyricsSource: alignedSource(result, source) });
        if (aligned.lyrics?.granularity !== 'word' || aligned.lyricsSource?.origin !== 'aligned' || !aligned.lyrics?.words?.length) {
          throw new Error('未能取得可靠的逐词时间。');
        }
        setTracks((list) => list.map((t) => {
          if (t.id !== track.id || t.lyricsSource !== controller.source) return t;
          backups.current.set(t.id, {source:t.lyricsSource,offset:t.lyricOffsetMs || 0});
          return {...t,...aligned,lyricOffsetMs:t.lyricOffsetMs??0,forceAlignment:false,autoLyricsState:{stage:'ready'}};
        }));
      }).catch(async error=>{
        if(controller.signal.aborted)return;
        const retryable=error.retryable===true || /fetch|download|network|locate|unavailable|暂时不可用/i.test(error.message);
        // A platform may provide word timing separately from its playback stream.
        // Only upgrade the original platform source for this exact song.
        if(track.webProvider && !track.boundLocal && ['netease','qq'].includes(source?.origin)
          && (!retryable||attempt>=2)){
          try{
            const data=await musicRequest('lyrics',{provider:track.provider,remoteId:track.remoteId,neteaseSongId:track.neteaseSongId},
              AbortSignal.any([controller.signal,AbortSignal.timeout(12000)]));
            const patch=attachTrackLyrics({...track,lyricsSource:data.lyricsSource});
            if(controller.signal.aborted)return;
            if(patch.lyrics?.granularity==='word'&&patch.lyrics.words?.length){
              setTracks(list=>list.map(t=>t.id===track.id&&t.lyricsSource===source&&!t.boundLocal
                ?{...t,...patch,forceAlignment:false,autoLyricsState:{stage:'ready'}}:t));
              return;
            }
          }catch{/* Retain the existing platform text and the original alignment error. */}
        }
        if(!controller.signal.aborted)fail(analysisErrorMessage(error),retryable);
      })
        .finally(() => { if (pending.current.get(track.id) === controller) pending.current.delete(track.id); });
    }
  }, [tracks, playback?.id, playback?.src, playback?.status,canUseTifa]);
  useEffect(() => {
    const timers = tracks.filter((t) => automaticLyricsEnabled(t) && t.autoLyricsState?.stage === 'retrying').map((track) => setTimeout(() => {
      setTracks((list) => list.map((t) => t.id === track.id && t.autoLyricsState === track.autoLyricsState
        ? {...t,autoLyricsState:{stage:'waiting',attempt:track.autoLyricsState.attempt}} : t));
      if (!track.lyrics?.words?.length && track.lyricsSource?.format !== 'plain') {
        const controller = new AbortController(); controller.source = track.lyricsSource;
        pending.current.set(track.id,controller);
        setTracks((list) => list.map((t) => t.id === track.id ? {...t,lyricsStatus:'loading'} : t));
        const body = track.provider ? {provider:track.provider,remoteId:track.remoteId}
          : {title:track.title,artist:track.artist,album:track.album,duration:track.durationHint || 0};
        const signal = AbortSignal.any([controller.signal,AbortSignal.timeout(16000)]);
        musicRequest('lyrics',body,signal).then((data) => {
          if (!controller.signal.aborted) setTracks((list) => list.map((t) => t.id === track.id && t.lyricsSource === controller.source
            ? {...t,...attachTrackLyrics({...t,...data})} : t));
        }).catch(() => {
          if (!controller.signal.aborted) setTracks((list) => list.map((t) => t.id === track.id ? {...t,lyricsStatus:'unavailable'} : t));
        }).finally(() => { if (pending.current.get(track.id) === controller) pending.current.delete(track.id); });
      }
    }, Math.max(0,track.autoLyricsState.retryAt - Date.now())));
    return () => timers.forEach(clearTimeout);
  }, [tracks]);
}
