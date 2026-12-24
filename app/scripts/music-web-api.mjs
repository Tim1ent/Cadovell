import {chromium} from 'playwright-core';
import {sites, signedIn, showLogin, captureLoginCode, readLibrary, readSongs, onSite, playOnSite, readClock, observePlaybackMedia} from './music-web-player.mjs';

async function openBrowser() {
  return chromium.launch({
    channel:'msedge',
    headless:true,
    ignoreDefaultArgs:['--mute-audio'],
    args:['--window-size=1080,820'],
  });
}

function message(error,fallback) {
  return /^[\u4e00-\u9fff]/.test(error?.message) ? error.message.slice(0,120) : fallback;
}

async function stop(session) {
  const pages = session.players;
  session.players = new Set();
  session.player = null;
  session.song = null;
  await Promise.all([...pages].map(page=>page.close().catch(()=>{})));
}

async function sync(session) {
  session.phase='syncing';
  session.error='';
  try {
    const lists = await readLibrary(session.page,session.provider);
    session.lists=lists;
    session.songRequests=new Map();
    session.libraryRevision=(session.libraryRevision||0)+1;
    session.syncState = lists.length ? 'ready' : 'empty';
  } catch(error) {
    session.syncState = 'failed';
    session.error=message(error,'歌单加载超时，请检查平台窗口后重新同步。');
  } finally {
    session.phase='connected';
  }
}

async function playback(session) {
  const {player,provider,song} = session;
  if(!player || !onSite(player,provider)) return null;
  const clock=await player.evaluate(readClock,provider).catch(()=>null);
  if(!clock || clock.id!==song) return null;
  return clock;
}

async function status(session) {
  const {page,provider}=session;
  if(!page || page.isClosed()) return {phase:'closed'};
  if(session.phase==='waiting' && await signedIn(page,provider) && session.phase==='waiting') {
    void sync(session);
  }
  if(session.phase==='connected' && Date.now()-session.checked>5000) {
    session.checked=Date.now();
    if(onSite(page,provider) && await page.locator(sites[provider].login).first().isVisible() &&
      !await signedIn(page,provider)) {
      session.lists=[];
      session.ids.clear();
      session.phase='waiting';
      session.syncState=null;
      await stop(session);
    }
  }
  const song=session.song;
  const clock=await playback(session);
  const stopped=song && !clock && session.song===song;
  if(stopped) await stop(session);
  return {phase:session.phase,syncState:session.syncState,libraryRevision:session.libraryRevision,error:session.error,clock,stopped:stopped?song:null,
    ...(['syncing','connected'].includes(session.phase)?{qr:null}:{}),
    lists:session.lists.map(({id,name,saved,count})=>({id,name,saved,count}))};
}

async function play(session,id,volume) {
  if(!session.ids.has(id)) throw Error('请先打开这首歌所在的歌单。');
  const closing=stop(session);
  const {page,provider,players}=session;
  await closing;
  if(players!==session.players)return;
  const context=page.context();
  session.mediaObserver??=context.addInitScript(observePlaybackMedia);
  await session.mediaObserver;
  if(players!==session.players)return;
  const tab=await context.newPage();
  if(players!==session.players) {await tab.close();return;}
  players.add(tab);
  await tab.addInitScript(level => {
    const proto=HTMLMediaElement.prototype, play=proto.play, seen=new WeakSet();
    function apply(media) {
      if (seen.has(media)) return;
      seen.add(media);
      media.volume=level;
    }
    proto.play=function(...args){apply(this);return Reflect.apply(play,this,args)};
    document.addEventListener('play',e=>{if(e.target instanceof HTMLMediaElement)apply(e.target)},true);
  },Number.isFinite(volume)?Math.max(0,Math.min(1,volume)):0.15);
  tab.on('popup',popup=>{
    if(players===session.players) players.add(popup);
    else void popup.close().catch(()=>{});
  });
  try {
    const player=await playOnSite(tab,provider,id);
    if(players!==session.players) return;
    session.song=id;
    session.player=player;
    const clock=await playback(session);
    if(!clock)throw Error('播放窗口已关闭，请重试。');
    return {clock};
  } catch(error) {
    if(session.players===players) await stop(session);
    throw error;
  }
}

