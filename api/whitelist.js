// CyberCity Genesis whitelist. Never grants equipment or handles private keys.
const {randomBytes,createHmac,timingSafeEqual,createPublicKey,verify}=require('node:crypto');
const {PublicKey}=require('@solana/web3.js');
const TTL=5*60*1000;
const CAMPAIGN='cybercity-mainnet-genesis-v1';
const ORIGINS=new Set(['https://www.cyber-city.fun','https://cyber-city.fun']);
const telegram=require('../lib/whitelist-telegram.js');
function config(){
 const url=process.env.WHITELIST_SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||'';
 const key=process.env.WHITELIST_SUPABASE_SERVICE_ROLE_KEY||'';
 const secret=process.env.WHITELIST_CHALLENGE_SECRET||'';
 if(process.env.WHITELIST_ENABLED!=='true'||!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url)||!key||secret.length<32)throw Error('disabled');
 return {url,key,secret};
}
function walletKey(wallet){
 if(typeof wallet!=='string'||!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet))throw Error('wallet');
 const p=new PublicKey(wallet);
 if(p.toBase58()!==wallet||!PublicKey.isOnCurve(p.toBytes()))throw Error('wallet');
 return p;
}
function signChallenge(payload,secret){return createHmac('sha256',secret).update(payload).digest('base64url')}
function issue(wallet,origin,secret,now=Date.now()){
 walletKey(wallet);
 if(!ORIGINS.has(origin))throw Error('origin');
 const payload=Buffer.from(JSON.stringify({wallet,origin,nonce:randomBytes(24).toString('base64url'),exp:now+TTL,campaign:CAMPAIGN})).toString('base64url');
 const token=payload+'.'+signChallenge(payload,secret);
 return {token,message:messageFor(JSON.parse(Buffer.from(payload,'base64url').toString('utf8')))};
}
function messageFor(x){return 'CyberCity Genesis Whitelist\nWallet: '+x.wallet+'\nDomain: '+x.origin+'\nCampaign: '+x.campaign+'\nTelegram membership is required for whitelist registration; Discord and X are optional.\nThis is a free whitelist registration; no transaction or token approval.\nNonce: '+x.nonce+'\nExpires: '+new Date(x.exp).toISOString();}
function validate({wallet,token,signature},origin,secret,now=Date.now()){
 const p=walletKey(wallet);
 if(!ORIGINS.has(origin)||typeof token!=='string'||token.length>1200||typeof signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(signature))throw Error('proof');
 const parts=token.split('.');if(parts.length!==2||!/^[A-Za-z0-9_-]+$/.test(parts[0])||!/^[A-Za-z0-9_-]{43}$/.test(parts[1]))throw Error('proof');
 const mac=Buffer.from(parts[1],'base64url'),expected=Buffer.from(signChallenge(parts[0],secret),'base64url');
 if(mac.length!==expected.length||!timingSafeEqual(mac,expected))throw Error('proof');
 const challenge=JSON.parse(Buffer.from(parts[0],'base64url').toString('utf8'));
 if(challenge.wallet!==wallet||challenge.origin!==origin||challenge.campaign!==CAMPAIGN||!Number.isSafeInteger(challenge.exp)||challenge.exp<=now||challenge.exp>now+TTL||!/^[A-Za-z0-9_-]{32}$/.test(challenge.nonce))throw Error('expired');
 const pub=createPublicKey({key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),p.toBuffer()]),format:'der',type:'spki'});
 const bytes=Buffer.from(signature,'base64url');if(bytes.length!==64||!verify(null,Buffer.from(messageFor(challenge),'utf8'),pub,bytes))throw Error('signature');
 return {wallet,campaign:CAMPAIGN,discord_declared:false,telegram_declared:false,x_declared:false};
}
async function db(c,method,rows){
 const endpoint=c.url+'/rest/v1/cybercity_whitelist'+(method==='HEAD'?'?select=wallet&campaign=eq.'+CAMPAIGN:'?on_conflict=campaign,wallet');
 const headers={apikey:c.key,Authorization:'Bearer '+c.key,Accept:'application/json'};
 if(method==='HEAD')headers.Prefer='count=exact';
 else{headers.Prefer='resolution=ignore-duplicates,return=representation';headers['Content-Type']='application/json'}
 const response=await fetch(endpoint,{method,headers,body:rows?JSON.stringify(rows):undefined,signal:AbortSignal.timeout(6000)});
 if(!response.ok)throw Error('storage');
 if(method==='HEAD'){const total=response.headers.get('content-range')?.split('/').pop();if(!/^\d+$/.test(total||''))throw Error('count');return Number(total)}
 const data=await response.json();if(!Array.isArray(data))throw Error('storage');return data.length>0;
}
async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 let c;try{c=config()}catch{return res.status(req.method==='GET'?200:503).json({enabled:false,error:'unavailable'})}
 if(req.method==='GET'){try{return res.status(200).json({enabled:true,telegramReady:!!telegram.settings(),count:await db(c,'HEAD')})}catch{return res.status(503).json({enabled:false,error:'unavailable'})}}
 if(req.method!=='POST'){res.setHeader('Allow','GET, POST');return res.status(405).json({error:'method'})}
 const origin=req.headers.origin;if(!ORIGINS.has(origin))return res.status(403).json({error:'origin'});
 let body=req.body;
 try{if(typeof body==='string')body=JSON.parse(body);if(!body||typeof body!=='object'||JSON.stringify(body).length>4096)throw Error('body');
 if(body.action==='telegram_status'){const verified=await telegram.status(c,body.code,body.wallet,CAMPAIGN);return res.status(200).json({verified});}
 if(body.action==='challenge')return res.status(200).json(issue(body.wallet,origin,c.secret));
 if(!['register','telegram_begin'].includes(body.action))throw Error('action');
 }catch{return res.status(400).json({error:'invalid_request'})}
 let row;try{row=validate(body,origin,c.secret)}catch{return res.status(400).json({error:'invalid_proof'})}
 try{if(!telegram.settings())return res.status(503).json({error:'telegram_unavailable'});if(body.action==='telegram_begin'){const verification=await telegram.begin(c,row);return res.status(200).json(verification)}if(!await telegram.status(c,body.telegramCode,row.wallet,row.campaign))return res.status(403).json({error:'telegram_required'});row.telegram_declared=true;const inserted=await db(c,'POST',row);return res.status(200).json({ok:true,alreadyRegistered:!inserted,network:'devnet',wallet:row.wallet})}catch{return res.status(503).json({error:'unavailable'})}
}
module.exports=handler;
module.exports._test={issue,validate,CAMPAIGN};
