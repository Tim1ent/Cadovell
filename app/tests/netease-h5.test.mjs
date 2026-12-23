import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { handleNeteaseH5Request } from '../worker/netease-h5.js';

const origin = 'https://cadovell.example';
const prefix = '/api/netease/';
const aliceList = 'A'.repeat(32);
const bobList = 'B'.repeat(32);
const songId = 'C'.repeat(32);
const keys = await crypto.subtle.generateKey({
  name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256',
}, true, ['sign', 'verify']);
const key = Buffer.from(await crypto.subtle.exportKey('pkcs8', keys.privateKey)).toString('base64');

function fixture(context, pauseExchange, playlists) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../scripts/netease-h5-schema.sql', import.meta.url), 'utf8'));
  context.after(() => sqlite.close());
  const env = {
    NETEASE_H5_ORIGIN: origin, NETEASE_H5_APP_ID: 'testWebApp',
    NETEASE_H5_PRIVATE_KEY: key, NETEASE_H5_DEVICE: '{"deviceType":"web","channel":"fixture"}',
  };
  const exchanges = [];
  env.NETEASE_H5_STORAGE = {
    getByName(name) {
      assert.equal(name, 'cadovell-h5-sessions');
      return {
        async execute(queries) {
          sqlite.exec('BEGIN');
          try {
            const output = queries.map(({ sql, parameters }) => {
              const first = sqlite.prepare(sql).get(...parameters);
              return { first: first ?? null, meta: { changes: Number(sqlite.prepare('SELECT changes() AS n').get().n) } };
            });
            sqlite.exec('COMMIT');
            return output;
          } catch (error) {
            sqlite.exec('ROLLBACK');
            throw error;
          }
        },
      };
    },
  };
  const provider = async (url, init) => {
    assert.equal(new URL(url).origin, 'https://openapi.music.163.com');
    const fields = new URLSearchParams(init.body);
    const sign = fields.get('sign');
    fields.delete('sign');
    fields.sort();
    const source = new TextEncoder().encode([...fields].map(([name, value]) => name + '=' + value).join('&'));
    assert.ok(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', keys.publicKey, Buffer.from(sign, 'base64'), source));
    const biz = JSON.parse(fields.get('bizContent'));
    const who = fields.get('accessToken')?.split(':').at(-1);
    const id = who === 'alice' ? aliceList : bobList;
    const result = data => Response.json({ code: 200, data });
    if (url.endsWith('/token/get/v2')) {
      await pauseExchange?.();
      exchanges.push(biz.grantCode);
      return result({ accessToken: 'fixture:' + biz.grantCode, expireIn: '3600' });
    }
    if (url.endsWith('/profile/get/v2')) return result({ id: who, nickname: who });
    assert.ok(['alice', 'bob'].includes(who));
    if (playlists && /\/playlist\/(created|subed)\/get\/v2$/.test(url))
      return result(playlists(url.includes('/created/'), biz.offset, who));
    if (url.endsWith('/created/get/v2')) return result({ recordCount: 1, records: [{ id, name: who, trackCount: 1 }] });
    if (url.endsWith('/subed/get/v2')) return result({ recordCount: 0, records: [] });
    if (url.endsWith('/playlist/song/list/get/v5')) {
      assert.equal(biz.playlistId, id);
      return result({ trackCount: 1, tracks: [{ id: songId, name: 'Fixture' }] });
    }
    if (url.endsWith('/song/playurl/get/v2')) {
      assert.equal(biz.songId, songId);
      return result({ url: 'https://m801.music.126.net/test.mp3', freeTrail: who === 'bob' ? { start: 2, end: 9 } : null });
    }
    if (url.endsWith('/song/lyric/word/by/word/get')) return result({ lyrics: [{ start: 600, duration: 350, words: [{ suspend: 600, duration: 350, words: 'Hello' }] }] });
    throw new Error('Unexpected provider request');
  };
  const call = (route, { post, cookie, otherOrigin, body } = {}) => {
    const headers = new Headers();
    if (cookie) headers.set('Cookie', cookie);
    if (post) headers.set('Origin', otherOrigin || origin);
    if (body) headers.set('Content-Type', 'application/json');
    return handleNeteaseH5Request(new Request(origin + prefix + route, {
      method: post ? 'POST' : 'GET', headers, body: body && JSON.stringify(body),
    }), env, provider);
  };
  async function begin() {
    const start = await call('web/start', { post: true });
    assert.equal(start.status, 200);
    const auth = new URL((await start.json()).authorizationUrl);
    assert.equal(auth.origin, 'https://music.163.com');
    assert.equal(auth.searchParams.get('clientType'), 'web');
    assert.equal(auth.searchParams.get('redirectUrl'), origin + prefix + 'web/callback');
    assert.match(auth.searchParams.get('state'), /^[a-f0-9]{30}$/);
    return { cookie: start.headers.get('Set-Cookie').split(';')[0], state: auth.searchParams.get('state') };
  }
  const finish = (attempt, who) => call('web/callback?code=' + who + '&state=' + attempt.state, attempt);
  async function login(who) {
    const reply = await finish(await begin(), who);
    assert.equal(reply.headers.get('Location'), '/#netease-h5-connected');
    assert.doesNotMatch(reply.headers.get('Set-Cookie'), /fixture:/);
    return reply.headers.getSetCookie().find(value => value.startsWith('__Host-cadovell-netease-session=')).split(';')[0];
  }
  return { call, begin, finish, login, exchanges };
}

