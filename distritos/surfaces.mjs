import {streets,halfWidth} from './streets.mjs';

export const step=2,cols=837,rows=446;
const count=cols*rows;
export const surface=new Uint8Array(count);
export const ASPHALT=1,PAVEMENT=2,CROSSING=4;
export const cell=(x,y)=>Math.round(y/step)*cols+Math.round(x/step);
export const position=id=>[(id%cols)*step,Math.floor(id/cols)*step];
export const marks=[];
export const projection=.65;
export function measure(a,b){return Math.hypot(b[0]-a[0],(b[1]-a[1])/projection);}
export function sample(points,d){
 let index=1;
 for(;index<points.length-1;index++){const length=measure(points[index-1],points[index]);if(d<=length)break;d-=length;}
 const a=points[index-1],b=points[index],length=measure(a,b),t=Math.min(1,d/length);
 const dx=(b[0]-a[0])/length,dy=(b[1]-a[1])/projection/length;
 return {x:a[0]+dx*length*t,y:a[1]+dy*projection*length*t,dx,dy};
}
// A two-pixel raster stores the union of junctions before pavement is cut around it.
// A road extension therefore cannot accidentally leave a pedestrian strip through an intersection.
const extended=new Uint8Array(count);
function paintSegment(a,b,widthA,widthB,outer){
 const dx=b[0]-a[0],dy=(b[1]-a[1])/projection,length=dx*dx+dy*dy;
 if(!length)return;
 const max=Math.ceil(Math.max(widthA,widthB)+outer);
 for(let y=Math.max(98,Math.floor((Math.min(a[1],b[1])-max)/step)*step);y<=Math.min(886,Math.max(a[1],b[1])+max);y+=step){
  for(let x=Math.max(252,Math.floor((Math.min(a[0],b[0])-max)/step)*step);x<=Math.min(1668,Math.max(a[0],b[0])+max);x+=step){
   const rx=x-a[0],ry=(y-a[1])/projection,t=Math.max(0,Math.min(1,(rx*dx+ry*dy)/length));
   const width=widthA+(widthB-widthA)*t,dist=(rx-dx*t)**2+(ry-dy*t)**2,id=cell(x,y);
   if(dist<=width*width)surface[id]|=ASPHALT;
   if(dist<=(width+outer)**2)extended[id]=1;
  }
 }
}
for(const {points} of streets){
 for(let i=1;i<points.length;i++)paintSegment(points[i-1],points[i],halfWidth(points[i-1][1]),halfWidth(points[i][1]),6);
}
// Tapered boulevards and the square are much wider than ordinary two-lane streets.
// Fill their surveyed curb outlines before deriving the two pedestrian banks.
const plazas=[
 [[546,703],[555,676],[563,645],[571,604],[577,596],[648,596],[654,611],[665,663],[676,697],[687,705],[727,726],[712,747],[727,789],[480,789],[492,753],[474,739],[497,721]],
 [[545,307],[555,279],[569,244],[586,203],[597,169],[602,143],[606,109],[650,109],[657,148],[668,175],[678,205],[683,235],[674,239],[603,238],[592,246],[583,275],[570,311]],
 [[496,444],[531,446],[565,449],[608,449],[648,446],[697,435],[723,427],[707,443],[693,453],[688,472],[696,500],[700,518],[681,513],[669,501],[650,498],[568,498],[550,510],[510,520],[518,495],[521,479],[517,468],[507,456]]
];
for(const polygon of plazas){
 const pts=polygon.map(([x,y])=>[x+252,y+98]);
 for(let i=0;i<pts.length;i++)paintSegment(pts[i],pts[(i+1)%pts.length],0,0,6);
 const ys=pts.map(p=>p[1]);
 for(let y=Math.ceil(Math.min(...ys)/step)*step;y<=Math.max(...ys);y+=step){
  const xs=[];for(let i=0;i<pts.length;i++){const [x1,y1]=pts[i],[x2,y2]=pts[(i+1)%pts.length];
   if((y1>y)!==(y2>y))xs.push(x1+(y-y1)*(x2-x1)/(y2-y1));}
  xs.sort((a,b)=>a-b);for(let i=1;i<xs.length;i+=2)for(let x=Math.ceil(xs[i-1]/step)*step;x<=xs[i];x+=step)surface[cell(x,y)]|=ASPHALT;
 }
}
for(let id=0;id<count;id++)if(extended[id]&&!surface[id])surface[id]=PAVEMENT;
// Walk from one pavement to the opposite pavement, accounting for wider junctions.
// Crossings already painted into the panorama. Keep the original artwork and join the curb ends.
const existingCrossings=[
 [[548,701],[562,707],[671,707],[683,700]], [[244,674],[307,677]],
 [[905,679],[989,677]],[[504,512],[517,519],[552,519],[562,511]],
 [[669,513],[682,519],[695,519],[705,516]],[[130,486],[204,490]],
 [[348,381],[410,382]],[[726,384],[785,383]],[[550,273],[597,277]],
 [[602,165],[663,167]],[[140,488],[201,488]],[[1007,500],[1060,506]],
 [[1198,216],[1232,224]],[[296,215],[330,222]]
];
for(const poly of existingCrossings){
 for(let i=1;i<poly.length;i++){
  const [x,y]=poly[i-1],[u,v]=poly[i],n=Math.ceil(Math.hypot(u-x,v-y));
  for(let j=0;j<=n;j++){const t=j/n;for(let dx=-2;dx<=2;dx++)for(let dy=-2;dy<=2;dy++){
   const id=cell(252+x+(u-x)*t+dx,98+y+(v-y)*t+dy);
   if(surface[id]&ASPHALT)surface[id]|=CROSSING;
   else surface[id]|=PAVEMENT;
  }}
 }
}
// Waterfront promenades and pedestrian approaches have no drivable lane.
const promenades=[
 [[275,676],[248,676],[216,673],[174,666],[131,657],[96,651],[54,639],[16,629],[3,623]],
 [[962,681],[1009,676],[1052,669],[1109,657],[1164,640],[1196,625],[1213,611],[1218,599]],
 [[1034,502],[1050,525],[1074,523],[1102,519],[1147,516],[1180,511],[1210,505]],
 [[635,126],[626,140],[617,157]],[[615,618],[614,606]],
 [[1174,253],[1158,265],[1140,272]]
];
for(const trail of promenades){
 for(let i=1;i<trail.length;i++){const [ax,ay]=trail[i-1],[bx,by]=trail[i],d=Math.hypot(bx-ax,by-ay);
  for(let j=0;j<=Math.ceil(d);j++){const t=j/Math.ceil(d),x=ax+(bx-ax)*t+252,y=ay+(by-ay)*t+98;
   for(let dx=-3;dx<=3;dx++)for(let dy=-2;dy<=2;dy++){const id=cell(x+dx,y+dy);if(!(surface[id]&ASPHALT))surface[id]|=PAVEMENT;}
  }
 }
}
function crossingCandidate(p){
 const nx=-p.dy,ny=p.dx*projection;
 function bank(sign){for(let d=1;d<=110;d++){const x=p.x+nx*d*sign,y=p.y+ny*d*sign;if(surface[cell(x,y)]===PAVEMENT)return [x,y];}return null;}
 const a=bank(-1),b=bank(1);if(!a||!b)return;
 return {p,a,b,len:measure(a,b),nx,ny};
}
function paintCrossing({p,a,b,len,nx,ny}){
 for(let d=-2;d<=len+2;d+=.7)for(let w=-2.4;w<=2.4;w+=.7){
  const id=cell(a[0]+nx*d+p.dx*w,a[1]+ny*d+p.dy*projection*w);
  if(surface[id]&ASPHALT)surface[id]|=CROSSING;
 }
 marks.push({a,b,dx:p.dx,dy:p.dy});
}
const candidates=[];
for(const {points} of streets){
 const length=points.slice(1).reduce((sum,p,i)=>sum+measure(points[i],p),0);
 const n=Math.max(1,Math.ceil(length/110));for(let i=0;i<n;i++){const c=crossingCandidate(sample(points,(i+.5)*length/n));if(c)candidates.push(c);}
}
export const isWalkable=id=>Boolean(surface[id]&(PAVEMENT|CROSSING));


