import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {taggedWave} from '../tests/fixtures/lyric-audio.mjs';
const out='design/qa/neon-enlarged';await fs.mkdir(out,{recursive:true});
const b=await chromium.launch({channel:'msedge',headless:true});
const c=await b.newContext({viewport:{width:1440,height:1000},deviceScaleFactor:2});
await c.route('**/api/netease/status',r=>r.fulfill({json:{available:true,loggedIn:false,sync:{stage:'idle'}}}));
await c.route('**/api/music/lyrics',r=>r.fulfill({status:404,json:{error:'Authored timed fixture'}}));
await c.addInitScript(()=>{if(!localStorage.getItem('pocket:preferences'))localStorage.setItem('pocket:preferences',JSON.stringify({lyricsEnabled:true,lyricsMode:'left',lyricsFont:'neon',lyricsBackground:'#202126',lyricsColor:'#f83e36',lyricsEmphasis:true,lyricsEmphasisMode:'size',finish:'silver'}));});
const p=await c.newPage(),audio=p.locator('main>audio'),checks=[],errors=[];p.on('pageerror',e=>errors.push(e.message));
async function check(label,fn){await fn();checks.push(label);console.log('PASS '+label);}
async function seek(t){await audio.evaluate((a,t)=>{a.pause();a.currentTime=t},t);await p.waitForTimeout(160);}
async function settings(){await p.getByRole('button',{name:'播放器设置',exact:true}).click();await p.getByRole('tab',{name:'歌词',exact:true}).click();}
async function close(){await p.getByRole('button',{name:'关闭音乐收藏',exact:true}).click();}
const words=['silver','lights','in','NIGHT','the','LANTERNS','glow','quietly','tonight'];
const lyrics='[00:00]'+words.map((w,i)=>`<00:${String(i+1).padStart(2,'0')}>${w} `).join('');
async function snapshot(){return p.locator('.lyrics-surface').evaluate(el=>{
 const r=el.getBoundingClientRect(),sy=r.height/el.clientHeight,sx=r.width/el.clientWidth,ctx=document.createElement('canvas').getContext('2d');
 return [...el.querySelectorAll('.lyric-line')].map(row=>{const v=row.getBoundingClientRect(),neon=row.dataset.neonRow==='true',s=getComputedStyle(row);let top=(v.top-r.top)/sy,bottom=(v.bottom-r.top)/sy;
 if(!neon){ctx.font=`${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;const ink=ctx.measureText(row.textContent),lh=parseFloat(s.lineHeight),baseline=(lh-ink.fontBoundingBoxAscent-ink.fontBoundingBoxDescent)/2+ink.fontBoundingBoxAscent;bottom=top+baseline+ink.actualBoundingBoxDescent;top+=baseline-ink.actualBoundingBoxAscent;}
 return {text:row.textContent,top,bottom,left:(v.left-r.left)/sx,width:v.width/sx,height:bottom-top,neon,canvas:[...row.querySelectorAll('canvas')].map(c=>({width:c.width,height:c.height,styleWidth:c.style.width,styleHeight:c.style.height}))};});
 });}
async function fits(){const rows=await snapshot(),height=await p.locator('.lyrics-surface').evaluate(e=>e.clientHeight);for(const row of rows){assert.ok(row.top>=-.8,JSON.stringify(row));assert.ok(row.bottom<=height+.8,JSON.stringify({row,height}));}for(let i=1;i<rows.length;i++)assert.ok(rows[i].top>=rows[i-1].bottom-.8,JSON.stringify(rows));assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));return rows;}
try{
 await p.goto('http://127.0.0.1:4174/#import');
 await p.getByLabel('选择本地音乐文件').setInputFiles({name:'Neon Study.wav',mimeType:'audio/wav',buffer:taggedWave(await fs.readFile('public/audio/ambient-0.wav'),{title:'Neon Study',artist:'Original study',lyrics})});
 await expect(p.locator('dialog')).not.toBeVisible({timeout:15000});await expect(p.locator('.song-label strong')).toHaveText('Neon Study');await expect.poll(()=>audio.evaluate(a=>a.currentSrc.startsWith('blob:')&&a.readyState>=2)).toBe(true);
 await p.evaluate(()=>document.fonts.ready);await seek(3.1);
 const plain=await p.locator('.lyrics-surface').evaluate(e=>({size:getComputedStyle(e).fontSize,lineHeight:getComputedStyle(e).lineHeight,font:getComputedStyle(e).fontFamily}));
 await settings();await p.getByLabel('放大词选择',{exact:true}).selectOption('manual');await p.getByRole('button',{name:'放大第4个词：NIGHT',exact:true}).click();await p.getByRole('button',{name:'放大第6个词：LANTERNS',exact:true}).click();await close();
 await check('real native word onset, tall ink metrics, dedicated rows and original ordinary size',async()=>{
   await seek(3.95);await expect(p.locator('.neon-word canvas')).toHaveCount(0);await seek(4.05);await expect(p.locator('.neon-word canvas')).toHaveCount(1);
   assert.deepEqual(await p.locator('.lyrics-surface').evaluate(e=>({size:getComputedStyle(e).fontSize,lineHeight:getComputedStyle(e).lineHeight,font:getComputedStyle(e).fontFamily})),plain);
   const rows=await fits(),large=rows.find(r=>r.neon);assert.ok(large.height>parseFloat(plain.size)*8);assert.equal(large.text,'NIGHT');await p.screenshot({path:out+'/01-desktop.png'});
 });
 const pixels=()=>p.locator('.neon-word canvas').first().evaluate(c=>{const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let r=0,g=0,b=0,n=0;for(let i=0;i<d.length;i+=4)if(d[i+3]>200){r+=d[i];g+=d[i+1];b+=d[i+2];n++;}return[r/n,g/n,b/n];});
 await check('custom colors repaint the actual enlarged canvas without seeking or replacing original audio',async()=>{
   const red=await pixels(),src=await audio.getAttribute('src'),time=await audio.evaluate(a=>a.currentTime);await settings();await p.getByLabel('歌词字体颜色',{exact:true}).fill('#2865b8');await close();const blue=await pixels();assert.ok(red[0]>red[2]*1.5);assert.ok(blue[2]>blue[0]*1.3,JSON.stringify({red,blue}));assert.equal(await audio.getAttribute('src'),src);assert.ok(Math.abs(await audio.evaluate(a=>a.currentTime)-time)<.05);await p.screenshot({path:out+'/02-blue.png'});
   await settings();await p.getByRole('button',{name:'使用视频霓虹红',exact:true}).click();await close();
 });
 await check('size control, pagination and narrow phone portrait/landscape stay inside their real lyric area',async()=>{
   await settings();await p.getByLabel('放大倍数').fill('5');await close();await seek(8.1);await fits();await p.setViewportSize({width:390,height:844});await p.waitForTimeout(1300);
   await seek(4.05);await fits();await expect(p.locator('.inside-lyrics .neon-word')).toBeVisible();await p.screenshot({path:out+'/03-phone.png'});
   await p.getByRole('button',{name:'横放播放器',exact:true}).click();await p.waitForTimeout(1300);await seek(6.1);await fits();await p.screenshot({path:out+'/04-landscape.png'});
   await p.setViewportSize({width:320,height:740});await p.waitForTimeout(1300);await fits();
 });
 await check('color-only and other font presets keep their original live-text rendering',async()=>{
   await settings();await p.getByLabel('歌词字体样式').selectOption('sans');await close();await seek(4.1);await expect(p.locator('.neon-word')).toHaveCount(0);await expect(p.locator('.lyric-word[data-time="4"]')).toBeVisible();
   await settings();await p.getByLabel('歌词字体样式').selectOption('neon');await p.getByLabel('放大词选择',{exact:true}).selectOption('auto');await p.getByLabel('歌词强调方式').selectOption('color');await close();await seek(4.1);await expect(p.locator('.neon-word')).toHaveCount(0);
 });
 await check('bundled fallback loads and fits when local font access is unavailable',async()=>{
   const dev=await c.newCDPSession(p);await dev.send('DOM.enable');await dev.send('CSS.enable');await dev.send('CSS.setLocalFontsEnabled',{enabled:false});
   await settings();await p.getByLabel('放大词选择',{exact:true}).selectOption('manual');await p.getByLabel('放大倍数').fill('3');await close();await p.setViewportSize({width:390,height:844});
   await p.goto('http://127.0.0.1:4174/#import');await p.reload();await p.getByLabel('选择本地音乐文件').setInputFiles({name:'Neon Study.wav',mimeType:'audio/wav',buffer:taggedWave(await fs.readFile('public/audio/ambient-0.wav'),{title:'Neon Study',artist:'Original study',lyrics})});
   await expect(p.locator('dialog')).not.toBeVisible({timeout:15000});await expect.poll(()=>audio.evaluate(a=>a.currentSrc.startsWith('blob:')&&a.readyState>=2)).toBe(true);
   await p.waitForTimeout(1300);await p.evaluate(()=>document.fonts.ready);await seek(4.1);await fits();await expect(p.locator('.neon-word canvas')).toHaveCount(1);
   const measured=await p.evaluate(()=>{const ctx=document.createElement('canvas').getContext('2d');ctx.font='100px "Cadovell Neon Display", Anton';const fallback=ctx.measureText('NIGHT').width;ctx.font='100px Anton';return{fallback,anton:ctx.measureText('NIGHT').width};});assert.ok(Math.abs(measured.fallback-measured.anton)<.01,JSON.stringify(measured));await p.screenshot({path:out+'/05-local-font-disabled.png'});await dev.detach();
 });
 assert.deepEqual(errors,[]);await fs.writeFile(out+'/results.json',JSON.stringify({passed:true,checks,errors,normalMetrics:plain,note:'Authored music/words only; connected account status isolated.'},null,2));
}catch(e){await p.screenshot({path:out+'/failure.png'});throw e;}finally{await b.close();}

