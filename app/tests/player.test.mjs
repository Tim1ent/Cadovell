import test from 'node:test';
import assert from 'node:assert/strict';
import {wheelAngleDelta,formatTime} from '../src/player.js';
import {normalizePreferences} from '../src/preferences.js';
import {classifyGravityPose} from '../src/useGravityOrientation.js';
test('a wheel drag across the atan2 seam preserves clockwise and counter-clockwise direction',()=>{
  assert.ok(Math.abs(wheelAngleDelta(3.1,-3.1)-.083185307)<1e-6);
  assert.ok(Math.abs(wheelAngleDelta(-3.1,3.1)+.083185307)<1e-6);
});
test('unavailable media duration never renders NaN or a negative progress label',()=>{
  assert.equal(formatTime(NaN),'0:00');assert.equal(formatTime(Infinity),'0:00');assert.equal(formatTime(-4),'0:00');assert.equal(formatTime(125.9),'2:05');
});
test('legacy and damaged preferences migrate without losing mute or accepting shortcut conflicts',()=>{
  const legacy=normalizePreferences({clicks:false,volume:.3,dark:true});
  assert.equal(legacy.clicks,false);assert.equal(legacy.sound,'classic');assert.equal(legacy.finish,'blue');
  const damaged=normalizePreferences({volume:Infinity,finish:'missing',sound:'missing',soundVolume:4,rotateKey:'C'});
  assert.equal(damaged.volume,.15);assert.equal(damaged.finish,'blue');assert.equal(damaged.soundVolume,1);assert.equal(damaged.rotateKey,'R');
  assert.equal(normalizePreferences({rotateKey:'t'}).rotateKey,'T');
});
test('gravity distinguishes either side and upside-down poses while rejecting flat, invalid and ambiguous angles',()=>{
  assert.equal(classifyGravityPose(80,0),'portrait');assert.equal(classifyGravityPose(-80,0),'portrait');
  assert.equal(classifyGravityPose(0,80),'landscape');assert.equal(classifyGravityPose(0,-80),'landscape');
  assert.equal(classifyGravityPose(0,0,'portrait'),null);assert.equal(classifyGravityPose(null,70),null);
  assert.equal(classifyGravityPose(35,45,'landscape'),'landscape');
  assert.equal(classifyGravityPose(35,45,'portrait'),'portrait');
});
