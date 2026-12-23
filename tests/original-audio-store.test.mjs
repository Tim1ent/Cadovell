import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createOriginalAudioStore} from '../scripts/original-audio-store.mjs';

function authoredWave() {
  const bytes = Buffer.alloc(44 + 16000 * 2);
  bytes.write('RIFF'); bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8); bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22); bytes.writeUInt32LE(16000, 24);
  bytes.writeUInt32LE(32000, 28); bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36); bytes.writeUInt32LE(bytes.length - 44, 40);
  for (let i = 0; i < 16000; i++) bytes.writeInt16LE(Math.round(Math.sin(i / 8) * 4000), 44 + i * 2);
  return bytes;
}

test('imported originals survive service restart and feed playback and processing without upstream requests', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'musly-original-test-'));
  const bytes = authoredWave();
  let downloads = 0, resolves = 0;
  const options = {
    root,
    resolveRemote: async () => {resolves++; return {status: 'ready', src: 'https://m10.music.126.net/original.wav'};},
    fetcher: async () => {downloads++; return new Response(bytes, {headers: {'content-type': 'audio/wav'}});},
  };
  let store = createOriginalAudioStore(options);
  const server = createServer((req, res) => store(req, res, () => {res.writeHead(404); res.end();}));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const reference = {provider: 'netease', remoteId: '123'};
  try {
    const prepared = await Promise.all([store.prepare(reference), store.prepare(reference), store.readAudio(reference)]);
    assert.equal(resolves, 1); assert.equal(downloads, 1);
    assert.equal(prepared[0].persistent, true);
    assert.deepEqual(prepared[2], bytes);
    store.close();
    store = createOriginalAudioStore({...options, resolveRemote: async () => {throw Error('offline');}});
    const saved = await store.prepare(reference);
    assert.equal(saved.src, prepared[0].src);
    assert.equal(saved.sha256, prepared[0].sha256);
    const response = await fetch(base + saved.src, {headers: {range: 'bytes=4-19'}});
    assert.equal(response.status, 206);
    assert.equal(response.headers.get('content-type'), 'audio/wav');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes.subarray(4, 20));
    assert.equal((await fetch(base + saved.src, {method: 'HEAD'})).headers.get('content-length'), String(bytes.length));
    assert.deepEqual(await store.readAudio(reference), bytes);
    const file = path.join(root, '.local/original-audio/v1/netease-123/audio.bin');
    await fs.writeFile(file, Buffer.alloc(bytes.length));
    await assert.rejects(store.prepare(reference), /暂时无法读取/);
    assert.equal(downloads, 1);
  } finally {
    store.close();
    await new Promise(resolve => server.close(resolve));
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith('musly-original-test-'));
    await fs.rm(root, {recursive: true, force: true});
  }
});

test('preview audio is never committed as a permanent original, and the local store blocks foreign origins', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'musly-original-test-'));
  const store = createOriginalAudioStore({
    root,
    resolveRemote: async () => ({status: 'preview', src: 'https://m10.music.126.net/preview.mp3'}),
    fetcher: async () => {throw Error('preview must not download');},
  });
  const server = createServer((req, res) => store(req, res, () => {res.writeHead(404); res.end();}));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const foreign = await fetch(base + '/api/music/cache/status', {headers: {origin: 'https://foreign.example'}});
    assert.equal(foreign.status, 403);
    const body = JSON.stringify({provider: 'netease', remoteId: '123'});
    const response = await fetch(base + '/api/music/resolve', {method: 'POST', headers: {'content-type': 'application/json'}, body});
    assert.equal((await response.json()).status, 'preview');
    await assert.rejects(store.prepare({provider: 'netease', remoteId: '123'}), /试听片段/);
    assert.equal(await fs.stat(path.join(root, '.local/original-audio/v1/netease-123/record.json')).then(() => true).catch(() => false), false);
    await assert.rejects(store.prepare({provider: 'url', remoteId: '../../private'}), /编号无效/);
  } finally {
    store.close();
    await new Promise(resolve => server.close(resolve));
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith('musly-original-test-'));
    await fs.rm(root, {recursive: true, force: true});
  }
});
