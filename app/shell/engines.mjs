import { _electron } from '@playwright/test'
import path from 'node:path'
import fs from 'node:fs'
const app=await _electron.launch({executablePath:path.resolve('beta13-auto/win-unpacked/Cadovell.exe'),env:{...process.env,CADOVELL_QA:'1'}})
try{
const p=await app.firstWindow()
await p.waitForLoadState()
const sample=fs.readFileSync('public/audio/ambient-0.wav').toString('base64')
for(const service of ['vocal-separation','local-alignment']){
 const r=await p.evaluate(async({sample,service})=>{
 const audio=await (await fetch('data:audio/wav;base64,'+sample)).blob()
 const body=new FormData()
 body.set('audio',audio,'sample.wav')
 body.set('reference',JSON.stringify({words:[{text:'silver',time:0},{text:'paper'},{text:'lanterns'}]}))
 const route='/api/'+service+'/jobs'
 let job=await (await fetch(route,{method:'POST',body})).json()
 for(let i=0;i<150&&job.id&&!['ready','error','cancelled'].includes(job.stage);i++){
 await new Promise(r=>setTimeout(r,1000));job=await (await fetch(route+'/'+job.id)).json()
 }
 return job
 },{service,sample})
 console.log(service,JSON.stringify(r).slice(0,500))
}
}finally{await app.close()}

