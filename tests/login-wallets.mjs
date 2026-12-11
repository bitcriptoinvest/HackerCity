import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../chain.js',import.meta.url),'utf8');
const helpers=source.slice(source.indexOf('function loginWalletFormat('),source.indexOf('const loginPendingCache='));
const owner={toString:()=> 'owner'};
class Legacy{constructor(opts){this.opts=opts;}add(...ixs){this.ixs=ixs;return this;}compileMessage(){return {format:'legacy'};}}
class Message{constructor(opts){this.opts=opts;}compileToV0Message(){return {format:'v0',instructions:this.opts.instructions};}}
class Versioned{constructor(message){this.message=message;}}
const ctx=vm.createContext({HC_LOGIN_SOLFLARE_PRIORITY_MICRO:1000,walletProvider:()=>null,hcWalletKind:p=>p.kind,hcWalletAssert:(p,o)=>assert.equal(o,owner),boxDeadline:p=>p,solanaWeb3:{Transaction:Legacy,TransactionMessage:Message,VersionedTransaction:Versioned,ComputeBudgetProgram:{setComputeUnitLimit:o=>o,setComputeUnitPrice:o=>o}}});
vm.runInContext(helpers,ctx);
let blockCommitment=null,blockCheck=null;
const c={owner,r:{getLatestBlockhash:async commitment=>{blockCommitment=commitment;return {blockhash:'test',lastValidBlockHeight:1};},isBlockhashValid:async(hash,options)=>{blockCheck=[hash,options.commitment];return {value:true};}}};
for(const [kind,format] of [['brave','v0'],['phantom','legacy'],['solflare','v0']]){
 const result=await ctx.loginTransaction(c,{ixs:[{test:'register'}]},{kind});
 assert.equal(result.format,format);assert.equal(result.message.format,format);
 assert.equal(blockCommitment,kind==='solflare'?'finalized':'confirmed');
 if(kind==='solflare')assert.deepEqual(blockCheck,['test','finalized']);
 const instructions=format==='v0'?result.message.instructions:result.tx.ixs;
 assert.equal(instructions[1].microLamports,kind==='solflare'?1000:0);
 const bytes=new Uint8Array(64);bytes[63]=1;
 const signed=format==='v0'?{signatures:[bytes]}:{serializeMessage(){},signature:bytes};
 assert.equal(ctx.loginSignatureId(signed),'1'.repeat(63)+'2');
}
assert.throws(()=>ctx.loginSignatureId({signatures:[new Uint8Array(64)]}));
assert.throws(()=>ctx.loginSignatureId({signature:new Uint8Array(2),serializeMessage(){}}));
await assert.rejects(ctx.loginTransaction({owner,r:{...c.r,isBlockhashValid:async()=>({value:false})}},{ixs:[]},{kind:'solflare'}),/bloco finalizado da Devnet/);
console.log('Login wallet format and signature tests passed (Brave, Phantom, Solflare).');

const preflight=source.slice(source.indexOf('async function loginRead('),source.indexOf('async function loginPlan('));
const readCtx=vm.createContext({boxDeadline:p=>p,setTimeout:fn=>fn()});
vm.runInContext(preflight,readCtx);
let calls=0;
assert.equal(await readCtx.loginRead(async()=>{if(++calls===1)throw Error('RPC timeout');return 'ok';},'Consulta',()=>true),'ok');
assert.equal(calls,2);
calls=0;
await assert.rejects(readCtx.loginRead(async()=>{calls++;throw Error('Configuração oficial inválida.');},'Consulta',()=>true),/inválida/);
assert.equal(calls,1);
calls=0;
await assert.rejects(readCtx.loginRead(async()=>{calls++;throw Error('RPC timeout');},'Consulta',()=>true),/indisponível/);
assert.equal(calls,2);
await assert.rejects(readCtx.loginRead(async()=>{throw Error('Unexpected read');},'Consulta',()=>false),/Carteira alterada/);
console.log('Login preflight retry tests passed');

