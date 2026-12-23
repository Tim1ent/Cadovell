import test from 'node:test';import assert from 'node:assert/strict';
import {LYRIC_FONTS,normalizePreferences,canonicalFontId} from '../src/preferences.js';
import {songFavoriteKey,toggleSongFavorite,normalizeSongFavorites,isSongFavorite} from '../src/song-favorites.js';
test('merged font ids migrate normal, emphasis and favorites to the retained representative',()=>{
 const p=normalizePreferences({lyricsFont:'dm',lyricsEmphasisFont:'palatino',fontFavorites:['song','times','dm','yahei','invalid','neon']});assert.equal(p.lyricsFont,'sans');assert.equal(p.lyricsEmphasisFont,'huiwen');assert.deepEqual(p.fontFavorites,['huiwen','sans','neon']);assert.equal(canonicalFontId('bad','auto'),'auto');assert.equal(new Set(LYRIC_FONTS.map(f=>f.family)).size,LYRIC_FONTS.length);
});
test('song favorites persist stable identities without media URLs, audio or transcript data',()=>{
 const song={id:'netease:123',provider:'netease',remoteId:'123',src:'secret',lyricsSource:{text:'private'}};const selected=toggleSongFavorite([],song);assert.deepEqual(selected,['remote:netease:123']);assert.ok(isSongFavorite(selected,{...song,src:'new-url'}));assert.deepEqual(toggleSongFavorite(selected,song),[]);
 const file={id:'local-123',local:true,localIdentity:'["audio.wav",12345,456]'};assert.equal(songFavoriteKey(file),songFavoriteKey({...file,id:'local-456',src:'blob:other'}));assert.equal(normalizeSongFavorites([selected[0],selected[0],null,'MUSIC_U=secret']).length,1);
});
test('outline palette accepts only safe colors and keeps fill, border and emphasis choices separate',()=>{
 const p=normalizePreferences({lyricsFont:'outline',lyricsEmphasisFont:'outline',lyricsColor:'#F3F0DF',lyricsOutlineColor:'#A72E51'});assert.equal(p.lyricsFont,'outline');assert.equal(p.lyricsOutlineColor,'#a72e51');assert.equal(p.lyricsColor,'#f3f0df');assert.equal(p.lyricsEmphasisFont,'outline');assert.equal(normalizePreferences({lyricsOutlineColor:'url(x)'}).lyricsOutlineColor,'#294571');
});
