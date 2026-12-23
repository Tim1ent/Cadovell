const HOSTS = new Set([
  "music.163.com",
  "y.music.163.com",
  "163cn.tv",
  "y.qq.com",
  "i.y.qq.com",
  "i2.y.qq.com",
  "c.y.qq.com",
  "c6.y.qq.com",
  "www.kugou.com",
  "kugou.com",
]);
const NUMBER = /^\d{1,16}$/;
const MID = /^[a-zA-Z0-9]{10,20}$/;
const KUGOU_SONG = /^[a-z0-9]{4,24}$/;
export class MusicError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
const fail = () => {
  throw new MusicError("请粘贴网易云、QQ 音乐的公开歌单或单曲链接，或酷狗音乐的单曲网页链接。");
};
function checkedUrl(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    fail();
  }
  if (
    !["https:", "http:"].includes(url.protocol) ||
    !HOSTS.has(url.hostname) ||
    url.username ||
    url.password ||
    url.port
  )
    fail();
  url.protocol = "https:";
  return url;
}
export function parseMusicLink(text) {
  if (typeof text !== "string" || text.length > 2048) fail();
  const found = text.match(/https?:\/\/[^\s<>"'，。；！）】]+/i)?.[0];
  if (!found) fail();
  const url = checkedUrl(found);
  if (
    url.hostname === "163cn.tv" ||
    (url.hostname === "c6.y.qq.com" &&
      url.pathname.startsWith("/base/fcgi-bin/u"))
  )
    return { short: url.href };
  const path = url.hash.startsWith("#/")
    ? new URL(url.hash.slice(1), url)
    : url;
  if (["music.163.com", "y.music.163.com"].includes(url.hostname)) {
    const id = path.searchParams.get("id");
    if (/^\/(?:m\/)?user\/home\/?$/.test(path.pathname) && NUMBER.test(id || ""))
      return {provider:"netease", profileId:id};
    if (/^\/(?:m\/)?playlist\/?$/.test(path.pathname) && NUMBER.test(id || ""))
      return { provider: "netease", playlistId: id };
    if (!/\/(?:m\/)?song\/?$/.test(path.pathname) || !NUMBER.test(id || ""))
      fail();
    return {
      provider: "netease",
      remoteId: id,
      sourceUrl: `https://music.163.com/song?id=${id}`,
    };
  }
  if (url.hostname === "www.kugou.com" || url.hostname === "kugou.com") {
    const id = url.pathname.match(/^\/mixsong\/([a-z0-9]{4,24})\.html$/i)?.[1]?.toLowerCase();
    if (!id) throw new MusicError("请打开酷狗单曲网页，复制地址栏里的歌曲链接。");
    return {provider: "kugou", remoteId: id};
  }
  if (/playlist|taoge|songlist/i.test(path.pathname)) {
    const id = path.pathname.match(/\/playlist\/(\d{1,16})\/?$/)?.[1] ||
      path.searchParams.get("id") || path.searchParams.get("disstid") || path.searchParams.get("tid");
    if (!NUMBER.test(id || "")) fail();
    return {provider: "qq", playlistId: id};
  }
  const mid =
    path.pathname.match(/\/songDetail\/([a-zA-Z0-9]+)/)?.[1] ||
    path.searchParams.get("songmid");
  const id =
    mid || path.searchParams.get("songid") || path.searchParams.get("id");
  if (!id || !(mid ? MID.test(id) : NUMBER.test(id))) fail();
  if (!mid && !/playsong|details|song/i.test(path.pathname)) fail();
  return {
    provider: "qq",
    remoteId: id,
    numeric: !mid,
    sourceUrl: `https://y.qq.com/n/ryqq/songDetail/${id}`,
  };
}
function validReference(value) {
  const pattern = {netease: NUMBER, qq: MID, kugou: KUGOU_SONG}[value?.provider];
  if (
    !value ||
    !(pattern instanceof RegExp) ||
    typeof value.remoteId !== "string" ||
    !pattern.test(value.remoteId)
  )
    fail();
  return { provider: value.provider, remoteId: value.remoteId };
}
function safeAsset(value, hosts = ["music.126.net", "y.gtimg.cn", "qpic.cn"]) {
  if (typeof value !== "string") return null;
  try {
    const u = new URL(value);
    if (
      !["http:", "https:"].includes(u.protocol) ||
      u.username ||
      u.password ||
      u.port ||
      !hosts.some((h) => u.hostname === h || u.hostname.endsWith("." + h))
    )
      return null;
    u.protocol = "https:";
    return u.href;
  } catch {
    return null;
  }
}
export function safeMusicAudioUrl(value, provider) {
  if (provider === "netease") return safeAsset(value, ["music.126.net", "music.163.com"]);
  if (provider === "qq") return safeAsset(value, ["stream.qqmusic.qq.com", "aqqmusic.tc.qq.com"]);
  return null;
}

const COVER_BYTES = 4 * 1024 * 1024;
const COVER_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif']);

async function handleCoverRequest(request, url, fetcher) {
  const source = url.searchParams.get('url');
  const asset = source?.length <= 2048 && safeAsset(source, ['music.126.net', 'y.gtimg.cn']);
  const missing = () => new Response(null, { status: 404 });
  if (request.method !== 'GET') return new Response(null, { status: 405 });
  if (!asset) return missing();

  const cover = new URL(asset);
  // Only the album-art paths used by the platform importers may be fetched.
  const qq = cover.hostname === 'y.gtimg.cn' && /^\/music\/photo_new\/T002R\d{2,4}x\d{2,4}M000[a-z0-9]{10,20}\.jpg$/i.test(cover.pathname);
  const netease = /^p\d+\.music\.126\.net$/.test(cover.hostname) &&
    /^\/[a-z0-9_-]+={0,2}\/\d+\.(?:jpe?g|png|webp|gif)$/i.test(cover.pathname);
  if (!qq && !netease) return missing();

  cover.search = netease ? '?param=300y300' : '';
  cover.hash = '';
  try {
    const upstream = await fetcher(cover.href, {
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(8000)]),
      redirect: 'manual',
      headers: { Accept: 'image/jpeg,image/png,image/webp,image/gif' },
    });
    const type = upstream.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (upstream.status !== 200 || !COVER_TYPES.has(type) ||
        !upstream.body || Number(upstream.headers.get('content-length')) > COVER_BYTES) {
      await upstream.body?.cancel();
      return missing();
    }
    const reader = upstream.body.getReader();
    const chunks = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > COVER_BYTES) {
        await reader.cancel();
        return missing();
      }
      chunks.push(value);
    }
    if (!size) return missing();
    return new Response(new Blob(chunks, { type }), {
      headers: {
        'Cache-Control': 'public, max-age=3600',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return missing();
  }
}
const text = (v, max = 120) =>
  typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, "").slice(0, max) : "";
