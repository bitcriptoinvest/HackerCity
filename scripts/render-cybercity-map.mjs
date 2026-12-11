// Localized artwork replacement only. Preserve exact scene dimensions and gameplay geometry.
import sharp from 'sharp';
import assert from 'node:assert/strict';
const input='assets/hacker-city-scene-hd.webp', output='dist/assets/cybercity-scene-hd.webp';
const {data,info}=await sharp(input).removeAlpha().raw().toBuffer({resolveWithObject:true});
const W=info.width,H=info.height;assert.equal(info.channels,3);
const outline=[[39.548,43.5185],[40.8898,35.5324],[42.3023,34.9537],[41.6667,39.0046],[43.5734,37.5],[44.1384,35.1852],[45.4096,34.838],[44.0678,43.75],[42.726,44.0972],[43.2203,40.0463],[41.3842,41.5509],[40.8898,43.9815]].map(([x,y])=>[x*W/100,y*H/100]);
const pad=Math.round(W*.0038),x0=Math.floor(W*.39)-pad,y0=Math.floor(H*.34)-pad,x1=Math.ceil(W*.46)+pad,y1=Math.ceil(H*.445)+pad,w=x1-x0,h=y1-y0;
function inside(x,y){let found=false;for(let i=0,j=outline.length-1;i<outline.length;j=i++){const a=outline[i],b=outline[j];if((a[1]>y)!=(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])found=!found;}return found;}
function dist(x,y){let d=Infinity;for(let i=0;i<outline.length;i++){const a=outline[i],b=outline[(i+1)%outline.length],dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy)));d=Math.min(d,Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy));}return d;}
const mask=new Uint8Array(w*h);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const ax=x+x0,ay=y+y0;if(inside(ax,ay)||dist(ax,ay)<pad)mask[y*w+x]=1;}
const filled=Buffer.from(data);
const dirs=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]];
const idx=(x,y)=>((y+y0)*W+x+x0)*3;
const outside=(x,y)=>x<0||y<0||x>=w||y>=h||!mask[y*w+x];
for(let y=0;y<h;y++)for(let x=0;x<w;x++){if(!mask[y*w+x])continue;let sums=[0,0,0],weights=0;for(const [dx,dy] of dirs){let d=1;while(!outside(x+dx*d,y+dy*d))d++;const j=idx(x+dx*d,y+dy*d),weight=(dy===0?2.6:1)/(d+3)**1.45;weights+=weight;for(let k=0;k<3;k++)sums[k]+=data[j+k]*weight;}const j=idx(x,y);for(let k=0;k<3;k++)filled[j+k]=Math.round(sums[k]/weights);}
const pos={"left":39.55,"top":33.9,"width":5.7,"height":10.2};
const cw=Math.round(W*pos.width/100),ch=Math.round(H*pos.height/100),left=Math.round(W*pos.left/100),top=Math.round(H*pos.top/100);
const art=await sharp('assets/cybercity-monument.webp').resize(cw,ch,{fit:'fill',kernel:'lanczos3'}).ensureAlpha().png().toBuffer();
// Bake the new signs into the artwork itself, not into the game's DOM.
// Design coordinates refer to the 2045 × 1248 view of the original scene.
const sx=W/2045,sy=H/1248;
const signSpecs=[
 {text:'CLÃ',x:216,y:216,width:77,height:22,slope:.02,baseline:17,font:19,textWidth:58,neon:'#c756ff',core:'#fff0ff',dark:[25,12,43]},
 {text:'CENTRAL TECNOLÓGICA',x:984,y:201,width:160,height:19,slope:.035,baseline:14,font:12,textWidth:154,neon:'#32e5ff',core:'#efffff',dark:[8,27,43]},
 {text:'TRADING',x:200,y:377,width:100,height:21,slope:.35,baseline:16,font:17,textWidth:94,neon:'#41f4b1',core:'#e3fff3',dark:[11,37,35]},
 {text:'AFILIADOS',x:1325,y:361,width:94,height:35,slope:.158,baseline:27,font:23,textWidth:90,neon:'#ee52ff',core:'#fff0ff',dark:[28,14,43]},
 {text:'EQUIPE',x:1736,y:507,width:171,height:46,slope:.214,baseline:34,font:31,textWidth:110,neon:'#32e5ff',core:'#d9ffff',dark:[9,28,42]}
];
function cleanSign(q){
 const l=Math.max(0,Math.floor((q.x-1)*sx)),r=Math.min(W-1,Math.ceil((q.x+q.width+1)*sx));
 const t=Math.max(0,Math.floor((q.y-1)*sy)),b=Math.min(H-1,Math.ceil((q.y+q.height+q.slope*q.width+1)*sy));
 for(let py=t;py<=b;py++)for(let px=l;px<=r;px++){
  const u=px/sx-q.x,v=py/sy-q.y-u*q.slope;
  if(u<0||u>q.width||v<0||v>q.height)continue;
  const fade=Math.min(1,u/2.5,(q.width-u)/2.5,v/2.5,(q.height-v)/2.5);
  const j=(py*W+px)*3;
  // Interpolate neighboring dark facade pixels and retain a faint metal texture.
  const sample=(du,dv)=>{
   const ax=Math.max(0,Math.min(W-1,Math.round((q.x+du)*sx)));
   const ay=Math.max(0,Math.min(H-1,Math.round((q.y+du*q.slope+dv)*sy)));
   const i=(ay*W+ax)*3;return [data[i],data[i+1],data[i+2]];
  };
  const a=sample(-2,v),z=sample(q.width+2,v);
  const k=u/q.width;
  for(let c=0;c<3;c++){
   const facade=Math.min(q.dark[c]+12,(1-k)*a[c]+k*z[c]);
   const grain=((px*17+py*31)%11-5)*.25;
   const shade=(facade*.53+q.dark[c]*.47+grain)*(1-.13*Math.cos(u/q.width*Math.PI*2));
   filled[j+c]=Math.round(filled[j+c]*(1-fade)+shade*fade);
  }
 }
}
for(const q of signSpecs)cleanSign(q);
// A short paved approach links the existing left-side sidewalk to the clan entrance.
const clanApproach=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+W+'" height="'+H+'" viewBox="0 0 2045 1248"><path d="M186 304 L207 300 L229 296" fill="none" stroke="#232a37" stroke-width="12" stroke-linecap="round"/><path d="M186 304 L207 300 L229 296" fill="none" stroke="#818899" stroke-width="8" stroke-linecap="round"/><path d="M186 304 L207 300 L229 296" fill="none" stroke="#b0b4b8" stroke-width="1" stroke-dasharray="5 5"/></svg>');
const signSvg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+W+'" height="'+H+'" viewBox="0 0 2045 1248"><defs><filter id="b" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="2.5"/></filter></defs>'+signSpecs.map(q=>{
 const open='<g transform="translate('+q.x+' '+q.y+') matrix(1 '+q.slope+' 0 1 0 0)"><text x="'+(q.width/2)+'" y="'+q.baseline+'" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-weight="bold" font-size="'+q.font+'" textLength="'+q.textWidth+'" lengthAdjust="spacingAndGlyphs"';
 return open+' fill="'+q.neon+'" stroke="'+q.neon+'" stroke-width="2" opacity=".8" filter="url(#b)">'+q.text+'</text><text x="'+(q.width/2)+'" y="'+q.baseline+'" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-weight="bold" font-size="'+q.font+'" textLength="'+q.textWidth+'" lengthAdjust="spacingAndGlyphs" fill="'+q.core+'" stroke="'+q.neon+'" stroke-width=".45">'+q.text+'</text></g>';
}).join('')+'</svg>');
await sharp(filled,{raw:{width:W,height:H,channels:3}}).composite([{input:art,left,top},{input:clanApproach,left:0,top:0},{input:signSvg,left:0,top:0}]).webp({quality:93,effort:4}).toFile(output);
const m=await sharp(output).metadata();assert.equal(m.width,W);assert.equal(m.height,H);console.log('CyberCity monument scene generated at '+W+'x'+H);
