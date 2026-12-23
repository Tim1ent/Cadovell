import test from 'node:test';
import assert from 'node:assert/strict';
import { ctcAlign, alignedSource, alignmentTranscript } from '../src/audio-alignment.js';
import { attachTrackLyrics, mergeTrackLyrics } from '../src/track-lyrics.js';
import { remoteTrackForStorage, storedRemoteTrack } from '../src/cloud-music.js';
import { handleModelRequest } from '../worker/models.js';
import { analysisErrorMessage } from '../src/recognition.js';
import { referenceWindows,fixedTokenProcessor,referenceTimingResult,whisperFrameCount,trimReferenceSilence } from '../src/reference-alignment.js';
import { referenceAttentionTimes } from '../src/reference-attention.js';
import { repairReferenceSeam,referenceLogitConfidence } from '../src/alignment-seams.js';
import { freshPreparedAudio } from '../src/prepared-audio.js';
import { createModelFileFetcher } from '../scripts/model-file-cache.mjs';
import {tifaInputText} from '../src/tifa-text.js';
test('mixed Cyrillic lookalikes in English lyrics stay eligible for native alignment',()=>{
 const words=parseLyrics('[00:02]I nevеr knew evеrything').words;
 assert.equal(canUseTifa(words,'en'),true);
 assert.equal(tifaInputText(words[1].text),'never');
 assert.equal(words[1].text,'nevеr');
 assert.equal(tifaInputText('A слово о'), 'A слово о');
 assert.equal(canUseTifa([{text:'слово',time:1}],'en'),false);
});
import { canUseTifa,chooseWhisperLanguage,referenceLanguageHint } from '../src/lyric-language.js';
import { parseLyrics,wordIndexAt } from '../src/lyrics.js';
import { referenceText } from '../src/reference-alignment.js';
import { mkdir,mkdtemp } from 'node:fs/promises';

test('lyrics route by language, including distinct languages sharing the Latin alphabet',()=>{
 const texts={es:'Una estrella brilla sobre las montañas',fr:'Une lumière douce traverse la fenêtre',ru:'Старые фонари светят над рекой',ar:'مرحبا يا صديقي',hi:'सुनो मेरे दिल की बात',th:'ฉันอยากเห็นเธอยิ้ม',ko:'별이 빛나는 밤 hello world',ja:'今夜も星が光る'};
 const config={lang_to_id:Object.fromEntries(['en','zh','el','it',...Object.keys(texts)].map((code,i)=>['<|'+code+'|>',100+i]))};
 for(const [code,text] of Object.entries(texts)){
   const {words}=parseLyrics('[00:00]'+text);
   assert.equal(referenceLanguageHint(words),code,text);
   assert.equal(canUseTifa(words),code==='ja',text);
   assert.equal(chooseWhisperLanguage(words,config,'en').code,code,text);
 }
 assert.equal(canUseTifa(parseLyrics('[00:00]silver paper lanterns').words),true);
 assert.equal(canUseTifa([{text:'silver'}]),false);
 const short=chooseWhisperLanguage([{text:'moon'}],config);
 assert.equal(short.code,null);
 assert.ok(short.candidates.some(x=>x.code==='en'));
 assert.ok(!short.candidates.some(x=>x.code==='ar'));
 assert.ok(!short.candidates.some(x=>x.code==='it'));
 assert.deepEqual(chooseWhisperLanguage([{text:'Απόψε το φεγγάρι λάμπει'}],config).candidates,[]);
});

test('Thai words keep their original spacing and original order when saved and restored',()=>{
 const original='ฉันอยากเห็นเธอยิ้ม';
 const ref={format:'lrc',origin:'netease',text:'[00:01]'+original};
 const {words,granularity}=parseLyrics(ref.text);
 assert.equal(granularity,'line');
 assert.ok(words.length>2);
 assert.equal(referenceText(words),original);
 const aligned=words.map((word,i)=>({...word,time:1+i*.25}));
 const source=alignedSource({words:aligned,method:'reference-alignment'},ref);
 const saved=remoteTrackForStorage({provider:'netease',remoteId:'710',lyricsSource:source});
 const restored=storedRemoteTrack(saved);
 assert.equal(restored.lyricsSource.referenceSource.text,ref.text);
 assert.equal(restored.lyrics.granularity,'word');
 assert.equal(referenceText(restored.lyrics.words),original);
 assert.deepEqual(restored.lyrics.words.map(w=>w.time),aligned.map(w=>w.time));
 assert.equal(wordIndexAt(restored.lyrics.words,1.249),0);
 assert.equal(wordIndexAt(restored.lyrics.words,1.25),1);
});

