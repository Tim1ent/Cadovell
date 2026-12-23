import { appendLyricWord, interludeBetween, segmentLyricWords } from './lyrics.js';

// Limit standalone characters to familiar nominal words.
const SINGLE_NOUNS = new Set('人心梦风雨雪霜云雾霞露虹雷电夜昼天地山水海河湖江泉溪岛岸沙石岩土泥路桥街巷城村乡屋家门窗灯火月日星光影花草树叶枝根竹林田野鸟鱼船帆舟车马牛羊蝶蜂琴伞钟鼓剑书纸笔酒茶杯碗衣衫鞋手眼眉脸泪血骨唇耳肩歌声诗画字魂春夏秋冬');
const normalize=text=>String(text).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const contentBounds = /[\p{L}\p{N}](?:[\s\S]*[\p{L}\p{M}\p{N}])?/u;

export function lyricWordCandidates(words) {
  const candidates = [];
  let line = '', starts = new Map(), ends = new Map();
  function finishLine() {
    if (!line) return;
    for (const { segment, index, isWordLike } of segmentLyricWords(line)) {
      if (!isWordLike) continue;
      const start = starts.get(index);
      const end = ends.get(index + segment.length);
      if (start === undefined || end === undefined || end <= start) continue;
      const text = normalize(segment);
      const single = Array.from(text).length === 1;
      const adverbialLight = text === '光' && /^光(?:[是说想看听顾会靠有])/.test(line.slice(index));
      if (!/\p{L}/u.test(text) || (single && (!SINGLE_NOUNS.has(text) || adverbialLight))) continue;
      candidates.push({ start, end, text, single });
    }
    line = '';
    starts = new Map();
    ends = new Map();
  }
  for (const [i, word] of words.entries()) {
    if (word.breakBefore || interludeBetween(words[i - 1], word)) finishLine();
    line = appendLyricWord(line, word);
    const content = word.text.match(contentBounds);
    if (!content) continue;
    const from = line.length - word.text.length + content.index;
    starts.set(from, i);
    ends.set(from + content[0].length, i + 1);
  }
  finishLine();
  return candidates;
}

function random(key) {
  let hash = 2166136261;
  for (const char of String(key)) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d);
  return ((hash ^ (hash >>> 15)) >>> 0) / 4294967296;
}

export function emphasisPlan(words, { enabled=true, mode='mixed', seed=0, key='', selection='auto', selected=[], candidates } = {}) {
  const plan = Array(words.length).fill(null);
  if (!enabled || !words.length) return plan;
  const eligible = candidates ?? lyricWordCandidates(words);
  let blockStart = 0;
  let blockEnd = 0;
  let candidateIndex = 0;
  while (blockStart < words.length) {
    blockEnd = blockStart + 1;
    while (blockEnd < words.length && blockEnd - blockStart < 12 &&
      !words[blockEnd].breakBefore && !interludeBetween(words[blockEnd - 1], words[blockEnd])) blockEnd++;
    const ranked = [];
    while (candidateIndex < eligible.length && eligible[candidateIndex].start < blockEnd) {
      const word = eligible[candidateIndex++];
      // An arbitrary block limit must never split a real word.
      blockEnd = Math.max(blockEnd, word.end);
      const score = random(`${key}|${seed}|${word.start}|${word.text}`) + (word.single ? 0 : .4);
      ranked.push({ ...word, score });
    }
    ranked.sort((a, b) => b.score - a.score);
    const chosen = [];
    const limit = Math.min(2, Math.max(1, Math.round((blockEnd - blockStart) / 7)));
    for (const word of ranked) {
      if (chosen.length >= limit) break;
      if (chosen.some(other => word.start <= other.end && other.start <= word.end)) continue;
      chosen.push(word);
      const effect = mode === 'mixed' ? (random(`effect|${key}|${seed}|${word.start}`) < .5 ? 'color' : 'size') : mode;
      if (selection !== 'manual' || effect !== 'size') plan.fill(effect, word.start, word.end);
    }
    blockStart = blockEnd;
  }
  if (selection === 'manual') {
    for(const i of selected)if(Number.isInteger(i)&&i>=0&&i<words.length&&normalize(words[i].text))plan[i]='size';
  }
  return plan;
}
const rgb=color=>[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)/255);
const luminance=color=>rgb(color).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
export function accentForPaper(accent,paper){
  const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
  if(contrast(accent,paper)>=4.5)return accent;
  const target=luminance(paper)>.35?'#111111':'#ffffff',from=rgb(accent),to=rgb(target);
  for(let amount=.1;amount<=1.01;amount+=.1){const color='#'+from.map((v,i)=>Math.round((v+(to[i]-v)*Math.min(1,amount))*255).toString(16).padStart(2,'0')).join('');if(contrast(color,paper)>=4.5)return color;}
  return target;
}
export const EMPHASIS_SCALE=1.5;

// A mixed emphasis can enlarge and color the same word. Geometry stays in
// emphasisPlan; changing only an accent must not repaginate or reselect words.
export const emphasisUsesAccent=(effect,mode)=>effect==='color'||(effect==='size'&&mode==='mixed');

// Manual color is an independent paint layer: never change size, pages or onsets.
export function lyricColorPlan(words,effects,{enabled=true,mode='mixed',selection='auto',selected=[]}={}){
  const chosen=new Set(selected);
  return words.map((word,i)=>enabled&&(selection==='manual'
    ?chosen.has(i)&&Number.isFinite(word.time)&&!!normalize(word.text)
    :emphasisUsesAccent(effects[i],mode)));
}
