import{chromium,expect}from'@playwright/test';import assert from'node:assert/strict';import fs from'node:fs/promises';
const out='design/qa/nonmodal-settings';await fs.mkdir(out,{recursive:true});const b=await chromium.launch({channel:'msedge',headless:true}),c=await b.newContext({viewport:{width:1440,height:1000}});
await c.route('**/api/netease/status',r=>r.fulfill({json:{available:true,loggedIn:false,sync:{stage:'idle'}}}));const p=await c.newPage(),d=p.locator('dialog'),audio=p.locator('main>audio'),errors=[],checks=[];p.on('pageerror',e=>errors.push(e.message));
async function check(label,fn){await fn();checks.push(label);console.log('PASS '+label);}
async function open(){await p.getByRole('button',{name:'播放器设置',exact:true}).click();await expect(d).toBeVisible();await p.waitForTimeout(250);}
try{
 await p.goto('http://127.0.0.1:4174/');await p.getByRole('button',{name:'竖起播放器',exact:true}).click();await p.locator('.wheel-play').click();await expect.poll(()=>audio.evaluate(a=>a.currentTime)).toBeGreaterThan(.1);await open();
 await check('settings is modeless, undimmed and does not intercept the uncovered player',async()=>{
  assert.equal(await p.locator('dialog:modal').count(),0);await expect(d).toHaveAttribute('aria-modal','false');
  await p.locator('.wheel-play').click();await expect.poll(()=>audio.evaluate(a=>a.paused)).toBe(true);await expect(d).toBeVisible();await p.locator('.wheel-play').click();await expect.poll(()=>audio.evaluate(a=>a.paused)).toBe(false);await expect(d).toBeVisible();await p.mouse.click(8,500);await expect(d).toBeVisible();await p.screenshot({path:out+'/01-live-player.png'});
 });
 await check('track changes and click-wheel volume work while the settings window stays open',async()=>{
  const src=await audio.getAttribute('src');await p.locator('.wheel-next').click();await expect.poll(()=>audio.getAttribute('src')).not.toBe(src);await expect(d).toBeVisible();
  await p.locator('.wheel-center').click();await p.locator('.wheel-center').click();const volume=await audio.evaluate(a=>a.volume);
  const wheel=p.locator('.wheel-center');await wheel.hover();await p.mouse.wheel(0,80);await expect.poll(()=>audio.evaluate(a=>a.volume)).not.toBe(volume);await expect(d).toBeVisible();
 });
 await check('player keyboard shortcuts work outside settings while settings inputs keep their own keyboard',async()=>{
  await p.locator('.wheel-center').focus();const orientation=await p.locator('.device-frame').getAttribute('data-orientation');await p.keyboard.press('r');await expect(p.locator('.device-frame')).not.toHaveAttribute('data-orientation',orientation);await expect(d).toBeVisible();
  await p.getByRole('tab',{name:'歌词',exact:true}).click();await p.getByLabel('普通字体大小',{exact:true}).focus();const before=await p.locator('.device-frame').getAttribute('data-orientation');await p.keyboard.press('r');await expect(p.locator('.device-frame')).toHaveAttribute('data-orientation',before);await p.keyboard.press('ArrowRight');await expect(p.getByLabel('普通字体大小',{exact:true})).toHaveValue('1.05');await p.getByLabel('普通字体大小',{exact:true}).dispatchEvent('keydown',{key:'Escape',isComposing:true});await expect(d).toBeVisible();
 });
 await check('Escape closes only settings and preserves active player focus/view',async()=>{
  await p.getByRole('button',{name:'人声分离',exact:true}).click();await expect(p.locator('.playback-mix')).toBeVisible();await expect(d).toBeVisible();await p.getByRole('button',{name:'人声分离',exact:true}).click();
  await p.locator('.wheel-play').focus();const view=await p.locator('.device-frame').getAttribute('data-view');await p.keyboard.press('Escape');await expect(d).not.toBeVisible();await expect(p.locator('.wheel-play')).toBeFocused();await expect(p.locator('.device-frame')).toHaveAttribute('data-view',view);
 });
 await check('a phone opens a compact window leaving playback controls usable',async()=>{
  const phone=await c.newPage();await phone.setViewportSize({width:390,height:844});await phone.goto('http://127.0.0.1:4174/');await phone.getByRole('button',{name:'播放器设置',exact:true}).click();await expect(phone.locator('dialog')).toBeVisible();await phone.locator('.wheel-play').click();await expect.poll(()=>phone.locator('main>audio').evaluate(a=>a.paused)).toBe(false);await expect(phone.locator('dialog')).toBeVisible();const r=await phone.locator('dialog').boundingBox();assert.ok(r.height<=301&&r.width<=301);await phone.screenshot({path:out+'/02-phone.png'});await phone.close();
 });
 assert.deepEqual(errors,[]);await fs.writeFile(out+'/results.json',JSON.stringify({passed:true,checks,errors},null,2));
}catch(e){await p.screenshot({path:out+'/failure.png'});throw e;}finally{await b.close();}
