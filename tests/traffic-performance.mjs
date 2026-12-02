import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../app.js',import.meta.url),'utf8');
const extract=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)));
const context=vm.createContext({actors:[]});
vm.runInContext(extract('function distance(a,b)','function nearest(p)')+extract('const anchors=','let traffic=true')+
`globalThis.test={ring,lap,laneAt,crossingDistance,distance,actors};`,context);
const {ring,lap,laneAt,crossingDistance,distance,actors}=context.test;
function oldLane(d){d=Math.max(0,Math.min(lap,d));for(let i=1;i<ring.length;i++){let len=distance(ring[i-1],ring[i]);if(d<=len){let t=d/len;return ring[i-1].map((v,k)=>v+(ring[i][k]-v)*t);}d-=len;}return ring.at(-1);}
function oldCross(a){const people=actors.filter(b=>!b.vehicle);for(let d=0;d<=18;d+=.35){const p=oldLane(a.progress+d);for(const b of people){const t=d/Math.max(a.speed,4),q=b.queue[0];let predicted=b.pos;if(q){const len=distance(b.pos,q);if(len>0)predicted=b.pos.map((v,k)=>v+(q[k]-v)*Math.min(1,t*7/len));}const radius=a.index===2?3.8:5.3;if(distance(p,b.pos)<radius||distance(p,predicted)<radius)return d;}}return Infinity;}
for(let i=0;i<=2000;i++){const d=lap*i/2000;assert.ok(distance(laneAt(null,d),oldLane(d))<1e-8);}
let seed=142;const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
for(let i=0;i<250;i++){const a={progress:rand()*lap,speed:rand()*7,index:i%2?2:0};actors.length=0;for(let j=0;j<i%9;j++){const p=oldLane(rand()*lap);actors.push({vehicle:false,pos:[p[0]+rand()*20-10,p[1]+rand()*20-10],queue:j%2?[[rand()*100,rand()*100]]:[]});}assert.equal(crossingDistance(a),oldCross(a));}
console.log('Traffic optimization: 2001 lane positions and 250 crossing scenarios match original.');
