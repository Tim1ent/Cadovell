import {_electron,expect} from '@playwright/test'
import path from 'node:path'
const packaged=process.argv.includes('--package')
const app=await _electron.launch({executablePath:path.resolve(packaged?'beta14-auto/win-unpacked/Cadovell.exe':'shell/node_modules/electron/dist/electron.exe'),args:['--mute-audio',...(packaged?[]:[path.resolve('stage/app')])],env:{...process.env,CADOVELL_QA:'1'}})
try{
 const p=await app.firstWindow()
 await p.waitForLoadState()
 p.on('pageerror',e=>console.log(e.message))
 const fake={phase:'connected',syncState:'ready',libraryRevision:1,lists:[{id:'likes',name:'测试喜欢'}]}
 const song={title:'Acoustic test',artist:'Test singer',album:'Test album',remoteId:'123456789',provider:'netease',durationHint:24}
 const line={origin:'netease',format:'lrc',text:'[00:00]Silver paper lanterns\n[00:10]After the rain'}
 let source=line,updated=line,requests=0,failures=0,time=1
 await p.route('**/api/web-music',r=>r.fulfill({json:{...fake,songs:[song],clock:{id:song.remoteId,playing:true,time,duration:24}}}))
 await p.route('**/api/music/import',r=>r.fulfill({json:{track:{...song,lyricsSource:source}}}))
 await p.route('**/api/music/lyrics',r=>{requests++;return r.fulfill({json:{lyricsSource:updated}})})
 await p.route('**/api/music/resolve',r=>r.fulfill({json:{status:'restricted'}}))
 await p.route('**/api/local-alignment/status',r=>r.fulfill({json:{available:true}}))
 await p.route('**/api/local-alignment/jobs',async r=>{
   await new Promise(res=>setTimeout(res,650));failures++
   await r.fulfill({status:422,json:{error:'平台未提供可读取的完整音频，请关联本地音频。'}})
 })
 await p.route('**/api/music/cache',r=>r.fulfill({status:422,json:{error:'平台未提供可读取的完整音频'}}))
 for(const mode of ['line','plain','upgrade']){
   time=1
   source=mode==='plain'?{...line,format:'plain',text:'Silver paper lanterns'}:line
   updated=mode==='upgrade'?{...line,text:'[00:00]<00:00.10>Silver <00:02.00>paper <00:05.00>lanterns'}:source
   requests=failures=0
   await p.evaluate(()=>{localStorage.clear();localStorage.setItem('pocket:preferences',JSON.stringify({volume:1,lyricsEnabled:true,lyricsMode:'left'}))})
   await p.reload()
   await p.getByRole('button',{name:'导入音乐与管理收藏',exact:true}).click()
   await p.getByLabel('网易云音乐扫码登录').click()
   await p.getByText('测试喜欢',{exact:true}).click()
   await p.locator('.netease-song-list button').first().click()
   if(mode!=='plain')await expect.poll(()=>failures).toBeGreaterThan(0)
   await expect.poll(()=>requests).toBeGreaterThan(0)
   await expect(p.locator('.lyric-fallback-text')).toHaveCount(0)
   await expect.poll(()=>p.locator('audio').first().evaluate(a=>a.volume)).toBe(.15)
   if(mode==='upgrade') await expect(p.locator('.lyric-word').first()).toHaveText('Silver')
   else {
     await expect(p.locator('.lyrics-surface').first()).toHaveAttribute('data-timing','pending')
     time=12
     await p.waitForTimeout(500)
     await expect(p.locator('.lyric-word')).toHaveCount(0)
     await expect(p.locator('.lyrics-surface').first()).not.toContainText('After the rain')
   }
   console.log('PASS',mode)
 }
}finally{await app.close()}
