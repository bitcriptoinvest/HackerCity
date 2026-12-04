// FSRCNN 3× reconstruction, tiled at 355 × 316 world units. Only visible detail is decoded.
import {bounds} from './world.mjs';
import {marks,projection} from './surfaces.mjs';
export function zoomLimit(w,h,dpr){
 const fit=Math.max(w/1418,h/790);
 return Math.max(1,Math.min(2.8,3/(fit*dpr)));
}
export function prepareBackdrop(canvas){
 const ctx=canvas.getContext('2d',{alpha:false}),overview=new Image(),tiles=new Map();
 let dirty=true,signature='',previous=null;
 const repaint=()=>{dirty=true;if(previous)paint(...previous);};
 overview.onload=repaint;overview.src='metropole.webp';
 function paint(w,h,dpr,scale,camera){
  const left=Math.round(((bounds.left-camera[0])*scale+w/2)*dpr),top=Math.round(((bounds.top-camera[1])*scale+h/2)*dpr);
  const key=[w,h,dpr,scale,left,top].join(',');
  if(!dirty&&key===signature)return;
  previous=[w,h,dpr,scale,[...camera]];dirty=false;signature=key;
  if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}
  const z=scale*dpr;ctx.setTransform(z,0,0,z,left,top);
  ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
  if(overview.naturalWidth)ctx.drawImage(overview,0,0,1418,790);
  const visible=new Set();
  if(z>1.01){
   for(let j=0;j<3;j++)for(let i=0;i<4;i++){
    const x=i*355,y=j*316,tw=Math.min(355,1418-x),th=Math.min(316,790-y);
    if(left+(x+tw)*z<0||top+(y+th)*z<0||left+x*z>=canvas.width||top+y*z>=canvas.height)continue;
    const tile=i+'-'+j;visible.add(tile);let img=tiles.get(tile);
    if(!img){img=new Image();img.decoding='async';img.onload=repaint;tiles.set(tile,img);img.src='detail/'+tile+'.webp';}
    if(img.naturalWidth)ctx.drawImage(img,x,y,tw,th);
   }
  }
  for(const [id,img] of tiles){if(!visible.has(id)&&tiles.size>Math.max(6,visible.size)){img.onload=null;tiles.delete(id);}}
  // Align the painted zebra markings with the actual permitted crossing cells.
  ctx.strokeStyle='rgba(205,223,237,.64)';ctx.lineCap='butt';ctx.lineWidth=1.4;
  ctx.beginPath();
  for(const {a,b,dx,dy} of marks){
   const n=Math.max(2,Math.round(Math.hypot(b[0]-a[0],(b[1]-a[1])/projection)/3.6));
   for(let k=1;k<n;k++){const t=k/n,x=a[0]+(b[0]-a[0])*t-bounds.left,y=a[1]+(b[1]-a[1])*t-bounds.top;
    ctx.moveTo(x-2.4*dx,y-2.4*dy*projection);ctx.lineTo(x+2.4*dx,y+2.4*dy*projection);}
  }
  ctx.stroke();
 }
 return paint;
}
