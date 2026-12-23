// Uniform samples cover both rear edges for diagonal movement, including corners.
export function mistEdgeSamples(rect,vx,vy){
 const speed=Math.hypot(vx,vy);if(!speed)return [];
 const dx=vx/speed,dy=vy/speed,samples=[];
 if(Math.abs(dx)>.12){const count=Math.max(2,Math.ceil(rect.height/48)+1),edge=dx>0?'left':'right';
  for(let i=0;i<count;i++)samples.push({x:rect.x+(dx>0?0:rect.width),y:rect.y+rect.height*i/(count-1),edge,weight:Math.sqrt(Math.abs(dx)),slot:i,tip:i===0||i===count-1});}
 if(Math.abs(dy)>.12){const count=Math.max(2,Math.ceil(rect.width/48)+1),edge=dy>0?'top':'bottom';
  for(let i=0;i<count;i++)samples.push({x:rect.x+rect.width*i/(count-1),y:rect.y+(dy>0?0:rect.height),edge,weight:Math.sqrt(Math.abs(dy)),slot:i,tip:i===0||i===count-1});}
 return samples;
}
export function mistEdgeDistance(p,rect){
 return p.edge==='left'?rect.x-p.x:p.edge==='right'?p.x-rect.x-rect.width:p.edge==='top'?rect.y-p.y:p.y-rect.y-rect.height;
}
// Curl of a smooth stream function: neighboring parcels roll together rather
// than receiving unrelated frame-by-frame noise. This is a visual flow model.
export function mistFlow(x,y,time){
 const a=x*.012+time*.7,b=y*.00996-time*.43,c=x*.0228-time*.31,d=y*.0168+time*.53;
 return {x:18*(-.83*Math.sin(a)*Math.sin(b)+.7*Math.sin(c)*Math.cos(d)),y:18*(-Math.cos(a)*Math.cos(b)-.95*Math.cos(c)*Math.sin(d))};
}
export function mistOpacity(age,distance){
 if(age<=0||age>=1)return 0;
 return Math.pow(Math.sin(Math.PI*age),.7)*Math.pow(1-age,.55)*Math.exp(-Math.pow(Math.max(0,distance)/48,2));
}
// Short full-edge wake with asynchronous release, entrainment and curl advection.
export class SettingsMist{
 constructor(canvas){this.canvas=canvas;this.ctx=canvas.getContext('2d');this.particles=[];this.nextRelease=new Map();this.image=new Image();this.image.src='/assets/effects/settings-mist.webp';this.lastEmission=0;this.resize();}
 resize(){this.ratio=Math.min(devicePixelRatio||1,1.25,Math.sqrt(3000000/(innerWidth*innerHeight)));this.canvas.width=Math.ceil(innerWidth*this.ratio);this.canvas.height=Math.ceil(innerHeight*this.ratio);this.ctx.setTransform(this.ratio,0,0,this.ratio,0,0);this.clear();}
 emit(rect,vx,vy,now){
  this.rect={...rect};
  const speed=Math.hypot(vx,vy);if(speed<30||now-this.lastEmission<15||!this.image.complete||!this.image.naturalWidth)return;
  this.lastEmission=now;const dx=vx/speed,dy=vy/speed,strength=Math.min(1,Math.max(.45,Math.sqrt(speed/450)));
  for(const sample of mistEdgeSamples(rect,vx,vy)){
   const key=sample.edge+sample.slot;if(now<(this.nextRelease.get(key)||0))continue;
   this.nextRelease.set(key,now+55+Math.random()*34);
   const tangent=sample.tip?0:(Math.random()-.5)*22,outward=Math.random()*7;
   this.particles.push({...sample,x:sample.x+(sample.edge==='left'?-outward:sample.edge==='right'?outward:tangent),y:sample.y+(sample.edge==='top'?-outward:sample.edge==='bottom'?outward:tangent),
    vx:dx*Math.min(65,speed*.1)+(Math.random()-.5)*7,vy:dy*Math.min(65,speed*.1)+(Math.random()-.5)*7,
    angle:Math.atan2(dy,dx)+(Math.random()-.5)*1.2,spin:(Math.random()-.5)*.7,flip:Math.random()<.5?-1:1,
    width:78+Math.random()*24,span:104+Math.random()*30,born:now-Math.random()*24,life:380+Math.random()*180,alpha:(.11+Math.random()*.05)*sample.weight*strength});
  }
  this.particles=this.particles.slice(-224);
 }
 draw(now,dt){
  this.ctx.clearRect(0,0,innerWidth,innerHeight);this.particles=this.particles.filter(p=>now-p.born<p.life&&(!this.rect||mistEdgeDistance(p,this.rect)<=140));
  const seconds=Math.min(48,dt)/1000,relax=1-Math.exp(-seconds*4);
  for(const p of this.particles){const age=(now-p.born)/p.life,flow=mistFlow(p.x,p.y,now/1000);
   p.vx+=(flow.x-p.vx)*relax;p.vy+=(flow.y-3-p.vy)*relax;p.x+=p.vx*seconds;p.y+=p.vy*seconds;p.angle+=(p.spin+flow.x*.008)*seconds;
   this.ctx.save();this.ctx.translate(p.x,p.y);this.ctx.rotate(p.angle);this.ctx.scale(1,p.flip);
   this.ctx.globalAlpha=p.alpha*mistOpacity(age,this.rect?mistEdgeDistance(p,this.rect):0);
   const w=p.width*(1+age*.3),h=p.span*(1+age*.4);this.ctx.drawImage(this.image,-w*.8,-h/2,w,h);this.ctx.restore();
  }
  this.canvas.dataset.particles=String(this.particles.length);return this.particles.length>0;
 }
 clear(){this.particles=[];this.nextRelease.clear();this.ctx.clearRect(0,0,innerWidth,innerHeight);this.canvas.dataset.particles='0';}
}
