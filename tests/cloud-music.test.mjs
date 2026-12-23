import test from "node:test";
import assert from "node:assert/strict";
import {
  parseMusicLink,
  importMusicLink,
  resolveMusic,
  handleMusicRequest,
} from "../worker/music.js";
import {
  storedRemoteTrack,
  readSharedMusic,
  saveRemoteTracks,
  loadRemoteTracks,
  REMOTE_STORAGE,
} from "../src/cloud-music.js";
import { coverPalette, dominantCoverColor } from "../src/cover-colors.js";
import { planPublicPlaylist } from "../src/song-import.js";

test('shared link retries temporary failures once and respects cancellation and private lists', async t => {
  const link = 'https://music.163.com/playlist?id=77';
  const controller = new AbortController();
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    if (calls === 1) return new Response('Bad Gateway', {status: 502});
    if (calls === 2) return Response.json({playlist: {id:'77'}});
    return Response.json({error:'private'}, {status:404});
  });
  assert.equal((await readSharedMusic(link, controller.signal)).playlist.id, '77');
  await assert.rejects(readSharedMusic(link, controller.signal), /private/);
  controller.abort();
  await assert.rejects(readSharedMusic(link, controller.signal), {name:'AbortError'});
  assert.equal(calls, 3);
});

test("public NetEase playlist imports preserve order past 100, flag VIP and discard media URLs", async () => {
  const tracks = Array.from({length: 201}, (_, i) => ({
    id: i + 1, name: 'Song ' + i, artists: [{name:'Artist'}], duration: 125000,
    fee: i === 0 ? 1 : 8, url: 'https://example.test/audio',
  }));
  const answer = await importMusicLink('分享歌单 https://163cn.tv/example', async url => {
    if (String(url).includes('163cn.tv')) return Response.redirect('https://music.163.com/#/playlist?id=77');
    assert.equal(String(url), 'https://music.163.com/api/playlist/detail?id=77');
    return Response.json({code:200, result:{id:77, name:'Hits', trackCount:202, tracks:[...tracks, tracks[0]]}});
  });
  const {playlist} = answer;
  assert.equal(playlist.songs.length, 201);
  assert.equal(playlist.songs[0].vip, true);
  assert.equal(playlist.songs[1].vip, false);
  const original = {id:'netease:1', provider:'netease',remoteId:'1',src:'blob:local',boundLocal:true};
  const plan = planPublicPlaylist([original], playlist);
  assert.equal(plan.imported, 200);
  assert.equal(plan.tracks[0],original);
  assert.equal(planPublicPlaylist(plan.tracks,playlist).imported,0);
  const previous = Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  const store = new Map();
  try {
    Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
      setItem:(k,v)=>store.set(k,v), getItem:k=>store.get(k)
    }});
    saveRemoteTracks(plan.tracks);
    const restored = loadRemoteTracks();
    assert.equal(restored.length,201);
    assert.equal(restored.at(-1).title,'Song 200');
    assert.equal(restored.at(-1).publicPlaylist.name,'Hits');
    assert.doesNotMatch(store.get(REMOTE_STORAGE), /example.test|blob:local/);
  } finally {
    if (previous) Object.defineProperty(globalThis,'localStorage',previous);
    else delete globalThis.localStorage;
  }
});

