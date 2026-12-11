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

const profilePart=src.slice(src.indexOf('function ccTeamProfileHtml('),src.indexOf('function ccTeamRender('));
const renderProfile=new Function(profilePart+';return ccTeamProfileHtml;')();
const profile={name:'Teste',id:'CP-0001',role:'Operador',stats:{ataque:76,defesa:52,vida:811,mana:278}};
const detail=renderProfile(profile,'ready');
for(const value of ['Teste','CP-0001','Ataque','76','Defesa','52','HP','811','Mana','278'])assert.ok(detail.includes(value));
assert.match(renderProfile(null,'ready'),/Personagem legado/);
assert.match(renderProfile(null,'loading'),/Consultando/);
assert.match(renderProfile(null,'error'),/Não foi possível/);
assert.doesNotMatch(renderProfile(null,'ready'),/cc-team-combat/);
assert.match(renderProfile({...profile,name:'<img>'},'ready'),/&lt;img&gt;/);
assert.match(src,/void ccTeamReadProfiles\(c,p,current\)/);
assert.match(src,/data\.ownedInventory=/);
assert.match(src,/data-cc-team-inventory/);
const root={dataset:{ready:'1'},innerHTML:''};
const player={capacity:4,equipment:Array.from({length:24},(_,i)=>({active:i===0,hacker:0,laptop:0}))};
const pc=vm.createContext({document:{getElementById:()=>root},connected:'test',cityChainOwner:'test',cityChainPlayer:player,ccTeamRead:()=>{},ccTeamLeader:()=>0,miningProjection:()=>({rate:0n,bonus:0,slots:[]}),ccTeamFocus:0,ccTeamPrefs:{skins:{}},ccTeamSignature:'',ccTeamColors:['#fff'],rarityNames:['Comum'],ccTeamAppearance:()=>0,ccTeamProfiles:{owner:'test',state:'ready',slots:new Map([[0,profile]])},ccTeamProfileHtml:renderProfile});
// Load the real XP renderer, including its progression curve.
const xpSource=src.slice(src.indexOf('const militaryRanks='),src.indexOf("body.addEventListener('click'",src.indexOf('const militaryRanks=')));
vm.runInContext(xpSource,pc);
pc.ccTeamProfiles.experience=new Map([[0,{registered:true,minedNumerator:5076n*1800000000n}]]);
vm.runInContext(renderSource,pc);pc.ccTeamRender(true);
assert.match(root.innerHTML,/Nível 20 · Soldado/);
assert.match(root.innerHTML,/<progress[^>]*value="0"/);
assert.equal(pc.experienceThreshold(100),100000);
for(let level=2;level<=100;level++){
 const threshold=pc.experienceThreshold(level);
 assert.ok(threshold>pc.experienceThreshold(level-1));
 assert.ok(pc.characterExperienceHtml({registered:true,minedNumerator:BigInt(threshold)*1800000000n},'ready').includes('Nível '+level+' ·'));
}
assert.match(pc.characterExperienceHtml({registered:true,minedNumerator:100000n*1800000000n},'ready'),/NÍVEL MÁXIMO/);

assert.match(root.innerHTML,/CP-0001/);assert.match(root.innerHTML,/Mana/);assert.match(root.innerHTML,/VER TODOS OS CYBERPUNKS/);
pc.ccTeamProfiles.owner='another-wallet';pc.ccTeamRender(true);assert.doesNotMatch(root.innerHTML,/CP-0001/);
console.log('Squad identity, four combat stats, legacy and wallet isolation verified.');