// Prefer the original zebra crossings. Add a crossing only to connect separate pavements.
// Short crossings avoid diagonal stripes across plazas and overlapping zebra markings.
const groups=new Int32Array(count).fill(-1);
function group(id){let root=id;while(groups[root]!==root)root=groups[root];while(root!==id){const next=groups[id];groups[id]=root;id=next;}return root;}
function join(a,b){if(groups[a]>=0&&groups[b]>=0)groups[group(a)]=group(b);}
for(let id=0;id<count;id++)if(surface[id]&(PAVEMENT|CROSSING)){groups[id]=id;join(id,id-1);join(id,id-cols);}
for(const candidate of candidates.sort((a,b)=>a.len-b.len)){
 const a=cell(...candidate.a),b=cell(...candidate.b);
 if(group(a)===group(b))continue;
 paintCrossing(candidate);join(a,b);
}

// Discard sub-pixel islands at sharp junctions. Every selectable destination belongs to one component.
const seen=new Uint8Array(count),queue=[];
const home=cell(827,542);
let start=home;while(start<count&&!isWalkable(start))start++;
if(start===count)throw Error('Missing plaza pavement');
queue.push(start);seen[start]=1;
for(let i=0;i<queue.length;i++){const id=queue[i];for(const k of [id-1,id+1,id-cols,id+cols]){
 if(!seen[k]&&isWalkable(k)){seen[k]=1;queue.push(k);}
}}
for(let id=0;id<count;id++)if(!seen[id])surface[id]&=ASPHALT;
