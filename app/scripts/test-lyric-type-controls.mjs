import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {taggedWave} from '../tests/fixtures/lyric-audio.mjs';
const out='design/qa/lyric-type-controls';await fs.mkdir(out,{recursive:true});
const b=await chromium.launch({channel:'msedge',headless:true}),c=await b.newContext({viewport:{width:1440,height:1000},deviceScaleFactor:2});
await c.route('**/api/netease/status',r=>r.fulfill({json:{available:true,loggedIn:false,sync:{stage:'idle'}}}));
await c.route('**/api/music/lyrics',r=>r.fulfill({status:404,json:{error:'Authored word-timed fixture'}}));
await c.addInitScript(()=>{if(!localStorage.getItem('pocket:preferences'))localStorage.setItem('pocket:preferences',JSON.stringify({lyricsEnabled:true,lyricsMode:'left',lyricsFont:'neon',lyricsBackground:'#202126',lyricsColor:'#f83e36',lyricsEmphasis:true,lyricsEmphasisMode:'size',finish:'silver'}));});
const p=await c.newPage(),audio=p.locator('main>audio'),checks=[],errors=[];p.on('pageerror',e=>errors.push(e.message));
const words=['soft','NIGHT','LIGHT','on','HORIZON','CITY','glow'];
const lyrics='[00:00]'+words.map((word,i)=>`<00:${String(i+1).padStart(2,'0')}>${word} `).join('');
const wave=taggedWave(await fs.readFile('public/audio/ambient-0.wav'),{title:'Typography Study',artist:'Original study',lyrics});
async function imported(){await p.goto('http://127.0.0.1:4174/#import');await p.reload();await p.getByLabel('选择本地音乐文件').setInputFiles({name:'Typography Study.wav',mimeType:'audio/wav',buffer:wave});await expect(p.locator('dialog')).not.toBeVisible({timeout:15000});await expect.poll(()=>audio.evaluate(a=>a.currentSrc.startsWith('blob:')&&a.readyState>=2)).toBe(true);await p.waitForTimeout(300);}
async function seek(t){await audio.evaluate((a,t)=>{a.pause();a.currentTime=t},t);await p.waitForTimeout(160);}
async function settings(){await p.getByRole('button',{name:'播放器设置',exact:true}).click();await p.getByRole('tab',{name:'歌词',exact:true}).click();}
async function close(){await p.getByRole('button',{name:'关闭音乐收藏',exact:true}).click();}
async function check(label,fn){await fn();checks.push(label);console.log('PASS '+label);}
const normal=()=>p.locator('.lyrics-surface').evaluate(e=>{const s=getComputedStyle(e);return{font:s.fontFamily,size:parseFloat(s.fontSize),lineHeight:parseFloat(s.lineHeight)};});
const word=time=>p.locator(`.lyric-word[data-time="${time}"]`);
const large=()=>p.locator('.lyric-line[data-size-row=true]').first().evaluate(e=>{const s=getComputedStyle(e);return{family:s.fontFamily,size:parseFloat(s.fontSize),height:e.getBoundingClientRect().height};});
async function inside(){return p.locator('.lyrics-surface').evaluate(el=>{
 const area=el.getBoundingClientRect(),eps=2.5;let count=0;
 for(const e of el.querySelectorAll('.neon-word')){const r=e.getBoundingClientRect();if(r.top<area.top-eps||r.bottom>area.bottom+eps||r.left<area.left-eps||r.right>area.right+eps)throw Error('ink outside surface: '+JSON.stringify({area:area.toJSON(),r:r.toJSON()}));count++;}
 if(document.documentElement.scrollWidth>innerWidth)throw Error('viewport overflow');return count;
 });}
