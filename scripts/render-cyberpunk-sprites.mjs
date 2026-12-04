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
 // Find the head and shoulder anchors independently in each original pose.
 const span=(lo,hi)=>{let l=w,r=-1;for(let y=Math.max(0,lo);y<=Math.min(h-1,hi);y++)for(let x=0;x<w;x++)if(data[(y*w+x)*4+3]>64){l=Math.min(l,x);r=Math.max(r,x);}return r>=l?[l,r]:[x0,x1];};
 const height=y1-y0,headBottom=y0+Math.round(height*.155),[hl,hr]=span(y0,headBottom),[tl,tr]=span(y0+Math.round(height*.21),y0+Math.round(height*.34));
 const tc=(tl+tr)/2,tw=Math.max(3,(tr-tl)/2);
 // Eleven small two-pixel garment panels, arranged on the existing torso.
 // Select opaque source pixels once per pose. Each pattern is stable per ID,
 // including when a helmet or armour obscures the other design layers.
 const available=[];
 for(let y=y0+Math.round(height*.24);y<=y0+Math.round(height*.47);y++)for(let x=Math.max(0,Math.floor(tc-tw*.85));x<=Math.min(w-1,Math.ceil(tc+tw*.85));x++){
  const p=y*w+x;if(data[p*4+3]>190)available.push({x,y,p});
 }
 assert.ok(available.length>=22,'Insufficient opaque garment area');
 const used=new Set(),panels=[];
 for(let bit=0;bit<11;bit++){
  const tx=tc+((bit%3)-1)*tw*.55,ty=y0+height*(.26+Math.floor(bit/3)*.06);
  const cells=available.filter(c=>!used.has(c.p)).sort((a,b)=>(a.x-tx)**2+(a.y-ty)**2-((b.x-tx)**2+(b.y-ty)**2)||a.p-b.p).slice(0,2);
  assert.equal(cells.length,2);cells.forEach(c=>used.add(c.p));panels.push(cells.map(c=>c.p));
 }
 return {data,w,h,x0,x1,y0,y1,hl,hr,headBottom,tc,tw,panels};
}))));
const cloth=[[36,65,84],[77,39,65],[68,76,45],[104,63,38],[42,78,77],[76,76,92],[38,45,95],[90,44,40],[91,89,80],[45,82,54]];
const hair=[[28,21,24],[89,51,29],[148,112,65],[55,42,90],[112,44,52],[41,98,107],[161,155,148],[40,52,68],[114,84,53],[88,37,105]];
const skin=[[207,153,119],[172,115,82],[134,85,58],[229,184,147],[108,68,46],[194,140,105],[151,102,79],[218,166,135],[119,79,61],[180,124,91]];
const trims=[[52,195,239],[224,100,188],[230,179,65],[90,210,137]];
const clamp=x=>Math.max(0,Math.min(255,Math.round(x)));

