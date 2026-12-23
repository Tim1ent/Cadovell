import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createVocalSeparationApi} from '../scripts/vocal-separation-api.mjs';
import {nativeRuntime} from '../scripts/native-runtime.mjs';
const tick=()=>new Promise(r=>setTimeout(r,30));
async function setup({resolveRemote=async()=>({status:'preview',src:'https://invalid.example/preview'}),fetcher=async()=>{throw Error('no downloads');}}={}){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'musly-uvr-test-'));
  const runtimeFiles=Object.values(nativeRuntime(root)).map(file=>path.relative(root,file));
  for(const file of [...runtimeFiles,'scripts/uvr5-service.py','.local/uvr5-models/UVR_MDXNET_Main.onnx','.local/uvr5-runtime/ultimatevocalremovergui-master/separate.py']){await fs.mkdir(path.dirname(path.join(root,file)),{recursive:true});await fs.writeFile(path.join(root,file),'fixture');}
  const children=[];let downloads=0;
  const api=createVocalSeparationApi({root,resolveRemote,fetcher:(...args)=>{downloads++;return fetcher(...args);},spawnWorker:(_python,args,options)=>{
    assert.equal(options.windowsHide,true);
    const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.folder=args.at(-1);
    child.kill=()=>{child.killed=true;queueMicrotask(()=>child.emit('exit',1));};children.push(child);return child;
  }});
  const server=createServer((req,res)=>api(req,res,()=>{res.writeHead(404);res.end();}));await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base=`http://127.0.0.1:${server.address().port}/api/vocal-separation`;
  async function submit(useCache=true){const form=new FormData();form.append('audio',new Blob(['fixture']),'test.wav');form.append('useCache',String(useCache));return fetch(base+'/jobs',{method:'POST',body:form});}
  async function close(){api.close();await tick();await new Promise(r=>server.close(r));const target=path.resolve(root);assert.equal(path.dirname(target),path.resolve(os.tmpdir()));assert.ok(path.basename(target).startsWith('musly-uvr-test-'));await fs.rm(target,{recursive:true,force:true});}
  return {root,base,children,submit,close,get downloads(){return downloads;}};
}
test('UVR service rejects cross-origin access, arbitrary URLs and platform previews',async()=>{
  const t=await setup();try{
    assert.equal((await fetch(t.base+'/status')).status,200);
    assert.equal((await fetch(t.base+'/status',{headers:{origin:'https://other.example'}})).status,403);
    const remote=value=>fetch(t.base+'/jobs',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(value)});
    assert.equal((await remote({remote:{provider:'url',remoteId:'http://localhost/private'}})).status,400);
    assert.equal((await remote({remote:{provider:'netease',remoteId:'123'}})).status,422);
    assert.equal(t.downloads,0);assert.equal(t.children.length,0);
  }finally{await t.close();}
});
test('UVR automatically retries temporary resolution and follows a trusted audio redirect', async () => {
  let resolves = 0;
  const t = await setup({
    resolveRemote: async () => ++resolves === 1
      ? { status: 'restricted', retryable: true }
      : { status: 'ready', src: 'https://m10.music.126.net/first' },
    fetcher: async url => url.endsWith('/first')
      ? new Response(null, { status: 302, headers: { location: '/final.wav' } })
      : new Response('original audio', { headers: { 'content-type': 'audio/wav' } }),
  });
  try {
    const response = await fetch(t.base + '/jobs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ remote: { provider: 'netease', remoteId: '123' } }),
    });
    assert.equal(response.status, 202);
    await tick();
    assert.equal(resolves, 2);
    assert.equal(t.children.length, 1);
    assert.equal(await fs.readFile(path.join(t.children[0].folder, 'audio.bin'), 'utf8'), 'original audio');
  } finally { await t.close(); }
});

test('UVR service serializes jobs, bounds queue, cancels and cleans private input',async()=>{
  const t=await setup();try{
    const a=await(await t.submit(false)).json(),b=await(await t.submit()).json();await tick();
    assert.equal(JSON.parse(await fs.readFile(path.join(t.children[0].folder,'request.json'),'utf8')).useCache,false);
    assert.equal(t.children.length,1);assert.equal((await t.submit()).status,429);
    await fetch(t.base+'/jobs/'+a.id,{method:'DELETE'});await tick();
    assert.equal(t.children[0].killed,true);assert.equal(t.children.length,2);
    assert.equal(await fs.access(t.children[0].folder).then(()=>true).catch(()=>false),false);
    assert.equal((await(await fetch(t.base+'/jobs/'+a.id)).json()).stage,'cancelled');
    t.children[1].stdout.write(JSON.stringify({stage:'error',error:'Invalid audio'})+'\n');t.children[1].emit('exit',1);await tick();
    const failed=await(await fetch(t.base+'/jobs/'+b.id)).json();assert.equal(failed.error,'Invalid audio');assert.equal(failed.folder,undefined);
  }finally{await t.close();}
});
test('completed stems support seeking, suffix ranges, downloads and expired-result feedback',async()=>{
  const t=await setup();try{
    const a=await(await t.submit()).json();await tick();const key='a'.repeat(64),dir=path.join(t.root,'.local/uvr5-service/cache',key);
    await fs.mkdir(dir,{recursive:true});await fs.writeFile(path.join(dir,'vocals.wav'),'RIFF1234567890');
    t.children[0].stdout.write(JSON.stringify({stage:'ready',key,result:{duration:1,engine:'uvr5-mdx-main-v1'}})+'\n');t.children[0].emit('exit',0);await tick();
    const result=await(await fetch(t.base+'/jobs/'+a.id)).json();assert.equal(result.result.vocals,`/api/vocal-separation/jobs/${a.id}/vocals`);assert.equal(result.key,undefined);
    const url=t.base+'/jobs/'+a.id+'/vocals';const part=await fetch(url,{headers:{range:'bytes=4-7'}});assert.equal(part.status,206);assert.equal(await part.text(),'1234');
    const suffix=await fetch(url,{headers:{range:'bytes=-3'}});assert.equal(await suffix.text(),'890');
    assert.equal((await fetch(url,{headers:{range:'bytes=100-200'}})).status,416);
    const download=await fetch(url+'?download=1');assert.match(download.headers.get('content-disposition'),/attachment/);await download.arrayBuffer();
    assert.equal((await fetch(t.base+'/jobs/'+a.id+'/instrumental')).status,410);
  }finally{await t.close();}
});
