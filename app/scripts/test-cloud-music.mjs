import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
const out = "design/qa/cloud-import";
await fs.mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath:
    process.env.POCKET_BROWSER_PATH ||
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  headless: true,
});
const checks = [],
  errors = [],
  live = [];
let currentPage;
async function page(size = { width: 1487, height: 1058 }) {
  const context = await browser.newContext({
    viewport: size,
    deviceScaleFactor: 1,
  });
  const p = await context.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto("http://127.0.0.1:4174/#import");
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(350);
  currentPage = p;
  return { p, context };
}
async function check(name, fn) {
  await fn();
  checks.push(name);
  console.log("PASS " + name);
}
async function importLink(p, link) {
  if (!(await p.locator("dialog").isVisible())) {
    await p.getByRole("button", { name: "播放器设置", exact: true }).click();
    await p.getByRole("tab", { name: "音乐", exact: true }).click();
  }
  await p.getByLabel("网易云或QQ音乐分享链接").fill(link);
  await p.getByRole("button", { name: "导入歌曲", exact: true }).click();
  await expect(p.locator("dialog")).not.toBeVisible({ timeout: 20000 });
}
const storage = (p) =>
  p.evaluate(() => JSON.parse(localStorage.getItem("pocket:remote-tracks")));
async function playSelected(p) {
  await p.locator(".wheel-center").click();
  await p.waitForFunction(
    () => document.querySelector("audio").readyState >= 2,
    null,
    { timeout: 20000 },
  );
  if (await p.locator("audio").evaluate((a) => a.paused))
    await p.locator(".wheel-play").click();
  await expect
    .poll(() => p.locator("audio").evaluate((a) => a.currentTime), {
      timeout: 10000,
    })
    .toBeGreaterThan(0.2);
}
const fixture = {
  provider: "qq",
  remoteId: "000TESTtest0000",
  title: "Original test fixture",
  artist: "pocket test",
  album: "Original test fixture",
  durationHint: 48,
  cover: "/assets/blue-hour.webp",
  sourceUrl: "https://y.qq.com/n/ryqq/songDetail/000TESTtest0000",
};
async function mockImport(p) {
  await p.route("**/api/music/import", (r) =>
    r.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ track: fixture }),
    }),
  );
}
try {
  await check(
    "Import panel has inline validation, real NetEase metadata, duplicate detection and persistent links",
    async () => {
      const { p, context } = await page();
      await p.screenshot({ path: `${out}/01-entry.png` });
      await p
        .getByLabel("网易云或QQ音乐分享链接")
        .fill("https://127.0.0.1/private");
      await p.getByRole("button", { name: "导入歌曲", exact: true }).click();
      await expect(p.getByRole("alert")).toContainText("请粘贴");
      const link =
        "分享 Kanye West 的单曲《Family Business》 https://music.163.com/#/song?id=18969150&userid=1 (来自网易云音乐)";
      await importLink(p, link);
      let saved = await storage(p);
      assert.equal(saved.length, 1);
      assert.equal(saved[0].artist, "Kanye West");
      assert.equal(saved[0].src, undefined);
      await importLink(p, link);
      assert.equal((await storage(p)).length, 1);
      await p.reload();
      assert.equal((await storage(p))[0].title, "Family Business");
      await context.close();
    },
  );
  await check(
    "Restricted Family Business stays silent and exposes the exact platform link and local association",
    async () => {
      const { p, context } = await page();
      await importLink(p, "https://music.163.com/song?id=18969150");
      await p.locator(".wheel-center").click();
      await expect(p.locator(".cloud-source")).toContainText("平台未提供", {
        timeout: 20000,
      });
      assert.equal(await p.locator("audio").getAttribute("src"), null);
      assert.equal(await p.locator("audio").evaluate((a) => a.paused), true);
      await expect(p.getByRole("link", { name: "原平台播放" })).toHaveAttribute(
        "href",
        "https://music.163.com/song?id=18969150",
      );
      await p.waitForTimeout(350);
      await p.screenshot({ path: `${out}/02-restricted.png` });
      await context.close();
    },
  );
  await check(
    "Live public NetEase and QQ sources play through the physical controls and resume without re-resolving",
    async () => {
      for (const [provider, link, title] of [
        [
          "netease",
          "https://music.163.com/song?id=520459807",
          "Sky High (CJMR Remake)",
        ],
        ["qq", "https://y.qq.com/n/ryqq/songDetail/003lFShc0H5TB3", "有何不可"],
      ]) {
        const { p, context } = await page();
        let resolutions = 0;
        p.on("request", (r) => {
          if (r.url().endsWith("/api/music/resolve")) resolutions++;
        });
        await importLink(p, link);
        await playSelected(p);
        await expect(p.locator(".song-label strong")).toHaveText(title);
        const metadata = await p.locator("audio").evaluate((a) => ({
          duration: a.duration,
          time: a.currentTime,
          host: new URL(a.src).hostname,
        }));
        assert.ok(metadata.duration > 200);
        assert.equal(resolutions, 1);
        await p.locator(".wheel-play").click();
        const paused = await p.locator("audio").evaluate((a) => a.currentTime);
        await p.waitForTimeout(300);
        assert.ok(
          Math.abs(
            (await p.locator("audio").evaluate((a) => a.currentTime)) - paused,
          ) < 0.05,
        );
        await p.locator(".wheel-play").click();
        await expect
          .poll(() => p.locator("audio").evaluate((a) => a.currentTime))
          .toBeGreaterThan(paused + 0.15);
        assert.equal(resolutions, 1);
        live.push({ provider, link, title, ...metadata });
        await p.waitForTimeout(1200);
        await p.screenshot({ path: `${out}/03-live-${provider}.png` });
        await context.close();
      }
    },
  );
  await check(
    "Explicit local association uses the chosen original fixture, saves only metadata and supports removal",
    async () => {
      const { p, context } = await page();
      await mockImport(p);
      await p.route("**/api/music/resolve", (r) =>
        r.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            status: "restricted",
            src: null,
            message: "Test fixture: unavailable public source",
          }),
        }),
      );
      await importLink(p, "https://y.qq.com/n/ryqq/songDetail/000TESTtest0000");
      await p.locator(".wheel-center").click();
      await expect(p.locator(".cloud-source")).toBeVisible();
      await p
        .getByLabel("关联本地音频")
        .setInputFiles(path.resolve("public/audio/ambient-0.wav"));
      await p.getByRole("button", { name: "在此播放", exact: true }).click();
      await expect
        .poll(() => p.locator("audio").evaluate((a) => a.currentTime))
        .toBeGreaterThan(0.1);
      assert.ok(
        (await p.locator("audio").getAttribute("src")).startsWith("blob:"),
      );
      const saved = (await storage(p))[0];
      assert.equal(saved.src, undefined);
      assert.equal(saved.boundLocal, undefined);
      await p.getByRole("button", { name: "播放器设置", exact: true }).click();
      await p.getByRole("tab", { name: "音乐", exact: true }).click();
      await p
        .getByRole("button", { name: "移除这首歌曲", exact: true })
        .click();
      assert.equal((await storage(p)).length, 0);
      await context.close();
    },
  );
  await check(
    "Closing the import dialog cancels a pending import without changing the collection",
    async () => {
      const { p, context } = await page();
      await p.route("**/api/music/import", async (r) => {
        await new Promise((resolve) => setTimeout(resolve, 1400));
        await r
          .fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ track: fixture }),
          })
          .catch(() => {});
      });
      await p
        .getByLabel("网易云或QQ音乐分享链接")
        .fill("https://y.qq.com/n/ryqq/songDetail/000TESTtest0000");
      await p.getByRole("button", { name: "导入歌曲", exact: true }).click();
      await p.keyboard.press("Escape");
      await p.waitForTimeout(1600);
      assert.deepEqual(await storage(p), []);
      await expect(p.locator("dialog")).not.toBeVisible();
      await context.close();
    },
  );
  await check(
    "A late audio response cannot replace a newly selected local song",
    async () => {
      const { p, context } = await page();
      await mockImport(p);
      await p.route("**/api/music/resolve", async (r) => {
        await new Promise((resolve) => setTimeout(resolve, 1300));
        await r
          .fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              status: "ready",
              src: "/audio/ambient-0.wav",
              message: "Original fixture only",
            }),
          })
          .catch(() => {});
      });
      await importLink(p, "https://y.qq.com/n/ryqq/songDetail/000TESTtest0000");
      await p.locator(".wheel-center").click();
      await p.locator(".wheel-next").click();
      await p.waitForTimeout(1600);
      await expect(p.locator(".song-label strong")).toHaveText("Quiet Water");
      assert.ok(
        (await p.locator("audio").getAttribute("src")).endsWith(
          "ambient-2.wav",
        ),
      );
      await context.close();
    },
  );
  await check(
    "A provider preview is labeled explicitly in the player",
    async () => {
      const { p, context } = await page();
      await mockImport(p);
      await p.route("**/api/music/resolve", (r) =>
        r.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            status: "preview",
            src: "/audio/ambient-0.wav",
            message: "平台提供的是试听片段。",
          }),
        }),
      );
      await importLink(p, "https://y.qq.com/n/ryqq/songDetail/000TESTtest0000");
      await playSelected(p);
      await expect(p.locator(".song-source-state")).toHaveText("试听片段");
      await p.getByRole("button", { name: "播放器设置", exact: true }).click();
      await p.getByRole("tab", { name: "歌词", exact: true }).click();
      await p.getByRole("button", { name: "屏内歌词", exact: true }).click();
      await p.keyboard.press("Escape");
      await p.waitForTimeout(1200);
      await expect(p.locator(".inside-source-badge")).toHaveText("试听");
      await p.screenshot({ path: `${out}/04-preview-inside-fixture.png` });
      await context.close();
    },
  );
  await check(
    "The import field, action and inline feedback remain usable on narrow phones and landscape screens",
    async () => {
      for (const size of [
        { width: 320, height: 568 },
        { width: 390, height: 844 },
        { width: 844, height: 390 },
      ]) {
        const { p, context } = await page(size);
        const box = await p.locator(".cloud-link-field").boundingBox();
        if (size.width < 600)
          assert.equal(
            await p
              .getByLabel("网易云或QQ音乐分享链接")
              .evaluate((e) => getComputedStyle(e).fontSize),
            "16px",
          );
        assert.ok(box.x >= 0 && box.x + box.width <= size.width);
        await p
          .getByLabel("网易云或QQ音乐分享链接")
          .fill("https://not-a-platform.test/song");
        await p.getByRole("button", { name: "导入歌曲", exact: true }).click();
        await expect(p.getByRole("alert")).toBeVisible();
        assert.equal(
          await p.evaluate(
            () => document.documentElement.scrollWidth > innerWidth,
          ),
          false,
        );
        await p.screenshot({
          path: `${out}/mobile-${size.width}x${size.height}.png`,
        });
        await context.close();
      }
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
        fixtureNote:
          "Local association, preview and cancellation use original pocket audio with explicitly labeled synthetic metadata. Real public playback is tested separately.",
      },
      null,
      2,
    ),
  );
  console.log(`${checks.length} cloud import checks passed.`);
} catch (error) {
  await currentPage?.screenshot({ path: `${out}/failure.png` }).catch(() => {});
  await fs.writeFile(
    `${out}/results.json`,
    JSON.stringify(
      { passed: false, checks, live, errors, error: error.stack },
      null,
      2,
    ),
  );
  throw error;
} finally {
  await browser.close();
}
