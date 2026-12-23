import {chromium,expect} from '@playwright/test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';
const out='design/qa/lyric-shape';await fs.mkdir(out,{recursive:true});const b=await chromium.launch({channel:'msedge',headless:true}),c=await b.newContext({viewport:{width:1440,height:1000}}),p=await c.newPage(),checks=[],errors=[];p.on('pageerror',e=>errors.push(e.message));
const text='[1000,16000]'+['Wind','echo','river','stone','silence','light','glow','morning','slowly','home','ocean','again'].map((w,i)=>`(${1000+i*1000},900,0)${w}`).join('');
await c.addInitScript(source=>{localStorage.setItem('pocket:remote-tracks',JSON.stringify([{provider:'netease',remoteId:'900001',title:'Original Typography',artist:'Musly QA',autoLyrics:false,lyricsSource:{format:'yrc',origin:'netease',timingVersion:2,text:source}}]));if(!localStorage.getItem('pocket:preferences'))localStorage.setItem('pocket:preferences',JSON.stringify({lyricsEnabled:true,lyricsMode:'left',lyricsTextScale:.7,lyricsEmphasis:false}));},text);
await c.route('**/api/music/cache/status',r=>r.fulfill({json:{available:false}}));await c.route('**/api/netease/status',r=>r.fulfill({json:{available:true,loggedIn:false,sync:{stage:'idle'}}}));await c.route('**/api/music/resolve',r=>r.fulfill({json:{status:'ready',src:'/audio/ambient-0.wav'}}));
const check=async(name,fn)=>{await fn();checks.push(name);console.log('PASS '+name);};const audio=p.locator('main>audio'),surface=p.locator('.page-lyrics'),word=surface.locator('.lyric-word').first();
async function timed(t){await audio.evaluate((a,t)=>{a.pause();a.currentTime=t;a.dispatchEvent(new Event('timeupdate'));},t);}
try{
 await p.goto('http://127.0.0.1:4174/');await p.locator('.wheel-play').click();await expect.poll(()=>audio.evaluate(a=>a.currentTime)).toBeGreaterThan(.1);await timed(2.5);await p.getByRole('button',{name:'播放器设置',exact:true}).click();await p.getByRole('tab',{name:'歌词',exact:true}).click();
 await check('common typography controls are visible while secondary menu groups are collapsed',async()=>{
  await expect(p.getByLabel('歌词宽度',{exact:true})).toBeVisible();await expect(p.getByLabel('歌词高度',{exact:true})).toBeVisible();await expect(p.getByRole('button',{name:'机身居左',exact:true})).not.toBeVisible();await expect(p.getByLabel('页面背景颜色',{exact:true})).not.toBeVisible();await expect(p.getByLabel('放大词字体',{exact:true})).not.toBeVisible();await p.waitForTimeout(1000);await p.screenshot({path:out+'/01-simple-menu.png'});
 });
 await check('width and height change real glyph aspect independently without changing source time',async()=>{
  await expect(word).toBeVisible();const base=await word.boundingBox(),before=await audio.evaluate(a=>({src:a.currentSrc,time:a.currentTime}));await p.getByLabel('歌词宽度',{exact:true}).fill('1.6');await p.getByLabel('歌词高度',{exact:true}).fill('0.75');await expect(surface).toHaveAttribute('data-scale-x','1.6');await expect(surface).toHaveAttribute('data-scale-y','0.75');await p.waitForTimeout(250);const after=await word.boundingBox();assert.ok(Math.abs(after.width/base.width-1.6)<.03);assert.ok(Math.abs(after.height/base.height-.75)<.03);assert.equal(await audio.evaluate(a=>a.currentSrc),before.src);assert.equal(await audio.evaluate(a=>a.currentTime),before.time);await p.screenshot({path:out+'/02-wide-flat.png'});
 });
 await check('native onsets remain exact, settings persist and reset returns to one',async()=>{
  await timed(.95);await expect(surface.locator('.lyric-word')).toHaveCount(0);await timed(1.05);await expect(surface.locator('.lyric-word')).toHaveCount(1);await timed(2.05);await expect(surface.locator('.lyric-word')).toHaveCount(2);await p.reload();await p.getByRole('button',{name:'播放器设置',exact:true}).click();await p.getByRole('tab',{name:'歌词',exact:true}).click();await expect(p.getByLabel('歌词宽度',{exact:true})).toHaveValue('1.6');await expect(p.getByLabel('歌词高度',{exact:true})).toHaveValue('0.75');await p.getByRole('button',{name:'恢复比例',exact:true}).click();await expect(p.getByLabel('歌词宽度',{exact:true})).toHaveValue('1');await expect(p.getByLabel('歌词高度',{exact:true})).toHaveValue('1');
 });
 await check('collapsed groups retain layout, palette, emphasis and lyric-sync functionality',async()=>{
  await p.getByText('显示位置',{exact:true}).click();await p.getByRole('button',{name:'机身居右',exact:true}).click();await p.getByText('配色',{exact:true}).click();await p.getByLabel('歌词字体颜色',{exact:true}).fill('#284663');await p.getByText('重点歌词',{exact:true}).click();await p.getByRole('button',{name:'重点词随机强调开关',exact:true}).click();await p.getByLabel('放大词字体',{exact:true}).selectOption('outline');await p.getByLabel('放大词选择',{exact:true}).selectOption('manual');await p.locator('.lyric-word-options button').first().click();await p.getByText('歌词文件与同步',{exact:true}).click();await expect(p.getByLabel('歌词时间校准',{exact:true})).toBeVisible();await p.getByLabel('歌词宽度',{exact:true}).fill('0.7');await p.getByLabel('歌词高度',{exact:true}).fill('1.8');await timed(2.1);await expect(p.locator('.lyric-line[data-large-font=outline]')).toBeVisible();await p.screenshot({path:out+'/03-tall-emphasis.png'});
 });
 await check('neon canvas lettering respects extreme aspect ratios within the physical lyric area',async()=>{
  await p.getByLabel('歌词字体样式',{exact:true}).selectOption('neon');await p.getByLabel('放大词字体',{exact:true}).selectOption('neon');await p.getByLabel('歌词宽度',{exact:true}).fill('2');await p.getByLabel('歌词高度',{exact:true}).fill('0.5');await timed(2.1);const canvas=surface.locator('.neon-word canvas').first();await expect(canvas).toBeVisible();const a=await surface.boundingBox(),n=await canvas.boundingBox();assert.ok(n.x>=a.x-8&&n.x+n.width<=a.x+a.width+8&&n.y>=a.y-8&&n.y+n.height<=a.y+a.height+8);await p.screenshot({path:out+'/05-neon-wide.png'});await p.getByLabel('放大词字体',{exact:true}).selectOption('outline');await p.getByLabel('歌词宽度',{exact:true}).fill('0.7');await p.getByLabel('歌词高度',{exact:true}).fill('1.8');
 });
 const device = p.locator('.device-frame'), inside = p.locator('.inside-lyrics');
 await check('portrait phones offer vertical in-screen lyrics or a horizontal player above lyrics', async () => {
  await p.setViewportSize({width:390,height:844});
  await p.keyboard.press('Escape');
  await expect(device).toHaveAttribute('data-orientation','portrait');
  await expect(inside).toHaveAttribute('data-scale-x','0.7');
  await expect(inside).toHaveAttribute('data-scale-y','1.8');
  await p.waitForTimeout(1100);
  await p.screenshot({path:out+'/04-phone.png'});
  await p.locator('.wheel-menu').click();
  await expect(device).toHaveAttribute('data-view','menu');
  await p.locator('.wheel-menu').click();
  await expect(device).toHaveAttribute('data-orientation','portrait');
  await expect(device).toHaveAttribute('data-view','now');
  await expect(p.locator('.cover-flow')).toHaveCount(0);
  await expect(inside).toBeVisible();
  await p.getByRole('button',{name:'播放器设置',exact:true}).click();
  await p.getByRole('tab',{name:'歌词',exact:true}).click();
  await p.getByText('显示位置',{exact:true}).click();
  await expect(p.getByRole('button',{name:'机身居右',exact:true})).toHaveCount(0);
  await p.getByRole('button',{name:'横放',exact:true}).click();
  await expect(device).toHaveAttribute('data-lyrics-mode','below');
  await expect(surface).toHaveAttribute('data-scale-y','1.8');
  await p.waitForTimeout(1100);
  const body = await device.boundingBox(), lyrics = await surface.boundingBox(), tools = await p.locator('.page-tools').boundingBox();
  assert.ok(Math.abs(body.y - 62) < 1 && Math.abs(body.y + body.height + 14 - lyrics.y) < 1);
  assert.ok(Math.abs(body.x - lyrics.x) < 1 && Math.abs(body.width - lyrics.width) < 1);
  assert.ok(lyrics.x + lyrics.width < tools.x && lyrics.y + lyrics.height <= 844);
  const { art, lcd, strip, title } = await p.locator('.lcd-viewport').evaluate(e => {
   const bounds = selector => e.querySelector(selector).getBoundingClientRect().toJSON();
   return { art: bounds('.now-artwork'), lcd: e.getBoundingClientRect().toJSON(), strip: bounds('.playback-strip'), title: bounds('.song-label') };
  });
  assert.ok(Math.abs(art.width - art.height) < 1);
  assert.ok(art.left > lcd.left && art.right < title.left);
  assert.ok(art.bottom < strip.top && strip.bottom < lcd.bottom);
  await p.getByRole('button',{name:'屏内显示歌词',exact:true}).click();
  await expect(device).toHaveAttribute('data-orientation','landscape');
  await expect(device).toHaveAttribute('data-lyrics-mode','inside');
  await expect(inside).toHaveAttribute('data-scale-y','1.8');
  const text = await inside.boundingBox(), progress = await p.getByLabel('歌词播放进度',{exact:true}).boundingBox();
  assert.ok(text.y + text.height < progress.y);
  assert.equal(await audio.evaluate(a=>a.currentTime),2.1);
 });
 await check('landscape phones get desktop placements and keep the portrait selection on return', async () => {
  await p.setViewportSize({width:844,height:390});
  await expect(device).toHaveAttribute('data-lyrics-mode','right');
  await expect(p.getByRole('button',{name:'竖放',exact:true})).toHaveCount(0);
  for (const [name, mode] of [['机身居左','left'],['居中背景','center'],['机身居右','right'],['屏内歌词','inside']]) {
   await p.getByRole('button',{name,exact:true}).click();
   await expect(device).toHaveAttribute('data-lyrics-mode',mode);
   await expect(device).toHaveAttribute('data-orientation','landscape');
  }
  await p.setViewportSize({width:375,height:667});
  await expect(p.getByRole('button',{name:'横放',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(p.getByRole('button',{name:'屏内显示歌词',exact:true})).toHaveAttribute('aria-pressed','true');
  await p.getByRole('button',{name:'竖放',exact:true}).click();
  await expect(device).toHaveAttribute('data-orientation','portrait');
  await expect(inside).toBeVisible();
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.equal(await audio.evaluate(a=>a.currentTime),2.1);
 });
 assert.deepEqual(errors,[]);await fs.writeFile(out+'/results.json',JSON.stringify({passed:true,checks,errors},null,2));
}catch(e){await p.screenshot({path:out+'/failure.png'});throw e;}finally{await b.close();}
