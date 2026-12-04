import assert from 'node:assert/strict';
import '../cyberpunks.js';
const c=globalThis.CCCharacterCatalog;
assert.equal(c.characters.length,1200);
for(let i=0;i<5;i++)assert.equal(c.filter(i).length,[500,350,200,100,50][i]);
for(const fn of [x=>x.id,x=>x.name,x=>JSON.stringify(x.stats),x=>JSON.stringify([x.appearance.face,x.appearance.hair,x.appearance.outfit])])assert.equal(new Set(c.characters.map(fn)).size,1200);
assert.equal(c.tiers.reduce((n,t)=>n+t.chance,0),100);
assert.equal(c.filter(null,'CP-1200').length,1);
assert.equal(c.get('CP-1200').rarity,4);
assert.ok(c.characters.every(x=>x.stats.vida>0&&x.stats.critico>0&&x.stats.critico<=100&&x.stats.esquiva<=100));
console.log('CyberPunk catalogue: 1200 unique IDs, names, stat sets and appearance concepts; distribution verified.');

import {readFileSync} from 'node:fs';
const statsSource=readFileSync(new URL('../contracts/programs/hc_store/src/character_stats.rs',import.meta.url),'utf8');
const tuples=Array.from(statsSource.matchAll(/\[(\d+),(\d+),(\d+),(\d+)\],/g),m=>m.slice(1).map(Number));
assert.equal(tuples.length,1200);
assert.equal(new Set(tuples.map(x=>x.join(':'))).size,1200);
for(let i=0;i<1200;i++)assert.deepEqual(tuples[i],[c.characters[i].stats.vida,c.characters[i].stats.ataque,c.characters[i].stats.defesa,c.characters[i].stats.mana]);
const rs=readFileSync(new URL('../contracts/programs/hc_store/src/lib.rs',import.meta.url),'utf8');
assert.match(rs,/identity\.mana=mana/);
assert.match(rs,/reserve_character\(&mut ctx\.accounts\.character_registry\)/);
assert.match(rs,/request\.to_account_info\(\)\.data_len\(\)==105/);
console.log('1200 immutable HP/attack/defense/mana tuples match the on-chain table.');

// The character admin extension must share the private chain client scope.
const client=readFileSync(new URL('../chain.js',import.meta.url),'utf8');
const adminStart=client.indexOf('const characterAdminPanel=data.admin[1];');
const clientEnd=client.lastIndexOf('})();');
assert.ok(adminStart>0&&adminStart<clientEnd);
assert.equal(client.slice(clientEnd).trim(),'})();');
assert.doesNotMatch(client.slice(0,adminStart),/^\}\)\(\);$/m);
const adminData={admin:['Admin',()=>'<p>Painel original</p>']};
let creator=true,click;
new Function('data','isCreator','body',client.slice(adminStart,clientEnd))(adminData,()=>creator,{addEventListener:(event,fn)=>{if(event==='click')click=fn;}});
assert.match(adminData.admin[1](),/Painel original/);
assert.match(adminData.admin[1](),/INICIALIZAR REGISTRO/);
assert.equal(typeof click,'function');
creator=false;
assert.doesNotMatch(adminData.admin[1](),/INICIALIZAR REGISTRO/);
console.log('CyberPunk admin scope and creator-only rendering verified.');

assert.equal(new Set(c.characters.flatMap(x=>Array.from({length:8},(_,f)=>c.sprite(x.id,f)))).size,9600);
for(const x of ['CP-0000','CP-1201','../../secret','CP-1',null])assert.equal(c.sprite(x,0),null);
assert.equal(c.sprite('CP-0001',8),null);
assert.equal(c.sprite('CP-1200',7),'assets/sprites/characters/CP-1200-7.png');
console.log('All 9600 character frame paths validated.');

const combatSource=client.slice(client.indexOf('function characterCombatAttributes('),client.indexOf('function startBoxPresentation('));
const combat=new Function(combatSource+';return characterCombatAttributes;')();
assert.deepEqual(combat(c.get('CP-0001')),[['Ataque',c.get('CP-0001').stats.ataque],['Defesa',c.get('CP-0001').stats.defesa],['HP',c.get('CP-0001').stats.vida],['Mana',c.get('CP-0001').stats.mana]]);
assert.match(client,/characterCombatAttributes\(result\.profile\)/);
assert.match(client,/expectIdentity&&!profile/);
assert.match(client,/readBoxReward\(opening\.c,opening\.item,kind,kind===0\)/);
console.log('Box reward four combat stats and new identity requirement verified.');

const visual=c.characters.map(x=>x.appearance.visual);
assert.equal(new Set(visual.map(v=>JSON.stringify([v.face,v.hair,v.outfit%10]))).size,1200);
for(const [k,n] of [['face',12],['hair',10],['outfit',20],['accessory',12],['implant',8]])assert.equal(new Set(visual.map(v=>v[k])).size,n);
assert.equal(new Set(visual.map(v=>v.model)).size,3);
console.log('Modular catalogue: 12 face treatments, 10 hair shapes, 20 garment cuts, 12 accessories and 8 implant types.');
