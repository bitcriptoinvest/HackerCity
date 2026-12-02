// Rasterize premium-inspired meshes offline into directional transparent PNGs.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {deflateSync} from 'node:zlib';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const env=vm.createContext({window:{}});
vm.runInContext(readFileSync('vehicles-3d.js','utf8'),env);
const {frame}=env.window.HC_VEHICLES;
const crcTable=Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function chunk(type,data){const name=Buffer.from(type),out=Buffer.alloc(data.length+12);out.writeUInt32BE(data.length);name.copy(out,4);data.copy(out,8);let c=0xffffffff;for(const b of out.subarray(4,8+data.length))c=crcTable[(c^b)&255]^(c>>>8);out.writeUInt32BE((c^0xffffffff)>>>0,8+data.length);return out;}
function png(w,h,rgba){const header=Buffer.alloc(13);header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=6;const raw=Buffer.alloc(h*(w*4+1));for(let y=0;y<h;y++)rgba.copy(raw,y*(w*4+1)+1,y*w*4,(y+1)*w*4);return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(raw,{level:6})),chunk('IEND',Buffer.alloc(0))]);}
const dir='dist/assets/sprites';mkdirSync(dir,{recursive:true});
for(const bike of [true,false])for(let angle=0;angle<32;angle++){
 const f=frame(bike,0,angle),q=2,w=f.width*q,h=f.height*q,rgba=Buffer.alloc(w*h*4);
 // Paint a subtle contact shadow at the established road anchor.
 const a=angle*Math.PI/16,rot=Math.atan2(Math.sin(a)*.65,Math.cos(a)),c=Math.cos(rot),s=Math.sin(rot);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const dx=x/q-f.width/2,dy=y/q-148,u=(dx*c+dy*s)/(bike?76:118),v=(-dx*s+dy*c)/(bike?14:22),r=u*u+v*v;
  if(r<1){const j=(y*w+x)*4;rgba[j]=3;rgba[j+1]=7;rgba[j+2]=17;rgba[j+3]=Math.round(100*(1-r)**2);}
 }
 for(const face of f.projected){
  const poly=face.p.map(([x,y])=>[x*q,y*q]),ys=poly.map(p=>p[1]),y0=Math.max(0,Math.ceil(Math.min(...ys)-.5)),y1=Math.min(h-1,Math.floor(Math.max(...ys)-.5));
  for(let y=y0;y<=y1;y++){const scan=y+.5,xs=[];for(let i=0;i<poly.length;i++){const [ax,ay]=poly[i],[bx,by]=poly[(i+1)%poly.length];if((ay<=scan&&by>scan)||(by<=scan&&ay>scan))xs.push(ax+(bx-ax)*(scan-ay)/(by-ay));}xs.sort((a,b)=>a-b);
   for(let i=0;i+1<xs.length;i+=2){const lo=Math.max(0,Math.ceil(xs[i]-.5)),hi=Math.min(w-1,Math.floor(xs[i+1]-.5));for(let x=lo;x<=hi;x++){const j=(y*w+x)*4;rgba[j]=face.c[0];rgba[j+1]=face.c[1];rgba[j+2]=face.c[2];rgba[j+3]=255;}}
  }
 }
 assert.ok(rgba.some((v,i)=>i%4===3&&v===255),'Empty vehicle frame');
 writeFileSync(dir+'/premium-'+(bike?'bike':'car')+'-'+angle+'.png',png(w,h,rgba));
}
console.log('Premium traffic: 64 directional transparent PNG frames generated.');
