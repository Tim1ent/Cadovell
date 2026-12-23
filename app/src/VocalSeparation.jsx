import {useEffect} from 'react';
import {Microphone,MusicNotes,DownloadSimple,Waveform} from '@phosphor-icons/react';
import {formatTime} from './player.js';
import {playbackResult} from './stem-playback.js';
import './vocal-separation.css';

const LABELS={preparing:'正在读取音频',waiting:'等待本机处理',loading:'正在加载 UVR5',separating:'正在分离人声',exporting:'正在生成音轨'};
export function VocalSeparation({track,separation,open,onPreview,onMusic}){
  const {state,busy,availability,results}=separation;
  const result=playbackResult(track,results[track.id]);
  const own=state.trackId===track.id;
  useEffect(()=>{if(open)separation.check();},[open]);
  useEffect(()=>{if(!open)separation.stopPreview();return()=>separation.stopPreview();},[open,track.id]);
  return <div className="vocal-panel">
    <div className="vocal-intro"><span className="vocal-symbol"><Waveform size={26} weight="light"/></span><div><h2>人声分离</h2></div></div>
    <div className="vocal-track"><img src={track.cover} alt=""/><div><strong>{track.title}</strong><span>{track.artist}</span></div></div>
    {availability===false?<><p className="vocal-message" role="status">{separation.serviceError}</p><button className="vocal-primary" onClick={separation.check}>重新连接</button></>:<>
      {busy?<div className="vocal-processing" role="status" aria-live="polite"><div><span>{LABELS[state.stage]||'正在处理'}</span><span>{Number.isFinite(state.progress)?`${Math.round(state.progress)}%`:'…'}</span></div><progress aria-label="人声分离进度" max="100" {...(Number.isFinite(state.progress)?{value:state.progress}:{})}/>{!own&&<p>正在处理：{state.title}</p>}<button className="vocal-secondary" onClick={separation.cancel}>取消分离</button><p className="vocal-caption">可关闭面板，任务会继续。</p></div>:<>
        {own&&state.stage==='error'&&<p className="vocal-message" role="alert">{state.error}</p>}
        {!result&&<button className="vocal-primary" disabled={availability!==true} onClick={()=>separation.start(track)}>{own&&state.stage==='error'?'重新分离':'分离当前歌曲'}<Waveform size={17}/></button>}
      </>}
      {result&&<div className="vocal-results"><div className="section-label"><span>分离完成</span><span>{formatTime(result.duration)} · WAV</span></div>{[['vocals','纯人声',Microphone],['instrumental','伴奏',MusicNotes]].map(([stem,label,Icon])=><div className="vocal-stem" key={`${track.id}-${stem}-${result[stem]}`}><div className="vocal-stem-heading"><span><Icon size={16}/>{label}</span><a href={`${result[stem]}?download=1`} download={`${track.title}-${label}.wav`} aria-label={`下载${label}`} title={`下载${label}`}><DownloadSimple size={19}/></a></div><audio controls preload="none" src={result[stem]} aria-label={`${label}试听`} onPlay={e=>{if(separation.preview.current!==e.currentTarget)separation.stopPreview();separation.preview.current=e.currentTarget;onPreview();}} onError={e=>{e.currentTarget.nextElementSibling.hidden=false;}}/><p className="vocal-message" hidden>音轨已失效，可重新分离生成。</p></div>)}{!busy&&<button className="vocal-secondary" onClick={()=>separation.start(track,{useCache:false})}>重新分离</button>}</div>}
    </>}
    {own&&state.stage==='error'&&track.provider&&!track.boundLocal&&<button className="vocal-secondary" onClick={onMusic}>关联本地音频</button>}
    <p className="vocal-caption">音频仅在本机处理，最长20分钟 / 100MB。分离效果取决于录音；结果保留最近8首。</p>
    <p className="vocal-credit">Powered by <a href="https://github.com/Anjok07/ultimatevocalremovergui" target="_blank" rel="noreferrer">UVR5</a> · MDX-Net Main</p>
  </div>;
}
