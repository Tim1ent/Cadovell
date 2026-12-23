const ordered=words=>words.every((w,i)=>Number.isFinite(w.time) && (!i || w.time>=words[i-1].time));
export function hasSeamConflict(left,right){return !!left.length && !!right.length && right[0].time<left.at(-1).time;}

// Recompute both sides from shared audio; never sort, shift or clamp bad times.
export async function repairReferenceSeam(left,right,leftWindow,rightWindow,align){
  if(!hasSeamConflict(left.words,right.words))return {left,right,repaired:false};
  let leftStart=leftWindow.words.findLastIndex(w=>w.breakBefore);
  leftStart=Math.max(0,leftStart);
  let rightCount=rightWindow.words.findIndex((w,i)=>i>0 && w.breakBefore);
  if(rightCount<0)rightCount=rightWindow.words.length;
  const words=[...leftWindow.words.slice(leftStart),...rightWindow.words.slice(0,rightCount)];
  const from=Math.max(leftWindow.from,words[0].time-1);
  const until=rightCount<rightWindow.words.length?rightWindow.words[rightCount].time:rightWindow.until;
  if(!Number.isFinite(from) || until<=from || until-from>29)throw new Error('歌词边界跨度过长，暂无法可靠对齐；平台原文已保留。');
  const joint=await align({from,until,words});
  const expected=words.map(w=>w.text);
  if(joint.words.length!==words.length || joint.words.some((w,i)=>w.text!==expected[i]))throw new Error('边界对齐未保留完整原词。');
  const split=left.words.length-leftStart;
  const a={...left,words:[...left.words.slice(0,leftStart),...joint.words.slice(0,split)]};
  const b={...right,words:[...joint.words.slice(split),...right.words.slice(rightCount)]};
  if(!ordered([...a.words,...b.words]))throw new Error('歌词边界仍无法可靠定位，平台原文已保留。');
  return {left:a,right:b,repaired:true};
}

export function referenceLogitConfidence(logits,tokens,prefix){
  const vocab=logits.dims.at(-1);let sum=0;
  if(logits.dims[1]<prefix+tokens.length-1)throw new Error('原词声学结果不完整。');
  for(let i=0;i<tokens.length;i++){
    const start=(prefix-1+i)*vocab;let max=-Infinity,total=0;
    for(let k=0;k<vocab;k++)max=Math.max(max,logits.data[start+k]);
    for(let k=0;k<vocab;k++)total+=Math.exp(logits.data[start+k]-max);
    sum+=logits.data[start+tokens[i]]-max-Math.log(total);
  }
  return Math.exp(sum/Math.max(1,tokens.length));
}