const signing=source.slice(source.indexOf('async function hcSignWallet('),source.indexOf('async function send('));
const payer={equals:()=>true};
const msg=Uint8Array.of(1,2,3);
const goodSignature=Uint8Array.from({length:64},()=>1);
const mk=(bytes=msg,signatures=[goodSignature])=>({message:{staticAccountKeys:[payer],header:{numRequiredSignatures:1},serialize:()=>bytes},signatures,serialize:()=>Uint8Array.of(1)});
const sigCtx=vm.createContext({walletProvider:()=>null,hcWalletAssert:()=>{},pk:()=>payer,boxDeadline:p=>p,hcWalletLabel:()=> 'Solflare Wallet',equal:(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i])});
vm.runInContext(signing,sigCtx);
const good=mk();
assert.equal(await sigCtx.hcSignWallet(mk(),owner,{signTransaction:async()=>good}),good);
await assert.rejects(sigCtx.hcSignWallet(mk(),owner,{signTransaction:async()=>mk(Uint8Array.of(1,2,4))}),/alterou a mensagem/);
await assert.rejects(sigCtx.hcSignWallet(mk(),owner,{signTransaction:async()=>({serializeMessage:()=>msg,serialize(){}})}),/alterou o formato/);
await assert.rejects(sigCtx.hcSignWallet(mk(),owner,{signTransaction:async()=>mk(msg,[new Uint8Array(64)])}),/Assinatura incompleta/);
console.log('Versioned signing integrity tests passed');

import * as web3 from '@solana/web3.js';
const policySource=source.slice(source.indexOf('const HC_LOGIN_SOLFLARE_PRIORITY_MICRO='),source.indexOf('async function send('));
const kp=web3.Keypair.generate(),destination=web3.Keypair.generate().publicKey;
const bh=web3.Keypair.generate().publicKey.toBase58();
const ctxReal=vm.createContext({Uint8Array,DataView,walletProvider:()=>null,hcWalletAssert:()=>{},hcWalletKind:p=>p.kind,pk:x=>new web3.PublicKey(x),boxDeadline:p=>p,hcWalletLabel:()=> 'Solflare Wallet',equal:(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]),solanaWeb3:web3});
vm.runInContext(policySource,ctxReal);
function realTx(price=1000,units=1000000,dest=destination,lamports=1,hash=bh,extra=[]){
 const instructions=[web3.ComputeBudgetProgram.setComputeUnitLimit({units}),web3.ComputeBudgetProgram.setComputeUnitPrice({microLamports:price}),web3.SystemProgram.transfer({fromPubkey:kp.publicKey,toPubkey:dest,lamports}),...extra];
 return new web3.VersionedTransaction(new web3.TransactionMessage({payerKey:kp.publicKey,recentBlockhash:hash,instructions}).compileToV0Message());
}
function providerFor(tx,kind='solflare'){return {kind,signTransaction:async()=>{tx.sign([kp]);return tx;}};}
const allow={solflareLoginPriority:true};
for(const [price,units] of [[0,1000000],[1000,1000000],[10000,1000000],[10001,1000000],[100000,1000000],[1000000,1000000],[500,900000],[7000,1400000],[714285,1400000]]){
 const signed=realTx(price,units);
 assert.equal(await ctxReal.hcSignWallet(realTx(),kp.publicKey,providerFor(signed),allow),signed);
}
const reordered=realTx(500,900000);
[reordered.message.compiledInstructions[0],reordered.message.compiledInstructions[1]]=[reordered.message.compiledInstructions[1],reordered.message.compiledInstructions[0]];
assert.equal(await ctxReal.hcSignWallet(realTx(),kp.publicKey,providerFor(reordered),allow),reordered);
for(const bad of [
 realTx(1000001),realTx(1000000,1000001),realTx(714286,1400000),realTx(500,0),realTx(500,1400001),realTx(500,1000000,web3.Keypair.generate().publicKey),
 realTx(500,1000000,destination,2),realTx(500,1000000,destination,1,web3.Keypair.generate().publicKey.toBase58()),
 realTx(500,1000000,destination,1,bh,[web3.ComputeBudgetProgram.setComputeUnitPrice({microLamports:1})])
]){
 await assert.rejects(ctxReal.hcSignWallet(realTx(),kp.publicKey,providerFor(bad),allow),/alterou a mensagem/);
}
await assert.rejects(ctxReal.hcSignWallet(realTx(),kp.publicKey,providerFor(realTx(500)),{}),/alterou a mensagem/);
await assert.rejects(ctxReal.hcSignWallet(realTx(),kp.publicKey,providerFor(realTx(500),'brave'),allow),/alterou a mensagem/);
await assert.rejects(ctxReal.hcSignWallet(realTx(),kp.publicKey,providerFor(realTx(1000001)),allow),/0,001000001 SOL solicitados; máximo 0,001000000 SOL de teste/);
await assert.rejects(ctxReal.hcSignWallet(realTx(),kp.publicKey,providerFor(realTx(500,1400001)),allow),/limite computacional inválido/);
await assert.rejects(ctxReal.hcSignWallet(realTx(),kp.publicKey,providerFor(realTx(500,1000000,destination,2)),allow),/outros dados da transação/);
console.log('Solflare onboarding: bounded price and compute limit changes passed; rejects fee cap violations, invalid limits, changed recipients, instructions, blockhash and duplicate budget instructions.');

