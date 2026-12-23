import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
const out = "design/qa/timing";
await fs.mkdir(out, { recursive: true });
const source = {
  format: "yrc",
  origin: "netease",
  remoteId: "100",
  timingVersion: 2,
  label: "Original word-timing fixture",
  text: "[1000,5000](1000,500,0)mint (2300,800,0)light (4000,700,0)drifts",
};
const track = {
  provider: "netease",
  remoteId: "100",
  title: "Original timing fixture",
  artist: "pocket fixture",
  album: "Original",
  durationHint: 48,
  lyricsChecked: true,
  lyricsSource: source,
};
const browser = await chromium.launch({
  executablePath:
    process.env.POCKET_BROWSER_PATH ||
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  headless: true,
});
const checks = [],
  errors = [],
  observations = [];
let current;
async function page(
  lyricsSource = source,
  size = { width: 1487, height: 1058 },
  legacy = false,
) {
  const c = await browser.newContext({ viewport: size, deviceScaleFactor: 1 });
  await c.addInitScript(() =>
    localStorage.setItem(
      "pocket:preferences",
      JSON.stringify({ lyricsEnabled: true, lyricsMode: "inside" }),
    ),
  );
  if (legacy)
    await c.addInitScript(
      (t) => localStorage.setItem("pocket:remote-tracks", JSON.stringify([t])),
      {
        ...track,
        lyricsSource: {
          format: "lrc",
          origin: "netease",
          text: "[00:01]mint light",
        },
        lyricsChecked: true,
      },
    );
  const p = await c.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route("**/api/music/import", (r) =>
    r.fulfill({ json: { track: { ...track, lyricsSource } } }),
  );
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
        lyricsStatus: "ready",
        lyricsChecked: true,
        lyricsSource: source,
      },
    }),
  );
  await p.goto("http://127.0.0.1:4174/#import");
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(350);
  current = p;
  return { p, c };
}
async function add(p) {
  await p
    .getByLabel("网易云或QQ音乐分享链接")
    .fill("https://music.163.com/song?id=100");
  await p.getByRole("button", { name: "导入歌曲", exact: true }).click();
  await expect(p.locator("dialog")).not.toBeVisible();
  await p.locator(".wheel-center").click();
  await p.waitForFunction(
    () => document.querySelector("audio").readyState >= 2,
  );
  await p.locator("audio").evaluate((a) => a.pause());
}
async function seek(p, t) {
  await p.locator("audio").evaluate((a, t) => {
    a.pause();
    a.currentTime = t;
  }, t);
  await p.waitForTimeout(120);
}
async function panel(p) {
  await p.getByRole("button", { name: "播放器设置", exact: true }).click();
  await p.getByRole("tab", { name: "歌词", exact: true }).click();
}
async function check(name, fn) {
  await fn();
  checks.push(name);
  console.log("PASS " + name);
}
try {
  await check(
    "Words appear only at their supplied onsets, including uneven pauses and backward seeking",
    async () => {
      const { p, c } = await page();
      await add(p);
      const region = p.getByRole("region", { name: "逐词歌词" });
      for (const [t, text] of [
        [0.999, ""],
        [1.001, "mint"],
        [2.299, "mint"],
        [2.301, "mint light"],
        [0.8, ""],
      ]) {
        await seek(p, t);
        await expect(region).toHaveText(text);
        if (t === 1.001) await p.evaluate(() => window.__firstLyricNode = document.querySelector('.lyric-word'));
        if (t === 2.301) {
          assert.equal(await p.evaluate(() => window.__firstLyricNode === document.querySelector('.lyric-word')), true);
          await expect(region.locator('.lyric-word')).toHaveCount(2);
        }
      }
      await c.close();
    },
  );
  await check(
    "A real playing audio clock reveals the word at the boundary instead of a separate timer",
    async () => {
      const { p, c } = await page();
      await add(p);
      await seek(p, 0.85);
      await p.evaluate(() => {
        window.onset = null;
        const region = document.querySelector(".lyrics-surface");
        const observer = new MutationObserver(() => {
          if (window.onset === null && region.dataset.wordIndex === "0")
            window.onset = document.querySelector("audio").currentTime;
        });
        observer.observe(region, {
          subtree: true,
          childList: true,
          characterData: true,
          attributes: true,
        });
      });
      await p.locator(".wheel-play").click();
      await expect
        .poll(() => p.evaluate(() => window.onset), { timeout: 5000 })
        .not.toBeNull();
      const onset = await p.evaluate(() => window.onset);
      assert.ok(onset >= 1 && onset < 1.25);
      observations.push({
        kind: "original audio fixture boundary",
        expected: 1,
        observedMediaTime: onset,
      });
      await c.close();
    },
  );
  await check(
    "Per-song early/late calibration takes effect immediately, persists, and never seeks the audio",
    async () => {
      const { p, c } = await page();
      await add(p);
      await seek(p, 1.1);
      await panel(p);
      const slider = p.getByRole("slider", { name: "歌词时间校准" });
      await slider.focus();
      for (let i = 0; i < 8; i++) await slider.press("ArrowRight");
      await expect(slider).toHaveValue("400");
      assert.ok(
        Math.abs(
          (await p.locator("audio").evaluate((a) => a.currentTime)) - 1.1,
        ) < 0.01,
      );
      await p.keyboard.press("Escape");
      await expect(p.locator(".lyrics-surface")).toHaveText("");
      await seek(p, 1.399);
      await expect(p.locator(".lyrics-surface")).toHaveText("");
      await seek(p, 1.401);
      await expect(p.locator(".lyrics-surface")).toHaveText("mint");
      const saved = await p.evaluate(
        () =>
          JSON.parse(localStorage.getItem("pocket:remote-tracks"))[0]
            .lyricOffsetMs,
      );
      assert.equal(saved, 400);
      await p.reload();
      const restored = await p.evaluate(async () => {
        const m = await import("/src/cloud-music.js");
        return m.loadRemoteTracks()[0].lyricOffsetMs;
      });
      assert.equal(restored, 400);
      await c.close();
    },
  );
  await check(
    "Line-only data displays original lyric cues at their supplied timestamps",
    async () => {
      const { p, c } = await page({
        ...source,
        format: "lrc",
        text: "[00:01]mint light\n[00:04]silver moon",
      });
      await p.evaluate(() => { window.Worker = class { postMessage(){setTimeout(()=>this.onmessage?.({data:{type:'error',error:'Original failing audio fixture'}}),20);} terminate(){} }; });
      await add(p);
      await seek(p, 0.999);
      const cue = p.locator(".lyric-fallback-text");
      await expect(cue).toHaveCount(0);
      await seek(p, 1.001);
      await expect(cue).toHaveText("mint light");
      await seek(p, 3.9);
      await expect(cue).toHaveText("mint light");
      await seek(p, 4.001);
      await expect(cue).toHaveText("silver moon");
      await panel(p);
      await expect(p.getByRole('tabpanel', {name:'歌词',exact:true})).toBeVisible();
      await expect(p.locator(".lyric-precision")).toContainText("逐行");
      await expect(p.locator(".lyric-timing-note")).toContainText(
        "逐词时间会自动准备",
      );
      await p.waitForTimeout(350);
      await p.screenshot({ path: `${out}/01-line-source-calibration.png` });
      await c.close();
    },
  );
  await check(
    "Earlier imported platform sources upgrade once to the new timing source",
    async () => {
      const { p, c } = await page(source, { width: 1487, height: 1058 }, true);
      await p.keyboard.press("Escape");
      await p.locator(".wheel-menu").click();
      await p
        .locator(".device-menu button")
        .filter({ hasText: /^Music$/ })
        .click();
      await p.locator(".device-menu button").last().click();
      await expect(p.locator(".lyrics-surface")).toHaveAttribute(
        "data-timing",
        "word",
      );
      await expect
        .poll(() =>
          p.evaluate(
            () =>
              JSON.parse(localStorage.getItem("pocket:remote-tracks"))[0]
                .lyricsSource.timingVersion,
          ),
        )
        .toBe(2);
      await c.close();
    },
  );
  await check(
    "The timing controls fit a narrow phone and can delay and reset the current song",
    async () => {
      const { p, c } = await page(source, { width: 390, height: 844 });
      await add(p);
      await panel(p);
      await p.getByRole("button", { name: "延后 0.1 秒", exact: true }).click();
      await expect(p.getByRole("slider", { name: "歌词时间校准" })).toHaveValue(
        "100",
      );
      await p.getByRole("button", { name: "重置", exact: true }).click();
      await expect(p.getByRole("slider", { name: "歌词时间校准" })).toHaveValue(
        "0",
      );
      assert.equal(
        await p.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
      );
      await p.waitForTimeout(350);
      await p.screenshot({ path: `${out}/02-phone-word-calibration.png` });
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
        observations,
        errors,
        note: "Original lyric/audio fixtures verify the media-clock boundaries and controls, not a commercial vocal recording.",
      },
      null,
      2,
    ),
  );
  console.log(`${checks.length} timing checks passed.`);
} catch (e) {
  await current?.screenshot({ path: `${out}/failure.png` }).catch(() => {});
  await fs.writeFile(
    `${out}/results.json`,
    JSON.stringify(
      { passed: false, checks, observations, errors, error: e.stack },
      null,
      2,
    ),
  );
  throw e;
} finally {
  await browser.close();
}
