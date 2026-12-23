import {chromium,expect} from '@playwright/test';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {taggedWave} from '../tests/fixtures/lyric-audio.mjs';
const out='design/qa/import-preparation';await fs.mkdir(out,{recursive:true});
const wave=await fs.readFile('.local/recognition-fixture/english.wav');
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
const checks=[],errors=[];let current;
async function page(tracks=[]){
 const c=await browser.newContext({viewport:{width:390,height:844}});
 await c.addInitScript(tracks=>{
  localStorage.setItem('pocket:preferences',JSON.stringify({lyricsEnabled:true,lyricsMode:'inside'}));
  if(tracks.length)localStorage.setItem('pocket:remote-tracks',JSON.stringify(tracks));
  window.__workers=0;window.__jobs=0;window.__prepares=0;window.__running=0;window.__maxRunning=0;window.__starts=[];
  window.Worker=class{
   constructor(){window.__workers++;}
   postMessage({type,words,jobId}){
    if(type==='prepare'){window.__prepares++;setTimeout(()=>this.onmessage?.({data:{type:'prepared',jobId}}),0);return;}
    window.__jobs++;window.__running++;window.__maxRunning=Math.max(window.__maxRunning,window.__running);
    const audio=document.querySelector('audio');window.__starts.push({src:audio.src,paused:audio.paused,time:audio.currentTime});this.busy=true;
    this.timer=setTimeout(()=>{this.busy=false;window.__running--;this.onmessage?.({data:{type:'complete',jobId,result:{words:words.map((w,i)=>({...w,time:.2+i*.4})),confidence:.9}}});},window.__delay || 450);
   }
   terminate(){clearTimeout(this.timer);if(this.busy){this.busy=false;window.__running--;}}
  };
 },tracks);
 const p=await c.newPage();current=p;p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/api/local-alignment/status',r=>r.fulfill({json:{available:false}}));
 await p.route('**/api/music/lyrics',r=>r.fulfill({json:{lyricsStatus:'unavailable',lyricsChecked:true}}));
 await p.route('**/fixtures/prepared.wav',r=>r.fulfill({body:wave,contentType:'audio/wav'}));
 return {p,c};
}
const remote=id=>({provider:'netease',remoteId:id,title:'Original background fixture',artist:'pocket fixture',album:'Original',lyricsChecked:true,lyricsSource:{format:'lrc',origin:'netease',timingVersion:2,text:'[00:00]silver paper lanterns'}});
async function addLocal(p,bytes,name){
 if(!await p.locator('dialog').isVisible())await p.getByRole('button',{name:'导入音乐与管理收藏',exact:true}).click();
 const previous=await p.locator('audio').getAttribute('src');
 await p.getByLabel('选择本地音乐文件').setInputFiles({name,mimeType:'audio/wav',buffer:bytes});
 await expect.poll(()=>p.locator('audio').evaluate((a,old)=>a.src!==old && !a.paused,previous)).toBe(true);
}
try{
 {
  const {p,c}=await page();let resolves=0;
  await p.route('**/api/music/import',r=>r.fulfill({json:{track:remote('710')}}));
  await p.route('**/api/music/resolve',r=>{resolves++;return r.fulfill({json:{status:'ready',src:'/fixtures/prepared.wav'}});});
  await p.goto('http://127.0.0.1:4174/#import');
  await p.locator('audio').evaluate(a=>{a.currentTime=1;});
  await p.getByLabel('网易云或QQ音乐分享链接').fill('https://music.163.com/song?id=710');await p.getByRole('button',{name:'导入歌曲',exact:true}).click();
  await expect.poll(()=>p.evaluate(()=>window.__jobs)).toBe(1);
  const start=await p.evaluate(()=>window.__starts[0]);assert.ok(start.paused);assert.equal(start.time,0);assert.ok(!start.src.includes('/fixtures/prepared.wav'));
  await expect.poll(()=>p.locator('audio').evaluate(a=>!a.paused && a.src.includes('/fixtures/prepared.wav'))).toBe(true);
  assert.equal(resolves,1);
  const saved=await p.evaluate(()=>JSON.parse(localStorage.getItem('pocket:remote-tracks'))[0]);assert.equal(saved.lyricsSource.origin,'aligned');assert.equal(saved.preparedAudio,undefined);assert.equal(saved.src,undefined);
  checks.push('A link import resolves and aligns audio before it is attached to playback; automatic playback reuses the URL once and never saves it');await c.close();
 }
 {
  const {p,c}=await page([remote('711')]);let resolves=0;
  await p.route('**/api/music/resolve',r=>{resolves++;return r.fulfill({json:{status:'ready',src:'/fixtures/prepared.wav'}});});
  await p.goto('http://127.0.0.1:4174/');
  await expect.poll(()=>p.evaluate(()=>JSON.parse(localStorage.getItem('pocket:remote-tracks'))[0].lyricsSource.origin)).toBe('aligned');
  assert.ok(await p.locator('audio').evaluate(a=>a.paused && !a.src.includes('/fixtures/prepared.wav')));assert.equal(resolves,1);
  checks.push('An unselected collection song prepares in the background without switching or playing the current audio');await c.close();
 }
 {
  const {p,c}=await page();await p.goto('http://127.0.0.1:4174/');
  const one=taggedWave(wave,{title:'Original cache fixture',artist:'',lyrics:'[00:00]silver paper'});
  const two=taggedWave(wave,{title:'Original cache fixture two',artist:'',lyrics:'[00:00]silver paper lanterns'});
  await addLocal(p,one,'one.wav');await addLocal(p,two,'two.wav');
  assert.equal(await p.evaluate(()=>window.__workers),1);assert.equal(await p.evaluate(()=>window.__jobs),2);assert.equal(await p.evaluate(()=>window.__maxRunning),1);
  await addLocal(p,one,'same-bytes-new-name.wav');assert.equal(await p.evaluate(()=>window.__jobs),2);
  await p.reload();await addLocal(p,one,'after-reload.wav');assert.equal(await p.evaluate(()=>window.__jobs),0);assert.equal(await p.evaluate(()=>window.__workers),0);
  checks.push('Different tracks reuse one serialized worker; identical bytes and reference reuse cached onsets across object URLs and page reloads without a worker');await c.close();
 }
 {
  const {p,c}=await page(['721','722','723'].map(remote));let running=0,max=0,count=0;const resolvedIds=[];
  await p.route('**/api/music/resolve',async r=>{count++;resolvedIds.push(r.request().postDataJSON().remoteId);running++;max=Math.max(max,running);await new Promise(resolve=>setTimeout(resolve,120));running--;await r.fulfill({json:{status:'ready',src:'/fixtures/prepared.wav'}});});
  await p.goto('http://127.0.0.1:4174/');
  await expect.poll(()=>p.evaluate(()=>JSON.parse(localStorage.getItem('pocket:remote-tracks')).filter(t=>t.lyricsSource.origin==='aligned').length)).toBe(3);
  assert.equal(count,3,JSON.stringify(resolvedIds));assert.ok(max<=2);assert.equal(await p.evaluate(()=>window.__maxRunning),1);assert.equal(await p.locator('audio').evaluate(a=>a.paused),true);
  checks.push('Batch background preparation bounds remote resolves to two, serializes inference, and never starts unselected songs');await c.close();
 }
 {
  const {p,c}=await page();await p.goto('http://127.0.0.1:4174/');
  await p.evaluate(async()=>{
   const {analyzeAudio}=await import('/src/alignment-client.js');window.__delay=1200;window.__cancel=new AbortController();
   window.__first=analyzeAudio({src:'/fixtures/prepared.wav',words:[{text:'silver',time:0,breakBefore:true}],signal:window.__cancel.signal}).catch(e=>e.name);
  });
  await expect.poll(()=>p.evaluate(()=>window.__jobs)).toBe(1);
  const next=await p.evaluate(async()=>{
   window.__cancel.abort();window.__delay=40;
   const {analyzeAudio}=await import('/src/alignment-client.js');
   const result=await analyzeAudio({src:'/fixtures/prepared.wav',words:[{text:'paper',time:0,breakBefore:true}]});
   return {first:await window.__first,text:result.words[0].text,workers:window.__workers,max:window.__maxRunning};
  });
  assert.equal(next.first,'AbortError');assert.equal(next.text,'paper');assert.equal(next.workers,2);assert.equal(next.max,1);
  checks.push('Cancelling active inference releases its worker immediately and the next queued job completes without stale results or overlapping workers');await c.close();
 }
 assert.deepEqual(errors,[]);await fs.writeFile(out+'/results.json',JSON.stringify({passed:true,checks,errors},null,2));console.log(checks.length+' import preparation checks passed.');
}catch(error){await current?.screenshot({path:out+'/failure.png'}).catch(()=>{});await fs.writeFile(out+'/results.json',JSON.stringify({passed:false,checks,errors,error:error.stack},null,2));throw error;}
finally{await browser.close();}
