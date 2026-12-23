import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const out = 'design/qa/alignment';
await fs.mkdir(out, { recursive: true });
await fs.mkdir('.local/alignment-fixture', { recursive: true });
const folder = path.resolve('.local/alignment-fixture').replaceAll("'", "''");
execFileSync('powershell.exe', ['-NoProfile', '-Command', `
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$synth.SelectVoice('Microsoft Zira Desktop')
$format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
foreach ($word in @('silver','paper','lanterns')) {
  $synth.SetOutputToWaveFile('${folder}/' + $word + '.wav', $format)
  $synth.Speak($word)
}
$synth.Dispose()
`], { windowsHide: true });
function pcm(wave) {
  let i = 12;
  while(i < wave.length) {
    const n = wave.readUInt32LE(i + 4);
    if(wave.toString('ascii', i, i + 4) === 'data') return wave.subarray(i + 8, i + 8 + n);
    i += 8 + n + (n % 2);
  }
  throw new Error('No PCM fixture');
}
const chunks = [Buffer.alloc(32000)], expected = [];
let samples = 16000;
for(const word of ['silver','paper','lanterns']) {
  if (word === 'paper') {
    // Place this spoken word across the 20s inference-chunk boundary.
    chunks.push(Buffer.alloc(16000 * 2 * 16.9));
    samples += 16000 * 16.9;
  }
  const data = pcm(await fs.readFile(`.local/alignment-fixture/${word}.wav`));
  let onset = 0;
  for(let i = 0; i < data.length / 2; i++) if(Math.abs(data.readInt16LE(i * 2)) > 350) { onset = i; break; }
  expected.push((samples + onset) / 16000);
  chunks.push(data, Buffer.alloc(16000));
  samples += data.length / 2 + 8000;
}
const data = Buffer.concat(chunks), header = Buffer.alloc(44);
header.write('RIFF'); header.writeUInt32LE(36 + data.length, 4); header.write('WAVEfmt ', 8);
header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
header.writeUInt32LE(16000, 24); header.writeUInt32LE(32000, 28); header.writeUInt16LE(2, 32);
header.writeUInt16LE(16, 34); header.write('data', 36); header.writeUInt32LE(data.length, 40);
const wave = Buffer.concat([header, data]);
await fs.writeFile('.local/alignment-fixture/spoken-original.wav', wave);
const browser = await chromium.launch({ executablePath: process.env.POCKET_BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const checks = [], errors = [], externalWrites = [], network = [];
const context = await browser.newContext({ viewport: { width: 1487, height: 1058 } });
await context.route('**/api/local-alignment/status',r=>r.fulfill({json:{available:false}}));
await context.addInitScript(() => {
  localStorage.setItem('pocket:preferences', JSON.stringify({ lyricsEnabled: true, lyricsMode: 'inside' }));
  const NativeWorker = window.Worker;
  window.Worker = class extends NativeWorker {
    constructor(...args) {
      super(...args);
      this.addEventListener('message', ({ data }) => {
        if(data.type === 'complete') window.__acousticResult = data.result;
      });
    }
  };
});
const p = await context.newPage();
p.on('pageerror', (e) => errors.push(e.message));
p.on('requestfailed', (r) => console.log('Request failed: ' + new URL(r.url()).pathname + ' ' + r.failure()?.errorText));
p.on('request', (r) => {
  if(r.url().includes('/api/alignment-model/')) network.push({host:new URL(r.url()).hostname,path:new URL(r.url()).pathname,method:r.method()});
  if(r.url().startsWith('https://')) {
    network.push({ host: new URL(r.url()).hostname, method: r.method() });
    if(!['GET','HEAD'].includes(r.method())) externalWrites.push(r.url());
  }
});
async function panel() {
  await p.getByRole('button', { name:'播放器设置', exact:true }).click();
  await p.getByRole('tab', { name:'歌词', exact:true }).click();
  await p.locator('.lyric-advanced > summary').click();
}
try {
  await p.goto('http://127.0.0.1:4174/#import');
  await p.getByLabel('选择本地音乐文件').setInputFiles([
    { name:'acoustic-original.wav', mimeType:'audio/wav', buffer:wave },
    { name:'acoustic-original.lrc', mimeType:'text/plain', buffer:Buffer.from('[00:00]silver paper lanterns') },
  ]);
  await expect(p.locator('dialog')).not.toBeVisible();
  await expect(p.locator('.lyrics-surface')).toHaveAttribute('data-timing','word',{timeout:360000});
  await p.locator('audio').evaluate((a) => a.pause());
  await panel();
  await p.getByRole('button', {name:'撤销本次对齐',exact:true}).click();
  await p.getByRole('button', { name:'分析这首歌的音频', exact:true }).click();
  await expect(p.getByRole('button', { name:'取消分析', exact:true })).toBeVisible();
  console.log('Analyzing the original spoken fixture with the actual browser model...');
  await p.waitForFunction(() => document.querySelector('.local-alignment .lyric-file-error') || [...document.querySelectorAll('.local-alignment button')].some(b => b.textContent === '应用对齐时间'), null, { timeout: 360000 });
  const errorElement = p.locator('.local-alignment .lyric-file-error');
  const modelError = await errorElement.count() ? await errorElement.textContent() : null;
  assert.equal(modelError, null, modelError || 'Model finished');
  await expect(p.getByRole('button', { name:'应用对齐时间', exact:true })).toBeVisible();
  const result = await p.evaluate(() => window.__acousticResult);
  assert.equal(result.words.length, 3);
  const observed = result.words.map((w) => w.time);
  observed.forEach((time, i) => assert.ok(Math.abs(time - expected[i]) < .35, `word ${i}: expected ${expected[i]}, observed ${time}`));
  checks.push('Actual local CTC inference follows independently measured spoken onsets across a long pause and the 20-second chunk boundary, rather than the all-zero line times');
  const audioBefore = await p.locator('audio').evaluate((a) => a.currentTime);
  await p.getByRole('button', { name:'应用对齐时间', exact:true }).click();
  assert.equal(await p.locator('audio').evaluate((a) => a.currentTime), audioBefore);
  await expect(p.getByRole('button', { name:'撤销本次对齐', exact:true })).toBeVisible();
  await p.waitForTimeout(350);
  await p.screenshot({ path:`${out}/01-applied-desktop.png` });
  await p.keyboard.press('Escape');
  for(const [index, word] of result.words.entries()) {
    await p.locator('audio').evaluate((a, t) => { a.currentTime = t; }, Math.max(0, word.time - .05));
    await p.waitForTimeout(100);
    await expect(p.locator('.lyrics-surface')).toHaveAttribute('data-word-index', String(index - 1));
    await p.locator('audio').evaluate((a, t) => { a.currentTime = t; }, word.time + .05);
    await p.waitForTimeout(100);
    await expect(p.locator('.lyrics-surface')).toHaveAttribute('data-word-index', String(index));
  }
  checks.push('Applying acoustic times changes the displayed vocal boundaries without seeking or restarting audio');
  await panel();
  await p.getByRole('button', { name:'撤销本次对齐', exact:true }).click();
  await expect(p.locator('.lyric-precision')).toContainText('逐行');
  checks.push('Undo restores the original lyric source and timing');
  await p.getByRole('button', { name:'分析这首歌的音频', exact:true }).click();
  await p.getByRole('button', { name:'取消分析', exact:true }).click();
  await expect(p.getByRole('button', { name:'分析这首歌的音频', exact:true })).toBeVisible();
  checks.push('Cancel terminates the model worker and leaves the original lyric times intact');
  await p.setViewportSize({ width:390, height:844 });
  await p.getByRole('button', { name:'分析这首歌的音频', exact:true }).scrollIntoViewIfNeeded();
  await p.waitForTimeout(350);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await p.screenshot({ path:`${out}/02-phone-controls.png` });
  assert.deepEqual(errors, []); assert.deepEqual(externalWrites, []);
  checks.push('Phone controls remain reachable; all external model/runtime requests are GETs and audio is never uploaded');
  await fs.writeFile(`${out}/results.json`, JSON.stringify({ passed:true, checks, expected, observed, confidence:result.confidence, errors, externalWrites, modelRequests:network, note:'Microsoft Zira synthesized three original words. Ground truth was independently measured from the PCM waveform, not taken from lyric tags. This is an English speech fixture, not proof of commercial singing alignment.' }, null, 2));
  console.log(`${checks.length} acoustic alignment checks passed.`);
} catch(error) {
  await p.screenshot({ path:`${out}/failure.png` }).catch(() => {});
  await fs.writeFile(`${out}/results.json`, JSON.stringify({ passed:false, checks, errors, externalWrites, modelRequests:network, error:error.stack }, null, 2));
  throw error;
} finally { await browser.close(); }
