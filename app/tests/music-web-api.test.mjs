import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {createMusicWebApi} from '../scripts/music-web-api.mjs';
import {onSite,sites} from '../scripts/music-web-player.mjs';

async function fixture(t) {
  let opened=0,closed=0;
  let captures=0;
  const api=createMusicWebApi({captureCode:async()=>`data:image/png;base64,fixture${++captures}`,launch:async()=>{
    opened++;
    return {
      newContext:async()=>{
        const context={
          close:async()=>{},
          newPage:async()=>({
            url:()=>sites.netease.home, isClosed:()=>false, goto:async()=>{}, once:()=>{},
            context:()=>context,
            locator:()=>({first:()=>({isVisible:async()=>false,click:async()=>{}})}),
          }),
        };
        return context;
      },
      close:async()=>{closed++;},
    };
  }});
  const server=createServer(api);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await api.close();server.close();});
  const origin='http://127.0.0.1:'+server.address().port;
  const client=randomUUID();
  async function request(action,body={},headers={}) {
    const result=await fetch(origin+'/api/web-music',{
      method:'POST',headers:{origin,'Content-Type':'application/json',...headers},
      body:JSON.stringify({provider:'netease',action,client,...body}),
    });
    return {status:result.status,...await result.json()};
  }
  return {request,counts:()=>[opened,closed]};
}

test('web music rejects foreign origins, non-JSON, oversized requests and unlisted providers before browser launch',async t=>{
  const {request,counts}=await fixture(t);
  assert.equal((await request('login',{}, {origin:'https://example.com'})).status,403);
  assert.equal((await request('login',{}, {'Content-Type':'text/plain'})).status,403);
  assert.equal((await request('login',{id:'x'.repeat(5000)})).status,413);
  assert.equal((await request('login',{provider:'__proto__'})).status,400);
  assert.equal((await request('login',{client:'invalid'})).status,400);
  assert.deepEqual(counts(),[0,0]);
});

test('web music isolates tabs, waits for confirmation and closes only the requesting browser',async t=>{
  const {request,counts}=await fixture(t);
  assert.equal((await request('login')).phase,'waiting');
  assert.equal((await request('login')).phase,'waiting');
  assert.equal((await request('status',{client:randomUUID()})).phase,'closed');
  assert.equal((await request('status',{provider:'qq'})).phase,'closed');
  assert.equal((await request('play',{id:'287398'})).status,400);
  assert.deepEqual(counts(),[1,0]);
  assert.equal((await request('disconnect')).phase,'closed');
  assert.equal((await request('status')).phase,'closed');
  assert.deepEqual(counts(),[1,1]);
});

test('music windows accept only the expected platform origin',()=>{
  const page=url=>({url:()=>url,isClosed:()=>false});
  for(const [provider,site] of Object.entries(sites)){
    assert.equal(onSite(page(site.home),provider),true);
    assert.equal(onSite(page(new URL(site.home).origin+'.example.com'),provider),false);
    assert.equal(onSite(page('about:blank'),provider),false);
  }
});

test('web music returns an in-app QR only on request and can refresh it',async t=>{
  const {request,counts}=await fixture(t);
  assert.equal((await request('login',{mode:'invalid'})).status,400);
  assert.deepEqual(counts(),[0,0]);
  const result=await request('login');
  assert.equal(result.phase,'waiting');
  assert.match(result.qr,/^data:image\/png;base64,/);
  assert.equal((await request('status')).qr,undefined);
  assert.notEqual((await request('refresh-qr')).qr,result.qr);
});
