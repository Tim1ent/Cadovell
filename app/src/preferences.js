import { REVEALS } from './lyric-reveal.js';
import { clamp } from "./player.js";

export const FINISHES = [
  { id: "blue", name: "钴蓝", color: "#2268b3" },
  { id: "silver", name: "银色", color: "#bbc1c5" },
  { id: "black", name: "石墨黑", color: "#34383e" },
  { id: "pink", name: "玫瑰粉", color: "#d94b92" },
  { id: "green", name: "青苹果绿", color: "#83b836" },
  { id: "purple", name: "紫色", color: "#8667bb" },
];
export const WHEEL_SOUNDS = [
  { id: "classic", name: "经典咔嗒", detail: "清脆短促，熟悉的复古手感" },
  { id: "soft", name: "柔和轻触", detail: "低一些、轻一些，适合安静听歌" },
  { id: "wood", name: "木质拨轮", detail: "温暖干燥，像拨过一枚木齿" },
  { id: "digital", name: "电子脆音", detail: "明亮的双音，带一点数码年代感" },
];
export const LYRIC_MODES = [
  { id: "left", name: "机身居左" },
  { id: "center", name: "居中背景" },
  { id: "right", name: "机身居右" },
  { id: "inside", name: "屏内歌词" },
];
import {normalizeWeight} from './lyric-weight.js';
export const LYRIC_FONTS=[
  {id:'outline',name:'蓝边字幕 · 细长',family:'"Cadovell Outline", "Noto Sans SC", "Microsoft YaHei", sans-serif'},
  {id:'huiwen',name:'汇文明朝体 · 复古',family:'"Cadovell Huiwen", "Songti SC", SimSun, serif'},
  {id:'fusion-pixel-8',name:'缝合像素 8px',family:'"Fusion Pixel 8", "Noto Sans SC", "Microsoft YaHei", "PingFang SC", sans-serif'},
  {id:'neon',name:'霓虹街景 · 80s',family:'"Goldman", "Microsoft YaHei", "PingFang SC", sans-serif',weight:700},
  {id:'sans',name:'经典无衬线',family:'Arial, Helvetica, "Noto Sans SC", sans-serif'},
  {id:'mono',name:'打字机等宽',family:'"Courier New", Courier, monospace'},
  {id:'condensed',name:'Anton · 窄体海报',family:'"Anton", "Microsoft YaHei", sans-serif'},
];
// Recognition candidates stay out of the regular picker until selected or saved.
export const MATCH_FONTS=[
  ['poppins','Poppins 粗斜体'],['raleway','Raleway 极细'],['caveat','Caveat 手写'],
  ['mansalva','Mansalva · 随笔'],['gochi-hand','Gochi Hand · 圆笔'],['great-vibes','Great Vibes 花体'],['oswald','Oswald 粗窄'],
].map(([id,name])=>({id:'cover-'+id,name,family:'"Cover '+id+'", "Microsoft YaHei", sans-serif',latin:true})).concat([
  ...['Georgia','Verdana','Impact','Arial Black','Trebuchet MS','Comic Sans MS','Segoe Script','Palatino Linotype','Cambria','Garamond'].map(name=>({
    id:'cover-'+name.toLowerCase().replaceAll(' ','-'),name,family:'"'+name+'", "Microsoft YaHei", sans-serif',latin:true,local:true
  })),
  {id:'cover-times',name:'Times New Roman',family:'"Times New Roman", SimSun, serif',latin:true},
  {id:'cover-bold',name:'Arial Bold',family:'Arial, "Microsoft YaHei", sans-serif',weight:700,latin:true},
  {id:'cover-kai',name:'楷体',family:'KaiTi, STKaiti, "Cadovell Huiwen", serif',han:true},
  {id:'cover-fang',name:'仿宋',family:'FangSong, STFangsong, SimSun, serif',han:true},
  {id:'cover-song',name:'宋体',family:'SimSun, "Cadovell Huiwen", serif',han:true},
  {id:'cover-hei',name:'雅黑粗体',family:'"Microsoft YaHei", sans-serif',weight:700,han:true},
]);
export const ALL_FONTS=[...LYRIC_FONTS,...MATCH_FONTS];
const FONT_ALIASES={dm:'sans',system:'sans',verdana:'sans',yahei:'sans',times:'huiwen',palatino:'huiwen',song:'huiwen',serif:'huiwen',kai:'huiwen'};
export function canonicalFontId(value,fallback='sans'){const id=FONT_ALIASES[value]||value;return ALL_FONTS.some(f=>f.id===id)?id:fallback;}
export function normalizeFontFavorites(value){return [...new Set((Array.isArray(value)?value:[]).map(id=>canonicalFontId(id,null)).filter(Boolean))];}
export const LYRIC_COLOR_SWATCHES = {
  lyricsBackground: ['#ffffff', '#eee6d8', '#dce7df', '#dce5ef', '#eadbe2', '#191c20'],
  lyricsColor: ['#111111', '#293c36', '#284663', '#733e48', '#715533', '#f4f0e8'],
  lyricsOutlineColor: ['#294571', '#111111', '#f4f0e8', '#a34556', '#387963'],
};
export const normalizeLyricAxis=value=>Number.isFinite(value)?Math.round(clamp(value,.5,2)*100)/100:1;
const safeColor=(value,fallback)=>typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value)?value.toLowerCase():fallback;

