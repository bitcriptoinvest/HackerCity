import sharp from 'sharp';
import assert from 'node:assert/strict';
import { mkdir,readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
await mkdir('dist/assets/sprites',{recursive:true});
// Four approved full-body models, four source poses each. Keep existing 8-phase movement API.
const sequence=[0,1,2,3,0,1,2,3];
for(let skin=0;skin<4;skin++){
 const path='assets/sprites/cc-sprite-row'+skin+'.webp',row=await readFile(path),metadata=await sharp(row).metadata();
 assert.equal(metadata.width,112);assert.equal(metadata.height,56);assert.ok(metadata.hasAlpha);
 const hashes=new Set();
 for(let frame=0;frame<8;frame++){
  const out=await sharp(row).extract({left:28*sequence[frame],top:0,width:28,height:56}).png().toBuffer();
  const info=await sharp(out).metadata();assert.ok(info.hasAlpha);assert.equal(info.width,28);assert.equal(info.height,56);
  hashes.add(createHash('sha256').update(out).digest('hex'));
  await sharp(out).toFile('dist/assets/sprites/cc-walk'+skin+'-'+frame+'.png');
 }
 assert.equal(hashes.size,4);
}
console.log('CyberPunk sprites: 4 approved models, 16 distinct poses, 32 frame files verified.');

 
// Production variants use the exact legacy walking artwork, not the low-resolution
// catalogue rows. Never move a pixel, resample, change alpha, or alter frame order.
await import('../cyberpunks.js');
const catalogue=globalThis.CCCharacterCatalog;
const dir='dist/assets/sprites/characters';
await mkdir(dir,{recursive:true});
const bases=await Promise.all(Array.from({length:3},(_,base)=>Promise.all(Array.from({length:8},async(_,frame)=>{
 const {data,info}=await sharp('assets/sprites/walk'+base+'-'+frame+'.png').ensureAlpha().raw().toBuffer({resolveWithObject:true});
 const {width:w,height:h}=info;let x0=w,y0=h,x1=0,y1=0;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(data[(y*w+x)*4+3]>32){x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);}
 assert.ok(x1>x0&&y1>y0);
 return {data,w,h,x0,x1,y0,y1};
}))));
const cloth=[[36,65,84],[77,39,65],[68,76,45],[104,63,38],[42,78,77],[76,76,92],[38,45,95],[90,44,40],[91,89,80],[45,82,54]];
const hair=[[28,21,24],[89,51,29],[148,112,65],[55,42,90],[112,44,52],[41,98,107],[161,155,148],[40,52,68],[114,84,53],[88,37,105]];
const skin=[[207,153,119],[172,115,82],[134,85,58],[229,184,147],[108,68,46],[194,140,105],[151,102,79],[218,166,135],[119,79,61],[180,124,91]];
const trims=[[52,195,239],[224,100,188],[230,179,65],[90,210,137]];
const clamp=x=>Math.max(0,Math.min(255,Math.round(x)));
function recolor(base,design){
 const {data,w,h,x0,x1,y0,y1}=base,out=Buffer.from(data);
 const {outfit,personal,accent}=design;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const p=(y*w+x)*4,a=data[p+3];if(!a)continue;
  const r=data[p],g=data[p+1],b=data[p+2],v=.2126*r+.7152*g+.0722*b;
  const yy=(y-y0)/(y1-y0),xx=(x-x0)/(x1-x0);
  const warm=r>g*1.12&&g>b*.94&&r-b>18&&v>45;
  const face=warm&&(yy<.23||(yy>.29&&yy<.64));
  let color,strength=.65;
  if(face){color=skin[personal];strength=.64;}
  else if(yy<.15){color=hair[personal];strength=.73;}
  else if(Math.max(r,g,b)-Math.min(r,g,b)>28&&v>45&&!warm){color=trims[accent];strength=.78;}
  else if(yy>.15&&yy<.94){
   color=cloth[outfit];strength=.72;
   // Panels, seams, belts and small printed patches follow body-relative regions.
   // Preserve the original texture; vary the cut/pattern inside its silhouette.
   const band=outfit%5,detail=(band===0&&yy>.44&&yy<.49)||(band===1&&yy>.28&&yy<.34&&xx>.47)||(band===2&&yy>.21&&yy<.38&&xx<.45)||(band===3&&yy>.56&&yy<.66&&xx>.5)||(band===4&&yy>.16&&yy<.23);
   if(detail&&v>26&&v<200){color=trims[accent];strength=.62;}
  }else{color=cloth[outfit];strength=.44;}
  const lum=.2126*color[0]+.7152*color[1]+.0722*color[2];
  const gain=.52+.48*Math.min(1,v/100);
  for(let k=0;k<3;k++)out[p+k]=clamp(data[p+k]*(1-strength)+(v+(color[k]-lum)*gain)*strength);
 }
 for(let p=3;p<out.length;p+=4)assert.equal(out[p],data[p],'Original alpha silhouette changed');
 return out;
}
const unique=new Set();let frames=0;
async function generate(i){
 const profile=catalogue.characters[i],variant=(i*997+137)%1200;
 const model=variant%3,outfit=Math.floor(variant/3)%10,personal=Math.floor(variant/30)%10,accent=Math.floor(variant/300)%4;
 const signature=createHash('sha256');
 for(let frame=0;frame<8;frame++){
  const base=bases[model][frame],raw=recolor(base,{outfit,personal,accent});
  signature.update(raw);
  await sharp(raw,{raw:{width:base.w,height:base.h,channels:4}}).png({compressionLevel:5}).toFile(dir+'/'+profile.id+'-'+frame+'.png');
  frames++;
 }
 const key=signature.digest('hex');assert.ok(!unique.has(key),'Duplicate visual '+profile.id);unique.add(key);
}
let next=0;
await Promise.all(Array.from({length:8},async()=>{while(next<1200){const i=next++;await generate(i);}}));
assert.equal(unique.size,1200);assert.equal(frames,9600);
console.log('CyberCity original walk sprites: 1200 unique visual sets, 9600 frames; identical source dimensions and alpha masks verified.');
