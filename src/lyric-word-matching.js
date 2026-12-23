export function transferWordTiming(reference, timed) {
  const norm=(s)=>s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu,'');
  const original=reference.map(w=>norm(w.text)),supplied=timed.map(w=>norm(w.text));
  if (!original.join('') || original.join('')!==supplied.join('')) return null;
  let position=0,remotePosition=0,index=0;
  return reference.map((word,i)=>{
    while(index<timed.length-1 && position>=remotePosition+supplied[index].length)remotePosition+=supplied[index++].length;
    const result={...word,time:timed[index].time};position+=original[i].length;return result;
  });
}
