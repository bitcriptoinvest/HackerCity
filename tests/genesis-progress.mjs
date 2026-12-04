import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const s=readFileSync(new URL('../chain.js',import.meta.url),'utf8');
const a=s.indexOf('const GENESIS_GOAL='),b=s.indexOf('function genesisUsdText',a);
const ctx=vm.createContext({});vm.runInContext(s.slice(a,b),ctx);
assert.equal(ctx.genesisProgress(0n),0);
assert.equal(ctx.genesisProgress(5_000_000_000n),50);
assert.equal(ctx.genesisProgress(6_000_000_000n),60);
assert.equal(ctx.genesisProgress(4_000_000_000n),40);
assert.equal(ctx.genesisProgress(10_000_000_000n),100);
assert.equal(ctx.genesisProgress(12_000_000_000n),100);
assert.throws(()=>ctx.genesisProgress(-1n));
const levels=[[100_000_001n,800],[250_000_000n,1600],[500_000_000n,2400],[1_000_000_000n,3200],[2_500_000_000n,4000],[5_000_000_000n,4800]];
let previous=0;
for(const [threshold,bps] of levels){
 assert.equal(ctx.genesisTierBps(threshold-1n),previous);
 assert.equal(ctx.genesisTierBps(threshold),bps);
 previous=bps;
}
assert.equal(ctx.genesisTierBps(0n),0);
assert.equal(ctx.genesisTierBps(99_000_000n),0);
assert.throws(()=>ctx.genesisTierBps(-1n));
assert.equal(ctx.genesisRequiredUsdi(1000000000n,150000000n),150000000n);
assert.equal(ctx.genesisRequiredUsdi(500000000n,150000000n),75000000n);
assert.equal(ctx.genesisRequiredUsdi(2000000000n,150000000n),300000000n);
assert.throws(()=>ctx.genesisRequiredUsdi(0n,150000000n));
assert.throws(()=>ctx.genesisRequiredUsdi(1000000000n,0n));
assert.throws(()=>ctx.genesisRequiredUsdi(1n,1n));
const q=s.indexOf('function genesisWithdrawQuote('),z=s.indexOf('function genesisPercentShares(',q);
vm.runInContext(s.slice(q,z),ctx);
assert.equal(ctx.genesisDepositShares(1000000000n,150000000n,150000000n,[4000000000n,10000000000n],{community:0n,total:0n}),300000000n);
assert.deepEqual(Array.from(ctx.genesisWithdrawQuote(25n,100n,1000n,300n)),[250n,75n]);
assert.throws(()=>ctx.genesisWithdrawQuote(101n,100n,1000n,300n));
assert.throws(()=>ctx.genesisWithdrawQuote(1n,100n,1n,1n));
const r=readFileSync(new URL('../contracts/programs/hc_store/src/lib.rs',import.meta.url),'utf8');
assert.match(r,/const GENESIS_REDEMPTION_READY:bool=false;/);
assert.match(r,/pub fn set_genesis_enabled[\s\S]*?require!\(!enabled,/);
console.log('Genesis progress increases/decreases and old donation mode blocked.');

const els={genesisAmount:{value:'0,1'},genesisUsdiAmount:{value:''},genesisDepositTotal:{},genesisDepositReason:{},genesisFundingBalance:{}},btn={disabled:true};
const pctx=vm.createContext({document:{getElementById:id=>els[id]},body:{querySelector:()=>btn},connected:'wallet',busy:false,genesisReserves:null,amount:n=>String(n),dexFmt:n=>String(n),genesisUsdText:n=>String(n),genesisRequiredUsdi:ctx.genesisRequiredUsdi});
const u=s.indexOf('const dexUnits='),v=s.indexOf('const dexFmt=',u);
vm.runInContext(s.slice(u,v)+s.slice(s.indexOf('function genesisPaintPair(){'),s.indexOf('function genesisPaintWithdrawal(){')),pctx);
const ready={address:'wallet',mission:{enabled:true},paused:false,price:150000000n,balances:[100000000n,15000000n],canDeposit:true};
function check(snapshot,reason,disabled=true){pctx.genesisReserves=snapshot;pctx.genesisPaintPair();assert.equal(btn.disabled,disabled);assert.match(els.genesisDepositReason.textContent,reason);}
check(null,/Consultando missão/);
check({...ready,mission:null},/não inicializada/);
check({...ready,paused:true},/Economia pausada/);
check({...ready,mission:{enabled:false}},/Aportes desativados/);
check({...ready,price:null,priceError:'Oráculo desatualizado'},/Oráculo desatualizado/);
check({...ready,balances:null,balanceError:'Cofre SOL inválido'},/Cofre SOL inválido/);
check({...ready,balances:[0n,0n]},/Falta no saldo interno/);
check({...ready,balances:[100000000n,0n]},/USDI/);
els.genesisAmount.value='';check(ready,/Informe a quantidade/);
els.genesisAmount.value='-1';check(ready,/Quantidade inválida/);
els.genesisAmount.value='0,1';check(ready,/Aporte disponível/,false);assert.equal(els.genesisUsdiAmount.value,'15000000');
pctx.busy=true;check(ready,/Outra operação/);pctx.busy=false;
check({...ready,address:'other'},/Consultando missão/);
console.log('Genesis contribution gate: 13 cases approved.');

// Existing position must accept further deposits without creating a second position.
// Fixtures use a constant oracle quote and no swaps between deposits.
const price2=150000000n,sol2=100000000n,usdi2=15000000n;
let reserves2=[4000000000n,10000000000n],mission2={community:0n,total:0n},position2=0n;
for(let i=0;i<3;i++){
 const shares2=ctx.genesisDepositShares(sol2,usdi2,price2,reserves2,mission2);
 assert.equal(shares2,30000000n);
 const nav2=reserves2[0]*price2/1000000000n+reserves2[1];
 mission2={community:mission2.community+shares2,total:(mission2.community===0n?nav2:mission2.total)+shares2};
 position2+=shares2;reserves2=[reserves2[0]+sol2,reserves2[1]+usdi2];
}
assert.equal(position2,90000000n);
assert.equal(mission2.community,90000000n);
assert.deepEqual(Array.from(ctx.genesisWithdrawQuote(position2,mission2.total,...reserves2)),[position2*reserves2[0]/mission2.total,position2*reserves2[1]/mission2.total]);
const handler=s.slice(s.indexOf("const genesisAdmin=data.admin"),s.indexOf("setInterval(()=>void genesisRefresh()",s.indexOf("const genesisAdmin=data.admin")));
assert.match(handler,/if\(!fresh\.principal\)ixs\.push/);
assert.match(handler,/quoteChanged\?'Cotação atualizada/);
assert.match(handler,/resultOut\.textContent=String\(err\.message\|\|err\)/);
assert.doesNotMatch(handler,/if\(requestedUsdi!==amount\(usdi\)\)throw/);
assert.match(handler,/if\(field&&field\.value===requestedSol\)field\.value=''/);
console.log('Genesis repeated deposits, requote confirmation and persistent operation status checks passed.');

// Internal redemption must use canonical player vaults, with no external ATA instruction.
const internal=r.slice(r.indexOf('pub fn withdraw_genesis_internal('),r.indexOf('// Administrative withdrawals',r.indexOf('pub fn withdraw_genesis_internal(')));
assert.match(internal,/Context<DepositGenesisInternal>/);
assert.match(internal,/let personal_sol=ctx\.accounts\.personal_sol\.to_account_info\(\)/);
assert.match(internal,/\*\*personal_sol\.try_borrow_mut_lamports\(\)\?=after/);
assert.match(internal,/to:ctx\.accounts\.personal_usdi\.to_account_info\(\)/);
assert.doesNotMatch(internal,/ctx\.accounts\.destination|ctx\.accounts\.owner\.to_account_info/);
assert.match(internal,/out_sol>=min_sol&&out_usdi>=min_usdi/);
assert.doesNotMatch(internal,/read_sol_usd|mission\.enabled|config\.paused/);
assert.match(s,/dexIx\(c,'withdraw_genesis_internal',genesisInternalKeys\(c,p,lab\)/);
assert.doesNotMatch(s,/dexIx\(c,'withdraw_genesis_liquidity'/);
assert.match(r,/seeds=\[b"personal-sol",player\.key\(\)\.as_ref\(\)\],bump\)\] pub personal_sol/);
assert.match(r,/seeds=\[b"personal-usdi",player\.key\(\)\.as_ref\(\)\],bump,token::mint=mint,token::authority=config\)\] pub personal_usdi/);
console.log('Genesis internal redemption destinations and safeguards checked.');

