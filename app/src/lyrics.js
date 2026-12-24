import {cleanTimedLyricText} from './lyric-content.js';
const TIME_SOURCE = "(\\d{1,3}):(\\d{2}(?:[.:]\\d{1,3})?)";
function seconds(minutes, value) {
  return Number(minutes) * 60 + Number(value.replace(/:(\d+)$/, ".$1"));
}
const unspaced = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
const segmenters = new Map();
const dictionaryLocale = text => {
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return 'ja';
  if (/\p{Script=Thai}/u.test(text)) return 'th';
  if (/\p{Script=Lao}/u.test(text)) return 'lo';
  if (/\p{Script=Khmer}/u.test(text)) return 'km';
  if (/\p{Script=Myanmar}/u.test(text)) return 'my';
  return 'zh';
};
export function segmentLyricWords(text) {
  if (typeof Intl.Segmenter !== 'function') return [];
  const locale = dictionaryLocale(text);
  if (!segmenters.has(locale)) segmenters.set(locale, new Intl.Segmenter(locale, { granularity: 'word' }));
  return segmenters.get(locale).segment(text);
}
export function lyricWordParts(text) {
  const result = [];
  for (const chunk of text.matchAll(/\S+/gu)) {
    const value=chunk[0];
    const leadingSpace=chunk.index>0;
    if (!unspaced.test(value) || typeof Intl.Segmenter !== 'function') {
      result.push({text:value,...(result.length || leadingSpace?{spaceBefore:true}:{})});
      continue;
    }
    const start=result.length;
    let prefix='';
    for (const {segment,isWordLike} of segmentLyricWords(value)) {
      if (isWordLike) {
        result.push({text:prefix+segment,...(result.length===start?(leadingSpace?{spaceBefore:true}:{}):{spaceBefore:false})});
        prefix='';
      } else if (result.length===start || prefix || /^[\p{Ps}\p{Pi}]/u.test(segment)) prefix+=segment;
      else result.at(-1).text+=segment;
    }
    if(prefix && result.length>start)result.at(-1).text+=prefix;
    else if(prefix)result.push({text:prefix,...(leadingSpace?{spaceBefore:true}:{})});
  }
  return result;
}
export const lyricTokens = text => lyricWordParts(text).map(word=>word.text);
export function appendLyricWord(line, value) {
  const {text:word,spaceBefore}=typeof value==='string'?{text:value}:value;
  if (!line) return word;
  const adjacentUnspaced=/[\p{L}\p{M}]\p{M}*$/u.exec(line)?.[0] || '';
  const inferred=!(unspaced.test(adjacentUnspaced)&&unspaced.test(Array.from(word)[0]||'') || /^[,.;:!?،؛؟，。！？；：、…]/u.test(word));
  return line + ((spaceBefore??inferred)?' ':'') + word;
}

export function parseLyrics(text, _duration = 0) {
  const entries = [];
  let enhanced = false;
  for (const line of cleanTimedLyricText(text).replace(/^\uFEFF/, "").split(/\r?\n/u)) {
    const stamps = [
      ...line.matchAll(new RegExp("\\[" + TIME_SOURCE + "\\]", "g")),
    ];
    if (!stamps.length) continue;
    const tags = [
      ...line.matchAll(new RegExp("<" + TIME_SOURCE + ">([^<]*)", "g")),
    ];
    if (tags.length) {
      enhanced = true;
      for (const [index, tag] of tags.entries())
        entries.push({
          time: seconds(tag[1], tag[2]),
          text: tag[3].replace(/\[.*?\]/g, ""),
          breakBefore: index === 0,
        });
    } else {
      const value = line.replace(/\[.*?\]/g, "").trim();
      for (const stamp of stamps)
        entries.push({
          time: seconds(stamp[1], stamp[2]),
          text: value,
          breakBefore: true,
        });
    }
  }
  entries.sort((a, b) => a.time - b.time);
  const words = [];
  let coarse = false;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i],
      tokens = lyricWordParts(entry.text);
    if (!tokens.length) continue;
    if (tokens.length > 1) coarse = true;
    tokens.forEach((word, j) =>
      words.push({
        ...word,
        breakBefore: j === 0 && entry.breakBefore,
        time: Math.max(0, entry.time),
        ...(tokens.length > 1 ? { coarseGroup: i, groupStart: j === 0 } : {}),
      }),
    );
  }
  if (!words.length) throw new Error("未找到有效的时间标记，请导入 LRC 歌词。");
  if (words.length > 20000) throw new Error("歌词太长，请选择较小的歌词文件。");
  words.sort((a, b) => a.time - b.time);
  return {
    words,
    kind: enhanced ? "word" : "line",
    approximate: false,
    granularity: coarse ? (enhanced ? "segment" : "line") : "word",
  };
}
export const normalizeLyricOffset = (value) =>
  Number.isFinite(value)
    ? Math.round(Math.max(-5000, Math.min(5000, value)))
    : 0;
