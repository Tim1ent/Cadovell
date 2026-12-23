import { safeMusicAudioUrl } from './music.js';
import { neteaseOpenApi, NeteaseOpenApiError } from './netease-open-api.js';
import { neteaseH5Storage } from './netease-h5-storage.js';

const BASE = '/api/netease/';
export const NETEASE_H5_CALLBACK = BASE + 'web/callback';
const STATE_COOKIE = '__Host-cadovell-netease-state';
const SESSION_COOKIE = '__Host-cadovell-netease-session';
const FLOW_SECONDS = 600;
const MAX_SESSION_SECONDS = 604800;
const PLAYLIST_PAGE_SIZE = 30;
const PLAYLIST_TTL = 15 * 60 * 1000;
const EXPIRED_CODES = new Set([1406, 1407, 1408]);
const PRIVATE_HEADERS = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};
const SQL_DELETE_SESSION = 'DELETE FROM netease_h5_sessions WHERE session_hash = ?';
const SQL_DELETE_ATTEMPT = 'DELETE FROM netease_h5_attempts WHERE state_hash = ?';
const hex = bytes => [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');
const randomHex = size => hex(crypto.getRandomValues(new Uint8Array(size)));
const hash = async value => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
const json = (value, status = 200) => Response.json(value, { status, headers: PRIVATE_HEADERS });
const isState = value => /^[a-f0-9]{30}$/.test(value ?? '');
const isSession = value => /^[a-f0-9]{64}$/.test(value ?? '');
const isOpenId = value => typeof value === 'string' && /^[a-f0-9]{32}$/i.test(value);
const isPublicId = value => /^\d{1,16}$/.test(String(value ?? ''));
const cleaned = value => typeof value === 'string' ? value.replace(/[\u0000-\u001f]/g, '').slice(0, 160) : '';
const count = value => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.trunc(number)) : 0;
};

function cookie(request, name) {
  return request.headers.get('Cookie')?.split(';').map(value => value.trim())
    .find(value => value.startsWith(name + '='))?.slice(name.length + 1);
}

function withCookie(response, name, value, seconds) {
  response.headers.append('Set-Cookie', `${name}=${value}; Max-Age=${seconds}; Path=/; Secure; HttpOnly; SameSite=Lax`);
  return response;
}

function done(result) {
  return withCookie(new Response(null, {
    status: 303,
    headers: { ...PRIVATE_HEADERS, Location: '/#netease-h5-' + result },
  }), STATE_COOKIE, '', 0);
}

function settings(env, url) {
  // Only the exact approved origin may start account sessions.
  if (url.protocol !== 'https:' || env.NETEASE_H5_ORIGIN !== url.origin) return null;
  if (!env.NETEASE_H5_APP_ID || !env.NETEASE_H5_PRIVATE_KEY || !env.NETEASE_H5_DEVICE) return null;
  const db = neteaseH5Storage(env);
  if (!db) return null;
  try {
    const device = JSON.parse(env.NETEASE_H5_DEVICE);
    if (!device || typeof device !== 'object' || Array.isArray(device)) return null;
  } catch { return null; }
  return { db, redirectUrl: url.origin + NETEASE_H5_CALLBACK };
}

const emptyStatus = available => ({ flow: 'h5', available, loggedIn: false });
const inactive = () => json({ error: '网页测试版的网易云授权尚未开通。' }, 503);

async function findSession(request, db) {
  const value = cookie(request, SESSION_COOKIE);
  if (!isSession(value)) return null;
  const sessionHash = await hash(value);
  return db.prepare('SELECT * FROM netease_h5_sessions WHERE session_hash = ? AND expires_at > ?')
    .bind(sessionHash, Date.now()).first();
}