// Reject pre-operation refreshes and keep the buttons gated until post-operation reads finish.
assert.match(s,/const version=\+\+genesisRefreshVersion/);
assert.match(s,/valid=\(\)=>version===genesisRefreshVersion/);
assert.match(handler,/\+\+genesisRefreshVersion;genesisReading=false;genesisReserves=null/);
assert.match(handler,/btn\.disabled=true;await genesisRefresh\(true\);void syncWalletCity\(\)/);
assert.match(handler,/genesisPrincipalBounds\(usdi,funds\[1\]\)/);
assert.equal(ctx.genesisRequiredUsdi(100000000n,150010000n),15001000n);
console.log('Genesis post-operation refresh, stale-response invalidation and pre-sign quote guard verified.');

const pc=vm.createContext({});vm.runInContext(s.slice(u,v)+s.slice(s.indexOf('function genesisPrincipalQuote('),s.indexOf('function genesisWithdrawQuote(')),pc);
const principal={sol:2000000000n,usdi:252153190n,active:504306380n};
const half=pc.genesisPrincipalQuote('50',principal);assert.equal(half.sol,1000000000n);assert.equal(half.usdi,126076595n);
const full=pc.genesisPrincipalQuote('100',principal);assert.equal(full.sol,principal.sol);assert.equal(full.usdi,principal.usdi);
assert.throws(()=>pc.genesisPrincipalQuote('101',principal));
const bounds=pc.genesisPrincipalBounds(15000000n,20000000n);assert.equal(bounds.min,14925000n);assert.equal(bounds.max,15075000n);
assert.match(handler,/deposit_genesis_principal/);assert.match(handler,/withdraw_genesis_principal/);assert.match(handler,/fresh\.mission\.community!==0n/);
console.log('Genesis protected principal: exact full/partial return, bounded quote and legacy gate verified.');

assert.match(handler,/migrate_genesis_creator_principal/);
assert.match(handler,/m\.community!==265335495n/);
assert.match(r,/fn genesis_creator_migration_amount/);
assert.match(r,/Ok\(\(2_000_000_000,132_673_276\)\)/);
console.log('Genesis audited creator migration: exact snapshot and dedicated instruction checked.');

assert.match(s,/zip\.size!==356717/);
assert.match(s,/e82ce490278f4b767cea6a8e62fc1ebc3232953a642653e0b23f52f6ae1dc5b6/);
