import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizePreferences} from '../src/preferences.js';
import {inkStyle,lyricWeight} from '../src/lyric-weight.js';
test('restore original lettering for existing preferences, guard saved values',()=>{
  for(const [lyricsWeight,expected] of [[undefined,0],[Infinity,0],[-500,-100],[500,100],[45,45]]){
    assert.equal(normalizePreferences({lyricsWeight}).lyricsWeight,expected);
  }
  assert.equal(inkStyle('Arial',0),undefined);
});
test('keep outline color and letter spacing independent from stroke size',()=>{
  const face='"Cadovell Outline"';
  assert.deepEqual([-100,0,100].map(n=>lyricWeight(face,400,n)),[100,400,900]);
  assert.equal(inkStyle(face,100),undefined);
  assert.equal(lyricWeight('Arial',700,80),700);
  assert.match(inkStyle('Arial',75).WebkitTextStroke,/currentColor/);
  assert.match(inkStyle('Arial',-75).WebkitTextStroke,/lyrics-paper/);
});