function publicProfile(value) {
  const membership = Array.isArray(value.vipDetail) ? value.vipDetail : [];
  const valid = type => membership.some(entry => Number(entry.type) === type && Number(entry.expireTime) > Date.now());
  const vipType = valid(15) ? 15 : valid(6) ? 6 : 0;
  return {
    profile: { nickname: cleaned(value.nickname) || '网易云用户', avatar: safeMusicAudioUrl(value.avatarUrl, 'netease') },
    membership: { vipType, label: vipType === 15 ? '黑胶 SVIP' : vipType === 6 ? '黑胶 VIP' : '网易云官方授权' },
  };
}

async function start(config, env) {
  const state = randomHex(15);
  const now = Date.now();
  await config.db.batch([
    config.db.prepare('DELETE FROM netease_h5_attempts WHERE expires_at <= ?').bind(now),
    config.db.prepare('DELETE FROM netease_h5_sessions WHERE expires_at <= ?').bind(now),
    config.db.prepare('INSERT INTO netease_h5_attempts (state_hash, expires_at) VALUES (?, ?)').bind(await hash(state), now + FLOW_SECONDS * 1000),
  ]);
  const url = new URL('https://music.163.com/st/platform/oauth/authorize');
  url.search = new URLSearchParams({
    clientId: env.NETEASE_H5_APP_ID, state, clientType: 'web', redirectUrl: config.redirectUrl,
  });
  return withCookie(json({ authorizationUrl: url.href }), STATE_COOKIE, state, FLOW_SECONDS);
}

async function callback(request, url, db, api) {
  const state = url.searchParams.get('state');
  if (!isState(state) || cookie(request, STATE_COOKIE) !== state) return done('failed');
  const stateHash = await hash(state);
  const attempt = await db.prepare('UPDATE netease_h5_attempts SET consumed = 1 WHERE state_hash = ? AND expires_at > ? AND consumed = 0 RETURNING state_hash')
    .bind(stateHash, Date.now()).first();
  if (!attempt) return done('failed');
  const code = url.searchParams.get('code');
  if (!code || code.length > 2048 || url.searchParams.has('error')) return done('cancelled');

  const deviceId = randomHex(16);
  const token = await api('/user/oauth2/token/get/v2', { grantCode: code }, deviceId);
  const seconds = Math.min(MAX_SESSION_SECONDS, Math.trunc(Number(token.data?.expireIn)));
  const accessToken = token.data?.accessToken;
  if (typeof accessToken !== 'string' || !accessToken || accessToken.length > 4096 || !(seconds > 0)) return done('failed');

  const reply = await api('/user/profile/get/v2', {}, deviceId, accessToken);
  if (!reply.data?.id) return done('failed');

  const id = randomHex(32);
  const sessionHash = await hash(id);
  const oldSession = cookie(request, SESSION_COOKIE);
  const queries = [db.prepare(
    'INSERT INTO netease_h5_sessions (session_hash, device_id, access_token, profile, expires_at) SELECT ?, ?, ?, ?, ? FROM netease_h5_attempts WHERE state_hash = ? AND expires_at > ?',
  ).bind(sessionHash, deviceId, accessToken, JSON.stringify(publicProfile(reply.data)), Date.now() + seconds * 1000, stateHash, Date.now())];
  if (isSession(oldSession)) {
    queries.push(db.prepare(SQL_DELETE_SESSION + ' AND EXISTS (SELECT 1 FROM netease_h5_sessions WHERE session_hash = ?)').bind(await hash(oldSession), sessionHash));
  }
  queries.push(db.prepare(SQL_DELETE_ATTEMPT).bind(stateHash));
  const [inserted] = await db.batch(queries);
  if (!inserted.meta.changes) return done('failed');
  return withCookie(done('connected'), SESSION_COOKIE, id, seconds);
}

function playlistSummary(playlist, owned) {
  if (!isOpenId(playlist.id) && !isPublicId(playlist.id)) return null;
  return {
    id: String(playlist.id),
    name: cleaned(playlist.name) || '未命名歌单',
    cover: safeMusicAudioUrl(playlist.coverImgUrl, 'netease'),
    owned,
    trackCount: count(playlist.trackCount),
  };
}

