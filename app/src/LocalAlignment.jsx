import { useEffect, useRef, useState } from 'react';
import { alignedSource } from './audio-alignment.js';
import { analyzeAudio } from './alignment-client.js';
import { analysisErrorMessage } from './recognition.js';
import { attachTrackLyrics } from './track-lyrics.js';
export function LocalAlignment({ track, src, onApply, onMusic, backup }) {
  const [state, setState] = useState({ stage: 'idle' });
  const [downloadSource, setDownloadSource] = useState('mirror');
  const job = useRef(null);
  const busy = ['preparing', 'download', 'analysis'].includes(state.stage);
  function cancel() { job.current?.abort(); job.current = null; }
  useEffect(() => () => cancel(), []);
  useEffect(() => { setState({stage:'idle'}); },[track.lyricsSource]);
  async function start() {
    cancel();
    const controller = new AbortController(); job.current = controller;
    setState({stage:'preparing'});
    try {
      const reference=track.lyricsSource?.referenceSource?attachTrackLyrics({...track,lyricsSource:track.lyricsSource.referenceSource}):track;
      const result = await analyzeAudio({src,remote:track.provider&&!track.boundLocal?{provider:track.provider,remoteId:track.remoteId}:undefined,words:reference.lyrics?.words,downloadSource,useCache:false,signal:controller.signal,onProgress:setState});
      if (!controller.signal.aborted) setState({stage:'ready',result});
    } catch(error) {
      if (!controller.signal.aborted) setState({stage:'error',error:analysisErrorMessage(error)});
    } finally { if (job.current === controller) job.current = null; }
  }
  function apply() {
    onApply(alignedSource(state.result,track.lyricsSource), 0);
    setState({ stage: 'applied', result: state.result });
  }
  return (
    <div className="local-alignment">
      <div className="section-label"><span>原歌词时间对齐</span><span>自动识别语种</span></div>
      <p className="panel-footnote">支持中、英、日、韩、西、法、德、葡、俄、阿拉伯语、印地语和泰语。音频仅在此设备处理。</p>
      <label className="alignment-download-source"><span>浏览器备用模型来源</span><select aria-label="模型下载来源" value={downloadSource} disabled={busy} onChange={(e) => setDownloadSource(e.target.value)}><option value="mirror">HF Mirror 镜像</option><option value="official">Hugging Face 官方</option></select></label>
      {!src && <button className="lyrics-refetch" onClick={onMusic}>去关联本地音频</button>}
      {busy ? <>
        <p className="alignment-status" role="status">{state.stage === 'preparing' ? '正在读取本机音频…' : state.stage === 'download' ? '正在加载音频模型…' : '正在分析人声时间…'} {Number.isFinite(state.progress) ? `${Math.round(state.progress)}%` : ''}</p>
        <progress aria-label="本机对齐进度" max="100" {...(Number.isFinite(state.progress) ? { value: state.progress } : {})} />
        <button className="alignment-action" onClick={() => { cancel(); setState({ stage: 'idle' }); }}>取消分析</button>
      </> : state.stage === 'ready' ? <>
        <p className="alignment-status" role="status">已定位 {state.result.words.length-(state.result.unresolvedWords||0)} 个词。{state.result.unresolvedWords?`${state.result.unresolvedWords} 个词待复核。`:''}应用后请试听确认。</p>
        <div className="lyric-calibration-actions"><button onClick={apply}>应用对齐时间</button><button onClick={() => setState({ stage: 'idle' })}>保留原时间</button></div>
      </> : <>
        {state.stage === 'error' && <p className="lyric-file-error" role="alert">{state.error}</p>}
        {state.stage === 'applied' && <p className="alignment-status" role="status">已应用本机对齐时间。</p>}
        <button className="alignment-action" onClick={start} disabled={!src || !track.lyrics?.words?.length || track.lyrics?.kind === 'demo'}>{state.stage === 'error' ? '重新分析音频' : '分析这首歌的音频'}</button>
        {track.lyricsSource?.origin === 'aligned' && backup?.source && <button className="lyrics-refetch" onClick={() => { onApply(backup.source, backup.offset); setState({ stage: 'idle' }); }}>撤销本次对齐</button>}
      </>}
    </div>
  );
}