test('the local model cache serves only completed downloads and never stores failed responses',async()=>{
 await mkdir('.local',{recursive:true});const directory=await mkdtemp('.local/model-cache-test-');let requests=0;
 const fetcher=createModelFileFetcher({directory,fetcher:async()=>{requests++;return Response.json({model_type:'original fixture'});}});
 const url='https://hf-mirror.com/allowed/config.json';assert.equal((await (await fetcher(url)).json()).model_type,'original fixture');
 assert.equal((await (await fetcher(url)).json()).model_type,'original fixture');assert.equal(requests,1);
 let failed=0;
 const unavailable=createModelFileFetcher({directory,fetcher:async()=>{failed++;return new Response('unavailable',{status:502});}});
 await (await unavailable(url+'-missing')).text();await (await unavailable(url+'-missing')).text();assert.equal(failed,2);
 let interrupted=0;
 const partial=createModelFileFetcher({directory,fetcher:async()=>{
  interrupted++;return interrupted===1?new Response(new ReadableStream({start(c){c.enqueue(new Uint8Array([1]));c.error(new Error('Original interrupted fixture'));}})):new Response('complete');
 }});
 await assert.rejects(async()=>{await (await partial(url+'-partial')).arrayBuffer();},/interrupted/);
 assert.equal(await (await partial(url+'-partial')).text(),'complete');assert.equal(await (await partial(url+'-partial')).text(),'complete');assert.equal(interrupted,2);
});

test('prepared audio is reused only while fresh and never persisted with a collection',()=>{
 const preparedAudio={status:'ready',src:'https://example.test/transient-audio',expiresAt:1000};
 const track={provider:'netease',remoteId:'100',preparedAudio};
 assert.equal(freshPreparedAudio(track,999),preparedAudio);assert.equal(freshPreparedAudio(track,1000),null);
 assert.equal(freshPreparedAudio({...track,preparedAudio:{status:'restricted',expiresAt:1000}},999),null);
 const savedAudio={stage:'ready',status:'ready',persistent:true,src:'/api/music/cache/netease-100/audio'};
 assert.equal(freshPreparedAudio({...track,savedAudio},2000),savedAudio);
 assert.equal(remoteTrackForStorage(track).preparedAudio,undefined);assert.equal(remoteTrackForStorage(track).src,undefined);
});

test('a reversed seam re-aligns the shared boundary text and preserves every original word',async()=>{
 const a={from:0,until:20,words:[{text:'old',time:0,breakBefore:true},{text:'silver',time:18,breakBefore:true}]};
 const b={from:19,until:29,words:[{text:'paper',time:20,breakBefore:true},{text:'lantern',time:24,breakBefore:true}]};
 const left={words:[{text:'old',time:1},{text:'silver',time:20.5}]},right={words:[{text:'paper',time:20.2},{text:'lantern',time:24.1}]};
 let calls=0;
 const fixed=await repairReferenceSeam(left,right,a,b,async window=>{calls++;assert.deepEqual(window.words.map(w=>w.text),['silver','paper']);assert.equal(window.from,17);assert.equal(window.until,24);return {words:[{text:'silver',time:19.8},{text:'paper',time:20.4}]};});
 assert.equal(calls,1);assert.equal(fixed.repaired,true);
 assert.deepEqual([...fixed.left.words,...fixed.right.words].map(w=>[w.text,w.time]),[['old',1],['silver',19.8],['paper',20.4],['lantern',24.1]]);
 const noop=await repairReferenceSeam(fixed.left,fixed.right,a,b,()=>{throw Error('Must not reanalyze a good seam');});assert.equal(noop.repaired,false);
 await assert.rejects(()=>repairReferenceSeam(left,right,a,b,async()=>({words:[{text:'silver',time:21},{text:'paper',time:20}]})),/边界仍/);
 await assert.rejects(()=>repairReferenceSeam(left,right,a,b,async()=>({words:[{text:'wrong',time:19},{text:'paper',time:20}]})),/完整原词/);
});

test('teacher forcing scores each supplied token against its preceding causal logit row',()=>{
 const logits={dims:[1,4,3],data:new Float32Array(12).fill(-8)};logits.data[1*3+1]=8;logits.data[2*3+2]=8;
 assert.ok(referenceLogitConfidence(logits,[1,2],2)>.99);
 assert.ok(referenceLogitConfidence(logits,[0,0],2)<.005);
});

