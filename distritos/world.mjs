import {streets} from './streets.mjs';
import {step,cols,surface,isWalkable,cell,position} from './surfaces.mjs';
// Map coordinates retain the pixel registration of the approved panorama.
export const bounds = {left:252, top:98, right:1670, bottom:888};
export const roads=streets.map(s=>s.points);
export const districts = [
 ['Praça Central',827,542],['Cidadela',878,215],['Distrito Industrial',637,263],
 ['Pesquisa',1100,290],['Arena PvP',1187,358],['Colônia Espacial',1368,219],
 ['Distrito Comercial',752,617],['Porto Digital',539,778],['Hangar',1120,796],
 ['Residencial',1306,645],['Base',1095,674],['Distrito Financeiro',530,401]
];
const cells=new Set();
for(let id=0;id<surface.length;id++)if(isWalkable(id))cells.add(id);
export const point=position;
export const nodeCount=cells.size;
export function nearest(x,y){
 let best=null,d=Infinity;
 for(const id of cells){const [u,v]=point(id),dd=(u-x)**2+(v-y)**2;if(dd<d){best=id;d=dd;}}
 return best;
}
export function valid(x,y){return Number.isFinite(x)&&Number.isFinite(y)&&x>=bounds.left&&x<=bounds.right&&y>=bounds.top&&y<=bounds.bottom&&cells.has(cell(x,y));}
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
