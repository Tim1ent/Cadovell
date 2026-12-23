import {chromium,expect} from '@playwright/test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';
const out='design/qa/floating-settings';await fs.mkdir(out,{recursive:true});
const b=await chromium.launch({channel:'msedge',headless:true}),c=await b.newContext({viewport:{width:1440,height:1000},deviceScaleFactor:1});
await c.route('**/api/netease/status',r=>r.fulfill({json:{available:true,loggedIn:false,sync:{stage:'idle'}}}));
const p=await c.newPage(),errors=[],checks=[];p.on('pageerror',e=>errors.push(e.message));
const dialog=p.locator('dialog'),handle=p.getByRole('button',{name:'移动设置浮窗',exact:true});
async function check(label,fn){await fn();checks.push(label);console.log('PASS '+label);}
async function home(){await handle.focus();await p.keyboard.press('Home');await p.waitForTimeout(550);}
async function drag(dx,dy,shot){const box=await handle.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;await p.mouse.move(x,y);await p.mouse.down();for(let i=1;i<=28;i++){await p.mouse.move(x+dx*i/28,y+dy*i/28);await p.waitForTimeout(12);}if(shot){await p.waitForTimeout(65);await p.screenshot({path:out+'/'+shot});}await p.mouse.up();await p.waitForTimeout(550);}
async function bounds(){const r=await dialog.boundingBox(),v=p.viewportSize();assert.ok(r.x>=11&&r.y>=11&&r.x+r.width<=v.width-11&&r.y+r.height<=v.height-11,JSON.stringify(r));return r;}
try{
 await p.goto('http://127.0.0.1:4174/');if(await p.getByRole('button',{name:'竖起播放器',exact:true}).isVisible())await p.getByRole('button',{name:'竖起播放器',exact:true}).click();await p.locator('.wheel-play').click();await expect.poll(()=>p.locator('main>audio').evaluate(a=>a.currentTime)).toBeGreaterThan(.1);
 await p.getByRole('button',{name:'播放器设置',exact:true}).click();await expect(dialog).toBeVisible();await p.waitForTimeout(450);await p.getByRole('tab',{name:'歌词',exact:true}).click();await p.waitForTimeout(350);await p.screenshot({path:out+'/01-center.png'});
 const original=await dialog.boundingBox();
 await check('dragging has no vapor and reaches the right minimum without interrupting playback',async()=>{
  const audio=p.locator('main>audio'),time=await audio.evaluate(a=>a.currentTime),src=await audio.getAttribute('src');
  await drag(660,0,'02-right-no-trail.png');const r=await bounds();assert.ok(Math.abs(r.width-300)<1);assert.equal(await p.locator('.settings-mist').count(),0);assert.ok(await audio.evaluate((a,t)=>!a.paused&&a.currentTime>t,time));assert.equal(await audio.getAttribute('src'),src);
  await drag(720-r.x-r.width/2,500-r.y-r.height/2);const restored=await bounds();assert.ok(Math.abs(restored.width-original.width)<.2&&Math.abs(restored.height-original.height)<.2);
 });
 await check('all four boundaries compress and moving home restores original dimensions',async()=>{
  for(const [dx,dy] of [[-700,0],[0,-500],[0,650]]){await home();await drag(dx,dy);const r=await bounds();if(dx)assert.ok(r.width<=301);else assert.ok(r.height<=301);}
  await home();const r=await bounds();assert.ok(Math.abs(r.width-original.width)<.2&&Math.abs(r.height-original.height)<.2);
 });
 await check('holding the drag at the physical top edge reaches minimum height without leaving the viewport',async()=>{
  await home();const r=await handle.boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2;await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x,8,{steps:12});await p.waitForTimeout(850);await p.mouse.up();await p.waitForTimeout(400);assert.ok((await bounds()).height<=301);await home();
 });
 await check('geometry idles without an effects canvas and controls remain clickable while compressed',async()=>{
  await drag(650,-400,'03-corner.png');await expect(p.locator('.settings-mist')).toHaveCount(0);await expect(dialog).toHaveAttribute('data-animating','false');
  await p.getByRole('tab',{name:'歌词',exact:true}).click();await p.getByLabel('普通字体大小',{exact:true}).fill('1.2');await expect(p.getByLabel('普通字体大小',{exact:true})).toHaveValue('1.2');await handle.scrollIntoViewIfNeeded();await expect(handle).toBeVisible();await p.screenshot({path:out+'/04-minimum-controls.png'});
 });
 await check('keyboard moves, Escape closes with focus restoration and reopen retains a reachable window',async()=>{
  await home();const a=await dialog.boundingBox();await handle.focus();await p.keyboard.press('Shift+ArrowRight');await p.waitForTimeout(500);assert.ok((await dialog.boundingBox()).x>a.x+25);
  await p.keyboard.press('Escape');await expect(dialog).not.toBeVisible();await expect(p.getByRole('button',{name:'播放器设置',exact:true})).toBeFocused();await p.getByRole('button',{name:'播放器设置',exact:true}).click();await bounds();await p.mouse.click(4,4);await expect(dialog).toBeVisible();await bounds();
 });
 await check('phone touch dragging and viewport rotation keep the heading and controls reachable',async()=>{
  await p.setViewportSize({width:390,height:844});await p.waitForTimeout(400);await bounds();const dev=await c.newCDPSession(p),r=await handle.boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2;
  await dev.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});for(let i=1;i<=15;i++){await dev.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+100*i/15,y:y+90*i/15}]});await p.waitForTimeout(20);}await dev.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await p.waitForTimeout(500);await bounds();await p.screenshot({path:out+'/05-phone.png'});await dev.detach();
  await p.setViewportSize({width:844,height:390});await p.waitForTimeout(500);await bounds();await expect(p.getByRole('button',{name:'关闭音乐收藏',exact:true})).toBeVisible();await p.screenshot({path:out+'/06-landscape.png'});
 });
 await check('reduced motion and dialog cleanup prevent stale drag behavior',async()=>{
  await p.emulateMedia({reducedMotion:'reduce'});await home();await drag(-150,0);await expect(p.locator('.settings-mist')).toHaveCount(0);const h=await handle.boundingBox();await p.mouse.move(h.x+20,h.y+12);await p.mouse.down();await p.mouse.move(h.x+40,h.y+22);await p.setViewportSize({width:390,height:844});await p.mouse.up();await expect(dialog).toHaveAttribute('data-dragging','false');await bounds();await p.getByRole('button',{name:'关闭音乐收藏',exact:true}).click();await expect(dialog).not.toBeVisible();await p.getByRole('button',{name:'播放器设置',exact:true}).click();await bounds();assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 });
 assert.deepEqual(errors,[]);await fs.writeFile(out+'/results.json',JSON.stringify({passed:true,checks,errors},null,2));
}catch(e){await p.screenshot({path:out+'/failure.png'});throw e;}finally{await b.close();}
