import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {taggedWave} from '../tests/fixtures/lyric-audio.mjs';
const out='design/qa/manual-emphasis';await fs.mkdir(out,{recursive:true});
const b=await chromium.launch({channel:'msedge',headless:true});const c=await b.newContext({viewport:{width:1440,height:1000},hasTouch:true});
await c.route('**/api/netease/status',r=>r.fulfill({json:{available:true,loggedIn:false,sync:{stage:'idle'}}}));
await c.route('**/api/music/lyrics',r=>r.fulfill({status:404,json:{error:'Authored fixture uses embedded word lyrics'}}));
await c.addInitScript(()=>{if(!localStorage.getItem('pocket:preferences'))localStorage.setItem('pocket:preferences',JSON.stringify({lyricsEnabled:true,lyricsMode:'left',lyricsFont:'sans',lyricsEmphasis:true,lyricsEmphasisMode:'size'}));});
const p=await c.newPage(),errors=[],checks=[];p.on('pageerror',e=>errors.push(e.message));const audio=p.locator('main>audio');
async function settings(){if(!await p.locator('dialog').isVisible())await p.getByRole('button',{name:'播放器设置',exact:true}).click();await p.getByRole('tab',{name:'歌词',exact:true}).click();}
async function close(){await p.getByRole('button',{name:'关闭音乐收藏',exact:true}).click();}
async function seek(t){await audio.evaluate((a,t)=>{a.pause();a.currentTime=t},t);await p.waitForTimeout(130);}
async function check(name,fn){await fn();checks.push(name);console.log('PASS '+name);}
const words=['silver','night','the','night','lanterns','glowing','quietly','tonight'];
const lyrics='[00:00]'+words.map((word,i)=>`<00:${String(i+1).padStart(2,'0')}>${word} `).join('');
const wave=taggedWave(await fs.readFile('public/audio/ambient-0.wav'),{title:'Manual Words Study',artist:'Author',lyrics});
async function importStudy(){await p.goto('http://127.0.0.1:4174/#import');await p.reload();await p.getByLabel('选择本地音乐文件').setInputFiles({name:'Manual Words Study.wav',mimeType:'audio/wav',buffer:wave});await expect(p.locator('dialog')).not.toBeVisible({timeout:15000});await expect(p.locator('.song-label strong')).toHaveText('Manual Words Study',{timeout:15000});await expect.poll(()=>audio.evaluate(a=>a.readyState>=2&&a.currentSrc.startsWith('blob:'))).toBe(true);await p.waitForTimeout(300);await seek(4.1);}
try{
 await importStudy();
 await check('manual occurrence selection distinguishes repeated words and supports searching/clearing',async()=>{
  await settings();await p.getByLabel('放大词选择',{exact:true}).selectOption('manual');await p.getByLabel('搜索放大词').fill('night');
  await expect(p.getByRole('button',{name:'放大第2个词：night',exact:true})).toBeVisible();await p.getByRole('button',{name:'放大第4个词：night',exact:true}).click();
  await expect(p.getByRole('button',{name:'放大第2个词：night',exact:true})).toHaveAttribute('aria-pressed','false');await expect(p.getByRole('button',{name:'放大第4个词：night',exact:true})).toHaveAttribute('aria-pressed','true');
  await p.getByLabel('放大倍数').fill('2.4');await p.getByLabel('搜索放大词').fill('');await p.locator('.lyric-word-controls').scrollIntoViewIfNeeded();await p.screenshot({path:out+'/01-picker.png'});await close();
  await seek(4.1);const marked=await p.locator('.lyric-word[data-emphasis=size]').evaluateAll(nodes=>nodes.map(n=>Number(n.dataset.time)));assert.deepEqual(marked,[4]);
 });
 await check('scale changes update only selected rows and never reveal words early or seek the audio',async()=>{
  await seek(3.95);await expect(p.locator('.lyric-word[data-time="4"]')).toHaveCount(0);await seek(4.05);await expect(p.locator('.lyric-word[data-time="4"]')).toHaveAttribute('data-emphasis','size');
  const size=await p.locator('.lyric-line[data-size-row=true]').evaluate(e=>parseFloat(getComputedStyle(e).fontSize)),normal=await p.locator('.lyrics-surface').evaluate(e=>parseFloat(getComputedStyle(e).fontSize));assert.ok(Math.abs(size/normal-2.4)<.01);
  const src=await audio.getAttribute('src');await settings();const before=await audio.evaluate(a=>a.currentTime);await p.getByLabel('放大倍数').fill('3.2');await close();assert.equal(await audio.getAttribute('src'),src);assert.ok(Math.abs(await audio.evaluate(a=>a.currentTime)-before)<.05);
  const lines=await p.locator('.lyric-word[data-emphasis=size]').evaluate(e=>{const r=document.createRange();r.selectNodeContents(e);return r.getClientRects().length;});assert.equal(lines,1,'fitted enlarged word must not split due to subpixel rounding');await p.screenshot({path:out+'/02-desktop.png'});
 });
 await check('song choices and size survive reload and local-file reimport without leaking to a different song',async()=>{
  await importStudy();await settings();await expect(p.getByLabel('放大词选择',{exact:true})).toHaveValue('manual');await expect(p.getByRole('button',{name:'放大第4个词：night',exact:true})).toHaveAttribute('aria-pressed','true');await expect(p.getByLabel('放大倍数')).toHaveValue('3.2');await close();
  await p.locator('.wheel-next').click();await settings();await expect(p.getByLabel('放大词选择',{exact:true})).toHaveValue('auto');await close();await p.locator('.wheel-previous').click();await settings();await expect(p.getByLabel('放大词选择',{exact:true})).toHaveValue('manual');await close();
 });
 await check('inside portrait/landscape at maximum scale fits, retains word timing, and clearing disables manual enlargement',async()=>{
  await settings();await p.getByLabel('放大倍数').fill('5');await close();await p.setViewportSize({width:390,height:844});await seek(4.1);await p.waitForTimeout(1300);await expect(p.locator('.inside-lyrics .lyric-word[data-time="4"]')).toBeVisible();await p.screenshot({path:out+'/03-phone.png'});
  await p.getByRole('button',{name:'横放播放器',exact:true}).click();await p.waitForTimeout(1300);await p.screenshot({path:out+'/04-landscape.png'});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await settings();await p.getByRole('button',{name:'清空选择',exact:true}).click();await close();await seek(4.1);await expect(p.locator('.lyric-word[data-emphasis=size]')).toHaveCount(0);
 });
 assert.deepEqual(errors,[]);await fs.writeFile(out+'/results.json',JSON.stringify({passed:true,checks,errors,note:'Authored music and timed text only; no connected account or new model work.'},null,2));
}catch(e){await p.screenshot({path:out+'/failure.png'});throw e;}finally{await b.close();}