try{
 await imported();await settings();await p.getByLabel('放大词选择',{exact:true}).selectOption('manual');
 for(const [index,text] of [[2,'NIGHT'],[3,'LIGHT'],[5,'HORIZON'],[6,'CITY']])await p.getByRole('button',{name:`放大第${index}个词：${text}`,exact:true}).click();
 await p.getByLabel('放大倍数').fill('2');await close();await p.evaluate(()=>document.fonts.ready);
 await check('adjacent enlarged words share a row with stable positions and independent native onsets',async()=>{
   await seek(2.05);await expect(word(3)).toHaveCount(0);const before=await word(2).boundingBox();await seek(3.05);await expect(word(3)).toBeVisible();
   assert.ok(await word(2).evaluate(e=>e.parentElement===document.querySelector('.lyric-word[data-time="3"]').parentElement));const after=await word(2).boundingBox(),next=await word(3).boundingBox();assert.ok(Math.abs(before.x-after.x)<.25&&Math.abs(before.y-after.y)<.25);assert.ok(next.x>=after.x+after.width-1);await inside();await p.screenshot({path:out+'/01-joined-neon.png'});
 });
 await check('ordinary size changes independently of enlarged metrics and never seeks the audio',async()=>{
   const a=await normal(),big=await large(),src=await audio.getAttribute('src'),time=await audio.evaluate(a=>a.currentTime);
   await settings();await p.getByLabel('普通字体大小',{exact:true}).fill('1.35');await close();const z=await normal(),largeAfter=await large();assert.ok(Math.abs(z.size/a.size-1.35)<.001);assert.ok(Math.abs(z.lineHeight/a.lineHeight-1.35)<.001);assert.equal(largeAfter.size,big.size);assert.ok(Math.abs(largeAfter.height-big.height)<.1);assert.equal(await audio.getAttribute('src'),src);assert.ok(Math.abs(await audio.evaluate(a=>a.currentTime)-time)<.05);
 });
 await check('enlarged fonts are selectable independently, including neon on plain normal text and plain on neon',async()=>{
   const before=await normal();await settings();await p.getByLabel('放大词字体',{exact:true}).selectOption('serif');await close();await seek(3.05);assert.deepEqual(await normal(),before);assert.ok((await large()).family.startsWith('Georgia'));await expect(p.locator('.neon-word')).toHaveCount(0);
   const fill=await word(2).evaluate(e=>getComputedStyle(e).webkitTextFillColor);assert.notEqual(fill,'rgba(0, 0, 0, 0)');await p.screenshot({path:out+'/02-independent-serif.png'});
   await settings();await p.getByLabel('放大倍数').fill('1.1');await close();await p.setViewportSize({width:1920,height:1000});await p.waitForTimeout(1300);await seek(3.05);
   assert.ok(await word(2).evaluate(e=>e.parentElement===document.querySelector('.lyric-word[data-time="3"]').parentElement));
   const space=await word(3).evaluate(e=>{const row=e.parentElement,ctx=document.createElement('canvas').getContext('2d'),s=getComputedStyle(row);ctx.font=`${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;const range=document.createRange();range.selectNodeContents(row);const r=range.getBoundingClientRect();return{actual:r.width,expected:ctx.measureText(row.textContent).width};});assert.ok(Math.abs(space.actual-space.expected)<2,JSON.stringify(space));
   await p.setViewportSize({width:1440,height:1000});await p.waitForTimeout(1300);
   await settings();await p.getByLabel('歌词字体样式').selectOption('sans');await p.getByLabel('放大词字体',{exact:true}).selectOption('neon');await close();await seek(3.05);assert.ok((await normal()).font.startsWith('Arial'));await expect(p.locator('.neon-word canvas')).toHaveCount(2);await inside();await p.screenshot({path:out+'/03-plain-and-neon.png'});
 });
 await check('right-aligned enlarged rows reserve later words without moving earlier revealed words',async()=>{
   await settings();await p.getByRole('button',{name:'机身居右',exact:true}).click();await close();await p.waitForTimeout(1300);await seek(2.05);const first=await word(2).boundingBox();await seek(3.05);const last=await word(2).boundingBox();assert.ok(Math.abs(first.x-last.x)<.25&&Math.abs(first.y-last.y)<.25);await inside();
   const edge=await word(3).evaluate(e=>({right:e.getBoundingClientRect().right,area:e.closest('.lyrics-surface').getBoundingClientRect().right}));assert.ok(Math.abs(edge.right-edge.area)<2);await p.screenshot({path:out+'/03-right.png'});
   await settings();await p.getByRole('button',{name:'机身居左',exact:true}).click();await close();await p.waitForTimeout(1300);
 });
 await check('settings persist after reload and reimport with per-word choices intact',async()=>{
   await imported();await settings();await expect(p.getByLabel('普通字体大小',{exact:true})).toHaveValue('1.35');await expect(p.getByLabel('放大词字体',{exact:true})).toHaveValue('neon');await expect(p.getByRole('button',{name:'放大第3个词：LIGHT',exact:true})).toHaveAttribute('aria-pressed','true');
   await p.getByLabel('普通字体大小',{exact:true}).scrollIntoViewIfNeeded();await p.screenshot({path:out+'/04-settings.png'});await close();
 });
 await check('maximum ordinary/enlarged sizes fit phone portrait and landscape without early reveal or overflow',async()=>{
   await settings();await p.getByLabel('普通字体大小',{exact:true}).fill('2');await p.getByLabel('放大倍数').fill('5');await close();await p.setViewportSize({width:390,height:844});await p.waitForTimeout(1300);
   await seek(3.05);await expect(word(3)).toBeVisible();await inside();await p.screenshot({path:out+'/05-phone.png'});
   await p.getByRole('button',{name:'横放播放器',exact:true}).click();await p.waitForTimeout(1300);await seek(6.05);await inside();await p.screenshot({path:out+'/06-landscape.png'});
   await p.setViewportSize({width:320,height:740});await p.waitForTimeout(1300);await inside();
 });
 assert.deepEqual(errors,[]);await fs.writeFile(out+'/results.json',JSON.stringify({passed:true,checks,errors,note:'Authored waveform/words only; account route isolated.'},null,2));
}catch(e){await p.screenshot({path:out+'/failure.png'});throw e;}finally{await b.close();}
