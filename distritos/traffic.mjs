import {streets,halfWidth} from './streets.mjs';
import {measure,projection,sample,cell,surface,CROSSING} from './surfaces.mjs';

const exits=new Map();
for(const street of streets){
 for(const [from,to,points] of [[street.a,street.b,street.points],[street.b,street.a,[...street.points].reverse()]]){
  if(!exits.has(from))exits.set(from,[]);
  exits.get(from).push({from,to,points,id:street.id});
 }
}
// Each street contributes two directed lanes. An Euler circuit visits both of them before repeating.
const pending=new Map([...exits].map(([id,edges])=>[id,[...edges]]));
const stack=[{to:'south'}],tour=[];
while(stack.length){
 const incoming=stack.at(-1),options=pending.get(incoming.to);
 if(!options.length){const done=stack.pop();if(done.from)tour.push(done);continue;}
 const next=options.findIndex(e=>e.to!==incoming.from);
 stack.push(options.splice(next<0?0:next,1)[0]);
}
tour.reverse();
if(tour.length!==streets.length*2)throw Error('Disconnected traffic circuit');
const samples=[];
function append(x,y,street){const prev=samples.at(-1),s=prev?prev.s+measure([prev.x,prev.y],[x,y]):0;
 if(!prev||s-prev.s>.01)samples.push({x,y,s,street});}
for(const edge of tour){
 const ps=edge.points,length=ps.slice(1).reduce((acc,p,i)=>acc+measure(ps[i],p),0),steps=Math.ceil(length/2);
 for(let i=0;i<=steps;i++){
  const s=length*i/steps,p=sample(ps,s);
  const a=sample(ps,Math.max(0,s-5)),b=sample(ps,Math.min(length,s+5)),distance=measure([a.x,a.y],[b.x,b.y])||1;
  const width=halfWidth(p.y);
  // Bring the turn inside the end cap where a street ends in a U-turn.
  const entry=exits.get(edge.from).length===1?Math.min(1,s/width):1;
  const exit=exits.get(edge.to).length===1?Math.min(1,(length-s)/width):1;
  const offset=width*.32*Math.min(entry,exit);
  const x=p.x-(b.y-a.y)/projection/distance*offset,y=p.y+(b.x-a.x)/distance*offset*projection;
  append(x,y,edge.id);
 }
}
append(samples[0].x,samples[0].y,samples[0].street);
export const circuitLength=samples.at(-1).s;
export function laneAt(s){
 s=((s%circuitLength)+circuitLength)%circuitLength;
 let lo=0,hi=samples.length-1;
 while(lo+1<hi){const mid=(lo+hi)>>1;if(samples[mid].s>s)hi=mid;else lo=mid;}
 const a=samples[lo],b=samples[hi],t=(s-a.s)/(b.s-a.s);
 return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,street:a.street};
}
export function newTraffic(){return [0,.337,.681].map((f,i)=>({s:f*circuitLength,speed:0,type:i?'bike':'car'}));}
export function clearance(s,people,vehicles=[]){
 for(let ahead=0;ahead<=32;ahead+=2){
  const p=laneAt(s+ahead),radius=halfWidth(p.y)*.56;
  for(const h of people){
   // Near the kerb, reserve the crossing as soon as a pedestrian steps towards it.
   const onCrossing=surface[cell(h.x,h.y)]&CROSSING,approaching=h.next&&Boolean(surface[cell(...h.next)]&CROSSING);
   const dist=measure([p.x,p.y],[h.x,h.y]);
   if(dist<radius+1||(onCrossing||approaching)&&dist<radius+5)return Math.max(0,ahead-radius*.9);
  }
 }
 let gap=Infinity;for(const other of vehicles){const d=(other.s-s+circuitLength)%circuitLength;if(d>0&&d<40)gap=Math.min(gap,Math.max(0,d-16));}
 return gap;
}
export function updateVehicle(a,dt,people,vehicles){
 const gap=clearance(a.s,people,vehicles),target=Math.min(30,Math.sqrt(2*48*gap));
 a.speed+=Math.max(-65*dt,Math.min(18*dt,target-a.speed));
 a.s=(a.s+Math.min(gap,a.speed*dt))%circuitLength;
 const p=laneAt(a.s),next=laneAt(a.s+3);
 const angle=Math.atan2((next.y-p.y)/projection,next.x-p.x);
 return {...p,face:(Math.round(angle*16/Math.PI)+32)%32};
}
