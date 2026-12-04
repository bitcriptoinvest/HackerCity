import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const rs=readFileSync(new URL('../contracts/programs/hc_store/src/lib.rs',import.meta.url),'utf8');
const js=readFileSync(new URL('../chain.js',import.meta.url),'utf8');
const collect=rs.split('pub fn collect_hc(')[1].split('// Permissionless funding')[0];
assert.match(collect,/p\.internal_hc\.checked_add\(p\.pending_hc-game_fee\(p\.pending_hc\)\)/);
assert.ok(collect.indexOf('token::transfer_checked')<collect.indexOf('p.internal_hc=0'));
assert.match(collect,/to:ctx\.accounts\.personal\.to_account_info\(\)/);
assert.match(rs,/seeds=\[b"personal", player\.key\(\)\.as_ref\(\)\]/);
assert.match(js,/data-chain="collect">COLETAR HC/);
assert.doesNotMatch(js,/data-chain="(?:harvest|claim)"/);
assert.match(js,/dexIx\(c,'collect_hc'/);
console.log('Mining collection wiring checks passed');

 // Contract version probe regression: simulated RPC only; never signs or broadcasts.
const {runInNewContext}=await import('node:vm');
const probeSource=js.slice(js.indexOf('async function laboratoryMode('),js.indexOf('\nconst bonusKey='));
assert.ok(probeSource.includes('replaceRecentBlockhash:true'));
const ok={value:{err:null,logs:['Program log: Instruction: CheckLaboratoriesV1']}};
async function probe(responses){
 let reads=0,simulations=0;
 const owner={toString:()=> 'wallet'};
 const c={owner,config:{},r:{
  async getLatestBlockhash(commitment){assert.equal(commitment,'finalized');reads++;return {blockhash:'hash-'+reads};},
  async simulateTransaction(tx,options){assert.equal(options.replaceRecentBlockhash,true);assert.equal(options.sigVerify,false);assert.equal(options.commitment,'confirmed');const value=responses[simulations++];if(value instanceof Error)throw value;return value;}
 }};
 const fn=runInNewContext(probeSource+'\nlaboratoryMode',{
  connected:'wallet',walletProvider:()=>({publicKey:owner}),dexIx:async()=>({}),meta:x=>x,
  boxDeadline:p=>p,setTimeout:fn=>{fn();},solanaWeb3:{
   TransactionMessage:class{constructor(args){this.args=args;}compileToV0Message(){return this.args;}},
   VersionedTransaction:class{constructor(message){this.message=message;}}
  }
 });
 try{return {result:await fn(c),reads,simulations};}catch(e){return {error:e.message,reads,simulations};}
}
assert.deepEqual(await probe([ok]),{result:true,reads:1,simulations:1});
assert.deepEqual(await probe([{value:{err:'BlockhashNotFound',logs:[]}},new Error('RPC timeout'),ok]),{result:true,reads:3,simulations:3});
assert.deepEqual(await probe([{value:{err:{InstructionError:[0,{Custom:101}]},logs:['InstructionFallbackNotFound']}}]),{result:false,reads:1,simulations:1});
const unavailable=await probe([new Error('RPC timeout'),new Error('RPC timeout'),new Error('RPC timeout')]);
assert.equal(unavailable.simulations,3);assert.match(unavailable.error,/Nenhuma operação enviada nesta consulta.*RPC timeout/);
const unfunded=await probe([{value:{err:'AccountNotFound',logs:[]}}]);
assert.equal(unfunded.simulations,1);assert.match(unfunded.error,/AccountNotFound/);
console.log('Contract version probe regression passed');
