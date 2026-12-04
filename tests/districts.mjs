import assert from 'node:assert/strict';
import {districts, valid,nearest,point,route,nodeCount} from '../distritos/world.mjs';
assert.ok(nodeCount>=3000);
const stations=districts.map(([,x,y])=>nearest(x,y));
let paths=0;
for(const a of stations)for(const b of stations){
 const path=route(a,b);if(a===b){assert.deepEqual(path,[]);continue;}
 assert.deepEqual(path.at(-1),point(b));let prev=point(a);
 for(const pos of path){assert.ok(valid(...pos));assert.ok(Math.hypot(prev[0]-pos[0],prev[1]-pos[1])<=Math.sqrt(18)+1e-8);prev=pos;}paths++;
}
for(const p of [[825,465],[1030,716],[870,642],[1160,310],[1162,476],[NaN,300]])assert.equal(valid(...p),false);
console.log(nodeCount+' navigation cells, '+paths+' district routes and blocked landmarks verified.');

const {streets,halfWidth}=await import('../distritos/streets.mjs');
const {surface,cell,cols,isWalkable,ASPHALT,PAVEMENT,CROSSING}=await import('../distritos/surfaces.mjs');
const {laneAt,circuitLength,clearance,newTraffic,updateVehicle}=await import('../distritos/traffic.mjs');
const visited=new Set([stations[0]]),queue=[stations[0]];
for(let i=0;i<queue.length;i++)for(const k of [queue[i]-1,queue[i]+1,queue[i]-cols,queue[i]+cols]){
 if(isWalkable(k)&&!visited.has(k)){visited.add(k);queue.push(k);}
}
assert.equal(visited.size,nodeCount);
for(const id of visited)assert.ok(surface[id]&PAVEMENT || (surface[id]&CROSSING && surface[id]&ASPHALT));
let crossing=null,checked=0;
const served=new Set();
for(let s=0;s<circuitLength;s+=.75){
 const p=laneAt(s),bits=surface[cell(p.x,p.y)];assert.ok(bits&ASPHALT);assert.equal(bits&PAVEMENT,0);served.add(p.street);checked++;
 // Four wheel contact patches, oriented with the sprite in perspective.
 const q=laneAt(s+3),dx=q.x-p.x,dy=(q.y-p.y)/.65,d=Math.hypot(dx,dy)||1;
 for(const along of [-.5,.5])for(const side of [-.22,.22]){
  const h=halfWidth(p.y)/d,x=p.x+(dx*along-dy*side)*h,y=p.y+(dy*along+dx*side)*h*.65;
  assert.ok(surface[cell(x,y)]&ASPHALT,'Wheel outside street '+p.street+' at '+s);
 }
 if(!crossing&&s>100&&bits&CROSSING)crossing={...p,s};
}
assert.equal(served.size,streets.length);assert.ok(crossing);
for(const people of [[crossing],[{x:0,y:0},crossing]]){
 const car=newTraffic()[0];car.s=crossing.s-40;car.speed=30;
 for(let i=0;i<240;i++)updateVehicle(car,1/60,people,[car]);
 assert.ok(car.s<crossing.s);const held=car.s;
 for(let i=0;i<60;i++)updateVehicle(car,1/60,people,[car]);assert.equal(car.s,held);
 for(let i=0;i<120;i++)updateVehicle(car,1/60,[],[car]);assert.ok(car.s>crossing.s);
}
assert.ok(clearance(crossing.s,[crossing])===0);
const {zoomLimit}=await import('../distritos/panorama.mjs');
for(const [w,h,dpr] of [[390,792,2],[1363,876,1],[1920,1050,2]]){
 assert.ok(zoomLimit(w,h,dpr)*Math.max(w/1418,h/790)*dpr<=3.000001);
}
console.log(checked+' vehicle samples on asphalt over '+served.size+' streets; all '+visited.size+' walkable cells connected. Local and remote crossing priority, restart and zoom density passed.');
