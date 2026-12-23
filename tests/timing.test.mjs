import test from "node:test";
import assert from "node:assert/strict";
import {
  parseLyrics,
  wordIndexAt,
  paginateLyrics,
  lyricClock,
  normalizeLyricOffset,
} from "../src/lyrics.js";
import {
  attachTrackLyrics,
  mergeTrackLyrics,
  LYRIC_TIMING_VERSION,
} from "../src/track-lyrics.js";
import {
  remoteTrackForStorage,
  storedRemoteTrack,
} from "../src/cloud-music.js";
import { fetchPlatformLyrics, importMusicLink } from "../worker/music.js";
test("missing word boundaries are never fabricated inside a line or a timed segment", () => {
  const line = parseLyrics("[00:01.00]silver paper\n[00:05.00]drifts");
  assert.deepEqual(
    line.words.map((w) => w.time),
    [1, 1, 5],
  );
  assert.equal(line.granularity, "line");
  assert.equal(line.approximate, false);
  assert.equal(wordIndexAt(line.words, 0.999), -1);
  assert.equal(wordIndexAt(line.words, 1), 1);
  const group = parseLyrics(
    "[00:00.00]<00:01.00>silver paper <00:05.00>drifts",
  );
  assert.deepEqual(
    group.words.map((w) => w.time),
    [1, 1, 5],
  );
  assert.equal(group.granularity, "segment");
  const yrc = attachTrackLyrics({
    lyricsSource: {
      format: "yrc",
      origin: "netease",
      text: "[1000,5000](1000,3000,0)silver paper (5000,1000,0)drifts",
    },
  });
  assert.deepEqual(
    yrc.lyrics.words.map((w) => w.time),
    [1, 1, 5],
  );
  assert.equal(yrc.lyrics.granularity, "segment");
});
test("a simultaneous lyric group starts on a fresh page instead of silently losing its first words", () => {
  const { words } = parseLyrics(
    "[00:00.00]one two three\n[00:02.00]red tan sun",
  );
  const pages = paginateLyrics(words, 7, 30, 10, (s) => s.length);
  assert.deepEqual(
    pages.map((p) => [p.start, p.end]),
    [
      [0, 3],
      [3, 6],
    ],
  );
  assert.deepEqual(
    pages.flatMap((p) => p.lines.flat()),
    [0, 1, 2, 3, 4, 5],
  );
  const large = parseLyrics(
    "[00:00.00]one two red tan sun wet sky low sea old new ice",
  ).words;
  const overflow = paginateLyrics(large, 7, 20, 10, (s) => s.length);
  assert.equal(overflow.length, 1);
  assert.ok(overflow[0].lines.length > 2);
  assert.equal(overflow[0].end, large.length);
});
test("platform YRC credits and the title header are not mistaken for sung words", () => {
  const track = attachTrackLyrics({
    title: "Original", artist: "pocket",
    lyricsSource: { format: "yrc", origin: "netease", text:
      "[1,900](1,900,0)作词 : pocket\n[1000,900](1000,900,0)Original - pocket\n[4000,2000](4000,800,0)silver (5100,500,0)paper",
    },
  });
  assert.deepEqual(track.lyrics.words.map((word) => word.time), [4, 5.1]);
});
test("calibration uses actual media time with explicit early/late boundaries and bounded values", () => {
  const words = [{ time: 1 }, { time: 2 }];
  assert.equal(wordIndexAt(words, lyricClock(2.099, 100)), 0);
  assert.equal(wordIndexAt(words, lyricClock(2.101, 100)), 1);
  assert.equal(wordIndexAt(words, lyricClock(1.899, -100)), 0);
  assert.equal(wordIndexAt(words, lyricClock(1.901, -100)), 1);
  assert.equal(wordIndexAt([{ time: 0 }], lyricClock(0, 100)), -1);
  assert.equal(normalizeLyricOffset(NaN), 0);
  assert.equal(normalizeLyricOffset(9000), 5000);
  assert.equal(normalizeLyricOffset(-9000), -5000);
});
test("a background lyric refresh or reimport preserves the saved per-song calibration", () => {
  const current = {
    provider: "netease",
    remoteId: "100",
    title: "Original",
    lyricOffsetMs: 350,
    lyricsSource: {
      format: "lrc",
      origin: "manual",
      text: "[00:00.00]<00:01.00>silver <00:02.00>paper",
    },
  };
  const stored = remoteTrackForStorage(current);
  assert.equal(stored.lyricOffsetMs, 350);
  const restored = storedRemoteTrack(JSON.parse(JSON.stringify(stored)));
  assert.equal(restored.lyricOffsetMs, 350);
  assert.equal(
    mergeTrackLyrics(restored, { lyricOffsetMs: 0 }).lyricOffsetMs,
    350,
  );
  assert.equal(stored.src, undefined);
});
test("NetEase requests the current word-timing endpoint and prefers supplied YRC over LRC", async () => {
  let requested;
  const result = await fetchPlatformLyrics(
    { provider: "netease", remoteId: "100" },
    async (url) => {
      requested = String(url);
      return Response.json({
        code: 200,
        lrc: { lyric: "[00:01]silver paper" },
        yrc: { lyric: "[1000,2000](1000,800,0)silver (1900,500,0)paper" },
      });
    },
  );
  assert.ok(requested.includes("/api/song/lyric/v1?"));
  assert.equal(result.lyricsSource.format, "yrc");
  assert.equal(result.lyricsSource.timingVersion, LYRIC_TIMING_VERSION);
  const parsed = attachTrackLyrics(result);
  assert.equal(parsed.lyrics.granularity, "word");
  assert.deepEqual(
    parsed.lyrics.words.map((w) => w.time),
    [1, 1.9],
  );
});
test("a matching catalogue entry supplies real word times without changing the selected recording", async () => {
  const phrase = "silver paper lanterns drift above the quiet river beneath the fading moon";
  const line = `[00:01]${phrase}`;
  const yrc = `[1000,14000]${phrase.split(" ").map((word, i) => `(${1000 + i * 900},500,0)${word} `).join("")}`;
  const original = {
    id: 100, name: "Original Song", duration: 48000,
    artists: [{ name: "pocket fixture" }], album: { name: "Original Album" },
  };
  const other = { ...original, id: 101, duration: 48035 };
  const calls = [];
  const fetcher = async (url) => {
    calls.push(String(url));
    if (String(url).includes("/song/detail"))
      return Response.json({ code: 200, songs: [original] });
    if (String(url).includes("/search/"))
      return Response.json({ code: 200, result: { songs: [original, other] } });
    return Response.json({ code: 200, lrc: { lyric: line },
      ...(String(url).includes("id=101&") ? { yrc: { lyric: yrc } } : {}),
    });
  };
  const imported = await importMusicLink("https://music.163.com/song?id=100", fetcher);
  assert.equal(imported.remoteId, "100");
  assert.equal(imported.sourceUrl, "https://music.163.com/song?id=100");
  assert.equal(imported.lyricsSource.remoteId, "101");
  assert.equal(imported.lyricsSource.format, "yrc");
  assert.equal(attachTrackLyrics(imported).lyrics.granularity, "word");
  assert.equal(calls.filter((url) => url.includes("/song/detail")).length, 1);
  for (const mismatch of [
    { duration: 50000 }, { name: "Original Song (Live)" },
    { artists: [{ name: "different artist" }] }, { album: { name: "Live Album" } },
  ]) {
    Object.assign(other, original, { id: 101 }, mismatch);
    const rejected = await fetchPlatformLyrics({ provider: "netease", remoteId: "100" }, fetcher);
    assert.equal(rejected.lyricsSource.format, "lrc");
    assert.equal(rejected.lyricsSource.remoteId, "100");
  }
});
test("an unrelated transcript or failed optional lookup retains original line timing", async () => {
  const original = {
    id: 100, name: "Original", duration: 48000,
    artists: [{ name: "pocket" }], album: { name: "Original" },
  };
  const raw = "[00:01]silver paper lanterns drift above the quiet river beneath the fading moon";
  for (const fail of [false, true]) {
    const result = await fetchPlatformLyrics(
      { provider: "netease", remoteId: "100" },
      async (url) => {
        if (String(url).includes("/song/detail")) return Response.json({ songs: [original] });
        if (String(url).includes("/search/")) {
          if (fail) throw new Error("offline");
          return Response.json({ result: { songs: [{ ...original, id: 101 }] } });
        }
        return Response.json({ code: 200, lrc: { lyric: raw },
          ...(String(url).includes("id=101&") ? { yrc: { lyric: "[1000,2000](1000,500,0)a completely unrelated performance" } } : {}),
        });
      },
    );
    assert.equal(result.lyricsSource.text, raw);
    assert.equal(result.lyricsSource.format, "lrc");
  }
});
