import {chromium,expect} from '@playwright/test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';
import {taggedWave} from '../tests/fixtures/lyric-audio.mjs';
const out='design/qa/emphasis-color';await fs.mkdir(out,{recursive:true});
const b=await chromium.launch({channel:'msedge',headless:true}),c=await b.newContext({viewport:{width:1440,height:1000},deviceScaleFactor:2});
await c.route('**/api/netease/status',r=>r.fulfill({json:{available:true,loggedIn:false,sync:{stage:'idle'}}}));await c.route('**/api/music/lyrics',r=>r.fulfill({status:404,json:{error:'Authored fixture'}}));
await c.addInitScript(()=>{if(!localStorage.getItem('pocket:preferences'))localStorage.setItem('pocket:preferences',JSON.stringify({lyricsEnabled:true,lyricsMode:'left',lyricsFont:'sans',lyricsBackground:'#202126',lyricsColor:'#f4f0e8',lyricsEmphasis:true,lyricsEmphasisMode:'size',lyricsEmphasisScale:1.5}));});
const p=await c.newPage(),audio=p.locator('main>audio'),checks=[],errors=[];p.on('pageerror',e=>errors.push(e.message));
const wave=taggedWave(await fs.readFile('public/audio/ambient-0.wav'),{title:'Accent Study',artist:'Original study',lyrics:'[00:00]<00:01>soft <00:02>NIGHT <00:03>glowing <00:04>quietly'});
async function imported(){await p.goto('http://127.0.0.1:4174/#import');await p.reload();await p.getByLabel('选择本地音乐文件').setInputFiles({name:'Accent Study.wav',mimeType:'audio/wav',buffer:wave});await expect(p.locator('dialog')).not.toBeVisible({timeout:15000});await expect.poll(()=>audio.evaluate(a=>a.readyState>=2&&a.currentSrc.startsWith('blob:'))).toBe(true);await audio.evaluate(a=>{a.pause();a.currentTime=2.05});await p.waitForTimeout(200);}
async function settings(){await p.getByRole('button',{name:'播放器设置',exact:true}).click();await p.getByRole('tab',{name:'歌词',exact:true}).click();}
async function close(){await p.getByRole('button',{name:'关闭音乐收藏',exact:true}).click();}
async function check(label,fn){await fn();checks.push(label);console.log('PASS '+label);}
const word=p.locator('.lyric-word[data-time="2"]');const color=()=>word.evaluate(e=>getComputedStyle(e).color);
const pixels=()=>word.locator('canvas').evaluate(c=>{const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let r=0,g=0,b=0,n=0;for(let i=0;i<d.length;i+=4)if(d[i+3]>220){r+=d[i];g+=d[i+1];b+=d[i+2];n++;}return[r/n,g/n,b/n];});
try{
 await imported();await settings();await p.getByLabel('放大词选择',{exact:true}).selectOption('manual');await p.getByRole('button',{name:'放大第2个词：NIGHT',exact:true}).click();await close();
 await check('choosing an accent in size-only mode enables color on selected enlarged words',async()=>{
   const ordinary=await p.locator('.lyric-word[data-time="1"]').evaluate(e=>getComputedStyle(e).color),src=await audio.getAttribute('src'),time=await audio.evaluate(a=>a.currentTime);
   await settings();await p.getByLabel('歌词强调颜色',{exact:true}).fill('#46c8ff');await expect(p.getByLabel('歌词强调方式')).toHaveValue('mixed');await close();assert.equal(await color(),'rgb(70, 200, 255)');assert.equal(await p.locator('.lyric-word[data-time="1"]').evaluate(e=>getComputedStyle(e).color),ordinary);assert.equal(await audio.getAttribute('src'),src);assert.ok(Math.abs(await audio.evaluate(a=>a.currentTime)-time)<.05);await p.screenshot({path:out+'/01-blue.png'});
 });
 await check('neon canvas repaints when only emphasis color changes',async()=>{
   await settings();await p.getByLabel('放大词字体',{exact:true}).selectOption('neon');await close();await expect(word.locator('canvas')).toBeVisible();const blue=await pixels();assert.ok(blue[2]>blue[0]*1.3,JSON.stringify(blue));
   await settings();await p.getByLabel('歌词强调颜色',{exact:true}).fill('#66dd88');await close();const green=await pixels();assert.ok(green[1]>green[2]*1.2,JSON.stringify(green));await p.screenshot({path:out+'/02-green-neon.png'});
 });
 await check('plain enlarged words on neon normal text use the accent and explicit size-only restores regular ink',async()=>{
   await settings();await p.getByLabel('歌词字体样式').selectOption('neon');await p.getByLabel('放大词字体',{exact:true}).selectOption('serif');await close();await expect(word.locator('canvas')).toHaveCount(0);assert.equal(await color(),'rgb(102, 221, 136)');
   await settings();await p.getByLabel('歌词强调方式').selectOption('size');await close();assert.equal(await color(),'rgb(244, 240, 232)');await settings();await p.getByLabel('歌词强调颜色',{exact:true}).fill('#46c8ff');await close();assert.equal(await color(),'rgb(70, 200, 255)');
 });
 await check('accent persists across reload/reimport, remains word timed and fits on phone',async()=>{
   await imported();assert.equal(await color(),'rgb(70, 200, 255)');await audio.evaluate(a=>{a.pause();a.currentTime=1.95});await p.waitForTimeout(180);await expect(word).toHaveCount(0);await audio.evaluate(a=>{a.currentTime=2.05});await p.waitForTimeout(180);await expect(word).toBeVisible();await p.setViewportSize({width:390,height:844});await p.waitForTimeout(1300);assert.equal(await color(),'rgb(70, 200, 255)');assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await p.screenshot({path:out+'/03-phone.png'});
 });
 assert.deepEqual(errors,[]);await fs.writeFile(out+'/results.json',JSON.stringify({passed:true,checks,errors},null,2));
}catch(e){await p.screenshot({path:out+'/failure.png'});throw e;}finally{await b.close();}
