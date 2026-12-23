import test from 'node:test'
import assert from 'node:assert/strict'
import {inkCandidates,lyricPalette,coverPalette} from '../src/cover-colors.js'
test('title strokes outrank large fields, ignore one stray pixel and switch with the paper',()=>{
 const px=new Uint8ClampedArray(160*100*4)
 for(let y=0;y<100;y++)for(let x=0;x<160;x++){
   const text=y>=25 && y<=45 && x>=32 && x<=126 && (x%9<2||y<=26)
   const rgb=text?[255,209,42]:y>80?[115,179,171]:x>130?[160,34,20]:[16,32,42]
   px.set([...rgb,255],(y*160+x)*4)
 }
 px.set([255,255,255,255])
 const bg=coverPalette(px),ink=inkCandidates(px,160)
 const dark=lyricPalette(ink,'#10202a',bg[0]),light=lyricPalette(ink,'#ffffff',bg[0])
 assert.equal(bg[0],'#10202a')
 assert.equal(dark[0],'#ffd12a')
 assert.equal(dark.length,3)
 assert.ok(!light.includes('#ffd12a'))
 assert.ok(!dark.includes('#ffffff'))
 assert.ok(!dark.includes(bg[0]))
})
test('plain artwork gets distinct variants rather than invisible matching text',()=>{
 const ink=inkCandidates(new Uint8ClampedArray(4096).fill(255),32)
 const result=lyricPalette(ink,'#ffffff','#ffffff')
 assert.equal(new Set(result).size,3)
 assert.ok(!result.includes('#ffffff'))
})
