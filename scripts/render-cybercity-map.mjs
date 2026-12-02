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
await sharp(filled,{raw:{width:W,height:H,channels:3}}).composite([{input:art,left,top}]).webp({quality:93,effort:4}).toFile(output);
const m=await sharp(output).metadata();assert.equal(m.width,W);assert.equal(m.height,H);console.log('CyberCity monument scene generated at '+W+'x'+H);