test("cover recommendation ranks similar shades by visible area, including neutral colors", () => {
  const shades = [
    [31, [95, 95, 95, 255]],
    [29, [96, 96, 96, 255]],
    [40, [255, 42, 0, 255]],
  ];
  const pixels = groups => Uint8ClampedArray.from(groups.flatMap(
    ([count, color]) => Array.from({ length: count }, () => color).flat(),
  ));
  assert.equal(dominantCoverColor(pixels(shades)), "#5f5f5f");
  assert.equal(dominantCoverColor(pixels([...shades].reverse())), "#5f5f5f");
  assert.equal(dominantCoverColor(pixels([[55, [255, 255, 255, 255]], [45, [0, 0, 0, 255]]])), "#ffffff");
  assert.equal(dominantCoverColor(pixels([[75, [255, 0, 0, 80]], [25, [0, 0, 0, 255]]])), "#000000");
  assert.equal(dominantCoverColor(pixels([[100, [200, 50, 20, 0]]])), null);
  assert.deepEqual(coverPalette(pixels([...shades, [19, [17, 44, 190, 255]], [8, [0, 255, 0, 255]]])), [
    "#5f5f5f", "#ff2a00", "#112cbe",
  ]);
  assert.deepEqual(coverPalette(pixels(shades)), ["#5f5f5f", "#ff2a00"]);
});

const response = (x) => Response.json(x);
test("cover sampling fetches only trusted album artwork and rejects redirects and active content", async () => {
  const request = (url, headers) => new Request(
    "https://player.example/api/music/cover?" + new URLSearchParams({ url }),
    { headers },
  );
  const albumCover = "https://y.gtimg.cn/music/photo_new/T002R500x500M000003QsORm4d9vpb.jpg";
  const bytes = Uint8Array.of(255, 216, 255, 217);
  const serveCover = async (url, options) => {
    assert.equal(url, albumCover);
    assert.equal(options.redirect, "manual");
    return new Response(bytes, { headers: { "content-type": "image/jpeg" } });
  };
  const reply = await handleMusicRequest(request(albumCover + "?test=1"), serveCover);
  assert.equal(reply.status, 200);
  assert.equal(reply.headers.get("cross-origin-resource-policy"), "same-origin");
  assert.deepEqual(await reply.bytes(), bytes);

  const failFetch = () => assert.fail("blocked requests cannot reach the upstream fetcher");
  for (const url of ["https://evil.example/cover.jpg", "https://y.gtimg.cn/unrelated.jpg"]) {
    assert.equal((await handleMusicRequest(request(url), failFetch)).status, 404);
  }
  const foreign = request(albumCover, { origin: "https://evil.example" });
  assert.equal((await handleMusicRequest(foreign, failFetch)).status, 403);
  assert.equal((await handleMusicRequest(request(albumCover), async () => Response.redirect("https://evil.example/cover.jpg"))).status, 404);
  assert.equal((await handleMusicRequest(request(albumCover), async () => new Response("<svg/>", {
    headers: { "content-type": "image/svg+xml" },
  }))).status, 404);
});
const ne = {
  id: 18969150,
  name: "Family Business",
  artists: [{ name: "Kanye West" }],
  album: {
    name: "The College Dropout",
    picUrl: "https://p2.music.126.net/cover.jpg",
  },
  duration: 278906,
};
const qq = {
  id: 97773,
  mid: "0039MnYb0qxYhV",
  name: "Example song",
  singer: [{ name: "Example artist" }],
  album: { name: "Example album", mid: "000MkMni19ClKG" },
  interval: 269,
};

