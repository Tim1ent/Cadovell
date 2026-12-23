import { _electron,expect } from '@playwright/test'
import path from 'node:path'
import fs from 'node:fs'
import repair from './runtime.cjs'
const target=fs.mkdtempSync(path.resolve('stage/link-test-'))
const engine=path.join(process.env.USERPROFILE,'.cadovell/runtime')
repair(target,engine)
for(const f of ['tifa-bin/ffmpeg.exe','tifa-venv/Scripts/python.exe','uvr5-models/UVR_MDXNET_Main.onnx','uvr5-runtime/ultimatevocalremovergui-master/separate.py','lyric2ttml-src/models/tifa/model.pt'])expect(fs.existsSync(path.join(target,'.local',f))).toBeTruthy()
console.log('PASS clean library repair')
const app=await _electron.launch({executablePath:path.resolve('beta13-auto/win-unpacked/Cadovell.exe'),args:['--mute-audio'],env:{...process.env,CADOVELL_QA:'1'}})
try{
 const p=await app.firstWindow();p.setDefaultTimeout(12000)
 p.on('pageerror',e=>console.log(e.message))
 await p.waitForLoadState()
 await p.getByRole('button',{name:'导入音乐与管理收藏',exact:true}).click()
 const value=await p.evaluate(async()=>await (await fetch('/api/vocal-separation/status')).json());console.log(value)
 await p.getByLabel('选择本地音乐文件').setInputFiles(path.resolve('.local/alignment-fixture/spoken-original.wav'))
 await expect(p.locator('dialog')).not.toBeVisible()
 await p.locator('.wheel-menu').click()
 const master=p.locator('audio:not([data-stem])').first()
 const before=await master.evaluate(a=>[a.src,a.currentTime])
 await p.getByRole('button',{name:'回到当前音乐'}).click()
 await expect(p.locator('.song-label')).toBeVisible()
 expect(await master.evaluate(a=>a.src)).toBe(before[0])
 expect(await master.evaluate(a=>a.currentTime)).toBeGreaterThanOrEqual(before[1])
 console.log('PASS return to music')
 await p.locator('.vocal-tool').click()
 const mix=p.locator('#playback-mix-controls')
 for(const [label,key] of [['纯人声','vocals'],['伴奏','instrumental'],['原曲','original']]){
 await p.getByRole('radio',{name:'播放'+label}).click()
 await expect(mix).toHaveAttribute('data-mode',key,{timeout:100000})
 if(key!=='original')await expect.poll(()=>p.locator('audio[data-stem='+key+']').evaluate(a=>a.readyState>=2&&!a.paused&&!a.error)).toBe(true)
 console.log('PASS',key)
 }
}finally{await app.close()}
