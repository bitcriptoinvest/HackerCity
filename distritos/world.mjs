// Map coordinates retain the pixel registration of the approved panorama.
export const bounds = {left:252, top:98, right:1670, bottom:888};
export const roads = [
  [[865,881],[866,810],[867,784],[867,744],[867,710]],
  [[866,810],[809,809],[725,801],[618,790],[558,784],[539,778],[558,751],[590,728],[625,701],[650,684],[692,663],[731,642],[752,617],[758,589],[750,566],[726,552],[698,540],[674,524],[657,505],[650,480],[660,461],[686,445],[733,433],[773,425],[804,415]],
  [[866,810],[925,810],[1024,804],[1120,796],[1176,783],[1197,772],[1181,748],[1156,721],[1131,694],[1095,674],[1049,658],[1005,643],[973,621],[954,598],[948,574],[956,549],[975,533],[1002,511],[1022,489],[1025,473],[1018,454],[1000,441],[969,433],[937,424],[922,413]],
  [[650,480],[621,482],[597,494],[582,513],[552,523],[498,526],[467,537],[444,553],[425,574],[403,588],[372,596],[309,600],[258,611]],
  [[403,588],[430,601],[455,624],[482,640],[522,651],[580,661],[630,665],[692,663]],
  [[539,778],[511,770],[493,760],[473,750]],
  [[1025,473],[1060,482],[1095,500],[1127,518],[1175,532],[1217,536],[1245,529],[1269,514],[1288,496],[1300,477],[1313,460],[1332,452]],
  [[1245,529],[1261,555],[1291,572],[1325,584],[1368,592],[1401,597],[1390,617],[1355,633],[1306,645],[1244,655],[1174,659],[1095,674]],
  [[1176,783],[1220,771],[1264,758]],
  [[758,589],[783,566],[802,550],[827,542],[849,542],[879,542],[913,551],[948,574]],
  [[650,480],[631,465],[602,455],[565,444],[541,432],[529,417],[530,401],[545,387],[561,379]],
  [[650,480],[669,489],[683,506],[711,523],[750,534],[792,541],[827,542]],
  [[804,415],[818,388],[829,358],[841,326],[852,296],[858,271],[867,238],[878,215]],
  [[922,413],[926,391],[927,366],[924,342],[919,323],[912,295],[902,263],[892,238],[878,215]],
  [[841,326],[811,321],[781,316],[747,312],[704,305],[677,297],[651,280],[637,263],[627,245],[615,229],[601,215]],
  [[919,323],[945,310],[981,305],[1018,301],[1060,298],[1100,290],[1134,280],[1151,266],[1149,251],[1139,236]],
  [[1018,454],[1044,443],[1066,432],[1081,415],[1089,397],[1101,381],[1127,369],[1154,361],[1187,358],[1226,358],[1269,355],[1300,347],[1329,336],[1354,323],[1374,308],[1393,295]],
  [[1332,452],[1304,443],[1282,432],[1285,417],[1308,401],[1342,391],[1376,385],[1419,377],[1453,363],[1475,347],[1482,327],[1476,306],[1458,287],[1422,264],[1390,240],[1368,219]]
];
export const districts = [
 ['Praça Central',827,542],['Cidadela',878,215],['Distrito Industrial',637,263],
 ['Pesquisa',1100,290],['Arena PvP',1187,358],['Colônia Espacial',1368,219],
 ['Distrito Comercial',752,617],['Porto Digital',539,778],['Hangar',1120,796],
 ['Residencial',1306,645],['Base',1095,674],['Distrito Financeiro',530,401]
];
const step=3, cols=560, cells=new Set();
const key=(x,y)=>y*cols+x;
export function point(id){return [(id%cols)*step,Math.floor(id/cols)*step];}
for(const road of roads)for(let i=1;i<road.length;i++){
 const [x,y]=road[i-1],[u,v]=road[i],dx=u-x,dy=v-y,len=dx*dx+dy*dy;
 const radius=y<330?3.6:y<500?5:7;
 for(let j=Math.floor((Math.min(y,v)-radius)/step);j<=Math.ceil((Math.max(y,v)+radius)/step);j++){
  for(let k=Math.floor((Math.min(x,u)-radius)/step);k<=Math.ceil((Math.max(x,u)+radius)/step);k++){
   const t=Math.max(0,Math.min(1,((k*step-x)*dx+(j*step-y)*dy)/len));
   if(Math.hypot(k*step-x-t*dx,j*step-y-t*dy)<=radius)cells.add(key(k,j));
  }
 }
}
export const nodeCount=cells.size;
export function nearest(x,y){
 let best=null,d=Infinity;
 for(const id of cells){const [u,v]=point(id),dd=(u-x)**2+(v-y)**2;if(dd<d){best=id;d=dd;}}
 return best;
}
export function valid(x,y){return Number.isFinite(x)&&Number.isFinite(y)&&x>=bounds.left&&x<=bounds.right&&y>=bounds.top&&y<=bounds.bottom&&cells.has(key(Math.round(x/step),Math.round(y/step)));}
function* neighbors(id){
 for(const dx of [-1,0,1])for(const dy of [-1,0,1]){
  if(!(dx||dy))continue;
  const n=id+dx+dy*cols;
  if(cells.has(n)&&(!dx||!dy||(cells.has(id+dx)&&cells.has(id+dy*cols))))yield [n,dx&&dy?Math.SQRT2:1];
 }
}
function estimate(a,b){const dx=Math.abs(a%cols-b%cols),dy=Math.abs(Math.floor(a/cols)-Math.floor(b/cols));return Math.max(dx,dy)+(Math.SQRT2-1)*Math.min(dx,dy);}
export function route(start,end){
 const parent=new Map(),cost=new Map([[start,0]]), heap=[[start,estimate(start,end),0]];
 function push(item){let i=heap.length;heap.push(item);while(i){const p=(i-1)>>1;if(heap[p][1]<=item[1])break;heap[i]=heap[p];i=p;}heap[i]=item;}
 function pop(){const first=heap[0],last=heap.pop();if(heap.length){let i=0;while(i*2+1<heap.length){let c=i*2+1;if(c+1<heap.length&&heap[c+1][1]<heap[c][1])c++;if(heap[c][1]>=last[1])break;heap[i]=heap[c];i=c;}heap[i]=last;}return first;}
 while(heap.length){
  const [id,,g]=pop();if(g!==cost.get(id))continue;
  if(id===end){const result=[];for(let n=end;n!==start;n=parent.get(n))result.push(point(n));return result.reverse();}
  for(const [n,w] of neighbors(id)){const next=g+w;if(next>=(cost.get(n)??Infinity))continue;cost.set(n,next);parent.set(n,id);push([n,next+estimate(n,end),next]);}
 }
 return [];
}