async function fetchPlaylists(api, session, path, owned) {
  const playlists = [];
  const seen = new Set();
  for (let offset = 0; offset < 50000;) {
    const { data } = await api(path, { limit: 500, offset }, session.device_id, session.access_token);
    if (!Array.isArray(data?.records)) throw new Error('Invalid provider playlist response');
    let added = 0;
    for (const row of data.records) {
      const playlist = playlistSummary(row, owned);
      if (!playlist || seen.has(playlist.id)) continue;
      seen.add(playlist.id);
      playlists.push(playlist);
      added++;
    }
    offset += data.records.length;
    if (!data.records.length || offset >= (Number(data.recordCount) || offset)) break;
    if (!added || offset >= 50000) throw new Error('Invalid provider playlist pagination');
  }
  return playlists;
}

async function libraryStatus(api, db, session, force = false) {
  let library = session.library ? JSON.parse(session.library) : null;
  const payload = { flow: 'h5', available: true, loggedIn: true, ...JSON.parse(session.profile) };
  if (!force && library && Date.now() - session.library_updated_at < PLAYLIST_TTL) {
    return json({ ...payload, library, sync: { stage: 'ready' } });
  }
  try {
    const [created, collected] = await Promise.all([
      fetchPlaylists(api, session, '/playlist/created/get/v2', true),
      fetchPlaylists(api, session, '/playlist/subed/get/v2', false),
    ]);
    const playlists = [...new Map([...collected, ...created].map(row => [row.id, row])).values()]
      .sort((a, b) => Number(b.owned) - Number(a.owned));
    const updatedAt = Date.now();
    library = { updatedAt, playlists };
    const saved = await db.prepare('UPDATE netease_h5_sessions SET library = ?, library_updated_at = ? WHERE session_hash = ? AND expires_at > ?')
      .bind(JSON.stringify(library), updatedAt, session.session_hash, updatedAt).run();
    if (!saved.meta.changes) return json(emptyStatus(true));
    return json({ ...payload, library, sync: { stage: 'ready' } });
  } catch (error) {
    if (error instanceof NeteaseOpenApiError && EXPIRED_CODES.has(error.code)) throw error;
    return json({
      ...payload, library,
      sync: { stage: 'error', error: '已登录。网易云暂未返回歌单，请确认应用的歌单读取权限或稍后重试。' },
    });
  }
}

function songMetadata(song) {
  if (!isOpenId(song.id)) return null;
  const remoteId = isPublicId(song.originalId) ? String(song.originalId) : song.id;
  const artists = Array.isArray(song.artists) ? song.artists : [];
  return {
    id: 'netease:' + remoteId, provider: 'netease', remoteId, neteaseSongId: song.id,
    title: cleaned(song.name) || '未命名歌曲', artist: artists.map(artist => cleaned(artist.name)).filter(Boolean).join(' / ').slice(0, 160) || '未知歌手',
    album: cleaned(song.album?.name), cover: safeMusicAudioUrl(song.coverImgUrl, 'netease'),
    durationHint: count(song.duration) / 1000,
  };
}

async function playlistPage(api, session, id, value) {
  const library = session.library ? JSON.parse(session.library) : null;
  const playlist = library?.playlists.find(row => row.id === id);
  if (!playlist) return json({ error: '歌单暂不可用，请先同步。' }, 404);
  const offset = Math.min(50000, count(value));
  const { data, subCode } = await api('/playlist/song/list/get/v5', { playlistId: id, limit: PLAYLIST_PAGE_SIZE, offset }, session.device_id, session.access_token);
  if (String(subCode) === '10007' && (!playlist.trackCount || offset >= playlist.trackCount)) {
    return json({ ...playlist, songs: [], offset, total: playlist.trackCount, pageSize: PLAYLIST_PAGE_SIZE });
  }
  if (!Array.isArray(data?.tracks)) return json({ error: '网易云暂未开放该歌单的访问权限。' }, 403);
  const songs = data.tracks.map(songMetadata).filter(Boolean);
  return json({ ...playlist, songs, offset, total: count(data.trackCount ?? playlist.trackCount), pageSize: PLAYLIST_PAGE_SIZE });
}

