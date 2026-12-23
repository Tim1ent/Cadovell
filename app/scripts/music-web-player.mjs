import {setTimeout as delay} from 'node:timers/promises';
import {platformSongUrl} from '../src/cloud-music.js';

export const sites = {
  netease: {
    home: 'https://music.163.com/#/my/',
    login: '.m-tophead [data-action="login"]',
    profile: '.m-tophead img',
    toggle: '.m-playbar .ply',
    bar: '.m-playbar .m-pbar .barbg',
  },
  qq: {
    home: 'https://y.qq.com/n/ryqq_v2/profile',
    login: '.top_login__link',
    profile: '.mod_top_login img, .profile__cover, .profile__tit, .top_login__cover',
    toggle: '.btn_big_play',
    bar: '.player__ft .player_progress__inner',
  },
  kugou: {
    home: 'https://www.kugou.com/',
    login: '._login',
    profile: '._userinfoBox',
    toggle: '#audioModule #toggle',
    bar: '#audioModule #bar',
  },
};

export function onSite(page, provider) {
  return page && !page.isClosed() && new URL(page.url()).origin === new URL(sites[provider].home).origin;
}

export async function signedIn(page, provider) {
  if (!onSite(page, provider)) return false;
  const {profile,login} = sites[provider];
  const loggedIn = await page.locator(profile).first().isVisible();
  if (!loggedIn) return false;
  const button = page.locator(login).first();
  return !await button.isVisible() || !/^(立即)?登录$/.test((await button.innerText({timeout:800})).trim());
}

export async function showLogin(page, provider) {
  await page.goto(sites[provider].home, {waitUntil:'domcontentloaded', timeout:25000});
  if (!onSite(page, provider)) throw Error('请检查平台网址。');
  if (await signedIn(page, provider)) return;
  await page.locator(sites[provider].login).first().click({timeout:8000}).catch(()=>{});
}

const loginCodes = {
  netease: {origin:'https://music.163.com', selector:'[role=dialog] canvas:visible, #login-qrcode canvas:visible, canvas:visible'},
  qq: {origin:'https://graph.qq.com', selector:'.plain-qrcode'},
  kugou: {origin:'https://login-user.kugou.com', selector:'#j_qrcode_img img[alt="登录二维码"]'},
};

export async function captureLoginCode(page, provider) {
  const {origin,selector}=loginCodes[provider];
  const deadline=Date.now()+10000;
  while (Date.now()<deadline && onSite(page,provider)) {
    for (const frame of page.frames()) {
      if (new URL(frame.url() || 'about:blank').origin!==origin) continue;
      const image=frame.locator(selector).first();
      const ready=await image.evaluate(element=>{
        const {width,height}=element.getBoundingClientRect();
        return width>=100 && height>=100 && Math.abs(width-height)<=8 &&
          (element.tagName!=='IMG' || (element.complete && element.naturalWidth>0));
      },null,{timeout:450}).catch(()=>false);
      if (!ready) continue;
      const png=await image.screenshot({timeout:1800}).catch(()=>null);
      if (png && png.length<256000 && new URL(frame.url() || 'about:blank').origin===origin)
        return 'data:image/png;base64,'+png.toString('base64');
    }
    await delay(400);
  }
  throw Error('平台没有返回可用的登录二维码，请重试。');
}

async function libraryFrame(page, provider) {
  if (!onSite(page, provider)) throw Error('请返回平台的个人音乐页面。');
  if (provider !== 'netease') return page.mainFrame();
  const frame = page.frame({name:'contentFrame'});
  if (!frame || new URL(frame.url()).origin !== 'https://music.163.com') throw Error('正在等待网易云的音乐页面。');
  return frame;
}

