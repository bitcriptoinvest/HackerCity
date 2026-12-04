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