async function readSongId(request) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) return json({ error: '请使用 JSON 请求。' }, 415);
  const reader = request.body?.getReader();
  if (!reader) return json({ error: '请求格式无效。' }, 400);
  const decoder = new TextDecoder();
  let payload = '';
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 4096) {
      void reader.cancel();
      return json({ error: '请求过长。' }, 413);
    }
    payload += decoder.decode(value, { stream: true });
  }
  let reference;
  try { reference = JSON.parse(payload + decoder.decode()); } catch { return json({ error: '请求格式无效。' }, 400); }
  const songId = reference?.neteaseSongId;
  return isOpenId(songId) ? songId : json({ error: '歌曲编号无效。' }, 400);
}

async function playback(songId, session, api) {
  const { data, subCode } = await api('/song/playurl/get/v2', { songId, bitrate: 128 }, session.device_id, session.access_token);
  const src = safeMusicAudioUrl(data?.url, 'netease');
  if (src && !data.freeTrail && !data.freeTrial && (subCode == null || String(subCode) === '200')) {
    return json({ status: 'ready', src, account: true, message: '已通过网易云网页授权获取音源。' });
  }
  if (String(subCode) === '10002') return json({ status: 'unavailable', retryable: true, message: '网易云暂时无法确认播放权限。' });
  return json({ status: 'restricted', retryable: false,
    message: data?.freeTrail || data?.freeTrial ? '网易云仅授权试听，请在原平台收听。' : '网易云暂未向当前账号或网页应用开放这首歌。' });
}

function wordLyrics(lines) {
  if (!Array.isArray(lines)) return '';
  const validTime = value => Number.isSafeInteger(value) && value >= 0;
  return lines.map(line => {
    if (!validTime(line?.start) || !validTime(line.duration) || !Array.isArray(line.words)) return '';
    const words = line.words.filter(word => validTime(word?.suspend) && validTime(word.duration) && typeof word.words === 'string')
      .map(word => `(${word.suspend},${word.duration},0)${word.words.replace(/[\r\n]/g, ' ')}`).join('');
    return words ? `[${line.start},${line.duration}]${words}` : '';
  }).filter(Boolean).join('\n');
}

