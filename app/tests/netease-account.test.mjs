import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createNeteaseAccountApi} from '../scripts/netease-account-api.mjs';
const secret='fixture-user-secret';
const song=id=>({id,name:`Authored track ${id}`,ar:[{name:'Musly QA'}],al:{name:'Authored recording',picUrl:'https://p1.music.126.net/qa.jpg'},dt:12000});
const pause=()=>new Promise(r=>setTimeout(r,20));
async function setup(options={}) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'musly-netease-test-'));let clock=200000,expired=false;
  const calls=[];
  const adapter={close(){},async call(action,params){
    calls.push({action,params});
    if(options.override){const result=await options.override(action,params);if(result)return result;}
    const body=action==='login_qr_key'?{data:{unikey:'fixture-key'}}:
      action==='login_qr_create'?{data:{qrimg:'data:image/png;base64,fixture'}}:
      action==='login_qr_check'?{code:803}:
      action==='login_status'?{data:{code:200,profile:expired?null:{userId:42,nickname:'Authored account',vipType:11,avatarUrl:'https://p1.music.126.net/qa.jpg'}}}:
      action==='user_playlist'?{code:200,playlist:[{id:10,name:'Authored playlist',creator:{userId:42},trackCount:305}],more:false}:
      action==='playlist_detail'?{code:200,playlist:{trackIds:Array.from({length:305},(_,i)=>({id:1000+i})),tracks:[song(1000)]}}:
      action==='song_detail'?{code:200,songs:params.ids.split(',').map(Number).reverse().map(song)}:
      action==='playback'?{code:200,data:[{id:Number(params.id),code:200,url:'https://m1.music.126.net/qa.mp3',freeTrialInfo:null}]}:null;
    return {body,cookie:action==='login_qr_check'?[`MUSIC_U=${secret}; Path=/; HttpOnly`,'__csrf=fixture; Path=/']:[]};
  }};
  const create=()=>createNeteaseAccountApi({root,adapter,now:()=>clock,...(options.openBrowser?{openBrowser:options.openBrowser}:{}),...(options.browserTimeoutMs?{browserTimeoutMs:options.browserTimeoutMs}:{})});
  let api=create();
  const server=createServer((req,res)=>api(req,res,()=>{res.writeHead(418);res.end('guest');}));await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base=`http://127.0.0.1:${server.address().port}`;
  const get=route=>fetch(base+'/api/netease/'+route);
  const post=(route,body={})=>fetch(base+'/api/netease/'+route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  async function login(){const qr=await(await post('qr')).json();assert.ok(qr.id);assert.equal((await(await post('qr/check',{id:qr.id})).json()).stage,'authorized');return qr;}
  async function settled(){let status;for(let i=0;i<150;i++){status=await(await get('status')).json();if(status.sync.stage!=='syncing')return status;await pause();}throw Error('sync timeout');}
  async function close(){api.close();server.closeAllConnections();await new Promise(r=>server.close(r));const target=path.resolve(root);assert.equal(path.dirname(target),path.resolve(os.tmpdir()));assert.ok(path.basename(target).startsWith('musly-netease-test-'));await fs.rm(target,{recursive:true,force:true});}
  return {root,base,get,post,login,settled,close,calls,expire(){expired=true;clock+=61000;},advance(){clock+=61000;},restart(){api.close();api=create();},resolve:(...args)=>api.resolve(...args)};
}
test('account endpoints reject cross-origin/Host access, large requests and arbitrary actions',async()=>{
  const t=await setup();try{
    assert.equal((await fetch(t.base+'/api/netease/status',{headers:{origin:'https://evil.example'}})).status,403);
    const hostile=await new Promise((resolve,reject)=>{const req=request(t.base+'/api/netease/status',{headers:{host:'evil.example'}},res=>{res.resume();resolve(res.statusCode);});req.on('error',reject);req.end();});
    assert.equal(hostile,403);
    assert.equal((await t.post('qr',{padding:'a'.repeat(5000)})).status,413);
    assert.equal((await t.post('anything')).status,401);assert.equal(t.calls.length,0);
    assert.equal((await t.get('playlists/10')).status,401);
  }finally{await t.close();}
});
test('QR login keeps credentials server-side; sync paginates tracks in original order and survives restart',async()=>{
  const t=await setup();try{
    await t.login();const status=await t.settled();
    assert.equal(status.loggedIn,true);assert.equal(status.library.totalSongs,305);assert.equal(status.library.playlists.length,1);
    assert.equal(t.calls.filter(c=>c.action==='song_detail').length,2);
    const playlist=await(await t.get('playlists/10?offset=100')).json();assert.equal(playlist.songs.length,100);assert.equal(playlist.songs[0].remoteId,'1100');assert.equal(playlist.songs.at(-1).remoteId,'1199');
    assert.equal(JSON.stringify({status,playlist}).includes(secret),false);assert.equal(JSON.stringify(status).includes('cookie'),false);
    assert.equal((await fs.readFile(path.join(t.root,'.local/netease-account/session.enc'))).includes(secret),false);
    t.restart();const restored=await(await t.get('status')).json();assert.equal(restored.loggedIn,true);assert.equal(restored.library.totalSongs,305);
    await t.post('logout');assert.equal((await(await t.get('status')).json()).loggedIn,false);
    assert.equal(await fs.stat(path.join(t.root,'.local/netease-account/session.enc')).then(()=>true,()=>false),false);
    assert.equal(await fs.stat(path.join(t.root,'.local/netease-account/library.json')).then(()=>true,()=>false),false);
  }finally{await t.close();}
});
test('song resolution uses current account and preserves preview/restricted responses without source replacement',async()=>{
  let mode='ready';const t=await setup({override:async(action,params)=>action==='playback'?{body:{code:200,data:[{id:Number(params.id),code:mode==='restricted'?-110:200,url:mode==='restricted'?null:'https://m1.music.126.net/fixture.mp3',freeTrialInfo:mode==='preview'?{start:0,end:30}:null}]}}:null});
  try{await t.login();await t.settled();
    const resolve=()=>t.resolve({provider:'netease',remoteId:'1000'});
    assert.equal((await resolve()).status,'ready');assert.match(t.calls.find(c=>c.action==='playback').params.cookie,/MUSIC_U=/);
    mode='preview';assert.equal((await resolve()).status,'preview');mode='restricted';assert.equal((await resolve()).status,'restricted');
    assert.equal((await fetch(t.base+'/api/music/resolve',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({provider:'url',remoteId:'https://evil.example'})})).status,502);
    t.expire();const expired=await(await t.get('status')).json();assert.equal(expired.loggedIn,false);assert.match(expired.error,/过期/);
  }finally{await t.close();}
});
test('web playback distinguishes provider denials from incomplete playback information', async () => {
  let body;
  const t = await setup({
    override: async action => action === 'playback' ? {body} : null,
  });
  try {
    await t.login();
    const resolve = () => t.resolve({provider:'netease', remoteId:'1000'});
    body = {code:401};
    const authorization = await resolve();
    assert.equal(authorization.status, 'restricted');
    assert.equal(authorization.retryable, false);
    assert.match(authorization.message, /重新登录/);
    body = {code:403};
    assert.equal((await resolve()).retryable, false);
    body = {code:200, data:[]};
    await assert.rejects(resolve, /播放信息/);
    body = {code:200, data:[{id:1000, code:200, url:null}]};
    await assert.rejects(resolve, /可用音源/);
  } finally { await t.close(); }
});
test('sync retains last complete library on failure and reports inaccessible playlists honestly',async()=>{
  let fail=false;const t=await setup({override:async(action)=>{
    if(fail&&action==='playlist_detail')throw Error(secret);
  }});try{await t.login();await t.settled();fail=true;
    await t.post('sync');const state=await t.settled();assert.equal(state.sync.stage,'partial');assert.equal(state.library.totalSongs,305);assert.equal(state.library.playlists[0].stale,true);assert.equal(JSON.stringify(state).includes(secret),false);
  }finally{await t.close();}
});
test('logout during an in-flight playlist request cannot restore private library/session',async()=>{
  let release;const blocked=new Promise(r=>release=r);let started=false;
  const t=await setup({override:async(action)=>{if(action==='playlist_detail'){started=true;await blocked;}}});
  try{await t.login();while(!started)await pause();await t.post('logout');release();await pause();
    const status=await(await t.get('status')).json();assert.equal(status.loggedIn,false);assert.equal(status.library,null);
    assert.equal(await fs.stat(path.join(t.root,'.local/netease-account/library.json')).then(()=>true,()=>false),false);
  }finally{release();await t.close();}
});
test('QR requests deduplicate and older QR results cannot log in after logout',async()=>{
  let release;const blocked=new Promise(r=>release=r);let started=false;
  const t=await setup({override:async(action)=>{if(action==='login_qr_check'){started=true;await blocked;}}});
  try{const [a,b]=await Promise.all([t.post('qr'),t.post('qr')]);const qa=await a.json(),qb=await b.json();assert.equal(qa.id,qb.id);assert.equal(t.calls.filter(c=>c.action==='login_qr_key').length,1);
    const checking=t.post('qr/check',{id:qa.id});while(!started)await pause();await t.post('logout');release();assert.equal((await(await checking).json()).stage,'expired');assert.equal((await(await t.get('status')).json()).loggedIn,false);
  }finally{release();await t.close();}
});
test('playlist directory fetches every page and concurrent sync requests reuse one job',async()=>{
  let release;const blocked=new Promise(r=>release=r);let pages=0;
  const t=await setup({override:async(action,params)=>{
    if(action==='user_playlist'){pages++;if(!params.offset)await blocked;return {body:{code:200,playlist:Array.from({length:params.offset?2:100},(_,i)=>({id:2000+params.offset+i,name:`Authored list ${params.offset+i}`,creator:{userId:42}})),more:!params.offset}};}
    if(action==='playlist_detail')return {body:{code:200,playlist:{trackIds:[],tracks:[]}}};
  }});
  try{await t.login();await Promise.all([t.post('sync'),t.post('sync')]);assert.equal(pages,1);release();const status=await t.settled();assert.equal(status.library.playlists.length,102);assert.equal(pages,2);assert.equal(status.library.playlists.at(-1).id,'2101');}
  finally{release();await t.close();}
});
test('temporary account verification failures keep the saved session for a later retry',async()=>{
  let fail=false;const t=await setup({override:async action=>{if(fail&&action==='login_status')throw Error(secret);}});
  try{await t.login();await t.settled();t.advance();fail=true;const response=await t.get('status');assert.equal(response.status,502);assert.equal((await response.text()).includes(secret),false);fail=false;assert.equal((await(await t.get('status')).json()).loggedIn,true);}
  finally{await t.close();}
});
test('web QR preserves provider-issued session cookies through creation, polling and authorization',async()=>{
  let polls=0;
  const t=await setup({override:async(action,params)=>{
    if(action==='login_qr_key')return {body:{data:{unikey:'session-key'}},cookie:['sDeviceId=provider-device; Path=/','NMTID=provider-session; Path=/']};
    if(action==='login_qr_create'){assert.equal(params.platform,'web');assert.match(params.cookie,/sDeviceId=provider-device/);assert.match(params.cookie,/NMTID=provider-session/);}
    if(action==='login_qr_check'){
      polls++;assert.match(params.cookie,/sDeviceId=provider-device/);
      if(polls===1)return {body:{code:801},cookie:['NMTID=updated-session; Path=/']};
      assert.match(params.cookie,/NMTID=updated-session/);
    }
    if(action==='login_status')assert.match(params.cookie,/sDeviceId=provider-device/);
  }});
  try{const qr=await(await t.post('qr')).json();const waiting=await(await t.post('qr/check',{id:qr.id})).json();assert.equal(waiting.stage,'waiting');t.advance();const ready=await(await t.post('qr/check',{id:qr.id})).json();assert.equal(ready.stage,'authorized');assert.equal(JSON.stringify({qr,waiting,ready}).includes('provider-device'),false);await t.settled();}
  finally{await t.close();}
});
test('provider environment rejection stops polling and is not mislabeled as QR expiration',async()=>{
  let polls=0;const t=await setup({override:async action=>{
    if(action==='login_qr_check'){polls++;const error=Error(secret);error.code='NETEASE_LOGIN_BLOCKED';throw error;}
  }});
  try{const qr=await(await t.post('qr')).json();const blocked=await(await t.post('qr/check',{id:qr.id})).json();assert.equal(blocked.stage,'blocked');assert.match(blocked.message,/环境/);assert.equal(JSON.stringify(blocked).includes(secret),false);t.advance();assert.equal((await(await t.post('qr/check',{id:qr.id})).json()).stage,'blocked');assert.equal(polls,1);assert.equal((await(await t.get('status')).json()).loggedIn,false);}
  finally{await t.close();}
});
test('official browser login reuses its window and automatically saves/syncs only the verified session',async()=>{
  const windows=[];let focused=0;
  const t=await setup({openBrowser:async options=>{windows.push(options);options.onState('waiting');return {close:async()=>{},focus:async()=>{focused++;}};}});
  try{
    const first=await(await t.post('browser')).json();await pause();const again=await(await t.post('browser')).json();assert.equal(first.id,again.id);assert.equal(windows.length,1);assert.equal(focused,1);
    assert.equal((await(await t.get('status')).json()).loggedIn,false);
    await windows[0].onSession({cookie:`MUSIC_U=${secret}; __csrf=fixture`,profile:{userId:42,nickname:'Official QA',vipType:11}});
    const state=await t.settled();assert.equal(state.loggedIn,true);assert.equal(state.browserLogin.stage,'authorized');assert.equal(state.library.totalSongs,305);assert.equal(JSON.stringify(state).includes(secret),false);
    t.restart();assert.equal((await(await t.get('status')).json()).loggedIn,true);
  }finally{await t.close();}
});
test('closing or cancelling an official login rejects late sessions without clearing a newer login',async()=>{
  const windows=[];let closes=0;
  const t=await setup({openBrowser:async options=>{windows.push(options);options.onState('waiting');return {close:async()=>{closes++;},focus:async()=>{}};}});
  try{
    const a=await(await t.post('browser')).json();await pause();await fetch(t.base+'/api/netease/browser/'+a.id,{method:'DELETE'});assert.equal(windows[0].signal.aborted,true);assert.ok(closes>0);
    await t.post('browser');await pause();
    await windows[0].onSession({cookie:`MUSIC_U=old-${secret}`,profile:{userId:99,nickname:'Old'}});
    assert.equal((await(await t.get('status')).json()).loggedIn,false);
    await windows[1].onSession({cookie:`MUSIC_U=${secret}`,profile:{userId:42,nickname:'Official QA'}});await t.settled();
    await windows[0].onSession({cookie:`MUSIC_U=old-${secret}`,profile:{userId:99,nickname:'Old'}});
    t.restart();assert.equal((await(await t.get('status')).json()).loggedIn,true);
  }finally{await t.close();}
});
test('browser startup errors and timeouts report a terminal state and never create an account',async()=>{
  const failed=await setup({openBrowser:async()=>{throw Error(secret);}});
  try{await failed.post('browser');await pause();const status=await(await failed.get('status')).json();assert.equal(status.loggedIn,false);assert.equal(status.browserLogin.stage,'error');assert.equal(JSON.stringify(status).includes(secret),false);}finally{await failed.close();}
  let window;
  const timed=await setup({browserTimeoutMs:30,openBrowser:async options=>{window=options;return {close:async()=>{},focus:async()=>{}};}});
  try{await timed.post('browser');await new Promise(r=>setTimeout(r,60));const status=await(await timed.get('status')).json();assert.equal(status.browserLogin.stage,'expired');assert.equal(window.signal.aborted,true);assert.equal(status.loggedIn,false);}finally{await timed.close();}
});
