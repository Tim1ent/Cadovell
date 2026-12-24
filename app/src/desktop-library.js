import {companionFor,enrichLocalTrack} from './local-lyrics.js'
import {musicRequest} from './cloud-music.js'

const mobile=import.meta.env?.MODE==='mobile'
async function library(record) {
 const db=await new Promise((resolve,reject)=>{
  const req=indexedDB.open('cadovell-local-library',1)
  req.onupgradeneeded=()=>req.result.createObjectStore('songs',{keyPath:'id'})
  req.onerror=()=>reject(req.error)
  req.onsuccess=()=>resolve(req.result)
 })
 try{
  return await new Promise((resolve,reject)=>{
   const tx=db.transaction('songs',record?'readwrite':'readonly')
   const store=tx.objectStore('songs')
   const req=record?store.put(record):store.getAll()
   tx.oncomplete=()=>resolve(req.result)
   tx.onabort=()=>reject(tx.error)
  })
 }finally{db.close()}
}
function materialize({file,embeddedCover,...track},urls){
 const url=blob=>{const value=URL.createObjectURL(blob);urls.push(value);return value}
 return {...track,src:url(file),cover:embeddedCover?url(embeddedCover):'/assets/blue-hour.webp'}
}
export async function restoreSongs(urls){
 const rows=await library()
 return rows.sort((a,b)=>a.added-b.added).map(r=>materialize(r,urls))
}
export async function importSongsFromFiles(files,urls,add){
 const audio=files.filter(f=>f.size&&/\.(wav|flac|mp3|m4a|ogg|opus|aac)$/i.test(f.name))
 if(!audio.length)throw Error('请选择音频文件，可同时选择同名 LRC')
 for(const file of audio){
  const id='local:'+JSON.stringify([file.name,file.size,file.lastModified])
  const meta=await enrichLocalTrack(file,companionFor(file,audio,files),mobile?null:q=>musicRequest('lyrics',q,AbortSignal.timeout(5000)))
  const record={...meta,id,local:true,autoLyrics:!mobile,file,added:Date.now()}
  await library(record)
  add(materialize(record,urls))
 }
}
