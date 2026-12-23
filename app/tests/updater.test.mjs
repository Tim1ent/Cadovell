import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {EventEmitter} from 'node:events'
import {generateKeyPairSync,sign,constants,createHash} from 'node:crypto'
import updater from '../shell/updater.cjs'
const {newer,source,verify,discover,download,install}=updater
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048})
const envelope=data=>{
 const payload=JSON.stringify(data)
 return {payload,signature:sign('sha256',Buffer.from(payload),{key:privateKey,padding:constants.RSA_PKCS1_PSS_PADDING,saltLength:32}).toString('base64')}
}
const version='0.1.0-beta.15',repo='local/Cadovell',bytes=Buffer.from('fixture for update')
const item={version,product:'com.cadovell.player',platform:'win32-x64',size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}
const release={tag_name:'v'+version,prerelease:true,assets:['cadovell-update.json','Cadovell-Full-x64.exe'].map(name=>({name,state:'uploaded'}))}
const fake=async url=>url.startsWith('https://api.github.com/')?Response.json([release,{...release,draft:true,tag_name:'v9.0.0'},{...release,assets:[],tag_name:'v10.0.0'}]):Response.json(envelope(item))
test('stable and beta ordering, invalid tags and downgrades',()=>{
 assert(newer(version,'0.1.0-beta.9'));assert(newer('0.1.0',version))
 for(const v of ['0.0.9','0.1.0-beta.3',version,'0.1.0-beta.15/other'])assert(!newer(v,version))
 assert(!newer('0.2.0-beta.1','0.1.0'))
})
test('source file requires trusted signature and GitHub repository path',()=>{
 const data={product:item.product,type:'github-releases',repo}
 assert.equal(source(envelope(data),publicKey),repo)
 assert.throws(()=>source(envelope(data)))
 assert.throws(()=>source(envelope({...data,repo:'https://example.com'}),publicKey))
})
test('ignore drafts and missing assets, fixed destination, no redundant install',async()=>{
 const next=await discover(repo,'0.1.0-beta.14',fake,publicKey)
 assert.equal(next.url,'https://github.com/local/Cadovell/releases/download/v'+version+'/Cadovell-Full-x64.exe')
 assert.equal(await discover(repo,version,fake,publicKey),null)
 await assert.rejects(discover('','0.1.0',fake))
 await assert.rejects(discover(repo,'0.1.0-beta.14',async()=>new Response('',{status:403})))
})
test('reject tampered, cross-platform or mismatched update',()=>{
 const env=envelope(item)
 assert.throws(()=>verify({...env,payload:env.payload+' '},version,publicKey))
 assert.throws(()=>verify(env,'0.2.0',publicKey))
 for(const issue of [{size:0},{size:2**31},{platform:'linux'},{product:'other'},{sha256:'bad'}])
  assert.throws(()=>verify(envelope({...item,...issue}),version,publicKey))
})
test('stream, verify, reuse, check again before relaunch and clean failed transfers',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'cadovell-update-test-'))
 t.after(()=>fs.rm(dir,{recursive:true,force:true}))
 for(const bad of [Buffer.alloc(2),Buffer.alloc(item.size+1),Buffer.alloc(item.size)]){
  await assert.rejects(download(dir,item,()=>{},async()=>new Response(bad)))
  assert.deepEqual(await fs.readdir(dir),[])
 }
 let percent
 const file=await download(dir,item,n=>percent=n,async()=>new Response(bytes))
 assert.equal(percent,100)
 assert.equal(await download(dir,item,()=>{},()=>assert.fail('duplicate download')),file)
 let args
 await install(file,item,(p,a)=>{assert.equal(p,file);args=a;const e=new EventEmitter();e.unref=()=>{};queueMicrotask(()=>e.emit('spawn'));return e})
 assert.deepEqual(args,['/S','--updated','--force-run','/currentuser'])
 await fs.writeFile(file,Buffer.alloc(item.size))
 await assert.rejects(install(file,item,()=>assert.fail('tampered file launched')),/校验失败/)
})
