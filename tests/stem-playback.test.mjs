import test from 'node:test';
import assert from 'node:assert/strict';
import {StemPlaybackEngine,trackAudioKey,playbackResult} from '../src/stem-playback.js';
class Media extends EventTarget{
 constructor(){super();Object.assign(this,{paused:true,currentTime:12,duration:60,readyState:4,volume:1,playbackRate:1});}
 async play(){this.paused=false;this.dispatchEvent(new Event('play'));}
 pause(){if(!this.paused){this.paused=true;this.dispatchEvent(new Event('pause'));}}
 load(){}
 event(name){this.dispatchEvent(new Event(name));}
}
function setup(){
 const master=new Media(),vocals=new Media(),instrumental=new Media(),frames=new Map();let serial=0,errors=0;
 const engine=new StemPlaybackEngine({master,stems:{vocals,instrumental},volume:.7,raf:fn=>{frames.set(++serial,fn);return serial;},caf:id=>frames.delete(id),onError:()=>errors++});
 function flush(){let time=0;while(frames.size){const batch=[...frames.values()];frames.clear();for(const fn of batch)fn(time);time+=30;assert.ok(time<1000);}}
 return {master,vocals,instrumental,engine,flush,get errors(){return errors;}};
}
test('stem switching keeps the original clock, pause state and exact seek position',async()=>{
 const t=setup();try{
  await t.engine.choose('vocals');assert.equal(t.master.currentTime,12);assert.equal(t.vocals.currentTime,12);assert.equal(t.vocals.paused,true);assert.equal(t.master.volume,0);assert.equal(t.vocals.volume,.7);
  await t.master.play();await Promise.resolve();assert.equal(t.vocals.paused,false);
  t.master.currentTime=23.4;t.master.event('seeking');assert.equal(t.vocals.currentTime,23.4);
  t.master.playbackRate=1.3;t.master.event('ratechange');assert.equal(t.vocals.playbackRate,1.3);
  t.master.pause();assert.equal(t.vocals.paused,true);
  await t.engine.choose('original');assert.equal(t.master.currentTime,23.4);assert.equal(t.master.paused,true);assert.equal(t.master.volume,.7);
 }finally{t.engine.dispose();}
});
test('playing changes crossfade to one audible source and preserve volume',async()=>{
 const t=setup();try{
  await t.master.play();await t.engine.choose('vocals');assert.equal(t.master.volume,.7);t.flush();assert.equal(t.master.volume,0);assert.equal(t.vocals.volume,.7);
  await t.engine.choose('instrumental');t.flush();assert.equal(t.vocals.volume,0);assert.equal(t.vocals.paused,true);assert.equal(t.instrumental.paused,false);assert.equal(t.instrumental.volume,.7);
  t.engine.setVolume(.25);assert.equal(t.master.volume,0);assert.equal(t.instrumental.volume,.25);
  await t.engine.choose('original');t.flush();assert.equal(t.master.volume,.25);assert.equal(t.instrumental.paused,true);
 }finally{t.engine.dispose();}
});
test('a slow load keeps the current source audible and a newer choice cancels it',async()=>{
 const t=setup();try{
  await t.master.play();t.vocals.readyState=0;
  const pending=t.engine.choose('vocals');assert.equal(t.master.volume,.7);assert.equal(t.vocals.paused,true);
  await t.engine.choose('original');t.flush();t.vocals.readyState=4;t.vocals.event('loadedmetadata');assert.equal(await pending,false);
  assert.equal(t.engine.mode,'original');assert.equal(t.vocals.paused,true);assert.equal(t.master.volume,.7);
 }finally{t.engine.dispose();}
});
test('drift correction and media errors retain the master clock and restore original audio',async()=>{
 const t=setup();try{
  await t.master.play();await t.engine.choose('vocals');t.flush();t.vocals.currentTime=10;t.master.currentTime=15;t.master.event('timeupdate');assert.equal(t.vocals.currentTime,15);
  t.vocals.event('error');assert.equal(t.engine.mode,'original');assert.equal(t.master.currentTime,15);assert.equal(t.master.paused,false);assert.equal(t.master.volume,.7);assert.equal(t.errors,1);
 }finally{t.engine.dispose();}
});
test('track reset and disposal prevent old stem playback from leaking into another song',async()=>{
 const t=setup();await t.master.play();await t.engine.choose('instrumental');t.flush();t.master.event('emptied');assert.equal(t.engine.mode,'original');assert.equal(t.instrumental.paused,true);
 t.engine.dispose();await t.master.play();assert.equal(t.instrumental.paused,true);assert.equal(t.master.volume,.7);
});
test('results are tied to the exact original source, including local associations',()=>{
 const remote={provider:'netease',remoteId:'42',src:'stale'};const result={sourceKey:trackAudioKey(remote),vocals:'/vocals'};
 assert.equal(playbackResult(remote,result),result);assert.equal(playbackResult({...remote,boundLocal:true,src:'blob:new'},result),null);
 assert.equal(trackAudioKey({src:'blob:one'}),'blob:one');
});
test('pausing while a stem play promise is pending is not a broken audio file',async()=>{
 const t=setup();try{
  await t.master.play();let rejectPlay;
  t.vocals.play=()=>{t.vocals.paused=false;return new Promise((_,reject)=>{rejectPlay=reject;});};
  const pending=t.engine.choose('vocals');t.master.pause();rejectPlay(new DOMException('play interrupted by pause','AbortError'));
  await pending;assert.equal(t.errors,0);assert.equal(t.engine.mode,'vocals');assert.equal(t.master.paused,true);assert.equal(t.vocals.paused,true);
 }finally{t.engine.dispose();}
});
test('a temporary stalled event does not invalidate valid stems',async()=>{
 const t=setup();try{
  await t.master.play();await t.engine.choose('vocals');t.flush();t.vocals.event('stalled');assert.equal(t.errors,0);assert.equal(t.engine.mode,'vocals');t.vocals.event('playing');
 }finally{t.engine.dispose();}
});
test('completion of an older choice cannot pause a newer pending choice of the same stem',async()=>{
 const t=setup();try{
  await t.master.play();const resolve=[];t.vocals.play=()=>{t.vocals.paused=false;return new Promise(r=>resolve.push(r));};
  const first=t.engine.choose('vocals'),second=t.engine.choose('vocals');resolve[0]();await first;assert.equal(t.vocals.paused,false);resolve[1]();await second;t.flush();assert.equal(t.engine.mode,'vocals');assert.equal(t.errors,0);
 }finally{t.engine.dispose();}
});
