import { alignmentTranscript, checkAlignmentCapacity } from './audio-alignment.js';
import { alignmentCacheKey,readAlignmentCache,writeAlignmentCache } from './alignment-cache.js';
import { localTifaAvailable,analyzeLocalTifa } from './local-tifa-client.js';
import {cleanLyricRows} from './lyric-content.js';
import {ALIGNMENT_LANGUAGES,canUseTifa,referenceLanguageHint} from './lyric-language.js';
let queue = Promise.resolve();
let sharedWorker,idleTimer,jobCounter=0;
function discardWorker(worker){if(sharedWorker===worker){sharedWorker=null;clearTimeout(idleTimer);}worker?.terminate();}
function acquireWorker(){clearTimeout(idleTimer);return sharedWorker ||= new Worker(new URL('./alignment.worker.js',import.meta.url),{type:'module'});}
function restWorker(worker){worker.onmessage=null;worker.onerror=null;idleTimer=setTimeout(()=>discardWorker(worker),90000);}
// Automatic imports and advanced recalibration share one memory-heavy worker.
export function analyzeAudio(options) {
  const work = queue.catch(() => {}).then(() => analyze(options));
  queue = work.catch(() => {});
  return work;
}
async function analyze({ src,remote,words,signal,onProgress=()=>{},downloadSource='mirror',useCache=true,resolveSource }) {
  signal?.throwIfAborted();
  if(words?.length)words=cleanLyricRows(words);
  if(!words?.length)throw new Error('未取得匹配的原歌词，无法计算词时间。');
  const languageHint=referenceLanguageHint(words);
  if(languageHint && !ALIGNMENT_LANGUAGES.has(languageHint))
    throw new Error('这首歌的语种暂不支持自动逐词对齐，已保留原歌词。');
  const local=canUseTifa(words,languageHint) && await localTifaAvailable();
  signal?.throwIfAborted();
  let platformFailure;
  if (local && remote) {
    onProgress({ stage: 'preparing' });
    try {
      return await analyzeLocalTifa({ remote, words, signal, onProgress, useCache });
    } catch (error) {
      // Never route around an explicit platform denial. A failed inference
      // can use the already-authorized playback source in the browser.
      if (signal?.aborted || (!src && !resolveSource) || error.status && ![502, 503, 504].includes(error.status)) throw error;
      if (error.status) platformFailure = error;
    }
  }
  let mode='reference';
  if(languageHint==='en'){
    try { words = alignmentTranscript(words); mode='align'; } catch {}
  }
  if (!src && resolveSource) src=await resolveSource(signal);
  if (!src) throw new Error('需要可读取的完整音频。');
  let context, worker,abort,finish,rejectJob,settled=false;
  try {
    onProgress({ stage:'preparing' });
    const readSignal = platformFailure
      ? AbortSignal.any([signal, AbortSignal.timeout(20000)].filter(Boolean))
      : signal;
    const audioReadFailure = (error) => {
      if (signal?.aborted) throw error;
      if (platformFailure) throw platformFailure;
      const failure = new Error('音频无法读取');
      failure.code = 'AUDIO_READ_FAILED';
      throw failure;
    };
    const response = await fetch(src, { signal: readSignal }).catch(audioReadFailure);
    if (response.status !== 200) audioReadFailure(new Error('audio unavailable'));
    if (Number(response.headers.get('content-length')) > 100_000_000) throw new Error('音频需小于100MB。');
    const blob = await response.blob().catch(audioReadFailure);
    if (blob.size > 100_000_000) throw new Error('音频需小于100MB。');
    const bytes=await blob.arrayBuffer();
    const cacheKey=engine=>alignmentCacheKey(bytes,words,engine).catch(()=>undefined);
    signal?.throwIfAborted();
    if(local && (!remote || platformFailure)){
      const nativeKey=await cacheKey('tifa-native-v1');
      const cached=useCache && await readAlignmentCache(nativeKey,words);
      signal?.throwIfAborted();
      if(cached){onProgress({stage:'analysis',progress:100});return cached;}
      try {
        const result=await analyzeLocalTifa({blob,words,signal,onProgress,useCache});
        await writeAlignmentCache(nativeKey,result);return result;
      } catch(error) {
        if(signal?.aborted || error.status && ![502,503,504].includes(error.status))throw error;
      }
    }
    const key=await cacheKey('browser-multilingual-v1');
    const cached=useCache && await readAlignmentCache(key,words);
    signal?.throwIfAborted();
    if(cached){onProgress({stage:'analysis',progress:100});return cached;}
    worker=acquireWorker();const jobId=++jobCounter;
    const completion=new Promise((resolve,reject)=>{
      rejectJob=reject;
      finish=(fn,value)=>{if(!settled){settled=true;fn(value);}};
      worker.onmessage=({data})=>{
        if(data.jobId && data.jobId!==jobId)return;
        if(data.type==='download')onProgress({stage:'download',progress:data.progress.progress});
        else if(data.type==='analysis')onProgress({stage:'analysis',progress:data.progress,seam:data.seam});
        else if(data.type==='complete')finish(resolve,data.result);
        else if(data.type==='error')finish(reject,new Error(data.error));
      };
      worker.onerror=()=>finish(reject,new Error('本机模型暂时不可用，请重试。'));
    });
    completion.catch(()=>{});
    abort=()=>{finish(rejectJob,new DOMException('Cancelled','AbortError'));discardWorker(worker);};
    signal?.addEventListener('abort',abort,{once:true});signal?.throwIfAborted();
    // Loading model weights overlaps local audio decoding, before playback exists.
    worker.postMessage({type:'prepare',mode,languageHint,downloadSource,jobId});
    context = new AudioContext({ sampleRate:16000 });
    const decoded = await context.decodeAudioData(bytes);
    if (decoded.duration > 600) throw new Error('本机分析支持十分钟以内的单曲。');
    if (mode === 'align') checkAlignmentCapacity(decoded.duration, words);
    const audio = new Float32Array(decoded.length);
    for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
      const samples = decoded.getChannelData(ch);
      for (let i = 0; i < audio.length; i++) audio[i] += samples[i] / decoded.numberOfChannels;
    }
    let energy=0;for (let i=0;i<audio.length;i++) energy+=audio[i]*audio[i];
    if (Math.sqrt(energy/audio.length)<.0001) throw new Error('这份音频接近静音，无法定位人声。');
    signal?.throwIfAborted();
    if(!settled)worker.postMessage({type:'align',audio,words,languageHint,downloadSource,mode,jobId},[audio.buffer]);
    const result=await completion;
    await writeAlignmentCache(key,result);
    if(sharedWorker===worker)restWorker(worker);worker=null;return result;
  } finally {
    signal?.removeEventListener('abort',abort);
    if(worker)discardWorker(worker);
    await context?.close();
  }
}
