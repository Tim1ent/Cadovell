import test from 'node:test';
import assert from 'node:assert/strict';
import {parseLyrics} from '../src/lyrics.js';
import {attachTrackLyrics,parseYrc,parseAlignedJson} from '../src/track-lyrics.js';
import {storedRemoteTrack,remoteTrackForStorage} from '../src/cloud-music.js';
import {cleanTimedLyricText,cleanLyricRows} from '../src/lyric-content.js';
const notice='版权声明：未经著作权人书面许可，任何人不得以任何形式使用。';
test('plain LRC removes a multiline legal tail without changing sung words or timestamps',()=>{
 const text='[00:01]silver paper\n[00:04]glows\n[03:30]版权声明：\n[03:31]未经著作权人书面许可，\n[03:32]任何人不得以任何\n[03:33]形式使用或传播本作品\n[03:34]违者将追究法律责任';
 const result=parseLyrics(text);
 assert.deepEqual(result.words.map(w=>[w.text,w.time]),[['silver',1],['paper',1],['glows',4]]);
 assert.equal(result.granularity,'line');
});
test('enhanced LRC, YRC and local/embedded references all exclude the same legal statement',()=>{
 const enhanced=`[00:01]<00:01>silver <00:02>paper\n[03:30]<03:30>版权声明：<03:31>未经著作权人<03:32>书面许可，<03:33>任何人不得以任何形式使用。`;
 assert.deepEqual(parseLyrics(enhanced).words.map(w=>[w.text,w.time]),[['silver',1],['paper',2]]);
 const yrc=`[1000,2000](1000,300,0)silver (2000,300,0)paper\n[210000,4000](210000,1000,0)版权声明：(211000,1000,0)未经著作权人(212000,1000,0)书面许可`;
 assert.deepEqual(parseYrc(yrc).words.map(w=>[w.text,w.time,w.end]),[['silver',1,1.3],['paper',2,2.3]]);
 for(const origin of ['netease','qq','sidecar','manual','embedded','aligned']){
  const source={origin,format:'lrc',text:enhanced};const track=attachTrackLyrics({lyricsSource:source});
  assert.equal(track.lyrics.words.length,2);assert.equal(track.lyricsSource.text,enhanced);
 }
});
test('previously cached native JSON filters notices even when their words have unresolved times',()=>{
 const rows=[['silver',1,1.5,true],['paper',2,2.5,false],['版权',null,null,true],['声明：',null,null,false],['未经著作权人',210,211,true],['书面许可，',211,212,false],['任何人不得以任何',212,213,true],['形式使用本作品',213,214,true]];
 const text=JSON.stringify({words:rows});const parsed=parseAlignedJson(text);
 assert.deepEqual(parsed.words.map(w=>[w.text,w.time,w.end]),[['silver',1,1.5],['paper',2,2.5]]);assert.equal(parsed.unresolvedWords,0);
 const source={origin:'aligned',format:'json',engine:'tifa-native-v1',text,referenceSource:{origin:'netease',format:'lrc',text:`[00:01]silver paper\n[03:30]${notice}`}};
 const track=attachTrackLyrics({lyricsSource:source});assert.equal(track.lyrics.words.length,2);assert.equal(track.lyricsSource.text,text);assert.equal(track.lyricsSource.referenceSource.text,source.referenceSource.text);
});
test('formal permission clauses can span timestamp rows, while a real verse ends the notice block',()=>{
 const text='[00:00]版权声明：\n[00:00.1]未经著作权人\n[00:00.2]书面许可，\n[00:00.3]任何人不得以任何方式复制\n[00:01]silver\n[00:02]任何人都可以看见月光\n[00:03]未经允许我也会想你\n[00:04]把所有版权写进梦里';
 assert.equal(cleanTimedLyricText(text),'[00:01]silver\n[00:02]任何人都可以看见月光\n[00:03]未经允许我也会想你\n[00:04]把所有版权写进梦里');
 const normal='[00:00]任何人\n[00:01]不得以任何理由放弃我\n[00:02]未经允许\n[00:03]copyright love\n[00:04]all my rights reserved for you';
 assert.equal(cleanTimedLyricText(normal),normal);
 assert.equal(cleanTimedLyricText('[00:00]版权声明：\n[00:01]不得以任何理由放弃我\n[00:02]任何人不得阻止我'),'[00:01]不得以任何理由放弃我\n[00:02]任何人不得阻止我');
});
test('traditional and short common legal footers are recognized conservatively',()=>{
 for(const tail of ['版權聲明：未經著作權人書面許可，任何人不得以任何形式使用。','（未经著作权人书面许可，任何人不得使用）','未经许可不得翻唱翻录或使用','未经授权不得商业使用','All rights reserved.','© 2026 Original Studio']){
  assert.equal(parseLyrics(`[00:01]silver\n[03:00]${tail}`).words.length,1,tail);
 }
});
test('saved collections rehydrate clean lyrics while retaining the entire original platform source',()=>{
 const source={format:'lrc',origin:'netease',text:`[00:01]<00:01>silver <00:02>paper\n[03:00]${notice}`};
 const saved=remoteTrackForStorage({provider:'netease',remoteId:'123',title:'Paper Lantern',artist:'Original',autoLyrics:false,lyricsSource:source});
 const restored=storedRemoteTrack(JSON.parse(JSON.stringify(saved)));assert.equal(restored.lyrics.words.length,2);assert.equal(saved.lyricsSource.text,source.text);
 const metadataOnly=attachTrackLyrics({lyricsSource:{...source,text:`[00:00]${notice}`}});assert.equal(metadataOnly.lyrics,undefined);assert.equal(metadataOnly.lyricsSource.text,`[00:00]${notice}`);
});
test('display/alignment cleanup preserves original row objects and does not filter keywords in sung lines',()=>{
 const song=[{text:'任何人',time:1,breakBefore:true},{text:'都有梦',time:2},{text:'版权声明：',time:200,breakBefore:true},{text:'未经著作权人书面许可',time:201,breakBefore:true}];
 const clean=cleanLyricRows(song);assert.deepEqual(clean,song.slice(0,2));assert.equal(clean[0],song[0]);assert.equal(cleanLyricRows(clean),clean);assert.equal(song.length,4);
});
