import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const out='design/qa/screen-fill';await fs.mkdir(out,{recursive:true});
const b=await chromium.launch({channel:'msedge',headless:true});
const c=await b.newContext({viewport:{width:1440,height:1000},deviceScaleFactor:2,hasTouch:true});
await c.route('**/api/netease/status',r=>r.fulfill({json:{loggedIn:false,available:true,sync:{stage:'idle'}}}));
await c.addInitScript(()=>localStorage.setItem('pocket:preferences',JSON.stringify({lyricsEnabled:false,finish:'black'})));
const p=await c.newPage(),errors=[],checks=[],bounds=[];p.on('pageerror',e=>errors.push(e.message));
const master=p.locator('main>audio');
async function check(name,fn){await fn();checks.push(name);console.log('PASS '+name);}
async function fill(){
 await p.waitForTimeout(1300);const a=await p.locator('.screen-aperture').boundingBox(),v=await p.locator('.lcd-viewport').boundingBox();
 const delta={x:Math.abs(a.x-v.x),y:Math.abs(a.y-v.y),width:Math.abs(a.width-v.width),height:Math.abs(a.height-v.height)};bounds.push(delta);assert.ok(Object.values(delta).every(n=>n<.5),JSON.stringify({a,v,delta}));
}
async function settings(){await p.getByRole('button',{name:'播放器设置',exact:true}).click();await p.getByRole('tab',{name:'歌词',exact:true}).click();}
try{
 await p.goto('http://127.0.0.1:4174/?ui=nano');await p.locator('.wheel-center').click();
 await expect.poll(()=>master.evaluate(a=>a.readyState>=2)).toBe(true);await master.evaluate(a=>{a.pause();a.currentTime=5;});
 await check('portrait native playback and menus fill the complete LCD opening',async()=>{
  await fill();await p.screenshot({path:out+'/01-portrait-full.png'});await p.locator('.lcd-viewport').screenshot({path:out+'/01-portrait-lcd.png'});
  await p.locator('.wheel-menu').click();await fill();await expect(p.locator('.status-bar>span').first()).toHaveText('Cadovell');
  await p.screenshot({path:out+'/02-menu-cadovell.png'});
 });
 await check('native light and dark battery assets match the reference source and switch with the screen',async()=>{
  await expect(p.locator('.battery-light')).toBeVisible();await expect(p.locator('.battery-dark')).not.toBeVisible();assert.equal(await p.locator('.battery-light').evaluate(e=>e.naturalWidth),74);
  await p.getByRole('button',{name:'音乐',exact:true}).click();await p.locator('.device-menu button').nth(2).click();await expect.poll(()=>master.evaluate(a=>a.readyState>=2)).toBe(true);await master.evaluate(a=>{a.pause();a.currentTime=5;});
  await expect(p.locator('.battery-dark')).toBeVisible();await expect(p.locator('.battery-light')).not.toBeVisible();assert.equal(await p.locator('.battery-dark').evaluate(e=>e.naturalWidth),28);
 });
 await check('all four lyric modes recover landscape Cover Flow from both toolbar and settings toggles, without audio reset',async()=>{
  const modes=['屏内歌词','机身居左','机身居右','居中背景'];
  for(const [i,name] of modes.entries()){
   await p.getByRole('button',{name:'显示歌词',exact:true}).click();await settings();await p.getByRole('button',{name,exact:true}).click();await p.keyboard.press('Escape');
   await p.getByRole('button',{name:'横放播放器',exact:true}).click();await p.waitForTimeout(1300);
   const src=await master.getAttribute('src'),time=await master.evaluate(a=>a.currentTime);
   if(i%2){await settings();await p.getByRole('button',{name:'显示歌词开关',exact:true}).click();await p.keyboard.press('Escape');}
   else await p.getByRole('button',{name:'隐藏歌词',exact:true}).click();
   await expect(p.locator('.device-frame')).toHaveAttribute('data-orientation','landscape');await expect(p.locator('.device-frame')).toHaveAttribute('data-view','flow');await expect(p.locator('.cover-flow')).toBeVisible();await expect(p.locator('.now-playing')).toHaveCount(0);await expect(p.locator('.lyrics-surface')).toHaveCount(0);
   await fill();assert.equal(await master.getAttribute('src'),src);assert.equal(await master.evaluate(a=>a.paused),true);assert.ok(Math.abs(await master.evaluate(a=>a.currentTime)-time)<.05);
  }
  await p.screenshot({path:out+'/03-landscape-restored.png'});
 });
 await check('phone landscape exits lyrics cleanly, portrait returns to full LCD, and repeated reduced-motion toggles stay valid',async()=>{
  await p.setViewportSize({width:844,height:390});await p.getByRole('button',{name:'显示歌词',exact:true}).click();await p.waitForTimeout(1200);await p.getByRole('button',{name:'隐藏歌词',exact:true}).click();await expect(p.locator('.device-frame')).toHaveAttribute('data-view','flow');await fill();await p.screenshot({path:out+'/04-phone-landscape.png'});
  await p.setViewportSize({width:390,height:844});await p.getByRole('button',{name:'竖起播放器',exact:true}).click();await fill();await p.screenshot({path:out+'/05-phone-portrait.png'});
  await p.emulateMedia({reducedMotion:'reduce'});
  for(let i=0;i<3;i++){await p.getByRole('button',{name:'显示歌词',exact:true}).click();await p.getByRole('button',{name:'隐藏歌词',exact:true}).click();await expect(p.locator('.device-frame')).toHaveAttribute('data-view','now');}
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 });
 assert.deepEqual(errors,[]);await fs.writeFile(out+'/results.json',JSON.stringify({passed:true,checks,bounds,errors},null,2));
}catch(e){await p.screenshot({path:out+'/failure.png'});throw e;}finally{await b.close();}