test("shared text, hash routes, mobile links and QQ numeric IDs identify the same canonical song", () => {
  for (const link of [
    "分享 Kanye 的单曲 https://music.163.com/#/song?id=18969150&userid=1 (来自网易云)",
    "https://y.music.163.com/m/song?id=18969150",
  ])
    assert.equal(parseMusicLink(link).remoteId, "18969150");
  assert.equal(
    parseMusicLink("https://i.y.qq.com/v8/playsong.html?songmid=0039MnYb0qxYhV")
      .remoteId,
    qq.mid,
  );
  assert.equal(
    parseMusicLink("https://i.y.qq.com/n2/m/share/details.html?songid=97773")
      .numeric,
    true,
  );
  assert.deepEqual(parseMusicLink("https://y.qq.com/n/ryqq/playlist/123"), {provider:"qq", playlistId:"123"});
  for (const link of [
    "file:///etc/passwd",
    "http://127.0.0.1:4174/",
    "https://music.163.com.evil.test/song?id=2",
    "https://name:password@music.163.com/song?id=2",
    "https://music.163.com:444/song?id=2",
    "https://y.qq.com/n/ryqq/playlist/invalid",
    "not a url",
  ])
    assert.throws(() => parseMusicLink(link));
});
test("QQ public playlists paginate, retain resolved IDs and use no account credentials", async () => {
  const second = {...qq, mid: "000MkMni19ClKG", name: "Second"};
  const offsets = [];
  const {playlist} = await importMusicLink("https://i2.y.qq.com/n3/other/pages/details/playlist.html?id=88",
    async (url, init) => {
      assert.equal(url, "https://u.y.qq.com/cgi-bin/musicu.fcg");
      assert.equal(init.method, "POST");
      assert.equal(new Headers(init.headers).has("Cookie"), false);
      const {disstid, song_begin} = JSON.parse(init.body).req_0.param;
      assert.equal(disstid, 88);
      offsets.push(song_begin);
      return response({code:0,req_0:{code:0,data:{code:0,total_song_num:3,
        dirinfo:{id:88,title:"Shared",dir_show:1},
        songlist:song_begin === 0 ? [qq, {...qq, mid:"bad"}] : [second],
      }}});
    });
  assert.deepEqual(offsets, [0,2]);
  const plan = planPublicPlaylist([], playlist);
  assert.deepEqual(plan.tracks.map(t=>[t.id,t.publicPlaylist.name]), [
    [`qq:${qq.mid}`,"Shared"],[`qq:${second.mid}`,"Shared"],
  ]);
  assert.equal(planPublicPlaylist(plan.tracks, playlist).imported,0);
});

