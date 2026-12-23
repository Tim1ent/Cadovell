import {useLayoutEffect,useRef} from 'react';
import {ArrowClockwise} from '@phosphor-icons/react';
import {ALL_FONTS as LYRIC_FONTS} from './preferences.js';
import {REVEALS,revealWord} from './lyric-reveal.js';

import {inkStyle,lyricWeight} from './lyric-weight.js';
export function LyricRevealPicker({weight=0,value,onChange,fontId}){
  const font=LYRIC_FONTS.find(f=>f.id===fontId);
  const sampleWords=font?.latin?['Feel ','the ','beat']:['让','歌词','跟着','节拍'];
  const sample=useRef(null);
  function play(){
    [...sample.current.children].forEach((node,i)=>{
      node.getAnimations().forEach(a=>a.cancel());
      revealWord(node,value,{delay:i*310,preview:true});
    });
  }
  useLayoutEffect(play,[value,fontId]);
  return <div className="reveal-picker">
    <label className="lyric-font-picker"><span>逐词显现</span>
      <select aria-label="逐词显现方式" value={value} onChange={event=>onChange(event.target.value)}>
        {REVEALS.map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select>
    </label>
    <button type="button" className="reveal-preview" onClick={play} aria-label="重播逐词显现预览">
      <span ref={sample} style={{fontFamily:font?.family,fontWeight:lyricWeight(font?.family,font?.weight||400,weight),...inkStyle(font?.family,weight,'#2c2d2f')}} aria-hidden="true">{sampleWords.map(word=><span key={word}>{word}</span>)}</span>
      <ArrowClockwise size={15}/>
    </button>
  </div>;
}
