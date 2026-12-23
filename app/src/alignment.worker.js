import { pipeline, env, Tensor } from '@huggingface/transformers';
import { ctcAlign } from './audio-alignment.js';
import { referenceWindows,referenceText,referenceTokenTimingResult,whisperFrameCount,trimReferenceSilence } from './reference-alignment.js';
import { referenceAttentionTimes } from './reference-attention.js';
import { repairReferenceSeam,hasSeamConflict,referenceLogitConfidence } from './alignment-seams.js';
import { chooseWhisperLanguage } from './lyric-language.js';
env.allowLocalModels = false;
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.wasmPaths = {
  mjs: new URL('../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.mjs', import.meta.url).href,
  wasm: new URL('../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.wasm', import.meta.url).href,
};
const MODEL = 'Xenova/wav2vec2-base-960h';
const REFERENCE_MODEL = 'onnx-community/whisper-base_timestamped';
const LIGHT_REFERENCE_MODEL = 'onnx-community/whisper-tiny_timestamped';
const referenceModel = hint => ['en','zh'].includes(hint) ? LIGHT_REFERENCE_MODEL : REFERENCE_MODEL;
let recognizer,loadedModel,loadedHost,activeJob;
const send=message=>self.postMessage({...message,jobId:activeJob});
const release=value=>{
  const visited=new WeakSet();
  const walk=v=>{if(!v || typeof v!=='object' || ArrayBuffer.isView(v) || visited.has(v))return;visited.add(v);if(typeof v.dispose==='function'){v.dispose();return;}Object.values(v).forEach(walk);};walk(value);
};
async function load(model){
  if(recognizer && loadedModel===model && loadedHost===env.remoteHost)return recognizer;
  await recognizer?.dispose();recognizer=null;loadedModel=null;
  recognizer=await pipeline('automatic-speech-recognition',model,{dtype:'q8',device:'wasm',progress_callback:progress=>send({type:'download',progress})});
  loadedModel=model;loadedHost=env.remoteHost;return recognizer;
}
async function run({ audio, words, languageHint, downloadSource, mode,type,jobId }) {
  activeJob=jobId;
  async function alignReference() {
    send({type:'analysis',progress:0,method:'reference-alignment'});
    await load(referenceModel(languageHint));
    const config=recognizer.model.generation_config;
    if(!config.lang_to_id)throw new Error('模型原词对齐配置不完整。');
    const encode=text=>recognizer.tokenizer.encode(' '+text,{add_special_tokens:false});
    const windows=referenceWindows(words,audio.length/16000,text=>encode(text).length<=400),results=[];let decodePasses=0,seamRepairs=0;
    const alignOne=async(originalWindow)=>{
      const window=trimReferenceSilence(audio,originalWindow);
      const text=referenceText(window.words);
      const tokens=encode(text);
      if(tokens.length>400)throw new Error('单段歌词过长，需要带有更细行时间的原歌词。');
      const samples=audio.subarray(Math.floor(window.from*16000),Math.floor(window.until*16000));
      let features,encoded,probeIds,probe,output,ids;
      try{
        features=await recognizer.processor(samples);
        const {code,candidates}=chooseWhisperLanguage(window.words,config,languageHint);
        if(!candidates.length)throw new Error('这段歌词的语种暂不支持自动逐词对齐，已保留原歌词。');
        let languages=candidates.filter(x=>x.code===code);
        if(!languages.length){
          // Only predict a language token from the audio. Reuse the same
          // encoder features for fixed-text alignment, without free transcription.
          encoded=await recognizer.model._prepare_encoder_decoder_kwargs_for_generation({
            model_inputs:{...features},generation_config:config,
          });
          probeIds=new Tensor('int64',BigInt64Array.of(BigInt(config.decoder_start_token_id)),[1,1]);
          probe=await recognizer.model({...encoded,decoder_input_ids:probeIds});
          languages=candidates.sort((a,b)=>probe.logits.data[b.id]-probe.logits.data[a.id]).slice(0,4);
          release(probe);probe=null;
        }
        let firstFailure,bestResult;
        for(const language of languages){
          const prefix=[config.decoder_start_token_id,language.id,config.task_to_id.transcribe,config.no_timestamps_token_id];
          if(prefix.some(x=>!Number.isInteger(x)))throw new Error('模型原词对齐配置不完整。');
          const input=[...prefix,...tokens];
          ids=new Tensor('int64',BigInt64Array.from(input,BigInt),[1,input.length]);
          // All reference tokens are known; no autoregressive text generation.
          output=await recognizer.model({...encoded,...features,decoder_input_ids:ids});decodePasses++;
          const cross_attentions=[recognizer.model.getAttentions(output).cross_attentions];
          const times=referenceAttentionTimes({cross_attentions},config.alignment_heads,prefix.length,tokens.length,whisperFrameCount(samples.length,recognizer.processor.feature_extractor.config.hop_length,recognizer.model.config.max_source_positions));
          try {
            const result={...referenceTokenTimingResult(recognizer.tokenizer,tokens,times,window,referenceLogitConfidence(output.logits,tokens,prefix.length)),language:language.code};
            if(languages.length===1 || result.confidence>=.05)return result;
            if(!bestResult||result.confidence>bestResult.confidence)bestResult=result;
          } catch(error) {
            error.details={...error.details,language:language.code};
            firstFailure ??= error;
          } finally {
            release({output,ids});output=ids=null;
          }
        }
        if(bestResult)return bestResult;
        throw firstFailure || new Error('模型原词对齐配置不完整。');
      }finally{release({features,encoded,probeIds,probe,output,ids});}
    };
    for(const [i,window] of windows.entries()){
      let result=await alignOne(window);
      if(i && hasSeamConflict(results[i-1].words,result.words)){
        send({type:'analysis',progress:Math.round(i/windows.length*100),method:'reference-alignment',seam:true});
        const repaired=await repairReferenceSeam(results[i-1],result,windows[i-1],window,alignOne);
        results[i-1]=repaired.left;result=repaired.right;seamRepairs++;
        if(i>1 && hasSeamConflict(results[i-2].words,results[i-1].words))throw new Error('歌词边界仍无法可靠定位，平台原文已保留。');
      }
      results.push(result);
      send({type:'analysis',progress:Math.round((i+1)/windows.length*100),method:'reference-alignment'});
    }
    return {words:results.flatMap(r=>r.words),method:'reference-alignment',languages:[...new Set(results.map(r=>r.language))],preservedReference:true,confidence:results.reduce((n,r)=>n+r.confidence,0)/windows.length,decodePasses,seamRepairs};
  }
  try {
    env.remoteHost = `${self.location.origin}/api/alignment-model/${downloadSource === 'official' ? 'official' : 'mirror'}/`;
    if(type==='prepare'){
      await load(mode==='reference'?referenceModel(languageHint):MODEL);send({type:'prepared'});return;
    }
    if (mode === 'reference') {
      send({type:'complete',result:await alignReference()});return;
    }
    await load(MODEL);
    const vocabulary = Object.fromEntries(recognizer.tokenizer.model.tokens_to_ids);
    const rows = [], onsets = [];
    const chunkSize = 20 * 16000, context = 16000;
    let vocabSize;
    for (let start = 0; start < audio.length; start += chunkSize) {
      const from = Math.max(0, start - context);
      const until = Math.min(audio.length, start + chunkSize + context);
      const inputs = await recognizer.processor(audio.subarray(from, until));
      const { logits } = await recognizer.model(inputs);
      const [, frames, vocab] = logits.dims;
      vocabSize = vocab;
      for (let frame = 0; frame < frames; frame++) {
        // Wav2Vec2's 320-sample stride and 400-sample receptive field.
        const position = from + frame * 320 + 200;
        if (position < start || position >= Math.min(audio.length, start + chunkSize)) continue;
        rows.push(logits.data.slice(frame * vocab, (frame + 1) * vocab));
        onsets.push(position / 16000);
      }
      for (const tensor of Object.values(inputs)) tensor.dispose?.();
      logits.dispose?.();
      send({ type: 'analysis', progress: Math.round(Math.min(audio.length, start + chunkSize) / audio.length * 95) });
    }
    const logits = new Float32Array(rows.length * vocabSize);
    rows.forEach((row, i) => logits.set(row, i * vocabSize));
    send({ type: 'analysis', progress: 97 });
    let result;
    try { result = ctcAlign(logits, rows.length, vocabSize, vocabulary, words, onsets); }
    catch (error) {
      if (!/匹配度|无法对齐|未在音频中找到/.test(error.message)) throw error;
      result=await alignReference();
    }
    send({ type: 'complete', result, model: MODEL });
  } catch (error) {
    send({ type: 'error', error: error.message || '本机音频对齐失败。',details:error.details });
  }
}
let jobs=Promise.resolve();
self.onmessage=({data})=>{jobs=jobs.catch(()=>{}).then(()=>run(data));};
