import {storedRemoteTrack} from './cloud-music.js';

export const DRAFT_STORAGE='cadovell:import-draft:v1';
export const IMPORT_LIMIT=100;
// Persist only selected-song metadata, never account credentials, lyrics or audio URLs.
export function importSongMetadata(value){
 const track=storedRemoteTrack(value);
 if(!track||track.provider!=='netease')return null;
 const {id,provider,remoteId,neteaseSongId,title,artist,album,cover,durationHint}=track;
 return {id,provider,remoteId,title,artist,album,cover,durationHint,...(neteaseSongId?{neteaseSongId}:{})};
}
export function normalizeImportDraft(input){
 const seen=new Set();
 return (Array.isArray(input)?input:[]).map(importSongMetadata).filter(song=>{
  if(!song||seen.has(song.id)||seen.size>=IMPORT_LIMIT)return false;
  seen.add(song.id);return true;
 });
}
export function loadImportDraft(){
 try {
  const saved=localStorage.getItem(DRAFT_STORAGE)??localStorage.getItem('musly:import-draft:v1')??localStorage.getItem('musly:listening-queue:v1');
  return normalizeImportDraft(JSON.parse(saved));
 } catch {return [];}
}
export function saveImportDraft(items){try{localStorage.setItem(DRAFT_STORAGE,JSON.stringify(normalizeImportDraft(items)));return true;}catch{return false;}}

// All-or-nothing metadata import. Preserve indices, local associations and prepared lyrics.
export function planSongImport(tracks,input){
 const selected=normalizeImportDraft(input),saved=tracks.filter(t=>t.provider&&!t.accountLibrary&&!t.publicPlaylist);
 const extra=selected.filter(s=>!saved.some(t=>t.id===s.id));
 if(saved.length+extra.length>IMPORT_LIMIT)return {error:`iPod 最多保存 ${IMPORT_LIMIT} 首平台歌曲，请先移除一些歌曲。`};
 const byId=new Map(selected.map(s=>[s.id,s]));
 const result=tracks.map(t=>{
  const song=byId.get(t.id);
  return song?{...t,accountLibrary:false,...(song.neteaseSongId?{neteaseSongId:song.neteaseSongId}:{})}:t;
 });
 const added=selected.filter(s=>!tracks.some(t=>t.id===s.id)).map(s=>({...storedRemoteTrack(s),accountLibrary:false,autoLyrics:true,lyricsStatus:'loading'}));
 return {tracks:[...result,...added],added,imported:extra.length};
}

export function planPublicPlaylist(tracks, playlist) {
  if (!Array.isArray(playlist?.songs) || !/^\d{1,16}$/.test(playlist.id)) {
    throw new Error('歌单信息不完整，请检查分享链接。');
  }
  const seen = new Set(tracks.map(track => track.id));
  const added = [];
  const provider = playlist.provider || 'netease';
  const publicPlaylist = {id: playlist.id, name: playlist.name};
  for (const row of playlist.songs) {
    if (row?.provider !== provider) continue;
    const song = storedRemoteTrack({...row, publicPlaylist, autoLyrics: true});
    if (!song?.publicPlaylist || seen.has(song.id)) continue;
    seen.add(song.id);
    added.push(song);
  }
  return {tracks: [...tracks, ...added], imported: added.length};
}
