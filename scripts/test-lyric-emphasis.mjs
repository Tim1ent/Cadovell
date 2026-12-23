import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {taggedWave} from '../tests/fixtures/lyric-audio.mjs';
const out='design/qa/lyric-emphasis-tight';await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true});
const context=await browser.newContext({viewport:{width:1440,height:960}});
await context.route('**/api/netease/status',r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({available:true,loggedIn:false,library:null,sync:{stage:'idle'}})}));
await context.addInitScript(()=>localStorage.setItem('pocket:preferences',JSON.stringify({lyricsEnabled:true,lyricsMode:'left',lyricsFont:'xiaowei',lyricsEmphasis:true,lyricsEmphasisMode:'mixed'})));
const p=await context.newPage(),errors=[],checks=[],nativeJobs=[];p.on('pageerror',e=>errors.push(e.message));
p.on('response',async r=>{if(r.url().endsWith('/api/local-alignment/jobs')&&r.request().method()==='POST'){const data=await r.json().catch(()=>null);if(data?.id)nativeJobs.push(data.id);}});
const audio=p.locator('main > audio');
const check=async(name,fn)=>{await fn();checks.push(name);console.log('PASS '+name);};
async function seek(time){await audio.evaluate((a,time)=>{a.pause();a.currentTime=time;},time);await expect.poll(()=>p.locator('.lyrics-surface').getAttribute('data-word-index')).not.toBeNull();await p.waitForTimeout(120);}
async function settings(){if(!await p.locator('dialog').isVisible())await p.getByRole('button',{name:'播放器设置',exact:true}).click();await p.getByRole('tab',{name:'歌词',exact:true}).click();}
async function close(){await p.keyboard.press('Escape');}
const fingerprint=()=>p.locator('.lyric-word').evaluateAll(nodes=>nodes.map(n=>[n.dataset.time,n.dataset.emphasis||null]));
async function firstPageEnd(){
  let last=1.1;
  for(let i=1;i<=27;i++){await seek(i+.1);if(Number(await p.locator('.lyrics-surface').getAttribute('data-page-start'))>0)break;last=i+.1;}
  await seek(last);return last;
}
try{
  await p.goto('http://127.0.0.1:4174/#import');
  const words=['微','光','留','在','手','心，','晚','风','穿','过','城','市。','远','方','温','柔','回','声。','Keep','the','silver','lanterns','glowing','through','the','quiet','night.'];
  const timestamp=i=>`00:${String(i).padStart(2,'0')}`;
  const lyrics='[00:00]'+words.map((word,i)=>`<${timestamp(i+1)}>${word} `).join('');
  await p.getByLabel('选择本地音乐文件').setInputFiles({name:'Original lyric study.wav',mimeType:'audio/wav',buffer:taggedWave(await fs.readFile('public/audio/ambient-0.wav'),{title:'Original lyric study',artist:'',lyrics})});
  await expect(p.locator('dialog')).not.toBeVisible({timeout:15000});await expect(p.locator('.song-label strong')).toHaveText('Original lyric study');
  await expect.poll(()=>audio.evaluate(a=>a.readyState>=2),{timeout:12000}).toBe(true);
  if(await audio.evaluate(a=>a.paused))await p.locator('.wheel-play').click();
  await expect.poll(()=>audio.evaluate(a=>a.currentTime),{timeout:12000}).toBeGreaterThan(.2);
  await p.evaluate(()=>document.fonts.ready);await seek(14.2);
  await check('both added fonts are removed and saved selections migrate to the original sans',async()=>{
    assert.ok((await p.locator('.lyrics-surface').evaluate(e=>getComputedStyle(e).fontFamily)).startsWith('Arial'));
    await settings();const fonts=await p.getByLabel('歌词字体样式').locator('option').allTextContents();assert.equal(fonts.length,10);assert.ok(!fonts.some(f=>/Fraunces|站酷小薇/.test(f)));await close();
    assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('pocket:preferences')).lyricsFont),'sans');
  });
  await check('emphasis remains deterministic across seeking, with no early reveal',async()=>{
    const last=await firstPageEnd(),original=await fingerprint();assert.ok(original.some(v=>v[1]));await seek(2.2);await seek(last);assert.deepEqual(await fingerprint(),original);
    const marked=original.find(v=>v[1]),time=Number(marked[0]);await seek(time-.05);await expect(p.locator(`.lyric-word[data-time="${time}"]`)).toHaveCount(0);await seek(time+.05);await expect(p.locator(`.lyric-word[data-time="${time}"]`)).toHaveCount(1);await seek(last);
  });
  await check('color-only and size-only modes work without horizontal overlap or source/audio changes',async()=>{
    const src=await audio.getAttribute('src');await settings();await p.getByLabel('歌词强调方式').selectOption('color');await close();await firstPageEnd();await expect(p.locator('.lyric-word[data-emphasis="color"]').first()).toBeVisible();assert.equal(await p.locator('.lyric-word[data-emphasis="size"]').count(),0);await p.screenshot({path:out+'/01-color-original-spacing.png',animations:'disabled'});
    await settings();await p.getByLabel('歌词强调方式').selectOption('size');await close();await firstPageEnd();await expect(p.locator('.lyric-word[data-emphasis="size"]').first()).toBeVisible();
    const safe=await p.locator('.lyric-line').evaluateAll(lines=>lines.every(line=>{const nodes=[...line.querySelectorAll('.lyric-word')],box=line.parentElement.getBoundingClientRect();return nodes.every((node,i)=>{const r=node.getBoundingClientRect();return r.left>=box.left-1&&r.right<=box.right+1&&(!i||nodes[i-1].getBoundingClientRect().right<=r.left+1);});}));assert.ok(safe);assert.equal(await audio.getAttribute('src'),src);await p.screenshot({path:out+'/02-size-own-line.png',animations:'disabled'});
  });
  await check('large words stand alone while ordinary line height, width and pitch stay unchanged',async()=>{
    const values=await p.locator('.lyrics-surface').evaluate(surface=>{
      const s=getComputedStyle(surface),font=parseFloat(s.fontSize),lineHeight=parseFloat(s.lineHeight),canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');ctx.font=`${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
      const ink=ctx.measureText('Hg国'),h=ink.actualBoundingBoxAscent+ink.actualBoundingBoxDescent,slots=Math.max(1,Math.floor((surface.clientHeight-h)/lineHeight)+1),pitch=slots>1?(surface.clientHeight-h)/(slots-1):lineHeight;
      return {font,lineHeight,pitch,rows:[...surface.querySelectorAll('.lyric-line')].map(line=>({size:line.dataset.sizeRow==='true',count:line.querySelectorAll('.lyric-word').length,font:parseFloat(getComputedStyle(line).fontSize),height:parseFloat(getComputedStyle(line).lineHeight),top:parseFloat(line.style.top)}))};
    });
    assert.ok(values.rows.some(row=>row.size));let pairs=0;
    values.rows.forEach((row,i)=>{if(row.size){assert.equal(row.count,1);assert.ok(Math.abs(row.font-values.font*1.5)<.05);}else{assert.ok(Math.abs(row.font-values.font)<.05);assert.ok(Math.abs(row.height-values.lineHeight)<.05);if(i>1&&!values.rows[i-1].size){assert.ok(Math.abs(row.top-values.rows[i-1].top-values.pitch)<.05);pairs++;}}});
    assert.ok(pairs>0,'fixture must include neighboring ordinary rows');
    for(let i=1;i<=27;i++){await seek(i+.05);await expect(p.locator(`.lyric-word[data-time="${i}"]`)).toHaveCount(1);assert.ok(await p.locator('.lyric-word[data-emphasis="size"]').evaluateAll(nodes=>nodes.every(n=>n.parentElement.querySelectorAll('.lyric-word').length===1)));}
  });
  await check('retained fonts, custom accent, reshuffle and disabling emphasis persist safely',async()=>{
    await settings();await p.getByLabel('歌词字体样式').selectOption('serif');await p.getByLabel('歌词强调方式').selectOption('mixed');await p.getByLabel('歌词强调颜色').fill('#bd3e4c');await p.getByRole('button',{name:'换一组重点词',exact:true}).click();await close();await p.evaluate(()=>document.fonts.ready);await firstPageEnd();await p.screenshot({path:out+'/03-mixed.png',animations:'disabled'});
    assert.equal(await p.locator('.lyrics-surface').evaluate(e=>getComputedStyle(e).fontWeight),'400');
    await settings();await p.getByRole('button',{name:'重点词随机强调开关'}).click();await close();await seek(14.2);assert.equal(await p.locator('.lyric-word[data-emphasis]').count(),0);
    const saved=await p.evaluate(()=>JSON.parse(localStorage.getItem('pocket:preferences')));assert.equal(saved.lyricsEmphasis,false);assert.equal(saved.lyricsFont,'serif');assert.equal(saved.lyricsEmphasisSeed,1);assert.equal(saved.lyricsAccent,'#bd3e4c');
    await settings();await p.getByRole('button',{name:'重点词随机强调开关'}).click();await p.getByLabel('歌词字体样式').selectOption('sans');await p.getByLabel('歌词强调方式').selectOption('size');await close();
  });
  await check('phone and landscape internal lyrics retain font/effects and fit the screen',async()=>{
    await p.setViewportSize({width:390,height:844});await firstPageEnd();await expect(p.locator('.inside-lyrics')).toBeVisible();assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await p.screenshot({path:out+'/04-phone.png',animations:'disabled'});
    await p.getByRole('button',{name:'横放播放器',exact:true}).click();await p.waitForTimeout(1100);await firstPageEnd();await expect(p.locator('.inside-lyrics')).toBeVisible();await p.screenshot({path:out+'/05-landscape.png',animations:'disabled'});
  });
  assert.deepEqual(errors,[]);await fs.writeFile(out+'/results.json',JSON.stringify({passed:true,checks,errors,reference:'User correction: remove the two fonts, enlarged words on their own line, original ordinary spacing'},null,2));
}catch(error){await p.screenshot({path:out+'/failure-authored.png',animations:'disabled'});console.log(JSON.stringify(await p.locator('.lyrics-surface').evaluate(e=>({timing:e.dataset.timing,emphasis:e.dataset.emphasis,index:e.dataset.wordIndex,page:e.dataset.pageStart,text:e.innerText})),null,2));throw error;}finally{for(const id of nativeJobs)await fetch(`http://127.0.0.1:4174/api/local-alignment/jobs/${id}`,{method:'DELETE'});await browser.close();}