// Evaluate only the rendered music lists. Login forms and browser credentials stay in Edge.
export function collectLists(provider) {
  const results = [];
  const seen = new Set();
  function add(id, name, saved, count) {
    if (!id || !name || seen.has(id)) return;
    seen.add(id);
    results.push({id, name:name.trim().slice(0,160), saved, count});
  }
  if (provider === 'netease') {
    for (const [index,group] of [...document.querySelectorAll('.n-minelst')].entries()) {
      for (const item of group.querySelectorAll('li[data-matcher]')) {
        const id = item.dataset.matcher.match(/^playlist-(\d{1,16})$/)?.[1];
        const link = item.querySelector('.name a');
        const count = item.querySelector('.num')?.innerText.match(/\d+/)?.[0];
        add(id, link?.title || link?.textContent, index > 0, count ? Number(count) : null);
      }
    }
  } else {
    const pattern = provider === 'qq' ? /\/playlist\/(\d{1,16})\/?$/ : /\/songlist\/(gcid_[a-z0-9]+)\/?$/;
    for (const link of document.querySelectorAll('a[href*="/playlist/"],a[href*="/songlist/"]')) {
      if (!link.getClientRects().length || link.origin !== location.origin) continue;
      const id = link.pathname.match(pattern)?.[1];
      const name = link.title || link.innerText || link.querySelector('img')?.alt;
      add(id, name, false, null);
    }
  }
  return results;
}

export function collectSongs(provider) {
  const songs = [];
  const seen = new Set();
  const selectors = {
    netease: '.m-table tbody tr',
    qq: '.songlist__list .songlist__item, .songlist__list > li',
    kugou: '.songlist li, .song_list li, .songlist_main li, li:has(a[href*="/mixsong/"])',
  };
  for (const row of document.querySelectorAll(selectors[provider])) {
    const link = row.querySelector('a[href*="/song?id="],a[href*="/songDetail/"],a[href*="/mixsong/"]');
    if (!link || link.origin !== location.origin) continue;
    let id;
    if (provider === 'netease') id = new URL(link.href).searchParams.get('id')?.match(/^\d{1,16}$/)?.[0];
    if (provider === 'qq') id = link.pathname.match(/\/songDetail\/([a-z0-9]{10,20})$/i)?.[1];
    if (provider === 'kugou') id = link.pathname.match(/\/mixsong\/([a-z0-9]{4,24})\.html$/)?.[1];
    const title = link.querySelector('b')?.title || link.title || link.innerText;
    if (!id || !title || seen.has(id)) continue;
    seen.add(id);
    const names = [...row.querySelectorAll('a[href*="/artist?id="],a[href*="/singer/"],a[href*="/singer-info/"]')];
    const label = node => (node?.title || node?.innerText || '').replace(/[\u200b\ufeff]/g,'').replace(/\s+/g,' ').trim();
    const artist = (provider==='netease' && row.cells?.[3]?.querySelector('.text[title]')?.title) || names.map(label).filter(Boolean).join(' / ') ||
      row.querySelector('.singer,.songlist__artist')?.innerText ||
      (provider==='netease' ? row.cells?.[3]?.innerText.trim() : '') || '';
    const album = label(row.querySelector('a[href*="/album?id="],.songlist__album'));
    const time = row.querySelector('.u-dur,.songlist__time,.duration')?.innerText?.trim();
    const durationHint = /^\d+:\d\d$/.test(time) ? time.split(':').reduce((n,s)=>n*60+Number(s),0) : 0;
    songs.push({provider,remoteId:id,title:title.trim().slice(0,160),artist:artist.slice(0,160),album:album.slice(0,160),durationHint});
  }
  return songs;
}

async function selectTab(frame, pattern) {
  const link = frame.locator('a,button,[role=tab]').filter({hasText:pattern}).first();
  if (!await link.isVisible()) return false;
  await link.click({timeout:3500});
  await delay(800);
  return true;
}

async function visiblePages(frame, read, provider, limit=Infinity) {
  const all = new Map();
  for (let page=0;page<100;page++) {
    const rows = await frame.evaluate(read,provider);
    const size = all.size;
    for (const row of rows) all.set(row.id || row.remoteId,row);
    if (all.size>=limit) break;
    if (size === all.size) break;
    const next = frame.locator('.mod_page_nav .next:not(.disable), .mod_page_nav .next_page, .u-page a.zbtn:not(.js-disabled):last-child').first();
    if (!await next.isVisible() || page === 99) break;
    await next.click({timeout:3000});
    await delay(850);
  }
  return [...all.values()].slice(0,limit);
}

