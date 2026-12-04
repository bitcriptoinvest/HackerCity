import {bounds as b,roads,districts,nearest,point,route,valid} from './world.mjs';
const $=id=>document.getElementById(id), stage=$('stage'), canvas=$('actors'),ctx=canvas.getContext('2d'),mini=$('mini'),mc=mini.getContext('2d');
const embedded=parent!==window && location.origin===new URL(document.referrer||location.href).origin;
if(embedded){$('return').textContent='Praça original';$('return').onclick=e=>{e.preventDefault();parent.dispatchEvent(new Event('city-return'));};}
const player=point(nearest(827,542)),camera=[...player],keys=new Map(),peers=new Map();
let path=[],index=0,walk=0,dir=1,follow=true,factor=1,scale=1,w=1,h=1,last=0,lastMini=0,skin=0,frame=0;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function setFollow(on){follow=on;$('follow').setAttribute('aria-pressed',String(on));}
function resize(){w=stage.clientWidth;h=stage.clientHeight;const dpr=Math.min(devicePixelRatio||1,2);canvas.width=w*dpr;canvas.height=h*dpr;ctx.setTransform(dpr,0,0,dpr,0,0);updateCamera();}
function updateCamera(){
 scale=Math.max(w/(b.right-b.left),h/(b.bottom-b.top))*factor;
 camera[0]=clamp(camera[0],b.left+w/scale/2,b.right-w/scale/2);camera[1]=clamp(camera[1],b.top+h/scale/2,b.bottom-h/scale/2);
 $('panorama').style.transform='translate('+((b.left-camera[0])*scale+w/2)+'px,'+((b.top-camera[1])*scale+h/2)+'px) scale('+scale+')';$('scale').value=Math.round(factor*100)+'%';
}
const world=(x,y)=>[camera[0]+(x-w/2)/scale,camera[1]+(y-h/2)/scale];
function zoom(by,x=w/2,y=h/2){const before=world(x,y);factor=clamp(factor*by,1,2.8);updateCamera();if(!follow){const after=world(x,y);camera[0]+=before[0]-after[0];camera[1]+=before[1]-after[1];updateCamera();}}
function goto(x,y){path=route(nearest(...player),nearest(x,y));index=0;setFollow(true);}
for(const [name] of districts)$('district').add(new Option(name));
function aim(x,y){setFollow(false);camera.splice(0,2,x,y);updateCamera();}
$('district').onchange=()=>{const [,x,y]=districts[$('district').selectedIndex];if(factor<1.35)zoom(1.35);aim(x,y);};
$('go').onclick=()=>goto(...districts[$('district').selectedIndex].slice(1));
$('plus').onclick=()=>zoom(1.2);$('minus').onclick=()=>zoom(1/1.2);$('follow').onclick=()=>setFollow(!follow);
function coordinates(e){const r=stage.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];}
let dragDistance=0,pinched=false;
stage.onwheel=e=>{e.preventDefault();zoom(Math.exp(-clamp(e.deltaY,-150,150)*.002),...coordinates(e));};
stage.onpointerdown=e=>{stage.setPointerCapture(e.pointerId);keys.set(e.pointerId,coordinates(e));if(keys.size===1){dragDistance=0;pinched=false;}else pinched=true;};
stage.onpointermove=e=>{
 const old=keys.get(e.pointerId);if(!old)return;const cur=coordinates(e);keys.set(e.pointerId,cur);
 if(keys.size===2){const other=[...keys].find(([id])=>id!==e.pointerId)[1];const prev=Math.hypot(old[0]-other[0],old[1]-other[1]);if(prev>5){setFollow(false);zoom(Math.hypot(cur[0]-other[0],cur[1]-other[1])/prev,(cur[0]+other[0])/2,(cur[1]+other[1])/2);}return;}
 const dx=cur[0]-old[0],dy=cur[1]-old[1];dragDistance+=Math.hypot(dx,dy);if(dragDistance>5)aim(camera[0]-dx/scale,camera[1]-dy/scale);
};
stage.onpointerup=e=>{if(keys.has(e.pointerId)&&keys.size===1&&!pinched&&dragDistance<6)goto(...world(...coordinates(e)));keys.delete(e.pointerId);};
stage.onpointercancel=e=>keys.delete(e.pointerId);
mini.onclick=e=>{const r=mini.getBoundingClientRect();const x=b.left+(e.clientX-r.left)/r.width*1418,y=b.top+(e.clientY-r.top)/r.height*790;if(factor<1.35)zoom(1.35);aim(x,y);let best=Infinity;districts.forEach(([,u,v],i)=>{const d=Math.hypot(u-x,v-y);if(d<best){best=d;$('district').selectedIndex=i;}});};
const icons=new Map();
function sprite(name,x,y,height,flip=1){
 let img=icons.get(name);if(!img){img=new Image();img.src='../assets/sprites/'+name+'.png';icons.set(name,img);}
 if(!img.naturalWidth)return;ctx.save();ctx.translate(x,y);ctx.scale(flip,1);const width=height*img.naturalWidth/img.naturalHeight;ctx.drawImage(img,-width/2,-height,width,height);ctx.restore();
}
function person(x,y,d,moving,variant,local,t){const size=11+(y-200)*.021;
 ctx.beginPath();ctx.ellipse(x,y+1,size*.34,size*.13,0,0,Math.PI*2);ctx.strokeStyle=local?'#8afff2':'#d48fff';ctx.lineWidth=1.5;ctx.stroke();
 sprite('walk'+variant+'-'+(moving?Math.floor(t*8)%8:0),x,y,size,d);}
