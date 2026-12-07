import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../chain.js',import.meta.url),'utf8');
const helpers=source.slice(source.indexOf('function loginWalletFormat('),source.indexOf('const loginPendingCache='));
const owner={toString:()=> 'owner'};
class Legacy{constructor(opts){this.opts=opts;}add(...ixs){this.ixs=ixs;return this;}compileMessage(){return {format:'legacy'};}}
class Message{constructor(opts){this.opts=opts;}compileToV0Message(){return {format:'v0',instructions:this.opts.instructions};}}
class Versioned{constructor(message){this.message=message;}}
const ctx=vm.createContext({walletProvider:()=>null,hcWalletKind:p=>p.kind,hcWalletAssert:(p,o)=>assert.equal(o,owner),boxDeadline:p=>p,solanaWeb3:{Transaction:Legacy,TransactionMessage:Message,VersionedTransaction:Versioned,ComputeBudgetProgram:{setComputeUnitLimit:o=>o,setComputeUnitPrice:o=>o}}});
vm.runInContext(helpers,ctx);
const c={owner,r:{getLatestBlockhash:async()=>({blockhash:'test',lastValidBlockHeight:1})}};
for(const [kind,format] of [['brave','v0'],['phantom','legacy'],['solflare','v0']]){
 const result=await ctx.loginTransaction(c,{ixs:[{test:'register'}]},{kind});
 assert.equal(result.format,format);assert.equal(result.message.format,format);
 const bytes=new Uint8Array(64);bytes[63]=1;
 const signed=format==='v0'?{signatures:[bytes]}:{serializeMessage(){},signature:bytes};
 assert.equal(ctx.loginSignatureId(signed),'1'.repeat(63)+'2');
}
assert.throws(()=>ctx.loginSignatureId({signatures:[new Uint8Array(64)]}));
assert.throws(()=>ctx.loginSignatureId({signature:new Uint8Array(2),serializeMessage(){}}));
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
