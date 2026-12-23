import {chromium,expect} from '@playwright/test';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import sharp from 'sharp';
const out='design/qa/wheel-tight';await fs.mkdir(out,{recursive:true});
const reference=process.env.CADOVELL_WHEEL_REFERENCE||out+'/reference.png';

const b=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
const c=await b.newContext({viewport:{width:1440,height:900},deviceScaleFactor:2});
const isolateAccount=context=>context.route('**/api/netease/status',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({available:true,loggedIn:false,browserLogin:null,library:null,sync:{stage:'idle'}})}));
await isolateAccount(c);
await c.addInitScript(()=>localStorage.setItem('pocket:preferences',JSON.stringify({lyricsEnabled:true,lyricsMode:'left'})));
const p=await c.newPage(),errors=[],checks=[];p.on('pageerror',e=>errors.push(e.message));
const wheel=p.locator('.click-wheel'),face=p.locator('.wheel-face');
async function crop(name){const r=await wheel.boundingBox();await p.screenshot({path:`${out}/${name}.png`,clip:{x:r.x-30,y:r.y-35,width:r.width+60,height:r.height+75}});}
try{
 await p.goto('http://127.0.0.1:4174/');await p.waitForTimeout(1300);await p.mouse.move(20,300);await crop('01-rest');
 const initial=await face.evaluate(e=>getComputedStyle(e).transform);
 await p.locator('.wheel-play').hover();await expect(wheel).toHaveAttribute('data-feedback','hover');await p.waitForTimeout(140);const hover=await face.evaluate(e=>getComputedStyle(e).transform);assert.notEqual(hover,initial);await crop('02-hover');
 await p.mouse.down();await expect(wheel).toHaveAttribute('data-feedback','pressed');await p.waitForTimeout(90);const pressed=await face.evaluate(e=>getComputedStyle(e).transform);assert.notEqual(pressed,hover);
 const travel=await face.evaluate(e=>{const style=getComputedStyle(e),m=new DOMMatrixReadOnly(style.transform);return {sideways:Math.hypot(m.m41,m.m42),depth:Math.abs(m.m43),highestEdge:m.m43+e.clientWidth/2*Math.hypot(m.m13,m.m23),pressSeconds:parseFloat(style.transitionDuration)};});
 assert.equal(travel.sideways,0);assert.ok(travel.depth<.7);assert.ok(travel.highestEdge<=0);assert.ok(travel.pressSeconds<=.04);
 await crop('03-pressed');await p.mouse.up();
 await p.mouse.move(20,300);await p.waitForTimeout(160);await expect(wheel).toHaveAttribute('data-feedback','rest');assert.equal(await face.evaluate(e=>getComputedStyle(e).transform),initial);
 checks.push('Ring stays seated with no sideways slip or lifted opposite edge, subpixel travel and a short firm return');
 await p.locator('.wheel-center').hover();await p.waitForTimeout(150);assert.equal(await face.evaluate(e=>getComputedStyle(e).transform),initial);assert.notEqual(await p.locator('.wheel-cap').evaluate(e=>getComputedStyle(e).transform),'matrix(1, 0, 0, 1, 0, 0)');await crop('04-center');
 await p.locator('.wheel-menu').focus();await p.keyboard.down('Enter');await expect(wheel).toHaveAttribute('data-feedback','pressed');await expect(wheel).toHaveAttribute('data-key','menu');await p.keyboard.up('Enter');await expect(wheel).not.toHaveAttribute('data-feedback','pressed');
 await p.mouse.move(20,300);await p.locator('.wheel-next').hover();await p.mouse.down();await p.mouse.move(20,300);await p.mouse.up();await expect(wheel).toHaveAttribute('data-feedback','rest');
 checks.push('Center feedback is independent; keyboard press and pointer release outside leave no stuck state');
 await p.getByRole('button',{name:'横放播放器',exact:true}).click();await p.waitForTimeout(1200);await p.locator('.wheel-next').hover();await expect(wheel).toHaveAttribute('data-key','next');await p.screenshot({path:out+'/05-landscape.png'});
 for(const finish of ['silver','black','pink','green','purple']){await p.keyboard.press('C');await expect(p.locator('.wheel-face')).toHaveAttribute('src',`/assets/wheels/${finish}-ring.png`);await expect.poll(()=>face.evaluate(e=>e.complete&&e.naturalWidth>0)).toBe(true);}
 checks.push('Landscape keeps local key directions and all six finishes load their original raster parts');
 await p.emulateMedia({reducedMotion:'reduce'});await p.locator('.wheel-play').hover();assert.ok(await face.evaluate(e=>parseFloat(getComputedStyle(e).transitionDuration)<.001));await p.mouse.move(10,10);
 checks.push('Reduced motion uses immediate, static feedback');
 const touch=await b.newContext({viewport:{width:390,height:844},hasTouch:true});await isolateAccount(touch);const q=await touch.newPage();q.on('pageerror',e=>errors.push(e.message));await q.goto('http://127.0.0.1:4174/');await q.waitForTimeout(1300);
 const r=await q.locator('.wheel-play').boundingBox(),cdp=await touch.newCDPSession(q);
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:r.x+r.width/2,y:r.y+r.height/2}]});await expect(q.locator('.click-wheel')).toHaveAttribute('data-feedback','pressed');await q.screenshot({path:out+'/06-touch.png'});
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await expect(q.locator('.click-wheel')).toHaveAttribute('data-feedback','rest');await expect.poll(()=>q.locator('main > audio').evaluate(a=>!a.paused)).toBe(true);await touch.close();
 checks.push('Real touch press has immediate feedback, releases cleanly and triggers playback');
 const panels=[];for(const name of ['01-rest','02-hover','03-pressed'])panels.push(await sharp(`${out}/${name}.png`).resize(610,610,{fit:'contain',background:'#fff'}).toBuffer());
 await sharp({create:{width:1830,height:610,channels:3,background:'#fff'}}).composite(panels.map((input,i)=>({input,left:i*610,top:0}))).png().toFile(out+'/comparison-live.png');
 if(await fs.access(reference).then(()=>true,()=>false)){const source=await sharp(reference).resize({width:1830}).toBuffer(),sourceSize=await sharp(source).metadata();
 await sharp({create:{width:1830,height:sourceSize.height+610,channels:3,background:'#fff'}}).composite([{input:source,top:0,left:0},{input:await fs.readFile(out+'/comparison-live.png'),top:sourceSize.height,left:0}]).png().toFile(out+'/reference-vs-live.png');}
 assert.deepEqual(errors,[]);await fs.writeFile(out+'/results.json',JSON.stringify({passed:true,checks,travel,errors},null,2));console.log(`${checks.length} wheel-feedback checks passed`);
}finally{await b.close();}