export async function readLibrary(page,provider) {
  if (!await signedIn(page,provider)) throw Error('请先在平台窗口登录。');
  if (provider==='netease') {
    if (!page.url().includes('#/my/')) await page.goto(sites.netease.home,{waitUntil:'domcontentloaded'});
    await page.frameLocator('#g_iframe').locator('.n-minelst li[data-matcher]').first().waitFor({timeout:12000});
    return (await libraryFrame(page,provider)).evaluate(collectLists,provider);
  }
  if (provider==='qq' && !new URL(page.url()).pathname.includes('/profile')) {
    await page.goto(sites.qq.home,{waitUntil:'domcontentloaded'});
  }
  const frame = await libraryFrame(page,provider);
  const groups = new Map();
  if (provider==='kugou') {
    const personal = await selectTab(frame,/^\s*(我的音乐|我的歌单|我的收藏|个人主页)\s*$/);
    if (!personal && new URL(page.url()).pathname==='/') return [];
  }
  await frame.locator('.songlist__list, a[href*="/playlist/"], a[href*="/mixsong/"], a[href*="/songlist/"]').first()
    .waitFor({timeout:4500}).catch(()=>{});
  await selectTab(frame,/^\s*我喜欢\s*(?:\d+)?\s*$/);
  const favorites = await visiblePages(frame,collectSongs,provider);
  if (favorites.length) groups.set('likes',{id:'likes',name:'我喜欢',saved:true,count:favorites.length,songs:favorites});
  const tabs = [
    [true,/^\s*(?:我收藏的歌单|收藏的歌单|收藏歌单|歌单)\s*(?:\d+)?\s*$/],
    [false,/^\s*(?:我创建的歌单|创建的歌单|自建歌单|我的歌单)\s*(?:\d+)?\s*$/],
  ];
  for (const [saved,label] of tabs) {
    if (!await selectTab(frame,label)) continue;
    for (const list of await visiblePages(frame,collectLists,provider)) groups.set(list.id,{...list,saved});
  }
  if (!groups.size) {
    for(const list of await frame.evaluate(collectLists,provider)) groups.set(list.id,list);
  }
  return [...groups.values()];
}

export async function readSongs(page,provider,list,limit=Infinity) {
  if (!await signedIn(page,provider)) throw Error('请重新扫码登录。');
  if (list.songs) return list.songs.slice(0,limit);
  if (provider==='netease') {
    const frame=await libraryFrame(page,provider);
    const item=frame.locator('.n-minelst li[data-matcher="playlist-'+list.id+'"]');
    await item.locator('.name a').first().click({timeout:5000});
    await frame.waitForFunction(id=>document.querySelector('.n-minelst li.z-selected')?.dataset.matcher==='playlist-'+id &&
      document.querySelector('.m-table [data-res-from="13"]')?.dataset.resData===id,list.id,{timeout:10000});
  } else {
    const url=provider==='qq'?'https://y.qq.com/n/ryqq_v2/playlist/'+list.id:'https://www.kugou.com/songlist/'+list.id+'/';
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:18000});
    await page.locator('.songlist__item, a[href*="/mixsong/"]').first().waitFor({timeout:11000});
  }
  const frame=await libraryFrame(page,provider);
  const songs=await visiblePages(frame,collectSongs,provider,limit);
  if (!songs.length) throw Error('平台页面没有显示可读取的歌曲。');
  return songs;
}

export function observePlaybackMedia() {
  // Include audio elements the site creates outside the document.
  const media=new Set();
  const play=HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play=function(...args){
    media.delete(this);
    media.add(this);
    if(media.size>20)media.delete(media.values().next().value);
    return Reflect.apply(play,this,args);
  };
  window.__cadovellPlaybackMedia=()=>[...media];
}

