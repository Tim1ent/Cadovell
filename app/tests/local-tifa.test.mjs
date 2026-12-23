import test from 'node:test';
import assert from 'node:assert/strict';
import {alignedSource} from '../src/audio-alignment.js';
import {attachTrackLyrics,parseAlignedJson} from '../src/track-lyrics.js';
import {remoteTrackForStorage,storedRemoteTrack} from '../src/cloud-music.js';
import {alignmentCacheKey,readAlignmentCache,writeAlignmentCache} from '../src/alignment-cache.js';

test('TIFA keeps every original word in storage, renders only acoustic times and retains the raw reference',()=>{
  const ref={format:'lrc',origin:'netease',text:'[00:00]silver paper lanterns',label:'Original fixture'};
  const result={method:'tifa-native-v1',unresolvedWords:1,words:[{text:'silver',time:.123,end:.14,breakBefore:true},{text:'paper',time:null,end:null},{text:'lanterns',time:1.777,end:2}]};
  const source=alignedSource(result,ref),track=attachTrackLyrics({lyricsSource:source});
  assert.equal(source.format,'json');assert.deepEqual(JSON.parse(source.text).words.map(w=>w[0]),['silver','paper','lanterns']);
  assert.equal(track.lyrics.unresolvedWords,1);assert.deepEqual(track.lyrics.words.map(w=>w.time),[.123,1.777]);
  assert.deepEqual(track.lyricsSource.referenceSource.text,ref.text);assert.equal(track.lyricsSource.engine,'tifa-native-v1');
  const saved=remoteTrackForStorage({...track,provider:'netease',remoteId:'710',title:'Original fixture',artist:'Pocket',durationHint:3});
  const loaded=storedRemoteTrack(saved);assert.equal(loaded.lyricsSource.engine,'tifa-native-v1');assert.deepEqual(loaded.lyrics.words,track.lyrics.words);
});
test('native JSON rejects reversed or invalid timings instead of sorting or stretching them',()=>{
  assert.throws(()=>parseAlignedJson(JSON.stringify({words:[['alpha',1,2,true],['beta',.5,1,false]]})));
  assert.throws(()=>parseAlignedJson(JSON.stringify({words:[['alpha',1,1,true]]})));
  const parsed=parseAlignedJson(JSON.stringify({words:[['alpha',.01,.02,true],['beta',.02,.03,false]]}));
  assert.equal(parsed.words[1].time,.02);
  assert.equal(attachTrackLyrics({lyricsSource:{format:'json',origin:'netease',text:'{}'}}).lyrics,undefined);
});
test('TIFA cache is separate from browser inference and preserves unresolved words',async()=>{
  const reference=[{text:'alpha',time:0},{text:'beta',time:0}],bytes=new Uint8Array([1,2,3]);
  const a=await alignmentCacheKey(bytes,reference,'tifa-native-v1'),b=await alignmentCacheKey(bytes,reference,'browser');assert.notEqual(a,b);
  const result={method:'tifa-native-v1',partial:true,words:[{text:'alpha',time:null},{text:'beta',time:1}]};
  await writeAlignmentCache(a,result);assert.equal((await readAlignmentCache(a,reference)).words[0].time,null);
  assert.equal(await readAlignmentCache(a,[{text:'wrong'},{text:'beta'}]),null);
});
test('unknown first words retain a line break for the next located word',()=>{
  const parsed=parseAlignedJson(JSON.stringify({words:[['alpha',0,.1,true],['missing',null,null,true],['beta',1,1.1,false]]}));
  assert.equal(parsed.words[1].breakBefore,true);assert.equal(parsed.unresolvedWords,1);
});
