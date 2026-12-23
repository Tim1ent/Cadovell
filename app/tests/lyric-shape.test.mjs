import test from 'node:test';import assert from 'node:assert/strict';import {normalizePreferences,normalizeLyricAxis} from '../src/preferences.js';
test('independent lyric axes migrate to one, clamp finite values and preserve font/color/time preferences',()=>{
 assert.equal(normalizeLyricAxis(NaN),1);assert.equal(normalizeLyricAxis('2'),1);assert.equal(normalizeLyricAxis(99),2);assert.equal(normalizeLyricAxis(-1),.5);
 const p=normalizePreferences({lyricsScaleX:1.65,lyricsScaleY:.75,lyricsFont:'outline',lyricsTextScale:1.3,lyricsColor:'#294571'});assert.equal(p.lyricsScaleX,1.65);assert.equal(p.lyricsScaleY,.75);assert.equal(p.lyricsFont,'outline');assert.equal(p.lyricsTextScale,1.3);assert.equal(p.lyricsColor,'#294571');assert.equal(normalizePreferences({}).lyricsScaleX,1);assert.equal(normalizePreferences({}).lyricsScaleY,1);
});
