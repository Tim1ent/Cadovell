import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { taggedWave } from "../tests/fixtures/lyric-audio.mjs";
const out = "design/qa/auto-lyrics";
await fs.mkdir(out, { recursive: true });
const wave = await fs.readFile("public/audio/ambient-0.wav");
const original =
  "[00:00.000]<00:00.000>paper <00:01.000>lantern\n[00:03.000]<00:03.000>drifts";
const source = {
  format: "lrc",
  origin: "netease",
  timingVersion: 2,
  text: original,
  remoteId: "100",
  label: "网易云 · 自动歌词",
};
const browser = await chromium.launch({
  executablePath:
    process.env.POCKET_BROWSER_PATH ||
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  headless: true,
});
const errors = [],
  checks = [],
  live = [];
let current;
async function page(
  hash = "#lyrics",
  viewport = { width: 1487, height: 1058 },
  init,
  setup,
) {
  const c = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  if (init) await c.addInitScript(init);
  const p = await c.newPage();
  await p.route('**/api/local-alignment/status',r=>r.fulfill({json:{available:false}}));
  p.on("pageerror", (e) => errors.push(e.message));
  if(setup)await setup(p);
  await p.goto("http://127.0.0.1:4174/" + hash);
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(400);
  current = p;
  return { p, c };
}
async function check(name, fn) {
  await fn();
  checks.push(name);
  console.log("PASS " + name);
}
async function musicPanel(p) {
  if (!(await p.locator("dialog").isVisible()))
    await p.getByRole("button", { name: "播放器设置", exact: true }).click();
  await p.getByRole("tab", { name: "音乐", exact: true }).click();
}
async function local(p, files) {
  await musicPanel(p);
  await p.getByLabel("选择本地音乐文件").setInputFiles(files);
  await expect(p.locator("dialog")).not.toBeVisible();
  await expect(p.locator('.device-frame')).toHaveAttribute('data-view','now');
}
async function lyricPanel(p) {
  await p.getByRole("button", { name: "播放器设置", exact: true }).click();
  await p.getByRole("tab", { name: "歌词", exact: true }).click();
}
async function seek(p, t) {
  await p.locator("audio").evaluate((a, t) => {
    a.pause();
    a.currentTime = t;
  }, t);
  await p.waitForTimeout(180);
  await expect(p.locator(".notice")).not.toContainText(/无法播放|请导入可播放/);
}
try {
  await check(
    "Real NetEase and QQ imports retain timed lyrics and restore them after reload without manual LRC",
    async () => {
      for (const [provider, link] of [
        ["netease", "https://music.163.com/song?id=18969150"],
        ["qq", "https://y.qq.com/n/ryqq/songDetail/003lFShc0H5TB3"],
      ]) {
        const { p, c } = await page("#import");
        await p.getByLabel("网易云或QQ音乐分享链接").fill(link);
        await p.getByRole("button", { name: "导入歌曲", exact: true }).click();
        await expect.poll(() => p.evaluate(() => JSON.parse(localStorage.getItem('pocket:remote-tracks') || '[]').length),{timeout:20000}).toBe(1);
        const stats = await p.evaluate(async () => {
          const { loadRemoteTracks } = await import("/src/cloud-music.js");
          const t = loadRemoteTracks()[0];
          return {
            status: t.lyricsStatus,
            words: t.lyrics?.words?.length || 0,
            chars: t.lyricsSource?.text?.length || 0,
            approximate: t.lyrics?.approximate,
            origin: t.lyricsSource?.origin,
            sourceId: t.lyricsSource?.remoteId,
            format: t.lyricsSource?.format,
            granularity: t.lyrics?.granularity,
          };
        });
        assert.equal(stats.status, "ready");
        assert.ok(stats.words > 20);
        assert.equal(stats.origin, provider);
        assert.equal(stats.approximate, false);
        if (provider === "netease") {
          assert.equal(stats.format, "yrc");
          assert.equal(stats.granularity, "word");
        } else assert.equal(stats.granularity, "line");
        await p.reload();
        const persisted = await p.evaluate(() => {
          const t = JSON.parse(localStorage.getItem("pocket:remote-tracks"))[0];
          return {
            chars: t.lyricsSource?.text?.length,
            hasAudio: !!t.src,
            hasWordArray: !!t.lyrics,
          };
        });
        assert.equal(persisted.chars, stats.chars);
        assert.equal(persisted.hasAudio, false);
        assert.equal(persisted.hasWordArray, false);
        live.push({ provider, link, ...stats });
        await c.close();
      }
    },
  );
  await check(
    "Platform lookup runs first; unmatched songs retain their embedded original timing and seeking",
    async () => {
      const { p, c } = await page();
      let lookups = 0;
      await p.route("**/api/music/lyrics", (r) => {
        lookups++;
        return r.fulfill({
          json: { lyricsStatus: "unavailable", lyricsChecked: true },
        });
      });
      await local(p, {
        name: "embedded.wav",
        mimeType: "audio/wav",
        buffer: taggedWave(wave, { lyrics: original }),
      });
      await expect(p.getByRole("region", { name: "逐词歌词" })).toHaveText(
        "paper",
        { timeout: 20000 },
      );
      await seek(p, 1.1);
      await expect
        .poll(async () =>
          (await p.getByRole("region", { name: "逐词歌词" }).innerText())
            .replace(/\s+/g, " ")
            .trim(),
        )
        .toBe("paper lantern");
      assert.equal(lookups, 1);
      await p.waitForTimeout(1100);
      await p.screenshot({ path: `${out}/01-embedded-original-fixture.png` });
      await c.close();
    },
  );
  await check(
    "A batch pairs each sidecar with its own song and prefers it to embedded text",
    async () => {
      const { p, c } = await page();
      await local(p, [
        {
          name: "A.wav",
          mimeType: "audio/wav",
          buffer: taggedWave(wave, {
            title: "Original A",
            lyrics: "[00:00]copper",
          }),
        },
        {
          name: "B.wav",
          mimeType: "audio/wav",
          buffer: taggedWave(wave, {
            title: "Original B",
            lyrics: "[00:00]copper",
          }),
        },
        {
          name: "A.lrc",
          mimeType: "text/plain",
          buffer: Buffer.from("[00:00.00]<00:00.00>mint <00:01.00>light"),
        },
        {
          name: "B.lrc",
          mimeType: "text/plain",
          buffer: Buffer.from("[00:00.00]<00:00.00>blue <00:01.00>paper"),
        },
      ]);
      await p.locator('.wheel-next').click();
      await expect(p.getByRole("region", { name: "逐词歌词" })).toHaveText(
        "blue",
        { timeout: 20000 },
      );
      await seek(p, 1.1);
      await expect(p.getByRole("region", { name: "逐词歌词" })).toHaveText(
        "blue paper",
      );
      await lyricPanel(p);
      await expect(p.locator(".lyrics-file-section")).toContainText("B.lrc");
      await c.close();
    },
  );
  await check(
    "Local metadata matching sends only song information and prepares lyrics before automatic playback",
    async () => {
      const { p, c } = await page();
      let request;
      await p.route("**/api/music/lyrics", async (r) => {
        request = r.request().postDataJSON();
        await new Promise((resolve) => setTimeout(resolve, 700));
        await r.fulfill({
          json: {
            lyricsStatus: "ready",
            lyricsChecked: true,
            lyricsSource: source,
          },
        });
      });
      await local(p, {
        name: "local-metadata.wav",
        mimeType: "audio/wav",
        buffer: taggedWave(wave),
      });
      await expect(p.getByRole("region", { name: "逐词歌词" })).toHaveText(
        "paper",
        { timeout: 20000 },
      );
      assert.equal(request.title, "Paper Lantern");
      assert.equal(request.artist, "pocket fixture");
      assert.deepEqual(Object.keys(request).sort(), [
        "album",
        "artist",
        "duration",
        "title",
      ]);
      await expect.poll(() => p.locator("audio").evaluate((a) => a.currentTime)).toBeGreaterThan(0.1);
      assert.ok(
        (await p.locator("audio").getAttribute("src")).startsWith("blob:"),
      );
      await c.close();
    },
  );
  await check(
    "A manual lyric file wins against a late automatic match",
    async () => {
      const { p, c } = await page();
      let release;
      const gate = new Promise((resolve) => (release = resolve));
      await p.route("**/api/music/lyrics", async (r) => {
        await gate;
        await r
          .fulfill({
            json: {
              lyricsStatus: "ready",
              lyricsChecked: true,
              lyricsSource: source,
            },
          })
          .catch(() => {});
      });
      await local(p, {
        name: "race.wav",
        mimeType: "audio/wav",
        buffer: taggedWave(wave),
      });
      await seek(p, 0);
      await lyricPanel(p);
      await p.getByLabel("选择歌词文件").setInputFiles({
        name: "chosen.lrc",
        mimeType: "text/plain",
        buffer: Buffer.from("[00:00.00]<00:00.00>chosen <00:01.00>light"),
      });
      release();
      await p.waitForTimeout(400);
      await expect(p.locator(".lyrics-file-section")).toContainText(
        "chosen.lrc",
      );
      await p.keyboard.press("Escape");
      await expect(p.getByRole("region", { name: "逐词歌词" })).toHaveText(
        "chosen",
      );
      await c.close();
    },
  );
  await check(
    "A failed lyric lookup leaves the local song playing and the manual import action available",
    async () => {
      const { p, c } = await page();
      await p.route("**/api/music/lyrics", (r) =>
        r.fulfill({
          status: 503,
          json: { error: "Original test: lyric service unavailable" },
        }),
      );
      await local(p, {
        name: "no-lyrics.wav",
        mimeType: "audio/wav",
        buffer: taggedWave(wave),
      });
      await expect(
        p.getByRole("region", { name: "逐词歌词", exact: true }),
      ).toContainText('没有匹配到平台原歌词', { timeout: 20000 });
      await expect
        .poll(() => p.locator("audio").evaluate((a) => a.currentTime))
        .toBeGreaterThan(0.1);
      await c.close();
    },
  );
  await check(
    "Existing link collections can fetch missing lyrics when selected",
    async () => {
      const init = () =>
        localStorage.setItem(
          "pocket:remote-tracks",
          JSON.stringify([
            {
              provider: "netease",
              remoteId: "100",
              title: "Original legacy fixture",
              artist: "pocket fixture",
              album: "Original",
            },
          ]),
        );
      const setup=async(p)=>{
      await p.route("**/api/music/resolve", (r) =>
        r.fulfill({
          json: {
            status: "ready",
            src: "/audio/ambient-0.wav",
            message: "Original fixture",
          },
        }),
      );
      await p.route("**/api/music/lyrics", (r) =>
        r.fulfill({
          json: {
            lyricsSource: {
              ...source,
              text: "[00:00.00]<00:00.00>paper <00:01.00>lantern\n[00:04.00]<00:04.00>drifts",
            },
            lyricsStatus: "ready",
            lyricsChecked: true,
          },
        }),
      );
      };
      const { p, c } = await page('#lyrics',{width:1487,height:1058},init,setup);
      await p.locator(".wheel-menu").click();
      await p
        .locator(".device-menu button")
        .filter({ hasText: /^Music$/ })
        .click();
      await p.locator(".device-menu button").last().click();
      await expect(p.getByRole("region", { name: "逐词歌词" })).toContainText(
        "paper",
        { timeout: 20000 },
      );
      await lyricPanel(p);
      await expect(p.locator(".lyric-precision")).toContainText('逐词时间同步');
      await c.close();
    },
  );
  await check(
    "Unsynchronized embedded words remain readable on a phone without pretending to have sung-word timing",
    async () => {
      const { p, c } = await page("#lyrics", { width: 390, height: 844 });
      await local(p, {
        name: "untimed.wav",
        mimeType: "audio/wav",
        buffer: taggedWave(wave, {
          artist: "",
          lyrics: "Original words beneath an orange morning sky",
        }),
      });
      await expect(p.getByRole('region',{name:'原歌词 · 未同步'})).toContainText(
        'Original words beneath an orange morning sky',
        {timeout:20000},
      );
      assert.equal(await p.locator(".lyric-line").count(), 0);
      await lyricPanel(p);
      await p.locator(".untimed-lyrics summary").click();
      await expect(p.getByLabel("未同步歌词文本")).toHaveValue(
        "Original words beneath an orange morning sky",
      );
      await p.screenshot({
        path: `${out}/02-phone-untimed-original-fixture.png`,
      });
      await c.close();
    },
  );
  assert.deepEqual(errors, []);
  await fs.writeFile(
    `${out}/results.json`,
    JSON.stringify(
      {
        passed: true,
        checks,
        live,
        errors,
        note: "Actual platform checks retain only counts/provenance. All displayed lyric screenshots use original fixtures, never commercial lyric text.",
      },
      null,
      2,
    ),
  );
  console.log(`${checks.length} automatic lyric checks passed.`);
} catch (e) {
  await current?.screenshot({ path: `${out}/failure.png` }).catch(() => {});
  await fs.writeFile(
    `${out}/results.json`,
    JSON.stringify(
      { passed: false, checks, live, errors, error: e.stack },
      null,
      2,
    ),
  );
  throw e;
} finally {
  await browser.close();
}
