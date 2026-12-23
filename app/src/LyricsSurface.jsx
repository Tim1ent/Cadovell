import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  appendLyricWord,
  wordIndexAt,
  lyricClock,
  lyricInterlude,
  lyricCueText,
} from "./lyrics.js";
import {cleanLyricRows, cleanTimedLyricText} from './lyric-content.js';
import {emphasisPlan,lyricColorPlan,lyricWordCandidates} from './lyric-emphasis.js';
import {paginateEmphasizedLyrics} from './lyric-layout.js';
import {neonMetrics,neonStretch} from './neon-lettering.js';
import {revealWord,transformsWord} from './lyric-reveal.js';
import {NeonWord} from './NeonWord.jsx';
import {ALL_FONTS as LYRIC_FONTS,normalizeLyricAxis} from './preferences.js';
const firstStrongLetter = /[\p{L}\u200e\u200f]/u;
const rtlLetter = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Adlam}\p{Script=Samaritan}\p{Script=Mandaic}\u200f]/u;
const rowText = (words,line) => line.reduce((text,n)=>appendLyricWord(text,words[n]),'');

function fillRowWidth(width, inkWidth, inkStart = 0) {
  if (width <= 0 || inkWidth <= 0) return {};
  const inset = Math.min(4, width * .01);
  const scaleX = (width - 2 * inset) / inkWidth;
  return {
    left: inset - inkStart * scaleX,
    transform: `scaleX(${scaleX})`,
    transformOrigin: 'left top',
  };
}

