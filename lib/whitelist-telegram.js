// Required pre-registration membership check. It never grants rewards or joins users automatically.
const {randomBytes,createHash,createHmac,timingSafeEqual}=require('node:crypto');
const TTL=600000,CODE=/^[A-Za-z0-9_-]{32}$/;
function settings(){
 const token=process.env.WHITELIST_TELEGRAM_BOT_TOKEN||'',username=process.env.WHITELIST_TELEGRAM_BOT_USERNAME||'',root=process.env.WHITELIST_CHALLENGE_SECRET||'';
 const secret=process.env.WHITELIST_TELEGRAM_WEBHOOK_SECRET||(root.length>=32?createHmac('sha256',root).update('cybercity-whitelist-telegram-webhook-v1').digest('base64url'):'');
 if(!/^\d{5,20}:[A-Za-z0-9_-]{20,}$/.test(token)||!/^\w{5,32}$/.test(username)||!/^[A-Za-z0-9_-]{32,128}$/.test(secret))return null;
 return {token,username,secret,chat:'@cybercitysolana'};
}
const hash=code=>createHash('sha256').update(code).digest('hex');
function authorized(received,expected){if(typeof received!=='string'||typeof expected!=='string'||received.length!==expected.length)return false;const a=Buffer.from(received),b=Buffer.from(expected);return a.length===b.length&&timingSafeEqual(a,b)}
function isMember(m){return !!m&&(['creator','administrator','member'].includes(m.status)||(m.status==='restricted'&&m.is_member===true))}
async function db(c,method,query,body){
 const h={apikey:c.key,Authorization:'Bearer '+c.key,Accept:'application/json','Content-Type':'application/json',Prefer:'return=representation'};
 const r=await fetch(c.url+'/rest/v1/cybercity_whitelist_telegram_checks'+query,{method,headers:h,body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(3000)});
 if(!r.ok)throw Error('telegram storage');return r.json();
}
function selector(code){if(typeof code!=='string'||!CODE.test(code))throw Error('code');return '?code_hash=eq.'+hash(code)+'&expires_at=gt.'+encodeURIComponent(new Date().toISOString())}
async function begin(c,row){
 const s=settings();if(!s)throw Error('telegram unavailable');
 await ensureWebhook(s);
 const code=randomBytes(24).toString('base64url'),expires=Date.now()+TTL;
 await db(c,'POST','',[{code_hash:hash(code),wallet:row.wallet,campaign:row.campaign,expires_at:new Date(expires).toISOString()}]);
 return {code,url:'https://t.me/'+s.username+'?start=wl_'+code,expires};
}
async function status(c,code,wallet,campaign){if(typeof code!=='string'||!CODE.test(code)||typeof wallet!=='string'||!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)||campaign!=='cybercity-mainnet-genesis-v1')return false;const rows=await db(c,'GET',selector(code)+'&wallet=eq.'+wallet+'&campaign=eq.'+campaign+'&select=verified_at');return rows.length===1&&typeof rows[0].verified_at==='string'}
async function bot(s,method,body){
 const r=await fetch('https://api.telegram.org/bot'+s.token+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(5000)});
 const x=await r.json();if(!r.ok||!x.ok)throw Error('telegram unavailable');return x.result;
}

const WEBHOOK='https://www.cyber-city.fun/api/whitelist-telegram';
async function configureWebhook(s,call=bot){
 const me=await call(s,'getMe',{});
 if(!me?.is_bot||!Number.isSafeInteger(me.id)||me.username?.toLowerCase()!==s.username.toLowerCase())throw Error('bot identity mismatch');
 const member=await call(s,'getChatMember',{chat_id:s.chat,user_id:me.id});
 if(!['administrator','creator'].includes(member?.status))throw Error('bot must be admin');
 const current=await call(s,'getWebhookInfo',{});
 if(typeof current?.url!=='string'||(current.url&&current.url!==WEBHOOK))throw Error('bot already has another webhook');
 if(await call(s,'setWebhook',{url:WEBHOOK,secret_token:s.secret,allowed_updates:['message'],max_connections:10,drop_pending_updates:false})!==true)throw Error('webhook setup failed');
 const confirmed=await call(s,'getWebhookInfo',{});
 if(confirmed?.url!==WEBHOOK)throw Error('webhook not confirmed');
}
let setupPromise=null,setupUntil=0;
async function ensureWebhook(s){
 if(setupUntil>Date.now())return;
 if(!setupPromise)setupPromise=configureWebhook(s).then(()=>{setupUntil=Date.now()+600000}).finally(()=>{setupPromise=null});
 await setupPromise;
}

async function processUpdate(c,s,update){
 const m=update?.message;if(!m||m.chat?.type!=='private'||m.from?.is_bot||!Number.isSafeInteger(m.from?.id)||m.chat.id!==m.from.id)return;
 const match=typeof m.text==='string'&&m.text.match(/^\/start wl_([A-Za-z0-9_-]{32})$/);if(!match)return;
 const query=selector(match[1]),rows=await db(c,'GET',query+'&select=verified_at');
 const reply=text=>bot(s,'sendMessage',{chat_id:m.chat.id,text});
 if(rows.length!==1){await reply('Verificação expirada. Inicie uma nova verificação na landing.');return}
 if(rows[0].verified_at){await reply('Participação já confirmada. Volte à landing.');return}
 if(!isMember(await bot(s,'getChatMember',{chat_id:s.chat,user_id:m.from.id}))){await reply('Participação ainda não confirmada. Entre no canal oficial e envie novamente o comando.');return}
 await db(c,'PATCH',query+'&verified_at=is.null',{verified_at:new Date().toISOString()});
 await reply('Participação no Telegram confirmada! Volte à landing. Finalize sua inscrição na whitelist.');
}
module.exports={settings,authorized,isMember,begin,status,processUpdate,configureWebhook};
