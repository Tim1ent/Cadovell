import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const out='design/qa/manual-color';await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true}),context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),checks=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));
const text='[1000,10000]'+['Wind','Wind','river','stone','light','home'].map((w,i)=>`(${1000+i*1000},900,0)${w}`).join('');
await context.addInitScript(text=>{
 if(!localStorage.getItem('pocket:remote-tracks'))localStorage.setItem('pocket:remote-tracks',JSON.stringify([{provider:'netease',remoteId:'900001',title:'Original color study',artist:'Musly QA',autoLyrics:false,lyricsSource:{format:'yrc',origin:'netease',timingVersion:2,text}}]));
 if(!localStorage.getItem('pocket:preferences'))localStorage.setItem('pocket:preferences',JSON.stringify({lyricsEnabled:true,lyricsMode:'left',lyricsTextScale:.7,lyricsEmphasis:true,lyricsEmphasisMode:'mixed'}));
},text);
const songs=['Paper A','Paper B'].map((title,i)=>({id:`netease:${900002+i}`,provider:'netease',remoteId:String(900002+i),title,artist:'Musly QA',album:'Authored fixtures'}));
await context.route('**/api/netease/**',r=>{
 const path=new URL(r.request().url()).pathname;
 if(path.endsWith('/status'))return r.fulfill({json:{available:true,loggedIn:true,profile:{nickname:'Musly QA'},membership:{label:'Fixture'},sync:{stage:'ready'},library:{playlists:[{id:'201',name:'Authored study',trackCount:2,owned:true}],totalSongs:2}}});
 if(path.includes('/playlists/'))return r.fulfill({json:{id:'201',name:'Authored study',songs,offset:0,total:2}});
 throw Error('Unexpected account action '+path);
});
await context.route('**/api/music/**',r=>r.fulfill({json:new URL(r.request().url()).pathname.endsWith('/resolve')?{status:'ready',src:'/audio/ambient-0.wav'}:{lyricsStatus:'instrumental',lyricsChecked:true}}));
const check=async(name,fn)=>{await fn();checks.push(name);console.log('PASS '+name);};
const audio=page.locator('main>audio'),surface=page.locator('.page-lyrics'),dialog=page.locator('dialog');
async function timed(t){await audio.evaluate((a,t)=>{a.pause();a.currentTime=t;a.dispatchEvent(new Event('timeupdate'));},t);}
async function settings(){await page.getByRole('button',{name:'播放器设置',exact:true}).click();await page.getByRole('tab',{name:'歌词',exact:true}).click();await page.getByText('重点歌词',{exact:true}).click();}
const word=t=>surface.locator(`.lyric-word[data-time="${t}"]`);
try{
 await page.goto('http://127.0.0.1:4174/');await page.locator('.wheel-play').click();await expect.poll(()=>audio.evaluate(a=>a.currentTime)).toBeGreaterThan(.1);await timed(2.1);await settings();
 await check('manual color distinguishes repeated words and coexists with manual enlargement',async()=>{
  await page.getByLabel('放大词选择',{exact:true}).selectOption('manual');await page.getByRole('button',{name:'放大第2个词：Wind',exact:true}).click();
  await page.getByLabel('变色词选择',{exact:true}).selectOption('manual');await expect(surface.locator('[data-accent=true]')).toHaveCount(0);
  await page.getByRole('button',{name:'变色第2个词：Wind',exact:true}).click();await page.getByLabel('歌词强调颜色',{exact:true}).fill('#195aad');
  await expect(word(1)).not.toHaveAttribute('data-accent');await expect(word(2)).toHaveAttribute('data-accent','true');await expect(word(2)).toHaveAttribute('data-emphasis','size');await expect(word(2)).toHaveCSS('color','rgb(25, 90, 173)');
  await page.getByRole('button',{name:'放大词 · 1',exact:true}).click();await expect(page.getByRole('button',{name:'放大第2个词：Wind',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'变色词 · 1',exact:true}).click();await page.getByLabel('搜索变色词',{exact:true}).fill('Wind');await expect(page.locator('.lyric-word-options button')).toHaveCount(2);await page.screenshot({path:out+'/01-selected-color.png'});
 });
 await check('clear only removes color; reload preserves both independent choices and native timing',async()=>{
  await page.getByRole('button',{name:'清空选择',exact:true}).click();await expect(word(2)).not.toHaveAttribute('data-accent');await expect(word(2)).toHaveAttribute('data-emphasis','size');await page.getByRole('button',{name:'变色第2个词：Wind',exact:true}).click();await page.reload();await settings();await expect(page.getByLabel('变色词选择',{exact:true})).toHaveValue('manual');await expect(page.getByLabel('放大词选择',{exact:true})).toHaveValue('manual');
  await timed(.95);await expect(surface.locator('.lyric-word')).toHaveCount(0);await timed(1.05);await expect(word(1)).toBeVisible();await expect(word(2)).toHaveCount(0);await timed(2.05);await expect(word(2)).toHaveAttribute('data-accent','true');await expect(word(2)).toHaveAttribute('data-emphasis','size');
 });
 await check('manual color paints outlined and neon words, and the master switch restores base ink',async()=>{
  const before=await audio.evaluate(a=>({src:a.currentSrc,time:a.currentTime}));
  await page.getByLabel('放大词字体',{exact:true}).selectOption('neon');const canvas=word(2).locator('canvas');await expect(canvas).toBeVisible();const blue=await canvas.evaluate(c=>c.toDataURL());await page.getByLabel('歌词强调颜色',{exact:true}).fill('#ad1933');await expect.poll(()=>canvas.evaluate(c=>c.toDataURL())).not.toBe(blue);
  await page.getByLabel('放大词字体',{exact:true}).selectOption('outline');await expect(word(2)).toHaveCSS('color','rgb(173, 25, 51)');await page.getByRole('button',{name:'重点词随机强调开关',exact:true}).click();await expect(word(2)).not.toHaveAttribute('data-accent');await page.getByRole('button',{name:'重点词随机强调开关',exact:true}).click();await expect(word(2)).toHaveAttribute('data-accent','true');
  await page.getByLabel('歌词强调颜色',{exact:true}).fill('#195aad');await page.getByLabel('放大词字体',{exact:true}).selectOption('auto');assert.deepEqual(await audio.evaluate(a=>({src:a.currentSrc,time:a.currentTime})),before);
 });
 await check('mouse selection and native image drag are disabled while search remains editable',async()=>{
  await page.getByLabel('搜索放大词',{exact:true}).fill('river');await expect(page.locator('.lyric-word-options button')).toHaveCount(1);
  for(const locator of [word(1),page.locator('.dialog-heading h1')]){const box=await locator.boundingBox();await page.mouse.move(box.x+2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width-2,box.y+box.height/2,{steps:12});await page.mouse.up();assert.equal(await page.evaluate(()=>getSelection().toString()),'');}
  assert.equal(await page.locator('img').first().evaluate(e=>{const event=new DragEvent('dragstart',{bubbles:true,cancelable:true});e.dispatchEvent(event);return event.defaultPrevented;}),true);
  assert.equal(await word(1).evaluate(e=>getComputedStyle(e).userSelect),'none');
 });
 await check('floating window still moves and playback stays usable with settings open',async()=>{
  const handle=page.getByRole('button',{name:'移动设置浮窗',exact:true}),box=await handle.boundingBox(),before=await dialog.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x-180,box.y+40,{steps:20});await page.mouse.up();await page.waitForTimeout(600);const after=await dialog.boundingBox();assert.ok(Math.abs(after.x-before.x)>50);
  await page.locator('.wheel-play').click();await expect.poll(()=>audio.evaluate(a=>!a.paused)).toBe(true);await timed(2.1);await expect(dialog).toBeVisible();
 });
 await check('saved draft ordering and deletion survive disabled native dragging',async()=>{
  await page.evaluate(items=>localStorage.setItem('cadovell:import-draft:v1',JSON.stringify(items)),songs);
  await page.reload();await page.getByRole('button',{name:'导入音乐与管理收藏',exact:true}).click();await page.getByRole('tab',{name:'音乐',exact:true}).click();await page.getByRole('button',{name:/Authored study/}).click();
  await page.getByRole('button',{name:/查看导入草稿/}).click();
  const q=page.getByRole('complementary',{name:'导入歌曲'});await expect(q.locator('.queue-song')).toHaveCount(2);
  const a=await q.locator('.shredder__item').first().boundingBox(),b=await q.locator('.shredder__item').last().boundingBox();await page.mouse.move(b.x+8,b.y+22);await page.mouse.down();await page.mouse.move(a.x+8,a.y+2,{steps:24});await page.waitForTimeout(350);await page.mouse.up();await expect(q.locator('.queue-song').first()).toContainText('Paper B');await q.getByRole('button',{name:'取消导入 Paper A',exact:true}).click();await expect(q.locator('.queue-song')).toHaveCount(1,{timeout:10000});
 });
 await check('phone inside lyrics retain manual color and no native text selection',async()=>{
  await page.setViewportSize({width:390,height:844});await page.reload();await timed(2.1);await page.waitForTimeout(800);const inside=page.locator('.inside-lyrics .lyric-word[data-time="2"]');await expect(inside).toHaveAttribute('data-accent','true');await expect(inside).toHaveCSS('color','rgb(25, 90, 173)');await expect(inside).toHaveCSS('user-select','none');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:out+'/02-phone.png'});
 });
 assert.deepEqual(errors,[]);await fs.writeFile(out+'/results.json',JSON.stringify({passed:true,checks,errors},null,2));
}catch(error){await page.screenshot({path:out+'/failure.png'});throw error;}finally{await browser.close();}
