import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {DEMO_LYRICS} from '../src/lyrics.js';
let resetIndex,resetTime;
const out = "design/qa/lyrics/final";
await fs.mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath:
    process.env.POCKET_BROWSER_PATH ||
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  headless: true,
});
const errors = [],
  checks = [];
const context = await browser.newContext({
  viewport: { width: 1487, height: 1058 },
  deviceScaleFactor: 1,
});
async function isolateAccount(context) {
  await context.route('**/api/netease/status',r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({available:true,loggedIn:false,library:null,sync:{stage:'idle'}})}));
}
await isolateAccount(context);
const p = await context.newPage();
function monitor(p) {
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("response", (r) => {
    if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`);
  });
}
monitor(p);
async function seek(t) {
  await p.locator("audio").evaluate((a, t) => {
    a.currentTime = t;
  }, t);
  await p.waitForTimeout(150);
}
async function shot(page, name) {
  await page.waitForTimeout(350);
  await page.screenshot({ path: `${out}/${name}.png` });
}
async function check(name, fn) {
  await fn();
  checks.push(name);
  console.log("PASS " + name);
}
async function mode(name) {
  await p.getByRole("button", { name: "播放器设置", exact: true }).click();
  await p.getByRole("tab", { name: "歌词", exact: true }).click();
  await p.getByRole("button", { name, exact: true }).click();
  await p.keyboard.press("Escape");
  await p.waitForTimeout(1200);
}
try {
  await p.goto("http://127.0.0.1:4174/#lyrics");
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(1200);
  await check(
    "Only sung words appear, accumulate from the top, and reset as one page",
    async () => {
      await expect(p.getByRole("region", { name: "逐词歌词" })).toHaveText(
        "hold",
      );
      await shot(p, "01-start");
      await seek(1.21);
      await expect(p.getByRole("region", { name: "逐词歌词" })).toHaveText(
        "hold the",
      );
      await seek(18.1);
      resetIndex=Number(await p.locator('.lyrics-surface').getAttribute('data-page-start'));
      assert.ok(resetIndex>0);resetTime=DEMO_LYRICS.words[resetIndex].time;
      await seek(resetTime-.02);
      await expect(p.locator(".lyrics-surface")).toHaveAttribute(
        "data-page-start",
        "0",
      );
      await expect(p.locator(".lyric-line").last()).toContainText(DEMO_LYRICS.words[resetIndex-1].text);
      assert.ok(
        !(await p.locator(".lyrics-surface").innerText()).includes("until"),
      );
      await shot(p, "02-filled");
      await seek(resetTime+.01);
      await expect(p.locator(".lyrics-surface")).toHaveText(DEMO_LYRICS.words[resetIndex].text);
      await expect(p.locator(".lyrics-surface")).toHaveAttribute(
        "data-page-start",
        String(resetIndex),
      );
      await shot(p, "03-reset");
    },
  );
  await check(
    "Playback continues through page changes; pause and backward seeking stay synchronized",
    async () => {
      await seek(resetTime-.2);
      await p.locator(".wheel-play").click();
      await p.waitForTimeout(500);
      assert.equal(await p.locator("audio").evaluate((a) => a.paused), false);
      assert.ok(await p.locator("audio").evaluate((a,t) => a.currentTime > t,resetTime));
      await expect(p.locator(".lyrics-surface")).toHaveText(DEMO_LYRICS.words[resetIndex].text);
      await p.locator(".wheel-play").click();
      const frozen = await p.locator(".lyrics-surface").innerText();
      await p.waitForTimeout(400);
      assert.equal(await p.locator(".lyrics-surface").innerText(), frozen);
      await seek(0);
      await expect(p.locator(".lyrics-surface")).toHaveText("hold");
    },
  );
  await check(
    "Right and centered modes preserve mirror alignment, foreground player and audio position",
    async () => {
      await seek(6.1);
      await mode("机身居右");
      await expect(p.locator(".device-frame")).toHaveAttribute(
        "data-lyrics-mode",
        "right",
      );
      assert.equal(
        await p
          .locator(".lyrics-surface")
          .evaluate((e) => getComputedStyle(e).textAlign),
        "right",
      );
      await shot(p, "04-right");
      await mode("居中背景");
      await expect(p.locator(".device-frame")).toHaveAttribute(
        "data-lyrics-mode",
        "center",
      );
      assert.ok(
        (await p
          .locator(".device-frame")
          .evaluate((e) => Number(getComputedStyle(e).zIndex))) >
          (await p
            .locator(".lyrics-surface")
            .evaluate((e) => Number(getComputedStyle(e).zIndex))),
      );
      assert.ok(await p.locator("audio").evaluate((a) => a.currentTime >= 6));
      await shot(p, "05-center");
    },
  );
  await check(
    "Internal lyrics keep one logical font scale in portrait and landscape",
    async () => {
      await mode("屏内歌词");
      await seek(0);
      await expect(p.locator(".device-frame")).toHaveAttribute(
        "data-view",
        "now",
      );
      const font = await p
        .locator(".inside-lyrics")
        .evaluate((e) => getComputedStyle(e).fontSize);
      await shot(p, "06-inside-portrait");
      await p.getByRole("button", { name: "横放播放器", exact: true }).click();
      await p.waitForTimeout(1200);
      await expect(p.locator(".device-frame")).toHaveAttribute(
        "data-view",
        "now",
      );
      assert.equal(
        await p
          .locator(".inside-lyrics")
          .evaluate((e) => getComputedStyle(e).fontSize),
        font,
      );
      await shot(p, "07-inside-landscape");
    },
  );
  await check(
    "Toggle restores the regular player without resetting audio, and settings persist",
    async () => {
      await seek(4.1);
      await p.getByRole("button", { name: "隐藏歌词", exact: true }).click();
      await expect(p.locator(".lyrics-surface")).toHaveCount(0);
      assert.ok(await p.locator("audio").evaluate((a) => a.currentTime >= 4));
      assert.equal(await p.evaluate(() => location.hash), "");
      await p.getByRole("button", { name: "显示歌词", exact: true }).click();
      await p.waitForTimeout(1200);
      await p.reload();
      await p.waitForTimeout(400);
      await expect(p.locator(".device-frame")).toHaveAttribute(
        "data-lyrics-mode",
        "inside",
      );
      await expect(
        p.getByRole("button", { name: "隐藏歌词", exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
    },
  );
  await check(
    "Local songs use imported word timing; malformed lyrics retain the previous valid data",
    async () => {
      await p.getByRole("button", { name: "导入音乐与管理收藏" }).click();
      await p
        .getByLabel("选择本地音乐文件")
        .setInputFiles(path.resolve("public/audio/ambient-1.wav"));
      await expect(p.locator('.device-frame')).toHaveAttribute('data-view','now');
      await p.waitForTimeout(500);
      await expect(
        p.getByRole("region", { name: "逐词歌词", exact: true }),
      ).toContainText('没有匹配到平台原歌词', { timeout:20000 });
      await p.getByRole('button',{name:'播放器设置',exact:true}).click();
      await p.getByRole('tab',{name:'歌词',exact:true}).click();
      await p.getByLabel("选择歌词文件").setInputFiles({
        name: "words.lrc",
        mimeType: "text/plain",
        buffer: Buffer.from(
          "[00:00.00]<00:00.50>alpha <00:01.50>beta <00:03.00>gamma",
        ),
      });
      await p.keyboard.press("Escape");
      await p.locator("audio").evaluate((a) => a.pause());
      await seek(0.6);
      await expect(p.locator(".lyrics-surface")).toHaveText("alpha");
      await seek(2);
      await expect(p.locator(".lyric-word")).toHaveText(["alpha", "beta"]);
      await p.getByRole("button", { name: "播放器设置" }).click();
      await p.getByRole("tab", { name: "歌词", exact: true }).click();
      await p.getByLabel("选择歌词文件").setInputFiles({
        name: "invalid.lrc",
        mimeType: "text/plain",
        buffer: Buffer.from("no timing here"),
      });
      await expect(p.locator(".notice")).toContainText("未找到有效");
      await expect(p.getByRole("alert")).toBeVisible();
      await expect(p.getByRole("alert")).toContainText("未找到有效");
      await expect(p.locator(".lyrics-file-section")).toContainText(
        "words.lrc",
      );
      await shot(p, "08-import");
      await p
        .getByLabel("选择歌词文件")
        .setInputFiles({
          name: "words-fixed.lrc",
          mimeType: "text/plain",
          buffer: Buffer.from(
            "[00:00.00]<00:00.50>alpha <00:01.50>beta <00:03.00>gamma",
          ),
        });
      await expect(p.getByRole("alert")).toHaveCount(0);
      await expect(p.locator(".lyrics-file-section")).toContainText(
        "words-fixed.lrc",
      );
      await p.keyboard.press("Escape");
      await seek(2);
      await expect(p.locator(".lyric-word")).toHaveText(["alpha", "beta"]);
    },
  );
  await check(
    "Phone and tablet lyrics remain inside the device, with no viewport overflow",
    async () => {
      for (const size of [
        { width: 320, height: 568 },
        { width: 390, height: 844 },
        { width: 768, height: 1024 },
        { width: 844, height: 390 },
      ]) {
        const c = await browser.newContext({
          viewport: size,
          deviceScaleFactor: 1,
          hasTouch: true,
        });
        await c.addInitScript(() =>
          localStorage.setItem(
            "pocket:preferences",
            JSON.stringify({ lyricsEnabled: true, lyricsMode: "left" }),
          ),
        );
        await isolateAccount(c);
        const m = await c.newPage();
        monitor(m);
        await m.goto("http://127.0.0.1:4174/");
        await m.waitForTimeout(500);
        await expect(m.locator(".device-frame")).toHaveAttribute(
          "data-lyrics-mode",
          "inside",
        );
        if (size.width > size.height)
          await expect(m.locator(".device-frame")).toHaveAttribute(
            "data-orientation",
            "landscape",
          );
        const box = await m.locator(".device-frame").boundingBox();
        assert.ok(
          box.x >= 0 &&
            box.y >= 0 &&
            box.x + box.width <= size.width + 1 &&
            box.y + box.height <= size.height + 1,
        );
        assert.equal(
          await m.evaluate(
            () => document.documentElement.scrollWidth > innerWidth,
          ),
          false,
        );
        await shot(m, `mobile-${size.width}x${size.height}`);
        await c.close();
      }
    },
  );
  await check(
    "Gravity rotates the live lyric screen instead of replacing it with Cover Flow",
    async () => {
      const c = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      });
      await c.addInitScript(() => {
        localStorage.setItem(
          "pocket:preferences",
          JSON.stringify({ lyricsEnabled: true, lyricsMode: "inside" }),
        );
        Object.defineProperty(DeviceOrientationEvent, "requestPermission", {
          configurable: true,
          value: async () => "granted",
        });
      });
      await isolateAccount(c);
      const m = await c.newPage();
      monitor(m);
      await m.goto("http://127.0.0.1:4174/");
      await m.getByRole("button", { name: "播放器设置" }).tap();
      await m.getByRole("tab", { name: "操作", exact: true }).tap();
      await m.getByRole("button", { name: "开启重力感应", exact: true }).tap();
      await m.keyboard.press("Escape");
      await m.evaluate(async () => {
        for (let i = 0; i < 18; i++) {
          dispatchEvent(
            new DeviceOrientationEvent("deviceorientation", {
              beta: 0,
              gamma: 80,
            }),
          );
          await new Promise((r) => setTimeout(r, 55));
        }
      });
      await expect(m.locator(".device-frame")).toHaveAttribute(
        "data-orientation",
        "landscape",
      );
      await expect(m.locator(".device-frame")).toHaveAttribute(
        "data-view",
        "now",
      );
      await expect(m.locator(".inside-lyrics")).toHaveText("hold");
      await shot(m, "mobile-gravity");
      await c.close();
    },
  );
  assert.deepEqual(errors, []);
  await fs.writeFile(
    `${out}/results.json`,
    JSON.stringify({ passed: true, checks, errors }, null, 2),
  );
  console.log(`${checks.length} lyrics checks passed.`);
} catch (error) {
  await p.screenshot({ path: `out/failure.png`.replace("out", out) });
  await fs.writeFile(
    `${out}/results.json`,
    JSON.stringify(
      { passed: false, checks, errors, error: error.stack },
      null,
      2,
    ),
  );
  throw error;
} finally {
  await browser.close();
}
