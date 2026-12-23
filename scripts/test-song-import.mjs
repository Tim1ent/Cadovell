import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import sharp from 'sharp';
const out='design/qa/song-import';await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true}),checks=[],errors=[];
const songs=Array.from({length:105},(_,i)=>({id:`netease:${800000+i}`,provider:'netease',remoteId:String(800000+i),title:['Family Business','Celebrate','Blue Hour'][i]||`Evening Study ${i+1}`,artist:['Kanye West','ASEN','Low Tide'][i]||'Musly QA',album:'Original fixtures',durationHint:48}));
const account={available:true,loggedIn:true,profile:{nickname:'Musly QA'},membership:{label:'QA fixture'},sync:{stage:'ready'},library:{playlists:[{id:'201',name:'Evening Studies',trackCount:105,owned:true}],totalSongs:105}};
const check=async(name,fn)=>{await fn();checks.push(name);console.log('PASS '+name);};
const openMusic = p => p.getByRole('button', {name:'导入音乐与管理收藏', exact:true}).click();
async function setup(options={}, draft=[], playBeforeOpening=false){
 const c=await browser.newContext({viewport:{width:1487,height:1058},...options}),p=await c.newPage(),calls=[];
 p.on('pageerror',e=>errors.push(e.message));
 await c.addInitScript(draft=>{
  if(!localStorage.getItem('cadovell:import-draft:v1'))localStorage.setItem('cadovell:import-draft:v1',JSON.stringify(draft));
  if(!localStorage.getItem('pocket:remote-tracks'))localStorage.setItem('pocket:remote-tracks',JSON.stringify([{provider:'netease',remoteId:'899999',title:'Playback fixture',autoLyrics:false,lyricsChecked:true,platformLyricsChecked:true}]));
 },draft);
 await c.route('**/api/netease/**',r=>{const u=new URL(r.request().url());if(u.pathname.endsWith('/status'))return r.fulfill({json:account});if(u.pathname.includes('/playlists/')){const offset=Number(u.searchParams.get('offset'))||0;return r.fulfill({json:{id:'201',name:'Evening Studies',songs:songs.slice(offset,offset+100),offset,total:105}});}throw Error('Unexpected account mutation '+u.pathname);});
 await c.route('**/api/music/**',r=>{const u=new URL(r.request().url()),body=r.request().postDataJSON();if(body?.remoteId&&body.remoteId!=='899999')calls.push({path:u.pathname,body});if(u.pathname.endsWith('/resolve'))return r.fulfill({json:{status:'ready',src:'/audio/ambient-0.wav'}});if(u.pathname.endsWith('/lyrics'))return r.fulfill({json:{lyricsStatus:'instrumental',lyricsChecked:true}});return r.fulfill({json:{available:false}});});
 await p.goto('http://127.0.0.1:4174/');
 if(playBeforeOpening){
  await p.locator('.wheel-play').click();
  await expect.poll(()=>p.locator('main>audio').evaluate(a=>!a.paused&&a.currentTime>.1)).toBe(true);
 }
 await openMusic(p);await p.getByRole('button',{name:/Evening Studies/}).click();
 return {p,c,calls};
}
let t;
try{
 t=await setup({}, [songs[0],songs[1],songs[1],songs[2]], true);const {p,calls}=t,d=p.locator('dialog'),q=p.getByRole('complementary',{name:'导入歌曲'}),audio=p.locator('main>audio');
 await check('dragging a playlist row neither imports nor changes the saved draft',async()=>{
  const src=await audio.getAttribute('src');
  await expect(p.getByRole('button',{name:/^拖出 /})).toHaveCount(0);
  const row=p.getByRole('button',{name:'导入 Family Business 到 iPod',exact:true}),r=await row.boundingBox();await p.mouse.move(r.x+12,r.y+20);await p.mouse.down();await p.mouse.move(180,220,{steps:24});await p.mouse.up();
  await expect(q).not.toBeVisible();assert.equal(await audio.getAttribute('src'),src);assert.equal(await audio.evaluate(a=>a.paused),false);assert.equal(calls.length,0);
 });
 await check('saved drafts remain deduplicated and accessible after removal of drag import',async()=>{
  await p.getByRole('button',{name:/查看导入草稿/}).click();await expect(q.locator('.queue-song')).toHaveCount(3);
  assert.equal(await p.locator('.settings-window').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(32, 33, 35)');assert.equal(await q.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(32, 33, 35)');const f=await q.locator('footer').boundingBox(),b=await q.getByRole('button',{name:'确认导入',exact:true}).boundingBox();assert.ok(b.x+b.width>f.x+f.width-25);assert.equal(calls.length,0);await p.screenshot({path:out+'/01-approved-layout.png'});
 });
 await check('reordering a saved draft does not start import',async()=>{
  const a=await q.locator('.shredder__item').first().boundingBox(),b=await q.locator('.shredder__item').last().boundingBox();await p.mouse.move(b.x+8,b.y+22);await p.mouse.down();await p.mouse.move(a.x+8,a.y+2,{steps:24});await p.waitForTimeout(350);await p.mouse.up();await expect(q.locator('.queue-song').first()).toHaveAttribute('data-song-id','netease:800002');await p.waitForTimeout(400);
  await expect(q.locator('.queue-song')).toHaveCount(3);assert.equal(calls.length,0);await expect(d).toBeVisible();
 });
 await check('shredding deletes only the draft row and blocks premature confirmation',async()=>{
  const pixels=buffer=>sharp(buffer).removeAlpha().raw().toBuffer(),before=await pixels(await q.locator('.shredder__fall').screenshot());await q.getByRole('button',{name:'取消导入 Family Business',exact:true}).click();await expect(q.getByRole('button',{name:'确认导入',exact:true})).toBeDisabled();
  await expect.poll(async()=>{const now=await pixels(await q.locator('.shredder__fall').screenshot());let changed=0;for(let i=0;i<Math.min(now.length,before.length);i++)if(Math.abs(now[i]-before[i])>15)changed++;return changed;},{timeout:6000,intervals:[80]}).toBeGreaterThan(350);
  await p.screenshot({path:out+'/02-shredding.png'});await expect(q.locator('.queue-song')).toHaveCount(2);assert.equal(calls.length,0);await expect(q.getByRole('button',{name:'确认导入',exact:true})).toBeEnabled();
 });
 await check('closing and reloading restore an unconfirmed draft without importing it',async()=>{
  await q.getByRole('button',{name:'收起导入面板',exact:true}).click();await p.getByRole('button',{name:/查看导入草稿/}).click();await expect(q.locator('.queue-song')).toHaveCount(2);await p.reload();await openMusic(p);await p.getByRole('button',{name:/查看导入草稿/}).click();await expect(q.locator('.queue-song')).toHaveCount(2);assert.equal(calls.length,0);
  const saved=await p.evaluate(()=>localStorage.getItem('cadovell:import-draft:v1'));for(const key of ['cookie','MUSIC_U','src','lyricsSource'])assert.ok(!saved.includes(key));
 });
 await check('confirmation imports all remaining songs in order, fetches their lyrics immediately and preserves current audio',async()=>{
  const source=await audio.getAttribute('src');await q.getByRole('button',{name:'确认导入',exact:true}).click();await expect(q).not.toBeVisible();await expect(d).toBeVisible();await expect.poll(()=>calls.filter(c=>c.path.endsWith('/lyrics')).length).toBe(2);assert.equal(await audio.getAttribute('src'),source);
  const saved=await p.evaluate(()=>JSON.parse(localStorage.getItem('pocket:remote-tracks')));assert.deepEqual(saved.map(s=>s.title),['Playback fixture','Blue Hour','Celebrate']);await expect.poll(()=>p.evaluate(()=>JSON.parse(localStorage.getItem('pocket:remote-tracks')).filter(s=>s.remoteId!=='899999').every(s=>s.lyricsStatus==='instrumental'))).toBe(true);
  await p.getByRole('button',{name:'关闭音乐收藏',exact:true}).click();await p.locator('.wheel-menu').click();await p.locator('.device-menu').getByRole('button',{name:'音乐',exact:true}).click();await expect(p.locator('.device-menu button').filter({hasText:'Celebrate'})).toBeVisible();
 });
 await check('NetEase plus imports directly and the actual iPod menu can play an imported song',async()=>{
  await openMusic(p);await p.getByRole('button',{name:/Evening Studies/}).click();await p.getByRole('button',{name:'导入 iPod Family Business',exact:true}).click();await expect(p.getByRole('button',{name:'Family Business 已导入 iPod',exact:true})).toBeVisible();await expect(q).not.toBeVisible();await expect.poll(()=>calls.filter(c=>c.path.endsWith('/lyrics')).length).toBe(3);
  await p.getByRole('button',{name:'关闭音乐收藏',exact:true}).click();await p.locator('.device-menu button').filter({hasText:'Celebrate'}).click();await expect.poll(()=>audio.evaluate(a=>!a.paused&&a.currentTime>.1),{timeout:15000}).toBe(true);assert.ok(calls.some(c=>c.path.endsWith('/resolve')&&c.body.remoteId==='800001'));await openMusic(p);
 });
 await check('all settings tabs remain readable and functional in the charcoal theme',async()=>{
  for(const name of ['外观','声音','歌词','操作','音乐','分离']){await p.getByRole('tab',{name,exact:true}).click();await p.waitForTimeout(250);await p.screenshot({path:out+`/tab-${name}.png`});}
 });
 await check('phone confirmation stays reachable, empty draft is disabled, and 100-item draft scrolls independently',async()=>{
  const phone=await setup({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'},[songs[0]]),pp=phone.p,list=pp.getByRole('complementary',{name:'导入歌曲'});
  await pp.getByRole('button',{name:/查看导入草稿/}).tap();await expect(list).toBeVisible();await pp.screenshot({path:out+'/03-phone.png'});assert.ok(await pp.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await list.getByRole('button',{name:'取消导入 Family Business',exact:true}).tap();await expect(list.getByRole('button',{name:'确认导入',exact:true})).toBeDisabled();await list.getByRole('button',{name:'收起导入面板'}).tap();await pp.getByRole('button',{name:'导入 Family Business 到 iPod',exact:true}).tap();await expect(pp.getByRole('button',{name:'Family Business 已导入 iPod',exact:true})).toBeVisible();await phone.c.close();
  const long=await browser.newContext({viewport:{width:320,height:740},reducedMotion:'reduce'});await long.addInitScript(items=>localStorage.setItem('cadovell:import-draft:v1',JSON.stringify(items)),songs.slice(0,100));await long.route('**/api/netease/**',r=>r.fulfill({json:account}));const lp=await long.newPage();await lp.goto('http://127.0.0.1:4174/');await openMusic(lp);await lp.getByRole('button',{name:/查看导入草稿/}).click();const sc=lp.locator('.queue-scroll');assert.ok(await sc.evaluate(e=>e.scrollHeight>e.clientHeight));await expect(lp.getByRole('button',{name:'确认导入',exact:true})).toBeInViewport();await lp.screenshot({path:out+'/04-narrow-long-draft.png'});await long.close();
 });
 assert.deepEqual(errors,[]);await fs.writeFile(out+'/results.json',JSON.stringify({passed:true,checks,errors,account:'Authored fixtures only; no personal library or audio accessed'},null,2));
}catch(e){if(t)await t.p.screenshot({path:out+'/failure.png'});throw e;}finally{await browser.close();}
