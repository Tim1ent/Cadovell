import test from 'node:test'
import assert from 'node:assert/strict'
import {authorizeUrl,playlistSongs,accountApi} from '../src/mobile-library.js'

test('mobile authorization only accepts expected HTTPS hosts',()=>{
 assert.equal(authorizeUrl('netease','https://music.163.com/st/platform/oauth/authorize'),'https://music.163.com/st/platform/oauth/authorize')
 for(const url of ['https://music.163.com.invalid/','http://music.163.com/','https://foo@music.163.com/','javascript:alert(1)'])assert.throws(()=>authorizeUrl('netease',url))
})
test('first 20 favorites span pages without duplicates',async()=>{
 const offsets=[]
 const result=await playlistSongs(async route=>{
  const offset=Number(route.split('=')[1]);offsets.push(offset)
  return {total:50,pageSize:10,songs:Array.from({length:10},(_,i)=>({remoteId:String(offset+i||1)}))}
 },'likes',20)
 assert.deepEqual(offsets,[0,10,20])
 assert.equal(result.length,20)
 assert.equal(result.at(-1).remoteId,'20')
 await assert.rejects(playlistSongs(()=>{},'../status'))
})
test('mobile calls exclude other origins and surface expired sessions',async t=>{
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  assert.equal(url,'/api/netease/status')
  assert.equal(options.cache,'no-store')
  assert.equal(options.credentials,'same-origin')
  return new Response('',{status:401})
 })
 await assert.rejects(accountApi('netease','status'),{expired:true})
 await assert.rejects(accountApi('invalid','status'))
})