import {inkStyle,lyricWeight} from './lyric-weight.js';
export function LyricsSurface({
  weight=0,
  words: rawWords,
  audioRef,
  time,
  playing,
  style,
  emphasisArea,
  className = "",
  onImport,
  flow = false,
  alignEdges = false,
  emptyLabel = "加入这首歌的歌词",
  untimedText,
  offsetMs = 0,
  granularity = "word",
  processingLabel,
  timingActionLabel,
  automatic = false,
  emphasis = false,
  reveal = 'instant',
  emphasisMode = 'mixed',
  emphasisSeed = '',
  emphasisSelection='auto',
  emphasisIndices=[],
  colorSelection='auto',
  colorIndices=[],
  emphasisScale=null,
  normalScale=1,
  scaleX=1,scaleY=1,
  emphasisFont='auto',
  emphasisBaseSize,
  accent = '#c83245',
}) {
  const words=useMemo(()=>cleanLyricRows(rawWords||[]),[rawWords]);
  const plainText = useMemo(() => untimedText ? cleanTimedLyricText(untimedText).trim() : "", [untimedText]);
  const hasWordTiming = words.length > 0 && granularity === "word";
  const coarseTiming = words.length > 0 && !hasWordTiming;
  const fallbackLabel = coarseTiming
    ? (granularity === "segment" ? "原歌词 · 分段同步" : "原歌词 · 逐行同步")
    : plainText ? "原歌词 · 未同步" : "";
  const hasRtl=useMemo(()=>words.some(w=>rtlLetter.test(w.text)),[words]);
  const candidates = useMemo(() => emphasis && hasWordTiming ? lyricWordCandidates(words) : [], [words, emphasis, hasWordTiming]);
  const wholeWords = useMemo(() => emphasisSelection === 'auto'
    ? new Map(candidates.map(({ start, end }) => [start, end]))
    : undefined, [candidates, emphasisSelection]);
  const effects=useMemo(()=>emphasisPlan(words,{enabled:emphasis&&granularity==='word',mode:emphasisMode,key:emphasisSeed,selection:emphasisSelection,selected:emphasisIndices,candidates}),[words,emphasis,emphasisMode,emphasisSeed,granularity,emphasisSelection,emphasisIndices,candidates]);
  const colors=useMemo(()=>lyricColorPlan(words,effects,{enabled:emphasis&&granularity==='word',mode:emphasisMode,selection:colorSelection,selected:colorIndices}),[words,effects,emphasis,granularity,emphasisMode,colorSelection,colorIndices]);
  const alignToBounds = alignEdges || className.includes('page-lyrics');
  const fillEmphasis=flow&&effects.includes('size');
  const axisX=hasWordTiming?normalizeLyricAxis(scaleX):1,axisY=hasWordTiming?normalizeLyricAxis(scaleY):1;
  const surfaceStyle={...style,fontWeight:lyricWeight(style?.fontFamily,style?.fontWeight,weight),...(fillEmphasis?emphasisArea:null),fontSize:style?.fontSize*normalScale,
    lineHeight:`${parseFloat(style?.lineHeight)*normalScale}px`};
  const ref = useRef(null),
    metrics = useRef(null),
    [pages, setPages] = useState([]),
    [interlude,setInterlude]=useState(false),
    [index, setIndex] = useState(() =>
      wordIndexAt(words, lyricClock(time, offsetMs)),
    );
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || !hasWordTiming) return;
    const document = element.ownerDocument;
    const view = document.defaultView;
    if (!view) return;
    const canvas = document.createElement("canvas"),
      context = canvas.getContext("2d"),
      displayContext=document.createElement('canvas').getContext('2d');
    let alive = true;
    function measure() {
      if (!alive) return;
      const computed = view.getComputedStyle(element);
      context.font = `${computed.fontWeight} ${computed.fontSize} ${computed.fontFamily}`;
      const ink=context.measureText('Hg国');
      const lineHeight=parseFloat(computed.lineHeight),fontSize=parseFloat(computed.fontSize);
      const inkHeight=ink.actualBoundingBoxAscent+ink.actualBoundingBoxDescent;
      const normalFont = context.font;
      const normalMetrics = text => {
        context.font = normalFont;
        const glyph = context.measureText(text);
        const ascent = Math.max(ink.actualBoundingBoxAscent, glyph.actualBoundingBoxAscent);
        const descent = Math.max(ink.actualBoundingBoxDescent, glyph.actualBoundingBoxDescent);
        return { ascent, inkHeight: ascent + descent, lineHeight };
      };
      const selected=LYRIC_FONTS.find(f=>f.id===emphasisFont);
      // The neon canvas positions separate words left-to-right. Use shaped
      // DOM text for bidirectional lyrics, including enlarged words.
      const neon=!hasRtl&&(selected?selected.id==='neon':computed.fontFamily.includes('Goldman'));
      const largeFamily=selected?.family||computed.fontFamily,largeWeight=selected?lyricWeight(largeFamily,selected.weight||400,weight):computed.fontWeight;
      const largeSize=selected?(emphasisBaseSize??style.fontSize)*(neon?.45:1):style.fontSize;
      const largeLineHeight=parseFloat(style.lineHeight)/style.fontSize*largeSize;
      const stretch=neon?neonStretch(displayContext):1;
      const display=(text,scale=1)=>neonMetrics(displayContext,text,largeSize*scale,stretch);
      displayContext.font=`${largeWeight} ${largeSize}px ${largeFamily}`;
      const largeReference=displayContext.measureText('Hg国');
      const largeMetrics=text=>{
        if(neon)return display(text);
        displayContext.font=`${largeWeight} ${largeSize}px ${largeFamily}`;
        const glyph=displayContext.measureText(text),ascent=Math.max(largeReference.actualBoundingBoxAscent,glyph.actualBoundingBoxAscent),descent=Math.max(largeReference.actualBoundingBoxDescent,glyph.actualBoundingBoxDescent);
        return {inkHeight:ascent+descent,lineHeight:largeLineHeight,ascent,descent};
      };
      metrics.current={context,width:element.clientWidth,align:computed.textAlign,lineHeight,fontSize,fontWeight:computed.fontWeight,fontFamily:computed.fontFamily,neon,display,largeFamily,largeWeight,largeSize,largeLineHeight,largeFontId:selected?.id||(neon?'neon':'auto')};
      const slots=Math.max(1,Math.floor((element.clientHeight-inkHeight)/lineHeight)+1);
      const pitch=alignToBounds&&slots>1?(element.clientHeight-inkHeight)/(slots-1):lineHeight;
      setPages(paginateEmphasizedLyrics({words,width:element.clientWidth,height:element.clientHeight,lineHeight,
        measure:(text,scale,large)=>{
          if(neon&&large)return display(text,scale).width;
          if(large){displayContext.font=`${largeWeight} ${largeSize*scale}px ${largeFamily}`;return displayContext.measureText(text).width;}
          context.font=`${computed.fontWeight} ${fontSize*scale}px ${computed.fontFamily}`;
          return context.measureText(text).width;
        },inkHeight:effects.includes('size')||alignToBounds?inkHeight:fontSize,
        respectBreaks:!flow,effects,gap:pitch-inkHeight,fillEmphasis,
        normalMetrics,largeMetrics,wholeWords,
        emphasisScale:emphasisScale??(neon?3:1.5),fitWordsToWidth:fillEmphasis||neon||emphasisScale!==null||!!selected}));
      context.font=`${computed.fontWeight} ${fontSize}px ${computed.fontFamily}`;
    }
    const resize = new view.ResizeObserver(measure);
    resize.observe(element);
    measure();
    document.fonts.ready.then(measure);
    const selected=LYRIC_FONTS.find(f=>f.id===emphasisFont);
    const loads=[document.fonts.load(`${selected?(selected.weight||400):(style?.fontWeight||400)} 100px ${selected?.family||style?.fontFamily}`)];
    if(selected?.id==='neon'||(!selected&&style?.fontFamily?.includes('Goldman')))loads.push(
      document.fonts.load('400 100px "Cadovell Neon Display"'),document.fonts.load('400 100px Anton'));
    Promise.allSettled(loads).then(measure);
    document.fonts.addEventListener("loadingdone", measure);
    return () => {
      alive = false;
      resize.disconnect();
      document.fonts.removeEventListener("loadingdone", measure);
    };
  }, [words, hasWordTiming, hasRtl, style?.fontSize, style?.lineHeight,style?.fontFamily,style?.fontWeight,style?.textAlign, flow,effects,fillEmphasis,wholeWords,alignToBounds,emphasisScale,normalScale,emphasisFont,emphasisBaseSize,axisX,axisY,weight]);
  useLayoutEffect(() => {
    setIndex(
      wordIndexAt(
        words,
        lyricClock(audioRef.current?.currentTime ?? time, offsetMs),
      ),
    );
    setInterlude(lyricInterlude(words,lyricClock(audioRef.current?.currentTime ?? time,offsetMs)));
  }, [words, time, audioRef, offsetMs]);
  useEffect(() => {
    if (!playing || !words.length) return;
    const view = ref.current?.ownerDocument.defaultView;
    if (!view) return;
    let frame;
    const update = () => {
      setInterlude(lyricInterlude(words,lyricClock(audioRef.current?.currentTime ?? 0,offsetMs)));
      const next = wordIndexAt(
        words,
        lyricClock(audioRef.current?.currentTime ?? 0, offsetMs),
      );
      setIndex((v) => (v === next ? v : next));
      frame = view.requestAnimationFrame(update);
    };
    update();
    return () => view.cancelAnimationFrame(frame);
  }, [playing, words, audioRef, offsetMs]);
  const page = useMemo(() => {
    const current = pages.find(p => index >= p.start && index < p.end) || pages[0];
    return current?.end <= words.length ? current : undefined;
  }, [pages, index, words.length]);
  const newestWord=useRef(null);
  const lastCue=useRef({words,index:-1});
  useLayoutEffect(()=>{
    if(!newestWord.current && words[index] && !interlude)return;
    const prior=lastCue.current;
    lastCue.current={words,index};
    const node=newestWord.current;
    if(!node || !playing || !hasWordTiming || interlude || reveal==='instant' ||
       prior.words!==words || index!==prior.index+1 || !words[index])return;
    const clock=lyricClock(audioRef.current?.currentTime??time,offsetMs);
    if(Math.abs(clock-words[index].time)>.12 || audioRef.current?.seeking)return;
    const animation=revealWord(node,reveal,{gap:words[index+1]?.time-words[index].time || .4});
    return ()=>animation?.cancel();
  },[index,words,reveal,playing,hasWordTiming,interlude,offsetMs,audioRef,!!page]);
  const waitingForCue = interlude && Number.isFinite(words[index]?.end);
  const cueText = useMemo(() => {
    if (!coarseTiming) return plainText;
    return waitingForCue ? "" : lyricCueText(words, index);
  }, [coarseTiming, index, waitingForCue, words, plainText]);
  const visible = !hasWordTiming || interlude ? []
    : page?.lines.map((line) => line.filter((i) => i <= index)) || [];
  function rowStyle(row, fillWidth, direction) {
    const placement = page?.lineLayouts?.[row];
    const m = metrics.current;
    if (!m || !placement) return undefined;
    const { scale, top, wraps, large, ascent } = placement;
    const full = rowText(words, page.lines[row]);
    if (large && m.neon) {
      const display = m.display(full, scale);
      return {
        position: 'absolute', top, left: 0, width: '100%', height: display.inkHeight,
        fontSize: m.largeSize * scale, lineHeight: 'normal',
        ...(fillWidth ? fillRowWidth(m.width, display.width) : {}),
      };
    }
    const fontSize = (large ? m.largeSize : m.fontSize) * scale;
    const lineHeight = (large ? m.largeLineHeight : m.lineHeight) * scale;
    const fontFamily = large ? m.largeFamily : m.fontFamily;
    const fontWeight = large ? m.largeWeight : m.fontWeight;
    m.context.save();
    m.context.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
    m.context.textAlign = 'left';
    m.context.direction = direction;
    const ink = m.context.measureText(full);
    m.context.restore();
    const boxAscent = ink.fontBoundingBoxAscent ?? fontSize * .9;
    const boxDescent = ink.fontBoundingBoxDescent ?? fontSize * .25;
    const cssBaseline = (lineHeight - boxAscent - boxDescent) / 2 + boxAscent;
    const width = large ? Math.min(m.width, ink.width + 1) : m.width;
    const left = m.align === 'right' ? m.width - width : m.align === 'center' ? (m.width - width) / 2 : 0;
    const inkWidth = ink.actualBoundingBoxLeft + ink.actualBoundingBoxRight;
    const inkStart = (direction === 'rtl' ? width - ink.width : 0) - ink.actualBoundingBoxLeft;
    return {
      position: 'absolute', top: top + ascent * scale - cssBaseline, left, width,
      whiteSpace: wraps === 1 ? 'nowrap' : 'normal', textAlign: large ? 'start' : undefined,
      fontFamily, fontWeight, fontSize, lineHeight: `${lineHeight}px`,
      ...(fillWidth ? fillRowWidth(m.width, inkWidth, inkStart) : {}),
    };
  }
  function neonRowWords(row, fillWidth){
    const m=metrics.current,placement=page?.lineLayouts?.[row];
    if(!m?.neon||!placement?.large)return null;
    const full=rowText(words,page.lines[row]),group=m.display(full,placement.scale);
    const aligned=fillWidth?0:m.align==='right'?m.width-group.width:m.align==='center'?(m.width-group.width)/2:0;
    const result=new Map();let prefix='';
    for(const n of page.lines[row]){
      const joined=appendLyricWord(prefix,words[n]),fragment=joined.slice(prefix.length),word=m.display(fragment,placement.scale),before=m.display(prefix,placement.scale);
      const top=(group.ascent-word.ascent)*group.stretch;
      result.set(n,{metrics:{...word,bandHeight:group.inkHeight,bandOffset:top},style:{position:'absolute',left:aligned+before.advance-word.left+group.left,top}});
      prefix=joined;
    }
    return result;
  }
  useLayoutEffect(() => {
    if (ref.current) {ref.current.scrollTop = 0;ref.current.parentElement.scrollTop=0;}
  }, [page?.start]);
  const EmptyAction = onImport ? 'button' : 'p';
  return (
    <div
      className={`lyrics-surface ${className}`}
      style={surfaceStyle}
      role="region"
      aria-label={fallbackLabel || "逐词歌词"}
      aria-live="off"
      data-reveal={reveal} data-page-start={page?.start ?? 0}
      data-word-index={index}
      data-timing={fallbackLabel && !coarseTiming ? "untimed" : granularity}
      data-offset-ms={offsetMs}
      data-interlude={coarseTiming ? waitingForCue : interlude}
      data-emphasis={emphasis&&granularity==='word'}
      data-expanded-emphasis={fillEmphasis||undefined}
      data-scale-x={axisX} data-scale-y={axisY}
    >
      <div ref={ref} className="lyrics-typeset" style={{position:'absolute',left:0,top:0,width:`${100/axisX}%`,height:`${100/axisY}%`,transform:`scale(${axisX},${axisY})`,transformOrigin:'top left'}}>
      {fallbackLabel ? (
        <div className="lyric-fallback">
          <span className="lyric-fallback-label">{fallbackLabel}</span>
          {cueText && <p className="lyric-fallback-text" style={inkStyle(style?.fontFamily,weight)} dir="auto" tabIndex={0}>{cueText}</p>}
        </div>
      ) : !words.length && (processingLabel || automatic) ? (
        <p className="lyrics-empty" role="status">{processingLabel || timingActionLabel || (emptyLabel === '纯音乐，无歌词' ? emptyLabel : '正在准备歌词…')}</p>
      ) : words.length ? (
        visible.map((line, row) => {
          const placement=page.lineLayouts?.[row];
          const large=placement?.large;
          const fillWidth=fillEmphasis&&large&&placement.wraps===1;
          const neonWords=neonRowWords(row, fillWidth);
          const stroke=inkStyle(large?metrics.current?.largeFamily:metrics.current?.fontFamily,weight);
          const direction=hasRtl&&rtlLetter.test(firstStrongLetter.exec(rowText(words,page.lines[row]))?.[0]||'')?'rtl':'ltr';
          return line.length ? (
            <div className="lyric-line" dir={direction} data-lettering={(large?metrics.current?.largeFamily:metrics.current?.fontFamily)?.includes('Cadovell Outline')?'outline':undefined} data-large-font={large?metrics.current?.largeFontId:undefined} data-neon-row={metrics.current?.neon&&large||undefined} data-size-row={large||placement?.scale>1||undefined} style={rowStyle(row, fillWidth, direction)} key={`${page.start}-${row}`}>
              {line.map((n, i) => {
                const previous = i ? words[line[i - 1]].text : "";
                const neon=neonWords?.get(n);
                const inline=hasRtl||placement?.wraps>1;
                const box=transformsWord(reveal)&&!inline&&!neon;
                return (
                  <span className="lyric-word" data-inline={inline||undefined} ref={n===index?newestWord:null} key={n} data-time={words[n].time} data-emphasis={large?'size':effects[n]||undefined} data-accent={colors[n]||undefined} style={{...(neon?{}:stroke),...(colors[n]?{color:accent}:{}),...(box?{display:'inline-block',whiteSpace:'pre'}:{}),...neon?.style}}>
                    {neon
                      ?<NeonWord metrics={neon.metrics} weight={weight}/>
                      :appendLyricWord(previous, words[n]).slice(previous.length)}
                  </span>
                );
              })}
            </div>
          ) : null;
        })
      ) : (
        <EmptyAction className="lyrics-empty" onClick={onImport}>
          {timingActionLabel || emptyLabel}
        </EmptyAction>
      )}
      </div>
    </div>
  );
}
