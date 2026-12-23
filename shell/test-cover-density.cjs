const {chromium}=require('playwright-core'),fs=require('fs')
;(async()=>{const b=await chromium.launch({channel:'msedge',headless:true})
try{const p=await b.newPage()
p.on('pageerror',e=>console.log(e.message.slice(0,130)))
p.on('console',c=>{if(c.text().startsWith('OCR'))console.log(c.text().slice(0,170))})
await p.route('http://localhost:48881/**',r=>{
 const f=new URL(r.request().url()).pathname
 if(f==='/')return r.fulfill({contentType:'text/html',body:'<link rel="stylesheet" href="/src/lyrics.css">'})
 const file=f.startsWith('/src/')?'.'+f:'public'+f
 return fs.existsSync(file)?r.fulfill({path:file}):r.abort()
})
await p.goto('http://localhost:48881/')

const result=await p.evaluate(async()=>{
const c=document.createElement('canvas');c.width=c.height=1200
const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,1200,1200)
const labels=['SUNRISE','BLUE','Ocean','After','Night','Love','Music','ARTIST','CITY','Dawn','RED','BLUE']
labels.forEach((s,i)=>{ctx.fillStyle=i===5?'#999':'black';ctx.font=i===0?'bold 68px Arial':i===11?'18px Arial':'32px Georgia';ctx.fillText(s,50+650*(i%2),120+200*Math.floor(i/2))})
const {detectCoverFont}=await import('/src/cover-match.js')
const start=performance.now(),r=await detectCoverFont(c.toDataURL(),AbortSignal.timeout(60000))
return {elapsed:performance.now()-start,labels,items:[r,...r.alternatives].map(m=>({text:m.text,font:m.ids[0],review:m.review}))}
})
const assert=require('node:assert/strict')
assert.deepEqual(result.items.map(m=>m.text).sort(),result.labels.sort())
assert.equal(result.items.find(m=>m.text==='SUNRISE').font,'cover-bold')
assert.equal(result.items.filter(m=>m.font==='cover-georgia').length,10)
assert.deepEqual(result.items.filter(m=>m.text==='BLUE').map(m=>m.font).sort(),['cover-georgia','sans'])
console.log(result)
}finally{await b.close()}})()
