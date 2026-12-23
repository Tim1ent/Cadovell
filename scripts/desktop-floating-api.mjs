import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';

const PREFIX = '/api/desktop-floating/';
const LIMIT = 1024 * 1024;
const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const event = (stream, name, value) => stream?.write(`event: ${name}\ndata: ${JSON.stringify(value)}\n\n`);
const validClock = state => Number.isFinite(state?.time) && state.time >= 0
  && typeof state.playing === 'boolean' && Number.isFinite(state.playbackRate) && state.playbackRate >= 0;
const validState = state => validClock(state) && state.prefs && state.track && state.lyricProps;

function validCommand(command) {
  if (['toggle', 'previous', 'next'].includes(command?.type)) return { type: command.type };
  if (command?.type === 'seek' && Number.isFinite(command.time) && command.time >= 0 && command.time <= 86400) {
    return { type: command.type, time: command.time };
  }
  return null;
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > LIMIT) return null;
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { return null; }
}

export function createDesktopFloatingApi(root,nativeDir) {
  const executable = path.join(nativeDir || path.join(root, '.local', 'desktop-floating'), 'Cadovell.Floating.exe');
  const available = () => process.platform === 'win32' && existsSync(executable);
  let active;

  function finish(session) {
    if (!session || active !== session) return;
    active = null;
    clearTimeout(session.timeout);
    event(session.source, 'closed', {});
    session.source?.end();
    session.device?.end();
    session.child?.kill();
  }

  function connect(session, role, res) {
    const previous = session[role];
    session[role] = res;
    previous?.end();
    if (role === 'source') clearTimeout(session.timeout);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.write(': connected\n\n');
    if (role === 'device') event(res, 'state', session.state);
    res.on('close', () => {
      if (active !== session || session[role] !== res) return;
      session[role] = null;
      if (role === 'source') session.timeout = setTimeout(() => finish(session), 4500);
    });
  }

  async function middleware(req, res, next) {
    if (!req.url?.startsWith(PREFIX)) return next();
    function reply(status, payload = {}) {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(payload));
    }
    let url;
    try { url = new URL(req.url, `http://${req.headers.host}`); }
    catch { return reply(400); }
    const origin = req.headers.origin;
    if (!loopback.has(req.socket.remoteAddress) || !['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)
        || Number(url.port || 80) !== req.socket.localPort
        || (origin && origin !== url.origin) || req.headers['sec-fetch-site'] === 'cross-site') {
      return reply(403);
    }
    const action = url.pathname.slice(PREFIX.length);
    const key = url.searchParams.get('id');
    if (req.method === 'GET' && action === 'status') return reply(200, { available: available() });
    if (req.method === 'GET' && ['source', 'device'].includes(action)) {
      if (!active || key !== active.id) return reply(404);
      return connect(active, action, res);
    }
    if (req.method !== 'POST' || origin !== url.origin || !req.headers['content-type']?.startsWith('application/json')) {
      return reply(403);
    }
    if (action === 'open') {
      if (!available()) return reply(503);
      const state = await readJson(req);
      if (!validState(state)) return reply(400);
      if (active) return reply(409);
      const session = { id: randomUUID(), state };
      active = session;
      const nativeUrl = `http://127.0.0.1:${url.port}/floating.html#${session.id}`;
      session.child = spawn(executable, [nativeUrl], { cwd: root, windowsHide: true, stdio: 'ignore' });
      session.child.once('error', () => finish(session));
      session.child.once('exit', () => finish(session));
      session.timeout = setTimeout(() => finish(session), 10000);
      return reply(200, { id: session.id });
    }
    const session = active;
    if (!session || key !== session.id) return reply(404);
    if (action === 'close') {
      finish(session);
      return reply(200);
    }
    const body = await readJson(req);
    if (active !== session) return reply(404);
    if (action === 'update') {
      if (!validClock(body)) return reply(400);
      if (validState(body)) {
        session.state = body;
        event(session.device, 'state', body);
      } else {
        const { time, playing, playbackRate } = body;
        const clock = { time, playing, playbackRate };
        Object.assign(session.state, clock);
        event(session.device, 'clock', clock);
      }
      return reply(200);
    }
    if (action === 'command') {
      const command = validCommand(body);
      if (!command) return reply(400);
      event(session.source, 'command', command);
      return reply(200);
    }
    return reply(404);
  }
  middleware.close = () => finish(active);
  return middleware;
}
