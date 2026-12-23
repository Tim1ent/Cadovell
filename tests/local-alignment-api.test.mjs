import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {EventEmitter} from 'node:events';
import {PassThrough,Writable} from 'node:stream';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createLocalAlignmentApi} from '../scripts/local-alignment-api.mjs';
import {nativeRuntime} from '../scripts/native-runtime.mjs';
const words=[{text:'silver',time:0,breakBefore:true},{text:'paper',time:0}];
async function setup({
 resolveRemote=async()=>({status:'preview',src:'https://invalid.example/preview'}),
 fetcher=async()=>{throw Error('must not download');},
}={}){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pocket-tifa-test-'));
 const runtimeFiles=Object.values(nativeRuntime(root)).map(file=>path.relative(root,file));
 for(const file of [...runtimeFiles,'scripts/tifa-service.py','.local/lyric2ttml-src/models/tifa/model.pt']){await fs.mkdir(path.dirname(path.join(root,file)),{recursive:true});await fs.writeFile(path.join(root,file),'test fixture');}
 const children=[],commands=[];let downloads=0;
 const api=createLocalAlignmentApi({root,idleMs:10000,resolveRemote,fetcher:(...args)=>{downloads++;return fetcher(...args);},spawnWorker:()=>{
  const p=new EventEmitter();p.stdout=new PassThrough();p.stderr=new PassThrough();p.stdin=new Writable({write(chunk,_enc,cb){commands.push(JSON.parse(chunk.toString()));cb();}});p.kill=()=>{p.killed=true;queueMicrotask(()=>p.emit('exit',0));};children.push(p);return p;
 }});
 const server=createServer((req,res)=>api(req,res,()=>{res.writeHead(404);res.end();}));await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base=`http://127.0.0.1:${server.address().port}`;
 const submit=async(useCache=true)=>{const form=new FormData();form.append('audio',new Blob([new Uint8Array([1,2,3])]),'original.wav');form.append('reference',JSON.stringify({words,useCache}));return (await fetch(base+'/api/local-alignment/jobs',{method:'POST',body:form})).json();};
 const submitRemote=body=>fetch(base+'/api/local-alignment/jobs',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 const close=async()=>{api.close();await new Promise(r=>server.close(r));const target=path.resolve(root);assert.equal(path.dirname(target),path.resolve(os.tmpdir()));assert.ok(path.basename(target).startsWith('pocket-tifa-test-'));await fs.rm(target,{recursive:true,force:true});};
 return {root,base,children,commands,submit,submitRemote,close,get downloads(){return downloads;}};
}
const tick=()=>new Promise(r=>setTimeout(r,20));
test('local API serializes native jobs, reuses its worker and cancels without losing the queue',async()=>{
 const t=await setup();try{
  const a=await t.submit(false),b=await t.submit();await tick();assert.equal(t.children.length,1);assert.equal(t.commands.length,1);
  assert.equal(JSON.parse(await fs.readFile(path.join(t.commands[0].folder,'request.json'),'utf8')).useCache,false);
  t.children[0].stdout.write(JSON.stringify({id:a.id,stage:'ready',result:{method:'tifa-native-v1',words:[{text:'silver',time:.2,end:.3}]}})+'\n');await tick();
  assert.equal(t.commands.length,2);assert.equal(t.children.length,1);
  const c=await t.submit();await fetch(t.base+'/api/local-alignment/jobs/'+b.id,{method:'DELETE'});await tick();
  assert.equal(t.children[0].killed,true);assert.equal(t.children.length,2);assert.equal(t.commands.at(-1).id,c.id);
  const cancelled=await(await fetch(t.base+'/api/local-alignment/jobs/'+b.id)).json();assert.equal(cancelled.stage,'cancelled');
  t.children[1].stdout.write(JSON.stringify({id:c.id,stage:'ready',result:{method:'tifa-native-v1',words}})+'\n');await tick();
  const ready=await(await fetch(t.base+'/api/local-alignment/jobs/'+c.id)).json();assert.equal(ready.stage,'ready');assert.equal(ready.folder,undefined);
 }finally{await t.close();}
});
test('audio service refuses cross-origin access, arbitrary remote URLs and platform previews',async()=>{
 const t=await setup();try{
  const foreign=await fetch(t.base+'/api/local-alignment/status',{headers:{Origin:'https://foreign.example'}});assert.equal(foreign.status,403);
  const bad=await t.submitRemote({remote:{provider:'url',remoteId:'http://localhost/private'},words});assert.equal(bad.status,400);
  const preview=await t.submitRemote({remote:{provider:'netease',remoteId:'710'},words});assert.equal(preview.status,422);assert.equal(t.downloads,0);assert.equal(t.children.length,0);
  const status=await(await fetch(t.base+'/api/local-alignment/status')).json();assert.equal(status.available,true);
 }finally{await t.close();}
});
test('the complete platform audio reaches the worker through trusted redirects', async () => {
 const src = 'https://music.163.com/audio/first';
 const cdn = 'https://m10.music.126.net/audio/fixture.wav';
 const bytes = new Uint8Array([1, 2, 3]);
 const requested = [];
 const t = await setup({
  resolveRemote: async () => ({ status: 'ready', src }),
  fetcher: async (url, options) => {
   assert.equal(options.redirect, 'manual');
   requested.push(url);
   if (url === src) return new Response(null, { status: 302, headers: { location: cdn } });
   return new Response(bytes, { headers: { 'content-type': 'audio/wav' } });
  },
 });
 try {
  const reply = await t.submitRemote({ remote: { provider: 'netease', remoteId: '710' }, words });
  assert.equal(reply.status, 202);
  await tick();
  assert.deepEqual(requested, [src, cdn]);
  assert.deepEqual(await fs.readFile(path.join(t.commands[0].folder, 'audio.bin')), Buffer.from(bytes));
  const request = JSON.parse(await fs.readFile(path.join(t.commands[0].folder, 'request.json'), 'utf8'));
  assert.deepEqual(request.words.map(w => [w.text, w.time]), words.map(w => [w.text, w.time]));
 } finally { await t.close(); }
});
test('unsupported redirects, partial audio and invalid lyric anchors get distinct responses', async () => {
 const src = 'https://m10.music.126.net/audio/fixture.wav';
 const remote = { provider: 'netease', remoteId: '710' };
 let response = () => new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/private' } });
 const t = await setup({ resolveRemote: async () => ({ status: 'ready', src }), fetcher: async () => response() });
 try {
  const untimed = await t.submitRemote({ remote, words: [{ text: 'silver' }] });
  assert.equal(untimed.status, 422);
  assert.match((await untimed.json()).error, /缺少逐行时间/);
  assert.equal(t.downloads, 0);
  const blocked = await t.submitRemote({ remote, words });
  assert.equal(blocked.status, 422);
  assert.match((await blocked.json()).error, /音频地址/);
  assert.equal(t.downloads, 1);

  response = () => new Response('partial', { status: 206 });
  const partial = await t.submitRemote({ remote, words });
  assert.equal(partial.status, 422);
  assert.match((await partial.json()).error, /部分音频/);

  response = () => new Response('expired', { status: 403 });
  const expired = await t.submitRemote({ remote, words });
  assert.equal(expired.status, 502);
  assert.equal((await expired.json()).retryable, true);
  assert.equal(t.children.length, 0);
 } finally { await t.close(); }
});
test('an idle native worker reloads edited service code before accepting a retry',async()=>{
 const t=await setup();try{
  const a=await t.submit();await tick();t.children[0].stdout.write(JSON.stringify({id:a.id,stage:'ready',result:{method:'tifa-native-v1',words}})+'\n');await tick();
  const script=path.join(t.root,'scripts/tifa-service.py');const stamp=new Date(Date.now()+2000);await fs.utimes(script,stamp,stamp);
  const b=await t.submit();await tick();assert.equal(t.children.length,2);assert.equal(t.children[0].killed,true);assert.equal(t.commands.at(-1).id,b.id);
 }finally{await t.close();}
});
