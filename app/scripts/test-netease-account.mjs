import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {openNeteaseBrowser} from './netease-browser-login.mjs';
const out='design/qa/netease-web-login';await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true});
const checks=[],errors=[];const check=async(name,fn)=>{await fn();checks.push(name);console.log('PASS '+name);};
const song=i=>({id:`netease:${700000+i}`,provider:'netease',remoteId:String(700000+i),title:`Authored Song ${i+1}`,artist:'Cadovell QA',album:'Original Fixture',cover:'/assets/blue-hour.webp',durationHint:48});
const songs=Array.from({length:155},(_,i)=>song(i));
const lists=[{id:'101',name:'Blue Hour — QA',trackCount:155,importedCount:155,owned:true},{id:'102',name:'Quiet moments — QA',trackCount:0,importedCount:0,owned:true},{id:'103',name:'Saved selections — QA',trackCount:155,importedCount:155,owned:false}];
function state(loggedIn,login=null,stage='ready'){return {available:true,loggedIn,browserLogin:login,profile:loggedIn?{nickname:'Cadovell QA',avatar:null,vipType:11}:null,membership:loggedIn?{label:'VIP 账号 · 曲目权限由平台确认',vipType:11}:null,library:loggedIn?{playlists:lists,totalSongs:155,updatedAt:Date.now()}:null,sync:{stage,completed:stage==='syncing'?1:3,total:3,error:null}};}
async function mocked({width=1487,height=1058,touch=false,fail=false}={}){
  const context=await browser.newContext({viewport:{width,height},hasTouch:touch,isMobile:touch});const p=await context.newPage();p.on('pageerror',e=>errors.push(e.message));
  let loggedIn=false,login=null,polls=0,syncing=0,issued=0,focus=0,resolveCount=0,cancelled=0;
  await p.route('**/api/netease/**',async route=>{
    const req=route.request(),url=new URL(req.url());let data;
    if(url.pathname.endsWith('/status')){
      if(login?.stage==='waiting'&&++polls>=2){login={...login,stage:fail?'error':'authorized',message:fail?'无法打开网易云官网登录窗口，请重试。':null};if(!fail){loggedIn=true;syncing=1;}}
      data=state(loggedIn,login,syncing-->0?'syncing':'ready');
    }else if(url.pathname.endsWith('/browser')){issued++;login={id:'authored-browser-'+issued,stage:'waiting',expiresAt:Date.now()+600000};data=login;}
    else if(url.pathname.endsWith('/focus')){focus++;data=login;}
    else if(url.pathname.includes('/browser/')&&req.method()==='DELETE'){cancelled++;login={...login,stage:'cancelled'};data=login;}
    else if(url.pathname.endsWith('/logout')){loggedIn=false;login=null;data=state(false);}
    else if(url.pathname.endsWith('/sync')){syncing=1;data=state(true,login,'syncing');}
    else if(url.pathname.includes('/playlists/')){const id=url.pathname.split('/').at(-1),offset=Number(url.searchParams.get('offset'))||0;data={...lists.find(v=>v.id===id),songs:id==='102'?[]:songs.slice(offset,offset+100),offset,total:id==='102'?0:155};}
    else throw Error('Unexpected route '+url.pathname);
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
  });
  await p.route('**/api/music/cache/status',r=>r.fulfill({json:{available:false}}));
  await p.route('**/api/music/lyrics',r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({lyricsStatus:'instrumental',lyricsChecked:true})}));
  await p.route('**/api/music/resolve',r=>{resolveCount++;return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({status:'ready',src:'/audio/ambient-0.wav',message:'Authored QA recording',account:true})});});
  await p.goto('http://127.0.0.1:4174/');await p.getByRole('button',{name:'导入音乐与管理收藏',exact:true}).click();await expect(p.getByRole('button',{name:'直接登录网易云',exact:true})).toBeEnabled();
  return {p,context,login:async()=>{await p.getByRole('button',{name:'直接登录网易云',exact:true}).click();await expect(p.getByText('请在网易云官网选择手机号或网易邮箱登录')).toBeVisible();await expect(p.getByRole('button',{name:'退出网易云账号'})).toBeVisible({timeout:12000});await expect(p.getByText('3 个歌单 · 155 首歌曲')).toBeVisible({timeout:10000});},get resolveCount(){return resolveCount;},get issued(){return issued;},get focus(){return focus;},get cancelled(){return cancelled;}};
}
try{
  await check('real official website opens in an isolated browser with its own login panel; no account is fabricated',async()=>{
    let livePage,liveBrowser;const controller=new AbortController();
    const handle=await openNeteaseBrowser({signal:controller.signal,onSession:()=>{throw Error('No test login is authorized');},launch:async options=>{assert.equal(options.headless,false);liveBrowser=await chromium.launch({...options,headless:true});const newContext=liveBrowser.newContext.bind(liveBrowser);liveBrowser.newContext=async settings=>{const c=await newContext(settings);const newPage=c.newPage.bind(c);c.newPage=async()=>{livePage=await newPage();return livePage;};return c;};return liveBrowser;}});
    try{await expect(livePage.getByText('手机号登录/注册',{exact:true})).toBeVisible({timeout:15000});await expect(livePage.getByText('网易邮箱账号登录',{exact:true})).toBeVisible();assert.equal(new URL(livePage.url()).hostname,'music.163.com');await fs.writeFile(out+'/live-official.json',JSON.stringify({officialHost:'music.163.com',officialLoginPanel:true,qaHeadlessOnly:true,personalLoginVerified:false},null,2));}finally{await handle.close();}
  });
  const t=await mocked(),p=t.p;
  await check('new official login replaces custom QR and preserves current audio during automatic sync',async()=>{
    await p.screenshot({path:out+'/01-login.png',animations:'disabled'});assert.equal(await p.getByRole('button',{name:'扫码登录网易云',exact:true}).count(),0);
    await p.getByLabel('选择本地音乐文件',{exact:true}).setInputFiles('public/audio/ambient-0.wav');await expect.poll(()=>p.locator('main > audio').evaluate(a=>!a.paused&&a.currentTime>0),{timeout:15000}).toBe(true);await p.getByRole('button',{name:'导入音乐与管理收藏',exact:true}).click();const source=await p.locator('main > audio').getAttribute('src');
    await t.login();assert.equal(await p.locator('main > audio').getAttribute('src'),source);assert.equal(await p.locator('main > audio').evaluate(a=>a.paused),false);await p.screenshot({path:out+'/02-playlists-fixture.png'});
  });
  await check('all songs beyond 100 and empty playlists remain reachable',async()=>{
    await p.getByRole('button',{name:/Blue Hour — QA/}).click();await p.getByRole('button',{name:'下一页歌曲'}).click();await expect(p.getByRole('button',{name:'导入 Authored Song 101 到 iPod',exact:true})).toBeVisible();assert.equal(await p.getByRole('button',{name:/^导入 Authored Song/}).count(),55);await p.screenshot({path:out+'/03-songs-fixture.png'});
    await p.getByRole('button',{name:'全部歌单'}).click();await p.getByRole('button',{name:/Quiet moments — QA/}).click();await expect(p.getByText('歌单里还没有歌曲。')).toBeVisible();await p.getByRole('button',{name:'全部歌单'}).click();
  });
  await check('selected song imports and explicitly plays from iPod without persisting account cookies or the whole library',async()=>{
    await p.getByRole('button',{name:/Blue Hour — QA/}).click();await p.getByRole('button',{name:'下一页歌曲'}).click();await p.getByRole('button',{name:'导入 Authored Song 101 到 iPod',exact:true}).click();await expect(p.locator('dialog')).toBeVisible();const stored=await p.evaluate(()=>localStorage.getItem('pocket:remote-tracks'));assert.ok(!stored.includes('MUSIC_U'));assert.ok(stored.includes('700100'));assert.ok(!stored.includes('700099'));
    if(await p.getByRole('button',{name:'竖起播放器',exact:true}).count())await p.getByRole('button',{name:'竖起播放器',exact:true}).click();await p.locator('.wheel-menu').click();await p.locator('.device-menu').getByRole('button',{name:'音乐',exact:true}).click();await p.locator('.device-menu button').filter({hasText:'Authored Song 101'}).click();
    await expect.poll(()=>t.resolveCount).toBeGreaterThan(0);
    await expect(p.locator('main > audio')).toHaveAttribute('src','/audio/ambient-0.wav');
    await expect.poll(()=>p.locator('main > audio').evaluate(a=>a.currentTime),{timeout:15000}).toBeGreaterThan(.2);
  });
  await check('logout clears account and stops its active stream',async()=>{
    await p.getByRole('button',{name:'播放器设置',exact:true}).click();await p.getByRole('tab',{name:'音乐',exact:true}).click();await p.getByRole('button',{name:'退出网易云账号'}).click();await expect(p.getByRole('button',{name:'直接登录网易云',exact:true})).toBeVisible();assert.equal(await p.locator('main > audio').evaluate(a=>a.paused),true);assert.equal(await p.locator('main > audio').getAttribute('src'),null);
  });await t.context.close();
  await check('focus/cancel controls reuse the pending login rather than creating duplicate windows',async()=>{
    const t=await mocked();await t.p.getByRole('button',{name:'直接登录网易云',exact:true}).click();await expect(t.p.getByRole('button',{name:'返回网易云登录窗口'})).toBeVisible();await t.p.getByRole('button',{name:'返回网易云登录窗口'}).click();assert.equal(t.issued,1);assert.equal(t.focus,1);await t.p.getByRole('button',{name:'取消登录',exact:true}).click();await expect(t.p.getByText('已取消登录',{exact:true})).toBeVisible();assert.equal(t.cancelled,1);await t.context.close();
  });
  await check('320px touch layout fits and login/playlists remain usable',async()=>{
    const t=await mocked({width:320,height:740,touch:true});await t.login();await t.p.screenshot({path:out+'/04-phone-fixture.png'});assert.ok(await t.p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));const b=await t.p.locator('.netease-account').boundingBox();assert.ok(b.x>=0&&b.x+b.width<=320);await t.p.getByRole('button',{name:/Blue Hour — QA/}).tap();await expect(t.p.getByRole('button',{name:'导入 Authored Song 1 到 iPod',exact:true})).toBeVisible();await t.context.close();
  });
  await check('browser startup failure stays logged out and offers a retry',async()=>{
    const t=await mocked({fail:true});await t.p.getByRole('button',{name:'直接登录网易云',exact:true}).click();await expect(t.p.getByText('无法打开网易云官网登录窗口，请重试。')).toBeVisible({timeout:10000});await expect(t.p.getByRole('button',{name:'直接登录网易云',exact:true})).toBeEnabled();assert.equal(await t.p.getByRole('button',{name:'退出网易云账号'}).count(),0);await t.context.close();
  });
  await check('missing local service disables unavailable login with clear feedback',async()=>{
    const c=await browser.newContext();const p=await c.newPage();await p.route('**/api/netease/status',r=>r.fulfill({status:404,contentType:'text/html',body:'unavailable'}));await p.goto('http://127.0.0.1:4174/');await p.getByRole('button',{name:'导入音乐与管理收藏',exact:true}).click();await expect(p.getByText('网易云登录和歌单同步在电脑本机版使用。在线版可以通过分享链接或本地文件导入音乐。')).toBeVisible();await expect(p.getByRole('button',{name:'直接登录网易云',exact:true})).toHaveCount(0);await c.close();
  });
  assert.deepEqual(errors,[]);
}finally{await fs.writeFile(out+'/results.json',JSON.stringify({checks,errors,authenticatedTests:'Authored fixtures; personal official login requires user interaction'},null,2));await browser.close();}