let reviewCalls=0;
const highFeeTx=realTx(5000000);
const explicitReview={...allow,confirmSolflareFee:async (tx,fee)=>{
 reviewCalls++;assert.equal(tx,highFeeTx);assert.equal(fee,5000000n);return true;
}};
assert.equal(await ctxReal.hcSignWallet(realTx(),kp.publicKey,providerFor(highFeeTx),explicitReview),highFeeTx);
assert.equal(reviewCalls,1);
await assert.rejects(ctxReal.hcSignWallet(realTx(),kp.publicKey,providerFor(realTx(5000000)),{...allow,confirmSolflareFee:async()=>false}),/Autorização cancelada/);
await assert.rejects(ctxReal.hcSignWallet(realTx(),kp.publicKey,providerFor(realTx(5000000,1000000,destination,2)),{...allow,confirmSolflareFee:async()=>{throw Error('must not ask');}}),/outros dados da transação/);
await assert.rejects(ctxReal.hcSignWallet(realTx(),kp.publicKey,providerFor(realTx(5000000),'brave'),{...allow,confirmSolflareFee:async()=>{throw Error('must not ask');}}),/alteração não autorizada/);
await assert.rejects(ctxReal.hcSignWallet(realTx(),kp.publicKey,providerFor(realTx(5000000)),{...allow,confirmSolflareFee:async tx=>{tx.signatures[0][0]^=1;return true;}}),/mudou durante a confirmação/);
const lowFeeTx=realTx(10000);
assert.equal(await ctxReal.hcSignWallet(realTx(),kp.publicKey,providerFor(lowFeeTx),{...allow,confirmSolflareFee:async()=>{throw Error('unexpected extra review');}}),lowFeeTx);
assert.match(source,/getFeeForMessage\(signedTx\.message,'confirmed'\)/);
assert.match(source,/total>BigInt\(balance\)/);
assert.match(source,/Confirmar taxa e cadastrar/);
assert.match(source,/simulateTransaction\(signed,\{sigVerify:true,commitment:'confirmed'\}\)/);
console.log('Solflare: exact signed high-fee review accepts explicit consent only; rejects cancellation, tampering and other-wallet changes.');

const standardAccount={address:kp.publicKey.toBase58(),chains:['solana:devnet']};
let standardCalls=0,injectedCalls=0;
const standardWallet={name:'Solflare',chains:['solana:devnet'],accounts:[standardAccount],features:{'solana:signTransaction':{
 supportedTransactionVersions:[0],
 signTransaction:async input=>{
  standardCalls++;assert.equal(input.chain,'solana:devnet');assert.equal(input.account,standardAccount);
  const tx=web3.VersionedTransaction.deserialize(input.transaction);tx.sign([kp]);return [{signedTransaction:tx.serialize()}];
 }
}}};
const injected={kind:'solflare',signTransaction:async tx=>{injectedCalls++;tx.sign([kp]);return tx;}};
ctxReal.CCWalletStandard={get:()=>[standardWallet]};
const standardSigned=await ctxReal.hcSignWallet(realTx(),kp.publicKey,injected,allow);
assert.equal(standardCalls,1);assert.equal(injectedCalls,0);assert.ok(standardSigned.signatures[0].some(Boolean));
standardAccount.chains=['solana:mainnet'];
await assert.rejects(ctxReal.hcSignWallet(realTx(),kp.publicKey,injected,allow),/não anuncia suporte à Devnet/);
assert.equal(injectedCalls,0);
standardAccount.chains=['solana:devnet'];
const signStandard=standardWallet.features['solana:signTransaction'].signTransaction;
standardWallet.features['solana:signTransaction'].signTransaction=async()=>{throw Error('wallet refused');};
await assert.rejects(ctxReal.hcSignWallet(realTx(),kp.publicKey,injected,allow),/wallet refused/);
assert.equal(injectedCalls,0);
standardWallet.features['solana:signTransaction'].signTransaction=signStandard;
ctxReal.CCWalletStandard={get:()=>[]};
await ctxReal.hcSignWallet(realTx(),kp.publicKey,injected,allow);
assert.equal(injectedCalls,1);
console.log('Solflare: Wallet Standard explicitly uses Devnet; rejects wrong chain and never retries a refused signature.');

