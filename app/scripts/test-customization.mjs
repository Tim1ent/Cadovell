import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { FINISHES, WHEEL_SOUNDS } from "../src/preferences.js";
const out = "design/qa/customization";
await fs.mkdir(out + "/audio", { recursive: true });
const browser = await chromium.launch({
  executablePath:
    process.env.POCKET_BROWSER_PATH ||
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  headless: true,
});
const errors = [],
  checks = [];
function monitor(p) {
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("response", (r) => {
    if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`);
  });
}
async function check(name, fn) {
  await fn();
  checks.push(name);
  console.log("PASS " + name);
}
async function shot(p, name) {
  await p.waitForTimeout(400);
  await p.screenshot({ path: `${out}/${name}.png` });
}
function wav(values, sampleRate) {
  const data = Buffer.alloc(44 + values.length * 2);
  data.write("RIFF");
  data.writeUInt32LE(data.length - 8, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(sampleRate, 24);
  data.writeUInt32LE(sampleRate * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(values.length * 2, 40);
  values.forEach((v, i) =>
    data.writeInt16LE(
      Math.round(Math.max(-1, Math.min(1, v)) * 32767),
      44 + i * 2,
    ),
  );
  return data;
}
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
});
const p = await context.newPage();
monitor(p);
await p.addInitScript(() => {
  const original = AudioScheduledSourceNode.prototype.start;
  AudioScheduledSourceNode.prototype.start = function (...args) {
    window.__wheelStarts = (window.__wheelStarts || 0) + 1;
    return original.apply(this, args);
  };
});
try {
  await p.goto("http://127.0.0.1:4174/");
  await check(
    "Six metal skins align with the same live screen and physical controls",
    async () => {
      for (const f of FINISHES) {
        await p
          .getByRole("button", { name: "播放器设置", exact: true })
          .click();
        await p.getByRole("button", { name: `选择${f.name}机身` }).click();
        await expect(p.locator(".device-frame")).toHaveAttribute(
          "data-finish",
          f.id,
        );
        await p.keyboard.press("Escape");
        await p.locator(".device-skin").evaluate((i) => i.decode());
        await shot(p, `finish-${f.id}`);
      }
      await p.getByRole("button", { name: "播放器设置", exact: true }).click();
      await shot(p, "settings-appearance");
    },
  );
  await check(
    "Four sound presets preview through real Web Audio; mute and independent volume are preserved",
    async () => {
      await p.getByRole("tab", { name: "声音", exact: true }).click();
      for (const s of WHEEL_SOUNDS) {
        await p.getByRole("radio", { name: new RegExp(s.name) }).check();
        const before = await p.evaluate(() => window.__wheelStarts || 0);
        await p.getByRole("button", { name: `试听${s.name}` }).click();
        assert.ok((await p.evaluate(() => window.__wheelStarts)) > before);
      }
      await shot(p, "settings-sounds");
      const volume = p.getByRole("slider", { name: "转轮音量", exact: true });
      await volume.focus();
      await volume.press("Home");
      for (let i = 0; i < 25; i++) await volume.press("ArrowRight");
      await expect(volume).toHaveValue("0.25");
      const musicVolume = await p.locator("audio").evaluate((a) => a.volume);
      await p.getByRole("button", { name: "转轮声", exact: true }).click();
      await p.keyboard.press("Escape");
      const count = await p.evaluate(() => window.__wheelStarts);
      const b = await p.locator(".click-wheel").boundingBox();
      await p.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.15);
      await p.mouse.wheel(0, 55);
      await p.waitForTimeout(100);
      assert.equal(await p.evaluate(() => window.__wheelStarts), count);
      assert.equal(
        await p.locator("audio").evaluate((a) => a.volume),
        musicVolume,
      );
    },
  );
  await check(
    "Custom rotation key, C/S shortcuts, reserved keys and persistence",
    async () => {
      await p.getByRole("button", { name: "播放器设置", exact: true }).click();
      await p.getByRole("tab", { name: "操作", exact: true }).click();
      const input = p.getByRole("textbox", { name: "横竖切换快捷键" });
      await input.focus();
      await input.press("c");
      await expect(input).toHaveValue("R");
      await input.press("t");
      await expect(input).toHaveValue("T");
      await shot(p, "settings-controls");
      await p.keyboard.press("Escape");
      const before = await p
        .locator(".device-frame")
        .getAttribute("data-orientation");
      await p.keyboard.press("t");
      await p.waitForTimeout(1150);
      assert.notEqual(
        await p.locator(".device-frame").getAttribute("data-orientation"),
        before,
      );
      const finish = await p
        .locator(".device-frame")
        .getAttribute("data-finish");
      await p.keyboard.press("c");
      assert.notEqual(
        await p.locator(".device-frame").getAttribute("data-finish"),
        finish,
      );
      await p.keyboard.press("s");
      const expected = await p.evaluate(() =>
        JSON.parse(localStorage.getItem("pocket:preferences")),
      );
      assert.equal(expected.rotateKey, "T");
      await p.reload();
      await expect(p.locator(".device-frame")).toHaveAttribute(
        "data-finish",
        expected.finish,
      );
      assert.equal(
        await p.evaluate(
          () => JSON.parse(localStorage.getItem("pocket:preferences")).sound,
        ),
        expected.sound,
      );
    },
  );
  await check(
    "Sound rendering produces distinct unclipped samples with silent tails",
    async () => {
      const samples = [];
      for (const preset of WHEEL_SOUNDS) {
        const values = await p.evaluate(async (id) => {
          const { scheduleWheelSound } = await import("/src/wheel-sounds.js");
          const c = new OfflineAudioContext(1, 17640, 44100);
          for (let i = 0; i < 3; i++)
            scheduleWheelSound(c, id, 0.6, 0.02 + i * 0.12);
          const b = await c.startRendering();
          return Array.from(b.getChannelData(0));
        }, preset.id);
        assert.ok(Math.max(...values.map(Math.abs)) > 0.005);
        assert.ok(Math.max(...values.map(Math.abs)) < 0.25);
        assert.ok(values.slice(-2000).every((v) => Math.abs(v) < 0.00001));
        samples.push(values);
        await fs.writeFile(`${out}/audio/${preset.id}.wav`, wav(values, 44100));
      }
      for (let i = 0; i < samples.length; i++)
        for (let j = i + 1; j < samples.length; j++) {
          const distance = samples[i].reduce(
            (sum, v, k) => sum + Math.abs(v - samples[j][k]),
            0,
          );
          assert.ok(distance > 1);
        }
    },
  );
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  await mobileContext.addInitScript(() => {
    Object.defineProperty(DeviceOrientationEvent, "requestPermission", {
      configurable: true,
      value: async () => {
        window.__permissionRequests = (window.__permissionRequests || 0) + 1;
        return "granted";
      },
    });
  });
  const m = await mobileContext.newPage();
  monitor(m);
  await m.goto("http://127.0.0.1:4174/");
  async function pose(beta, gamma, ms = 900) {
    await m.evaluate(
      async ({ beta, gamma, ms }) => {
        const start = performance.now();
        while (performance.now() - start < ms) {
          dispatchEvent(
            new DeviceOrientationEvent("deviceorientation", {
              beta,
              gamma,
              alpha: 0,
            }),
          );
          await new Promise((r) => setTimeout(r, 55));
        }
      },
      { beta, gamma, ms },
    );
  }
  await check(
    "Mobile gravity requests consent from a tap and rotates only after a stable pose",
    async () => {
      await m.getByRole("button", { name: "播放器设置", exact: true }).tap();
      await m.getByRole("tab", { name: "操作", exact: true }).tap();
      await m.getByRole("button", { name: "开启重力感应", exact: true }).tap();
      assert.equal(await m.evaluate(() => window.__permissionRequests), 1);
      await m.keyboard.press("Escape");
      await pose(75, 0);
      await expect(m.locator(".device-frame")).toHaveAttribute(
        "data-orientation",
        "portrait",
      );
      await pose(0, 80);
      await expect(m.locator(".device-frame")).toHaveAttribute(
        "data-orientation",
        "landscape",
      );
      await m.waitForTimeout(1200);
      await shot(m, "mobile-gravity-landscape");
    await pose(75, 0, 100);
      await expect(m.locator(".device-frame")).toHaveAttribute(
        "data-orientation",
        "landscape",
      );
    await pose(0, 0, 600);
    await pose(75, 0, 100);
    await expect(m.locator('.device-frame')).toHaveAttribute('data-orientation','landscape');
      await pose(0, 80, 100);
      await pose(0, 0, 400);
      await expect(m.locator(".device-frame")).toHaveAttribute(
        "data-orientation",
        "landscape",
      );
      await pose(75, 0);
      await expect(m.locator(".device-frame")).toHaveAttribute(
        "data-orientation",
        "portrait",
      );
      await m.waitForTimeout(1200);
      await shot(m, "mobile-gravity-portrait");
    },
  );
  await check(
    "Sensor rotation does not interrupt settings, and manual rotation disables auto mode",
    async () => {
      await m.getByRole("button", { name: "播放器设置", exact: true }).tap();
      await m.getByRole("tab", { name: "操作", exact: true }).tap();
      await pose(0, -80);
      await expect(m.locator(".device-frame")).toHaveAttribute(
        "data-orientation",
        "portrait",
      );
      await shot(m, "mobile-settings-controls");
      await m.keyboard.press("Escape");
      await expect(m.locator(".device-frame")).toHaveAttribute(
        "data-orientation",
        "landscape",
      );
      await m.waitForTimeout(1200);
      await m.getByRole("button", { name: "竖起播放器", exact: true }).tap();
      await expect(m.locator(".device-frame")).toHaveAttribute(
        "data-gravity",
        "off",
      );
      await pose(0, 80);
      await expect(m.locator(".device-frame")).toHaveAttribute(
        "data-orientation",
        "portrait",
      );
    },
  );
  await check(
    "Denied sensor access keeps manual controls and explains the retry path",
    async () => {
      const c = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      });
      await c.addInitScript(() => {
        Object.defineProperty(DeviceOrientationEvent, "requestPermission", {
          configurable: true,
          value: async () => "denied",
        });
      });
      const d = await c.newPage();
      monitor(d);
      await d.goto("http://127.0.0.1:4174/");
      await d.getByRole("button", { name: "播放器设置", exact: true }).tap();
      await d.getByRole("tab", { name: "操作", exact: true }).tap();
      await d.getByRole("button", { name: "开启重力感应", exact: true }).tap();
      await expect(d.locator(".gravity-card")).toHaveAttribute(
        "data-sensor-status",
        "denied",
      );
      await expect(d.locator(".gravity-card p")).toContainText("未获授权");
      await shot(d, "mobile-permission-denied");
      await c.close();
    },
  );
  await check(
    "Insecure and unsupported browsers show honest fallbacks without permission prompts",
    async () => {
      for (const scenario of ["insecure", "unsupported"]) {
        const c = await browser.newContext({
          viewport: { width: 390, height: 844 },
          hasTouch: true,
          isMobile: true,
        });
        await c.addInitScript((scenario) => {
          window.__permissionRequests = 0;
          if (scenario === "insecure")
            Object.defineProperty(window, "isSecureContext", {
              configurable: true,
              value: false,
            });
          if (scenario === "unsupported")
            Object.defineProperty(window, "DeviceOrientationEvent", {
              configurable: true,
              value: undefined,
            });
        }, scenario);
        const d = await c.newPage();
        monitor(d);
        await d.goto("http://127.0.0.1:4174/");
        await d.getByRole("button", { name: "播放器设置", exact: true }).tap();
        await d.getByRole("tab", { name: "操作", exact: true }).tap();
        await d
          .getByRole("button", { name: "开启重力感应", exact: true })
          .tap();
        await expect(d.locator(".gravity-card")).toHaveAttribute(
          "data-sensor-status",
          scenario,
        );
        assert.equal(await d.evaluate(() => window.__permissionRequests), 0);
        await shot(d, `mobile-${scenario}`);
        await c.close();
      }
    },
  );
  assert.deepEqual(errors, []);
  await fs.writeFile(
    `${out}/results.json`,
    JSON.stringify({ passed: true, checks, errors }, null, 2),
  );
  console.log(`${checks.length} customization checks passed.`);
} catch (e) {
  await p.screenshot({ path: `${out}/failure.png` });
  await fs.writeFile(
    `${out}/results.json`,
    JSON.stringify({ passed: false, checks, errors, error: e.stack }, null, 2),
  );
  throw e;
} finally {
  await browser.close();
}
