import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {taggedWave} from '../tests/fixtures/lyric-audio.mjs';
const out='design/qa/tifa-long-segments';await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true});
const context=await browser.newContext({viewport:{width:1440,height:960}});
await context.addInitScript(()=>{localStorage.setItem('pocket:preferences',JSON.stringify({lyricsEnabled:true,lyricsMode:'left'}));window.Worker=class{constructor(){throw Error('Native alignment must not use the browser model');}};});
const p=await context.newPage(),errors=[];let jobs=0,result;
p.on('pageerror',e=>errors.push(e.message));
p.on('request',r=>{if(r.url().endsWith('/api/local-alignment/jobs')&&r.method()==='POST')jobs++;});
p.on('response',async response=>{if(response.request().method()==='GET'&&/\/api\/local-alignment\/jobs\/[a-f0-9-]{36}$/.test(response.url())){const data=await response.json().catch(()=>null);if(data?.stage==='ready')result=data.result;}});
try{
  const cases=JSON.parse(await fs.readFile('.local/tifa-long-fixtures/cases.json','utf8')),sample=cases.find(c=>c.name==='long-unsegmented-verse');
  await p.goto('http://127.0.0.1:4174/#import');
  await p.getByLabel('选择本地音乐文件').setInputFiles({name:'Authored long verse.wav',mimeType:'audio/wav',buffer:taggedWave(await fs.readFile('.local/tifa-long-fixtures/long-unsegmented-verse.wav'),{title:'Authored long verse',artist:'',lyrics:'[00:00]'+sample.words.map(w=>w.text).join(' ')})});
  await expect.poll(()=>result?.words?.filter(w=>Number.isFinite(w.time)).length,{timeout:150000}).toBe(24);
  await expect(p.locator('dialog')).not.toBeVisible({timeout:15000});await expect(p.locator('.song-label strong')).toHaveText('Authored long verse');assert.equal(jobs,1);assert.equal(result.windowing,'adaptive-long-v2');
  const last=result.words.at(-1),selector=`.lyrics-surface .lyric-word[data-time="${last.time}"]`;
  await p.locator('main > audio').evaluate((a,time)=>{a.pause();a.currentTime=time-.05;},last.time);await expect(p.locator(selector)).toHaveCount(0);
  await p.locator('main > audio').evaluate((a,time)=>{a.currentTime=time+.05;},last.time);await expect(p.locator(selector)).toHaveCount(1);
  await p.screenshot({path:out+'/01-desktop-authored.png',animations:'disabled'});
  await p.setViewportSize({width:390,height:844});await p.screenshot({path:out+'/02-phone-authored.png',animations:'disabled'});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(errors,[]);await fs.writeFile(out+'/browser-results.json',JSON.stringify({passed:true,jobs,timedWords:24,checks:['one import starts native long-reference alignment automatically','complete original reference and native word times retained','final word absent before its onset and revealed after it','desktop and phone layout fit'],errors},null,2));console.log(JSON.stringify({passed:true,jobs,timedWords:24,errors}));
}finally{await browser.close();}