function permuteStaticKeys(tx,first,second){
 const m=tx.message,keys=m.staticAccountKeys;
 [keys[first],keys[second]]=[keys[second],keys[first]];
 const remap=i=>i===first?second:i===second?first:i;
 for(const ix of m.compiledInstructions){
  ix.programIdIndex=remap(ix.programIdIndex);
  ix.accountKeyIndexes=Array.from(ix.accountKeyIndexes,remap);
 }
 return tx;
}
const reorderedKeys=realTx(500,900000);
const firstReadonly=reorderedKeys.message.staticAccountKeys.length-reorderedKeys.message.header.numReadonlyUnsignedAccounts;
assert.ok(reorderedKeys.message.header.numReadonlyUnsignedAccounts>=2);
permuteStaticKeys(reorderedKeys,firstReadonly,firstReadonly+1);
assert.equal(await ctxReal.hcSignWallet(realTx(),kp.publicKey,providerFor(reorderedKeys),allow),reorderedKeys);
const changedPermission=realTx(500,900000);
changedPermission.message.header.numReadonlyUnsignedAccounts--;
await assert.rejects(ctxReal.hcSignWallet(realTx(),kp.publicKey,providerFor(changedPermission),allow),/outros dados da transação/);
const alternatePayer=web3.Keypair.generate();
const changedPayer=realTx(500,900000,alternatePayer.publicKey);
permuteStaticKeys(changedPayer,0,1);
changedPayer.sign([alternatePayer]);
await assert.rejects(ctxReal.hcSignWallet(realTx(1000,1000000,alternatePayer.publicKey),kp.publicKey,{kind:'solflare',signTransaction:async()=>changedPayer},allow),/outros dados da transação/);
await assert.rejects(ctxReal.hcSignWallet(realTx(),kp.publicKey,providerFor(changedPayer),allow),/SF-ASSINATURA/);
const extraKey=realTx(500,900000);
extraKey.message.staticAccountKeys.push(web3.Keypair.generate().publicKey);
extraKey.message.header.numReadonlyUnsignedAccounts++;
await assert.rejects(ctxReal.hcSignWallet(realTx(),kp.publicKey,providerFor(extraKey),allow),/outros dados da transação/);
console.log('Solflare: accepts only equivalent account-index permutations; rejects changed payer, permissions and additional keys.');

