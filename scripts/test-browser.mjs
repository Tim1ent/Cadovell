import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

const root=process.cwd(), out=path.join(root,'design/qa/final');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.POCKET_BROWSER_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
const results=[], errors=[], external=[];
async function demoContext(options){
  const context=await browser.newContext(options);
  // Player-only QA must not load a real account's personal library/artwork.
  await context.route('**/api/netease/status',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({available:true,loggedIn:false,browserLogin:null,library:null,sync:{stage:'idle'}})}));
  return context;
}
function monitor(page){page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.status()>=400)errors.push(`${r.status()} ${r.url()}`)});page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith('http://127.0.0.1:4174'))external.push(r.url())});}
async function capture(page,name){await page.waitForTimeout(350);await page.screenshot({path:path.join(out,name+'.png')});}
async function audioState(page){return page.locator('audio').evaluate(a=>({paused:a.paused,time:a.currentTime,src:a.currentSrc,volume:a.volume}));}
async function check(name,fn){await fn();results.push({name,passed:true});console.log('PASS '+name);}
const context=await demoContext({viewport:{width:1440,height:900},deviceScaleFactor:1});
const page=await context.newPage();monitor(page);
try{
  await page.goto('http://127.0.0.1:4174/');await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(1250);
  await check('Balanced Cover Flow, local assets and smooth first wheel transition',async()=>{
    await expect(page.locator('.flow-cover.selected')).toHaveAttribute('aria-label','Blue Hour — Low Tide');
    await capture(page,'desktop-cover-flow');
    const screen=await page.locator('.screen-aperture').boundingBox();await page.mouse.move(screen.x+screen.width/2,screen.y+screen.height/2);
    const before=await page.locator('#cover-blue-hour').evaluate(e=>getComputedStyle(e).transform);
    await page.mouse.wheel(0,48);await page.waitForTimeout(50);
    const early=await page.locator('#cover-blue-hour').evaluate(e=>getComputedStyle(e).transform);
    await expect(page.locator('.flow-cover.selected')).toHaveAttribute('aria-label','Afterimage — The Satellites');
    await page.waitForTimeout(650);const after=await page.locator('#cover-blue-hour').evaluate(e=>getComputedStyle(e).transform);
    assert.notEqual(early,before);assert.notEqual(early,after);
  });
  await check('Click selected cover rotates device and starts real audio',async()=>{
    await page.locator('.flow-cover.selected').click();await expect(page.locator('.device-frame')).toHaveAttribute('data-orientation','portrait');
    await page.waitForTimeout(1400);assert.equal((await audioState(page)).paused,false);assert.ok((await audioState(page)).time>.5);
    await capture(page,'desktop-now-playing');
  });
  await check('Physical wheel play, pause, next, previous and seek',async()=>{
    await page.locator('.wheel-play').click();assert.equal((await audioState(page)).paused,true);
    await page.locator('.wheel-play').click();await page.waitForTimeout(200);assert.equal((await audioState(page)).paused,false);
    await page.locator('.wheel-next').click();await expect(page.locator('.song-label strong')).toHaveText('Field Notes');assert.ok((await audioState(page)).time<1);
    await page.locator('.wheel-previous').click();await expect(page.locator('.song-label strong')).toHaveText('Afterimage');
    const seek=page.getByRole('slider',{name:'播放进度',exact:true});const b=await seek.boundingBox();await page.mouse.click(b.x+b.width*.6,b.y+b.height/2);assert.ok((await audioState(page)).time>20);
  });
  await check('MENU, Music and clockwise circular wheel gesture',async()=>{
    await page.locator('.wheel-menu').click();await expect(page.locator('.device-frame')).toHaveAttribute('data-view','menu');await page.waitForTimeout(400);
    await capture(page,'desktop-menu');await page.getByRole('button',{name:'音乐',exact:true}).click();
    await page.locator('.device-menu button').first().hover();await expect(page.locator('.device-menu button.highlight')).toHaveText('Quiet Water');
    const b=await page.locator('.click-wheel').boundingBox(),cx=b.x+b.width/2,cy=b.y+b.height/2,r=b.width*.4;
    await page.mouse.move(cx,cy-r);await page.mouse.down();for(let i=1;i<=14;i++){const a=-Math.PI/2+i*Math.PI/28;await page.mouse.move(cx+Math.cos(a)*r,cy+Math.sin(a)*r)}await page.mouse.up();
    assert.notEqual(await page.locator('.device-menu button.highlight').innerText(),'Quiet Water');assert.equal(await page.locator('.device-frame').getAttribute('data-view'),'songs');
  });
  await check('Keyboard browsing, selection and rotation remain usable after buttons',async()=>{
    await page.waitForTimeout(300);await page.locator('.wheel-menu').click();await page.keyboard.press('r');await page.waitForTimeout(1200);
    await expect(page.locator('.device-frame')).toHaveAttribute('data-view','flow');await page.getByRole('listbox').focus();
    await page.keyboard.press('ArrowLeft');await expect(page.locator('.flow-cover.selected')).toHaveAttribute('aria-label','Blue Hour — Low Tide');
    await page.keyboard.press('Enter');await page.waitForTimeout(1200);await expect(page.locator('.song-label strong')).toHaveText('Blue Hour');
  });
  await check('Collection dialog, preferences, local music and replacement artwork',async()=>{
    await page.getByRole('button',{name:'导入音乐与管理收藏'}).click();await page.waitForTimeout(350);await capture(page,'desktop-collection');
    await page.getByRole('tab',{name:'声音',exact:true}).click();await page.getByRole('button',{name:'转轮声',exact:true}).click();await page.getByRole('tab',{name:'外观',exact:true}).click();await page.getByRole('button',{name:'深色背景',exact:true}).click();await page.getByRole('tab',{name:'音乐',exact:true}).click();
    await page.getByLabel('选择本地音乐文件').setInputFiles(path.join(root,'public/audio/ambient-1.wav'));
    await expect(page.locator('.device-frame')).toHaveAttribute('data-view','now');await expect(page.getByRole('button',{name:'隐藏歌词',exact:true})).toBeVisible();await page.waitForTimeout(450);
    await expect(page.locator('.song-label strong')).toHaveText('ambient-1');await expect.poll(async()=>{const a=await audioState(page);return a.src.startsWith('blob:')&&!a.paused;},{timeout:360000}).toBe(true);
    await page.getByRole('button',{name:'导入音乐与管理收藏'}).click();await page.getByLabel('选择专辑封面').setInputFiles(path.join(root,'public/assets/afterimage.webp'));
    await expect(page.locator('.current-record>img')).toHaveAttribute('src',/^blob:/);await page.keyboard.press('Escape');await capture(page,'desktop-darkroom');
    await page.reload();await page.waitForTimeout(400);assert.equal(await page.locator('.app').evaluate(e=>e.classList.contains('darkroom')),true);
    await page.getByRole('button',{name:'导入音乐与管理收藏'}).click();await page.getByRole('tab',{name:'声音',exact:true}).click();await expect(page.getByRole('button',{name:'转轮声',exact:true})).toHaveAttribute('aria-pressed','false');await page.getByRole('tab',{name:'外观',exact:true}).click();await page.getByRole('button',{name:'深色背景',exact:true}).click();await page.keyboard.press('Escape');
  });
  const touch=await demoContext({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true});const mobile=await touch.newPage();monitor(mobile);await mobile.goto('http://127.0.0.1:4174/');await mobile.waitForTimeout(600);
  await check('Touch playback, MENU and landscape cover selection',async()=>{
    await capture(mobile,'mobile-now-playing');await mobile.locator('.wheel-play').tap();await mobile.waitForTimeout(700);assert.equal((await audioState(mobile)).paused,false);assert.ok((await audioState(mobile)).time>.3);
    await mobile.locator('.wheel-menu').tap();await expect(mobile.locator('.device-frame')).toHaveAttribute('data-view','menu');
    await mobile.getByRole('button',{name:'横放播放器'}).tap();await mobile.waitForTimeout(1200);await capture(mobile,'mobile-cover-flow');
    await mobile.locator('.flow-cover.selected').tap();await mobile.waitForTimeout(1200);await expect(mobile.locator('.device-frame')).toHaveAttribute('data-view','now');
  });
  await check('320px phone, tablet and landscape preserve device and controls',async()=>{
    for(const size of [{width:320,height:568},{width:768,height:1024},{width:844,height:390}]){
      const c=await demoContext({viewport:size,deviceScaleFactor:1});const p=await c.newPage();monitor(p);await p.goto('http://127.0.0.1:4174/');await p.waitForTimeout(500);
      const box=await p.locator('.device-frame').boundingBox();assert.ok(box.x>=-1&&box.y>=0&&box.x+box.width<=size.width+1&&box.y+box.height<=size.height+1,JSON.stringify({size,box}));
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.equal(await p.evaluate(()=>scrollY),0);
      await capture(p,`responsive-${size.width}x${size.height}`);await c.close();
    }
  });
  await check('Reduced motion disables rotation/cover transition',async()=>{
    const c=await demoContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});const p=await c.newPage();monitor(p);await p.goto('http://127.0.0.1:4174/');
    const d=await p.locator('.device-frame').evaluate(e=>getComputedStyle(e).transitionDuration);assert.ok(parseFloat(d)<.01);await c.close();
  });
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);results.push({name:'No runtime errors, missing assets or third-party requests',passed:true});
  await fs.writeFile(path.join(out,'results.json'),JSON.stringify({passed:true,checks:results,errors,external},null,2));console.log(`${results.length} browser checks passed.`);
}catch(error){await capture(page,'failure');await fs.writeFile(path.join(out,'results.json'),JSON.stringify({passed:false,checks:results,errors,external,failure:error.stack},null,2));throw error;}finally{await browser.close()}
