import { chromium,expect } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { taggedWave } from '../tests/fixtures/lyric-audio.mjs';
const out='design/qa/recognition';await fs.mkdir(out,{recursive:true});await fs.mkdir('.local/recognition-fixture',{recursive:true});
const folder=path.resolve('.local/recognition-fixture').replaceAll("'","''");
execFileSync('powershell.exe',['-NoProfile','-Command',`Add-Type -AssemblyName System.Speech; $synth=New-Object System.Speech.Synthesis.SpeechSynthesizer; $format=New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono); $synth.SelectVoice('Microsoft Zira Desktop'); $synth.SetOutputToWaveFile('${folder}/english.wav',$format); $synth.Speak('Silver paper lanterns.'); $synth.SelectVoice('Microsoft Huihui Desktop'); $synth.SetOutputToWaveFile('${folder}/chinese.wav',$format); $synth.Speak('你好，欢迎来到音乐世界。'); $synth.SetOutputToWaveFile('${folder}/chinese-tail.wav',$format); $synth.Speak('今天阳光很好。'); $synth.Dispose()`],{windowsHide:true});
function pcm(wave){for(let i=12;i<wave.length;){const size=wave.readUInt32LE(i+4);if(wave.toString('ascii',i,i+4)==='data')return wave.subarray(i+8,i+8+size);i+=8+size+(size%2);}throw new Error('No fixture PCM');}
function joinedWave(first,last){const a=pcm(first),b=pcm(last);const data=Buffer.concat([a,Buffer.alloc(22*32000-a.length),b]);const h=Buffer.alloc(44);h.write('RIFF');h.writeUInt32LE(36+data.length,4);h.write('WAVEfmt ',8);h.writeUInt32LE(16,16);h.writeUInt16LE(1,20);h.writeUInt16LE(1,22);h.writeUInt32LE(16000,24);h.writeUInt32LE(32000,28);h.writeUInt16LE(2,32);h.writeUInt16LE(16,34);h.write('data',36);h.writeUInt32LE(data.length,40);return Buffer.concat([h,data]);}
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
const c=await browser.newContext({viewport:{width:390,height:844}});const errors=[],checks=[],results=[];let p;
await c.route('**/api/local-alignment/status',r=>r.fulfill({json:{available:false}}));
await c.addInitScript(()=>{localStorage.setItem('pocket:preferences',JSON.stringify({lyricsEnabled:false,lyricsMode:'inside'}));window.__workerCount=0;const Native=window.Worker;window.Worker=class extends Native{constructor(...args){super(...args);window.__workerCount++;const start=performance.now();this.addEventListener('message',({data})=>{if(data.type==='complete'){window.__recognition=data.result;window.__engineMs=performance.now()-start;}if(data.type==='error')window.__engineError={message:data.error,details:data.details};});}};});
try {
 for(const language of ['english','chinese']){
  p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));
  const reference=language==='english'?'Silver paper lanterns.':'你好欢迎来到音乐世界今天阳光很好';
  const referenceLrc=language==='english'?'[00:00]'+reference:'[00:00]你好欢迎来到音乐世界\n[00:22]今天阳光很好';
  let lookups=0;
  await p.route('**/api/music/lyrics',r=>{lookups++;return r.fulfill({json:{lyricsStatus:'ready',lyricsChecked:true,lyricsSource:{origin:'netease',remoteId:'100',format:'lrc',label:'Original platform lyric fixture',timingVersion:2,text:referenceLrc}}});});
  await p.goto('http://127.0.0.1:4174/');await p.getByRole('button',{name:'导入音乐与管理收藏',exact:true}).click();
  let wave=await fs.readFile(`.local/recognition-fixture/${language}.wav`);
  const firstPhraseDuration=pcm(wave).length/32000;
  if(language==='chinese')wave=joinedWave(wave,await fs.readFile('.local/recognition-fixture/chinese-tail.wav'));
  await p.getByLabel('选择本地音乐文件').setInputFiles({name:`${language}.wav`,mimeType:'audio/wav',buffer:taggedWave(wave,{title:'Original speech fixture',artist:'pocket fixture',lyrics:'[00:00]wrong embedded wording'})});
  await p.waitForFunction(()=>window.__recognition || window.__engineError,null,{timeout:360000});
  const data=await p.evaluate(()=>({result:window.__recognition,error:window.__engineError,coldMs:window.__engineMs}));assert.ok(data.result,JSON.stringify(data));assert.equal(lookups,1);
  const text=data.result.words.map(w=>w.text).join(' ');console.log(JSON.stringify({language,text,times:data.result.words.map(w=>w.time)}));
  assert.equal(text.replace(/\s/g,''),reference.replace(/\s/g,''));
  let benchmark;
  if(language==='chinese'){
   assert.equal(data.result.method,'reference-alignment');assert.equal(data.result.decodePasses,2);assert.ok(data.result.words.find(w=>w.text==='今天').time>21.5);assert.ok(data.result.words.find(w=>w.text==='世界').time<firstPhraseDuration,'A word must not drift into the following silent interval');
   benchmark=await p.evaluate(async lrc=>{
    const client=performance.getEntriesByType('resource').find(entry=>new URL(entry.name).pathname==='/src/alignment-client.js');
    const {analyzeAudio}=await import(client?.name||'/src/alignment-client.js'),{parseLyrics}=await import('/src/lyrics.js');
    const src=document.querySelector('audio').src,words=parseLyrics(lrc).words,count=window.__workerCount;
    let start=performance.now();const cached=await analyzeAudio({src,words});const cachedMs=performance.now()-start;
    start=performance.now();const warm=await analyzeAudio({src,words,useCache:false});
    return {cached:cached.cached,cachedMs,warmMs:performance.now()-start,workersBefore:count,workersAfter:window.__workerCount,decodePasses:warm.decodePasses,words:warm.words.map(w=>w.text)};
   },referenceLrc);
   assert.equal(benchmark.cached,true);assert.equal(benchmark.workersAfter,benchmark.workersBefore);assert.equal(benchmark.decodePasses,2);assert.deepEqual(benchmark.words,data.result.words.map(w=>w.text));
   checks.push('The real multilingual model reuses its worker, needs one decoder pass per window, and reuses an exact audio/reference cache without inference');
   console.log(JSON.stringify({coldMs:data.coldMs,...benchmark}));
  }
  await expect.poll(()=>p.locator('audio').evaluate(a=>!a.paused)).toBe(true);
  await p.locator('audio').evaluate((a,t)=>{a.pause();a.currentTime=t+.03;},data.result.words[0].time);
  await expect(p.locator('.lyric-word')).not.toHaveCount(0);
  await p.screenshot({path:`${out}/${language}.png`});
  results.push({language,words:data.result.words.length,method:data.result.method,times:data.result.words.map(w=>w.time),coldMs:data.coldMs,...(benchmark?{benchmark}:{})});checks.push(`${language} audio aligns against the fetched platform text while preserving every original word`);await p.close();
 }
 p=await c.newPage();await p.goto('http://127.0.0.1:4174/');
 const expired=await p.evaluate(async()=>{
   const {analyzeAudio}=await import('/src/alignment-client.js');const {analysisErrorMessage}=await import('/src/recognition.js');
   const src=URL.createObjectURL(new Blob(['original invalidated fixture']));URL.revokeObjectURL(src);
   try{await analyzeAudio({src,words:[{text:'silver'}]});return null;}catch(error){return {code:error.code,message:analysisErrorMessage(error)};}
 });assert.equal(expired.code,'AUDIO_READ_FAILED');assert.match(expired.message,/音频已失效/);checks.push('An expired audio URL is identified separately from model download and decoding errors');
 await p.getByRole('button',{name:'导入音乐与管理收藏',exact:true}).click();let modelRequests=0;
 p.on('request',r=>{if(r.url().includes('/api/alignment-model/'))modelRequests++;});
 await p.getByLabel('选择本地音乐文件').setInputFiles({name:'no-reference.wav',mimeType:'audio/wav',buffer:taggedWave(await fs.readFile('.local/recognition-fixture/english.wav'),{title:'Unknown fixture',artist:''})});
 await expect(p.locator('.lyrics-surface')).toContainText('没有匹配到平台原歌词');
 await expect(p.locator('.lyric-word')).toHaveCount(0);assert.equal(modelRequests,0);checks.push('Missing platform/reference text stops processing without creating replacement lyrics');
 assert.deepEqual(errors,[]);await fs.writeFile(`${out}/results.json`,JSON.stringify({passed:true,checks,results,errors,note:'Original synthesized English/Chinese speech; this is not verification of the user commercial recording.'},null,2));
}catch(error){await p?.screenshot({path:`${out}/failure.png`}).catch(()=>{});await fs.writeFile(`${out}/results.json`,JSON.stringify({passed:false,checks,results,errors,error:error.stack},null,2));throw error;}
finally{await browser.close();}
