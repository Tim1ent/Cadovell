import assert from 'node:assert/strict';
import test from 'node:test';
import {createPlatformClock} from '../src/platform-clock.js';

test('platform media time advances between updates and stops on pause or buffer',()=>{
  let now=1000;
  const clock=createPlatformClock(()=>now);
  clock.update({time:4.25,sampledAt:1000,playing:true,precise:true});
  now=1120;
  assert.equal(clock.currentTime,4.37);
  clock.update({time:4.37,sampledAt:1120,playing:true,precise:true,advancing:false});
  now=1240;
  assert.equal(clock.currentTime,4.37);
  clock.update({time:4.37,sampledAt:1240,playing:false,precise:true});
  now=1360;
  assert.equal(clock.currentTime,4.37);
  assert.equal(clock.update({time:4.41,sampledAt:1100,playing:true,precise:true}),false);
});

test('whole-second samples recover intermediate time and respect seeks',()=>{
  let now=1000;
  const clock=createPlatformClock(()=>now);
  clock.update({time:4,sampledAt:1000,playing:true});
  now=1150;
  clock.update({time:5,sampledAt:1150,playing:true});
  now=1300;
  assert.equal(clock.currentTime,5.225);
  now=1450;
  clock.update({time:2,sampledAt:1450,playing:false,precise:true});
  assert.equal(clock.currentTime,2);
});