test("Kugou reads only the public matching song and preserves an original-platform fallback", async () => {
  const id = "gg85uw7b";
  const source = `https://www.kugou.com/mixsong/${id}.html`;
  const track = await importMusicLink(`分享歌曲 ${source}?tracking=1`, async (url, init) => {
    assert.equal(url, source);
    assert.equal(init.redirect, "manual");
    return new Response(`<script>var dataFromSmarty = ${JSON.stringify([
      {encode_album_audio_id:"different",song_name:"Wrong"},
      {encode_album_audio_id:id,song_name:"悟人生",author_name:"祁隆",timelength:266000,play_url:"https://example.com/music.mp3"},
    ])},other=0;</script>`);
  });
  assert.equal(track.title,"悟人生");
  assert.equal(track.artist,"祁隆");
  assert.equal(track.durationHint,266);
  assert.equal(storedRemoteTrack({...track,sourceUrl:"https://example.com"}).sourceUrl,source);
  assert.equal(track.src,undefined);
  const result = await resolveMusic(track, () => assert.fail("restricted playback must make no upstream request"));
  assert.equal(result.status,"restricted");
  assert.equal(result.src,null);
});
test("metadata uses platform IDs and never trusts upstream audio or arbitrary cover URLs", async () => {
  const track = await importMusicLink(
    "https://music.163.com/song?id=18969150",
    async () => response({ code: 200, songs: [ne] }),
  );
  assert.equal(track.artist, "Kanye West");
  assert.equal(track.durationHint, 278.906);
  assert.equal(track.src, undefined);
  const q = await importMusicLink(
    "https://i.y.qq.com/n2/m/share/details.html?songid=97773",
    async () => response({ code: 0, data: [qq] }),
  );
  assert.equal(q.remoteId, qq.mid);
  assert.ok(q.sourceUrl.endsWith(qq.mid));
  await assert.rejects(
    importMusicLink("https://music.163.com/song?id=1", async () =>
      response({ code: 200, songs: [ne] }),
    ),
    /没有找到/,
  );
});
test("short links follow only allowed platform redirects and stop before any offsite request", async () => {
  const calls = [];
  const result = await importMusicLink("https://163cn.tv/abc", async (u) => {
    calls.push(String(u));
    return String(u).includes("163cn.tv")
      ? new Response(null, {
          status: 302,
          headers: { Location: "https://music.163.com/song?id=18969150" },
        })
      : response({ code: 200, songs: [ne] });
  });
  assert.equal(result.remoteId, "18969150");
  assert.equal(calls.length, 3); // short link, song metadata, optional lyrics
  let count = 0;
  await assert.rejects(
    importMusicLink("https://163cn.tv/abc", async () => {
      count++;
      return new Response(null, {
        status: 302,
        headers: { Location: "http://127.0.0.1/private" },
      });
    }),
  );
  assert.equal(count, 1);
  let redirects = 0;
  await assert.rejects(
    importMusicLink("https://163cn.tv/abc", async () => {
      redirects++;
      return new Response(null, {
        status: 302,
        headers: { Location: "https://163cn.tv/next" },
      });
    }),
    /跳转次数/,
  );
  assert.equal(redirects, 4);
});
test("platform JSON reads use Worker-compatible manual redirects and reject unexpected hops", async () => {
  const link = "https://music.163.com/song?id=18969150&uct2=shared";
  const imported = await importMusicLink(link, async (url, init) => {
    assert.equal(init.redirect, "manual");
    assert.ok(!String(url).includes("uct2"));
    return response({ code: 200, songs: [ne] });
  });
  assert.equal(imported.remoteId, "18969150");

  let calls = 0;
  await assert.rejects(importMusicLink(link, async (_url, init) => {
    calls++;
    assert.equal(init.redirect, "manual");
    return Response.redirect("https://example.test/");
  }), /平台暂时未响应/);
  assert.equal(calls, 1);
});
test("public playback distinguishes full audio, previews, restricted access and unsafe media", async () => {
  const ref = { provider: "netease", remoteId: "18969150" };
  for (const trial of [null, { start: 0, end: 30 }]) {
    const r = await resolveMusic(ref, async () =>
      response({
        code: 200,
        data: [
          {
            id: 18969150,
            code: 200,
            url: "http://m7.music.126.net/example.mp3",
            freeTrialInfo: trial,
          },
        ],
      }),
    );
    assert.equal(r.status, trial ? "preview" : "ready");
    assert.ok(r.src.startsWith("https://"));
  }
  const closed = await resolveMusic(ref, async () =>
    response({ code: 200, data: [{ id: 18969150, code: -110, url: null }] }),
  );
  assert.equal(closed.status, "restricted");
  assert.equal(closed.src, null);
  assert.equal(closed.retryable, false);
  const unsafe = await resolveMusic(ref, async () =>
    response({
      code: 200,
      data: [
        { id: 18969150, code: 200, url: "https://untrusted.test/music.mp3" },
      ],
    }),
  );
  assert.equal(unsafe.status, "restricted");
});
test("NetEase retries the same song on its secondary endpoint only when the first reply is incomplete", async () => {
  const reference = { provider: "netease", remoteId: "1947052604" };
  const calls = [];
  const resolved = await resolveMusic(reference, async (url) => {
    const request = new URL(url);
    calls.push(request.hostname);
    assert.deepEqual(JSON.parse(request.searchParams.get("ids")), [reference.remoteId]);
    return calls.length === 1 ? response({ code: 200, data: [] }) : response({
      code: 200,
      data: [{ id: Number(reference.remoteId), code: 200, url: "https://m801.music.126.net/song.mp3" }],
    });
  });
  assert.equal(resolved.status, "ready");
  assert.deepEqual(calls, ["music.163.com", "interface.music.163.com"]);

  calls.length = 0;
  for (const denied of [
    () => response({ code: -460 }),
    () => new Response(null, { status: 403 }),
  ]) {
    calls.length = 0;
    const result = await handleMusicRequest(new Request("https://pocket.test/api/music/resolve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(reference),
    }), async (url) => {
      calls.push(new URL(url).hostname);
      return denied();
    });
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), {
      status: "restricted",
      src: null,
      retryable: false,
      message: "网易云未向当前网页开放播放。可打开原平台，或关联同一版本的本地音频。",
    });
    assert.deepEqual(calls, ["music.163.com"]);
  }
});
test("QQ resolves only the requested entry, never a platform test track or preview posing as full audio", async () => {
  const ref = { provider: "qq", remoteId: qq.mid };
  const payload = (purl) => ({
    code: 0,
    req_0: {
      code: 0,
      data: {
        sip: ["http://aqqmusic.tc.qq.com/"],
        testfile2g: "another-track.m4a",
        midurlinfo: [{ songmid: qq.mid, purl }],
      },
    },
  });
  assert.equal(
    (await resolveMusic(ref, async () => response(payload("")))).status,
    "restricted",
  );
  assert.equal(
    (await resolveMusic(ref, async () => response(payload("C400real.m4a"))))
      .status,
    "ready",
  );
  assert.equal(
    (await resolveMusic(ref, async () => response(payload("RS02preview.mp3"))))
      .status,
    "preview",
  );
  assert.equal(
    (
      await resolveMusic(ref, async () =>
        response(payload("https://untrusted.test/song.mp3")),
      )
    ).status,
    "restricted",
  );
});
test("API bounds body size, rejects cross-origin and malformed input, and preserves useful upstream errors", async () => {
  let calls = 0;
  const fetcher = async () => {
    calls++;
    return response({ code: 200, songs: [ne] });
  };
  const request = (body, headers = {}, method = "POST") =>
    new Request("https://pocket.test/api/music/import", {
      method,
      headers: { "Content-Type": "application/json", ...headers },
      ...(["GET", "HEAD"].includes(method) ? {} : { body }),
    });
  for (const [req, status] of [
    [request("", "", "GET"), 405],
    [request("{}", { Origin: "https://evil.test" }), 403],
    [request("x".repeat(4097)), 413],
    [request("{bad"), 400],
    [request("null"), 400],
    [request("{}", { "Content-Type": "text/plain" }), 415],
  ])
    assert.equal((await handleMusicRequest(req, fetcher)).status, status);
  assert.equal(calls, 0);
  const valid = await handleMusicRequest(
    request(JSON.stringify({ link: "https://music.163.com/song?id=18969150" })),
    fetcher,
  );
  assert.equal(valid.status, 200);
  assert.equal(valid.headers.get("cache-control"), "no-store");
  const error = await handleMusicRequest(
    request(JSON.stringify({ link: "https://music.163.com/song?id=18969150" })),
    async () => new Response("upstream private debug", { status: 503 }),
  );
  assert.equal(error.status, 502);
  assert.ok(!(await error.text()).includes("debug"));
});
test("saved collections keep canonical metadata and strip transient URLs, files and credential fields", () => {
  const raw = {
    provider: "netease",
    remoteId: "18969150",
    title: "Family Business",
    src: "blob:private",
    boundLocal: true,
    sourceUrl: "https://untrusted.test",
    cover: "https://p2.music.126.net/art.jpg",
    cookie: "secret",
  };
  const stored = storedRemoteTrack(raw);
  assert.equal(stored.src, undefined);
  assert.equal(stored.autoLyrics,true);
  assert.equal(storedRemoteTrack({...raw,autoLyrics:false}).autoLyrics,false);
  assert.equal(stored.boundLocal, undefined);
  assert.equal(stored.cookie, undefined);
  assert.equal(stored.sourceUrl, "https://music.163.com/song?id=18969150");
  const previous = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (key) =>
      key === REMOTE_STORAGE
        ? JSON.stringify([raw, raw, { provider: "evil", remoteId: "2" }])
        : null,
  };
  try {
    assert.equal(loadRemoteTracks().length, 1);
  } finally {
    globalThis.localStorage = previous;
  }
});
