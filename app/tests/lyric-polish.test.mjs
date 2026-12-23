import test from 'node:test';
import assert from 'node:assert/strict';
import {lyricLayout,lyricInterlude,paginateLyrics} from '../src/lyrics.js';
import {normalizePreferences} from '../src/preferences.js';
import {parseYrc} from '../src/track-lyrics.js';
test('platform word durations protect sustained notes from being mistaken for an interlude',()=>{
 const {words}=parseYrc('[1000,13000](1000,13000,0)held\n[15000,1000](15000,1000,0)next');
 assert.equal(words[0].end,14);assert.equal(lyricInterlude(words,9),false);
});
test('desktop lyric areas match the actual device vertical extent for either dock and rotation',()=>{
 for(const mode of ['left','right','center'])for(const landscape of [true,false]){
  const l=lyricLayout(1440,900,mode,landscape),height=(landscape?300:676)*l.scale;
  assert.ok(Math.abs(l.area.top-(l.y-height/2))<1e-6);assert.equal(l.area.height,height);
 }
});
test('interlude blanks after a supplied vocal end and starts a fresh page at the next sung word',()=>{
 const words=[{text:'light',time:1,end:4},{text:'again',time:15,end:16}];
 assert.equal(lyricInterlude(words,3.99),false);assert.equal(lyricInterlude(words,4),true);assert.equal(lyricInterlude(words,15),false);
 assert.equal(paginateLyrics(words,1000,1000,20,s=>s.length*10).length,2);
 assert.equal(lyricInterlude([{text:'held',time:1,end:14},{text:'next',time:15}],8),false);
 assert.equal(lyricInterlude([{text:'known',time:1},{text:'unknown gap',time:15,gapUnknown:true}],8),false);
 assert.equal(lyricInterlude(words,20),false);
});
test('appearance preferences persist safe colors and known fonts without accepting arbitrary CSS',()=>{
 const p=normalizePreferences({lyricsBackground:'#EEE6D8',lyricsColor:'#293c36',lyricsFont:'serif'});
 assert.equal(p.lyricsBackground,'#eee6d8');assert.equal(p.lyricsFont,'huiwen');
 const bad=normalizePreferences({lyricsBackground:'url(https://example.com)',lyricsFont:'injected'});
 assert.equal(bad.lyricsBackground,'#ffffff');assert.equal(bad.lyricsFont,'sans');
});
test('pure mode and the expanded font choices migrate safely',()=>{
 assert.equal(normalizePreferences({pureMode:true,lyricsFont:'palatino'}).pureMode,true);
 assert.equal(normalizePreferences({lyricsFont:'song'}).lyricsFont,'huiwen');
 assert.equal(normalizePreferences({pureMode:'true'}).pureMode,false);
});
