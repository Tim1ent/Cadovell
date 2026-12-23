import { appendLyricWord } from './lyrics.js';
import { transferWordTiming } from './lyric-word-matching.js';
export const referenceText = words => words.reduce((text,w)=>w.breakBefore&&text?text+' '+w.text:appendLyricWord(text,w),'');
// Attention uses encoder frames (20ms), not mel frames (10ms).
export const whisperFrameCount=(samples,hopLength=160,maxFrames=1500)=>Math.max(1,Math.min(maxFrames,Math.floor(samples/(hopLength*2))));
export function trimReferenceSilence(audio,window,sampleRate=16000){
  const from=Math.floor(window.from*sampleRate),until=Math.floor(window.until*sampleRate),step=Math.round(sampleRate*.02);
  const energies=[];
  for(let start=from;start<until;start+=step){let energy=0;const end=Math.min(until,start+step);for(let i=start;i<end;i++)energy+=audio[i]**2;energies.push(Math.sqrt(energy/(end-start)));}
  const threshold=Math.max(.00001,Math.max(...energies)*.001);
  const first=energies.findIndex(e=>e>=threshold),last=energies.findLastIndex(e=>e>=threshold);
  if(first<0)throw new Error('这段原歌词对应音频接近静音，无法定位人声。');
  return {...window,from:Math.max(window.from,(from+first*step)/sampleRate-.04),until:Math.min(window.until,(from+(last+1)*step)/sampleRate+.08)};
}
export function referenceWindows(words,duration,withinTokenBudget=()=>true) {
  if (!words?.length) throw new Error('未取得匹配的原歌词，无法计算词时间。');
  if (words.some(w=>!Number.isFinite(w.time))) {
    if (duration>28) throw new Error('这份原歌词缺少逐行时间，需要匹配带行时间的歌词版本。');
    return [{words,from:0,until:duration}];
  }
  const lines=[];
  words.forEach((word,i)=>{
    if (!i || word.breakBefore)lines.push({start:word.time,words:[]});
    lines.at(-1).words.push(word);
  });
  const windows=[];
  for(let i=0;i<lines.length;){
    let j=i+1;
    while(j<lines.length && lines[j].start-lines[i].start<18){
      const text=referenceText(lines.slice(i,j+1).flatMap(l=>l.words));
      if(text.length>=260 || !withinTokenBudget(text))break;
      j++;
    }
    const from=Math.max(0,lines[i].start-1);
    const until=Math.min(duration,from+29,j<lines.length?lines[j].start:duration);
    if(until<=from)throw new Error('歌词行时间超出音频范围，可能不是同一录音版本。');
    windows.push({words:lines.slice(i,j).flatMap(l=>l.words),from,until});i=j;
  }
  return windows;
}
export function fixedTokenProcessor(tokens,eos) {
  let initial;
  const logProbabilities=[];
  const processor=(inputIds,scores)=>{
    initial ??= inputIds[0].length;
    const position=inputIds[0].length-initial;
    const target=position<tokens.length?tokens[position]:eos;
    if(position<tokens.length){
      const values=scores.data;let max=-Infinity,sum=0;
      for(const v of values)max=Math.max(max,v);
      for(const v of values)sum+=Math.exp(v-max);
      logProbabilities.push(values[target]-max-Math.log(sum));
    }
    scores.data.fill(-Infinity);scores.data[target]=0;return scores;
  };
  processor.confidence=()=>Math.exp(logProbabilities.reduce((n,v)=>n+v,0)/Math.max(1,logProbabilities.length));
  processor.prefixLength=()=>initial;
  return processor;
}
export function referenceTokenTimingResult(tokenizer,tokens,times,window,confidence) {
  const norm=(text)=>text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}\uFFFD]/gu,'');
  if(tokens.length!==times.length || times.some(t=>!Number.isFinite(t)))throw new Error('原词的模型时间不完整，已保留平台原文。');
  const text=norm(tokenizer.decode(tokens,{skip_special_tokens:true}));
  if(text!==norm(referenceText(window.words)))throw new Error('对齐文本与原歌词不一致，已保留平台原文。');
  const charTimes=[];let previous=0,pending;
  for(let i=0;i<tokens.length;i++){
    const piece=tokenizer.decode([tokens[i]],{skip_special_tokens:true});
    const length=norm(tokenizer.decode(tokens.slice(0,i+1),{skip_special_tokens:true})).length;
    if(length>previous){
      for(let c=previous;c<length;c++)charTimes[c]=pending ?? times[i];
      previous=length;pending=undefined;
    }else if(piece.includes('\uFFFD') || norm(piece).length)pending ??= times[i];
  }
  let position=0;
  const chunks=window.words.map(word=>{
    const time=charTimes[position];position+=norm(word.text).length;
    return {text:word.text,timestamp:[time,time]};
  });
  return referenceTimingResult({chunks},window,confidence);
}
export function referenceTimingResult(output,window,confidence) {
  const timed=(output.chunks || []).flatMap(chunk=>{
    const start=chunk.timestamp?.[0];
    return Number.isFinite(start) && start>=0 && start<=window.until-window.from
      ? [{text:chunk.text || '',time:window.from+start}] : [];
  });
  const aligned=transferWordTiming(window.words,timed);
  if(!aligned){
    const error=new Error('原歌词未完整对齐，已保留平台原文。');
    error.details={from:window.from,until:window.until,referenceWords:window.words.length,validChunks:timed.length,providedChunks:output.chunks?.length,times:output.chunks?.map(c=>c.timestamp?.[0])};throw error;
  }
  if(!Number.isFinite(confidence) || confidence<.005)throw new Error('原歌词与人声匹配度不足，可能不是同一录音版本。');
  if(aligned.some((word,i)=>i>0 && word.time<aligned[i-1].time))throw new Error('词时间顺序冲突，平台原文已保留。');
  const collapsed=aligned.slice(1).filter((w,i)=>w.time===aligned[i].time).length;
  if(aligned.length>3 && collapsed/(aligned.length-1)>=.5){const error=new Error('词时间过度重合，暂无法可靠定位；平台原文已保留。');error.details={times:aligned.map(w=>w.time),confidence,from:window.from,until:window.until};throw error;}
  return {words:aligned,method:'reference-alignment',preservedReference:true,confidence};
}
