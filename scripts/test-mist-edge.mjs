import{chromium}from'@playwright/test';import assert from'node:assert/strict';import fs from'node:fs/promises';
const out='design/qa/mist-short-edge';await fs.mkdir(out,{recursive:true});
const b=await chromium.launch({channel:'msedge',headless:true}),p=await b.newPage({viewport:{width:1440,height:1000}});
await p.route('**/api/netease/status',r=>r.fulfill({json:{available:true,loggedIn:false,sync:{stage:'idle'}}}));
try{
 await p.goto('http://127.0.0.1:4174/');
 const results=await p.evaluate(async()=>{
  const {SettingsMist}=await import('/src/settings-mist.js'),canvas=document.createElement('canvas');const engine=new SettingsMist(canvas);await engine.image.decode();
  const rect={x:700,y:250,width:390,height:650},results=[];
  for(const [vx,vy,name]of[[500,0,'horizontal'],[0,500,'vertical'],[500,500,'diagonal']]){
   engine.clear();engine.lastEmission=0;engine.emit(rect,vx,vy,1000);engine.draw(1060,16);
   const ctx=canvas.getContext('2d');
   function count(x,y,w,h){const d=ctx.getImageData(Math.round(x),Math.round(y),Math.round(w),Math.round(h)).data;let n=0;for(let i=3;i<d.length;i+=4)if(d[i]>2)n++;return n;}
   const verticalEdge=vx?[0,1,2,3,4,5,6,7].map(i=>count(rect.x-100,rect.y+rect.height*i/8,100,rect.height/8)):[];
   const horizontalEdge=vy?[0,1,2,3,4,5,6,7].map(i=>count(rect.x+rect.width*i/8,rect.y-100,rect.width/8,100)):[];
   const beyond=count(0,0,rect.x-180,innerHeight)+count(0,0,innerWidth,Math.max(1,rect.y-180));
   engine.draw(1600,16);results.push({name,verticalEdge,horizontalEdge,beyond,remaining:engine.particles.length});
  }return results;
 });
 for(const r of results){assert.ok([...r.verticalEdge,...r.horizontalEdge].every(n=>n>30),JSON.stringify(r));assert.equal(r.beyond,0,JSON.stringify(r));assert.equal(r.remaining,0);}
 await fs.writeFile(out+'/coverage.json',JSON.stringify({passed:true,results},null,2));console.log('PASS full-edge horizontal/vertical/diagonal pixel coverage, short extent and rapid fade');
}finally{await b.close();}
