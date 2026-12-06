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
test('wallet proof binds to campaign before membership check',()=>{assert.equal(validate(data,origin,secret,now).campaign,CAMPAIGN);assert.equal(validate(data,origin,secret,now).wallet,wallet)});
test('reject altered signature, expired challenge, different domain and secret',()=>{
 for(const bad of [{...data,signature:Buffer.alloc(64).toString('base64url')},{...data,token:data.token+'x'}])assert.throws(()=>validate(bad,origin,secret,now));
 assert.throws(()=>validate(data,origin,secret,now+300001));
 assert.throws(()=>validate(data,'https://cyber-city.fun',secret,now));
 assert.throws(()=>validate(data,origin,secret+'x',now));
});

const tg=require('../lib/whitelist-telegram.js');
test('wallet proof alone does not assert Telegram membership; membership statuses are genuine',()=>{assert.equal(validate({...data,tasks:[]},origin,secret,now).telegram_declared,false);for(const status of ['creator','administrator','member'])assert.equal(tg.isMember({status}),true);for(const status of ['left','kicked','restricted'])assert.equal(tg.isMember({status}),false);assert.equal(tg.isMember({status:'restricted',is_member:true}),true);assert.equal(tg.authorized('secret','secret'),true);assert.equal(tg.authorized('wrong','secret'),false)});

const social=require('../lib/whitelist-social.js');
test('Discord verification only accepts membership response',async()=>{const c={provider:'discord',target:'123'};assert.equal(await social.check(c,'token',async()=>({ok:true,data:{user:{id:'1'},pending:false}})),'verified');assert.equal(await social.check(c,'token',async()=>({status:404,data:{code:10007}})),'not_member');assert.equal(await social.check(c,'token',async()=>({status:429})),'unknown')});
test('X verifies matching ID, and partial pagination is unknown',async()=>{const c={provider:'x',target:'123'};const me={ok:true,data:{data:{id:'456'}}};let n=0;assert.equal(await social.check(c,'token',async()=>n++===0?me:{ok:true,data:{data:[{id:'123'}],meta:{}}}),'verified');n=0;assert.equal(await social.check(c,'token',async()=>n++===0?me:{ok:true,data:{data:[],meta:{next_token:'next'}}}),'unknown')});
test('OAuth state bound to short-lived cookie and trusted origin',()=>{const c={provider:'x',client:'client',secret:'secret',target:'123'};const f=social.authorize(c,social.ORIGIN);const state=new URL(f.url).searchParams.get('state');const req={headers:{cookie:f.cookie.split(';')[0]}};assert.equal(social.readFlow(req,'x',state).origin,social.ORIGIN);assert.throws(()=>social.readFlow(req,'x','bad'));assert.throws(()=>social.authorize(c,'https://invalid.example'))});

test('missing or malformed Telegram proof is not verified',async()=>{assert.equal(await tg.status({},undefined,wallet,CAMPAIGN),false);assert.equal(await tg.status({},'a'.repeat(32),'invalid',CAMPAIGN),false)});

test('bot webhook configuration validates identity and does not replace an unrelated webhook',async()=>{const s={username:'CyberCityTestBot',chat:'@cybercitysolana',secret:'test-secret'};const calls=[];const mock=async(_,method,body)=>{calls.push(method);if(method==='getMe')return {is_bot:true,id:123,username:s.username};if(method==='getChatMember')return {status:'administrator'};if(method==='getWebhookInfo')return {url:calls.includes('setWebhook')?'https://www.cyber-city.fun/api/whitelist-telegram':''};if(method==='setWebhook'){assert.equal(body.secret_token,s.secret);return true}};await tg.configureWebhook(s,mock);assert.ok(calls.includes('setWebhook'));await assert.rejects(tg.configureWebhook(s,async(_,method)=>method==='getMe'?{is_bot:true,id:123,username:s.username}:method==='getChatMember'?{status:'administrator'}:{url:'https://example.com/other'}));await assert.rejects(tg.configureWebhook(s,async(_,method)=>method==='getMe'?{is_bot:true,id:123,username:s.username}:{status:'member'}))});