function normalizeLyricSwatches(saved, colors) {
  return Object.fromEntries(Object.entries(LYRIC_COLOR_SWATCHES).map(([field, slots]) => {
    const group = saved?.[field];
    const custom = {};
    for (const slot of slots) {
      const color = safeColor(group?.custom?.[slot], null);
      if (color && color !== slot) custom[slot] = color;
    }
    // In older settings, a stock color also indicated the selected swatch.
    const current = group === undefined ? colors[field] : group?.selected;
    const selected = slots.includes(current) && (custom[current] ?? current) === colors[field] ? current : null;
    return [field, { selected, custom }];
  }));
}

export function selectLyricSwatch(prefs, field, slot) {
  const group = prefs.lyricSwatches[field];
  return {
    ...prefs,
    [field]: group.custom[slot] ?? slot,
    lyricSwatches: { ...prefs.lyricSwatches, [field]: { ...group, selected: slot } },
  };
}

export function setLyricPickerColor(prefs, field, value) {
  const color = safeColor(value, prefs[field]);
  const group = prefs.lyricSwatches[field];
  if (!group.selected) return { ...prefs, [field]: color };

  const custom = { ...group.custom };
  if (color === group.selected) delete custom[group.selected];
  else custom[group.selected] = color;
  return {
    ...prefs,
    [field]: color,
    lyricSwatches: { ...prefs.lyricSwatches, [field]: { ...group, custom } },
  };
}

