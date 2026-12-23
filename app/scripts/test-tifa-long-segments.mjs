import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
const out='design/qa/tifa-long-segments';await fs.mkdir(out,{recursive:true});
execFileSync('.local/tifa-venv/Scripts/python.exe',['scripts/create-long-lyric-fixtures.py'],{windowsHide:true,stdio:'ignore'});
const cases=JSON.parse(await fs.readFile('.local/tifa-long-fixtures/cases.json','utf8'));
const results=[];
for(const sample of cases){
  const started=Date.now(),form=new FormData();form.append('audio',new Blob([await fs.readFile(`.local/tifa-long-fixtures/${sample.name}.wav`)]),'authored.wav');form.append('reference',JSON.stringify({words:sample.words,useCache:false}));
  const response=await fetch('http://127.0.0.1:4174/api/local-alignment/jobs',{method:'POST',body:form});const job=await response.json();assert.ok(response.ok,job.error);let data;
  try{
    for(let i=0;i<600;i++){
      data=await(await fetch(`http://127.0.0.1:4174/api/local-alignment/jobs/${job.id}`)).json();
      if(['ready','error','cancelled'].includes(data.stage))break;
      await new Promise(r=>setTimeout(r,1000));
    }
    assert.equal(data.stage,'ready',data.error);const result=data.result;
    assert.equal(result.windowing,'adaptive-long-v4');assert.deepEqual(result.words.map(w=>w.text),sample.words.map(w=>w.text));
    const known=result.words.filter(w=>w.time!==null);assert.equal(known.length,sample.words.length);assert.ok(known.every((w,i)=>!i||w.time>=known[i-1].time));
    const maxDeviation=Math.max(...result.words.map((word,i)=>{const position=sample.positions[Math.floor(i/3)];assert.ok(word.time>=position-.4&&word.time<=position+sample.voiceDuration+.4,`${sample.name}: native word outside authored phrase`);return Math.max(position-word.time,word.time-position-sample.voiceDuration,0);}));
    const summary={name:sample.name,duration:sample.duration,referenceLines:1,words:result.words.length,timedWords:known.length,elapsedSeconds:(Date.now()-started)/1000,nativeSeconds:result.seconds,maxPhraseRangeDeviation:maxDeviation,windowing:result.windowing};results.push(summary);console.log(JSON.stringify(summary));
  }catch(error){await fetch(`http://127.0.0.1:4174/api/local-alignment/jobs/${job.id}`,{method:'DELETE'});throw error;}
}
await fs.writeFile(out+'/native-results.json',JSON.stringify({passed:true,originalAuthoredAudio:true,results,groundTruth:'Authored phrase placement ranges; no independent per-word annotation or singing accuracy rate'},null,2));