const loop=[...roads[1].slice(0,13),...roads[9],...roads[2].slice(0,14).reverse()];
const lanes=[];let length=0;
loop.forEach((p,i)=>{const q=loop[(i+1)%loop.length],dx=q[0]-p[0],dy=q[1]-p[1],len=Math.hypot(dx,dy);if(len){lanes.push({p,dx,dy,len,start:length});length+=len;}});
const traffic=[0,.33,.66].map((v,i)=>({s:v*length,type:i?'bike':'car'}));
function vehicle(a,dt){
 const l=lanes.find(l=>a.s<l.start+l.len)||lanes.at(-1),f=(a.s-l.start)/l.len,x=l.p[0]+l.dx*f,y=l.p[1]+l.dy*f;
 if(Math.hypot(player[0]-x,player[1]-y)>10)a.s=(a.s+dt*27)%length;
 const face=(Math.round(Math.atan2(l.dy/.65,l.dx)*16/Math.PI)+32)%32;
 sprite('3d-'+a.type+'-0-'+face,x,y+5,14+(y-250)*.03);
}
function aircraft(t,disc){const phase=t*(disc?.063:.093)+(disc?1.7:0),x=1040+Math.sin(phase)*(disc?411:265),y=disc?205+Math.cos(phase)*45:434+Math.cos(phase)*250;
 ctx.save();ctx.translate(x,y);const glow=disc?'#c89aff':'#65efff';ctx.fillStyle='#192c49';ctx.strokeStyle=glow;ctx.lineWidth=1;
 if(disc){ctx.beginPath();ctx.ellipse(0,0,15,4,-.1,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.beginPath();ctx.ellipse(0,-3,6,4,0,Math.PI,0);ctx.fill();ctx.stroke();}
 else{for(const dx of [-9,9])for(const dy of [-4,4]){ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(dx,dy);ctx.stroke();ctx.beginPath();ctx.ellipse(dx,dy,5,1.5,0,0,Math.PI*2);ctx.stroke();}ctx.fillStyle='#93b8cf';ctx.fillRect(-4,-3,8,6);}ctx.restore();}
function minimap(){
 mc.clearRect(0,0,300,155);mc.save();mc.scale(300/1418,155/790);mc.translate(-b.left,-b.top);mc.strokeStyle='#6082a0';mc.lineWidth=5;
 for(const r of roads){mc.beginPath();r.forEach(([x,y],i)=>i?mc.lineTo(x,y):mc.moveTo(x,y));mc.stroke();}
 mc.strokeStyle='#6cfff2';mc.lineWidth=6;mc.strokeRect(camera[0]-w/scale/2,camera[1]-h/scale/2,w/scale,h/scale);
 mc.fillStyle='#fff';mc.beginPath();mc.arc(...player,13,0,Math.PI*2);mc.fill();mc.restore();
 let best=Infinity,here='';for(const [name,x,y] of districts){const d=Math.hypot(player[0]-x,player[1]-y);if(d<best){best=d;here=name;}}
 if($('here').textContent!==here)$('here').textContent=here;
}
function draw(ms){
 const dt=Math.min(.08,(ms-last)/1000||0);last=ms;let budget=dt*(22+player[1]*.038);const moving=index<path.length;
 while(budget>0&&index<path.length){const [x,y]=path[index],dx=x-player[0],dy=y-player[1],dist=Math.hypot(dx,dy);
 if(dx)dir=Math.sign(dx);if(dist<=budget){player.splice(0,2,x,y);budget-=dist;index++;}else{player[0]+=dx*budget/dist;player[1]+=dy*budget/dist;budget=0;}}
 if(moving)walk+=dt;if(follow){const k=1-Math.exp(-dt*9);camera[0]+=(player[0]-camera[0])*k;camera[1]+=(player[1]-camera[1])*k;updateCamera();}
 ctx.clearRect(0,0,w,h);ctx.save();ctx.translate(w/2,h/2);ctx.scale(scale,scale);ctx.translate(-camera[0],-camera[1]);
 if(moving){ctx.beginPath();ctx.moveTo(...player);for(let i=index;i<path.length;i+=3)ctx.lineTo(...path[i]);ctx.strokeStyle='#88fff5ae';ctx.lineWidth=1.5;ctx.setLineDash([4,5]);ctx.stroke();ctx.setLineDash([]);}
 for(const a of traffic)vehicle(a,dt);for(const [id,p] of peers){if(ms-p.seen>22000){peers.delete(id);continue;}p.x+=(p.tx-p.x)*Math.min(1,dt*12);p.y+=(p.ty-p.y)*Math.min(1,dt*12);person(p.x,p.y,p.dir,p.move,p.skin,false,ms/1000);}
 person(...player,dir,moving,skin,true,walk);aircraft(ms/1000,false);aircraft(ms/1000,true);ctx.restore();
 if(ms-lastMini>120){minimap();lastMini=ms;}frame=requestAnimationFrame(draw);
}
window.metroSession={snapshot:()=>[Math.round(player[0]),Math.round(player[1]),dir,Number(index<path.length),skin],setSkin(v){skin=[0,1,2].includes(v)?v:0;},remove:id=>peers.delete(id),receive(id,v){
 if(!Array.isArray(v)||v.length!==5||!valid(v[0],v[1])||![-1,1].includes(v[2])||![0,1].includes(v[3])||![0,1,2].includes(v[4]))return;
 const [x,y,dir,move,skin]=v,p=peers.get(id)||{x,y};Object.assign(p,{tx:x,ty:y,dir,move,skin,seen:performance.now()});peers.set(id,p);
}};
if(embedded)window.metroSession.setSkin(parent.CCMetroSkin?.());
new ResizeObserver(resize).observe(stage);resize();frame=requestAnimationFrame(draw);
document.onvisibilitychange=()=>{cancelAnimationFrame(frame);if(!document.hidden){last=performance.now();frame=requestAnimationFrame(draw);}};
