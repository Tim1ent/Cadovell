import test from 'node:test';
import assert from 'node:assert/strict';
import {neonColor,neonMetrics,neonStretch} from '../src/neon-lettering.js';
test('neon colors follow red, blue and achromatic ink including lit stroke edges',()=>{
  assert.deepEqual(neonColor([252,42,53],'#f83e36'),[252,42,53]);
  const blue=neonColor([252,42,53],'rgb(40, 101, 184)');assert.ok(blue[2]>blue[0]);
  for(const ink of ['#111111','#ffffff']){const edge=neonColor([244,209,185],ink);assert.ok(Math.max(...edge)-Math.min(...edge)<=1);}
});
test('normalization uses one 100px glyph measurement so final fitting cannot round tall ink up',()=>{
  const sizes=[],ctx={set font(v){sizes.push(v)},measureText(){return{actualBoundingBoxLeft:0,actualBoundingBoxRight:180,actualBoundingBoxAscent:81,actualBoundingBoxDescent:0,fontBoundingBoxAscent:100,fontBoundingBoxDescent:20}}};
  const stretch=neonStretch(ctx),a=neonMetrics(ctx,'NIGHT',19.44,stretch),b=neonMetrics(ctx,'NIGHT',19.44*.376,stretch);
  assert.ok(Math.abs(a.inkHeight*.376-b.inkHeight)<1e-10);assert.ok(Math.abs(a.width*.376-b.width)<1e-10);assert.ok(sizes.every(font=>font.includes('100px')));assert.equal(b.text,'NIGHT');
});