async function lyrics(songId, session, api) {
  const unavailable = { lyricsStatus: 'unavailable', lyricsChecked: true };
  const lyricSource = (format, text, label) => json({
    lyricsStatus: 'ready', lyricsChecked: true,
    lyricsSource: { format, text, origin: 'netease', timingVersion: 2, label },
  });
  let wordData;
  try {
    const reply = await api('/song/lyric/word/by/word/get', { songId }, session.device_id, session.access_token);
    wordData = reply.data;
  } catch (error) {
    if (error instanceof NeteaseOpenApiError && EXPIRED_CODES.has(error.code)) throw error;
  }
  const words = wordLyrics(wordData?.lyrics);
  if (words && words.length <= 150000) return lyricSource('yrc', words, '网易云 · 逐词歌词');
  if (typeof wordData?.lrc === 'string' && /\[\d+:\d+/.test(wordData.lrc) && wordData.lrc.length <= 150000) {
    return lyricSource('lrc', wordData.lrc, '网易云 · 自动歌词');
  }
  const { data } = await api('/song/lyric/get/v2', { songId }, session.device_id, session.access_token);
  if (data?.noLyric || data?.pureMusic) return json({ ...unavailable, lyricsStatus: 'instrumental' });
  if (typeof data?.lyric === 'string' && /\[\d+:\d+/.test(data.lyric) && data.lyric.length <= 150000) {
    return lyricSource('lrc', data.lyric, '网易云 · 自动歌词');
  }
  return json(unavailable);
}

export async function handleNeteaseH5Request(request, env, fetcher = fetch) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(BASE)) return null;
  const route = url.pathname.slice(BASE.length);
  const isPlayback = route === 'web/play';
  const isLyrics = route === 'web/lyrics';
  if (route === 'status' && request.method === 'GET' && url.searchParams.get('check') === 'storage' &&
      url.origin === env.NETEASE_H5_ORIGIN) {
    try {
      const db = neteaseH5Storage(env);
      const row = await db?.prepare('SELECT 1 AS ready').bind().first();
      return json({ storageReady: row?.ready === 1 }, row?.ready === 1 ? 200 : 503);
    } catch {
      return json({ storageReady: false }, 503);
    }
  }
  const config = settings(env, url);
  if (!config) {
    if (route === 'status' && request.method === 'GET') return json(emptyStatus(false));
    return inactive();
  }

  const { db } = config;
  const method = request.method;
  const api = neteaseOpenApi(env, request, fetcher);
  if (url.pathname === NETEASE_H5_CALLBACK && method === 'GET') {
    try { return await callback(request, url, db, api); }
    catch { return done('failed'); }
  }
  const origin = request.headers.get('Origin');
  const site = request.headers.get('Sec-Fetch-Site');
  if ((origin && origin !== url.origin) || (site && !['same-origin', 'none'].includes(site)) ||
      (method === 'POST' && origin !== url.origin)) {
    return json({ error: '请从当前 Cadovell 页面发起请求。' }, 403);
  }

  let session;
  try {
    if (route === 'web/start' && method === 'POST') return await start(config, env);
    session = await findSession(request, db);
    if (route === 'logout' && method === 'POST') {
      const state = cookie(request, STATE_COOKIE);
      const queries = [];
      if (session) queries.push(db.prepare(SQL_DELETE_SESSION).bind(session.session_hash));
      if (isState(state)) queries.push(db.prepare(SQL_DELETE_ATTEMPT).bind(await hash(state)));
      if (queries.length) await db.batch(queries);
      return withCookie(withCookie(json(emptyStatus(true)), SESSION_COOKIE, '', 0), STATE_COOKIE, '', 0);
    }
    if (route === 'status' && method === 'GET') {
      return session ? await libraryStatus(api, db, session) : json(emptyStatus(true));
    }
    if ((isPlayback || isLyrics) && method === 'POST') {
      if (!session) return isPlayback ? json({ status: 'restricted', retryable: false, message: '请先登录网易云，再播放这首歌。' })
        : json({ lyricsStatus: 'unavailable', lyricsChecked: true });
      const id = await readSongId(request);
      if (id instanceof Response) return id;
      return isPlayback ? await playback(id, session, api) : await lyrics(id, session, api);
    }
    if (!session) return json({ error: '请先登录网易云。' }, 401);
    if (route === 'sync' && method === 'POST') return await libraryStatus(api, db, session, true);
    const playlist = route.match(/^playlists\/([a-f0-9]{32}|\d{1,16})$/i);
    if (playlist && method === 'GET') return await playlistPage(api, session, playlist[1], url.searchParams.get('offset'));
    return json({ error: '接口不存在。' }, 404);
  } catch (error) {
    if (session && error instanceof NeteaseOpenApiError && EXPIRED_CODES.has(error.code)) {
      await db.prepare(SQL_DELETE_SESSION).bind(session.session_hash).run();
      const error = '网易云网页授权已过期，请重新登录。';
      const response = route === 'status' ? json({ ...emptyStatus(true), error })
        : isPlayback ? json({ status: 'restricted', retryable: false, message: error }) : json({ error }, 401);
      return withCookie(response, SESSION_COOKIE, '', 0);
    }
    return json({ error: '网易云网页服务暂时不可用，请稍后重试。' }, 502);
  }
}
