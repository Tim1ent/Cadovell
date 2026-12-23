import {chromium,expect} from '@playwright/test';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const out='design/qa/cadovell-logo';await fs.mkdir(out,{recursive:true});
const b=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
const c=await b.newContext({viewport:{width:1440,height:900}}),p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
const resting=()=>p.locator('.elastic-letter').evaluateAll(es=>es.every(e=>!e.style.transform||e.style.transform.startsWith('translate3d(0px, 0px, 0px)')));
try{
 await p.goto('http://127.0.0.1:4174/#lyrics');await p.evaluate(()=>document.fonts.ready);
 const logo=p.getByRole('button',{name:'Cadovell 弹性Logo'});await expect(logo).toHaveText('Cadovell');await expect(logo.locator('span')).toHaveCount(8);
 await p.locator('audio').evaluate(a=>{a.currentTime=2;a.pause();});
 const box=await logo.locator('span').nth(2).boundingBox();await p.mouse.move(box.x+box.width/2,box.y+box.height/2);await p.mouse.down();await p.mouse.move(box.x+95,box.y+45,{steps:12});await p.waitForTimeout(150);
 assert.equal(await resting(),false);await p.screenshot({path:out+'/01-stretched.png'});await p.mouse.up();
 await expect.poll(resting,{timeout:7000}).toBe(true);assert.equal(new URL(p.url()).hash,'#lyrics');assert.ok(await p.locator('audio').evaluate(a=>Math.abs(a.currentTime-2)<.05));
 await p.screenshot({path:out+'/02-rest.png'});
 await logo.focus();await p.keyboard.press('Enter');await expect.poll(resting).toBe(false);await expect.poll(resting,{timeout:7000}).toBe(true);
 await p.getByRole('button',{name:'开启纯净模式'}).click();await expect(logo).toBeHidden();await p.keyboard.press('Escape');await expect(logo).toBeVisible();
 const mobile=await b.newContext({viewport:{width:390,height:844},hasTouch:true,reducedMotion:'reduce'}),q=await mobile.newPage();await q.goto('http://127.0.0.1:4174/#lyrics');
 const rect=await q.locator('.elastic-letter').nth(1).boundingBox(),cdp=await mobile.newCDPSession(q);
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:rect.x+3,y:rect.y+5}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:rect.x+40,y:rect.y+25}]});await q.waitForTimeout(60);
 assert.ok(await q.locator('.elastic-letter').evaluateAll(es=>es.some(e=>e.style.transform&&!e.style.transform.startsWith('translate3d(0px, 0px, 0px)'))));
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await q.waitForTimeout(100);
 assert.ok(await q.locator('.elastic-letter').evaluateAll(es=>es.every(e=>e.style.transform.startsWith('translate3d(0px, 0px, 0px)'))));
 await q.screenshot({path:out+'/03-phone.png'});await mobile.close();
 assert.deepEqual(errors,[]);await fs.writeFile(out+'/results.json',JSON.stringify({passed:true,implementation:'original local component; React Bits Pro not installed',checks:['Cadovell wordmark','drag and spring return','no navigation or audio reset','keyboard pluck','pure-mode hiding','real touch drag and reduced-motion return'],errors},null,2));console.log('6 Cadovell logo checks passed');
}finally{await b.close();}
