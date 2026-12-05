/* CyberCity character design catalogue v1. Deterministic, preview-only. Not ownership or battle authority. */
(function(root){
 'use strict';
 const tiers=Object.freeze([{"name":"Comum","count":780,"chance":65,"color":"#b7c8d6"},{"name":"Incomum","count":264,"chance":22,"color":"#55d990"},{"name":"Raro","count":108,"chance":9,"color":"#65b5ff"},{"name":"Épico","count":36,"chance":3,"color":"#c597ff"},{"name":"Lendário","count":11,"chance":0.9166666666666666,"color":"#ffcf76"},{"name":"Mítico","count":1,"chance":0.08333333333333333,"color":"#ff829b"}].map(Object.freeze));
 const given=['Ryder','Nyx','Kira','Axel','Vesper','Sable','Juno','Orion','Nova','Raven','Echo','Zara','Kael','Mira','Cyrus','Lynx','Astra','Rex','Talon','Iris','Nero','Onyx','Vega','Rhea','Dax','Zero','Lux','Kade','Jade','Soren','Luna','Mako','Ash','Siren','Voss','Nix','Rune','Skye','Jett','Aria'];
 const surnames=['Neon','Cipher','Chrome','Flux','Wraith','Circuit','Pulse','Strix','Vector','Ghost','Volt','Obsidian','Specter','Drift','Zenith','Void','Blade','Quartz','Nexus','Arc','Vortex','Haze','Storm','Frost','Nova','Ember','Sonic','Rift','Iron','Byte'];
 const faces=['Rosto anguloso','Rosto oval','Mandíbula larga','Traços delicados','Rosto quadrado','Traços marcantes','Rosto triangular','Maçãs altas','Rosto alongado','Queixo arredondado','Traços fortes','Rosto simétrico'];
 const hair=['Cabelo raspado','Undercut','Tranças','Cabelo longo','Corte militar','Mohawk','Cabelo curto ondulado','Dreadlocks','Cabelo assimétrico','Coque alto'];
 const outfits=['Jaqueta tática','Sobretudo tecnológico','Colete blindado','Traje urbano','Armadura modular','Macacão de infiltração','Casaco de fibra','Traje de engenharia','Exoesqueleto leve','Jaqueta de corrida'];
 const implants=['Visor ocular','Prótese de braço','Interface neural','Olhos cibernéticos','Placa torácica','Implante auditivo','Mão biônica','Sem implante visível'];
 const palettes=['Grafite / ciano','Preto / violeta','Aço / âmbar','Marinho / azul','Cinza / vermelho','Carvão / verde','Prata / rosa','Branco / índigo'];
 const accessories=['Sem acessório','Óculos estreitos','Visor panorâmico','Respirador','Máscara tática','Comunicador auricular','Faixa de cabeça','Capacete aberto','Capacete fechado','Monóculo','Proteção mandibular','Fone neural'];
 const cuts=['Jaqueta tática','Sobretudo tecnológico','Colete blindado','Traje urbano','Armadura modular','Macacão de infiltração','Casaco de fibra','Traje de engenharia','Exoesqueleto leve','Jaqueta de corrida','Jaqueta de lapela','Colete utilitário','Casaco com gola alta','Colete de patrulha','Armadura segmentada','Traje de segurança','Casaco com capuz','Uniforme técnico','Armadura torácica','Jaqueta com faixas'];
 const roles=[{name:'Assalto',mod:[0,18,-5,2,4,0]},{name:'Guardião',mod:[180,-8,18,-10,0,-1]},{name:'Infiltrador',mod:[-80,5,-4,18,3,5]},{name:'Tático',mod:[40,4,5,4,1,1]},{name:'Especialista',mod:[0,2,0,9,6,2]},{name:'Batedor',mod:[-30,0,-2,14,1,6]}];
 const hash=(n)=>{n=Math.imul(n^(n>>>16),0x7feb352d);n=Math.imul(n^(n>>>15),0x846ca68b);return (n^(n>>>16))>>>0;};
 const statsKeys=['vida','ataque','defesa','velocidade','critico','esquiva'];
 const seen=new Set(),characters=[];let index=0;
 for(let tier=0;tier<tiers.length;tier++)for(let j=0;j<tiers[tier].count;j++){
  const i=index++,seed=hash(i+1),role=roles[seed%roles.length],variant=(i*997+137)%1200;
  let stats;
  // Stable per-profile variation; bounded illustrative attributes, not final balance.
  for(let attempt=0;;attempt++){
   const h=hash(seed+attempt*7919),delta=k=>hash(h+k*2654435761);
   const v=[720+tier*190+delta(1)%150,65+tier*18+delta(2)%18,45+tier*15+delta(3)%14,70+tier*5+delta(4)%20,5+tier*2+delta(5)%6,4+tier+delta(6)%5].map((x,k)=>Math.max(1,x+role.mod[k]));
   const key=v.join(':');if(!seen.has(key)){seen.add(key);stats=Object.freeze({...Object.fromEntries(statsKeys.map((k,n)=>[k,v[n]])),mana:160+tier*65+hash(seed+12345)%81+([15,0,20,30,50,10][seed%roles.length])});break;}
   if(attempt>1000)throw Error('Catalogue stat collision');
  }
  const faceIndex=variant%12,hairIndex=Math.floor(variant/12)%10,outfitIndex=Math.floor(variant/120)%10+10*(hash(seed+7)%2),implantIndex=hash(seed+3)%implants.length,accessoryIndex=hash(seed+8)%accessories.length;
  const visual=Object.freeze({model:variant%3,face:faceIndex,hair:hairIndex,outfit:outfitIndex,implant:implantIndex,accessory:accessoryIndex,personal:Math.floor(variant/30)%10,accent:Math.floor(variant/300)%4});
  const appearance=Object.freeze({face:faces[faceIndex],hair:hair[hairIndex],outfit:cuts[outfitIndex],implant:implants[implantIndex],accessory:accessories[accessoryIndex],palette:palettes[hash(seed+4)%palettes.length],body:visual.model,hue:hash(seed+6)%360,visual});
  characters.push(Object.freeze({id:'CP-'+String(i+1).padStart(4,'0'),name:given[i%40]+' '+surnames[Math.floor(i/40)],rarity:tier,role:role.name,stats,appearance}));
 }
 const sprite=(id,frame=0)=>typeof id==='string'&&/^CP-\d{4}$/.test(id)&&Number(id.slice(3))>=1&&Number(id.slice(3))<=1200&&Number.isInteger(frame)&&frame>=0&&frame<8?'assets/sprites/characters/'+id+'-'+frame+'.png':null;
 const api=Object.freeze({version:'2.0-six-tier-preview',sprite,tiers,characters:Object.freeze(characters),get:id=>characters.find(c=>c.id===id)||null,filter:(tier,query='')=>{const q=String(query).trim().toLowerCase();return characters.filter(c=>(tier===null||c.rarity===tier)&&(!q||(c.id+' '+c.name+' '+c.role).toLowerCase().includes(q)));}});
 root.CCCharacterCatalogV2=api;
})(globalThis);
