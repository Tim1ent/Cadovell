import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';
import {parseBuffer} from 'music-metadata';
import {AudioRequestError, downloadPlatformAudio} from './platform-audio.mjs';

function trackKey(reference) {
  const {provider, remoteId} = reference || {};
  const pattern = provider === 'netease' ? /^\d{1,16}$/ : /^[a-zA-Z0-9]{10,20}$/;
  if (!['netease', 'qq'].includes(provider) || typeof remoteId !== 'string' || !pattern.test(remoteId))
    throw new AudioRequestError(400, '歌曲编号无效。');
  return provider + '-' + remoteId;
}

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const MIME_TYPES = new Set(['audio/wav', 'audio/mpeg', 'audio/mp4', 'audio/flac', 'audio/ogg', 'audio/aiff', 'audio/x-ms-wma']);
function audioMime(container = '') {
  if (/wave/i.test(container)) return 'audio/wav';
  if (/m4a|mp4|isom|mpeg-4/i.test(container)) return 'audio/mp4';
  if (/mpeg/i.test(container)) return 'audio/mpeg';
  if (/flac/i.test(container)) return 'audio/flac';
  if (/ogg/i.test(container)) return 'audio/ogg';
  if (/aiff/i.test(container)) return 'audio/aiff';
  if (/asf/i.test(container)) return 'audio/x-ms-wma';
  throw new AudioRequestError(422, '音源格式无法保存，请关联可播放的本地音频。');
}

