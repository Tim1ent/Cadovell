export const PROVIDER_NAMES = { netease: "网易云音乐", qq: "QQ 音乐", kugou: "酷狗音乐" };
import { attachTrackLyrics } from "./track-lyrics.js";
import { normalizeLyricOffset } from "./lyrics.js";
import { retryRequest } from "./request-retry.js";
export const REMOTE_STORAGE = "pocket:remote-tracks";
const NETEASE_SONG_ID = /^[a-f0-9]{32}$/i;
const REMOTE_ID = {
  netease: /^(?:\d{1,16}|[a-fA-F0-9]{32})$/,
  qq: /^[a-zA-Z0-9]{10,20}$/,
  kugou: /^[a-z0-9]{4,24}$/,
};

export function platformSongUrl(provider, id) {
  if (!Object.hasOwn(REMOTE_ID, provider) || typeof id !== "string" || !REMOTE_ID[provider].test(id)) return null;
  if (provider === "kugou") return `https://www.kugou.com/mixsong/${id}.html`;
  if (provider === "qq") return `https://y.qq.com/n/ryqq/songDetail/${id}`;
  return /^\d{1,16}$/.test(id) ? `https://music.163.com/song?id=${id}` : null;
}

export function storedRemoteTrack(value) {
  if (
    !value ||
    !Object.hasOwn(REMOTE_ID, value.provider) ||
    typeof value.remoteId !== "string" ||
    !REMOTE_ID[value.provider].test(value.remoteId)
  )
    return null;
  const clean = (v, fallback) =>
    typeof v === "string" && v.trim() ? v.slice(0, 160) : fallback;
  let cover = "/assets/blue-hour.webp";
  try {
    const u = new URL(
      value.cover?.startsWith("blob:") ? value.sourceCover : value.cover,
    );
    if (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      (value.provider==="kugou"?["imge.kugou.com"]:["music.126.net", "y.gtimg.cn", "qpic.cn"]).some(
        (h) => u.hostname === h || u.hostname.endsWith("." + h),
      )
    )
      cover = u.href;
  } catch {}
  const neteaseSongId = value.provider === 'netease' &&
    (NETEASE_SONG_ID.test(value.neteaseSongId ?? '') ? value.neteaseSongId :
      NETEASE_SONG_ID.test(value.remoteId) ? value.remoteId : null);
  return {
    id: `${value.provider}:${value.remoteId}`,
    provider: value.provider,
    remoteId: value.remoteId,
    ...(['netease', 'qq'].includes(value.provider) && /^\d{1,16}$/.test(value.publicPlaylist?.id || '') ? {
      publicPlaylist: {id: String(value.publicPlaylist.id), name: clean(value.publicPlaylist.name, PROVIDER_NAMES[value.provider] + '歌单')},
      vip: value.vip === true,
    } : {}),
    ...(neteaseSongId ? {neteaseSongId} : {}),
    title: clean(value.title, "未命名歌曲"),
    artist: clean(value.artist, "未知歌手"),
    album: clean(value.album, "My Music"),
    cover,
    sourceCover: cover,
    autoLyrics: value.autoLyrics !== false,
    lyricOffsetMs: normalizeLyricOffset(value.lyricOffsetMs),
    ...attachTrackLyrics(value),
    durationHint:
      Number.isFinite(value.durationHint) && value.durationHint > 0
        ? Math.min(value.durationHint, 86400)
        : 0,
    sourceUrl: platformSongUrl(value.provider, value.remoteId),
  };
}
export function remoteTrackForStorage(value) {
  const normalized = storedRemoteTrack(value);
  if (!normalized) return null;
  const { lyrics, ...rest } = normalized;
  if (rest.publicPlaylist && !['manual', 'sidecar'].includes(rest.lyricsSource?.origin)) {
    // A long playlist must not fill localStorage with hundreds of downloadable lyric files.
    const {lyricsSource, lyricsStatus, lyricsChecked, sourceCover, sourceUrl, ...metadata} = rest;
    return metadata;
  }
  return {...rest,...(rest.lyricsStatus==='loading'?{lyricsStatus:'unavailable'}:{})};
}
export function loadRemoteTracks() {
  try {
    const raw = JSON.parse(localStorage.getItem(REMOTE_STORAGE));
    if (!Array.isArray(raw)) return [];
    const tracks = raw.map(storedRemoteTrack).filter(Boolean);
    return [...new Map(tracks.map((t) => [t.id, t])).values()];
  } catch {
    return [];
  }
}
export function saveRemoteTracks(tracks) {
  const saved = tracks.filter(t => t.provider && !t.accountLibrary)
    .map(remoteTrackForStorage).filter(Boolean);
  localStorage.setItem(REMOTE_STORAGE, JSON.stringify(saved));
}
export async function musicRequest(action, body, signal) {
  const webSong = body?.provider === 'netease' && NETEASE_SONG_ID.test(body.neteaseSongId ?? '');
  const url = webSong && (action === 'resolve' || action === 'lyrics')
    ? `/api/netease/web/${action === 'resolve' ? 'play' : 'lyrics'}`
    : `/api/music/${action}`;
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  }).catch(error => {
    if (!signal?.aborted) error.retryable = true;
    throw error;
  });
  let data;
  try {
    data = await r.json();
  } catch {
    const error = new Error("导入服务暂时不可用，请稍后重试。");
    error.retryable = r.ok || r.status >= 500;
    throw error;
  }
  if (!r.ok) {
    const error = new Error(data.error || "平台连接失败，请稍后重试。");
    error.retryable = r.status === 429 || r.status >= 500;
    throw error;
  }
  return data;
}

export function readSharedMusic(link, signal, onRetry) {
  let attempt = 0;
  return retryRequest(async () => {
    if (attempt++) onRetry?.();
    const request = new AbortController();
    const cancel = () => request.abort();
    signal.addEventListener('abort', cancel, {once: true});
    const timer = setTimeout(cancel, 24000);
    try {
      return await musicRequest('import', {link}, request.signal);
    } catch (error) {
      if (request.signal.aborted && !signal.aborted) {
        throw Object.assign(new Error('连接超时，请稍后重试。'), {retryable: true});
      }
      throw error;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
    }
  }, {signal, attempts: 2});
}

export async function resolvePlayableAudio(reference, signal) {
  try {
    return await retryRequest(async () => {
      const result = await musicRequest('resolve', reference, signal);
      if (['ready', 'preview'].includes(result.status) && result.src) return result;
      const error = new Error(result.message || '平台暂未返回音源。');
      error.retryable = result.retryable !== false;
      error.result = result;
      throw error;
    }, { signal });
  } catch (error) {
    if (!signal?.aborted && error.result) return error.retryable
      ? { ...error.result, status: 'unavailable', message: '平台暂未返回可用音源，请稍后重试。' }
      : error.result;
    throw error;
  }
}