test('rejects cross-site initiation and forged or replayed OAuth callbacks', async context => {
  const { call, begin, finish, exchanges } = fixture(context);
  assert.equal((await (await call('status?check=storage')).json()).storageReady, true);
  assert.equal((await call('web/start', { post: true, otherOrigin: 'https://other.example' })).status, 403);
  const attempt = await begin();
  const forged = await finish({ ...attempt, cookie: null }, 'alice');
  assert.equal(forged.headers.get('Location'), '/#netease-h5-failed');
  assert.deepEqual(exchanges, []);
  assert.equal((await finish(attempt, 'alice')).headers.get('Location'), '/#netease-h5-connected');
  assert.equal((await finish(attempt, 'bob')).headers.get('Location'), '/#netease-h5-failed');
  assert.deepEqual(exchanges, ['alice']);
});

test('first status after web login syncs owned and saved playlists, deduplicates and caches them', async context => {
  const reads = [];
  const {call, login} = fixture(context, null, (owned, offset, who) => {
    reads.push({owned, offset, who});
    if (owned) return {recordCount: 1, records: [{id: aliceList, name:'Mine'}]};
    return {recordCount: 2, records: [offset === 0
      ? {id: aliceList, name:'Duplicate'}
      : {id: '12345', name:'Saved'}]};
  });
  const cookie = await login('alice');
  const profile = await (await call('status', {cookie})).json();
  assert.equal(profile.sync.stage, 'ready');
  assert.deepEqual(profile.library.playlists.map(p => [p.id, p.name, p.owned]),
    [[aliceList, 'Mine', true], ['12345', 'Saved', false]]);
  assert.deepEqual(reads.filter(r => !r.owned).map(r => r.offset), [0, 1]);
  await call('status', {cookie});
  assert.equal(reads.length, 3);
  await call('sync', {post:true, cookie});
  assert.equal(reads.length, 6);
});

test('isolates two accounts and respects the playback permission returned for each', async context => {
  const { call, login } = fixture(context);
  const alice = await login('alice');
  const bob = await login('bob');
  for (const [name, cookie, own, other] of [['alice', alice, aliceList, bobList], ['bob', bob, bobList, aliceList]]) {
    const profile = await (await call('status', { cookie })).json();
    assert.equal(profile.profile.nickname, name);
    assert.deepEqual(profile.library.playlists.map(playlist => playlist.id), [own]);
    assert.equal((await call('playlists/' + other, { cookie })).status, 404);
    const list = await (await call('playlists/' + own, { cookie })).json();
    assert.equal(list.songs[0].neteaseSongId, songId);
  }
  const requestSong = (action, cookie) => call('web/' + action, { post: true, cookie, body: { neteaseSongId: songId } });
  assert.equal((await (await requestSong('play', alice)).json()).status, 'ready');
  assert.equal((await (await requestSong('play', bob)).json()).src, undefined);
  assert.equal((await (await requestSong('lyrics', alice)).json()).lyricsSource.text, '[600,350](600,350,0)Hello');
  await call('logout', { post: true, cookie: alice });
  assert.equal((await (await call('status', { cookie: alice })).json()).loggedIn, false);
  assert.equal((await (await call('status', { cookie: bob })).json()).loggedIn, true);
});

test('logging out while code exchange is pending prevents session creation', async context => {
  const blocked = Promise.withResolvers();
  const entered = Promise.withResolvers();
  const { call, begin, finish } = fixture(context, () => {
    entered.resolve();
    return blocked.promise;
  });
  const attempt = await begin();
  const pending = finish(attempt, 'alice');
  await entered.promise;
  await call('logout', { post: true, cookie: attempt.cookie });
  blocked.resolve();
  assert.equal((await pending).headers.get('Location'), '/#netease-h5-failed');
});
