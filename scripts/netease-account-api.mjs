import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID, randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { createNeteaseAdapter } from './netease-adapter.mjs';
import { resolveMusic, safeMusicAudioUrl } from '../worker/music.js';
import { openNeteaseBrowser } from './netease-browser-login.mjs';

const ID = /^\d{1,16}$/;
const clean = (value, max = 160) => typeof value === 'string' ? value.replace(/[\u0000-\u001f]/g, '').slice(0, max) : '';
function mergeCookies(previous='', values=[]) {
  const jar=new Map();
  for(const item of [...previous.split(/;\s*/), ...(Array.isArray(values)?values:[]).map(v=>v.split(';')[0])]) {
    const index=item.indexOf('=');if(index<1)continue;
    const name=item.slice(0,index).trim(),value=item.slice(index+1).trim();
    if(/^[\w-]+$/.test(name)&&!/[\r\n]/.test(value))jar.set(name,value);
  }
  return [...jar].map(([name,value])=>`${name}=${value}`).join('; ');
}
const LOGIN_BLOCKED='网易云拒绝了当前登录环境。请先在网易云官网完成正常登录或安全验证，再刷新二维码。';
function asset(value) {
  try {
    const u = new URL(value);
    if (!['https:','http:'].includes(u.protocol) || u.username || u.password || u.port || !(u.hostname === 'music.126.net' || u.hostname.endsWith('.music.126.net'))) return null;
    u.protocol = 'https:'; return u.href;
  } catch { return null; }
}
export function neteaseTrack(song) {
  if (!ID.test(String(song?.id))) return null;
  return { id: `netease:${song.id}`, provider: 'netease', remoteId: String(song.id), title: clean(song.name) || '未命名歌曲', artist: (song.ar || song.artists || []).map(a => clean(a.name)).join(' / ').slice(0,160) || '未知歌手', album: clean((song.al || song.album)?.name), cover: asset((song.al || song.album)?.picUrl) || '/assets/blue-hour.webp', durationHint: Math.max(0, Number(song.dt || song.duration) / 1000) || 0, sourceUrl: `https://music.163.com/song?id=${song.id}` };
}
export function createNeteaseAccountApi({ root, adapter = createNeteaseAdapter(root), official = null, now = Date.now, openBrowser = openNeteaseBrowser, browserTimeoutMs = 600000 } = {}) {
  const directory = path.join(root, '.local/netease-account');
  let session = null, library = null, loaded = false, loading, sync = null, qr = null, qrStarting = null, generation = 0, closed = false;
  let state = { stage: 'idle', completed: 0, total: 0, error: null }, checkedAt = 0, verifying;
  let browserLogin=null;
  const browserPublic=()=>browserLogin?{id:browserLogin.id,stage:browserLogin.stage,expiresAt:browserLogin.expiresAt,message:browserLogin.message}:null;
  const browserPending=job=>job&&['opening','waiting','verifying'].includes(job.stage);
  function stopBrowser(stage='cancelled') {
    if(!browserPending(browserLogin))return;
    browserLogin.stage=stage;clearTimeout(browserLogin.timer);browserLogin.controller.abort();
    void browserLogin.handle?.close().catch(()=>{});
    void eraseUnlinkedSession().catch(()=>{});
  }
  let disk = Promise.resolve();
  const persist = (token, operation) => {
    const task = disk.catch(()=>{}).then(()=>{if(token===generation&&!closed)return operation();});
    disk = task; return task;
  };
  function eraseUnlinkedSession() {
    const task=disk.catch(()=>{}).then(()=>{if(!session)return fs.rm(path.join(directory,'session.enc'),{force:true});});
    disk=task;return task;
  }
  const json = (res, status, data) => { res.writeHead(status, { 'content-type':'application/json; charset=utf-8', 'cache-control':'no-store', 'x-content-type-options':'nosniff', 'referrer-policy':'no-referrer' }); res.end(JSON.stringify(data)); };
  const trusted = req => {
    if (!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket?.remoteAddress)) return false;
    try { return ['localhost','127.0.0.1','[::1]'].includes(new URL(`http://${req.headers.host}`).hostname) && (!req.headers.origin || new URL(req.headers.origin).host === req.headers.host) && !['cross-site'].includes(req.headers['sec-fetch-site']); } catch { return false; }
  };
  async function key() {
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    const file = path.join(directory, 'key');
    try { return await fs.readFile(file); } catch {
      const value = randomBytes(32);
      try { await fs.writeFile(file, value, { flag: 'wx', mode: 0o600 }); return value; } catch { return fs.readFile(file); }
    }
  }
  async function saveSession(value) {
    const token = generation;
    return persist(token,async()=>{
      const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', await key(), iv);
      const bytes = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
      await fs.writeFile(path.join(directory,'session.enc'), Buffer.concat([iv,cipher.getAuthTag(),bytes]), { mode:0o600 });
    });
  }
  async function load() {
    if (loaded) return;
    if (!loading) loading = (async () => {
      try { const bytes = await fs.readFile(path.join(directory,'session.enc')); const decipher = createDecipheriv('aes-256-gcm', await key(), bytes.subarray(0,12)); decipher.setAuthTag(bytes.subarray(12,28)); session = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()])); } catch { session = null; }
      try { library = JSON.parse(await fs.readFile(path.join(directory,'library.json'),'utf8')); if (library?.uid !== session?.uid) library = null; } catch { library = null; }
      loaded = true;
    })();
    await loading;
  }
  const summary = () => ({ available:true, loggedIn:!!session, browserLogin:browserPublic(), profile:session?.profile || null, membership:session ? { vipType:session.profile.vipType, label:session.profile.vipType > 0 ? 'VIP 账号 · 曲目权限由平台确认' : '普通账号' } : null, library:library ? { updatedAt:library.updatedAt, playlists:library.playlists.map(({songs,...p})=>p), totalSongs:new Set(library.playlists.flatMap(p=>p.songs.map(s=>s.id))).size } : null, sync:state });
  async function officialProfile() {
    if (!official || browserPending(browserLogin)) return null;
    const profile = await official.identity();
    return profile && (!session || profile.uid === session.uid) ? profile : null;
  }
  const publicPlaylist = ({id, name, coverUrl, owned, trackCount}) => ({id, name, cover:asset(coverUrl), owned, trackCount});
  async function officialSummary(profile, force) {
    const account = {
      available:true, loggedIn:true, official:true,
      officialPlayer:official.playerAvailable, officialSong:await official.currentSong(),
      profile:{nickname:clean(profile.nickname), avatar:asset(profile.avatarUrl)},
      membership:{vipType:profile.vipType, label:profile.vipType ? 'VIP 账号 · 曲目权限由平台确认' : '网易云官方授权'},
      library:null, sync:{stage:'ready'},
    };
    try {
      const {updatedAt, playlists} = await official.library(profile.uid, force);
      account.library = {updatedAt, playlists:playlists.map(publicPlaylist)};
    } catch {
      account.sync = {stage:'error', error:'网易云官方歌单暂时无法读取，请重新同步。'};
    }
    return account;
  }
  async function call(action, params = {}, cookie = session?.cookie || '') { return adapter.call(action, { ...params, cookie }); }
  async function verify() {
    if (!session || now() - checkedAt < 60000) return;
    if (!verifying) verifying = (async () => {
      const token = generation;
      const result = await call('login_status');
      if (token !== generation || !session) return;
      if (result.body?.data?.code !== 200) throw Error('网易云暂时无法确认登录状态，请重试。');
      const profile = result.body?.data?.profile;
      if (!profile?.userId || String(profile.userId) !== session.uid) { await logout(); throw Error('网易云登录已过期，请重新登录。'); }
      session.profile = { nickname:clean(profile.nickname), avatar:asset(profile.avatarUrl), vipType:Number(profile.vipType) || 0 };
      checkedAt = now(); await saveSession(session);
    })().finally(()=>{verifying = null;});
    return verifying;
  }
  async function logout() {
    stopBrowser();
    browserLogin=null;
    generation++; session = library = qr = null; checkedAt = 0;
    state = {stage:'idle',completed:0,total:0,error:null};
    await persist(generation,()=>Promise.all(['session.enc','library.json'].map(file => fs.rm(path.join(directory,file),{force:true}))));
  }
  async function synchronize(token) {
    const current = session, previous = library;
    state = {stage:'syncing',completed:0,total:0,error:null};
    try {
      const lists = [], seen = new Set(); let offset = 0;
      for (;;) {
        if (token !== generation || closed) return;
        const {body} = await call('user_playlist',{uid:current.uid,offset,limit:100});
        if (token !== generation || closed) return;
        if (body?.code !== 200 || !Array.isArray(body.playlist)) throw Error('无法读取歌单，请稍后重新同步。');
        let added = 0;
        for (const p of body.playlist) if (ID.test(String(p.id)) && !seen.has(String(p.id))) { seen.add(String(p.id)); lists.push(p); added++; }
        offset += body.playlist.length;
        if (!body.more || !body.playlist.length) break;
        if (!added || offset > 50000) throw Error('平台歌单分页异常，请稍后重试。');
      }
      state.total = lists.length;
      const playlists = []; let failed = 0;
      for (const p of lists) {
        if (token !== generation || closed) return;
        const old = previous?.playlists.find(v=>v.id===String(p.id));
        try {
          const {body} = await call('playlist_detail',{id:String(p.id)});
          if (body?.code !== 200 || !Array.isArray(body.playlist?.trackIds)) throw Error('playlist');
          const ids = body.playlist.trackIds.map(v=>String(v.id)).filter(id=>ID.test(id));
          const known = new Map([...(old?.songs || []), ...(body.playlist.tracks || []).map(neteaseTrack).filter(Boolean)].map(s=>[s.remoteId,s]));
          const missing = [...new Set(ids.filter(id=>!known.has(id)))];
          for (let offset=0;offset<missing.length;offset+=300) {
            if (token !== generation || closed) return;
            const reply = await call('song_detail',{ids:missing.slice(offset,offset+300).join(',')});
            if (reply.body?.code !== 200 || !Array.isArray(reply.body.songs)) throw Error('songs');
            for (const value of reply.body.songs) { const song = neteaseTrack(value); if (song) known.set(song.remoteId,song); }
          }
          const songs = ids.map(id=>known.get(id)).filter(Boolean);
          playlists.push({ id:String(p.id), name:clean(p.name), cover:asset(p.coverImgUrl), owned:String(p.creator?.userId)===current.uid, trackCount:ids.length, importedCount:songs.length, unavailableCount:ids.length-songs.length, songs });
        } catch {
          failed++;
          playlists.push(old ? {...old,stale:true} : {id:String(p.id),name:clean(p.name),cover:asset(p.coverImgUrl),trackCount:Number(p.trackCount)||0,importedCount:0,unavailableCount:0,songs:[],stale:true});
        }
        if (token !== generation || closed) return;
        state = {...state,completed:playlists.length};
      }
      if (token !== generation || closed) return;
      library = {uid:current.uid,updatedAt:now(),playlists};
      const data=JSON.stringify(library);
      await persist(token,async()=>{await fs.mkdir(directory,{recursive:true,mode:0o700});await fs.writeFile(path.join(directory,'library.json'),data,{mode:0o600});});
      if(token!==generation||closed)return;
      state = {...state,stage:failed?'partial':'ready',error:failed?`${failed} 个歌单未能更新，已保留可用内容。`:null};
    } catch {
      if (token === generation && !closed) state = {...state,stage:'error',error:'同步未完成，已保留上次歌单。请检查网络或重新登录。'};
    }
  }
  function startSync() {
    if (!session || sync || closed) return;
    const token = generation;
    sync = synchronize(token).finally(()=>{sync = null;if(token!==generation&&session&&!closed)startSync();});
  }
  async function resolve(reference, fetcher) {
    await load();
    if (reference?.provider !== 'netease' || !session) return resolveMusic(reference,fetcher);
    if (!ID.test(reference.remoteId)) throw Error('歌曲编号无效。');
    await verify();
    const token = generation;
    const {body} = await call('playback',{id:reference.remoteId});
    if (token !== generation || !session) throw Error('账号已退出，请重新播放。');
    const restricted = message => ({status:'restricted', src:null, retryable:false, message});
    if ([301,401].includes(body?.code))
      return restricted('网易云未确认当前播放授权，请重新登录网易云后再试。');
    if ([403,451,-460,-462].includes(body?.code))
      return restricted('网易云拒绝了当前网页播放请求，可在原平台播放或关联本地音频。');
    const song = Array.isArray(body?.data) ? body.data.find(v=>String(v?.id)===reference.remoteId) : null;
    if (body?.code !== 200 || !song) throw Error('网易云暂时未提供这首歌的播放信息，请稍后重试。');
    if (song.code !== 200)
      return restricted('当前账号暂不能播放这首歌，请检查会员、单独购买或地区权限。');
    const src = safeMusicAudioUrl(song.url,'netease');
    if (!src) throw Error('网易云暂时未返回可用音源，请稍后重试。');
    return {status:song.freeTrialInfo?'preview':'ready',src,message:song.freeTrialInfo?'平台仅提供试听片段。':'已使用网易云账号获取播放权限。',account:true};
  }
  async function middleware(req,res,next) {
    const url = new URL(req.url,'http://localhost');
    const accountRoute = url.pathname.startsWith('/api/netease/');
    const playback = url.pathname === '/api/music/resolve';
    const roomPlayback = url.pathname === '/api/netease/playback';
    if (!accountRoute && !playback) return next();
    // Keep the existing guest resolver available to other clients.
    if (!trusted(req)) return accountRoute ? json(res,403,{error:'账号功能仅支持本机同源访问。'}) : next();
    try {
      await load();
      if (playback && !session) return next();
      let body = {};
      if (req.method === 'POST') {
        const chunks=[];let size=0;
        for await (const chunk of req) {size+=chunk.length;if(size>4096)return json(res,413,{error:'请求过长。'});chunks.push(chunk);}
        try {body = JSON.parse(Buffer.concat(chunks).toString() || '{}');} catch {return json(res,400,{error:'请求格式无效。'});}
      }
      if (playback || roomPlayback) {
        if (req.method !== 'POST') return json(res,405,{error:'请求方法不支持。'});
        if (roomPlayback && body.provider !== 'netease')
          return json(res,400,{error:'仅支持网易云歌曲。'});
        if (roomPlayback && !session && !(await officialProfile()))
          return json(res,401,{error:'请先登录网易云。'});
        return json(res,200,await resolve(body));
      }
      if (req.method === 'GET' && url.pathname === '/api/netease/status') {
        const profile = await officialProfile();
        if (profile) return json(res,200,await officialSummary(profile));
        try { await verify(); } catch(error) {if(!session)return json(res,200,{...summary(),error:'网易云登录已过期，请重新登录。'});throw error;}
        if (session && (!library || now()-library.updatedAt>900000)) startSync();
        return json(res,200,summary());
      }
      if(req.method==='POST'&&url.pathname==='/api/netease/browser') {
        if(session)return json(res,409,{error:'请先退出当前账号。'});
        if(browserPending(browserLogin)){void browserLogin.handle?.focus().catch(()=>{});return json(res,202,browserPublic());}
        qr=null;
        const token=++generation,job={id:randomUUID(),stage:'opening',expiresAt:now()+browserTimeoutMs,controller:new AbortController(),message:null};
        browserLogin=job;
        const current=()=>browserLogin===job&&token===generation&&!closed&&browserPending(job)&&!job.controller.signal.aborted;
        job.timer=setTimeout(()=>{if(current())stopBrowser('expired');},browserTimeoutMs);job.timer.unref?.();
        // Respond immediately while the visible official login window starts.
        json(res,202,browserPublic());
        job.opening=Promise.resolve().then(()=>openBrowser({
          signal:job.controller.signal,
          onState:stage=>{if(current())job.stage=stage;},
          onClose:()=>{if(current())stopBrowser();},
          onError:()=>{if(current()){job.message='无法打开网易云官网登录窗口，请确认本机 Microsoft Edge 可用后重试。';stopBrowser('error');}},
          onSession:async({cookie,profile})=>{
            if(!current())return;
            if(typeof cookie!=='string'||!/(^|;\s*)MUSIC_U=[^;\s]+/.test(cookie)||!ID.test(String(profile?.userId)))throw Error('session');
            job.stage='verifying';
            const value={uid:String(profile.userId),cookie,profile:{nickname:clean(profile.nickname),avatar:asset(profile.avatarUrl),vipType:Number(profile.vipType)||0}};
            await saveSession(value);
            if(!current()){
              // Cancellation may finish while the encrypted write is pending.
              await eraseUnlinkedSession();
              return;
            }
            session=value;checkedAt=now();job.stage='authorized';clearTimeout(job.timer);startSync();
          },
        })).then(handle=>{job.handle=handle;if(!current()&&job.stage!=='authorized')void handle.close().catch(()=>{});}).catch(()=>{
          if(current()){job.message='网易云官网登录窗口未能启动，请重试。';stopBrowser('error');}
        });
        return;
      }
      const browserRoute=url.pathname.match(/^\/api\/netease\/browser\/([a-f0-9-]{36})(\/focus)?$/);
      if(browserRoute){
        if(browserLogin?.id!==browserRoute[1])return json(res,404,{error:'登录窗口已过期，请重新打开。'});
        if(req.method==='GET'&&!browserRoute[2])return json(res,200,browserPublic());
        if(req.method==='DELETE'&&!browserRoute[2]){stopBrowser();return json(res,200,browserPublic());}
        if(req.method==='POST'&&browserRoute[2]){if(browserPending(browserLogin))await browserLogin.handle?.focus().catch(()=>{});return json(res,200,browserPublic());}
        return json(res,405,{error:'请求方法不支持。'});
      }
      if (req.method === 'POST' && url.pathname === '/api/netease/qr') {
        if (session) return json(res,409,{error:'请先退出当前账号。'});
        if(browserPending(browserLogin))return json(res,409,{error:'请先完成或取消正在进行的官网登录。'});
        if (!qrStarting) {
          const token = generation;
          qrStarting = (async()=>{
            const key = await call('login_qr_key',{},''); const unikey = key.body?.data?.unikey;
            if (typeof unikey !== 'string' || unikey.length > 256 || !unikey) throw Error('二维码获取失败，请重试。');
            const cookie=mergeCookies('',key.cookie);
            const result = await call('login_qr_create',{key:unikey,qrimg:true,platform:'web'},cookie);
            if (!result.body?.data?.qrimg?.startsWith('data:image/png;base64,')) throw Error('二维码生成失败，请重试。');
            if (token !== generation) throw Error('登录已取消。');
            qr = {id:randomUUID(),key:unikey,cookie:mergeCookies(cookie,result.cookie),image:result.body.data.qrimg,expiresAt:now()+180000,lastPoll:0,pending:null};
            return {id:qr.id,image:qr.image,expiresAt:qr.expiresAt};
          })().finally(()=>{qrStarting = null;});
        }
        return json(res,200,await qrStarting);
      }
      if (req.method === 'POST' && url.pathname === '/api/netease/qr/check') {
        if (session && body.id === qr?.id) return json(res,200,{stage:'authorized'});
        if (!qr || body.id !== qr.id || qr.expiresAt < now()) return json(res,200,{stage:'expired'});
        const current = qr, token = generation;
        if(current.stage==='blocked')return json(res,200,{stage:'blocked',message:LOGIN_BLOCKED});
        if (!current.pending && now()-current.lastPoll<1800) return json(res,200,{stage:current.stage || 'waiting'});
        if (!current.pending) current.pending = (async()=>{
          current.lastPoll = now();
          let result;
          try {result = await call('login_qr_check',{key:current.key},current.cookie);}
          catch(error){if(error.code==='NETEASE_LOGIN_BLOCKED'&&token===generation&&qr===current){current.stage='blocked';return {stage:'blocked',message:LOGIN_BLOCKED};}throw error;}
          if (token !== generation || qr !== current) return {stage:'expired'};
          current.cookie=mergeCookies(current.cookie,result.cookie);
          const code = result.body?.code;
          if (code === 803) {
            const cookie = current.cookie;
            if (!/(^|;\s*)MUSIC_U=/.test(cookie)) throw Error('登录授权不完整，请重新扫码。');
            const status = await call('login_status',{},cookie), profile = status.body?.data?.profile;
            if (token !== generation || qr !== current) return {stage:'expired'};
            if (!ID.test(String(profile?.userId))) throw Error('未取得账号资料，请重新扫码。');
            session = {uid:String(profile.userId),cookie,profile:{nickname:clean(profile.nickname),avatar:asset(profile.avatarUrl),vipType:Number(profile.vipType)||0}};
            checkedAt = now(); await saveSession(session); startSync();
            current.stage = 'authorized'; return {stage:'authorized'};
          }
          if(![800,801,802].includes(code)) {
            if([405,415,460,461,462,481].includes(code)||/设备|环境|风控|安全验证|risk|cheat/i.test(String(result.body?.message||result.body?.msg||''))){current.stage='blocked';return {stage:'blocked',message:LOGIN_BLOCKED};}
            throw Error('网易云暂时无法确认扫码状态，请稍后重试。');
          }
          current.stage = code===802?'confirming':code===801?'waiting':'expired';
          return {stage:current.stage};
        })().finally(()=>{current.pending=null;});
        return json(res,200,await current.pending);
      }
      const match = url.pathname.match(/^\/api\/netease\/playlists\/(\d{1,16})$/);
      const logoutRoute = req.method === 'POST' && url.pathname === '/api/netease/logout';
      const syncRoute = req.method === 'POST' && url.pathname === '/api/netease/sync';
      const playerAction = req.method === 'POST' && url.pathname.match(/^\/api\/netease\/official\/(play|stop)$/);
      if (logoutRoute || syncRoute || playerAction || (req.method === 'GET' && match)) {
        const profile = await officialProfile();
        if (profile) {
          if (logoutRoute) {
            await official.logout();
            await logout();
            return json(res,200,summary());
          }
          if (syncRoute) return json(res,200,await officialSummary(profile, true));
          if (playerAction?.[1] === 'stop') {
            await official.stop();
            return json(res,200,{song:null});
          }
          if (playerAction) {
            const {playlistId, remoteId, offset} = body ?? {};
            if (!ID.test(playlistId) || !ID.test(remoteId) || !Number.isInteger(offset) || offset < 0 || offset > 50000) {
              return json(res,400,{error:'歌曲编号或歌单页码无效。'});
            }
            return json(res,200,{song:await official.play(profile.uid, String(playlistId), offset, String(remoteId))});
          }
          const offset = Math.min(50000, Math.max(0, parseInt(url.searchParams.get('offset'),10) || 0));
          const page = await official.page(profile.uid, match[1], offset);
          if (!page) return json(res,404,{error:'歌单暂不可用，请同步后重试。'});
          const songs = page.songs.map(song => ({
            ...neteaseTrack({id:song.originalId, name:song.name, ar:song.artists, al:{name:song.album?.name,picUrl:song.coverImgUrl}, dt:song.duration}),
            officialPlayable:song.playFlag === true,
          }));
          return json(res,200,{...publicPlaylist(page.playlist), songs, offset, total:page.total, pageSize:30});
        }
        if (playerAction) return json(res,401,{error:'请先连接网易云官方授权。'});
      }
      if (logoutRoute) { await logout(); return json(res,200,summary()); }
      if (!session) return json(res,401,{error:'请先登录网易云。'});
      if (syncRoute) { await verify();startSync();return json(res,202,summary()); }
      if (req.method === 'GET' && match) {
        const playlist = library?.playlists.find(p=>p.id===match[1]);
        if (!playlist) return json(res,404,{error:'歌单暂不可用，请同步后重试。'});
        const offset = Math.max(0,Number(url.searchParams.get('offset'))||0);
        return json(res,200,{...playlist,songs:playlist.songs.slice(offset,offset+100),offset,total:playlist.songs.length});
      }
      return json(res,404,{error:'接口不存在。'});
    } catch (error) {
      return json(res,502,{error:/^网易云|^二维码|^登录|^未取得/.test(error.message)?error.message:'网易云服务暂时不可用，请稍后重试。'});
    }
  }
  middleware.resolve = resolve;
  middleware.close = () => {stopBrowser();closed=true;generation++;adapter.close();};
  return middleware;
}
