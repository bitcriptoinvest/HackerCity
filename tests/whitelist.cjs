const test=require('node:test');
const assert=require('node:assert/strict');
const {generateKeyPairSync,sign}=require('node:crypto');
const {PublicKey}=require('@solana/web3.js');
const {issue,validate,CAMPAIGN}=require('../api/whitelist.js')._test;
const origin='https://www.cyber-city.fun', secret='test-secret-not-for-production-123456789';
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const wallet=new PublicKey(publicKey.export({format:'der',type:'spki'}).subarray(-32)).toBase58();
const now=Date.now(), tasks=['discord','telegram','x'];
const c=issue(wallet,origin,secret,now);
const data={wallet,token:c.token,tasks,signature:sign(null,Buffer.from(c.message),privateKey).toString('base64url')};
test('wallet proof and declarations bind to campaign',()=>{assert.equal(validate(data,origin,secret,now).campaign,CAMPAIGN);assert.equal(validate(data,origin,secret,now).wallet,wallet)});
test('reject missing tasks, altered signature, expired challenge, different domain and secret',()=>{
 for(const bad of [{...data,tasks:['discord']},{...data,signature:Buffer.alloc(64).toString('base64url')},{...data,token:data.token+'x'}])assert.throws(()=>validate(bad,origin,secret,now));
 assert.throws(()=>validate(data,origin,secret,now+300001));
 assert.throws(()=>validate(data,'https://cyber-city.fun',secret,now));
 assert.throws(()=>validate(data,origin,secret+'x',now));
});
