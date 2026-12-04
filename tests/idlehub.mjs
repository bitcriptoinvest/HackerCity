import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {Readable} from 'node:stream';
import handler from '../api/idlehub.js';
const key='ih_'+'a'.repeat(40);
process.env.IDLEHUB_JOGO='cybercity';
process.env.IDLEHUB_CHAVE=key;
// Isolate test fixtures from deployment configuration: never send a real vote payout during a build.
process.env.IDLEHUB_REWARD_ENABLED='false';
delete process.env.IDLEHUB_REWARD_SIGNER_JSON;
delete process.env.IDLEHUB_REWARD_PUBLIC_KEY;
const hmac=x=>createHmac('sha256',key).update(x).digest('hex');
async function call(body,opts={},target=handler){
 const raw=Buffer.from(typeof body==='string'?body:JSON.stringify(body));
 const moment=String(opts.moment??Math.floor(Date.now()/1000));
 const req=Readable.from([raw]);req.method=opts.method??'POST';
 req.headers={'x-idlehub-momento':moment,'x-idlehub-assinatura':'sha256='+hmac(Buffer.concat([Buffer.from(moment+'.'),raw])),'x-idlehub-evento':'evt_test','idempotency-key':'evt_test',...opts.headers};
 let result;const res={setHeader(){},status(code){return {json(data){result={code,data};}}}};
 await target(req,res);return result;
}
const challenge={tipo:'verificacao',teste:true,desafio:'vrf_test'};
assert.deepEqual(await call(challenge),{code:200,data:{resposta:hmac('verificacao.vrf_test')}});
assert.equal((await call({tipo:'teste',teste:true})).code,200);
assert.equal((await call(challenge,{headers:{'x-idlehub-assinatura':'sha256='+'0'.repeat(64)}})).code,401);
assert.equal((await call(challenge,{moment:Math.floor(Date.now()/1000)-301})).code,401);
assert.equal((await call(challenge,{method:'GET'})).code,405);
assert.equal((await call('x'.repeat(65537))).code,413);
assert.equal((await call('{invalid')).code,400);
const vote={tipo:'voto',teste:false,jogo:'cybercity',evento:'evt_test',jogador:'434WAtCaHtNTnkuRuGf7shyyM3khH4ytDW3HXPL2JGkt'};
assert.equal((await call(vote)).code,503,'Never acknowledge an unpaid vote while disabled');
assert.equal((await call({...vote,jogador:'invalid'})).code,404);
assert.equal((await call(vote,{headers:{'idempotency-key':'evt_other'}})).code,400);
// Signed votes invoke payout, verification/test/invalid signatures never do.
let paidEvents=new Set(),paidCount=0;
const mock=handler.createHandler(async ({event,jogador})=>{
 if(paidEvents.has(event))return {status:409,body:{ok:true}};
 if(jogador!==vote.jogador)return {status:404,body:{erro:'jogador'}};
 paidEvents.add(event);paidCount++;return {status:200,body:{ok:true,premio:100}};
},()=> 'cybercity');
assert.equal((await call(challenge,{},mock)).code,200);assert.equal(paidCount,0);
assert.equal((await call({tipo:'teste',teste:true},{},mock)).code,200);assert.equal(paidCount,0);
assert.equal((await call(vote,{headers:{'x-idlehub-assinatura':'sha256='+'0'.repeat(64)}},mock)).code,401);assert.equal(paidCount,0);
assert.equal((await call({...vote,jogador:'11111111111111111111111111111111'},{},mock)).code,404);
assert.equal((await call(vote,{},mock)).code,200);assert.equal((await call(vote,{},mock)).data.ok,true);assert.equal((await call(vote,{},mock)).code,409);assert.equal(paidCount,1);
const {Keypair,SystemProgram,SystemInstruction}=await import('@solana/web3.js');
const reward=(await import('../lib/idlehub-reward.js')).default;
const signer=Keypair.generate().publicKey,receipt=await reward.receiptAddress(signer,'evt_test');
assert.equal((await reward.receiptAddress(signer,'evt_test')).toBase58(),receipt.toBase58());
assert.notEqual((await reward.receiptAddress(signer,'evt_other')).toBase58(),receipt.toBase58());
const source=reward.ata(signer,reward.MINT),dest=Keypair.generate().publicKey;
const ix=reward.payoutInstructions({signer,receipt,event:'evt_test',receiptAccount:null,rent:900000,source,destination:dest});
assert.equal(ix.length,3);assert.equal(SystemInstruction.decodeInstructionType(ix[1]),'AllocateWithSeed');assert.equal(SystemInstruction.decodeAllocateWithSeed(ix[1]).basePubkey.toBase58(),signer.toBase58());
assert.equal(ix[2].data.readBigUInt64LE(1),100000000n);assert.equal(ix[2].keys[2].pubkey.toBase58(),dest.toBase58());
const prefunded={owner:SystemProgram.programId,data:Buffer.alloc(0),lamports:900000};
assert.equal(reward.payoutInstructions({signer,receipt,event:'evt_test',receiptAccount:prefunded,rent:900000,source,destination:dest}).length,2);
assert.throws(()=>reward.payoutInstructions({signer,receipt,event:'evt_test',receiptAccount:{owner:reward.MEMO,data:Buffer.alloc(1),lamports:900000},rent:900000,source,destination:dest}));
delete process.env.IDLEHUB_CHAVE;
assert.equal((await call(challenge)).code,500);
console.log('IdleHub signed webhook, global event receipt, exact 100 HC, pre-funded receipt and disabled payments tests passed');
