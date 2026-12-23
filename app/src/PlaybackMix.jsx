import {useEffect,useRef,useState} from 'react';
import {StemPlaybackEngine,playbackResult} from './stem-playback.js';
import RubberSegment from './components/RubberSegment.jsx';
import './playback-mix.css';

const MODES=[['original','原曲'],['vocals','纯人声'],['instrumental','伴奏']];
export function PlaybackMix({track,masterRef,separation,volume,open=true,onBind,prepareMaster,resume,consumeResume}){
  const [mode,setMode]=useState('original'),[request,setRequest]=useState(null),[message,setMessage]=useState('');
  const vocals=useRef(null),instrumental=useRef(null),engine=useRef(null),latest=useRef({}),sequence=useRef(0),attempt=useRef(null),force=useRef(false);
  const repairs=useRef(0),wanted=useRef(null);
  latest.current={volume,separation};
  const result=playbackResult(track,separation.results[track.id]);
  useEffect(()=>{
    const master=masterRef.current;
    setMode('original');
    if(!result){master.volume=latest.current.volume;return;}
    const value=new StemPlaybackEngine({master,stems:{vocals:vocals.current,instrumental:instrumental.current},volume:latest.current.volume,onMode:setMode,onError:(error,failedMode)=>{
      sequence.current++;setRequest(null);
      if(error?.name==='NotAllowedError'){setMessage('音轨已准备好，请再点一次切换。');return;}
      if(['STEM_BUFFERING','STEM_INTERRUPTED'].includes(error?.code)){setMessage('音轨暂时缓冲，已恢复原曲，可再次切换。');return;}
      if(repairs.current<1&&['vocals','instrumental'].includes(failedMode)){
        repairs.current++;attempt.current=null;force.current=false;
        latest.current.separation.invalidate(track.id);
        setMessage('音轨已过期，正在自动恢复，原曲继续播放。');setRequest({mode:failedMode,sequence:sequence.current,repair:true});return;
      }
      setMessage('音轨恢复失败，已保留原曲。请检查本机服务或重新分离。');force.current=true;latest.current.separation.invalidate(track.id);
    }});
    engine.current=value;
    return()=>{value.dispose();engine.current=null;};
  },[result?.vocals,result?.instrumental,track.id]);
  useEffect(()=>{if(engine.current)engine.current.setVolume(volume);else masterRef.current.volume=volume;},[volume]);
  useEffect(()=>()=>{sequence.current++;},[]);
  useEffect(()=>{
    if(!request)return;
    const seq=request.sequence;
    if(result&&engine.current){
      separation.stopPreview();
      engine.current.choose(request.mode).then(ok=>{if(sequence.current===seq){setRequest(null);if(ok)setMessage('');}});
      return;
    }
    if(separation.busy)return;
    if(attempt.current===seq){
      setMessage(separation.state.stage==='error'?separation.state.error:'准备已取消，可以重新选择。');setRequest(null);return;
    }
    attempt.current=seq;
    (async()=>{
      const error=await separation.check();
      if(sequence.current!==seq)return;
      if(error){setMessage(error);setRequest(null);return;}
      await separation.start(track,{useCache:!force.current,source:request.source});force.current=false;
    })();
  },[request,result,separation.busy,separation.state.stage]);
  useEffect(()=>{
    if(resume){consumeResume();void choose(resume);}
  },[resume]);
  async function choose(next){
    wanted.current=next;
    repairs.current=0;
    const seq=++sequence.current;setMessage('');
    if(next==='original'){
      setRequest(null);engine.current?.choose('original');setMode('original');return;
    }
    setRequest(null);
    setMessage('正在读取原曲…');
    let source;
    try{source=await prepareMaster(()=>sequence.current===seq);}
    catch(error){if(sequence.current===seq)setMessage(error.message);return;}
    if(sequence.current!==seq)return;
    setMessage('');
    setRequest({mode:next,sequence:seq,source});
  }
  const own=separation.state.trackId===track.id;
  const status=request?result?'正在切换…':own&&separation.busy?`正在准备${request.mode==='vocals'?'人声':'伴奏'}${Number.isFinite(separation.state.progress)?` ${Math.round(separation.state.progress)}%`:'…'}`:separation.busy?'等待上一首分离完成…':'正在准备音轨…':message;
  return <div id="playback-mix-controls" className="playback-mix" hidden={!open} data-mode={mode} aria-busy={!!request}>
    <RubberSegment
      items={MODES.map(([id,label])=>({value:id,label,'aria-label':`播放${label}`,pending:request?.mode===id}))}
      value={request?.mode||mode} onChange={choose} orientation="vertical" aria-label="播放音轨"
      trackColor="#27272a" thumbColor="#fafafa" textColor="#fafafa" activeTextColor="#18181b"
      size="md" radius={10} inset={3} equalSlots stretch={100} squash={3} speed={1} glide={75} draggable
    />
    <p className="mix-status" role="status" aria-live="polite">{status}{!request && track.provider && !track.boundLocal && /完整音频|试听片段|本地音频|平台音频/.test(message) &&
      <label className="mix-bind">关联同版音频并分离<input type="file" hidden accept="audio/*,.flac,.m4a,.opus" onChange={e=>onBind(e,wanted.current)}/></label>}</p>
    {result&&<div hidden className="stem-audio-bank"><audio key={result.vocals} ref={vocals} src={result.vocals} preload="auto" data-stem="vocals"/><audio key={result.instrumental} ref={instrumental} src={result.instrumental} preload="auto" data-stem="instrumental"/></div>}
  </div>;
}
