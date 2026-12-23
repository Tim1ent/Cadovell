import jsQR from 'jsqr';

// Decode locally. Only public music URLs may be passed to the import service.
export async function decodeShare(file) {
  if (file.size > 16 * 1024 * 1024) throw Error('请选择 16 MB 以内的图片。');
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw Error('无法打开这张图片，请选择分享码截图。');
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d', {willReadFrequently:true});
  try {
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  } finally {
    bitmap.close();
  }
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const result = jsQR(pixels.data, pixels.width, pixels.height);
  if (!result) throw Error('未识别到二维码，请截取清晰完整的分享码。');
  const url = URL.parse ? URL.parse(result.data) : parseUrl(result.data);
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port)
    throw Error('请使用音乐主页、歌单或单曲的分享码。');
  if (url.hostname === '163cn.tv' && /^\/[a-z0-9_-]+\/?$/i.test(url.pathname))
    return url.origin + url.pathname;
  const path = url.hash.startsWith('#/') ? new URL(url.hash.slice(1), url) : url;
  if (['music.163.com','y.music.163.com'].includes(url.hostname) &&
    /^\/(m\/)?(user\/home|playlist|song)\/?$/.test(path.pathname) &&
    /^\d{1,16}$/.test(path.searchParams.get('id') || '')) {
    return 'https://music.163.com' + path.pathname + '?id=' + path.searchParams.get('id');
  }
  if (['y.qq.com','i.y.qq.com','i2.y.qq.com','c.y.qq.com'].includes(url.hostname) &&
    /\/(playlist|songDetail|playsong|taoge|songlist)\b/i.test(path.pathname)) return url.href;
  if (url.hostname === 'c6.y.qq.com' && url.pathname.startsWith('/base/fcgi-bin/u')) return url.href;
  if (['www.kugou.com','kugou.com'].includes(url.hostname) && /^\/mixsong\/[a-z0-9]+\.html$/i.test(url.pathname))
    return url.origin + url.pathname;
  throw Error('仅支持音乐分享码。登录码请在对应音乐 App 中使用。');
}

function parseUrl(text) {
  try { return new URL(text); } catch { return null; }
}