// Positive calibration delays the text; it never changes or restarts audio.
export const lyricClock = (mediaTime, offsetMs = 0) =>
  Math.max(0, Number.isFinite(mediaTime) ? mediaTime : 0) -
  normalizeLyricOffset(offsetMs) / 1000;

export function wordIndexAt(words, time) {
  let lo = 0,
    hi = words.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (words[mid].time <= time) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

// Only independently timed words can be sent to any lyric display.
export function hasWordOnsets(words) {
  return !!words?.length && words.every((w,i) => Number.isFinite(w.time) && w.time >= 0 &&
    (!i || w.time > words[i-1].time) && w.coarseGroup == null &&
    typeof w.text === 'string' && lyricWordParts(w.text).length === 1);
}

// Display silence uses supplied word ends; legacy LRC gets a short reading hold.
// This never modifies word onsets or seeks the recording.
export function interludeBetween(previous,next){
  if(!previous || !next || next.gapUnknown)return null;
  const end=Number.isFinite(previous.end)&&previous.end>previous.time?previous.end:previous.time+1.8;
  return next.time-end>=6?{start:end,end:next.time}:null;
}
export function lyricInterlude(words,time){
  const i=wordIndexAt(words,time),gap=interludeBetween(words[i],words[i+1]);
  return !!gap && time>=gap.start && time<gap.end;
}

// Page boundaries are independent of the playback direction, so seeking is reversible.
export function paginateLyrics(
  words,
  width,
  height,
  lineHeight,
  measure,
  inkHeight = lineHeight,
  respectBreaks = true,
) {
  const rows = Math.max(
    1,
    Math.floor((height - inkHeight + 0.5) / lineHeight) + 1,
  );
  const pages = [];
  let lines = [],
    line = [],
    lineText = "",
    start = 0;
  let atomicEnd = -1;
  function projectedRows(from, to) {
    let completed = lines.length,
      current = lineText;
    for (let n = from; n < to; n++) {
      if (
        current &&
        ((respectBreaks && words[n].breakBefore) ||
          measure(appendLyricWord(current, words[n])) > width + 0.25)
      ) {
        completed++;
        current = "";
      }
      const occupied = Math.max(
        1,
        Math.ceil(measure(words[n].text) / Math.max(1, width)),
      );
      if (occupied > 1) {
        completed += occupied;
        current = "";
      } else current = appendLyricWord(current, words[n]);
    }
    return completed + (current ? 1 : 0);
  }
  function finishLine() {
    if (line.length) {
      lines.push(line);
      line = [];
      lineText = "";
    }
  }
  function finishPage() {
    finishLine();
    if (lines.length) {
      pages.push({ start, end: lines.flat().at(-1) + 1, lines });
      lines = [];
    }
  }
  for (let i = 0; i < words.length; i++) {
    if(i && interludeBetween(words[i-1],words[i])){finishPage();start=i;}
    if (words[i].groupStart) {
      atomicEnd = i + 1;
      while (
        atomicEnd < words.length &&
        words[atomicEnd].coarseGroup === words[i].coarseGroup
      )
        atomicEnd++;
      if ((line.length || lines.length) && projectedRows(i, atomicEnd) > rows) {
        finishPage();
        start = i;
      }
    }
    const atomic = i < atomicEnd;
    const candidate = appendLyricWord(lineText, words[i]);
    if (
      line.length &&
      ((respectBreaks && words[i].breakBefore) ||
        measure(candidate) > width + 0.25)
    ) {
      finishLine();
      if (lines.length >= rows && !atomic) {
        finishPage();
        start = i;
      }
    }
    // An unusually long word can occupy several rows instead of escaping the surface.
    const occupied = Math.max(
      1,
      Math.ceil(measure(words[i].text) / Math.max(1, width)),
    );
    if (
      !line.length &&
      lines.length &&
      lines.length + occupied > rows &&
      !atomic
    ) {
      finishPage();
      start = i;
    }
    line.push(i);
    lineText = appendLyricWord(lineText, words[i]);
    if (occupied > 1) {
      finishLine();
      for (let n = 1; n < (atomic ? occupied : Math.min(occupied, rows)); n++)
        lines.push([]);
      if (lines.length >= rows && !atomic) {
        finishPage();
        start = i + 1;
      }
    }
    if (i + 1 === atomicEnd && lines.length + (line.length ? 1 : 0) >= rows) {
      finishPage();
      start = i + 1;
    }
  }
  finishPage();
  return pages;
}

export const DEMO_LYRICS = {
  kind: "demo",
  approximate: false,
  words: [
    "hold the",
    "light let",
    "the night",
    "pass us by",
    "soft waves",
    "carry us",
    "back home",
    "until",
    "the morning",
    "opens every",
    "window we",
    "keep a little",
    "ocean in",
    "our hands",
    "and let the",
    "silence find",
    "its way",
  ]
    .flatMap((line) =>
      lyricTokens(line).map((text, i) => ({ text, breakBefore: i === 0 })),
    )
    .map((word, i) => ({
      ...word,
      time: i === 0 ? 0 : i * 1.2 + (i >= 15 ? 1 : 0),
    })),
};

export function lyricViewport(width, height) {
  if (width < 650 && width <= height) return "phone-portrait";
  if (width <= 1050 && height <= 550 && width > height) return "phone-landscape";
  return "desktop";
}

function phoneLyricLayout(width, height, mode, landscape, pureMode) {
  // Keep the toolbar's 70px rail and the logo outside the typesetting area.
  const left = 14;
  const top = pureMode ? 14 : 62;
  const horizontalTools = import.meta.env?.MODE==='mobile' && width<=height;
  const roomWidth = width - left - (pureMode || horizontalTools ? 14 : 90);
  const roomHeight = height - top - 16;
  const deviceWidth = landscape ? 676 : 300;
  const deviceHeight = landscape ? 300 : 676;
  const side = mode === "left" || mode === "right";
  const below = mode === "below";
  const gap = below ? 14 : 18;
  const widthLimit = side ? roomWidth * 0.46 : mode === "center" ? roomWidth * 0.62 : roomWidth;
  const heightLimit = below ? roomHeight * 0.52 : roomHeight;
  const scale = Math.min(1.08, widthLimit / deviceWidth, heightLimit / deviceHeight);
  const bodyWidth = deviceWidth * scale;
  const bodyHeight = deviceHeight * scale;
  const y = top + (below ? bodyHeight : roomHeight) / 2;
  let x = left + roomWidth / 2;
  let area = null;

  if (below) {
    area = { left, top: top + bodyHeight + gap, width: roomWidth, height: roomHeight - bodyHeight - gap, align: "left" };
  } else if (side) {
    const dockLeft = mode === "left";
    x = dockLeft ? left + bodyWidth / 2 : left + roomWidth - bodyWidth / 2;
    area = {
      left: dockLeft ? left + bodyWidth + gap : left,
      top: y - bodyHeight / 2,
      width: roomWidth - bodyWidth - gap,
      height: bodyHeight,
      align: dockLeft ? "left" : "right",
    };
  } else if (mode === "center") {
    area = { left, top: y - bodyHeight / 2, width: roomWidth, height: bodyHeight, align: "left" };
  }

  const font = area ? Math.min(area.width * 0.17, area.height * (below ? 0.16 : 0.29)) : 43.2;
  const emphasisArea = mode === "center" ? { top, height: roomHeight } : null;
  return { mode, scale, x, y, area, emphasisArea, font, lineHeight: font * 1.2 };
}

export function lyricLayout(width, height, mode, landscape, pureMode = false) {
  const screen = lyricViewport(width, height);
  if (screen === "phone-portrait") {
    const effective = landscape && mode === "below" ? "below" : "inside";
    return phoneLyricLayout(width, height, effective, landscape, pureMode);
  }
  if (screen === "phone-landscape") return phoneLyricLayout(width, height, mode, landscape, pureMode);

  const effective = mode;
  const long = 676,
    short = 300;
  let scale,
    x = width / 2,
    y = height / 2,
    area = null;
  if (effective === "left" || effective === "right") {
    const gutter = width * 0.119;
    const column = Math.min(((height - 56) * short) / long, width * 0.38);
    scale = landscape
      ? column / long
      : Math.min((height - 56) / long, column / short);
    const deviceWidth = (landscape ? long : short) * scale;
    x =
      effective === "left"
        ? gutter + deviceWidth / 2
        : width - gutter - deviceWidth / 2;
    const edge = gutter + deviceWidth + 56;
    const textWidth = Math.max(180, width - edge - width * 0.125);
    area = {
      left: effective === "left" ? edge : width - edge - textWidth,
      top: y - (landscape ? short : long) * scale / 2,
      width: textWidth,
      height: (landscape ? short : long) * scale,
      align: effective === "right" ? "right" : "left",
    };
  } else {
    const maxH = height - (height < 600 ? (landscape ? 100 : 150) : 160);
    scale = landscape
      ? Math.min(
          width * 0.62,
          width - 80,
          (maxH * long) / short,
        ) / long
      : Math.min(height * 0.8, maxH, ((width - 64) * long) / short) / long;
    if (height < 550) y = height * 0.54;
    if (effective === "center")
      area = {
        left: 40,
        top: y - (landscape ? short : long) * scale / 2,
        width: width - 80,
        height: (landscape ? short : long) * scale,
        align: "left",
      };
  }
  const font = area
    ? Math.min(
        height * (effective === "center" ? 0.2 : 0.112),
        area.width * 0.21,
      )
    : 43.2;
  const emphasisTop = pureMode ? 24 : Math.min(84, Math.max(62, height * 0.1));
  const emphasisArea = effective === "center"
    ? { top: emphasisTop, height: Math.max(1, height - emphasisTop - 28) }
    : null;
  return {
    mode: effective,
    scale,
    x,
    y,
    area,
    emphasisArea,
    font,
    lineHeight: font * (effective === "center" ? 1.13 : 1.27),
  };
}
