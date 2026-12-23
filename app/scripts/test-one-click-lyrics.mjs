import { chromium, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { taggedWave } from '../tests/fixtures/lyric-audio.mjs';
import { execFileSync } from 'node:child_process';
const out = 'design/qa/one-click-lyrics'; await fs.mkdir(out,{recursive:true});
const fixture = '.local/alignment-fixture/spoken-original.wav';
try { await fs.access(fixture); } catch {
  await fs.mkdir('.local/alignment-fixture',{recursive:true});
  execFileSync('powershell.exe',['-NoProfile','-Command',`Add-Type -AssemblyName System.Speech; $synth = New-Object System.Speech.Synthesis.SpeechSynthesizer; $synth.SelectVoice('Microsoft Zira Desktop'); $synth.SetOutputToWaveFile('.local/alignment-fixture/spoken-original.wav'); $synth.Speak('silver paper lanterns'); $synth.Dispose()`],{windowsHide:true});
}
const wave = await fs.readFile(fixture);
const browser = await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
const checks=[],errors=[];let current;
async function page(mockFailure=false) {
  const c=await browser.newContext({viewport:{width:390,height:844}});
  await c.addInitScript((fail) => {
    localStorage.setItem('pocket:preferences',JSON.stringify({lyricsEnabled:false,lyricsMode:'inside'}));
    const Native=window.Worker;
    window.Worker=class extends Native {
      constructor(...args){super(...args);this.addEventListener('message',({data})=>{if(data.type==='complete')window.__aligned=data.result;});}
    };
    if(fail)window.Worker=class { postMessage({type}){if(type==='prepare')return;window.__workerAttempts=(window.__workerAttempts||0)+1;setTimeout(()=>this.onmessage?.({data:{type:'error',error:'Fixture download failed'}}),100);}terminate(){} };
  },mockFailure);
  const p=await c.newPage(); current=p;p.on('pageerror',(e)=>errors.push(e.message));
  await p.route('**/api/local-alignment/status',r=>r.fulfill({json:{available:false}}));
  await p.route('**/api/music/lyrics',r=>r.fulfill({json:{lyricsStatus:'unavailable',lyricsChecked:true}}));
  await p.goto('http://127.0.0.1:4174/');
  await p.getByRole('button',{name:'导入音乐与管理收藏',exact:true}).click();
  return {p,c};
}
async function add(p,lyrics) {
  await p.getByLabel('选择本地音乐文件').setInputFiles({name:'original-one-click.wav',mimeType:'audio/wav',buffer:taggedWave(wave,{lyrics})});
  await expect(p.locator('dialog')).not.toBeVisible();
  await expect(p.getByRole('button',{name:'隐藏歌词',exact:true})).toBeVisible();
}
try {
  {
    const {p,c}=await page();let requests=0;
    p.on('request',(r)=>{if(r.url().includes('/api/alignment-model/'))requests++;});
    await add(p,'[00:00]<00:01>silver <00:19.90>paper <00:21.70>lanterns');
    await expect.poll(()=>p.locator('audio').evaluate(a=>a.src.startsWith('blob:')&&!a.paused)).toBe(true);
    await p.locator('audio').evaluate(a=>{a.pause();a.currentTime=1.1;});
    await expect(p.locator('.lyric-word')).toHaveCount(1);
    assert.equal(requests,0);
    checks.push('A single file import enables lyrics, selects and plays that song, and uses supplied word timing without a model download');await c.close();
  }
  {
    const {p,c}=await page();
    await add(p,'[00:00]silver paper lanterns');
    await expect(p.locator('.lyrics-surface')).toContainText('正在');
    assert.equal(await p.locator('audio').evaluate(a=>a.paused),true);
    await p.waitForFunction(()=>!!window.__aligned,null,{timeout:360000});
    await expect(p.locator('.lyrics-surface')).toHaveAttribute('data-timing','word');
    await expect.poll(()=>p.locator('audio').evaluate(a=>!a.paused)).toBe(true);
    const times=await p.evaluate(()=>window.__aligned.words.map(w=>w.time));assert.equal(times.length,3);
    await p.locator('audio').evaluate((a,t)=>{a.pause();a.currentTime=t+.05;},times[0]);
    await expect(p.locator('.lyric-word')).toHaveCount(1);
    await expect(p.locator('dialog')).not.toBeVisible();
    await p.screenshot({path:`${out}/01-automatic-word.png`});
    checks.push('A single line-lyric file import automatically downloads, runs the actual acoustic model and applies word timing with no analyze/apply/settings steps');await c.close();
  }
  {
    const {p,c}=await page();let resolves=0;
    const remote={provider:'netease',remoteId:'100',title:'Original import fixture',artist:'pocket fixture',album:'Original',durationHint:48,lyricsChecked:true,lyricsSource:{format:'lrc',origin:'netease',remoteId:'100',timingVersion:2,label:'Original timed fixture',text:'[00:00]<00:01>silver <00:02>paper'}};
    await p.route('**/api/music/import',r=>r.fulfill({json:{track:remote}}));
    await p.route('**/api/music/resolve',r=>{resolves++;return r.fulfill({json:{status:'ready',src:'/audio/ambient-0.wav',message:'Original audio fixture'}});});
    await p.getByLabel('网易云或QQ音乐分享链接').fill('https://music.163.com/song?id=100');
    await p.getByRole('button',{name:'导入歌曲',exact:true}).click();
    await expect(p.locator('dialog')).not.toBeVisible();
    await expect.poll(()=>p.locator('audio').evaluate(a=>!a.paused)).toBe(true);
    await p.locator('audio').evaluate(a=>{a.pause();a.currentTime=1.1;});
    await expect(p.locator('.lyric-word')).toHaveText(['silver']);
    assert.equal(resolves,1);
    checks.push('A platform link import resolves the selected recording once, enables lyrics and starts playback without a center-wheel step');await c.close();
  }
  {
    const {p,c}=await page();
    await p.evaluate(()=>{
      window.__running=0;window.__maxRunning=0;window.__jobs=0;
      window.Worker=class {
        postMessage({words,type}){
          if(type==='prepare')return;
          window.__jobs++;window.__running++;window.__maxRunning=Math.max(window.__maxRunning,window.__running);
          this.busy=true;this.timer=setTimeout(()=>{this.busy=false;window.__running--;this.onmessage?.({data:{type:'complete',result:{words:words.map((w,i)=>({...w,time:1+i,confidence:.9})),confidence:.9}}});},800);
        }
        terminate(){clearTimeout(this.timer);if(this.busy){this.busy=false;window.__running--;}}
      };
    });
    await p.getByLabel('选择本地音乐文件').setInputFiles(['first','second'].map(name=>({name:`${name}.wav`,mimeType:'audio/wav',buffer:taggedWave(wave,{title:name,lyrics:name==='first'?'[00:00]silver paper lanterns':'[00:00]silver paper'})})));
    await expect.poll(()=>p.evaluate(()=>window.__jobs)).toBe(2);
    await expect.poll(()=>p.evaluate(()=>window.__running)).toBe(0);
    assert.equal(await p.evaluate(()=>window.__maxRunning),1);
    await expect.poll(()=>p.locator('audio').evaluate(a=>!a.paused)).toBe(true);
    checks.push('Batch imports queue one model worker at a time and start the first prepared song automatically');await c.close();
  }
  {
    const {p,c}=await page(true);
    await add(p,'[00:00]silver paper lanterns');
    await expect.poll(()=>p.evaluate(()=>window.__workerAttempts),{timeout:20000}).toBe(3);
    await expect(p.locator('.lyrics-surface')).toContainText('资源读取失败');
    await expect(p.locator('.lyrics-surface button')).toHaveCount(0);
    await p.waitForTimeout(1200);assert.equal(await p.evaluate(()=>window.__workerAttempts),3);
    assert.equal(await p.locator('audio').evaluate(a=>a.paused),false);
    checks.push('Transient model failures retry twice without clicks, then leave a quiet final status and keep music playable without an endless loop');await c.close();
  }
  {
    const {p,c}=await page();
    await p.evaluate(()=>{
      localStorage.setItem('pocket:remote-tracks',JSON.stringify([{provider:'netease',remoteId:'101',title:'Original older import',artist:'pocket fixture',album:'Original',lyricsChecked:true,lyricsSource:{format:'lrc',origin:'netease',timingVersion:2,text:'[00:00]silver paper'}}]));
    });
    await p.route('**/api/music/resolve',r=>r.fulfill({json:{status:'ready',src:'/audio/ambient-0.wav',message:'Original audio fixture'}}));
    await c.addInitScript(()=>{window.__oldAttempts=0;window.Worker=class {
      postMessage({words,type}){if(type==='prepare')return;window.__oldAttempts++;setTimeout(()=>this.onmessage?.({data:window.__oldAttempts===1?{type:'error',error:'Temporary network failure'}:{type:'complete',result:{words:words.map((w,i)=>({...w,time:1+i,confidence:.9})),confidence:.9}}}),80);}terminate(){}
    };});
    await p.reload();
    await p.locator('.wheel-menu').click();
    await p.locator('.device-menu button').filter({hasText:/^Music$/}).click();
    await p.locator('.device-menu button').last().click();
    await expect(p.getByRole('button',{name:'隐藏歌词',exact:true})).toBeVisible();
    await expect(p.locator('.lyrics-surface')).toHaveAttribute('data-timing','word',{timeout:20000});
    await p.locator('audio').evaluate(a=>{a.pause();a.currentTime=1.1;});
    await expect(p.locator('.lyric-word')).toHaveText(['silver']);
    assert.equal(await p.evaluate(()=>window.__oldAttempts),2);
    await expect(p.locator('.lyrics-surface button')).toHaveCount(0);
    const saved=await p.evaluate(()=>JSON.parse(localStorage.getItem('pocket:remote-tracks'))[0]);
    assert.equal(saved.autoLyrics,true);assert.equal(saved.lyricsSource.origin,'aligned');
    checks.push('Earlier imported songs migrate automatically, enable lyrics on selection, recover from a temporary failure and persist the completed result with no analysis/apply/retry clicks');await c.close();
  }
  {
    const {p,c}=await page();
    await p.evaluate(()=>localStorage.setItem('pocket:remote-tracks',JSON.stringify(['201','202'].map(remoteId=>({provider:'netease',remoteId,title:'Original pending fixture',artist:'pocket fixture',album:'Original',lyricsChecked:true})))));
    const ids=[];
    await p.route('**/api/music/lyrics',async r=>{
      const {remoteId}=r.request().postDataJSON();ids.push(remoteId);await new Promise(resolve=>setTimeout(resolve,remoteId==='201'?200:50));
      await r.fulfill({json:{lyricsStatus:'ready',lyricsChecked:true,lyricsSource:{format:'lrc',origin:'netease',remoteId,timingVersion:2,text:'[00:00]<00:01>silver <00:02>paper'}}});
    });
    await p.reload();
    await expect.poll(()=>p.evaluate(()=>JSON.parse(localStorage.getItem('pocket:remote-tracks')).filter(t=>!!t.lyricsSource).length),{timeout:20000}).toBe(2);
    assert.deepEqual(ids.sort(),['201','202']);
    checks.push('Older collections with missing lyrics fetch and persist them automatically, with independent concurrent requests and no manual actions');await c.close();
  }
  {
    const {p,c}=await page();let models=0;
    p.on('request',r=>{if(r.url().includes('/api/alignment-model/'))models++;});
    await p.route('**/api/music/import',r=>r.fulfill({json:{track:{provider:'netease',remoteId:'501',title:'Original unavailable fixture',artist:'pocket fixture',album:'Original',lyricsChecked:true,lyricsSource:{format:'lrc',origin:'netease',timingVersion:2,text:'[00:00]silver paper'}}}}));
    await p.route('**/api/music/resolve',r=>r.fulfill({json:{status:'restricted',message:'Original fixture: no permitted public audio'}}));
    await p.getByLabel('网易云或QQ音乐分享链接').fill('https://music.163.com/song?id=501');
    await p.getByRole('button',{name:'导入歌曲',exact:true}).click();
    await expect(p.locator('.cloud-source')).toContainText('no permitted public audio');
    await p.keyboard.press('Escape');
    await expect(p.locator('.lyric-fallback-text')).toContainText('silver paper');
    assert.equal(models,0);checks.push('Unavailable full audio produces a specific cause without downloading a model or substituting a recording');await c.close();
  }
  {
    const {p,c}=await page();let models=0;
    await p.evaluate(()=>localStorage.setItem('pocket:remote-tracks',JSON.stringify([{provider:'netease',remoteId:'601',title:'Original draft migration',artist:'pocket fixture',autoLyrics:true,lyricsChecked:true,lyricsSource:{origin:'aligned',format:'lrc',label:'本机识别歌词 · 草稿',text:'[00:00]<00:00>wrong <00:01>draft'}}])));
    await p.route('**/api/music/lyrics',r=>r.fulfill({json:{lyricsStatus:'ready',lyricsChecked:true,lyricsSource:{origin:'netease',format:'lrc',remoteId:'601',timingVersion:2,label:'Original platform fixture',text:'[00:00]<00:01>silver <00:02>paper'}}}));
    p.on('request',r=>{if(r.url().includes('/api/alignment-model/'))models++;});await p.reload();
    await expect.poll(()=>p.evaluate(()=>JSON.parse(localStorage.getItem('pocket:remote-tracks'))[0]?.lyricsSource?.origin),{timeout:20000}).toBe('netease');
    assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('pocket:remote-tracks'))[0].lyricsSource.text.includes('wrong')),false);
    assert.equal(models,0);checks.push('Old generated lyric drafts are discarded and replaced with fetched platform text without recognition');await c.close();
  }
  assert.deepEqual(errors,[]);
  await fs.writeFile(`${out}/results.json`,JSON.stringify({passed:true,checks,errors},null,2));console.log(`${checks.length} one-click lyric checks passed.`);
}catch(error){await current?.screenshot({path:`${out}/failure.png`}).catch(()=>{});await fs.writeFile(`${out}/results.json`,JSON.stringify({passed:false,checks,errors,error:error.stack},null,2));throw error;}
finally{await browser.close();}
