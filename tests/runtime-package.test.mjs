import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createHash} from 'node:crypto'
import engine from '../shell/engines.cjs'
const part={name:'Cadovell-AI-win64-01.zip',size:3,sha256:createHash('sha256').update('abc').digest('hex')}
const manifest={packs:[part],expanded:20,tag:'v0.1.0-beta.13',repo:'example/Cadovell'}
function temp(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'cv-engine-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 return root
}
test('Offline mismatched content cannot replace an existing engine', async t=>{
 const library=temp(t),folder=temp(t),marker=path.join(library,'.local/tifa-bin')
 fs.mkdirSync(marker,{recursive:true});fs.writeFileSync(path.join(marker,'ffmpeg.exe'),'previous')
 fs.writeFileSync(path.join(folder,part.name),'bad')
 await assert.rejects(engine.install({manifest,library,folder}),/校验失败/)
 assert.equal(fs.readFileSync(path.join(marker,'ffmpeg.exe'),'utf8'),'previous')
})
test('No remote download without a configured release',async t=>{
 await assert.rejects(engine.install({manifest:{...manifest,repo:''},library:temp(t)}),/离线包/)
})
test('Online mode checks the exact asset URL and rejects a corrupt response before extraction',async t=>{
 const library=temp(t)
 let url
 const fetcher=async address=>{
 url=address
 return {ok:true,url,body:new Response('def').body}
 }
 await assert.rejects(engine.install({manifest,library,fetcher}),/校验失败/)
 assert.equal(url,'https://github.com/example/Cadovell/releases/download/v0.1.0-beta.13/'+part.name)
 assert.deepEqual(fs.readdirSync(path.join(library,'engine-downloads')),[])
})
test('Archive names may not leave the component cache',async t=>{
 await assert.rejects(engine.install({library:temp(t),manifest:{...manifest,packs:[{...part,name:'../bad.zip'}]}}),/清单无效/)
})