async function json(url, fetcher, maxLength = 2_000_000, request = {}) {
  const r = await fetcher(url, {
    ...request,
    signal: AbortSignal.timeout(9000),
    // Workers return redirects in manual mode. Reject them before reading JSON.
    redirect: "manual",
    headers: { Accept: "application/json", ...request.headers },
  });
  if (!r.ok) {
    await r.body?.cancel();
    const error = new MusicError("平台暂时未响应，请稍后重试。", 502);
    error.upstreamStatus = r.status;
    throw error;
  }
  const body = await r.text();
  if (body.length > maxLength)
    throw new MusicError("平台返回的信息过大，请换一个较小的歌单或单曲链接。", 502);
  try {
    return JSON.parse(body);
  } catch {
    throw new MusicError("平台返回的信息暂时无法读取，请稍后重试。", 502);
  }
}
const netEaseLyricUrl = (id) =>
  `https://music.163.com/api/song/lyric/v1?id=${id}&cp=false&lv=0&kv=0&tv=0&rv=0&yv=0&ytv=0&yrv=0`;
const hasWordTiming = (data) =>
  typeof data?.yrc?.lyric === "string" &&
  /\(\d+,\d+,\d+\)/.test(data.yrc.lyric);
// Additional catalogue entries can have word timing for the same recording.
// Match metadata and transcript conservatively; never change the audio record.
async function matchingWordSource(remoteId, lineText, metadata, fetcher) {
  if (typeof lineText !== "string" || lineText.length > 150000) return null;
  let song = metadata;
  if (!song) {
    const detail = await json(
      `https://music.163.com/api/song/detail/?ids=${encodeURIComponent(JSON.stringify([remoteId]))}`,
      fetcher,
    );
    song = detail.songs?.find((s) => String(s.id) === remoteId);
  }
  const artists = (s) =>
    (s.artists || s.ar || []).map((a) => comparable(a.name)).sort().join("/");
  const album = (s) => comparable((s.album || s.al)?.name);
  const duration = (s) => s.duration ?? s.dt;
  if (!song || !album(song) || !artists(song) || !duration(song)) return null;
  const search = await json(
    `https://music.163.com/api/search/get/web?s=${encodeURIComponent(`${song.name} ${(song.artists || song.ar).map((a) => a.name).join(" ")}`)}&type=1&limit=8`,
    fetcher,
  );
  const candidates = (search.result?.songs || []).filter(
    (s) =>
      NUMBER.test(String(s.id)) &&
      String(s.id) !== remoteId &&
      comparable(s.name) === comparable(song.name) &&
      artists(s) === artists(song) &&
      album(s) === album(song) &&
      Math.abs(duration(s) - duration(song)) <= 250,
  );
  for (const candidate of candidates.slice(0, 2)) {
    const data = await json(netEaseLyricUrl(candidate.id), fetcher);
    if (
      data.code === 200 &&
      hasWordTiming(data) &&
      data.yrc.lyric.length <= 150000 &&
      transcriptOverlap(lineText, data.yrc.lyric) >= 0.84
    )
      return { raw: data.yrc.lyric, remoteId: String(candidate.id) };
  }
  return null;
}
function transcriptOverlap(a, b) {
  const normalize = (s) =>
    comparable(
      s
        .split(/\r?\n/)
        .filter((line) => /^\[\d+[:,]/.test(line))
        .map((line) =>
          line.replace(/\[[^\]]*\]/g, "").replace(/\(\d+,\d+,\d+\)/g, ""),
        )
        .join(""),
    );
  const left = normalize(a), right = normalize(b);
  if (Math.min(left.length, right.length) < 40) return 0;
  const grams = (s) => {
    const counts = new Map();
    for (let i = 0; i < s.length - 3; i++) {
      const key = s.slice(i, i + 4);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return counts;
  };
  const x = grams(left), y = grams(right);
  let common = 0;
  for (const [key, count] of x) common += Math.min(count, y.get(key) || 0);
  return (2 * common) / (left.length + right.length - 6);
}
export async function fetchPlatformLyrics(reference, fetcher = fetch, metadata) {
  const { provider, remoteId } = validReference(reference);
  if (provider === "kugou") return {lyricsStatus: "unavailable"};
  try {
    const lyricLifetime = AbortSignal.timeout(5500);
    const timedFetch = (url, init = {}) =>
      fetcher(url, {
        ...init,
        signal: AbortSignal.any([
          lyricLifetime,
          ...(init.signal ? [init.signal] : []),
        ]),
      });
    let raw,
      format = "lrc",
      instrumental = false,
      sourceId = remoteId,
      matchedRecording = false;
    if (provider === "netease") {
      const data = await json(
        netEaseLyricUrl(remoteId),
        timedFetch,
      );
      if (data.code !== 200) return { lyricsStatus: "unavailable" };
      instrumental = data.nolyric === true;
      if (hasWordTiming(data)) {
        raw = data.yrc.lyric;
        format = "yrc";
      } else {
        raw = data.lrc?.lyric;
        if (!instrumental && typeof raw === "string" && /\[\d+:\d+/.test(raw)) {
          try {
            const match = await matchingWordSource(remoteId, raw, metadata, timedFetch);
            if (match) {
              raw = match.raw;
              sourceId = match.remoteId;
              format = "yrc";
              matchedRecording = true;
            }
          } catch {
            // An optional word-source lookup must retain the available line lyrics.
          }
        }
      }
    } else {
      const query = {
        comm: { ct: 24, cv: 0, uin: 0, format: "json" },
        req_0: {
          module: "music.musichallSong.PlayLyricInfo",
          method: "GetPlayLyricInfo",
          param: {
            songMID: remoteId,
            songID: 0,
            crypt: 0,
            qrc: 0,
            trans: 0,
            roma: 0,
            type: 0,
          },
        },
      };
      const data = await json(
        "https://u.y.qq.com/cgi-bin/musicu.fcg?data=" +
          encodeURIComponent(JSON.stringify(query)),
        timedFetch,
      );
      const content = data.req_0?.data;
      if (
        data.code !== 0 ||
        data.req_0?.code !== 0 ||
        !content ||
        content.crypt
      )
        return { lyricsStatus: "unavailable" };
      raw = content.lyric;
      if (typeof raw === "string" && !/\[\d+:\d+/.test(raw)) {
        try {
          const binary = atob(raw);
          raw = new TextDecoder().decode(
            Uint8Array.from(binary, (c) => c.charCodeAt(0)),
          );
        } catch {
          raw = "";
        }
      }
    }
    if (
      instrumental ||
      (typeof raw === "string" &&
        /纯音乐[，,、\s]*(?:请欣赏|请您欣赏)/.test(raw))
    )
      return { lyricsStatus: "instrumental" };
    if (
      typeof raw !== "string" ||
      !raw.trim() ||
      raw.length > 150000 ||
      !(format === "yrc" ? /\[\d+,\d+\]/ : /\[\d+:\d+/).test(raw)
    )
      return { lyricsStatus: "unavailable" };
    return {
      lyricsStatus: "ready",
      lyricsSource: {
        format,
        text: raw,
        origin: provider,
        remoteId: sourceId,
        timingVersion: 2,
        label:
          provider === "netease"
            ? format === "yrc"
              ? matchedRecording ? "网易云 · 同专辑逐词歌词" : "网易云 · 逐词歌词"
              : "网易云 · 自动歌词"
            : "QQ 音乐 · 自动歌词",
      },
    };
  } catch {
    return { lyricsStatus: "unavailable" };
  }
}
const comparable = (v) =>
  typeof v === "string"
    ? v
        .normalize("NFKC")
        .toLowerCase()
        .replace(/[\s\p{P}\p{S}]/gu, "")
    : "";
export async function findLocalLyrics(value, fetcher = fetch) {
  if (
    typeof value?.title !== "string" ||
    typeof value?.artist !== "string" ||
    !value.title.trim() ||
    !value.artist.trim() ||
    value.title.length > 160 ||
    value.artist.length > 160
  )
    throw new MusicError("需要歌名和歌手信息才能匹配歌词。");
  const wantedTitle = comparable(value.title),
    wantedArtist = comparable(value.artist),
    wantedAlbum = comparable(value.album);
  const duration =
    Number.isFinite(value.duration) && value.duration > 0 ? value.duration : 0;
  for (const provider of ["netease", "qq"]) {
    try {
      const query = encodeURIComponent(`${value.title} ${value.artist}`);
      const data = await json(
        provider === "netease"
          ? `https://music.163.com/api/search/get/web?s=${query}&type=1&limit=8`
          : `https://c.y.qq.com/soso/fcgi-bin/client_search_cp?format=json&w=${query}&n=8&p=1`,
        fetcher,
      );
      const songs =
        provider === "netease" ? data.result?.songs : data.data?.song?.list;
      if (!Array.isArray(songs)) continue;
      let matches = songs.filter(
        (s) =>
          comparable(s.name || s.songname) === wantedTitle &&
          (s.artists || s.singer || []).some(
            (a) => comparable(a.name) === wantedArtist,
          ) &&
          (!duration ||
            Math.abs(
              (provider === "netease" ? s.duration / 1000 : s.interval) -
                duration,
            ) <= 2),
      );
      const inAlbum = matches.filter(
        (s) => comparable(s.album?.name || s.albumname) === wantedAlbum,
      );
      if (wantedAlbum && inAlbum.length) matches = inAlbum;
      if (!matches.length) continue;
      const first = matches[0];
      if (
        matches.some(
          (s) =>
            comparable(s.album?.name || s.albumname) !==
              comparable(first.album?.name || first.albumname) ||
            Math.abs(
              (provider === "netease" ? s.duration / 1000 : s.interval) -
                (provider === "netease"
                  ? first.duration / 1000
                  : first.interval),
            ) > 1,
        )
      )
        continue;
      const remoteId = String(
        provider === "netease" ? first.id : first.songmid,
      );
      const result = await fetchPlatformLyrics({ provider, remoteId }, fetcher);
      if (
        result.lyricsStatus === "ready" ||
        result.lyricsStatus === "instrumental"
      )
        return result;
    } catch {}
  }
  return { lyricsStatus: "unavailable" };
}
async function publicProfile(id, fetcher) {
  const lists = new Map();
  const limit = 200;
  let more = false;
  for (let offset = 0; offset < 2000; offset += limit) {
    const data = await json('https://music.163.com/api/user/playlist/?offset=' + offset +
      '&limit=' + limit + '&uid=' + id, fetcher, 6000000);
    if (data.code !== 200 || !Array.isArray(data.playlist))
      throw new MusicError('无法读取这个主页的公开歌单。', 404);
    for (const row of data.playlist) {
      const key = String(row?.id);
      if (row?.privacy !== 0 || !NUMBER.test(key) || !row.name) continue;
      lists.set(key, {id:key, name:text(row.name), saved:String(row.userId)!==id,
        count:Number(row.trackCount)||0});
    }
    more = !!data.more;
    if (!more || data.playlist.length < limit) break;
  }
  return {profile:{id, lists:[...lists.values()], more}};
}
async function publicPlaylist(id, fetcher) {
  const data = await json(`https://music.163.com/api/playlist/detail?id=${id}`, fetcher, 16_000_000);
  const list = data.result;
  if (data.code === 20001) throw new MusicError('主页列出了此歌单，平台暂未提供曲目。请在网易云查看。', 404);
  if (data.code !== 200 || String(list?.id) !== id || !Array.isArray(list.tracks) || list.privacy === 10)
    throw new MusicError("无法读取这个歌单，请确认歌单已公开且分享链接有效。", 404);
  const songs = [];
  const seen = new Set();
  for (const song of list.tracks) {
    const remoteId = String(song?.id);
    const title = text(song?.name);
    if (!NUMBER.test(remoteId) || !title || seen.has(remoteId)) continue;
    const album = song.album || song.al;
    const artists = song.artists || song.ar;
    seen.add(remoteId);
    songs.push({
      provider: 'netease', remoteId, title,
      artist: Array.isArray(artists) ? text(artists.map(a => a?.name).filter(Boolean).join(' / '), 160) : '',
      album: text(album?.name), cover: safeAsset(album?.picUrl),
      durationHint: (song.duration ?? song.dt) / 1000,
      vip: song.fee === 1,
    });
  }
  if (!songs.length) throw new MusicError("歌单中没有可公开读取的歌曲。", 404);
  return {id, provider: 'netease', name: text(list.name) || '网易云歌单', total: Number(list.trackCount) || list.tracks.length, songs};
}

async function qqPublicPlaylist(id, fetcher) {
  const songs = [];
  const seen = new Set();
  const disstid = Number(id);
  if (!Number.isSafeInteger(disstid) || disstid <= 0) fail();
  let list, total;
  for (let offset = 0; offset < 5000;) {
    const data = await json("https://u.y.qq.com/cgi-bin/musicu.fcg", fetcher, 12_000_000, {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        req_0: {
          module: "music.srfDissInfo.aiDissInfo",
          method: "uniform_get_Dissinfo",
          param: {disstid, song_begin: offset, song_num: 500},
        },
      }),
    });
    const result = data.req_0?.data;
    list = result?.dirinfo;
    if (data.code !== 0 || data.req_0?.code !== 0 || result?.code !== 0 ||
        String(list?.id) !== id || list.dir_show === 0 || !Array.isArray(result.songlist)) {
      throw new MusicError("无法读取 QQ 音乐歌单，请确认歌单已公开并使用完整分享链接。", 404);
    }
    const rows = result.songlist;
    total = Math.max(Number(result.total_song_num) || 0, Number(list.songnum) || 0, offset + rows.length);
    let added = 0;
    for (const song of rows.slice(0, 5000 - offset)) {
      const remoteId = song?.mid;
      const title = text(song?.title || song?.name);
      if (!MID.test(remoteId || "") || !title || seen.has(remoteId)) continue;
      seen.add(remoteId);
      added++;
      const albumMid = song.album?.mid;
      songs.push({
        provider: "qq", remoteId, title,
        artist: Array.isArray(song.singer) ? text(song.singer.map(artist => artist?.name).filter(Boolean).join(" / "), 160) : "",
        album: text(song.album?.name),
        cover: MID.test(albumMid || "") ? `https://y.gtimg.cn/music/photo_new/T002R500x500M000${albumMid}.jpg` : null,
        durationHint: Number(song.interval),
        vip: song.pay?.pay_month === 1 && song.pay?.pay_play === 1,
      });
    }
    offset += rows.length;
    if (!added || offset >= total) break;
  }
  if (!songs.length) throw new MusicError("QQ 音乐歌单中没有可公开读取的歌曲。", 404);
  return {id, provider: "qq", name: text(list.title) || "QQ 音乐歌单", total, songs};
}

async function kugouPublicSong(id, fetcher) {
  const sourceUrl = `https://www.kugou.com/mixsong/${id}.html`;
  const response = await fetcher(sourceUrl, {
    redirect: "manual",
    signal: AbortSignal.timeout(9000),
    headers: {Accept: "text/html"},
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new MusicError("酷狗单曲网页暂不可读取，请确认歌曲链接有效。", response.status === 429 || response.status >= 500 ? 502 : 404);
  }
  const html = await response.text();
  const payload = html.length <= 1_000_000 && html.match(/\bvar\s+dataFromSmarty\s*=\s*(\[.*?\])\s*[,;]/)?.[1];
  let row;
  try { row = payload && JSON.parse(payload).find(song => song?.encode_album_audio_id === id); } catch {}
  const title = text(row?.song_name);
  if (!title) throw new MusicError("酷狗未在分享网页提供该歌曲的信息。", 404);
  const albumImage=html.match(/class=["']albumImg["'][^>]*>\s*<img\b[^>]*\bsrc=["']([^"']+)/i)?.[1];
  const cover=safeAsset(albumImage?.startsWith('//')?'https:'+albumImage:albumImage,['imge.kugou.com']);
  const artist=text(row.author_name,160) || "未知歌手";
  const durationHint=Math.max(0,Number(row.timelength)||0)/1000;
  const lyrics=durationHint && artist!=="未知歌手"
    ? await findLocalLyrics({title,artist,duration:durationHint},fetcher).catch(()=>({lyricsStatus:"unavailable"}))
    : {lyricsStatus:"unavailable"};
  return {
    id: `kugou:${id}`, provider: "kugou", remoteId: id, title,
    artist, cover, durationHint, ...lyrics, lyricsChecked: true, sourceUrl,
  };
}

export async function importMusicLink(input, fetcher = fetch) {
  let ref = parseMusicLink(input);
  if (ref.short) {
    let next = ref.short;
    for (let n = 0; n < 4; n++) {
      const r = await fetcher(checkedUrl(next), {
        redirect: "manual",
        signal: AbortSignal.timeout(9000),
      });
      if (r.status >= 300 && r.status < 400) {
        const location = r.headers.get("location");
        await r.body?.cancel();
        if (!location) fail();
        next = checkedUrl(new URL(location, next).href).href;
        ref = parseMusicLink(next);
        if (!ref.short) break;
      } else {
        await r.body?.cancel();
        throw new MusicError("分享短链接未能展开，请复制歌曲的完整网页链接。");
      }
    }
    if (ref.short)
      throw new MusicError("分享链接跳转次数过多，请使用歌曲的完整网页链接。");
  }
  if (ref.profileId) return publicProfile(ref.profileId, fetcher);
  if (ref.playlistId) {
    const loadPlaylist = ref.provider === "qq" ? qqPublicPlaylist : publicPlaylist;
    return {playlist: await loadPlaylist(ref.playlistId, fetcher)};
  }
  if (ref.provider === "kugou") return kugouPublicSong(ref.remoteId, fetcher);
  let song, title, artist, album, cover, duration, id;
  if (ref.provider === "netease") {
    const j = await json(
      `https://music.163.com/api/song/detail/?id=${ref.remoteId}&ids=${encodeURIComponent(JSON.stringify([ref.remoteId]))}`,
      fetcher,
    );
    song = j.songs?.find((s) => String(s.id) === ref.remoteId);
    if (j.code !== 200 || !song)
      throw new MusicError("没有找到这首网易云歌曲，请检查分享链接。", 404);
    id = String(song.id);
    title = song.name;
    artist = (song.artists || song.ar || []).map((x) => x.name).join(" / ");
    album = (song.album || song.al)?.name;
    cover = (song.album || song.al)?.picUrl;
    duration = (song.duration ?? song.dt) / 1000;
  } else {
    const j = await json(
      `https://c.y.qq.com/v8/fcg-bin/fcg_play_single_song.fcg?${ref.numeric ? "songid" : "songmid"}=${ref.remoteId}&tpl=yqq_song_detail&format=json`,
      fetcher,
    );
    song = j.data?.find((s) =>
      ref.numeric ? String(s.id) === ref.remoteId : s.mid === ref.remoteId,
    );
    if (j.code !== 0 || !song || !MID.test(song.mid || ""))
      throw new MusicError("没有找到这首 QQ 音乐歌曲，请检查分享链接。", 404);
    id = song.mid;
    title = song.name || song.title;
    artist = song.singer?.map((x) => x.name).join(" / ");
    album = song.album?.name;
    cover = song.album?.mid
      ? `https://y.gtimg.cn/music/photo_new/T002R500x500M000${song.album.mid}.jpg`
      : null;
    duration = song.interval;
  }
  if (!text(title))
    throw new MusicError("歌曲信息不完整，请换一个分享链接。", 502);
  return {
    id: `${ref.provider}:${id}`,
    provider: ref.provider,
    remoteId: id,
    title: text(title),
    artist: text(artist, 160) || "未知歌手",
    album: text(album) || text(title),
    cover: safeAsset(cover) || "/assets/blue-hour.webp",
    durationHint: Number.isFinite(duration) && duration > 0 ? duration : 0,
    ...(await fetchPlatformLyrics(
      { provider: ref.provider, remoteId: id },
      fetcher,
      song,
    )),
    lyricsChecked: true,
    sourceUrl:
      ref.provider === "netease"
        ? `https://music.163.com/song?id=${id}`
        : `https://y.qq.com/n/ryqq/songDetail/${id}`,
  };
}
export async function resolveMusic(reference, fetcher = fetch) {
  const { provider, remoteId } = validReference(reference);
  const restricted = (message = "平台未提供可在此播放的音源，可在原平台播放，或关联本地音频。") =>
    ({ status: "restricted", src: null, retryable: false, message });
  if (provider === "kugou") return restricted("酷狗链接已导入。可在酷狗打开歌曲，或关联本地音频在这里播放。");
  const denied = (code) => [301, 401, 403, 451, -110, -460, -462].includes(code);
  if (provider === "netease") {
    const route = `/api/song/enhance/player/url?ids=${encodeURIComponent(JSON.stringify([remoteId]))}&br=128000`;
    const read = async (host) => {
      try { return await json(host + route, fetcher); }
      catch (error) {
        if ([401, 403, 451].includes(error.upstreamStatus)) return { code: error.upstreamStatus };
        throw error;
      }
    };
    const matchingRow = (body) => body?.code === 200 && Array.isArray(body.data)
      ? body.data.find((row) => String(row?.id) === remoteId)
      : null;
    let j = await read("https://music.163.com");
    if (!matchingRow(j) && !denied(j?.code))
      j = await read("https://interface.music.163.com");
    if (denied(j?.code))
      return restricted("网易云未向当前网页开放播放。可打开原平台，或关联同一版本的本地音频。");
    const data = matchingRow(j);
    if (!data)
      throw new MusicError("网易云暂时无法提供播放信息，请稍后重试。", 502);
    const src = safeMusicAudioUrl(data.url, provider);
    if (src && data.code === 200)
      return {
        status: data.freeTrialInfo ? "preview" : "ready",
        src,
        message: data.freeTrialInfo ? "平台提供的是试听片段。" : "音源已就绪。",
      };
  } else {
    const data = {
      comm: { ct: 24, cv: 0, uin: 0, format: "json" },
      req_0: {
        module: "vkey.GetVkeyServer",
        method: "CgiGetVkey",
        param: {
          guid: String(Math.floor(Math.random() * 9e9) + 1e9),
          songmid: [remoteId],
          songtype: [0],
          uin: "0",
          loginflag: 0,
          platform: "20",
        },
      },
    };
    const j = await json(
      "https://u.y.qq.com/cgi-bin/musicu.fcg?data=" +
        encodeURIComponent(JSON.stringify(data)),
      fetcher,
    );
    const info = j.req_0?.data;
    if (denied(j.code) || denied(j.req_0?.code)) return restricted();
    if (j.code !== 0 || j.req_0?.code !== 0 || !info)
      throw new MusicError("QQ 音乐暂时无法提供播放信息，请稍后重试。", 502);
    const entry = info.midurlinfo?.find((x) => x.songmid === remoteId);
    if (entry?.purl) {
      for (const sip of info.sip || []) {
        const src = safeMusicAudioUrl(new URL(entry.purl, sip).href, provider);
        if (src)
          return {
            status: entry.purl.startsWith("RS") ? "preview" : "ready",
            src,
            message: entry.purl.startsWith("RS")
              ? "平台提供的是试听片段。"
              : "音源已就绪。",
          };
      }
    }
  }
  return restricted();
}
export async function handleMusicRequest(request, fetcher = fetch) {
  const url = new URL(request.url);
  if (url.pathname === '/api/music/cover') {
    const origin = request.headers.get('origin');
    if ((origin && origin !== url.origin) || request.headers.get('sec-fetch-site') === 'cross-site') {
      return new Response(null, { status: 403 });
    }
    return handleCoverRequest(request, url, fetcher);
  }
  if (
    !["/api/music/import", "/api/music/resolve", "/api/music/lyrics"].includes(
      url.pathname,
    )
  )
    return null;
  const respond = (body, status = 200) =>
    Response.json(body, {
      status,
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  if (request.method !== "POST")
    return respond({ error: "请使用 POST 请求。" }, 405);
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return respond({ error: "请使用 JSON 请求。" }, 415);
  const origin = request.headers.get("origin");
  if (origin && origin !== url.origin)
    return respond({ error: "不允许跨站导入请求。" }, 403);
  try {
    if (Number(request.headers.get("content-length")) > 4096)
      throw new MusicError("分享链接过长。", 413);
    let bytes = 0;
    const chunks = [];
    const reader = request.body?.getReader();
    if (reader) {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        bytes += part.value.byteLength;
        if (bytes > 4096) {
          await reader.cancel();
          throw new MusicError("分享链接过长。", 413);
        }
        chunks.push(part.value);
      }
    }
    const all = new Uint8Array(bytes);
    let offset = 0;
    for (const chunk of chunks) {
      all.set(chunk, offset);
      offset += chunk.length;
    }
    const body = new TextDecoder().decode(all);
    let value;
    try {
      value = JSON.parse(body);
    } catch {
      throw new MusicError("请求内容无效。");
    }
    const lifetime = AbortSignal.timeout(14000);
    const boundedFetch = (url, init = {}) =>
      fetcher(url, {
        ...init,
        signal: AbortSignal.any([
          lifetime,
          ...(request.signal ? [request.signal] : []),
          ...(init.signal ? [init.signal] : []),
        ]),
      });
    if (url.pathname.endsWith("/import")) {
      const result = await importMusicLink(value?.link, boundedFetch);
      return respond(result.playlist || result.profile ? result : {track: result});
    }
    return respond(
      url.pathname.endsWith("/lyrics")
          ? {
              ...(value?.provider
                ? await fetchPlatformLyrics(value, boundedFetch)
                : await findLocalLyrics(value, boundedFetch)),
              lyricsChecked: true,
            }
          : await resolveMusic(value, boundedFetch),
    );
  } catch (error) {
    return respond(
      {
        error:
          error instanceof MusicError
            ? error.message
            : "连接平台超时或中断，请稍后重试。",
      },
      error instanceof MusicError ? error.status : 502,
    );
  }
}
