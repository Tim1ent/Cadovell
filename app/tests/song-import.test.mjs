import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeImportDraft as normalizeQueue,importSongMetadata as queueSong,IMPORT_LIMIT as QUEUE_LIMIT,planSongImport} from '../src/song-import.js';
import {remoteTrackForStorage} from '../src/cloud-music.js';
const song=i=>({provider:'netease',remoteId:String(i),title:`Original ${i}`,artist:'Musly QA',cookie:'private',src:'https://private/audio',lyricsSource:{raw:'private lyrics'}});
test('queue persists selected metadata, strips credentials/audio/lyrics and normalizes provider identity',()=>{
 const s=queueSong(song(1));assert.equal(s.id,'netease:1');assert.equal(s.title,'Original 1');
 for(const key of ['cookie','src','lyrics','lyricsSource','preparedAudio','autoLyricsState'])assert.equal(key in s,false);
 assert.equal(queueSong({...song(2),remoteId:'not-a-song'}),null);
 assert.equal(queueSong({...song(2),provider:'qq'}),null);
});
test('confirmation imports every selected song once, preserves playback indices and bound local/lyric data',()=>{
 const existing={...queueSong(song(2)),accountLibrary:true,boundLocal:true,src:'blob:local',lyricsSource:{text:'Keep me'},autoLyrics:false};
 const initial=[{id:'demo',src:'/audio.wav'},existing];const p=planSongImport(initial,[song(2),song(1),song(1)]);
 assert.equal(p.tracks.length,3);assert.equal(p.tracks[0],initial[0]);assert.equal(p.tracks[1].src,'blob:local');assert.equal(p.tracks[1].lyricsSource,existing.lyricsSource);assert.equal(p.tracks[1].autoLyrics,false);assert.equal(p.tracks[1].accountLibrary,false);assert.equal(p.added.length,1);assert.equal(p.imported,2);assert.equal(p.tracks[2].id,'netease:1');assert.equal(p.tracks[2].lyricsStatus,'loading');assert.equal(existing.accountLibrary,true);
 assert.equal(planSongImport(p.tracks,[song(2),song(1)]).imported,0);
});
test('full collection rejects an entire batch, and pending lyrics recover after reload',()=>{
 const initial=normalizeQueue(Array.from({length:100},(_,i)=>song(i)));
 const p=planSongImport(initial,[song(101),song(102)]);assert.match(p.error,/100/);assert.equal(p.tracks,undefined);assert.equal(initial.length,100);
 const stored=remoteTrackForStorage({...queueSong(song(1)),lyricsStatus:'loading'});assert.equal(stored.lyricsStatus,'unavailable');assert.equal(stored.lyricsChecked,false);
});
test('normalization rejects invalid, deduplicates and preserves chosen order with a bound',()=>{
 assert.deepEqual(normalizeQueue(null),[]);assert.deepEqual(normalizeQueue([song(2),null,song(1),song(2)]).map(s=>s.id),['netease:2','netease:1']);
 assert.equal(normalizeQueue(Array.from({length:300},(_,i)=>song(i))).length,QUEUE_LIMIT);
});
