// Relative to the original face. Only the bundled outline font has a continuous weight axis.
export function normalizeWeight(value){
  return Number.isFinite(value)?Math.max(-100,Math.min(100,Math.round(value))):0;
}
export function lyricWeight(family,base,amount){
  return family?.includes('Cadovell Outline')?400+amount*(amount<0?3:5):base;
}
export function inkStyle(family,amount,paper='var(--lyrics-paper, white)'){
  if(!amount||family?.includes('Cadovell Outline'))return undefined;
  // Keep counters open on the ultra-light face and limit growth on large words.
  const thin=family?.includes('Cover raleway')?.004:.022;
  const width=Math.abs(amount)/100*(amount<0?thin:.047);
  return {WebkitTextStroke:'min(3px, '+width+'em) '+(amount<0?paper:'currentColor'),paintOrder:'fill stroke'};
}
