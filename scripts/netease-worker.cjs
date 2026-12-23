// Isolated upstream adapter: never forward upstream logs, cookies or raw errors.
const { createRequire } = require('node:module');
const path = require('node:path');
const fs = require('node:fs');
console.log = console.info = console.warn = console.error = () => {};
const base = path.dirname(require.resolve('@neteasecloudmusicapienhanced/api/package.json'));
const upstream = createRequire(path.join(base, 'package.json'));
fs.mkdirSync(require('node:os').tmpdir(), { recursive: true });
const anonymous = path.join(require('node:os').tmpdir(), 'anonymous_token');
if (!fs.existsSync(anonymous)) fs.writeFileSync(anonymous, '', { mode: 0o600 });
const request = upstream('./util/request.js');
const allowed = new Set(['login_qr_key','login_qr_create','login_qr_check','login_status','user_playlist','playlist_detail','song_detail']);
process.on('message', async ({ id, action, params = {} }) => {
  try {
    const query = { ...params, timeout: 15000, randomCNIP: false, cookie: upstream('./util/index.js').cookieToJson(params.cookie || '') };
    let result;
    if (action === 'login_qr_create') {
      // Upstream's web chainId helper expects a cookie string, not an object.
      result = await upstream('./module/login_qr_create.js')({ ...query, platform: 'web', cookie: params.cookie || '' });
    } else if (action === 'login_qr_check') {
      // The upstream wrapper currently references an out-of-scope `result`
      // when transport rejects. Keep its real status available to the caller.
      result = await request('/api/login/qrcode/client/login', { key: params.key, type: 3 }, { crypto: 'eapi', cookie: query.cookie, timeout: 15000 });
    } else if (action === 'playback') {
      // The saved session comes from the NetEase website. Use its web playback
      // endpoint and let NetEase decide access for this account and recording.
      result = await request(
        '/api/song/enhance/player/url',
        { ids: JSON.stringify([params.id]), br: 128000 },
        { crypto: 'weapi', domain: 'https://music.163.com', cookie: query.cookie, timeout: 15000 },
      );
    } else {
      if (!allowed.has(action)) throw Error('unsupported');
      result = await upstream(`./module/${action}.js`)(query, request);
    }
    process.send?.({ id, ok: true, body: result.body, cookie: result.cookie || [] });
  } catch (error) {
    const code = Number(error?.body?.code);
    if (action === 'playback' && [301, 401, 403, 451, -460, -462].includes(code)) {
      process.send?.({ id, ok: true, body: { code } });
      return;
    }
    const blocked = ['login_qr_key','login_qr_check'].includes(action) && ([405,415,460,461,462,481].includes(code) || /设备|环境|风控|安全验证|risk|cheat/i.test(String(error?.body?.message || error?.body?.msg || '')));
    process.send?.({ id, ok: false, ...(blocked ? { code: 'NETEASE_LOGIN_BLOCKED' } : {}) });
  }
});
