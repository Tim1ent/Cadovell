import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { parseBlob } from "music-metadata";
import {
  fetchPlatformLyrics,
  findLocalLyrics,
  importMusicLink,
} from "../worker/music.js";
import { attachTrackLyrics, mergeTrackLyrics } from "../src/track-lyrics.js";
import {
  companionFor,
  enrichLocalTrack,
  embeddedLyrics,
  transferWordTiming,
} from "../src/local-lyrics.js";
import {
  storedRemoteTrack,
  remoteTrackForStorage,
} from "../src/cloud-music.js";
import { taggedWave } from "./fixtures/lyric-audio.mjs";
const raw =
  "[00:00.00]<00:00.00>paper <00:01.00>lantern\n[00:03.00]<00:03.00>drifts";
const source = {
  format: "lrc",
  text: raw,
  origin: "netease",
  remoteId: "100",
  label: "自动歌词",
};
const response = (x) => Response.json(x);

test("an unusable aligned source recovers its saved original timing or plain text", () => {
  const original = { ...source, text: "[00:02]paper lantern\n[00:08]river echoes" };
  const aligned = { format: "json", origin: "aligned", engine: "tifa-native-v1", text: '{"words":[["paper",null]]}', referenceSource: original };
  const recovered = attachTrackLyrics({ lyricsSource: aligned });
  assert.equal(recovered.lyricsSource.text, original.text);
  assert.equal(recovered.lyrics.granularity, "line");
  assert.deepEqual(recovered.lyrics.words.map(word => word.time), [2, 2, 8, 8]);

  const plain = attachTrackLyrics({ lyricsSource: { ...aligned, referenceSource: { ...original, format: "plain", text: "paper lantern" } } });
  assert.equal(plain.lyricsStatus, "untimed");
  assert.equal(mergeTrackLyrics(plain, { lyricsStatus: "unavailable", lyricsSource: undefined }).lyricsSource.text, "paper lantern");
});
test('matching public word timing upgrades the original transcript without replacing its words', async () => {
  const original=[{text:'月光',time:0,breakBefore:true},{text:'落下',time:0}];
  assert.deepEqual(transferWordTiming(original,[{text:'月',time:1},{text:'光',time:1.4},{text:'落',time:2},{text:'下',time:2.5}]).map(w=>[w.text,w.time]),[['月光',1],['落下',2]]);
  assert.equal(transferWordTiming(original,[{text:'different',time:1}]),null);
  const patch=await enrichLocalTrack({name:'original.wav'},null,async()=>({lyricsSource:{format:'yrc',origin:'netease',text:'[1000,2000](1000,300,0)月(1400,300,0)光(2000,300,0)落(2500,300,0)下'}}),async()=>({common:{title:'Original',artist:'pocket',lyrics:[{text:'[00:00]月光落下'}]},format:{duration:4}}));
  assert.equal(patch.lyrics.granularity,'word');
  assert.equal(patch.lyricsSource.origin,'netease');
});
test("NetEase and QQ automatic lyrics use public plain-text responses and UTF-8 base64 transport", async () => {
  const ne = await fetchPlatformLyrics(
    { provider: "netease", remoteId: "100" },
    async () => response({ code: 200, lrc: { lyric: raw } }),
  );
  assert.equal(ne.lyricsSource.text, raw);
  const qq = await fetchPlatformLyrics(
    { provider: "qq", remoteId: "000TESTtest0000" },
    async () =>
      response({
        code: 0,
        req_0: {
          code: 0,
          data: {
            crypt: 0,
            lyric: Buffer.from("[00:00.00]月光落下").toString("base64"),
          },
        },
      }),
  );
  assert.equal(qq.lyricsSource.text, "[00:00.00]月光落下");
  const denied = await fetchPlatformLyrics(
    { provider: "qq", remoteId: "000TESTtest0000" },
    async () =>
      response({
        code: 0,
        req_0: { code: 0, data: { crypt: 1, lyric: "encrypted" } },
      }),
  );
  assert.equal(denied.lyricsStatus, "unavailable");
  const instrumental = await fetchPlatformLyrics(
    { provider: "netease", remoteId: "100" },
    async () => response({ code: 200, nolyric: true }),
  );
  assert.equal(instrumental.lyricsStatus, "instrumental");
});
test("failure to fetch optional lyrics never prevents importing a playable song record", async () => {
  const track = await importMusicLink(
    "https://music.163.com/song?id=100",
    async (url) =>
      String(url).includes("/song/detail")
        ? response({
            code: 200,
            songs: [
              {
                id: 100,
                name: "Paper Lantern",
                artists: [{ name: "pocket fixture" }],
                album: { name: "Original" },
                duration: 48000,
              },
            ],
          })
        : new Response("service unavailable", { status: 503 }),
  );
  assert.equal(track.title, "Paper Lantern");
  assert.equal(track.lyricsStatus, "unavailable");
  assert.equal(track.lyricsChecked, true);
});
test("exact YRC timings and ordinary line-only LRC are distinguished without future-word reveals", () => {
  const yrc = attachTrackLyrics({
    lyricsSource: {
      ...source,
      format: "yrc",
      text: "[1000,3000](1000,800,0)paper (2100,900,0)lantern",
    },
  });
  assert.deepEqual(
    yrc.lyrics.words.map((x) => x.time),
    [1, 2.1],
  );
  assert.equal(yrc.lyrics.approximate, false);
  const line = attachTrackLyrics({
    lyricsSource: {
      ...source,
      text: "[00:01.00]paper lantern\n[00:04.00]drifts",
    },
  });
  assert.equal(line.lyrics.approximate, false);
  assert.equal(line.lyrics.granularity, "line");
  const credit = attachTrackLyrics({
    lyricsSource: {
      ...source,
      text: "[00:00.00]作词: pocket\n[00:01.00]paper lantern",
    },
  });
  assert.equal(credit.lyrics.words[0].time, 1);
  const header = attachTrackLyrics({
    title: "Paper Lantern",
    artist: "pocket fixture",
    lyricsSource: {
      ...source,
      origin: "qq",
      text: "[00:00.00]作曲: pocket\n[00:02.07]Paper Lantern - pocket fixture\n[00:03.00]paper lantern",
    },
  });
  assert.equal(header.lyrics.words[0].time, 3);
  const titleIsSung = attachTrackLyrics({
    title: "Paper Lantern",
    artist: "pocket fixture",
    lyricsSource: {
      ...source,
      text: "[00:00.00]Paper Lantern\n[00:02.00]drifts",
    },
  });
  assert.equal(titleIsSung.lyrics.words[0].time, 0);
});
test("persistent remote collections retain lyric source and timing but never store transient audio", () => {
  const track = {
    provider: "netease",
    remoteId: "100",
    title: "Paper Lantern",
    lyricsSource: source,
    src: "blob:audio",
    ...attachTrackLyrics({ lyricsSource: source }),
  };
  const saved = remoteTrackForStorage(track);
  assert.equal(saved.lyrics, undefined);
  assert.equal(saved.src, undefined);
  const restored = storedRemoteTrack(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(
    restored.lyrics.words.map((w) => w.time),
    [0, 1, 3],
  );
  const manual = {
    ...track,
    ...attachTrackLyrics({
      lyricsSource: { ...source, origin: "manual", label: "chosen.lrc" },
    }),
    lyricsStatus: "loading",
  };
  assert.equal(
    mergeTrackLyrics(manual, { lyricsStatus: "unavailable" }).lyrics.filename,
    "chosen.lrc",
  );
  assert.equal(
    mergeTrackLyrics(manual, { lyricsStatus: "unavailable" }).lyricsStatus,
    "ready",
  );
});
test("local matching rejects covers, alternate versions and wrong durations", async () => {
  let lyricRequests = 0;
  const fetcher = async (url) => {
    const u = String(url);
    if (u.includes("/search/get"))
      return response({
        result: {
          songs: [
            {
              id: 1,
              name: "Paper Lantern (Live)",
              artists: [{ name: "pocket fixture" }],
              duration: 48000,
            },
            {
              id: 2,
              name: "Paper Lantern",
              artists: [{ name: "Another singer" }],
              duration: 48000,
            },
            {
              id: 3,
              name: "Paper Lantern",
              artists: [{ name: "pocket fixture" }],
              duration: 120000,
            },
          ],
        },
      });
    if (u.includes("client_search"))
      return response({ data: { song: { list: [] } } });
    lyricRequests++;
    return response({ code: 200, lrc: { lyric: raw } });
  };
  assert.equal(
    (
      await findLocalLyrics(
        { title: "Paper Lantern", artist: "pocket fixture", duration: 48 },
        fetcher,
      )
    ).lyricsStatus,
    "unavailable",
  );
  assert.equal(lyricRequests, 0);
  const matched = await findLocalLyrics(
    { title: "Paper Lantern", artist: "pocket fixture", duration: 48 },
    async (url) =>
      String(url).includes("/search/get")
        ? response({
            result: {
              songs: [
                {
                  id: 100,
                  name: "Paper Lantern",
                  artists: [{ name: "pocket fixture" }],
                  duration: 48000,
                  album: { name: "Original" },
                },
              ],
            },
          })
        : response({ code: 200, lrc: { lyric: raw } }),
  );
  assert.equal(matched.lyricsSource.remoteId, "100");
});
test("sidecars are paired deterministically and take priority over embedded and online lyrics", async () => {
  const audio = new File(["audio"], "Paper Lantern.mp3", {
      type: "audio/mpeg",
    }),
    lrc = new File([raw], "Paper Lantern.lrc"),
    other = new File(["[00:00]other"], "Other.lrc");
  assert.equal(companionFor(audio, [audio], [audio, lrc, other]), lrc);
  assert.equal(
    companionFor(
      audio,
      [audio],
      [audio, lrc, new File([raw], "Paper Lantern.lrc")],
    ),
    null,
  );
  let online = 0;
  const result = await enrichLocalTrack(
    audio,
    lrc,
    async () => {
      online++;
    },
    async () => ({
      common: {
        title: "Paper Lantern",
        artist: "pocket fixture",
        lyrics: [{ text: "[00:00]other" }],
      },
      format: { duration: 48 },
    }),
  );
  assert.equal(result.lyricsSource.origin, "sidecar");
  assert.equal(result.lyrics.words[0].text, "paper");
  assert.equal(online, 0);
  const noTags = await enrichLocalTrack(
    new File(["x"], "random.mp3"),
    null,
    async () => {
      online++;
    },
    async () => ({}),
  );
  assert.equal(noTags.lyricsStatus, "unavailable");
  assert.equal(online, 0);
});
test("actual embedded LRC and SYLT tags are parsed from an audio Blob without uploading it", async () => {
  const wave = await fs.readFile(
    new URL("../public/audio/ambient-0.wav", import.meta.url),
  );
  for (const option of [
    { lyrics: raw },
    {
      sylt: [
        { text: "paper", timestamp: 0 },
        { text: "lantern", timestamp: 1000 },
      ],
    },
  ]) {
    const blob = new File([taggedWave(wave, option)], "embedded.wav", {
      type: "audio/wav",
    });
    const metadata = await parseBlob(blob, {
      skipCovers: true,
      duration: true,
    });
    assert.equal(metadata.common.title, "Paper Lantern");
    const parsed = attachTrackLyrics({
      lyricsSource: embeddedLyrics(metadata.common.lyrics),
    });
    assert.equal(parsed.lyrics.words[0].text, "paper");
    assert.equal(parsed.lyrics.words[1].time, 1);
  }
  const plain = attachTrackLyrics({
    lyricsSource: embeddedLyrics([
      { text: "Original words without any timestamps" },
    ]),
  });
  assert.equal(plain.lyricsStatus, "untimed");
  assert.equal(plain.lyrics, undefined);
});
