import {_electron,expect} from '@playwright/test'
import path from 'node:path'
import fs from 'node:fs'
const packaged=process.argv.includes('--package')
const app=await _electron.launch({executablePath:path.resolve(packaged?'beta13-auto/win-unpacked/Cadovell.exe':'shell/node_modules/electron/dist/electron.exe'),args:['--mute-audio',...(packaged?[]:[path.resolve('stage/app')])],env:{...process.env,CADOVELL_QA:'1'}})
try{
const p=await app.firstWindow()
await p.waitForSelector('.app')
console.log(await p.evaluate(()=>[navigator.windowControlsOverlay?.visible,matchMedia('(display-mode: window-controls-overlay)').matches,getComputedStyle(document.querySelector('.desktop-drag-strip')).webkitAppRegion,document.querySelector('.page-tools').getBoundingClientRect().top]))
await p.screenshot({path:'stage/top.png',clip:{x:0,y:0,width:1140,height:88}})
if(packaged){
const file=fs.readFileSync('.local/alignment-fixture/spoken-original.wav')
for(let n=0;n<2;n++){
const start=Date.now()
const job=await p.evaluate(async bytes=>{
 const data=new FormData()
 data.append('audio',new Blob([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))]),'fixture.wav')
 data.append('useCache','false')
 return (await fetch('/api/vocal-separation/jobs',{method:'POST',body:data})).json()
},file.toString('base64'))
expect(job.id).toBeTruthy()
for(;;){
 const j=await p.evaluate(async id=>(await fetch('/api/vocal-separation/jobs/'+id)).json(),job.id)
 if(j.stage==='error')throw Error(j.error)
 if(j.stage==='ready'){console.log('PASS',Date.now()-start,j.result.accelerator,j.result.cached);break}
 if(Date.now()-start>65000)throw Error('timeout')
 await p.waitForTimeout(120)
}
}
}
}finally{await app.close()}
