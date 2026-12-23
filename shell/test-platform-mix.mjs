import {_electron,expect} from '@playwright/test'
import path from 'node:path'
const file=path.resolve('.local/alignment-fixture/spoken-original.wav')
const app=await _electron.launch({executablePath:path.resolve('beta13-auto/win-unpacked/Cadovell.exe'),args:['--mute-audio'],env:{...process.env,CADOVELL_QA:'1'}})
try{
 const p=await app.firstWindow();p.setDefaultTimeout(7000);await p.waitForLoadState()
 p.on('pageerror',e=>console.log(e.message))
 const song={title:'See Me Now',artist:'Ryan ba Keen',album:'F D ocus',remoteId:'123456789',provider:'netease',durationHint:24,lyricsStatus:'instrumental'}
 const fake={phase:'connected',syncState:'ready',libraryRevision:1,lists:[{id:'likes',name:'测试喜欢'}]}
 await p.route('**/api/web-music',r=>r.fulfill({json:{...fake,songs:[song],clock:{id:song.remoteId,playing:true,time:1,duration:24}}}))
 await p.route('**/api/music/import',r=>r.fulfill({json:{track:{...song,artist:'Ryan Keen',album:'Focus'}}}))
 await p.route('**/sample.wav',r=>r.fulfill({path:file,contentType:'audio/wav'}))
 await p.route('**/api/music/resolve',r=>r.fulfill({json:process.argv[2]?{status:'restricted',retryable:false}:{status:'ready',src:'/sample.wav'}}))
 await p.route('**/api/music/cache',r=>r.fulfill({status:422,json:{error:'平台未提供可读取的完整音频'}}))
 await p.getByRole('button',{name:'导入音乐与管理收藏',exact:true}).click()
 await p.getByLabel('网易云音乐扫码登录').click()
 await p.getByText('测试喜欢',{exact:true}).click()
 await p.locator('.netease-song-list button').first().click()
 await expect(p.locator('.native-artist')).toHaveText('Ryan Keen')
 await expect(p.locator('.native-album')).toHaveText('Focus')
 console.log('PASS metadata')
 await p.locator('.vocal-tool').click()
 await p.getByRole('radio',{name:'播放纯人声'}).click()
 if(process.argv[2])await p.locator('.mix-bind input').setInputFiles(file)
 await expect(p.locator('.playback-mix')).toHaveAttribute('data-mode','vocals',{timeout:20000})
 await expect.poll(()=>p.locator('audio[data-stem=vocals]').evaluate(a=>!a.paused&&!a.error)).toBe(true)
 console.log('PASS',process.argv[2]||'remote full master')
}finally{await app.close()}
