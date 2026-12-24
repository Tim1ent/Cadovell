import { hasWordOnsets, parseLyrics, lyricWordParts, normalizeLyricOffset } from "./lyrics.js";
import {cleanTimedLyricText,cleanLyricRows,lyricLineContent} from './lyric-content.js';
export const LYRIC_TIMING_VERSION = 2;
export const MAX_LYRIC_TEXT = 150000;
export function parseAlignedJson(text,engine='tifa-native-v1'){
  const native=engine==='tifa-native-v1';
  const data=JSON.parse(text);
  if(!Array.isArray(data.words)||!data.words.length||data.words.length>10000)throw new Error('本机词时间无效。');
  if(data.words.some(row=>!Array.isArray(row)||typeof row[0]!=='string'||!row[0].trim()||row[0].length>1000))throw new Error('本机原歌词无效。');
  const words=[];let last=-1,unresolvedWords=0,pendingBreak=false,pendingUnknown=false;
  for(const row of cleanLyricRows(data.words,row=>row[0],row=>row[3])){
    if(!Array.isArray(row)||typeof row[0]!=='string'||!row[0].trim()||row[0].length>1000)throw new Error('本机原歌词无效。');
    pendingBreak ||= !!row[3];
    if(native && row[1]===null){unresolvedWords++;pendingUnknown=true;continue;}
    const hasEnd=Number.isFinite(row[2])&&row[2]>row[1];
    if(!Number.isFinite(row[1])||row[1]<0||row[1]<last||native&&!hasEnd)throw new Error('本机词时间顺序无效。');
    last=row[1];words.push({text:row[0],time:row[1],...(hasEnd?{end:row[2]}:{}),breakBefore:pendingBreak,
      ...(typeof row[4]==='boolean'?{spaceBefore:row[4]}:{}),...(pendingUnknown?{gapUnknown:true}:{})});pendingBreak=false;pendingUnknown=false;
  }
  if(!words.length)throw new Error('尚未定位到可靠词时间。');
  return {words,kind:'word',granularity:'word',approximate:false,unresolvedWords,experimental:native};
}
const ALIGNED_ENGINES=['tifa-native-v1','browser-multilingual-v1'];
const ORIGINS = ["manual", "sidecar", "embedded", "aligned", "netease", "qq"];
function platformTimedText(source, track) {
  const contentOf = lyricLineContent;
  const lines = source.text
    .split(/\r?\n/)
    .filter(
      (line) =>
        !/^\s*(?:作词|作曲|编曲|混音|录音|制作人|词|曲|词曲|[词曲]版权管理方|录音作品及MV版权|联合出品|出品监制|Lyrics? by|Compos(?:er|ed by)|Written by)\s*[:：]/i.test(
          contentOf(line),
        ),
    );
  const first = lines.find((line) => /^\[\d+[:,]\d+/.test(line));
  const norm = (value) =>
    typeof value === "string"
      ? value
          .normalize("NFKC")
          .toLowerCase()
          .replace(/[\s\p{P}\p{S}]/gu, "")
      : "";
  const content = first ? contentOf(first) : "";
  const header =
    norm(track.title) &&
    norm(track.artist) &&
    (norm(content) === norm(`${track.title} ${track.artist}`) ||
      norm(content) === norm(`${track.artist} ${track.title}`));
  return lines.filter((line) => !header || line !== first).join("\n");
}
export function parseYrc(text) {
  const words = [];
  let group = 0,
    coarse = false;
  for (const line of cleanTimedLyricText(text).split(/\r?\n/)) {
    if (!/^\[\d+,\d+\]/.test(line)) continue;
    let first = true;
    for (const token of line.matchAll(
      /\((\d+),(\d+),\d+\)(.*?)(?=\(\d+,\d+,\d+\)|$)/g,
    )) {
      const pieces = lyricWordParts(token[3]);
      if (pieces.length > 1) coarse = true;
      pieces.forEach((part, i) =>
        words.push({
          ...part,
          time: Number(token[1]) / 1000,
          end:(Number(token[1])+Number(token[2]))/1000,
          breakBefore: first && i === 0,
          ...(pieces.length > 1
            ? { coarseGroup: group, groupStart: i === 0 }
            : {}),
        }),
      );
      if (pieces.length) first = false;
      group++;
    }
  }
  if (!words.length || words.length > 20000)
    throw new Error("逐词歌词时间标记无效。");
  words.sort((a, b) => a.time - b.time);
  return {
    words,
    kind: "word",
    approximate: false,
    granularity: coarse ? "segment" : "word",
  };
}
export function attachTrackLyrics(track) {
  const raw = track.lyricsSource;
  const fallback = [
    "loading",
    "unavailable",
    "instrumental",
    "untimed",
  ].includes(track.lyricsStatus)
    ? track.lyricsStatus
    : "unavailable";
  if (
    !raw ||
    !ORIGINS.includes(raw.origin) ||
    !["lrc", "yrc", "plain", "json"].includes(raw.format) ||
    (raw.format==='json' && (raw.origin!=='aligned'||!ALIGNED_ENGINES.includes(raw.engine))) ||
    typeof raw.text !== "string" ||
    !raw.text.trim() ||
    raw.text.length > MAX_LYRIC_TEXT
  )
    return {
      lyricsStatus: fallback,
      lyricsChecked: track.lyricsChecked === true,
    };
  const source = {
    format: raw.format,
    text: raw.text,
    origin: raw.origin,
    ...(raw.format==='json'?{engine:raw.engine}:{}),
    timingVersion:
      raw.timingVersion === LYRIC_TIMING_VERSION ? LYRIC_TIMING_VERSION : 1,
    label:
      typeof raw.label === "string" ? raw.label.slice(0, 120) : "自动导入歌词",
    ...(typeof raw.remoteId === "string" &&
    /^[a-zA-Z0-9]{1,20}$/.test(raw.remoteId)
      ? { remoteId: raw.remoteId }
      : {}),
  };
  const reference=raw.referenceSource;
  if (reference && ['netease','qq','manual','sidecar','embedded'].includes(reference.origin) && ['lrc','yrc','plain'].includes(reference.format)
    && typeof reference.text==='string' && reference.text.length<=MAX_LYRIC_TEXT) {
    source.referenceSource={format:reference.format,origin:reference.origin,text:reference.text,label:typeof reference.label==='string'?reference.label.slice(0,120):'原歌词',
      ...(typeof reference.remoteId==='string'&&/^[a-zA-Z0-9]{1,20}$/.test(reference.remoteId)?{remoteId:reference.remoteId}:{})};
  }
  if (source.format === "plain")
    return {
      lyricsSource: source,
      lyricsStatus: "untimed",
      lyricsChecked: true,
    };
  try {
    const timedText = ["netease", "qq"].includes(source.origin)
      ? platformTimedText(source, track)
      : source.text;
    const parsed =
      source.format === 'json' ? parseAlignedJson(timedText,source.engine) : source.format === "yrc"
        ? parseYrc(timedText)
        : parseLyrics(timedText, track.durationHint || 0);
    if (parsed.granularity === 'word' && !hasWordOnsets(parsed.words)) {
      if (source.format === 'json') throw Error('词时间重叠');
      parsed.granularity = 'segment';
    }
    return {
      lyricsSource: source,
      lyricsStatus: "ready",
      lyricsChecked: true,
      lyrics: {
        ...parsed,
        filename: source.label,
        origin: source.origin,
        automatic: !["manual", "sidecar", "aligned"].includes(source.origin),
      },
    };
  } catch {
    if (source.referenceSource) return attachTrackLyrics({ ...track, lyricsSource: source.referenceSource });
    return { lyricsSource: source, lyricsStatus: "unavailable", lyricsChecked: true };
  }
}
export function mergeTrackLyrics(current, patch) {
  const next = {
    ...current,
    ...patch,
    lyricOffsetMs: normalizeLyricOffset(
      current.lyricOffsetMs ?? patch.lyricOffsetMs,
    ),
  };
  const hasTimedLyrics = !!current.lyrics?.words?.length;
  const hasPlainLyrics = current.lyricsSource?.format === "plain" && !!current.lyricsSource.text?.trim();
  const hasReplacement = patch.lyrics?.words?.length ||
    (patch.lyricsSource?.format === "plain" && patch.lyricsSource.text?.trim());
  const protectedLyrics = hasTimedLyrics &&
    ["manual", "sidecar", "embedded", "aligned"].includes(current.lyricsSource?.origin);
  if (
    (protectedLyrics && !(current.lyrics?.granularity !== "word" && patch.lyrics?.granularity === "word")) ||
    (current.lyrics?.granularity === "word" && patch.lyrics?.granularity !== "word") ||
    (hasTimedLyrics && !patch.lyrics?.words?.length) ||
    (hasPlainLyrics && !hasReplacement)
  )
    return {
      ...next,
      lyrics: current.lyrics,
      lyricsSource: current.lyricsSource,
      lyricsStatus: hasTimedLyrics ? "ready" : "untimed",
    };
  return next;
}
export function lyricTimingLabel(track) {
  if (track.lyrics?.kind === "demo") return "排版演示";
  if(track.lyrics?.experimental)return `本机逐词试用${track.lyrics.unresolvedWords?` · ${track.lyrics.unresolvedWords}词待复核`:''}`;
  return track.lyrics?.granularity === "word"
    ? "逐词时间同步"
    : "等待逐词时间";
}
export function lyricStatusText(track) {
  if (track.lyricsStatus === "loading") return "正在随歌曲获取歌词…";
  if (track.lyrics?.kind === "demo") return "内置排版演示";
  if (track.lyrics?.words?.length && track.lyrics.granularity !== "word") return track.autoLyricsState?.stage === "error" ? "逐词对齐未完成" : "等待逐词对齐";
  if (track.lyrics?.words?.length) return track.lyrics.filename || "歌词已就绪";
  if (track.lyricsStatus === "instrumental") return "纯音乐，无歌词";
  if (track.lyricsStatus === "untimed")
    return `${track.lyricsSource?.label || "内嵌歌词"} · 缺少时间标记`;
  return "暂无可用歌词，可手动补充";
}
