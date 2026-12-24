import test from "node:test";
import assert from "node:assert/strict";
import {
  parseLyrics,
  wordIndexAt,
  hasWordOnsets,
  paginateLyrics,
  appendLyricWord,
  lyricLayout,
} from "../src/lyrics.js";
import { startupPreferences, normalizePreferences } from "../src/preferences.js";

test("only independent word onsets reach the player", () => {
  for(const text of ["[00:02]paper lantern", "[00:02]<00:02>paper lantern <00:04>drifts away", "[00:02]<00:02>one <00:02>two", "[00:02]天空下着雨"]) {
    assert.equal(hasWordOnsets(parseLyrics(text).words),false);
  }
  assert.equal(hasWordOnsets([{time:1,text:"one two"}]),false);
  const {words}=parseLyrics("[00:02]<00:02>paper <00:04>lantern");
  assert.equal(hasWordOnsets(words),true);
  assert.equal(wordIndexAt(words,3.99),0);
  assert.equal(wordIndexAt(words,4),1);
});
test("startup caps loud settings without overriding mute or later changes",()=>{
  for(const [volume,want] of [[1,.15],[.6,.15],[undefined,.15],[0,0],[.06,.06]])
    assert.equal(startupPreferences({volume}).volume,want);
  assert.equal(normalizePreferences({volume:.9}).volume,.9);
});

test("word LRC keeps exact word timestamps, verse breaks and no early reveals", () => {
  const result = parseLyrics(
    "[ti:Example]\n[00:01.00]<00:01.125>hold <00:02.50>the <00:04.000>light\n[00:05.00]<00:05.00>until",
    20,
  );
  assert.equal(result.kind, "word");
  assert.equal(result.approximate, false);
  assert.deepEqual(
    result.words.map((w) => w.time),
    [1.125, 2.5, 4, 5],
  );
  assert.equal(wordIndexAt(result.words, 1.124), -1);
  assert.equal(wordIndexAt(result.words, 2.5), 1);
  assert.equal(result.words[3].breakBefore, true);
});
test("line-only LRC keeps its original line onsets and rejects files without usable timing", () => {
  const result = parseLyrics("[00:00.00]hold the\n[00:02.00]light", 8);
  assert.equal(result.approximate, false);
  assert.equal(result.granularity, "line");
  assert.deepEqual(
    result.words.map((w) => w.time),
    [0, 0, 2],
  );
  assert.throws(() => parseLyrics("future words with no time"));
});
test("page stays until the next row is needed and backward seeking recovers the original page", () => {
  const words = Array.from({ length: 12 }, (_, i) => ({
    text: "abc",
    time: i,
  }));
  const pages = paginateLyrics(words, 7, 20, 10, (t) => t.length);
  assert.deepEqual(
    pages.map((p) => [p.start, p.end]),
    [
      [0, 4],
      [4, 8],
      [8, 12],
    ],
  );
  assert.deepEqual(
    paginateLyrics(words, 7, 18, 10, (t) => t.length, 8).map((p) => [
      p.start,
      p.end,
    ]),
    pages.map((p) => [p.start, p.end]),
  );
  const pageAt = (t) =>
    pages.find(
      (p) => wordIndexAt(words, t) >= p.start && wordIndexAt(words, t) < p.end,
    );
  assert.equal(pageAt(3.999).start, 0);
  assert.equal(pageAt(4).start, 4);
  assert.equal(pageAt(1).start, 0);
  assert.deepEqual(
    pages.flatMap((p) => p.lines.flat()),
    words.map((_, i) => i),
  );
});
test("verse breaks and long words never produce invalid page ranges or lose words", () => {
  const words = [
    { text: "one" },
    { text: "two", breakBefore: true },
    { text: "abcdefghij" },
    { text: "last" },
  ];
  const pages = paginateLyrics(words, 5, 30, 10, (t) => t.length);
  assert.deepEqual(
    pages.flatMap((p) => p.lines.flat()),
    [0, 1, 2, 3],
  );
  assert.ok(pages.every((p) => Number.isFinite(p.end) && p.end > p.start));
  assert.equal(appendLyricWord("月光", "落下"), "月光落下");
  assert.equal(appendLyricWord("hello", ","), "hello,");
  assert.equal(
    paginateLyrics(words.slice(0, 2), 20, 30, 10, (t) => t.length, 10, false)[0]
      .lines.length,
    1,
  );
});
test("mirrored docks keep a real gap and phone layouts follow screen orientation", () => {
  const left = lyricLayout(1487, 1058, "left", false),
    right = lyricLayout(1487, 1058, "right", false);
  assert.ok(Math.abs(left.x + right.x - 1487) < 0.01);
  assert.equal(left.font, right.font);
  assert.ok(left.area.left > left.x + 150 * left.scale);
  assert.ok(right.area.left + right.area.width < right.x - 150 * right.scale);
  assert.equal(lyricLayout(390, 844, "left", false).mode, "inside");
  const below = lyricLayout(390, 844, "below", true);
  assert.equal(below.mode, "below");
  assert.equal(below.area.left, below.x - 338 * below.scale);
  assert.equal(below.area.top, below.y + 150 * below.scale + 14);
  assert.equal(below.area.top + below.area.height, 844 - 16);
  const phoneRight = lyricLayout(844, 390, "right", true);
  assert.equal(phoneRight.mode, "right");
  assert.ok(phoneRight.area.left + phoneRight.area.width < phoneRight.x - 338 * phoneRight.scale);
  assert.equal(phoneRight.area.height, 300 * phoneRight.scale);
  assert.equal(lyricLayout(932, 430, "inside", true).area, null);
  assert.equal(
    normalizePreferences({ lyricsEnabled: true, lyricsMode: "right" })
      .lyricsMode,
    "right",
  );
  assert.equal(
    normalizePreferences({ lyricsMode: "broken" }).lyricsMode,
    "left",
  );
});
