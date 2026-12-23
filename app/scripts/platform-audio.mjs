import { safeMusicAudioUrl } from '../worker/music.js';
import { retryRequest } from '../src/request-retry.js';

export const MAX_AUDIO_BYTES = 100_000_000;
const AUDIO_TOO_LARGE = '音频需小于100MB。';

export class AudioRequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
    this.retryable = status >= 500;
  }
}

export async function readBytes(body, limit, message) {
  const chunks = [];
  let size = 0;
  for await (const chunk of body) {
    size += chunk.length;
    if (size > limit) throw new AudioRequestError(413, message);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

async function downloadPlatformAudioOnce(reference, resolveRemote, fetcher, signal) {
  const readFailed = '暂时无法读取平台音频，请重试或关联可播放的本地音频。';
  try {
    const media = await resolveRemote(reference, (url, options = {}) => fetcher(url, { ...options, signal }));
    if (media?.status !== 'ready' || !media.src) {
      const error = new AudioRequestError(media?.status === 'preview' || media?.retryable === false ? 422 : 502, media?.status === 'preview'
        ? '试听片段无法匹配完整逐词歌词。'
        : '平台未提供可读取的完整音频，请关联本地音频。');
      error.media = media;
      throw error;
    }

    let url = media.src;
    for (let redirects = 0; redirects <= 3; redirects++) {
      const trustedUrl = safeMusicAudioUrl(url, reference.provider);
      if (!trustedUrl) throw new AudioRequestError(422, '平台音频地址无法用于本机对齐，请关联本地音频。');
      const response = await fetcher(trustedUrl, { signal, redirect: 'manual' });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location');
        await response.body?.cancel();
        if (!location || redirects === 3) throw new AudioRequestError(502, readFailed);
        url = new URL(location, trustedUrl).href;
        continue;
      }
      if (response.status === 206) {
        await response.body?.cancel();
        throw new AudioRequestError(422, '平台仅返回了部分音频，请关联完整的本地音频。');
      }
      if (response.status !== 200 || !response.body) {
        await response.body?.cancel();
        throw new AudioRequestError(502, readFailed);
      }
      if (Number(response.headers.get('content-length')) > MAX_AUDIO_BYTES) {
        await response.body.cancel();
        throw new AudioRequestError(413, AUDIO_TOO_LARGE);
      }
      if (/^(?:text\/|application\/(?:[\w.+-]+\+)?json)/i.test(response.headers.get('content-type') || '')) {
        await response.body.cancel();
        throw new AudioRequestError(502, readFailed);
      }
      const bytes = await readBytes(response.body, MAX_AUDIO_BYTES, AUDIO_TOO_LARGE);
      if (!bytes.length) throw new AudioRequestError(502, readFailed);
      return bytes;
    }
  } catch (error) {
    if (error instanceof AudioRequestError) throw error;
    if (signal.reason?.name === 'TimeoutError')
      throw new AudioRequestError(504, '读取平台音频超时，请重试。');
    throw new AudioRequestError(502, readFailed);
  }
}


export function downloadPlatformAudio(reference, resolveRemote, fetcher, signal) {
  return retryRequest(() => downloadPlatformAudioOnce(reference, resolveRemote, fetcher, signal), { signal });
}