let gameSimulations=0,gameSigns=0,gameConfirmations=0;
const gameRpc={getGenesisHash:async()=> 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1',isBlockhashValid:async(hash,opts)=>{assert.equal(hash,bh);assert.equal(opts.commitment,'finalized');return {value:true};},getFeeForMessage:async()=>({value:5005000}),getBalance:async()=>100000000,simulateTransaction:async(tx,opts)=>{gameSimulations++;assert.equal(opts.sigVerify,true);assert.equal(opts.commitment,'confirmed');assert.equal(tx.message.recentBlockhash,bh);return {value:{err:null}};}};
ctxReal.confirm=()=>{gameConfirmations++;return true;};
function gameLegacy(){
 return new web3.Transaction({feePayer:kp.publicKey,blockhash:bh,lastValidBlockHeight:123}).add(web3.ComputeBudgetProgram.setComputeUnitLimit({units:400000}),web3.ComputeBudgetProgram.setComputeUnitPrice({microLamports:0}),web3.SystemProgram.transfer({fromPubkey:kp.publicKey,toPubkey:destination,lamports:1}));
}
const gameProvider={kind:'solflare',signTransaction:async tx=>{gameSigns++;assert.equal(tx.message.version,0);assert.equal(tx.message.recentBlockhash,bh);const msg=web3.TransactionMessage.decompile(tx.message);msg.instructions[1]=web3.ComputeBudgetProgram.setComputeUnitPrice({microLamports:12500000});const changed=new web3.VersionedTransaction(msg.compileToV0Message());changed.sign([kp]);return changed;}};
const gameSigned=await ctxReal.hcSignGameTx(gameLegacy(),kp.publicKey,gameProvider,gameRpc);
assert.equal(gameSigned.message.version,0);assert.equal(gameSigns,1);assert.equal(gameConfirmations,1);assert.equal(gameSimulations,1);
ctxReal.confirm=()=>false;
await assert.rejects(ctxReal.hcSignGameTx(gameLegacy(),kp.publicKey,gameProvider,gameRpc),/Autorização cancelada/);
assert.equal(gameSimulations,1);
await assert.rejects(ctxReal.hcSignGameTx(gameLegacy(),kp.publicKey,gameProvider,{...gameRpc,getGenesisHash:async()=> 'mainnet'}),/Somente Devnet/);
await assert.rejects(ctxReal.hcSignGameTx(gameLegacy(),kp.publicKey,gameProvider,{...gameRpc,isBlockhashValid:async()=>({value:false})}),/Bloco finalizado/);
assert.equal(gameSigns,2);
ctxReal.confirm=()=>true;
await assert.rejects(ctxReal.hcSignGameTx(gameLegacy(),kp.publicKey,gameProvider,{...gameRpc,simulateTransaction:async()=>({value:{err:'InsufficientFundsForFee'}})}),/Simulação da transação assinada falhou/);
const phantomTx=gameLegacy();
assert.equal(await ctxReal.hcSignGameTx(phantomTx,kp.publicKey,{kind:'phantom',signTransaction:async tx=>{tx.sign(kp);return tx;}},{}),phantomTx);
assert.match(source,/const signature=loginSignatureId\(signed\)/);
console.log('Shared game transactions: Solflare v0, finalized Devnet hash, explicit high-fee consent, signed simulation, and unchanged Phantom flow passed.');

const {default:rpcRelay}=await import('../api/devnet-rpc.js');
const gameProgram=new web3.PublicKey('7CeVcqbzf9tvemcu4zoz3UhVVkfm2qNRkzWK9FRHN9ZP');
const gameConfig=new web3.PublicKey('6jCXDTTviBHyAoj1BWNRUuXyumVAf9m7yoTN81KQLmwp');
const relayIx=new web3.TransactionInstruction({programId:gameProgram,keys:[{pubkey:kp.publicKey,isSigner:true,isWritable:true},{pubkey:gameConfig,isSigner:false,isWritable:false}],data:Buffer.from([1,2,3])});
const relayLegacy=new web3.Transaction({feePayer:kp.publicKey,recentBlockhash:bh}).add(relayIx);
relayLegacy.sign(kp);
const relayV0=new web3.VersionedTransaction(new web3.TransactionMessage({payerKey:kp.publicKey,recentBlockhash:bh,instructions:[relayIx]}).compileToV0Message());
relayV0.sign([kp]);
for(const raw of [relayLegacy.serialize(),relayV0.serialize()]){
 const input=Buffer.from(raw).toString('base64');
 assert.equal(rpcRelay.validateSigned([input,{encoding:'base64'}]),null);
 const tampered=Buffer.from(raw);tampered[1]^=1;
 assert.match(rpcRelay.validateSigned([tampered.toString('base64'),{encoding:'base64'}]),/Assinatura/);
 assert.equal(rpcRelay.validateSigned([input,{encoding:'base64',skipPreflight:true}]),'Simulação obrigatória');
}
console.log('Helius relay accepts signed legacy and v0 game transactions and rejects tampering.');

 // A valid signed transaction must not be rejected based on slot or program list.
 for(let slot=0;slot<24;slot++){
  const ix=new web3.TransactionInstruction({programId:gameProgram,keys:[{pubkey:kp.publicKey,isSigner:true,isWritable:true},{pubkey:gameConfig,isSigner:false,isWritable:false}],data:Buffer.from([slot])});
  const t=new web3.Transaction({feePayer:kp.publicKey,recentBlockhash:bh}).add(ix);t.sign(kp);
  assert.equal(rpcRelay.validateSigned([t.serialize().toString('base64'),{encoding:'base64'}]),null,'slot '+(slot+1));
 }
 const extraProgram=web3.Keypair.generate().publicKey;
 const otherIx=new web3.TransactionInstruction({programId:extraProgram,keys:[{pubkey:kp.publicKey,isSigner:true,isWritable:true}],data:Buffer.from([9])});
 const otherTx=new web3.VersionedTransaction(new web3.TransactionMessage({payerKey:kp.publicKey,recentBlockhash:bh,instructions:[otherIx]}).compileToV0Message());otherTx.sign([kp]);
 assert.equal(rpcRelay.validateSigned([Buffer.from(otherTx.serialize()).toString('base64'),{encoding:'base64'}]),null);
 console.log('Relay signed message validation covers all 24 slot payloads and additional Devnet programs.');
