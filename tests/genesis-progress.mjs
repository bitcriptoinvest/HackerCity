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
const r=readFileSync(new URL('../contracts/programs/hc_store/src/lib.rs',import.meta.url),'utf8');
assert.match(r,/const GENESIS_REDEMPTION_READY:bool=false;/);
assert.match(r,/pub fn set_genesis_enabled[\s\S]*?require!\(!enabled,/);
console.log('Genesis progress increases/decreases and old donation mode blocked.');