export function createOriginalAudioStore({root, resolveRemote, fetcher = fetch} = {}) {
  const directory = path.resolve(root, '.local/original-audio/v1');
  const pending = new Map();
  const verified = new Map();
  const controller = new AbortController();
  const media = (key, record) => ({
    status: 'ready', persistent: true,
    src: '/api/music/cache/' + key + '/audio',
    sha256: record.sha256, bytes: record.bytes, duration: record.duration,
    message: '音频已保存到本机。',
  });

  async function existing(key) {
    const folder = path.join(directory, key);
    try {
      const record = JSON.parse(await fs.readFile(path.join(folder, 'record.json'), 'utf8'));
      const file = path.join(folder, 'audio.bin');
      const stat = await fs.stat(file);
      if (record.version !== 1 || !/^[a-f0-9]{64}$/.test(record.sha256) ||
          !MIME_TYPES.has(record.mime) || !Number.isFinite(record.duration) || record.duration <= 0 ||
          !stat.isFile() || !stat.size || stat.size !== record.bytes) return null;
      const signature = record.sha256 + ':' + stat.size + ':' + stat.mtimeMs;
      if (verified.get(key) !== signature) {
        if (digest(await fs.readFile(file)) !== record.sha256) return null;
        verified.set(key, signature);
      }
      return {record, file};
    } catch { return null; }
  }

  async function save(reference, key) {
    const cached = await existing(key);
    if (cached) return cached;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(180000)]);
    const bytes = await downloadPlatformAudio(reference, resolveRemote, fetcher, signal);
    signal.throwIfAborted();
    let format;
    try { ({format} = await parseBuffer(bytes, undefined, {duration: true})); }
    catch { throw new AudioRequestError(422, '音源不是有效的完整音频，暂时无法保存。'); }
    if (!format.codec || !Number.isFinite(format.duration) || format.duration <= 0)
      throw new AudioRequestError(422, '音频缺少有效时长，暂时无法保存。');
    const record = {version: 1, sha256: digest(bytes), bytes: bytes.length, duration: format.duration, mime: audioMime(format.container)};
    const folder = path.join(directory, key);
    const token = randomUUID();
    const temporary = [path.join(folder, token + '.audio.tmp'), path.join(folder, token + '.json.tmp')];
    await fs.mkdir(folder, {recursive: true, mode: 0o700});
    try {
      await fs.writeFile(temporary[0], bytes, {mode: 0o600});
      await fs.writeFile(temporary[1], JSON.stringify(record), {mode: 0o600});
      signal.throwIfAborted();
      await fs.rename(temporary[0], path.join(folder, 'audio.bin'));
      await fs.rename(temporary[1], path.join(folder, 'record.json'));
    } finally {
      await Promise.allSettled(temporary.map(file => fs.unlink(file)));
    }
    return {record, file: path.join(folder, 'audio.bin')};
  }

  function ensure(reference) {
    const key = trackKey(reference);
    if (!pending.has(key)) {
      const task = save({provider: reference.provider, remoteId: reference.remoteId}, key)
        .finally(() => pending.delete(key));
      pending.set(key, task);
    }
    return pending.get(key);
  }

  async function prepare(reference) {
    const key = trackKey(reference);
    const {record} = await ensure(reference);
    return media(key, record);
  }

  async function readAudio(reference, signal) {
    signal?.throwIfAborted();
    const {file} = await ensure(reference);
    signal?.throwIfAborted();
    return fs.readFile(file);
  }

  const trusted = req => {
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket?.remoteAddress)) return false;
    try {
      const host = new URL('http://' + req.headers.host);
      return ['localhost', '127.0.0.1', '[::1]'].includes(host.hostname) &&
        (!req.headers.origin || new URL(req.headers.origin).host === host.host) &&
        req.headers['sec-fetch-site'] !== 'cross-site';
    } catch { return false; }
  };
  const json = (res, status, data) => {
    res.writeHead(status, {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store'});
    res.end(JSON.stringify(data));
  };
  async function stream(req, res, reference) {
    const {file, record} = await ensure(reference);
    let start = 0, end = record.bytes - 1;
    if (req.headers.range) {
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
      if (!range || !range[1] && !range[2]) {
        res.writeHead(416, {'content-range': 'bytes */' + record.bytes}); res.end(); return;
      }
      if (!range[1]) start = Math.max(0, record.bytes - Number(range[2]));
      else {start = Number(range[1]); if (range[2]) end = Math.min(end, Number(range[2]));}
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= record.bytes) {
        res.writeHead(416, {'content-range': 'bytes */' + record.bytes}); res.end(); return;
      }
    }
    res.writeHead(req.headers.range ? 206 : 200, {
      'content-type': record.mime, 'content-length': end - start + 1, 'accept-ranges': 'bytes',
      'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff',
      ...(req.headers.range ? {'content-range': `bytes ${start}-${end}/${record.bytes}`} : {}),
    });
    if (req.method === 'HEAD') {res.end(); return;}
    const source = createReadStream(file, {start, end});
    source.on('error', () => res.destroy());
    res.on('close', () => source.destroy());
    source.pipe(res);
  }

  async function middleware(req, res, next) {
    const url = new URL(req.url, 'http://localhost');
    const resolve = url.pathname === '/api/music/resolve';
    if (!resolve && !url.pathname.startsWith('/api/music/cache')) return next();
    if (!trusted(req)) return json(res, 403, {error: '本机音频仅接受这台电脑的同源请求。'});
    if (url.pathname === '/api/music/cache/status' && req.method === 'GET')
      return json(res, 200, {available: true});
    try {
      const match = /^\/api\/music\/cache\/(netease|qq)-([a-zA-Z0-9]+)\/audio$/.exec(url.pathname);
      if (match && ['GET', 'HEAD'].includes(req.method))
        return await stream(req, res, {provider: match[1], remoteId: match[2]});
      if (req.method !== 'POST' || !resolve && url.pathname !== '/api/music/cache')
        return json(res, 404, {error: '本机音频接口不存在。'});
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 4096) return json(res, 413, {error: '请求过长。'});
        chunks.push(chunk);
      }
      let reference;
      try { reference = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
      catch { return json(res, 400, {error: '请求格式无效。'}); }
      const result = await prepare(reference);
      if (!res.destroyed) json(res, 200, result);
    } catch (error) {
      if (res.destroyed || res.headersSent) return;
      if (resolve && ['preview', 'restricted'].includes(error.media?.status))
        return json(res, 200, error.media);
      if (error.media?.status === 'preview')
        return json(res, 422, {error: '平台仅提供试听片段，暂时无法保存完整音频。'});
      json(res, error.status || 500, {error: error.status ? error.message : '音频无法保存到本机，请检查磁盘空间和目录权限。', retryable: error.retryable === true});
    }
  }
  middleware.prepare = prepare;
  middleware.readAudio = readAudio;
  middleware.close = () => controller.abort();
  return middleware;
}