export function readClock(provider) {
  const timer = document.querySelector(provider==='netease'?'.m-playbar .time':'.player_music__time');
  const times = (timer?.innerText || '').match(/\d+:\d\d/g)?.map(t=>t.split(':').reduce((v,n)=>v*60+Number(n),0));
  const link=document.querySelector(provider==='netease'?'.m-playbar .words a.name':'.player_music__info a[href*="/songDetail/"]');
  let id;
  if(provider==='netease' && link) id=new URL(link.href).searchParams.get('id');
  if(provider==='qq') id=link?.pathname.match(/\/songDetail\/([a-z0-9]+)/i)?.[1];
  if(provider==='kugou') id=location.pathname.match(/\/mixsong\/([a-z0-9]+)\.html/i)?.[1];
  const playing=provider==='netease' ? !!document.querySelector('.m-playbar .ply[data-action=pause]')
    : provider==='qq' ? !!document.querySelector('.btn_big_play--pause') ||
      /暂停/.test(document.querySelector('.btn_big_play')?.textContent || '')
    : !document.querySelector('#myAudio')?.paused && !!document.querySelector('#myAudio');
  const trial = !!document.querySelector('.player_music__try,.m-playbar .trial') ||
    /试听/.test(document.querySelector('.m-playbar .words')?.innerText || '');
  const candidates=provider==='kugou'?[document.querySelector('#myAudio')]:
    [...new Set([...(window.__cadovellPlaybackMedia?.()||[]),...document.querySelectorAll('audio')])];
  const matching=candidates.filter(audio=>audio && audio.currentSrc &&
    Number.isFinite(audio.duration) && audio.duration>0 &&
    (!times?.[1] || Math.abs(audio.duration-times[1])<2) &&
    (!playing || !audio.paused) &&
    (times?.[0]==null || Math.abs(audio.currentTime-times[0])<2));
  const audio=matching.length===1 ? matching[0] : null;
  return {id,time:audio?.currentTime ?? times?.[0] ?? 0,duration:audio?.duration ?? times?.[1] ?? 0,
    playing,trial,precise:!!audio,advancing:playing&&(!audio||(!audio.paused&&!audio.seeking&&audio.readyState>=3)),
    rate:audio?.playbackRate||1,sampledAt:Date.now()};
}

export async function playOnSite(page,provider,id) {
  const source=platformSongUrl(provider,id);
  if (!source) throw Error('无效的歌曲编号。');
  const url=provider==='qq'?source.replace('/ryqq/', '/ryqq_v2/'):source;
  await page.goto(url,{waitUntil:'domcontentloaded',timeout:18000});
  if (!onSite(page,provider)) throw Error('平台未打开这首歌曲。');
  if (provider==='netease') {
    const match='[data-res-id="'+id+'"]';
    const action=page.frameLocator('#g_iframe').locator(match+'[data-res-action="play"],a[title="播放"]'+match);
    const purchase=action.filter({hasText:/购买|开通|续费/}).first();
    const play=action.filter({hasNotText:/购买|开通|续费/}).first();
    await play.or(purchase).first().waitFor({timeout:6500});
    if(!await play.isVisible() && await purchase.isVisible())
      throw Error('这首歌曲需要网易云授予播放权限。');
    await play.click({timeout:8500});
  } else if (provider==='qq') {
    const popup=page.waitForEvent('popup',{timeout:8500}).catch(()=>null);
    await page.locator('.mod_btn_green').filter({hasText:/^\s*播放\s*$/}).first().click({timeout:9000});
    const player=await popup;
    if (!player) throw Error('QQ 音乐未打开播放器。');
    await player.waitForURL(/^https:\/\/y\.qq\.com\/n\/ryqq(?:_v2)?\/player/,{timeout:8500});
    page=player;
  } else {
    await page.locator('#toggle').waitFor({timeout:7500});
    if (!(await page.evaluate(readClock,provider)).playing) await page.locator('#toggle').click({timeout:3000});
  }
  for (let i=0;i<20;i++) {
    if (!onSite(page,provider)) break;
    const clock=await page.evaluate(readClock,provider);
    if (clock.id===id && clock.playing) return page;
    await delay(450);
  }
  throw Error('平台未开始播放此曲，请检查账号的播放权限。');
}