export function applyLyricColorExample(prefs, colors) {
  const lyricSwatches = { ...prefs.lyricSwatches };
  for (const field of Object.keys(colors)) {
    lyricSwatches[field] = { ...lyricSwatches[field], selected: null };
  }
  return { ...prefs, ...colors, lyricSwatches };
}
export const DEFAULT_PREFERENCES = {
  volume: 0.15,
  clicks: true,
  finish: "blue",
  sound: "classic",
  soundVolume: 0.45,
  rotateKey: "R",
  lyricsEnabled: false,
  pureMode:false,
  lyricsMode: "left",
  mobileLyricsOrientation: "portrait",
  mobileLyricsInside: false,
  floatingOrientation: 'portrait',
  floatingSize: 1,
  floatingAuto: false,
  lyricsBackground:'#ffffff',lyricsColor:'#111111',lyricsFont:'sans',lyricsReveal:'instant',
  lyricsEmphasis:true,lyricsEmphasisMode:'mixed',lyricsAccent:'#c83245',lyricsEmphasisSeed:0,
  lyricsEmphasisScale:null,
  lyricsTextScale:1,lyricsWeight:0,lyricsEmphasisFont:'auto',
  fontFavorites:[],coverFonts:[],followCoverFont:false,
  lyricsOutlineColor:'#294571',
  lyricsScaleX:1,lyricsScaleY:1,
};
export function startupPreferences(stored) {
  const prefs = normalizePreferences(stored);
  prefs.volume = Math.min(prefs.volume, DEFAULT_PREFERENCES.volume);
  return prefs;
}
export function normalizePreferences(value) {
  const v = value && typeof value === "object" ? value : {};
  const colors = Object.fromEntries(Object.keys(LYRIC_COLOR_SWATCHES).map(field => [
    field, safeColor(v[field], DEFAULT_PREFERENCES[field]),
  ]));
  return {
    volume: Number.isFinite(v.volume) ? clamp(v.volume, 0, 1) : DEFAULT_PREFERENCES.volume,
    clicks: v.clicks !== false,
    lyricsEnabled: v.lyricsEnabled === true,
    pureMode:v.pureMode===true,
    ...colors,
    lyricSwatches: normalizeLyricSwatches(v.lyricSwatches, colors),
    lyricsScaleX:normalizeLyricAxis(v.lyricsScaleX),lyricsScaleY:normalizeLyricAxis(v.lyricsScaleY),
    lyricsFont:canonicalFontId(v.lyricsFont),
    lyricsReveal:REVEALS.some(([id])=>id===v.lyricsReveal)?v.lyricsReveal:'instant',
    fontFavorites:normalizeFontFavorites(v.fontFavorites),
    coverFonts:normalizeFontFavorites(v.coverFonts),followCoverFont:v.followCoverFont===true,
    lyricsEmphasis:v.lyricsEmphasis!==false,
    lyricsEmphasisScale:Number.isFinite(v.lyricsEmphasisScale)?Math.round(clamp(v.lyricsEmphasisScale,1.1,5)*10)/10:null,
    lyricsWeight:normalizeWeight(v.lyricsWeight),
    lyricsTextScale:Number.isFinite(v.lyricsTextScale)?Math.round(clamp(v.lyricsTextScale,.5,2)*100)/100:1,
    lyricsEmphasisFont:canonicalFontId(v.lyricsEmphasisFont,'auto'),
    lyricsEmphasisMode:['mixed','color','size'].includes(v.lyricsEmphasisMode)?v.lyricsEmphasisMode:'mixed',
    lyricsAccent:safeColor(v.lyricsAccent,'#c83245'),
    lyricsEmphasisSeed:Number.isSafeInteger(v.lyricsEmphasisSeed)&&v.lyricsEmphasisSeed>=0?v.lyricsEmphasisSeed>>>0:0,
    lyricsMode: LYRIC_MODES.some((m) => m.id === v.lyricsMode)
      ? v.lyricsMode
      : "left",
    mobileLyricsOrientation: v.mobileLyricsOrientation === "landscape" ? "landscape" : "portrait",
    mobileLyricsInside: v.mobileLyricsInside === true,
    floatingOrientation: v.floatingOrientation === 'landscape' ? 'landscape' : 'portrait',
    floatingSize: [0, 1, 2].includes(v.floatingSize) ? v.floatingSize : 1,
    floatingAuto: v.floatingAuto === true,
    finish: FINISHES.some((f) => f.id === v.finish) ? v.finish : "blue",
    sound: WHEEL_SOUNDS.some((s) => s.id === v.sound) ? v.sound : "classic",
    soundVolume: Number.isFinite(v.soundVolume)
      ? clamp(v.soundVolume, 0, 1)
      : 0.45,
    rotateKey:
      typeof v.rotateKey === "string" && /^[A-BD-RT-Z]$/i.test(v.rotateKey)
        ? v.rotateKey.toUpperCase()
        : "R",
  };
}
export function nextPreset(list, current) {
  return list[(list.findIndex((item) => item.id === current) + 1) % list.length]
    .id;
}
