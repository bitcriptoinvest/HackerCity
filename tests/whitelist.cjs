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
test('wallet proof binds to campaign without social requirements',()=>{assert.equal(validate(data,origin,secret,now).campaign,CAMPAIGN);assert.equal(validate(data,origin,secret,now).wallet,wallet)});
test('reject altered signature, expired challenge, different domain and secret',()=>{
 for(const bad of [{...data,signature:Buffer.alloc(64).toString('base64url')},{...data,token:data.token+'x'}])assert.throws(()=>validate(bad,origin,secret,now));
 assert.throws(()=>validate(data,origin,secret,now+300001));
 assert.throws(()=>validate(data,'https://cyber-city.fun',secret,now));
 assert.throws(()=>validate(data,origin,secret+'x',now));
});

const tg=require('../lib/whitelist-telegram.js');
test('social participation optional and membership statuses are genuine',()=>{assert.equal(validate({...data,tasks:[]},origin,secret,now).telegram_declared,false);for(const status of ['creator','administrator','member'])assert.equal(tg.isMember({status}),true);for(const status of ['left','kicked','restricted'])assert.equal(tg.isMember({status}),false);assert.equal(tg.isMember({status:'restricted',is_member:true}),true);assert.equal(tg.authorized('secret','secret'),true);assert.equal(tg.authorized('wrong','secret'),false)});
