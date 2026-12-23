import { _electron,expect } from '@playwright/test'
import {taggedWave} from '../tests/fixtures/lyric-audio.mjs'
import fs from 'node:fs'
import path from 'node:path'
const exe=process.argv[2]
const app=await _electron.launch({executablePath:path.resolve(exe||'shell/node_modules/electron/dist/electron.exe'),args:exe?[]:[path.resolve('stage/app')],env:{...process.env,CADOVELL_QA:'1'},timeout:18000})
try{
const page=await app.firstWindow({timeout:12000});page.setDefaultTimeout(6500)
page.on('pageerror',e=>console.log('ERROR',e.message));page.on('console',c=>{if(c.type()==='error')console.log(c.text().slice(0,120))});await page.waitForLoadState('domcontentloaded')
await page.waitForTimeout(1200)
console.log(page.url(),await page.title(),await page.locator('button').count())
console.log(await page.evaluate(async()=>Promise.all(['desktop-floating','local-alignment','vocal-separation'].map(async n=>[n,await (await fetch('/api/'+n+'/status')).text()]))))
await page.screenshot({path:'stage/launch.png'})
await page.getByRole('button',{name:'导入音乐与管理收藏',exact:true}).click()
const wave=fs.readFileSync('public/audio/ambient-0.wav')
await page.getByLabel('选择本地音乐文件').setInputFiles({name:'Cadovell QA.wav',mimeType:'audio/wav',buffer:taggedWave(wave,{lyrics:'[00:00]<00:00.10>Silver <00:02.00>paper <00:05.00>lanterns'})})
await page.waitForTimeout(950)
console.log(await page.evaluate(()=>[document.body.innerText.slice(0,380),[...document.querySelectorAll('audio')].map(a=>[a.src.slice(0,32),a.paused,a.error?.message])]))
await expect.poll(()=>page.locator('audio').first().evaluate(a=>a.currentTime>0&&!a.paused)).toBe(true)
await expect(page.locator('.lyric-word').first()).toBeVisible()
await page.locator('audio').first().evaluate(a=>{a.pause();a.currentTime=2.5})
await expect(page.locator('.lyric-word')).toHaveCount(2)
console.log('PASS playback + lyrics')
await page.screenshot({path:'stage/played.png'})
await page.reload();await page.waitForTimeout(800)
await page.keyboard.press('Space')
await expect.poll(()=>page.locator('audio').first().evaluate(a=>a.src.startsWith('blob:')&&!a.paused)).toBe(true)
console.log('PASS restored local playback')
await page.getByRole('button',{name:'导入音乐与管理收藏',exact:true}).click()
await page.getByRole('tab',{name:'操作'}).click()
await page.getByText('打开悬浮窗',{exact:true}).click()
await expect(page.getByText('关闭悬浮窗',{exact:true})).toBeVisible()
await page.waitForTimeout(2400)
await page.getByText('关闭悬浮窗',{exact:true}).click()
console.log('PASS native floating')
}finally{await app.close()}
