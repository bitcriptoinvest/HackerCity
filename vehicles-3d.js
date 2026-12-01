// Orthographic directional vehicle sprites, generated from rounded 3D meshes. No external assets or dependencies.
window.HC_VEHICLES=(function makeVehicles(){
 const cache=new Map(),models=new Map();
 const dot=(a,b)=>a.reduce((v,x,i)=>v+x*b[i],0),sub=(a,b)=>a.map((x,i)=>x-b[i]),add=(a,b)=>a.map((x,i)=>x+b[i]),mul=(a,s)=>a.map(x=>x*s),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],unit=a=>mul(a,1/(Math.hypot(...a)||1)),avg=p=>mul(p.reduce(add,[0,0,0]),1/p.length);
 const hex=c=>{let s=c.replace("#","");return [0,2,4].map(i=>parseInt(s.slice(i,i+2),16))};
 const mix=(a,b,t)=>a.map((x,i)=>x+(b[i]-x)*t);
 function model(bike,paint){
  const faces=[];const color=["#6348a5","#1486aa","#b14169"][paint%3]||"#6348a5";
  function face(p,c,metal=0,center=null,normal=null){const mid=avg(p);let n=normal||unit(cross(sub(p[1],p[0]),sub(p[2],p[0])));if(center&&dot(n,sub(mid,center))<0)n=mul(n,-1);if(Math.hypot(...n)<.1)return;faces.push({p,c:hex(c),metal,n,mid});}
  function hull(rings,c,metal,center){for(let j=0;j<rings.length-1;j++)for(let k=0;k<rings[j].length;k++){let l=(k+1)%rings[j].length;face([rings[j][k],rings[j+1][k],rings[j+1][l],rings[j][l]],c,metal,center);}face(rings[0],c,metal,center);face(rings.at(-1),c,metal,center);}
  function tube(a,b,r1,r2,c,metal=.2,n=10){let axis=unit(sub(b,a)),u=unit(cross(axis,Math.abs(axis[2])<.9?[0,0,1]:[0,1,0])),v=cross(axis,u);let ring=(o,r)=>Array.from({length:n},(_,i)=>add(o,add(mul(u,r*Math.cos(i*2*Math.PI/n)),mul(v,r*Math.sin(i*2*Math.PI/n)))));hull([ring(a,r1),ring(b,r2)],c,metal,avg([a,b]));}
  function ball(o,r,c,metal=.2,n=16,m=8){const rings=Array.from({length:m+1},(_,j)=>{let t=-Math.PI/2+.0001+(Math.PI-.0002)*j/m;return Array.from({length:n},(_,i)=>{let a=i*2*Math.PI/n;return add(o,[r[0]*Math.cos(t)*Math.cos(a),r[1]*Math.cos(t)*Math.sin(a),r[2]*Math.sin(t)]);});});hull(rings,c,metal,o);}
  function wheel(x,y,z,r,w){
   const o=[x,y,z],n=24;const rings=[[-.5,.72],[-.46,.90],[-.31,1],[.31,1],[.46,.90],[.5,.72]].map(([dy,rr])=>Array.from({length:n},(_,i)=>[x+r*rr*Math.cos(i*2*Math.PI/n),y+dy*w,z+r*rr*Math.sin(i*2*Math.PI/n)]));
   hull(rings,"#121922",.1,o);
   for(const side of [-1,1]){let yy=y+side*(w*.5+.009);tube([x,yy,z],[x,yy+side*.025,z],r*.68,r*.68,"#77889c",.65,24);tube([x,yy+side*.026,z],[x,yy+side*.031,z],r*.56,r*.56,"#18232d",.2,24);for(let i=0;i<5;i++){let a=i*2*Math.PI/5;let v=[Math.cos(a),0,Math.sin(a)];tube([x,yy+side*.039,z],add([x,yy+side*.039,z],mul(v,r*.54)),r*.085,r*.065,"#9baabd",.65,6);}tube([x,yy+side*.045,z],[x,yy+side*.065,z],r*.14,r*.14,"#a9bbcf",.7,12);}
  }
  if(!bike){
   for(const x of [-1.40,1.40])for(const y of [-.77,.77])wheel(x,y,.44,.44,.34);
   // Curved sports coupe, with smooth body sections and a rounded glass roof.
   const sections=[[-2.25,.59,.77],[-2.10,.80,.88],[-1.82,.91,.96],[-1.4,.96,1.01],[-.9,.91,.97],[0,.88,.94],[.8,.91,.92],[1.4,.96,.91],[1.85,.91,.86],[2.12,.79,.77],[2.25,.58,.68]];
   const interp=(rows,x)=>{let j=rows.findIndex(r=>r[0]>=x);if(j<=0)return rows[j===0?0:rows.length-1].slice(1);let a=rows[j-1],b=rows[j],t=(x-a[0])/(b[0]-a[0]);t=t*t*(3-2*t);return a.slice(1).map((v,i)=>v+(b[i+1]-v)*t);};
   const rings=[];for(let i=0;i<=44;i++){let x=-2.25+4.5*i/44,[w,top]=interp(sections,x);let dx=Math.min(Math.abs(x-1.4),Math.abs(x+1.4)),arch=dx<.47?.44+Math.sqrt(.47**2-dx**2):.36;let low=Math.min(top-.075,Math.max(.36,arch));let r=[];for(let j=0;j<=20;j++){let t=Math.PI*j/20,y=w*Math.cos(t),z=low+(top-low)*Math.pow(Math.sin(t),.6);r.push([x,y,z]);}r.push([x,-w*.68,.34],[x,w*.68,.34]);rings.push(r);}
   hull(rings,color,.82,[0,0,.64]);
   const canopy=[[-1.39,.03,.96,.94],[-1.18,.61,1.09,.95],[-.89,.63,1.35,.96],[-.55,.59,1.53,.96],[-.12,.56,1.57,.96],[.3,.57,1.52,.94],[.67,.61,1.32,.93],[1.03,.64,1.01,.91],[1.18,.03,.92,.90]];
   const cabin=[];for(let i=0;i<=28;i++){let x=-1.39+2.57*i/28,[w,top,base]=interp(canopy,x);cabin.push(Array.from({length:17},(_,j)=>{let t=Math.PI*j/16;return[x,w*Math.cos(t),base+(top-base)*Math.pow(Math.sin(t),.72)];}));}
   for(let i=0;i<cabin.length-1;i++)for(let j=0;j<16;j++){let x=cabin[i][j][0],roof=x>-.64&&x<.41&&j>=5&&j<11;face([cabin[i][j],cabin[i+1][j],cabin[i+1][j+1],cabin[i][j+1]],roof?color:"#203d51",roof?.86:.96,[0,0,.93]);}
   for(const side of [-1,1]){
    const edge=cabin.map(r=>r[side===1?0:16]);for(let i=1;i<edge.length;i++)tube(edge[i-1],edge[i],.015,.015,color,.75,5);
    tube([.58,side*.65,1.08],[.67,side*.92,1.06],.027,.027,"#293545",.3,8);
    ball([.67,side*.94,1.08],[.14,.085,.065],color,.8,14,7);
    tube([-.8,side*.9,.67],[.78,side*.9,.65],.012,.012,"#172b38",.25,6);
    tube([-.34,side*.90,.83],[-.14,side*.90,.83],.019,.019,"#b0c4d3",.7,8);
    for(const x of [-1.4,1.4])for(let j=0;j<14;j++){let t=Math.PI*j/14,u=Math.PI*(j+1)/14;tube([x+.47*Math.cos(t),side*.89,.44+.47*Math.sin(t)],[x+.47*Math.cos(u),side*.89,.44+.47*Math.sin(u)],.024,.024,color,.75,6);}
   }
   // Bumpers, grille and individual LED assemblies.
   for(const s of [-1,1]){face([[2.256,s*.26,.62],[2.256,s*.64,.60],[2.256,s*.64,.72],[2.256,s*.26,.74]],"#a9ecff",.1,null,[1,0,0]);tube([2.267,s*.28,.72],[2.267,s*.62,.70],.018,.018,"#e9fbff",.1,6);face([[-2.256,s*.25,.61],[-2.256,s*.64,.60],[-2.256,s*.64,.73],[-2.256,s*.25,.74]],"#e52f59",.3,null,[-1,0,0]);tube([-2.267,s*.28,.72],[-2.267,s*.62,.71],.016,.016,"#ff92a8",.2,6);}
   face([[2.26,-.32,.40],[2.26,.32,.40],[2.26,.32,.58],[2.26,-.32,.58]],"#111923",.15,null,[1,0,0]);for(let i=0;i<3;i++)tube([2.27,-.30,.43+i*.055],[2.27,.30,.43+i*.055],.009,.009,"#60778d",.4,6);
   tube([-2.23,-.52,.43],[-2.23,.52,.43],.045,.045,"#202b38",.3,8);for(const s of [-1,1])tube([-2.29,s*.56,.40],[-2.34,s*.56,.40],.054,.054,"#8e9cae",.75,10);
   for(const side of [-1,1])tube([-.82,side*.69,.30],[.83,side*.69,.30],.023,.023,paint===1?"#72eaff":"#a881ff",.1,6);
  }else{
   wheel(-1.03,0,.41,.41,.25);wheel(1.03,0,.41,.41,.23);
   for(const side of [-1,1]){tube([-1.03,side*.12,.41],[-.14,side*.15,.64],.055,.055,"#718297",.7);tube([1.03,side*.11,.41],[.59,side*.11,1.11],.046,.051,"#adb9c5",.75);tube([-.72,side*.16,.72],[.42,side*.16,.74],.055,.055,"#303e4e",.5);tube([-.13,side*.15,.50],[.46,side*.14,.98],.056,.050,"#48586d",.5);tube([-.98,side*.17,.49],[-.51,side*.22,.54],.047,.050,"#9eacb6",.65);}
   ball([-.06,0,.64],[.38,.24,.25],"#39434d",.55);for(let i=0;i<5;i++)tube([-.26,-.24,.60+i*.049],[-.26,.24,.60+i*.049],.021,.021,"#8c9bad",.5,8);
   ball([.21,0,.96],[.51,.25,.25],color,.75);ball([-.50,0,.94],[.40,.20,.07],"#18212b",.15);ball([-.83,0,.90],[.31,.19,.14],color,.65);ball([.77,0,.99],[.13,.19,.14],"#172b3c",.5);tube([.84,0,.99],[.93,0,.99],.105,.09,"#c0f1ff",.1,16);tube([-.97,0,.91],[-1.05,0,.91],.062,.055,"#f54d73",.1,12);
   tube([.49,-.35,1.22],[.49,.35,1.22],.027,.027,"#8398ac",.7);for(const s of [-1,1]){tube([.49,s*.29,1.22],[.49,s*.40,1.22],.036,.036,"#131b24",.1);tube([.49,s*.32,1.22],[.40,s*.37,1.34],.018,.018,"#8196ab",.5);ball([.40,s*.38,1.34],[.09,.045,.045],"#9eb7c9",.7,10,5);}
   // Rider in a forward-leaning riding pose with rounded limbs and full-face helmet.
   ball([-.42,0,1.07],[.22,.22,.16],"#283542",.15);
   tube([-.41,0,1.10],[.10,0,1.56],.20,.23,"#34465a",.25,14);
   ball([.10,0,1.56],[.24,.24,.15],"#34465a",.2,14,7);
   ball([.28,0,1.81],[.23,.205,.23],"#28354a",.7,20,10);ball([.42,0,1.81],[.14,.185,.105],"#6294ad",.85,16,8);
   for(const s of [-1,1]){tube([.09,s*.19,1.54],[.28,s*.31,1.32],.075,.064,"#34475b",.18);tube([.28,s*.31,1.32],[.49,s*.35,1.22],.064,.05,"#263647",.2);ball([.49,s*.35,1.22],[.065,.046,.055],"#17202b",.2,10,5);tube([-.41,s*.15,1.08],[-.03,s*.25,.91],.11,.09,"#263241",.1);tube([-.03,s*.25,.91],[-.37,s*.25,.58],.087,.06,"#263241",.1);ball([-.30,s*.25,.54],[.15,.075,.07],"#141d28",.15,12,6);}
  }
  return faces;
 }
 function frame(bike,paint,dir){
  let k=`${bike?1:0}/${paint}`,faces=models.get(k);if(!faces){faces=model(bike,paint);models.set(k,faces);}
  const a=dir*Math.PI/16,c=Math.cos(a),s=Math.sin(a),camera=[s*.76,c*.76,.65],right=[c,-s,0],down=[s*.65,c*.65,-.76],light=unit([.4,-.7,1]),half=unit(add(camera,light));
  const width=bike?250:320,height=220,scale=bike?69:55,ox=width/2,oy=bike?154:148;
  const project=p=>[ox+dot(p,right)*scale,oy+dot(p,down)*scale];
  const projected=faces.filter(f=>dot(f.n,camera)>-.025).map(f=>{const diffuse=Math.max(0,dot(f.n,light)),shine=Math.pow(Math.max(0,dot(f.n,half)),10)*f.metal*.55;let base=f.c.map(v=>Math.min(255,v*(.54+.56*diffuse)+14*diffuse));base=mix(base,[190,225,251],shine);return{p:f.p.map(project),d:dot(f.mid,camera),c:base.map(Math.round)};}).sort((a,b)=>a.d-b.d);
  return{width,height,projected};
 }
 function sprite(bike,paint,dir){dir=((dir%32)+32)%32;const key=`${bike?1:0}/${paint}/${dir}`;if(cache.has(key))return cache.get(key);let {width,height,projected}=frame(bike,paint,dir);
  if(typeof document!=="undefined"){
   const canvas=document.createElement("canvas"),quality=2;canvas.width=width*quality;canvas.height=height*quality;
   const g=canvas.getContext("2d",{alpha:true});if(g){g.scale(quality,quality);g.lineJoin="round";g.lineCap="round";
    g.save();g.translate(width/2,148);g.rotate(Math.atan2(Math.sin(dir*Math.PI/16)*.65,Math.cos(dir*Math.PI/16)));g.scale(bike?76:118,bike?14:22);
    const shadow=g.createRadialGradient(0,0,0,0,0,1);shadow.addColorStop(0,"rgba(3,7,17,.52)");shadow.addColorStop(1,"rgba(3,7,17,0)");g.fillStyle=shadow;g.beginPath();g.arc(0,0,1,0,Math.PI*2);g.fill();g.restore();
    for(const f of projected){g.beginPath();g.moveTo(...f.p[0]);for(let i=1;i<f.p.length;i++)g.lineTo(...f.p[i]);g.closePath();g.fillStyle=g.strokeStyle="rgb("+f.c.join(",")+")";g.fill();g.lineWidth=.25;g.stroke();}
    const uri=canvas.toDataURL("image/webp",.97);cache.set(key,uri);return uri;
   }
  }

  let markup=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" shape-rendering="geometricPrecision"><defs><radialGradient id="s"><stop stop-color="#030711" stop-opacity=".54"/><stop offset="1" stop-color="#030711" stop-opacity="0"/></radialGradient></defs><ellipse cx="${width/2}" cy="148" rx="${bike?76:118}" ry="${bike?14:22}" fill="url(#s)" transform="rotate(${Math.atan2(Math.sin(dir*Math.PI/16)*.65,Math.cos(dir*Math.PI/16))*180/Math.PI} ${width/2} 148)"/>`;
  for(let f of projected){let fill=`rgb(${f.c.join(",")})`;markup+=`<path d="M${f.p.map(p=>p.map(v=>v.toFixed(2)).join(",")).join("L")}Z" fill="${fill}" stroke="${fill}" stroke-width=".25" stroke-linejoin="round"/>`;}
  markup+="</svg>";let uri="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(markup);cache.set(key,uri);return uri;
 }
 return{sprite,frame};
})();