async function control(session,body) {
  const {player,provider}=session;
  const clock=await playback(session);
  if(!clock || body.id!==clock.id) throw Error('播放页已变化，请重新选择歌曲。');
  if(body.action==='toggle') {
    await player.locator(sites[provider].toggle).first().evaluate(el=>el.click(),null,{timeout:2500});
  } else if(body.action==='volume' && provider==='netease' && Number.isFinite(body.volume)) {
    const toggle=player.locator('.m-playbar [data-action=volume]');
    const bar=player.locator('.m-playbar .vbg');
    if(!await bar.isVisible()) {
      await toggle.evaluate(el=>el.click(),null,{timeout:1500});
      await player.waitForTimeout(350);
    }
    const box=await bar.boundingBox({timeout:1500});
    if(!box) throw Error('请在网易云窗口调节音量。');
    const fraction=1-Math.max(0,Math.min(1,body.volume));
    await player.mouse.click(box.x+box.width/2,box.y+4+(box.height-8)*fraction);
    if(await bar.isVisible())await toggle.evaluate(el=>el.click(),null,{timeout:1500});
  } else if(body.action==='seek' && Number.isFinite(body.time) && clock.duration>0) {
    const ratio=Math.max(0,Math.min(0.999,body.time/clock.duration));
    if(provider==='netease') await player.locator(sites.netease.toggle).hover({timeout:2500});
    const target=player.locator(sites[provider].bar).first();
    const box=await target.boundingBox({timeout:2500});
    if(!box?.width) throw Error('请在平台窗口调整进度。');
    await player.mouse.click(box.x+box.width*ratio,box.y+box.height/2);
  } else throw Error('无法执行此操作。');
  return {clock:await playback(session)};
}

