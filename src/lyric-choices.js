// Store only transcript fingerprints and occurrence indices, never lyric text.
export const LYRIC_CHOICES_STORAGE='pocket:lyric-word-choices';
export function normalizeWordChoice(value){
  const indices=list=>[...new Set((Array.isArray(list)?list:[]).filter(n=>Number.isInteger(n)&&n>=0&&n<20000))].sort((a,b)=>a-b);
  return {mode:value?.mode==='manual'?'manual':'auto',indices:indices(value?.indices),colorMode:value?.colorMode==='manual'?'manual':'auto',colorIndices:indices(value?.colorIndices)};
}
export function lyricChoiceKey(track,words){
  let hash=2166136261;
  const identity=track.provider?`${track.provider}:${track.remoteId}`:`${track.title}|${track.artist}`;
  const value=identity+'|'+words.map(w=>`${w.text}\u001f${w.time}`).join('\u001e');
  for(const char of value){hash^=char.codePointAt(0);hash=Math.imul(hash,16777619);}
  return `${words.length}:${(hash>>>0).toString(16)}`;
}
export function loadWordChoices(){
  try{const value=JSON.parse(localStorage.getItem(LYRIC_CHOICES_STORAGE));return Array.isArray(value)?value.filter(v=>typeof v?.key==='string'&&v.key.length<80).slice(-64).map(v=>({key:v.key,...normalizeWordChoice(v)})):[];}catch{return [];}
}
export function saveWordChoices(choices){
  try{localStorage.setItem(LYRIC_CHOICES_STORAGE,JSON.stringify(choices.slice(-64)));return true;}catch{return false;}
}
