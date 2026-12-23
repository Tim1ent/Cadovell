import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const out='design/qa/vocal-disclosure';await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true});
const context=await browser.newContext({viewport:{width:1440,height:900},hasTouch:true});
await context.route('**/api/netease/status',r=>r.fulfill({json:{available:true,loggedIn:false,sync:{stage:'idle'}}}));
await context.route('**/api/vocal-separation/status',r=>r.fulfill({json:{available:true}}));
await context.route('**/api/vocal-separation/jobs',r=>r.fulfill({json:{id:'authored-ui-fixture'}}));
let ready=true;
await context.route('**/api/vocal-separation/jobs/authored-ui-fixture',r=>r.fulfill({json:ready?{stage:'ready',result:{vocals:'/audio/ambient-0.wav?vocals',instrumental:'/audio/ambient-0.wav?instrumental'}}:{stage:'separating',progress:40}}));
const p=await context.newPage(),errors=[],checks=[];p.on('pageerror',e=>errors.push(e.message));
const radio=label=>p.getByRole('radio',{name:`播放${label}`,exact:true});
const active=mode=>expect(p.locator('.playback-mix')).toHaveAttribute('data-mode',mode);
async function check(name,fn){await fn();checks.push(name);console.log('PASS '+name);}
async function open(){if(await p.getByRole('button',{name:'人声分离',exact:true}).getAttribute('aria-expanded')!=='true')await p.getByRole('button',{name:'人声分离',exact:true}).click();await expect(p.getByRole('radiogroup',{name:'播放音轨'})).toBeVisible();}
async function close(){if(await p.getByRole('button',{name:'人声分离',exact:true}).getAttribute('aria-expanded')==='true')await p.getByRole('button',{name:'人声分离',exact:true}).click();}
async function drag(from,to){const a=await radio(from).boundingBox(),b=await radio(to).boundingBox();await p.mouse.move(a.x+a.width/2,a.y+a.height/2);await p.mouse.down();await p.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:15});await p.waitForTimeout(130);await p.mouse.up();}
try{
 await p.goto('http://127.0.0.1:4174/?ui=nano');await p.locator('.wheel-center').click();await p.locator('main > audio').evaluate(a=>a.pause());await p.waitForTimeout(1400);await p.evaluate(()=>document.fonts.ready);
 await check('waveform directly expands a centered selector underneath and moves tools down without opening settings',async()=>{
  assert.equal(await p.locator('.page-tools .playback-mix').count(),1);
  const lock=p.getByRole('button',{name:'开启纯净模式',exact:true}),before=await lock.boundingBox();
  await expect(radio('原曲')).not.toBeVisible();await p.screenshot({path:out+'/01-homepage.png'});await open();
  await expect(p.locator('dialog')).not.toBeVisible();
  await expect(p.getByRole('radiogroup',{name:'播放音轨'})).toHaveAttribute('aria-orientation','vertical');
  const trigger=await p.getByRole('button',{name:'人声分离',exact:true}).boundingBox(),control=await p.getByRole('radiogroup',{name:'播放音轨'}).boundingBox(),after=await lock.boundingBox();
  assert.ok(control.y>trigger.y+trigger.height);assert.ok(Math.abs(control.x+control.width/2-trigger.x-trigger.width/2)<.5);assert.ok(after.y>before.y+130);
  const a=await radio('原曲').boundingBox(),b=await radio('伴奏').boundingBox();assert.equal(a.x,b.x);assert.ok(b.y>a.y+50);
  await radio('纯人声').click();await active('vocals');await radio('伴奏').click();await active('instrumental');
  await radio('原曲').click();await active('original');await p.waitForTimeout(600);await p.screenshot({path:out+'/02-expanded.png'});
 });
 await check('outside pointer, keyboard Escape and focus departure dismiss without changing player view',async()=>{
  const view=await p.locator('.device-frame').getAttribute('data-view');
  await p.mouse.click(1100,800);await expect(radio('原曲')).not.toBeVisible();
  await open();await radio('原曲').focus();await p.keyboard.press('Escape');await expect(radio('原曲')).not.toBeVisible();await expect(p.getByRole('button',{name:'人声分离',exact:true})).toBeFocused();assert.equal(await p.locator('.device-frame').getAttribute('data-view'),view);
  await open();await radio('原曲').focus();await p.keyboard.press('Tab');await expect(radio('原曲')).not.toBeVisible();await open();
 });
 await check('vertical drag, keyboard arrows and Space choose tracks without resetting the master clock',async()=>{
  const master=p.locator('main > audio');await master.evaluate(a=>{a.pause();a.currentTime=3;});
  await drag('原曲','伴奏');await active('instrumental');assert.ok(Math.abs(await master.evaluate(a=>a.currentTime)-3)<.05);
  await radio('伴奏').focus();await p.keyboard.press('Home');await active('original');await p.keyboard.press('ArrowDown');await active('vocals');
  await radio('原曲').focus();await p.keyboard.press('Space');await active('original');
 });
 await check('closing, settings and pure mode preserve the chosen live stem, clock and volume',async()=>{
  const master=p.locator('main > audio'),stem=p.locator('[data-stem=instrumental]');
  await radio('伴奏').click();await active('instrumental');await master.evaluate(a=>a.play());
  await expect.poll(()=>stem.evaluate(a=>!a.paused&&a.volume>0)).toBe(true);
  await stem.evaluate(a=>a.dataset.continuity='retained');
  const src=await master.getAttribute('src'),time=await master.evaluate(a=>a.currentTime);
  await p.getByRole('button',{name:'播放器设置',exact:true}).click();await p.getByRole('tab',{name:'音乐',exact:true}).click();await expect(radio('伴奏')).not.toBeVisible();
  await p.getByLabel('收藏面板音量').fill('0.35');await expect.poll(()=>stem.evaluate(a=>a.volume)).toBe(.35);
  await p.getByRole('tab',{name:'分离',exact:true}).click();assert.equal(await p.locator('#panel-vocals .playback-mix').count(),0);await p.getByRole('button',{name:'关闭音乐收藏',exact:true}).click();await open();await expect(radio('伴奏')).toHaveAttribute('aria-checked','true');await close();
  await expect(radio('伴奏')).not.toBeVisible();await expect(stem).toHaveAttribute('data-continuity','retained');
  assert.equal(await master.getAttribute('src'),src);assert.equal(await master.evaluate(a=>a.volume),0);
  await expect.poll(()=>master.evaluate(a=>a.currentTime)).toBeGreaterThan(time);await expect.poll(()=>stem.evaluate(a=>!a.paused)).toBe(true);
  await p.getByRole('button',{name:'开启纯净模式',exact:true}).click();await expect(p.locator('.playback-mix')).not.toBeVisible();await expect.poll(()=>stem.evaluate(a=>!a.paused)).toBe(true);
  await p.keyboard.press('Escape');await open();await expect(radio('伴奏')).toHaveAttribute('aria-checked','true');await master.evaluate(a=>a.pause());await radio('原曲').click();await active('original');await close();
 });
 await check('preparation can finish with the selector closed and a song change resets the selected mode',async()=>{
  await p.locator('.wheel-next').click();await p.locator('main > audio').evaluate(a=>a.pause());ready=false;await open();
  await radio('纯人声').click();await expect(p.locator('.mix-status')).toContainText('正在准备人声');await close();ready=true;
  await active('vocals');await open();await expect(radio('纯人声')).toHaveAttribute('aria-checked','true');await close();
  await p.locator('.wheel-previous').click();await p.locator('main > audio').evaluate(a=>a.pause());await open();await active('original');await close();
 });
 await check('portrait, narrow phone and landscape fit the under-icon selector with real touch switching',async()=>{
  for(const [width,height] of [[390,844],[320,640],[844,390]]){
   await p.setViewportSize({width,height});await p.waitForTimeout(1300);
   if(width>height&&await p.getByRole('button',{name:'横放播放器',exact:true}).count()){await p.getByRole('button',{name:'横放播放器',exact:true}).click();await p.waitForTimeout(1200);}
   const device=await p.locator('.device-frame').boundingBox(),rail=await p.locator('.page-tools').boundingBox();
   assert.ok(device.x+device.width<rail.x-2,JSON.stringify({device,rail}));assert.ok(rail.y+rail.height<=height-4);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await open();await radio('纯人声').tap();await active('vocals');await radio('原曲').tap();await active('original');await p.waitForTimeout(650);
   const control=await p.getByRole('radiogroup',{name:'播放音轨'}).boundingBox(),trigger=await p.getByRole('button',{name:'人声分离',exact:true}).boundingBox();
   assert.ok(control.x>=0&&control.x+control.width<=width+.5);assert.ok(control.y>=trigger.y+trigger.height);assert.ok(control.y+control.height<=height);
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await p.screenshot({path:`${out}/${width}x${height}.png`});await close();
  }
 });
 await check('reduced motion and unavailable service restore original selection honestly',async()=>{
  await p.emulateMedia({reducedMotion:'reduce'});await open();await radio('伴奏').click();await active('instrumental');await radio('原曲').click();await active('original');await close();
  await context.route('**/api/vocal-separation/status',r=>r.fulfill({json:{available:false}}));await p.reload();await open();await radio('纯人声').click();await expect(p.locator('.mix-status')).toContainText('不可用');await expect(radio('原曲')).toHaveAttribute('aria-checked','true');
 });
 assert.deepEqual(errors,[]);await fs.writeFile(out+'/results.json',JSON.stringify({passed:true,checks,errors,note:'Authored audio fixtures verify UI and existing engine wiring, not new UVR acoustic accuracy.'},null,2));
}finally{await browser.close();}