export function createMusicWebApi({launch=openBrowser,captureCode=captureLoginCode}={}) {
  const sessions=new Map();
  async function close(key,session) {
    if(sessions.get(key)!==session) return;
    sessions.delete(key);
    await session.browser?.close().catch(()=>{});
  }
  function attachPage(key,session,page) {
    session.page=page;
    page.once('close',()=>{
      if (session.page===page) void close(key,session);
    });
  }
  async function handle(body) {
    const {provider,action,client}=body;
    if(!Object.hasOwn(sites,provider) || typeof client!=='string' || !/^[a-f0-9-]{36}$/.test(client)) throw Error('无效的本机请求。');
    const key=client+'/'+provider;
    let session=sessions.get(key);
    let qr;
    if(!session && action==='login') {
      if(body.mode && body.mode!=='qr') throw Error('当前只支持在 Cadovell 内扫码。');
      if(sessions.size>=9) throw Error('请先关闭未使用的音乐窗口。');
      session={provider,phase:'starting',syncState:null,lists:[],ids:new Set(),players:new Set(),checked:0,last:Date.now()};
      sessions.set(key,session);
      try {
        const browser=await launch();
        if(sessions.get(key)!==session) {await browser.close();return {phase:'closed'};}
        session.browser=browser;
        const context=await browser.newContext({viewport:null});
        attachPage(key,session,await context.newPage());
        await showLogin(session.page,provider);
        qr=await captureCode(session.page,provider);
        session.phase='waiting';
      } catch(error) {
        await close(key,session);
        throw Error(message(error,'无法加载二维码，请检查 Edge 和网络连接。'));
      }
    }
    if(!session) return {phase:'closed'};
    session.last=Date.now();
    if(action==='disconnect') {await close(key,session);return {phase:'closed'};}
    if(session.phase==='starting') return {phase:'starting'};
    if(action==='status'||action==='login') {
      const info=await status(session);
      return info.phase==='waiting' && qr ? {...info,qr} : info;
    }
    if(action==='refresh-qr' && session.phase==='waiting') {
      session.phase='starting';
      session.error='';
      const previous=session.page;
      let replacement;
      try {
        if (await signedIn(previous,provider)) {
          void sync(session);
          return {phase:'syncing',qr:null,error:''};
        }
        replacement=await session.browser.newContext({viewport:null});
        const page=await replacement.newPage();
        await showLogin(page,provider);
        qr=await captureCode(page,provider);
        if (sessions.get(key)!==session) return {phase:'closed'};
        if (await signedIn(previous,provider)) {
          void sync(session);
          return {phase:'syncing',qr:null,error:''};
        }
        attachPage(key,session,page);
        replacement=null;
        await previous.context().close().catch(()=>{});
        return {phase:'waiting',qr,error:''};
      } finally {
        if (replacement) await replacement.close().catch(()=>{});
        if (session.phase==='starting') session.phase='waiting';
      }
    }
    if(action==='stop') {await stop(session);return {};}
    if(action==='clock') return {clock:await playback(session)};
    if(session.phase!=='connected') throw Error('请等待登录和同步完成。');
    if(action==='sync') {
      if(session.reading) throw Error('歌单正在读取，请稍候。');
      void sync(session);
      return {phase:'syncing'};
    }
    if(action==='songs') {
      const list=session.lists.find(l=>l.id===body.id);
      if(!list) throw Error('歌单已变化，请重新选择。');
      const requests=session.songRequests;
      const limit=body.firstFavorites===true ? 20 : Infinity;
      const requestKey=list.id+'/'+limit;
      if(requests.has(requestKey)) return requests.get(requestKey);
      const job=(session.readQueue||Promise.resolve()).then(async()=>{
        if(sessions.get(key)!==session || session.phase!=='connected' || session.songRequests!==requests)
          throw Error('歌单已更新，请重试。');
        session.reading=true;
        try {
          const songs=list.count===0 ? [] : await readSongs(session.page,provider,list,limit);
          if(session.phase!=='connected') throw Error('登录已失效。');
          for(const song of songs) session.ids.add(song.remoteId);
          return {songs};
        } finally {session.reading=false;}
      });
      requests.set(requestKey,job);
      session.readQueue=job.catch(()=>{requests.delete(requestKey);});
      return job;
    }
    if(action==='play') return play(session,body.id,body.volume);
    if(['toggle','seek','volume'].includes(action)) {
      const operation=(session.pendingControl||Promise.resolve()).then(()=>control(session,body));
      session.pendingControl=operation.catch(()=>{});
      return operation;
    }
    throw Error('未知操作。');
  }
  const timer=setInterval(()=>{
    for(const [key,s] of sessions) if(Date.now()-s.last>10*60*1000) void close(key,s);
  },30000);
  timer.unref();
  const middleware=async(req,res,next)=>{
    if(req.url!=='/api/web-music') return next();
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Type','application/json; charset=utf-8');
    const host=req.headers.host||'';
    const local = ['::1','127.0.0.1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress) &&
      /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(host) &&
      req.headers.origin===(req.socket.encrypted?'https://':'http://')+host;
    if(!local || req.method!=='POST'||req.headers['content-type']!=='application/json') {
      res.writeHead(403).end('{}');return;
    }
    try {
      let raw='';
      for await(const chunk of req) {
        raw+=chunk;
        if(raw.length>4096) {res.writeHead(413).end('{}');return;}
      }
      res.end(JSON.stringify(await handle(JSON.parse(raw)) || {}));
    } catch(error) {
      res.writeHead(400).end(JSON.stringify({error:message(error,'操作未完成，请检查平台窗口后重试。')}));
    }
  };
  middleware.close=async()=>{
    clearInterval(timer);
    await Promise.all([...sessions].map(([key,s])=>close(key,s)));
  };
  return middleware;
}
