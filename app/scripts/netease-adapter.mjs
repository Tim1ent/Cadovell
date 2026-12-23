import { fork } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs/promises';
export function createNeteaseAdapter(root) {
  let child, serial = 0;
  const pending = new Map();
  const stop = () => {
    const old = child; child = null; old?.kill();
    for (const item of pending.values()) { clearTimeout(item.timer); item.reject(Error('网易云连接暂时不可用，请稍后重试。')); }
    pending.clear();
  };
  async function call(action, params = {}) {
    if (!child) {
      const temp = path.join(root, '.local/netease-account/runtime');
      await fs.mkdir(temp, { recursive: true });
      if (!child) {
        child = fork(path.join(__dirname, 'netease-worker.cjs'), [], { cwd: root, windowsHide: true, stdio: ['ignore','ignore','ignore','ipc'], env: { ...process.env, ELECTRON_RUN_AS_NODE:'1', TEMP: temp, TMP: temp, TMPDIR: temp, NETEASE_COOKIE: '', ENABLE_RANDOM_CN_IP: 'false' } });
        const current = child;
        child.on('message', data => {
          const item = pending.get(data.id); if (!item) return;
          pending.delete(data.id); clearTimeout(item.timer);
          if (data.ok) item.resolve(data);
          else { const error=Error(data.code==='NETEASE_LOGIN_BLOCKED'?'网易云拒绝了当前登录环境。请先在网易云官网完成正常登录或安全验证，再刷新二维码。':'网易云连接暂时不可用，请稍后重试。');error.code=data.code;item.reject(error); }
        });
        child.once('error', () => { if (child === current) stop(); });
        child.once('exit', () => { if (child === current) stop(); });
      }
    }
    return new Promise((resolve, reject) => {
      const id = ++serial;
      const timer = setTimeout(() => { pending.delete(id); reject(Error('网易云响应超时，请重试。')); }, 22000);
      pending.set(id, { resolve, reject, timer });
      child.send({ id, action, params }, error => { if (error) stop(); });
    });
  }
  return { call, close: stop };
}
