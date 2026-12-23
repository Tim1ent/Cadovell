import test from 'node:test';import assert from 'node:assert/strict';import {mistEdgeSamples,mistEdgeDistance,mistFlow,mistOpacity} from '../src/settings-mist.js';
const rect={x:200,y:100,width:390,height:880};
test('horizontal and vertical wakes cover the complete trailing edge with no gaps over 76px',()=>{
 for(const [vx,vy,edge] of [[300,0,'left'],[-300,0,'right'],[0,300,'top'],[0,-300,'bottom']]){
  const points=mistEdgeSamples(rect,vx,vy);assert.ok(points.every(p=>p.edge===edge));const vertical=!!vx,axis=vertical?'y':'x',start=vertical?rect.y:rect.x,end=start+(vertical?rect.height:rect.width);
  assert.equal(points[0][axis],start);assert.equal(points.at(-1)[axis],end);for(let i=1;i<points.length;i++)assert.ok(points[i][axis]-points[i-1][axis]<=76);
 }
});
test('flow is spatially coherent, evolves with time and is approximately divergence free',()=>{
 const a=mistFlow(300,400,2),b=mistFlow(300.1,400.1,2);assert.ok(Math.hypot(a.x-b.x,a.y-b.y)<.2);assert.notDeepEqual(a,mistFlow(300,400,3));
 const h=.01,div=(mistFlow(300+h,400,2).x-mistFlow(300-h,400,2).x+mistFlow(300,400+h,2).y-mistFlow(300,400-h,2).y)/(2*h);assert.ok(Math.abs(div)<1e-5);
});
test('mist dissolves smoothly with age and distance rather than clipping at the previous 70px boundary',()=>{
 assert.equal(mistOpacity(0,0),0);assert.equal(mistOpacity(1,0),0);assert.ok(mistOpacity(.3,0)>mistOpacity(.3,40));assert.ok(mistOpacity(.3,70)>0);
 assert.ok(Math.abs(mistOpacity(.3,69.9)-mistOpacity(.3,70.1))<.002);assert.ok(mistOpacity(.3,140)<.001);
});
test('diagonal wakes cover both rear sides and stay attached to the changing rectangle',()=>{
 const points=mistEdgeSamples(rect,300,200);assert.deepEqual([...new Set(points.map(p=>p.edge))],['left','top']);
 assert.equal(mistEdgeDistance({edge:'left',x:rect.x-80,y:0},rect),80);assert.equal(mistEdgeDistance({edge:'bottom',y:rect.y+rect.height+80,x:0},rect),80);
 assert.deepEqual(mistEdgeSamples(rect,0,0),[]);
 for(const size of [300,390,880])assert.ok(mistEdgeSamples({...rect,height:size},300,0).length>=2);
});
