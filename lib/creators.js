// Creator Rewards: signed wallet, server-side public YouTube metadata, administrator content review.
const crypto=require('node:crypto'),{PublicKey}=require('@solana/web3.js');
const ORIGIN='https://www.cyber-city.fun', REWARD=25000;
const random=()=>crypto.randomBytes(32).toString('base64url');
function config(){
 const root=process.env.CREATOR_SESSION_SECRET||process.env.WHITELIST_CHALLENGE_SECRET||'';
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL||'',key=process.env.CREATOR_SUPABASE_SERVICE_ROLE_KEY||process.env.WHITELIST_SUPABASE_SERVICE_ROLE_KEY||'';
 if(root.length<32||!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url)||!key)return null;
 return {secret:crypto.createHmac('sha256',root).update('cybercity-creators-v1').digest(),url,key,youtubeKey:process.env.CREATOR_YOUTUBE_API_KEY||'',enabled:process.env.CREATOR_ENABLED==='true',admins:(process.env.CREATOR_ADMIN_WALLETS||'').split(',').map(x=>x.trim()).filter(Boolean)};
}
function pub(wallet){if(typeof wallet!=='string'||!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet))throw Error('wallet');const p=new PublicKey(wallet);if(p.toBase58()!==wallet||!PublicKey.isOnCurve(p.toBytes()))throw Error('wallet');return p}
function seal(c,x){const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',c.secret,iv);const data=Buffer.concat([cipher.update(JSON.stringify(x)),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),data]).toString('base64url')}
function unseal(c,t,type){if(typeof t!=='string'||t.length>3800||!/^[A-Za-z0-9_-]+$/.test(t))throw Error('token');const b=Buffer.from(t,'base64url');if(b.length<29)throw Error('token');const d=crypto.createDecipheriv('aes-256-gcm',c.secret,b.subarray(0,12));d.setAuthTag(b.subarray(12,28));const x=JSON.parse(Buffer.concat([d.update(b.subarray(28)),d.final()]));if(x.type!==type||!Number.isSafeInteger(x.exp)||x.exp<=Date.now())throw Error('expired');return x}
function message(x){return 'CyberCity Creator Rewards\nWallet: '+x.wallet+'\nDomain: '+ORIGIN+'\nSign in only. No transaction or token approval.\nNonce: '+x.nonce+'\nExpires: '+new Date(x.exp).toISOString()}
function issue(c,wallet){pub(wallet);const x={type:'challenge',wallet,nonce:random(),exp:Date.now()+300000};return {token:seal(c,x),message:message(x)}}
function authenticate(c,b){const x=unseal(c,b.token,'challenge'),p=pub(b.wallet);if(x.wallet!==b.wallet||typeof b.signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(b.signature))throw Error('proof');const k=crypto.createPublicKey({key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),p.toBuffer()]),format:'der',type:'spki'});const sig=Buffer.from(b.signature,'base64url');if(sig.length!==64||!crypto.verify(null,Buffer.from(message(x)),k,sig))throw Error('signature');return {type:'session',wallet:x.wallet,sid:random(),exp:Date.now()+1800000}}
function cookie(name,value,age){return '__Host-cc-creator-'+name+'='+value+'; Path=/; Max-Age='+age+'; Secure; HttpOnly; SameSite=Lax'}
function read(req,name){return (req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('__Host-cc-creator-'+name+'='))?.split('=')[1]||''}
function session(c,req){return unseal(c,read(req,'session'),'session')}
function videoId(value){if(typeof value!=='string'||value.length>500)throw Error('video_url');let u;try{u=new URL(value)}catch{throw Error('video_url')}if(u.protocol!=='https:'||u.username||u.password||u.port)throw Error('video_url');let id;if(u.hostname==='youtu.be')id=u.pathname.slice(1);else if(['youtube.com','www.youtube.com','m.youtube.com'].includes(u.hostname)&&u.pathname==='/watch')id=u.searchParams.get('v');else throw Error('video_url');if(!/^[A-Za-z0-9_-]{11}$/.test(id||''))throw Error('video_url');return id}
function duration(x){const m=typeof x==='string'&&x.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);if(!m)return 0;const n=Number(m[1]||0)*3600+Number(m[2]||0)*60+Number(m[3]||0);return Number.isSafeInteger(n)&&n<=864000?n:0}
function eligibility(channel,video){const n=Number(channel?.statistics?.subscriberCount),seconds=duration(video?.contentDetails?.duration);if(channel?.statistics?.hiddenSubscriberCount||!Number.isSafeInteger(n)||n<=3000)throw Error('subscribers');if(!/^UC[A-Za-z0-9_-]{22}$/.test(channel?.id||'')||video?.snippet?.channelId!==channel.id)throw Error('ownership');if(video.status?.privacyStatus!=='public'||(video.status?.uploadStatus!==undefined&&video.status.uploadStatus!=='processed')||video.snippet?.liveBroadcastContent!=='none'||seconds<300)throw Error('video_requirements');return {subscriber_count:n,duration_seconds:seconds}}
async function json(url,opts={},ms=7000){const r=await fetch(url,{...opts,redirect:'error',signal:AbortSignal.timeout(ms)});const data=await r.json().catch(()=>null);if(!r.ok||!data)throw Error('provider');return data}
function affiliateLink(wallet){pub(wallet);const u=new URL('https://play.cyber-city.fun/');u.searchParams.set('ref',wallet);return u.href}
function hasAffiliate(description,wallet){
 if(typeof description!=='string')return false;
 const expected=affiliateLink(wallet);
 return (description.match(/https:\/\/[^\s<>"'`]+/g)||[]).some(raw=>{try{const u=new URL(raw.replace(/[.,;!?)\]}]+$/g,''));return u.href===expected}catch{return false}});
}
async function yt(c,path,params){if(!c.youtubeKey)throw Error('youtube_unavailable');return json('https://www.googleapis.com/youtube/v3/'+path+'?'+new URLSearchParams({...params,key:c.youtubeKey}))}
async function publicVideoDuration(c,id){const r=await yt(c,'videos',{part:'contentDetails,status',id});const v=r.items?.length===1?r.items[0]:null;const n=duration(v?.contentDetails?.duration);if(v?.id!==id||v.status?.privacyStatus!=='public'||n<300)throw Error('video_requirements');return n}
// Admin diagnostics: report actual public metadata without creating an eligible application.
async function diagnoseVideo(c,wallet,id,call=yt){
 const r=await call(c,'videos',{part:'snippet,status,contentDetails',id});const v=r.items?.length===1?r.items[0]:null;
 if(!v||v.id!==id||!/^UC[A-Za-z0-9_-]{22}$/.test(v.snippet?.channelId||''))throw Error('video_requirements');
 const ch=await call(c,'channels',{part:'statistics',id:v.snippet.channelId});const channel=ch.items?.length===1?ch.items[0]:null;
 if(channel?.id!==v.snippet.channelId)throw Error('ownership');
 const n=Number(channel.statistics?.subscriberCount),seconds=duration(v.contentDetails?.duration),visible=!channel.statistics?.hiddenSubscriberCount&&Number.isSafeInteger(n)&&n>=0;
 return {videoId:id,channelId:channel.id,subscriberCount:visible?n:null,subscriberEligible:visible&&n>3000,durationSeconds:seconds,durationEligible:seconds>=300,publicVideo:v.status?.privacyStatus==='public'&&(v.status?.uploadStatus===undefined||v.status.uploadStatus==='processed')&&v.snippet?.liveBroadcastContent==='none',affiliatePresent:hasAffiliate(v.snippet?.description,wallet),walletMentioned:typeof v.snippet?.description==='string'&&v.snippet.description.split(/[^1-9A-HJ-NP-Za-km-z]+/).includes(wallet)};
}
async function verifyVideo(c,wallet,id,call=yt){
 const r=await call(c,'videos',{part:'snippet,status,contentDetails',id});const v=r.items?.length===1?r.items[0]:null;
 if(!v||v.id!==id||!/^UC[A-Za-z0-9_-]{22}$/.test(v.snippet?.channelId||''))throw Error('video_requirements');
 if(!hasAffiliate(v.snippet.description,wallet))throw Error('affiliate_missing');
 const ch=await call(c,'channels',{part:'statistics',id:v.snippet.channelId});const channel=ch.items?.length===1?ch.items[0]:null;
 return {channel_id:v.snippet.channelId,...eligibility(channel,v)};
}
function contentReview(b){if(b.watched!==true||b.originalVerified!==true||b.sponsorVerified!==true)throw Error('review_required');return true}
async function db(c,method,query='',body){const r=await fetch(c.url+'/rest/v1/cybercity_creator_submissions'+query,{method,headers:{apikey:c.key,Authorization:'Bearer '+c.key,Accept:'application/json','Content-Type':'application/json',Prefer:'return=representation'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(6000)});if(r.status===409)throw Error('duplicate');if(!r.ok)throw Error('database');return r.json()}
const fields='id,wallet,channel_id,video_id,subscriber_count,duration_seconds,status,reward_cc,created_at,review_note,reviewed_at,verified_requirements,review_method';
async function submit(c,s,b){if(b.sponsor!==true||b.original!==true)throw Error('declarations');const id=videoId(b.video);const existing=await db(c,'GET','?or=(wallet.eq.'+s.wallet+',video_id.eq.'+id+')&select=id&limit=1');if(existing.length)throw Error('duplicate');const e=await verifyVideo(c,s.wallet,id);const rows=await db(c,'POST','?select='+fields,{wallet:s.wallet,video_id:id,...e});return rows[0]}
module.exports={ORIGIN,REWARD,config,issue,authenticate,seal,unseal,cookie,read,session,videoId,affiliateLink,hasAffiliate,duration,eligibility,publicVideoDuration,diagnoseVideo,verifyVideo,contentReview,db,fields,submit};
