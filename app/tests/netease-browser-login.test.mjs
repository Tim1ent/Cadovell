import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {musicBrowserCookie,openNeteaseBrowser} from '../scripts/netease-browser-login.mjs';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
test('browser handoff reads only music-scoped session cookies and rejects other accounts/domains',()=>{
  const value=musicBrowserCookie([
    {name:'MUSIC_U',value:'music-session',domain:'.music.163.com'},
    {name:'__csrf',value:'csrf',domain:'music.163.com'},
    {name:'MUSIC_U',value:'unrelated',domain:'.163.com'},
    {name:'NTES_SESS',value:'netease-global',domain:'.music.163.com'},
    {name:'MUSIC_U',value:'bad',domain:'music.163.com.evil.example'},
    {name:'MUSIC_U',value:'bad; injected=x',domain:'music.163.com'},
  ]);assert.equal(value,'MUSIC_U=music-session; __csrf=csrf');
});
test('browser bridge opens direct sign-in and confirms the official session before handoff',async()=>{
  const browser=new EventEmitter(),page=new EventEmitter();let cookies=[],sessions=0,requests=0,closed=0;
  const actions=[];
  page.goto=async url=>assert.equal(url,'https://music.163.com/');
  page.getByRole=(role,{name})=>({click:async()=>actions.push([role,name])});
  page.getByText=text=>({click:async()=>actions.push(['text',text])});
  page.bringToFront=async()=>{};
  const context={newPage:async()=>page,cookies:async url=>{assert.equal(url,'https://music.163.com/');return cookies;},request:{get:async url=>{requests++;assert.equal(url,'https://music.163.com/api/w/nuser/account/get');return {ok:()=>true,json:async()=>({code:200,profile:{userId:42}})};}}};
  browser.newContext=async options=>{assert.deepEqual(options,{viewport:null});return context;};browser.close=async()=>{closed++;browser.emit('disconnected');};
  const handle=await openNeteaseBrowser({launch:async options=>{assert.equal(options.headless,false);assert.equal(options.channel,'msedge');return browser;},intervalMs:5,onSession:async value=>{sessions++;assert.equal(value.profile.userId,42);assert.equal(value.cookie,'MUSIC_U=authored-session');}});
  assert.deepEqual(actions,[['link','登录'],['text','选择其他登录模式']]);
  await sleep(15);assert.equal(requests,0);assert.equal(sessions,0);
  cookies=[{name:'MUSIC_U',value:'authored-session',domain:'.music.163.com'}];await sleep(30);assert.equal(requests,1);assert.equal(sessions,1);assert.equal(closed,1);await handle.close();assert.equal(closed,1);
});
test('cancellation while opening a browser disposes the late window and cannot report login',async()=>{
  let release,closed=0,sessions=0;const deferred=new Promise(r=>release=r);const controller=new AbortController();
  const opening=openNeteaseBrowser({signal:controller.signal,launch:()=>deferred,onSession:()=>sessions++});controller.abort();release({close:async()=>closed++});
  await assert.rejects(opening,{name:'AbortError'});assert.equal(closed,1);assert.equal(sessions,0);
});
