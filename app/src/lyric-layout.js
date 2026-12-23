import {appendLyricWord, interludeBetween, paginateLyrics} from './lyrics.js';
import {EMPHASIS_SCALE} from './lyric-emphasis.js';

// Ordinary text retains its original width and gap. Only enlarged words need
// an enlarged row and additional ink height; adjacent enlarged words share
// that row only when they fit, with their original individual onsets retained.
export function paginateEmphasizedLyrics({words,width,height,lineHeight,measure,inkHeight,
  respectBreaks=true,effects=[],gap=lineHeight-inkHeight,normalMetrics,largeMetrics,emphasisScale=EMPHASIS_SCALE,
  fitWordsToWidth=false,fillEmphasis=false,wholeWords}) {
  if(!normalMetrics&&!effects.includes('size'))return paginateLyrics(words,width,height,lineHeight,
    text=>measure(text,1),inkHeight,respectBreaks);
  const rows=[];
  const rowGap = Math.max(0, gap);
  const wrapWidth = normalMetrics ? Math.max(1, width - 1) : width + .25;
  let indices=[],text='',continueEmphasis=false;
  function extentOf(row) {
    const sizes=row.sizes||{inkHeight,lineHeight};
    return (sizes.inkHeight+(row.wraps-1)*sizes.lineHeight)*row.scale;
  }
  function addRow(row) {
    if(fillEmphasis){
      const previous=rows.at(-1);
      const gapBefore=previous&&interludeBetween(words[previous.indices.at(-1)],words[row.indices[0]]);
      const top=previous&&!gapBefore?previous.bottom+rowGap:0;
      const extent=extentOf(row);
      row.bottom=top+extent<=height+.5?top+extent:extent;
    }
    rows.push(row);
  }
  function finish(){
    if(indices.length){
      const sizes=normalMetrics?.(text)||{inkHeight,lineHeight};
      const row=normalMetrics ? fitRow(text,1,sizes,false) : {scale:1,wraps:wrappedLines(text,1),sizes};
      addRow({indices,...row});
    }
    indices=[];text='';
  }
  function wrappedLines(value,scale,large=false){
    if(measure(value,scale,large)<=wrapWidth)return 1;
    let count=1,current='';
    const graphemes=typeof Intl.Segmenter==='function'
      ?Array.from(new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(value),s=>s.segment)
      :Array.from(value);
    for(const char of graphemes){
      if(current&&measure(current+char,scale,large)>wrapWidth){count++;current='';}
      current+=char;
    }
    return count;
  }
  function fitRow(value, scale, sizes, large) {
    let wraps = wrappedLines(value, scale, large);
    for (let attempt = 0; attempt < 12; attempt++) {
      const extent = extentOf({ sizes, wraps, scale });
      if (extent <= height + .5) break;
      scale *= Math.min(.95, Math.max(.1, height) / extent);
      wraps = wrappedLines(value, scale, large);
    }
    return { scale, wraps, sizes };
  }
  for(let i=0;i<words.length;i++){
    const word=words[i];
    if(i&&interludeBetween(words[i-1],word)){
      finish();
      continueEmphasis=false;
    }
    const anchor=effects[i]==='size';
    const wordEnd = wholeWords?.get(i);
    if (wholeWords && !wordEnd) continueEmphasis = false;
    if(anchor||continueEmphasis){
      finish();
      const end = wordEnd ?? i + 1;
      const group = Array.from({ length: end - i }, (_, offset) => i + offset);
      const value = group.reduce((text, index) => appendLyricWord(text, words[index]), '');
      const large=(typeof largeMetrics==='function'?largeMetrics(value):largeMetrics)||{inkHeight,lineHeight};
      // Leave a small subpixel/rounding allowance for the real DOM line box.
      const desiredScale=fitWordsToWidth||wordEnd?Math.min(emphasisScale,Math.max(1,width-2)/Math.max(.001,measure(value,1,true))):emphasisScale;
      const fit=fitRow(value,desiredScale,large,true);
      const {scale,wraps}=fit;
      const previous=rows.at(-1);
      if(previous?.large&&previous.indices.at(-1)===i-1&&previous.wraps===1&&wraps===1&&
        !(respectBreaks&&word.breakBefore)&&!interludeBetween(words[i-1],word)){
        const joined=previous.indices.concat(group),value=joined.reduce((s,n)=>appendLyricWord(s,words[n]),'');
        let commonScale=Math.min(previous.scale,scale);
        // Do not shrink a phrase simply to squeeze a second word onto the row.
        if(measure(value,commonScale,true)<=Math.max(1,width-2)+.25){
          const sizes=(typeof largeMetrics==='function'?largeMetrics(value):largeMetrics)||{inkHeight,lineHeight};
          commonScale=Math.min(commonScale,Math.max(.1,height)/sizes.inkHeight);
          const row={indices:joined,scale:commonScale,wraps:1,large:true,sizes};
          // An extra word can join only if the new ink still fits on this page.
          if(anchor||previous.bottom-extentOf(previous)+extentOf(row)<=height+.5){
            rows.pop();
            addRow(row);
            continueEmphasis=fillEmphasis;
            i = end - 1;
            continue;
          }
        }
      }
      const row={indices:group,...fit,large:true};
      if(anchor||!previous||previous.bottom+rowGap+extentOf(row)<=height+.5){
        addRow(row);
        continueEmphasis=fillEmphasis;
        i = end - 1;
        continue;
      }
      continueEmphasis=false;
    }
    const candidate=appendLyricWord(text,word);
    if(indices.length&&((respectBreaks&&word.breakBefore)||measure(candidate,1)>wrapWidth))finish();
    indices.push(i);text=appendLyricWord(text,word);
    if(measure(text,1)>wrapWidth)finish();
  }
  finish();
  const pages=[];let lines=[],lineLayouts=[],bottom=0;
  function finishPage(){
    if(!lines.length)return;
    pages.push({start:lines[0][0],end:lines.at(-1).at(-1)+1,lines,lineLayouts});
    lines=[];lineLayouts=[];bottom=0;
  }
  for(const row of rows){
    const first=row.indices[0],previous=first?words[first-1]:null;
    const extent=extentOf(row);
    let top=lines.length?bottom+rowGap:0;
    if(lines.length&&(interludeBetween(previous,words[first])||top+extent>height+.5)){
      finishPage();top=0;
    }
    lines.push(row.indices);
    lineLayouts.push({top,scale:row.scale,wraps:row.wraps,ascent:row.sizes?.ascent,...(row.large?{large:true}:{})});
    bottom=top+extent;
  }
  finishPage();return pages;
}
