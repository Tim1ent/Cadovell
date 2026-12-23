export const FAVORITES_STORAGE='cadovell:song-favorites:v1';
export function songFavoriteKey(track){
 if(!track||typeof track.id!=='string')return null;
 if(track.provider&&track.remoteId)return `remote:${track.provider}:${track.remoteId}`;
 if(track.local)return `local:${track.localIdentity||track.id}`;
 return `demo:${track.id}`;
}
export function normalizeSongFavorites(value){return [...new Set((Array.isArray(value)?value:[]).filter(k=>typeof k==='string'&&k.length<=600&&/^(remote:(netease|qq|kugou):|local:|demo:)/.test(k)))].slice(0,2000);}
export function loadSongFavorites(){
 try {
  const saved=localStorage.getItem(FAVORITES_STORAGE)??localStorage.getItem('musly:song-favorites:v1');
  return normalizeSongFavorites(JSON.parse(saved));
 } catch {return [];}
}
export function saveSongFavorites(value){try{localStorage.setItem(FAVORITES_STORAGE,JSON.stringify(normalizeSongFavorites(value)));return true;}catch{return false;}}
export function isSongFavorite(favorites,track){return favorites.includes(songFavoriteKey(track));}
export function toggleSongFavorite(favorites,track){const key=songFavoriteKey(track);return !key?favorites:favorites.includes(key)?favorites.filter(k=>k!==key):normalizeSongFavorites([...favorites,key]);}
