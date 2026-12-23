import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const numericId = value => /^\d{1,16}$/.test(String(value));
const text = value => typeof value === 'string' ? value.slice(0, 160) : '';
const accountError = '网易云官方授权暂时不可用，请重新登录或稍后重试。';

export function createNeteaseCliAccount(root) {
  const directory = path.join(root, '.local', 'netease-cli');
  const script = path.join(directory, 'node_modules', '@music163', 'ncm-cli', 'dist', 'index.js');
  if (!existsSync(script)) return null;

  const playerDirectory = path.join(directory, 'mpv');
  const playerAvailable = existsSync(path.join(playerDirectory, process.platform === 'win32' ? 'mpv.exe' : 'mpv'));
  const env = { ...process.env };
  const pathKey = Object.keys(env).find(key => key.toLowerCase() === 'path') || 'PATH';
  if (playerAvailable) env[pathKey] = [playerDirectory, env[pathKey]].filter(Boolean).join(path.delimiter);

  let profile, checkedAt = 0, identityRequest;
  let overview, overviewRequest, songPages = new Map();
  let playbackRequest, activeSong = null;

  async function run(args, timeout = 15000) {
    try {
      const { stdout } = await execute(process.execPath, [script, ...args, '--output', 'json'], {
        cwd: root, env, windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024,
      });
      return JSON.parse(stdout);
    } catch {
      throw Error('网易云官方服务暂时无法响应，请稍后重试。');
    }
  }

  async function identity() {
    if (Date.now() - checkedAt < 60000) return profile;
    if (!identityRequest) identityRequest = (async () => {
      let next = null;
      try {
        const { code, data } = await run(['user', 'info']);
        if (code === 200 && numericId(data?.originalId)) {
          next = {
            uid: String(data.originalId),
            nickname: text(data.nickname),
            avatarUrl: data.avatarUrl,
            vipType: data.vipDetail?.some(entry => Number(entry.expireTime) > Date.now()) ? 1 : 0,
          };
        }
      } catch {
        // The in-app website login is still available when the CLI is offline.
      }
      if (profile?.uid !== next?.uid) {
        overview = null;
        songPages.clear();
        activeSong = null;
      }
      checkedAt = Date.now();
      profile = next;
      return profile;
    })().finally(() => { identityRequest = null; });
    return identityRequest;
  }

  async function readPlaylists(command, owned) {
    const playlists = [];
    for (let offset = 0; offset < 50000;) {
      const { code, data } = await run(['playlist', command, '--limit', '100', '--offset', String(offset)]);
      const records = data?.records;
      if (code !== 200 || !Array.isArray(records)) throw Error(accountError);
      for (const item of records) {
        if (!numericId(item.originalId) || typeof item.id !== 'string' || !/^[a-zA-Z0-9]{1,128}$/.test(item.id)) continue;
        playlists.push({
          id: String(item.originalId), cliId: item.id, name: text(item.name), coverUrl: item.coverImgUrl,
          owned, trackCount: Math.max(0, Number(item.trackCount) || 0),
        });
      }
      offset += records.length;
      if (!records.length || offset >= (Number(data.recordCount) || offset)) break;
    }
    return playlists;
  }

  async function library(uid, force = false) {
    if (overview?.uid === uid && !force && Date.now() - overview.updatedAt < 900000) return overview;
    if (overviewRequest) return overviewRequest;
    overviewRequest = (async () => {
      const [owned, saved] = await Promise.all([readPlaylists('created', true), readPlaylists('collected', false)]);
      if (profile?.uid !== uid) throw Error(accountError);
      const playlists = [...new Map([...saved, ...owned].map(p => [p.id, p])).values()].sort((a, b) => Number(b.owned) - Number(a.owned));
      overview = { uid, updatedAt: Date.now(), playlists };
      songPages.clear();
      return overview;
    })().finally(() => { overviewRequest = null; });
    return overviewRequest;
  }

  async function page(uid, id, offset) {
    const list = await library(uid);
    const playlist = list.playlists.find(item => item.id === id);
    if (!playlist) return null;
    const key = `${id}/${offset}`;
    if (!songPages.has(key)) {
      const pending = (async () => {
        const { code, data } = await run(['playlist', 'tracks', '--playlistId', playlist.cliId, '--limit', '30', '--offset', String(offset)]);
        if (code !== 200 || !Array.isArray(data) || profile?.uid !== uid || overview !== list) throw Error(accountError);
        return { playlist, offset, total: playlist.trackCount, songs: data.filter(song => numericId(song.originalId)) };
      })().catch(error => {
        if (songPages.get(key) === pending) songPages.delete(key);
        throw error;
      });
      songPages.set(key, pending);
    }
    return songPages.get(key);
  }

  async function play(uid, playlistId, offset, remoteId) {
    if (!playerAvailable) throw Error('网易云本机播放需要安装 mpv。');
    if (playbackRequest) throw Error('网易云本机播放器正在处理上一条命令。');
    playbackRequest = (async () => {
      const result = await page(uid, playlistId, offset);
      const song = result?.songs.find(item => String(item.originalId) === remoteId);
      if (!song?.playFlag || !/^[a-f0-9]{32}$/i.test(song.id)) throw Error('网易云当前未向此账号开放这首歌的播放。');
      if (profile?.uid !== uid) throw Error(accountError);
      const reply = await run(['play', '--song', '--encrypted-id', song.id, '--original-id', remoteId]).catch(() => null);
      if (!reply?.success && !(await waitForPlayback(song))) throw Error('网易云本机播放失败，请检查这首歌的播放权限。');
      activeSong = { id: remoteId, title: text(song.name) };
      return activeSong;
    })().finally(() => { playbackRequest = null; });
    return playbackRequest;
  }

  async function waitForPlayback(song) {
    // On Windows, the CLI can report an error while mpv is still opening the stream.
    const deadline = Date.now() + 6000;
    const expectedSeconds = Number(song.duration) / 1000;
    while (Date.now() < deadline) {
      await delay(350);
      const reply = await run(['state'], 2000).catch(() => null);
      const state = reply?.state;
      const sameDuration = !expectedSeconds || Math.abs(state?.duration - expectedSeconds) <= 3;
      if (state?.status === 'playing' && song.name && state.title?.includes(song.name) && sameDuration) return true;
    }
    return false;
  }

  async function stop() {
    if (playbackRequest) await playbackRequest.catch(() => {});
    if (!activeSong) return;
    const reply = await run(['stop']);
    if (!reply.success) throw Error('网易云本机播放器暂时无法停止。');
    activeSong = null;
  }

  async function currentSong() {
    const song = activeSong;
    if (!song || playbackRequest) return song;
    try {
      const { state } = await run(['state']);
      if (state?.status === 'stopped' && activeSong === song) activeSong = null;
    } catch {
      // A temporary status error does not end playback.
    }
    return activeSong;
  }

  async function logout() {
    await stop();
    const reply = await run(['logout']);
    if (!reply.success && reply.code !== 200) throw Error('网易云官方授权暂时无法退出。');
    profile = null;
    overview = null;
    checkedAt = Date.now();
    songPages.clear();
  }

  return { identity, library, page, play, stop, logout, playerAvailable, currentSong };
}