// Modular painted geometry. These masks are anchored to the ORIGINAL head/torso in
// each frame, never to the full walking bounding box (which changes with the feet).
// All shapes stay within the original alpha silhouette. Original light/shadow is
// retained under each piece; no resampling, altered feet, frame order or movement.
const steel=[83,99,116],dark=[23,29,39],black=[16,22,29],silver=[176,190,199];
const hairShapes=[
 (u,v)=>v<.10, // shaved / very short
 (u,v)=>v<.34-.18*u||u<.18&&v<.48, // undercut
 (u,v)=>v<.27||u<.28&&v<.86&&Math.sin(v*34+u*18)>.0, // braids
 (u,v)=>v<.30||u<.38&&v<.98, // long
 (u,v)=>v<.22, // military
 (u,v)=>v<.13+.25*Math.max(0,1-Math.abs(u-.49)*4), // mohawk
 (u,v)=>v<.25+.08*Math.sin(u*19), // wavy
 (u,v)=>v<.30||u<.43&&v<.85&&Math.cos(u*33+v*17)>.1, // locks
 (u,v)=>v<.40-.30*u, // asymmetric
 (u,v)=>v<.22||((u-.17)/.20)**2+((v-.24)/.28)**2<1 // bun
];
const between=(n,a,b)=>n>=a&&n<=b;
function modularPixel(base,design,x,y){
 const v=(y-base.y0)/(base.y1-base.y0);
 const u=(x-base.hl)/Math.max(1,base.hr-base.hl);
 const q=(y-base.y0)/Math.max(1,base.headBottom-base.y0);
 const t=(x-base.tc)/base.tw,at=Math.abs(t),outfit=design.outfit,acc=design.accessory,imp=design.implant;
 const color=cloth[outfit%10],trim=trims[design.accent],f=design.face,skinTone=skin[design.personal],hairTone=hair[design.personal];
 const piece=(rgb,strength,shape)=>({rgb,strength,shape});
 if(between(q,0,1.10)&&between(u,-.12,1.12)){
  // Profile skin and hair shapes are drawn only on the existing head.
  let p=hairShapes[design.hair](u,q)?piece(hairTone,.82,1):null;
  if(!p&&u>.27&&q>.14&&q<.96)p=piece(skinTone,.52,2);
  // 12 face treatments: cheek panels, brow, stubble, scars and cybernetic markings.
  if(u>.48&&between(q,.38,.96)){
   if(f%4===0&&q>.74&&u<.91)p=piece(hairTone,.73,3);
   if(f%4===1&&Math.abs(q-(.43+.32*u))<.075)p=piece([139,76,67],.68,4);
   if(f%4===2&&q>.61&&q<.72&&u<.77)p=piece(silver,.69,5);
   if(f%4===3&&q>.39&&q<.50)p=piece(dark,.64,6);
   if(f>=4&&f<8&&q>.82&&u>.72)p=piece(black,.65,7);
   if(f>=8&&q>.49&&q<.65&&u<.70)p=piece(trim,.70,8);
  }
  // 12 explicit accessory geometries, including empty.
  if(acc===1&&between(q,.35,.48)&&u>.40)p=piece(dark,.91,10);
  if(acc===2&&between(q,.30,.56)&&u>.26)p=piece(q<.38?silver:trim,.89,11);
  if(acc===3&&between(q,.58,.94)&&u>.51)p=piece(q>.84?steel:dark,.90,12);
  if(acc===4&&between(q,.46,.99)&&u>.37)p=piece(q<.55?steel:black,.89,13);
  if(acc===5&&((u-.31)/.17)**2+((q-.49)/.20)**2<1)p=piece(steel,.91,14);
  if(acc===6&&between(q,.23,.35))p=piece(trim,.86,15);
  if(acc===7&&(q<.32||u<.29&&q<.85))p=piece(q<.12?silver:steel,.91,16);
  if(acc===8&&(q<.90||u<.40))p=piece(between(q,.35,.55)&&u>.40?trim:dark,.90,17);
  if(acc===9&&((u-.79)/.18)**2+((q-.44)/.15)**2<1)p=piece(trim,.90,18);
  if(acc===10&&q>.73&&u>.37)p=piece(q<.83?silver:steel,.88,19);
  if(acc===11&&((u-.32)/.21)**2+((q-.43)/.28)**2<1)p=piece(Math.abs(u-.32)<.06?trim:dark,.91,20);
  if(imp===0&&between(q,.36,.44)&&u>.68)p=piece(trim,.94,21);
  if(imp===2&&u<.44&&between(q,.52,.67))p=piece(silver,.82,22);
  if(imp===3&&between(q,.43,.50)&&u>.75)p=piece([207,244,249],.94,23);
  if(imp===5&&between(u,.19,.33)&&between(q,.37,.57))p=piece(trim,.87,24);
  if(p)return p;
 }
 // 20 upper garment cuts use distinct collars, lapels, plates, seams, belts,
 // patches and layers; pants and shoes still use the original walking pose.
 if(v>=.155&&v<=.54&&at<1.38){
  const z=(v-.155)/.385;
  let p=null;
  switch(outfit){
   case 0: if(z<.20||Math.abs(t-.34)<.10||between(z,.63,.77)&&at>.47)p=piece(steel,.72,30);break;
   case 1: if(z<.25&&at>.30||Math.abs(t+.10+z*.37)<.15)p=piece(dark,.82,31);break;
   case 2: if(between(z,.17,.77)&&at<.81)p=piece(Math.floor(z*5)%2?steel:dark,.78,32);break;
   case 3: if(z<.16||between(z,.42,.56)&&at<.55)p=piece(trim,.71,33);break;
   case 4: if(z<.29&&at>.43||between(z,.29,.67)&&at<.70)p=piece(Math.floor(z*8)%2?steel:silver,.76,34);break;
   case 5: if(Math.abs(t)<.11||between(z,.82,.93))p=piece(trim,.82,35);break;
   case 6: if(z<.22||Math.abs(t+z*.56-.31)<.11)p=piece(silver,.71,36);break;
   case 7: if(between(z,.32,.54)&&t<-.12||between(z,.68,.85)&&t>.15)p=piece(dark,.89,37);break;
   case 8: if(at>.58&&z<.80||between(z,.42,.50))p=piece(steel,.90,38);break;
   case 9: if(Math.abs(t-.28)<.13||Math.abs(t+.32)<.12||z<.14)p=piece(trim,.85,39);break;
   case 10:if(z<.44&&Math.abs(at-(.85-z*1.6))<.18)p=piece(silver,.76,40);break;
   case 11:if(between(z,.22,.74)&&at<.88&&Math.floor(z*12)%2===0)p=piece(dark,.86,41);break;
   case 12:if(z<.26||Math.abs(t-.25)<.08)p=piece(black,.88,42);break;
   case 13:if(between(z,.34,.49)&&at>.33||between(z,.78,.95))p=piece(steel,.86,43);break;
   case 14:if(between(z,.10,.82)&&at<.85)p=piece(Math.floor(z*11)%2===0?silver:steel,.83,44);break;
   case 15:if(z<.17||between(z,.48,.60)&&at>.38)p=piece(trim,.78,45);break;
   case 16:if(z<.32&&at>.20||Math.abs(t-.18)<.075)p=piece(dark,.86,46);break;
   case 17:if(Math.abs(t+.40)<.11||between(z,.57,.72)&&t>.05)p=piece(trim,.78,47);break;
   case 18:if(between(z,.18,.60)&&at<.78)p=piece(at<.14?trim:steel,.87,48);break;
   case 19:if(between(z,.24,.35)||between(z,.44,.55)||between(z,.65,.76))p=piece(trim,.81,49);break;
  }
  if(imp===4&&between(z,.27,.54)&&at<.32)p=piece(z<.35?trim:steel,.92,50);
  if(p)return p;
 }
 // Mechanical forearms and hand plates remain on original visible arm/hand pixels.
 if((imp===1||imp===6)&&between(v,.31,.60)&&at>.65){
  if(imp===1||v>.48)return piece(Math.floor(v*30)%2?steel:dark,.83,51+imp);
 }
 if(between(v,.53,.88)&&at<1.55&&outfit%4===0&&Math.abs(t+.40)<.15)return piece(trim,.73,60);
 return null;
}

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
   color=cloth[outfit%10];strength=.72;
   // Panels, seams, belts and small printed patches follow body-relative regions.
   // Preserve the original texture; vary the cut/pattern inside its silhouette.
   const band=outfit%5,detail=(band===0&&yy>.44&&yy<.49)||(band===1&&yy>.28&&yy<.34&&xx>.47)||(band===2&&yy>.21&&yy<.38&&xx<.45)||(band===3&&yy>.56&&yy<.66&&xx>.5)||(band===4&&yy>.16&&yy<.23);
   if(detail&&v>26&&v<200){color=trims[accent];strength=.62;}
  }else{color=cloth[outfit%10];strength=.44;}
  const layer=modularPixel(base,design,x,y);if(layer){color=layer.rgb;strength=layer.strength;}
  const lum=.2126*color[0]+.7152*color[1]+.0722*color[2];
  const gain=.52+.48*Math.min(1,v/100);
  for(let k=0;k<3;k++)out[p+k]=clamp(data[p+k]*(1-strength)+(v+(color[k]-lum)*gain)*strength);
 }
 for(let p=3;p<out.length;p+=4)assert.equal(out[p],data[p],'Original alpha silhouette changed');
 return out;
}
function garmentPattern(base,raw,shape,number){
 assert.ok(Number.isInteger(number)&&number>=0&&number<1200);
 for(let bit=0;bit<11;bit++){
  const on=(number>>>bit)&1;
  for(const p of base.panels[bit]){
   // Two subtle contrasting materials, deliberately independent of the
   // overlaid accessory colours so identical results cannot slip through.
   const rgb=on?[116,135,150]:[32,44,55];
   for(let k=0;k<3;k++)raw[p*4+k]=rgb[k];
   shape[p]=on?71:70;
   assert.equal(raw[p*4+3],base.data[p*4+3]);
  }
 }
}
const unique=new Map(),structure=new Set(),unpatternedStructure=new Set(),pieceCounts=new Map();let frames=0;
async function generate(i){
 const profile=catalogue.characters[i],design=profile.appearance.visual,model=design.model;
 const signature=createHash('sha256'),shapeHash=createHash('sha256'),plainHash=createHash('sha256');
 for(let frame=0;frame<8;frame++){
  const base=bases[model][frame],raw=recolor(base,design);
  const shape=Buffer.alloc(base.w*base.h);for(let y=0;y<base.h;y++)for(let x=0;x<base.w;x++){const i=y*base.w+x;if(base.data[i*4+3]>32){const layer=modularPixel(base,design,x,y);if(layer){shape[i]=layer.shape;pieceCounts.set(layer.shape,(pieceCounts.get(layer.shape)||0)+1);}}}plainHash.update(shape);garmentPattern(base,raw,shape,i);signature.update(raw);shapeHash.update(shape);
  await sharp(raw,{raw:{width:base.w,height:base.h,channels:4}}).png({compressionLevel:5}).toFile(dir+'/'+profile.id+'-'+frame+'.png');
  frames++;
 }
 const key=signature.digest('hex');assert.ok(!unique.has(key),'Duplicate visual '+profile.id+' and '+unique.get(key));unique.set(key,profile.id);structure.add(shapeHash.digest('hex'));unpatternedStructure.add(plainHash.digest('hex'));
}
let next=0;
await Promise.all(Array.from({length:8},async()=>{while(next<1200){const i=next++;await generate(i);}}));
assert.equal(unique.size,1200);assert.equal(frames,9600);
assert.equal(structure.size,1200,'Distinct modular garment patterns required');assert.ok(pieceCounts.size>=35,'Missing modular layers');
console.log('CyberCity modular sprites: 1200 unique visual sets, 9600 frames; '+structure.size+' distinct geometric mask sets; '+pieceCounts.size+' rendered piece types; '+unpatternedStructure.size+' distinct geometric mask sets before garment patterns; identical source dimensions and alpha masks verified.');
