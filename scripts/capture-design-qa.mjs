import {chromium} from '@playwright/test';
import sharp from 'sharp';
import fs from 'node:fs/promises';
const out='design/qa/comparisons';await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.POCKET_BROWSER_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
const page=await browser.newPage({viewport:{width:720,height:1280},deviceScaleFactor:1});
await page.goto('http://127.0.0.1:4174/');await page.evaluate(()=>document.fonts.ready);
await page.locator('.wheel-play').click();await page.waitForTimeout(1200);
await page.screenshot({path:'design/qa/final/reference-viewport-flow.png'});
await page.locator('.device-frame').screenshot({path:'design/qa/final/device-flow.png'});
await page.getByRole('button',{name:'竖起播放器'}).click();await page.waitForTimeout(1250);
await page.locator('audio').evaluate(a=>{a.currentTime=2});await page.waitForTimeout(300);
await page.screenshot({path:'design/qa/final/reference-viewport-portrait.png'});
await page.locator('.device-frame').screenshot({path:'design/qa/final/device-portrait.png'});
await page.locator('.screen-aperture').screenshot({path:'design/qa/final/lcd-portrait.png'});
await browser.close();
for(const [source,implementation,name] of [['video-7.png','reference-viewport-flow.png','full-flow'],['video-17.png','reference-viewport-portrait.png','full-portrait']]){
  await sharp({create:{width:1440,height:1280,channels:3,background:'#eeefec'}}).composite([{input:await sharp('design/reference/'+source).toBuffer(),left:0,top:0},{input:await sharp('design/qa/final/'+implementation).toBuffer(),left:720,top:0}]).png().toFile(`${out}/${name}.png`);
}
for(const [crop,implementation,name,height] of [[{left:220,top:538,width:269,height:543},'device-portrait.png','device-details',660],[{left:238,top:566,width:212,height:262},'lcd-portrait.png','lcd-details',430]]){
  const left=await sharp('design/reference/video-17.png').extract(crop).resize({width:330,height,fit:'contain',background:'#eeefec'}).toBuffer();
  const right=await sharp('design/qa/final/'+implementation).resize({width:330,height,fit:'contain',background:'#eeefec'}).toBuffer();
  await sharp({create:{width:660,height,channels:3,background:'#eeefec'}}).composite([{input:left,left:0,top:0},{input:right,left:330,top:0}]).png().toFile(`${out}/${name}.png`);
}
const left=await sharp('design/qa/01-desktop-first.png').resize({width:720}).toBuffer();
const right=await sharp('design/qa/final/desktop-cover-flow.png').resize({width:720}).toBuffer();
await sharp({create:{width:1440,height:450,channels:3,background:'#eeefec'}}).composite([{input:left,left:0,top:0},{input:right,left:720,top:0}]).png().toFile(`${out}/flow-iteration.png`);
console.log('Final source + implementation comparisons captured.');