test('reference attention excludes prompt rows and absorbs leading/trailing silence',()=>{
 const frames=60,rows=6,data=new Float32Array(rows*frames);
 for(let r=0;r<rows;r++)for(let f=0;f<frames;f++)data[r*frames+f]=(r<3?.1:.01)+Math.exp(-(((f-(r<3||r===5?50:r===3?12:28))/3)**2));
 const output={cross_attentions:[[{dims:[1,1,rows,frames],data}]]};
 const times=referenceAttentionTimes(output,[[0,0]],4,2,frames);
 assert.ok(times[0]>.1 && times[0]<.35,JSON.stringify(times));
 assert.ok(times[1]>.4 && times[1]<.7,JSON.stringify(times));
 assert.throws(()=>referenceAttentionTimes(output,[[0,0]],4,3,frames),/不完整/);
});
test('acoustic CTC onsets override inaccurate line times, respecting repeated letters and silence', () => {
  const vocab = { '<pad>': 0, '|': 1, A: 2, L: 3, O: 4, W: 5 };
  const path = [0,0,0,2,3,0,3,0,1,0,3,4,5,0,0];
  const logits = new Float32Array(path.length * 6).fill(-8);
  path.forEach((id, frame) => logits[frame * 6 + id] = 8);
  const words = [{ text: 'all', time: 0, breakBefore: true }, { text: 'low', time: 0 }];
  const result = ctcAlign(logits, path.length, 6, vocab, words, path.map((_, i) => i * .1));
  assert.ok(Math.abs(result.words[0].time - .3) < .001);
  assert.equal(result.words[1].time, 1);
  assert.ok(result.confidence > .99);
  const parsed = attachTrackLyrics({ lyricsSource: alignedSource(result) });
  assert.deepEqual(parsed.lyrics.words.map((w) => w.time), [.3, 1]);
  assert.equal(parsed.lyrics.granularity, 'word');
  assert.equal(parsed.lyricsSource.origin, 'aligned');
});
test('unsupported text and acoustically mismatching audio cannot produce pretend aligned words', () => {
  assert.throws(() => alignmentTranscript([{ text: '月光' }]), /英文/);
  assert.throws(() => alignmentTranscript([{ text: '123' }]), /英文|数字/);
  const logits = new Float32Array(100 * 4).fill(-10);
  for (let i = 0; i < 100; i++) logits[i * 4] = 10;
  assert.throws(() => ctcAlign(logits, 100, 4, { '<pad>':0, '|':1, A:2, L:3 }, [{ text:'all' }], Array.from({length:100},(_,i)=>i*.02)), /匹配度/);
});
test('applied acoustic times persist and cannot be overwritten by a late automatic lyric response', () => {
  const reference={format:'lrc',origin:'netease',remoteId:'100',label:'Original platform fixture',text:'[00:00]silver paper'};
  const source = alignedSource({ words: [{ text:'silver', time: 1, breakBefore: true },{ text:'paper', time:2.5 }] },reference);
  const current = { provider:'netease', remoteId:'100', ...attachTrackLyrics({ lyricsSource:source }) };
  const saved = remoteTrackForStorage(current);
  assert.equal(storedRemoteTrack(saved).lyrics.words[1].time, 2.5);
  assert.equal(saved.lyricsSource.referenceSource.text,reference.text);
  assert.equal(saved.lyricsSource.referenceSource.origin,'netease');
  const merged = mergeTrackLyrics(current, attachTrackLyrics({ lyricsSource:{ format:'lrc', origin:'netease', text:'[00:00]silver paper' } }));
  assert.equal(merged.lyricsSource.origin, 'aligned');
  assert.equal(merged.lyrics.words[1].time, 2.5);
});
test('model delivery is read-only and allowlisted, without arbitrary URLs or audio endpoints', async () => {
  const prefix='https://pocket.test/api/alignment-model/';
  let fetched;
  const fetcher=async (url) => { fetched=String(url);return Response.json({model_type:'wav2vec2'}); };
  const response=await handleModelRequest(new Request(prefix+'mirror/Xenova/wav2vec2-base-960h/resolve/main/config.json'),fetcher);
  assert.equal(response.status,200);
  assert.equal(fetched,'https://hf-mirror.com/Xenova/wav2vec2-base-960h/resolve/main/config.json');
  for(const suffix of ['mirror/https://evil.test/a','mirror/Xenova/wav2vec2-base-960h/resolve/main/private.json','other/Xenova/wav2vec2-base-960h/resolve/main/config.json'])
    assert.equal((await handleModelRequest(new Request(prefix+suffix),fetcher)).status,404);
  assert.equal((await handleModelRequest(new Request(prefix+'mirror/Xenova/wav2vec2-base-960h/resolve/main/config.json',{method:'POST',body:'audio'}),fetcher)).status,405);
});
test('reference alignment can change timing but cannot change any supplied word',()=>{
 const window={from:0,until:2,words:[{text:'你好',time:0},{text:'欢迎',time:0}]};
 const result=referenceTimingResult({chunks:[{text:'你好',timestamp:[.1,.4]},{text:'欢',timestamp:[.5,.7]},{text:'迎',timestamp:[.7,.9]}]},window,.2);
 assert.equal(result.preservedReference,true);assert.deepEqual(result.words.map(w=>[w.text,w.time]),[['你好',.1],['欢迎',.5]]);
 assert.throws(()=>referenceTimingResult({chunks:[{text:'different words',timestamp:[0,1]}]},window,.9),/未完整对齐/);
 assert.throws(()=>referenceTimingResult({chunks:[{text:'你好欢迎',timestamp:[0,1]}]},window,.0001),/匹配度/);
 assert.throws(()=>referenceTimingResult({chunks:[{text:'你好',timestamp:[1,1.2]},{text:'欢迎',timestamp:[.5,.9]}]},window,.9),/顺序冲突/);
 assert.match(analysisErrorMessage({name:'EncodingError',message:'decode error'}),/无法解码/);
 assert.match(analysisErrorMessage(new Error('fetch failed')),/资源读取失败/);
 assert.match(analysisErrorMessage({code:'AUDIO_READ_FAILED'}),/音频已失效/);
});
test('fixed token decoding follows the reference even when unconstrained logits prefer other text',()=>{
 const force=fixedTokenProcessor([3,4],9);const scores={data:new Float32Array(10).fill(0)};scores.data[7]=10;
 force([[1,2]],scores);assert.equal(scores.data[3],0);assert.equal(scores.data[7],-Infinity);
 scores.data.fill(0);force([[1,2,3]],scores);assert.equal(scores.data[4],0);
 scores.data.fill(0);force([[1,2,3,4]],scores);assert.equal(scores.data[9],0);
 const windows=referenceWindows([{text:'one',time:1,breakBefore:true},{text:'two',time:21,breakBefore:true}],25);
 assert.equal(windows.length,2);assert.equal(windows[1].from,20);
 assert.equal(windows[0].until,21);
 const audio=new Float32Array(4*16000);audio.fill(.1,16000,32000);
 const trimmed=trimReferenceSilence(audio,{from:0,until:4,words:[]});
 assert.equal(trimmed.from,.96);assert.equal(trimmed.until,2.08);
 assert.throws(()=>trimReferenceSilence(new Float32Array(16000),{from:0,until:1}),/静音/);
 assert.throws(()=>referenceWindows([],3),/原歌词/);
 assert.equal(whisperFrameCount(22400*16),1120);
 assert.equal(whisperFrameCount(3*16000),150);
 assert.equal(whisperFrameCount(40*16000),1500);
});
test('the timestamped multilingual model is delivered only through its fixed allowlisted files',async()=>{
 let target;
 const response=await handleModelRequest(new Request('https://pocket.test/api/alignment-model/mirror/onnx-community/whisper-tiny_timestamped/resolve/main/onnx/encoder_model_quantized.onnx'),async url=>{target=String(url);return new Response('fixture');});
 assert.equal(response.status,200);assert.ok(target.startsWith('https://hf-mirror.com/onnx-community/whisper-tiny_timestamped/'));
 const invalid=await handleModelRequest(new Request('https://pocket.test/api/alignment-model/mirror/onnx-community/arbitrary/resolve/main/config.json'));
 assert.equal(invalid.status,404);
 const base='https://pocket.test/api/alignment-model/official/onnx-community/whisper-base_timestamped/resolve/main/';
 const file=await handleModelRequest(new Request(base+'onnx/decoder_model_merged_quantized.onnx'),async url=>{target=String(url);return new Response('fixture');});
 assert.equal(file.status,200);
 assert.equal(target,'https://huggingface.co/onnx-community/whisper-base_timestamped/resolve/main/onnx/decoder_model_merged_quantized.onnx');
 assert.equal((await handleModelRequest(new Request(base+'other.onnx'),()=>assert.fail('not allowlisted'))).status,404);
});
