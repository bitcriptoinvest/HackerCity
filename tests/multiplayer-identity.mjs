// Identity formats from Supabase Auth: legacy JSON id and documented provider_id.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const s=readFileSync(new URL('../multiplayer.js',import.meta.url),'utf8');
const matcher=s.slice(s.indexOf('function matchesUser('),s.indexOf('// Canonical SIWS field ordering'));
const ctx=vm.createContext({validOwner:v=>typeof v==='string'&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v)});
vm.runInContext(matcher,ctx);
const address='434WAtCaHtNTnkuRuGf7shyyM3khH4ytDW3HXPL2JGkt',other='4csGxRDSDKzoPkJrFGEPEZegRbTKUzADy5QGeHyPXH56',key='web3:solana:'+address;
const test=(identity,expected)=>assert.equal(ctx.matchesUser({identities:[identity]},address),expected);
test({provider:'web3',id:key},true);
test({provider:'web3',provider_id:key},true);
test({provider:'web3',identity_data:{sub:key}},true);
test({provider:'web3',identity_data:{chain:'solana',address}},true);
test({provider:'web3',id:'web3:solana:'+other},false);
test({provider:'email',id:key},false);
test({provider:'web3',id:key,identity_data:{chain:'ethereum'}},false);
test({provider:'web3',id:key,identity_data:{address:other}},false);
assert.equal(ctx.matchesUser({user_metadata:{address}},address),false);
assert.equal(ctx.matchesUser(null,address),false);
console.log('Web3 identity tests passed');

const siws=s.slice(s.indexOf('function hcSiwsMessage('),s.indexOf('async function getClient('));
vm.runInContext(siws,vm.createContext({validOwner:v=>typeof v==='string'&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v),URL}));
const siwsCtx=vm.createContext({validOwner:v=>typeof v==='string'&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v),URL});vm.runInContext(siws,siwsCtx);
const message=siwsCtx.hcSiwsMessage(address,'https://play.cyber-city.fun/','abcdef123456','2026-12-02T03:00:00.000Z','2026-12-02T03:05:00.000Z');
assert.deepEqual(message.split('\n'),['play.cyber-city.fun wants you to sign in with your Solana account:',address,'','Sign in to CyberCity Devnet. No transaction or transfer is authorized.','','URI: https://play.cyber-city.fun/','Version: 1','Nonce: abcdef123456','Issued At: 2026-12-02T03:00:00.000Z','Expiration Time: 2026-12-02T03:05:00.000Z']);
assert.throws(()=>siwsCtx.hcSiwsMessage(address,'http://play.cyber-city.fun/','abcdef123456','a','b'));
console.log('Canonical SIWS message tests passed');

const sendPart=s.slice(s.indexOf('let stateSending=false;'),s.indexOf('let retryAt=0;'));
let calls=0,result='error';const mp=vm.createContext({ready:true,owner:address,generation:1,lastSent:'',lastAt:0,snapshot:()=>({owner:address,h:[[10,10]],speech:null}),channel:{send:async()=>{calls++;return result;}}});
vm.runInContext(sendPart,mp);
await mp.send();assert.equal(mp.lastSent,'');assert.equal(calls,1);
result='ok';await mp.send();assert.notEqual(mp.lastSent,'');assert.equal(calls,2);
await mp.send();assert.equal(calls,2);
assert.match(s,/payload\.h\.length>1/);
console.log('Multiplayer send failure/retry, dedup and one-actor limit passed.');

const auto=vm.createContext({authBusy:false,authOwner:null,authChecked:null});
vm.runInContext(s.slice(s.indexOf('function shouldAutoAuthorize('),s.indexOf('function renderList(')),auto);
assert.equal(auto.shouldAutoAuthorize({owner:address}),true);auto.authChecked=address;assert.equal(auto.shouldAutoAuthorize({owner:address}),false);assert.equal(auto.shouldAutoAuthorize({owner:other}),true);auto.authBusy=true;assert.equal(auto.shouldAutoAuthorize({owner:other}),false);auto.authBusy=false;auto.authOwner=other;assert.equal(auto.shouldAutoAuthorize({owner:other}),false);assert.match(s,/shouldAutoAuthorize\(p\)\)void authorize\(false\)/);assert.match(s,/window\.CCGameSessionLogin=\(\)=>authorize\(true\)/);assert.doesNotMatch(s,/Autenticar \/ atualizar/);assert.match(s,/HC_MULTIPLAYER_LOGIN_READY\?\.\(\)!==true/);console.log('Automatic multiplayer login: first attempt, refusal, wallet switching and signed-session guard verified.');
