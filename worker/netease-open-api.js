const API_HOST = 'https://openapi.music.163.com';
const SIGN_ALGORITHM = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };

export class NeteaseOpenApiError extends Error {
  constructor(code) {
    super('网易云开放平台请求未成功。');
    this.code = Number(code) || 0;
  }
}

export function neteaseOpenApi(env, request, fetcher) {
  let signingKey;
  const device = JSON.parse(env.NETEASE_H5_DEVICE);
  return async (route, business, deviceId, accessToken) => {
    const fields = {
      appId: env.NETEASE_H5_APP_ID,
      signType: 'RSA_SHA256',
      timestamp: String(Date.now()),
      bizContent: JSON.stringify(business),
      device: JSON.stringify({
        ...device, deviceId,
        ...(request.headers.get('CF-Connecting-IP') ? { clientIp: request.headers.get('CF-Connecting-IP') } : {}),
      }),
      ...(accessToken ? { accessToken } : {}),
      ...(env.NETEASE_H5_APP_SECRET ? { appSecret: env.NETEASE_H5_APP_SECRET } : {}),
    };
    const sorted = Object.entries(fields).filter(([, value]) => value !== '').sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
    // Sign the raw values. Form encoding is applied only after signing.
    const source = sorted.map(([key, value]) => `${key}=${value}`).join('&');
    if (!signingKey) {
      const encoded = env.NETEASE_H5_PRIVATE_KEY.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '');
      const key = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
      signingKey = crypto.subtle.importKey('pkcs8', key, SIGN_ALGORITHM, false, ['sign']);
    }
    const signature = await crypto.subtle.sign(SIGN_ALGORITHM, await signingKey, new TextEncoder().encode(source));
    const form = new URLSearchParams(sorted);
    form.set('sign', btoa(String.fromCharCode(...new Uint8Array(signature))));
    const response = await fetcher(API_HOST + '/openapi/music/basic' + route, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: form,
      signal: AbortSignal.timeout(8500),
      redirect: 'manual',
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new NeteaseOpenApiError(response.status);
    }
    const result = await response.json();
    if (Number(result?.code) !== 200) throw new NeteaseOpenApiError(result?.code);
    return result;
  };
}
