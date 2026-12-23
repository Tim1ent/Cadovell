// Reuse the exact supplied device raster, retaining its metal texture and icons.
import sharp from 'sharp';
import fs from 'node:fs/promises';
await fs.mkdir('public/assets/wheels',{recursive:true});
for(const finish of ['blue','silver','black','pink','green','purple']){
 const input=`public/assets/device-${finish}.webp`,meta=await sharp(input).metadata();
 const size=Math.round(meta.width*.722),left=Math.round(meta.width*.139),top=Math.round(meta.height*.6036);
 const {data,info}=await sharp(input).extract({left,top,width:size,height:size}).ensureAlpha().raw().toBuffer({resolveWithObject:true});
 for(const part of ['ring','center']){
  const pixels=Buffer.from(data),r=size/2;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
   const distance=Math.hypot(x+.5-r,y+.5-r);
   const coverage=part==='ring'?Math.min(r-distance, distance-r*.44):r*.44-distance;
   pixels[(y*size+x)*4+3]=Math.round(data[(y*size+x)*4+3]*Math.max(0,Math.min(1,coverage+.5)));
  }
  await sharp(pixels,{raw:{width:info.width,height:info.height,channels:4}}).png().toFile(`public/assets/wheels/${finish}-${part}.png`);
 }
}
console.log('Extracted original ring/center rasters for all six finishes.');
