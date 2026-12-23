import { chromium } from "@playwright/test";
import sharp from "sharp";
import fs from "node:fs/promises";

const out = "design/qa/lyrics/comparisons";
const reference = "design/lyrics-concepts/word-by-word-2026-10-30";
await fs.mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath:
    process.env.POCKET_BROWSER_PATH ||
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  headless: true,
});
try {
  const p = await browser.newPage({
    viewport: { width: 1487, height: 1058 },
    deviceScaleFactor: 1,
  });
  await p.goto("http://127.0.0.1:4174/#lyrics");
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(1200);
  await p.locator(".wheel-play").click();
  for (const [name, file, time] of [
    ["start", "01-start", 0.05],
    ["filled", "02-filled", 18.1],
    ["reset", "03-reset", 19.05],
  ]) {
    await p.locator("audio").evaluate((a, t) => {
      a.currentTime = t;
    }, time);
    await p.waitForTimeout(180);
    const actual = await p.screenshot({
      path: `${out}/${name}-implementation.png`,
    });
    const source = await fs.readFile(`${reference}/${file}.png`);
    const joined = await sharp({
      create: { width: 2974, height: 1058, channels: 3, background: "#fff" },
    })
      .composite([
        { input: source, left: 0, top: 0 },
        { input: actual, left: 1487, top: 0 },
      ])
      .png()
      .toBuffer();
    await fs.writeFile(`${out}/${name}.png`, joined);
    await sharp(joined)
      .resize({ width: 1800 })
      .png()
      .toFile(`${out}/${name}-review.png`);
    if (name === "start") {
      const crop = { left: 665, top: 0, width: 450, height: 220 };
      const left = await sharp(source).extract(crop).png().toBuffer();
      const right = await sharp(actual).extract(crop).png().toBuffer();
      await sharp({
        create: { width: 900, height: 220, channels: 3, background: "#fff" },
      })
        .composite([
          { input: left, left: 0, top: 0 },
          { input: right, left: 450, top: 0 },
        ])
        .png()
        .toFile(`${out}/type-detail.png`);
    }
  }
  await fs.writeFile(
    `${out}/manifest.json`,
    JSON.stringify(
      {
        date: "2026-10-30",
        left: "approved generated reference",
        right: "actual Edge browser screenshot",
        viewport: { width: 1487, height: 1058 },
        deviceScaleFactor: 1,
        state:
          "playing; audio seeks .05,18.1,19.05 seconds then 180ms playback",
        expectedDifferences:
          "Existing live iPod skin, real clock, real track duration and controls; layout and word sequence follow approved concept.",
      },
      null,
      2,
    ),
  );
  console.log(
    "Captured three matched playing states and focused type comparison.",
  );
} finally {
  await browser.close();
}
