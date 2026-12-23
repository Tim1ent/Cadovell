import test from 'node:test';import assert from 'node:assert/strict';
import {floatingRect,floatingLimits,approachRect} from '../src/floating-settings.js';
test('all edges compress to bounded minimum sizes and central movement restores dimensions',()=>{
 const view={width:1440,height:1000},limits=floatingLimits(view),center=floatingRect({x:720,y:500},view);assert.equal(center.width,390);assert.equal(center.height,720);
 for(const point of [{x:0,y:500},{x:2000,y:500},{x:720,y:-100},{x:720,y:2000},{x:-100,y:-100},{x:2000,y:2000}]){
  const r=floatingRect(point,view);assert.ok(r.x>=12&&r.y>=12&&r.x+r.width<=1428&&r.y+r.height<=988);assert.ok(r.width>=limits.minWidth&&r.height>=limits.minHeight);
 }
 assert.equal(floatingRect({x:0,y:500},view).width,300);assert.equal(floatingRect({x:720,y:0},view).height,300);assert.deepEqual(floatingRect({x:720,y:500},view),center);
});
test('smooth interpolation stays inside viewport without overshoot and converges',()=>{
 const v={width:1440,height:1000},target=floatingRect({x:2000,y:-200},v);let r=floatingRect({x:720,y:500},v);
 for(let i=0;i<120;i++){r=approachRect(r,target,16);assert.ok(r.x>=12&&r.y>=12&&r.x+r.width<=1428.001&&r.y+r.height<=988.001);}
 assert.deepEqual(r,target);
});
test('small screens and rotation keep a reachable menu within the available area',()=>{
 for(const width of [240,320,390,844])for(const height of [240,390,844])for(const x of [-100,0,width/2,width+100]){
  const r=floatingRect({x,y:height/2},{width,height});assert.ok(r.x>=0&&r.y>=0&&r.x+r.width<=width&&r.y+r.height<=height);assert.ok(r.width>0&&r.height>0);
 }
});
