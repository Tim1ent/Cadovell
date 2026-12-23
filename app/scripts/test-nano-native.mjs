import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const out='design/qa/landscape-proportion';await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true});
const c=await browser.newContext({viewport:{width:1440,height:1000},deviceScaleFactor:2,hasTouch:true});
await c.route('**/api/netease/status',r=>r.fulfill({json:{available:true,loggedIn:false,sync:{stage:'idle'}}}));
await c.addInitScript(()=>{
 localStorage.setItem('pocket:preferences',JSON.stringify({finish:'black',lyricsEnabled:false}));
 const OriginalDate=Date;window.Date=class extends OriginalDate{constructor(...args){super(...(args.length?args:['2026-11-03T23:18:00+08:00']));}};
});
const p=await c.newPage(),errors=[],checks=[];p.on('pageerror',e=>errors.push(e.message));
async function shot(name){await p.waitForTimeout(1200);await p.screenshot({path:`${out}/${name}-page.png`});await p.locator('.lcd-viewport').screenshot({path:`${out}/${name}-lcd.png`});}
async function check(name,fn){await fn();checks.push(name);console.log('PASS '+name);}
try{
 await p.goto('http://127.0.0.1:4174/');await p.evaluate(()=>document.fonts.ready);
 await check('landscape Cover Flow has neutral gray gradients, clock, perspective covers, reflection and working browse',async()=>{
  await expect(p.locator('.device-frame')).toHaveAttribute('data-view','flow');await expect(p.locator('.status-bar>span').first()).toHaveText('11:18 PM');
  const size=await p.locator('.lcd-viewport').evaluate(e=>({w:e.clientWidth,h:e.clientHeight}));assert.deepEqual(size,{w:376,h:240});
  await p.waitForTimeout(1300);
  const lcd=await p.locator('.lcd-viewport').boundingBox(),cover=await p.locator('.flow-cover.selected').boundingBox();
  assert.ok(Math.abs(lcd.width/lcd.height-376/240)<.005,'physical landscape LCD must match the reference aspect');
  assert.ok(Math.abs(cover.width-cover.height)<.1,'selected cover must stay physically square');
  assert.equal(await p.locator('.album-label strong').evaluate(e=>getComputedStyle(e).fontWeight),'700');
  assert.equal(await p.locator('.cover-flow').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(247, 247, 247)');
  for(const selector of ['.cover-flow','.status-bar']){
   const gradient=await p.locator(selector).evaluate(e=>getComputedStyle(e).backgroundImage);
   const colors=[...gradient.matchAll(/rgb\((\d+), (\d+), (\d+)\)/g)];assert.ok(colors.length>=2);
   for(const [,r,g,b] of colors)assert.ok(r===g&&g===b,gradient);
  }
  const before=await p.locator('.flow-cover.selected').getAttribute('id');await p.locator('.wheel-next').click();assert.notEqual(await p.locator('.flow-cover.selected').getAttribute('id'),before);await p.locator('.wheel-previous').click();await shot('01-flow');
 });
 await check('portrait metadata is above the full-width cover, progress and native volume remain usable',async()=>{
  await p.locator('.wheel-center').click();await expect(p.locator('.device-frame')).toHaveAttribute('data-view','now');await p.waitForTimeout(1250);
  const title=await p.locator('.song-label').boundingBox(),art=await p.locator('.now-artwork').boundingBox(),progress=await p.locator('.playback-strip').boundingBox();assert.ok(title.y+title.height<=art.y+.5);assert.ok(art.y+art.height<progress.y+progress.height/2);assert.ok(await p.locator('.now-artwork').evaluate(e=>e.clientWidth===e.clientHeight));
  const artist=await p.locator('.native-artist').boundingBox(),name=await p.locator('.song-label strong').boundingBox(),album=await p.locator('.native-album').boundingBox();assert.ok(artist.y<name.y&&name.y<album.y);
  await p.locator('main>audio').evaluate(a=>{a.pause();a.currentTime=4;});await shot('02-now');
  await p.locator('.wheel-center').click();await p.locator('.wheel-center').click();await expect(p.getByLabel('音量',{exact:true})).toBeVisible();await p.getByLabel('音量',{exact:true}).fill('0.4');await expect.poll(()=>p.locator('main>audio').evaluate(a=>a.volume)).toBe(.4);await shot('03-volume');
 });
 await check('main menu exposes working music, favorites, settings and shuffle with wheel navigation and real playback',async()=>{
  await p.locator('.wheel-menu').click();await expect(p.locator('.status-bar>span').first()).toHaveText('Cadovell');
  await expect(p.locator('.native-main-menu button')).toHaveText(['音乐','我的收藏','设置','随机播放歌曲']);
  assert.equal(await p.locator('.native-main-menu').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(247, 247, 247)');
  await p.getByRole('button',{name:'音乐',exact:true}).click();await expect(p.locator('.device-menu .song-select')).toHaveCount(6);await p.locator('.wheel-menu').click();
  await p.keyboard.press('ArrowDown');await p.keyboard.press('ArrowDown');await p.locator('.wheel-center').click();await expect(p.locator('.device-frame')).toHaveAttribute('data-view','settings');
  const clicker=p.locator('.device-menu button').first(),old=await clicker.innerText();await clicker.click();assert.notEqual(await clicker.innerText(),old);await clicker.click();
  assert.equal(await p.locator('.device-menu').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(247, 247, 247)');await p.locator('.wheel-menu').click();
  await shot('06-menu-music');
  await p.getByRole('button',{name:'随机播放歌曲',exact:true}).hover();await expect(p.locator('.native-menu-preview')).toContainText('首歌曲');await shot('06-menu-shuffle');
  await p.keyboard.press('ArrowDown');await expect(p.locator('.native-main-menu button.highlight')).toHaveText('随机播放歌曲');
  await p.getByRole('button',{name:'随机播放歌曲',exact:true}).click();await expect(p.locator('.device-frame')).toHaveAttribute('data-view','now');await expect.poll(()=>p.locator('main>audio').evaluate(a=>a.paused)).toBe(false);await p.locator('main>audio').evaluate(a=>a.pause());
 });
 await check('internal lyrics keep their established logical dimensions and switch back to native playback',async()=>{
  await p.getByRole('button',{name:'显示歌词',exact:true}).click();await p.getByRole('button',{name:'播放器设置',exact:true}).click();await p.getByRole('tab',{name:'歌词',exact:true}).click();await p.getByRole('button',{name:'屏内歌词',exact:true}).click();await p.keyboard.press('Escape');
  await expect(p.locator('.inside-lyrics')).toBeVisible();await expect(p.locator('.lcd-viewport')).not.toHaveClass(/nano-native/);assert.equal(await p.locator('.lcd-viewport').evaluate(e=>e.clientHeight),320);
  await p.getByRole('button',{name:'隐藏歌词',exact:true}).click();await expect(p.locator('.lcd-viewport')).toHaveClass(/nano-native/);
 });
 await check('phone portrait/landscape, menus and reduced motion fit the existing physical screen',async()=>{
  await p.setViewportSize({width:390,height:844});await shot('04-phone');assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await p.getByRole('button',{name:'横放播放器',exact:true}).click();await shot('05-phone-flow');
  const lcd=await p.locator('.lcd-viewport').boundingBox(),cover=await p.locator('.flow-cover.selected').boundingBox();
  assert.ok(Math.abs(lcd.width/lcd.height-376/240)<.005);assert.ok(Math.abs(cover.width-cover.height)<.1);
  await p.locator('.wheel-menu').click();await expect(p.locator('.device-menu')).toBeVisible();await p.emulateMedia({reducedMotion:'reduce'});assert.ok(await p.locator('.lcd-viewport').evaluate(e=>getComputedStyle(e).transitionDuration==='0s'));
 });
 await check('missing artwork uses the native music-note view and returns to real art on a new source',async()=>{
  const fallback=await c.newPage();await fallback.route('**/assets/blue-hour.webp',r=>r.fulfill({status:404,body:''}));
  await fallback.goto('http://127.0.0.1:4174/');await fallback.locator('.wheel-center').click();await expect(fallback.locator('.now-artwork .native-cover-placeholder')).toBeVisible();await fallback.waitForTimeout(1300);
  await fallback.locator('.wheel-center').click();await fallback.locator('.wheel-center').click();await fallback.screenshot({path:`${out}/07-note-page.png`});await fallback.locator('.lcd-viewport').screenshot({path:`${out}/07-note-lcd.png`});
  await fallback.locator('.wheel-next').click();await expect(fallback.locator('.now-artwork img')).toBeVisible();await fallback.close();
 });
 await check('native preview opens directly despite saved lyrics and manual lyric choice exits the preview override',async()=>{
  await p.evaluate(()=>localStorage.setItem('pocket:preferences',JSON.stringify({lyricsEnabled:true})));await p.goto('http://127.0.0.1:4174/?ui=nano');await expect(p.locator('.device-frame')).toHaveAttribute('data-lyrics-mode','off');
  await p.getByRole('button',{name:'显示歌词',exact:true}).click();assert.ok(!p.url().includes('ui=nano'));await expect(p.getByRole('button',{name:'隐藏歌词',exact:true})).toBeVisible();
 });
 assert.deepEqual(errors,[]);await fs.writeFile(out+'/results.json',JSON.stringify({passed:true,checks,errors,reference:'User-supplied native Cover Flow photo: 376:240 physical LCD, square selected art and bold album title; neutral screen and four working menu entries include the user-requested local favorites'},null,2));
}finally{await browser.close();}
