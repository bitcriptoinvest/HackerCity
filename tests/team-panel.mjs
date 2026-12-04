import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../chain.js',import.meta.url),'utf8');
const part=src.slice(src.indexOf('function ccTeamChoose('),src.indexOf('let ccTeamOwner='));
const ctx=vm.createContext({});vm.runInContext(part,ctx);
const slots=Array.from({length:24},(_,i)=>({active:[0,5,19].includes(i)}));
assert.equal(ctx.ccTeamChoose(slots,19),19);
assert.equal(ctx.ccTeamChoose(slots,8),0);
assert.equal(ctx.ccTeamChoose(slots,-1),0);
assert.equal(ctx.ccTeamChoose([],0),-1);
assert.equal(ctx.ccTeamChoose(slots.map(()=>({active:false})),5),-1);
for(const n of [-1,3,NaN,'1'])assert.equal(ctx.ccTeamSkin(n),0);
for(const n of [0,1,2])assert.equal(ctx.ccTeamSkin(n),n);
const mp=readFileSync(new URL('../multiplayer.js',import.meta.url),'utf8');
const snapshot=mp.slice(mp.indexOf('function snapshot()'),mp.indexOf('function receive(payload)'));
const mc=vm.createContext({local:()=>({owner:'test',rarities:[3]}),id:'test-id',actors:[{vehicle:false,pos:[20,30],dir:1,queue:[],teamSkin:2},{vehicle:false,pos:[10,10],dir:1,queue:[],teamSkin:1}],speech:null});
vm.runInContext(snapshot,mc);
const h=mc.snapshot().h;assert.equal(h.length,1);assert.equal(h[0][4],2);assert.equal(h[0][5],3);
console.log('Team leader, skins and single multiplayer actor tests passed.');

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const css=readFileSync(new URL('../style.css',import.meta.url),'utf8');
const dock=html.slice(html.indexOf('<details class="cc-team-dock"'),html.indexOf('<section class="quest-card">'));
assert.match(dock,/id="ccTeamDock" open/);
assert.equal((dock.match(/class="cc-team-slot"/g)||[]).length,24);
assert.ok(html.indexOf('id="ccTeamDock"')<html.indexOf('</main>'));
assert.match(css,/\.cc-team-dock\{position:absolute;z-index:16;left:12px/);
assert.match(src,/const root=document\.getElementById\('ccTeamRoot'\);if\(!root\)return;/);
console.log('Permanent visible squad dock markup and styles verified.');

// Render the actual squad grid for each supported laboratory capacity.
const renderSource=src.slice(src.indexOf('function ccTeamRender('),src.indexOf('const ccTeamDock='));
for(const capacity of [4,8,12,16,20,24]){
 const root={dataset:{ready:'1'},innerHTML:''};
 const player={capacity,equipment:Array.from({length:24},()=>({active:false}))};
 const rc=vm.createContext({document:{getElementById:()=>root},connected:'test',cityChainOwner:'test',cityChainPlayer:player,ccTeamRead:()=>{},ccTeamLeader:()=>-1,miningProjection:()=>({rate:0n,bonus:0,slots:[]}),ccTeamFocus:0,ccTeamPrefs:{skins:{}},ccTeamSignature:'',ccTeamColors:[],rarityNames:[]});
 vm.runInContext(renderSource,rc);rc.ccTeamRender(true);
 const buttons=[...root.innerHTML.matchAll(/<button[^>]*data-cc-team-slot="(\d+)"[^>]*>/g)];
 assert.equal(buttons.length,24);assert.equal(buttons.filter(x=>/\bdisabled\b/.test(x[0])).length,24-capacity);
 for(let i=0;i<24;i++){assert.equal(Number(buttons[i][1]),i);assert.equal(/\bdisabled\b/.test(buttons[i][0]),i>=capacity);}
 assert.doesNotMatch(root.innerHTML,/data-cc-team-page/);
}
console.log('All 24 squad slots and laboratory locks verified.');
