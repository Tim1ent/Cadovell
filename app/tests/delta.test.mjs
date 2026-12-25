import test from 'node:test'
import assert from 'node:assert/strict'
import updater from '../shell/updater.cjs'
import generator from '../release-tools/make-delta.cjs'
import {randomBytes} from 'node:crypto'
test('only the signed matching upgrade gets the smaller package',()=>{
 const from='0.1.0-beta.15'
 const full={version:'0.1.0-beta.16',size:9000,url:'https://github.com/Tim1ent/Cadovell/releases/download/v0.1.0-beta.16/Cadovell-Full-x64.exe',delta:{size:90,sha256:'3'.repeat(64),from}}
 const choice=updater.chooseUpdate(full,from)
 assert.equal(choice.size,90)
 assert.ok(choice.url.endsWith('/Cadovell-Delta-x64.exe'))
 assert.equal(updater.chooseUpdate(full,'0.1.0-beta.14'),full)
 assert.equal(updater.chooseUpdate(full,from,true),full)
 for(const change of [{size:0},{size:10000},{sha256:'bad'},{from:'0.1.0-beta.19'}]){
   const bad={...full,delta:{...full.delta,...change}}
   assert.equal(updater.chooseUpdate(bad,from),bad)
 }
})
test('insertion resynchronizes and reconstructs the exact archive',()=>{
 const base=randomBytes(2000000)
 const next=Buffer.concat([base.subarray(0,10350),Buffer.from('insert'),base.subarray(10453)])
 const diff=generator.diff(base,next),parts=[]
 let i=0
 while(i<diff.length){
   const offset=diff.readInt32LE(i);i+=4
   if(offset===-2)break
   const count=diff.readInt32LE(i);i+=4
   if(offset===-1){parts.push(diff.subarray(i,i+count));i+=count}
   else parts.push(base.subarray(offset,offset+count))
 }
 assert.ok(diff.length<200000)
 assert.deepEqual(Buffer.concat(parts),next)
})
