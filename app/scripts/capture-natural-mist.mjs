import{chromium}from'@playwright/test';import fs from'node:fs/promises';import sharp from'sharp';
const out='design/qa/mist-natural';await fs.mkdir(out,{recursive:true});
const b=await chromium.launch({channel:'msedge',headless:true}),p=await b.newPage({viewport:{width:1440,height:1000}});
await p.route('**/api/netease/status',r=>r.fulfill({json:{available:true,loggedIn:false,sync:{stage:'idle'}}}));
try{
 await p.goto('http://127.0.0.1:4174/');await p.getByRole('button',{name:'播放器设置',exact:true}).click();await p.getByRole('tab',{name:'歌词',exact:true}).click();await p.waitForTimeout(450);
 const h=await p.getByRole('button',{name:'移动设置浮窗',exact:true}).boundingBox(),x=h.x+h.width/2,y=h.y+h.height/2;await p.mouse.move(x,y);await p.mouse.down();let shot=0;
 for(let i=1;i<=36;i++){await p.mouse.move(x+i*10,y+Math.sin(i/12)*25);await p.waitForTimeout(25);if([12,24,36].includes(i)){
  shot++;const r=await p.locator('dialog').boundingBox();await p.screenshot({path:out+`/frame-${shot}.png`,clip:{x:Math.max(0,r.x-180),y:15,width:350,height:960}});
 }}await p.mouse.up();await p.waitForTimeout(200);await p.screenshot({path:out+'/after-release.png'});await p.waitForTimeout(650);
 if(await p.locator('.settings-mist').getAttribute('data-particles')!=='0')throw Error('wake did not clear');
 await sharp({create:{width:1070,height:960,channels:3,background:'#e8e9e7'}}).composite([1,2,3].map((n,i)=>({input:out+`/frame-${n}.png`,left:i*360,top:0}))).toFile(out+'/motion-contact.png');
}finally{await b.close();}
