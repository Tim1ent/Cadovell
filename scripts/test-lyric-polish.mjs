import {chromium,expect} from '@playwright/test';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {taggedWave} from '../tests/fixtures/lyric-audio.mjs';
const stage=Number(process.argv[2]||3),out='design/qa/lyric-polish';await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
const c=await browser.newContext({viewport:{width:1440,height:900}});
await c.route('**/api/netease/status',r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({available:true,loggedIn:false,library:null,sync:{stage:'idle'}})}));
await c.addInitScript(()=>{if(!localStorage.getItem('pocket:preferences'))localStorage.setItem('pocket:preferences',JSON.stringify({lyricsEnabled:true,lyricsMode:'left'}));});
const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
const lyrics=['Morning','Quiet','Silver','Open','Soft','glowing'].map((line,i)=>`[00:${String(i*2).padStart(2,'0')}]<00:${String(i*2).padStart(2,'0')}>${line}`).join('\n')+'\n[00:28]<00:28>Another <00:29>morning';
async function seek(t){await p.locator('audio').evaluate((a,t)=>{a.pause();a.currentTime=t;},t);await p.waitForTimeout(250);}
try{
 await p.goto('http://127.0.0.1:4174/#import');
 const wave=await fs.readFile('public/audio/ambient-0.wav');
 await p.getByLabel('选择本地音乐文件').setInputFiles({name:'Original layout study.wav',mimeType:'audio/wav',buffer:taggedWave(wave,{title:'Original layout study',artist:'',lyrics})});
 await expect(p.locator('.song-label strong')).toHaveText('Original layout study');await p.waitForTimeout(5000);await seek(11.5);
 const area=await p.locator('.page-lyrics').boundingBox(),device=await p.locator('.device-frame').boundingBox();
 assert.ok(Math.abs(area.y-device.y)<1);assert.ok(Math.abs(area.y+area.height-device.y-device.height)<1);
 await p.screenshot({path:`${out}/01-aligned.png`});
 if(stage>=2){await seek(19);await expect(p.locator('.lyric-word')).toHaveCount(0);assert.ok(await p.locator('audio').evaluate(a=>a.currentTime>18));await p.screenshot({path:`${out}/02-interlude.png`});await seek(28.1);await expect(p.locator('.page-lyrics')).toContainText('Another');await expect(p.locator('.page-lyrics')).not.toContainText('Morning');}
 if(stage>=3){
  await p.getByRole('button',{name:'播放器设置',exact:true}).click();await p.getByRole('tab',{name:'歌词',exact:true}).click();
  await p.getByLabel('页面背景颜色').fill('#eee6d8');await p.getByLabel('歌词字体颜色').fill('#293c36');await p.getByLabel('歌词字体样式').selectOption('serif');
  await p.keyboard.press('Escape');await p.mouse.click(1300,700);await seek(11.5);await p.screenshot({path:`${out}/03-colors-font.png`});
  await p.setViewportSize({width:390,height:844});await p.waitForTimeout(500);await p.screenshot({path:`${out}/04-phone.png`});
  await p.reload();const saved=await p.evaluate(()=>JSON.parse(localStorage.getItem('pocket:preferences')));assert.equal(saved.lyricsFont,'serif');assert.equal(saved.lyricsBackground,'#eee6d8');
 }
 assert.deepEqual(errors,[]);await fs.writeFile(`${out}/results-stage-${stage}.json`,JSON.stringify({passed:true,stage,area,device,errors},null,2));console.log('PASS lyric polish stage '+stage);
}finally{await browser.close();}
