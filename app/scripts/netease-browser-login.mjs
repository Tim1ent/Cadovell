import { chromium } from 'playwright-core';

const OFFICIAL = 'https://music.163.com/';
const COOKIE_NAMES = new Set(['MUSIC_U','__csrf','NMTID','_ntes_nuid','_ntes_nnid','sDeviceId','deviceId','WNMCID','WEVNSM']);
export function musicBrowserCookie(cookies) {
  return cookies.filter(c=>COOKIE_NAMES.has(c.name) && ['music.163.com','.music.163.com'].includes(c.domain) && c.value && !/[;\r\n]/.test(c.value)).map(c=>`${c.name}=${c.value}`).join('; ');
}
// This is a new temporary browser context, never the user's everyday profile.
// Passwords and verification stay in the official page. Only music-scoped
// session cookies are transferred after the official account endpoint confirms.
export async function openNeteaseBrowser({ signal, onSession, onState=()=>{}, onClose=()=>{}, onError=()=>{}, launch=options=>chromium.launch(options), intervalMs=1500 }={}) {
  let browser, context, page, timer, closed=false, reading=false, lastCheck=0, lastCookie='';
  const close=async()=>{
    if(closed)return;closed=true;clearInterval(timer);signal?.removeEventListener('abort',abort);
    await browser?.close().catch(()=>{});
  };
  const abort=()=>{void close();};
  signal?.addEventListener('abort',abort,{once:true});
  try {
    signal?.throwIfAborted();
    browser=await launch({channel:'msedge',headless:false,timeout:20000,args:['--window-size=1080,820']});
    if(closed||signal?.aborted){await browser.close();throw new DOMException('Cancelled','AbortError');}
    context=await browser.newContext({viewport:null});
    page=await context.newPage();
    browser.on('disconnected',()=>{if(!closed){closed=true;clearInterval(timer);signal?.removeEventListener('abort',abort);onClose();}});
    const read=async()=>{
      if(reading||closed||signal?.aborted)return;reading=true;
      try {
        const cookie=musicBrowserCookie(await context.cookies(OFFICIAL));
        if(!/(^|;\s*)MUSIC_U=/.test(cookie))return;
        if(cookie===lastCookie&&Date.now()-lastCheck<10000)return;
        lastCookie=cookie;lastCheck=Date.now();onState('verifying');
        const response=await context.request.get(OFFICIAL+'api/w/nuser/account/get',{timeout:12000});
        const body=response.ok()?await response.json():null;
        const profile=body?.profile || body?.data?.profile;
        if(closed||signal?.aborted)return;
        if(body?.code!==200||!/^\d{1,16}$/.test(String(profile?.userId))){onState('waiting');return;}
        await onSession({cookie,profile});
        await close();
      } catch {
        if(!closed&&!signal?.aborted)onState('waiting');
      } finally {reading=false;}
    };
    page.on('close',()=>{if(!closed){onClose();void close();}});
    await page.goto(OFFICIAL,{waitUntil:'domcontentloaded',timeout:25000});
    if(closed||signal?.aborted)throw new DOMException('Cancelled','AbortError');
    // Leave consent and credential entry entirely in the official window.
    try {
      await page.getByRole('link',{name:'登录',exact:true}).click({timeout:10000});
      await page.getByText('选择其他登录模式',{exact:true}).click({timeout:10000});
    } catch {
      // Keep the official page usable if it changes its login controls.
    }
    if(closed||signal?.aborted)throw new DOMException('Cancelled','AbortError');
    onState('waiting');timer=setInterval(()=>{void read();},intervalMs);timer.unref?.();
    return {close,focus:async()=>{if(!closed)await page.bringToFront();}};
  } catch(error) {
    await close();
    if(error.name!=='AbortError')onError();
    throw error;
  }
}
