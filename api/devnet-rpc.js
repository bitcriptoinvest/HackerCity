// CyberCity Devnet: reads and already-signed game transactions; no server signing.
const {VersionedTransaction}=require('@solana/web3.js');
const {createPublicKey,verify}=require('node:crypto');
const PROGRAM='7CeVcqbzf9tvemcu4zoz3UhVVkfm2qNRkzWK9FRHN9ZP';
const CONFIG='6jCXDTTviBHyAoj1BWNRUuXyumVAf9m7yoTN81KQLmwp';
const AUX=new Set(['11111111111111111111111111111111','ComputeBudget111111111111111111111111111111','TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA','ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL','BPFLoaderUpgradeab1e11111111111111111111111','VRFzZoJdhFWL8rkvu87LpKM3RbcVezpMEc6X5GVDr7y']);
const ED25519_PREFIX=Buffer.from('302a300506032b6570032100','hex');
const READ=new Set(['getAccountInfo','getMultipleAccounts','getLatestBlockhash','getGenesisHash','isBlockhashValid','getFeeForMessage','getBalance','getMinimumBalanceForRentExemption','getTokenAccountsByOwner','getProgramAccounts','getSignatureStatuses','getTokenAccountBalance','getBlockHeight','getTransaction','getSignaturesForAddress','getSignatureStatus','getSlot','getBlockTime','simulateTransaction','minimumLedgerSlot']);
const buckets=new Map();let total={at:0,n:0};
function allowed(r){
 if(!r||r.jsonrpc!=='2.0'||!['string','number'].includes(typeof r.id)||(!READ.has(r.method)&&r.method!=='sendTransaction'))return false;
 const p=r.params??[];if(!Array.isArray(p)||p.length>6)return false;
 if(r.method==='sendTransaction'){
  // Verify signed messages and restrict auxiliary instructions to known Devnet programs.
  if(typeof p[0]!=='string'||p[0].length>1644||p[1]?.encoding!=='base64'||p[1]?.skipPreflight===true)return false;
  try{
   const raw=Buffer.from(p[0],'base64');
   if(raw.length>1232||raw.toString('base64')!==p[0])return false;
   const tx=VersionedTransaction.deserialize(raw),m=tx.message,keys=m.staticAccountKeys.map(k=>k.toBase58());
   if(tx.signatures.length!==m.header.numRequiredSignatures||tx.signatures.some(sig=>!sig.some(Boolean)))return false;
   if(m.addressTableLookups?.length)return false;
   const programs=m.compiledInstructions.map(ix=>keys[ix.programIdIndex]);
   if(!programs.length||!(programs.includes(PROGRAM)&&keys.includes(CONFIG))&&!programs.every(id=>AUX.has(id)))return false;
   const bytes=Buffer.from(m.serialize());
   return tx.signatures.every((sig,i)=>verify(null,bytes,createPublicKey({key:Buffer.concat([ED25519_PREFIX,Buffer.from(m.staticAccountKeys[i].toBytes())]),format:'der',type:'spki'}),Buffer.from(sig)));
  }catch{return false;}
 }
 if(r.method==='getProgramAccounts')return p[0]===PROGRAM&&Array.isArray(p[1]?.filters)&&p[1].filters.some(f=>Number.isInteger(f.dataSize));
 if(['getMultipleAccounts','getSignatureStatuses'].includes(r.method)&&(!Array.isArray(p[0])||p[0].length>100))return false;
 if(r.method==='getSignaturesForAddress'&&p[1]?.limit>100)return false;
 if(r.method==='simulateTransaction'&&(typeof p[0]!=='string'||p[0].length>1644))return false;
 return true;
}
function admit(ip,weight,now=Date.now()){
 if(now-total.at>=1000)total={at:now,n:0};
 if(total.n+weight>8)return false;
 let entry=buckets.get(ip);
 if(!entry||now-entry.at>=10000)entry={at:now,n:0};
 if(entry.n+weight>35)return false;
 if(buckets.size>2000)for(const [k,v] of buckets)if(now-v.at>=10000)buckets.delete(k);
 if(buckets.size>3000&&!buckets.has(ip))return false;
 total.n+=weight;entry.n+=weight;buckets.set(ip,entry);return true;
}
function createHandler(fetcher=fetch,env=()=>process.env.HELIUS_DEVNET_RPC_URL){
 return async function(req,res){
  res.setHeader('Cache-Control','no-store');
  const reply=(status,code,message)=>res.status(status).json({jsonrpc:'2.0',id:null,error:{code,message}});
  if(req.method!=='POST'){res.setHeader('Allow','POST');return reply(405,-32600,'POST required');}
  const host=String(req.headers.host||'').toLowerCase();
  if(!['play.cyber-city.fun','cyber-city.fun','hackercity.vercel.app'].includes(host)&&!/^hackercity-[a-z0-9-]+\.vercel\.app$/.test(host))return reply(403,-32600,'Host not allowed');
  if(req.headers.origin!=='https://'+host)return reply(403,-32600,'Origin not allowed');
  try{
   let body=req.body;if(typeof body==='string')body=JSON.parse(body);
   if(!body)return reply(400,-32600,'Missing body');
   const payload=JSON.stringify(body);if(Buffer.byteLength(payload)>24576)return reply(413,-32600,'Request too large');
   const entries=Array.isArray(body)?body:[body];
   if(!entries.length||entries.length>8||(entries.some(r=>r?.method==='sendTransaction')&&entries.length!==1)||!entries.every(allowed))return reply(400,-32601,'RPC method not allowed');
   const ip=String(req.headers['x-real-ip']||req.headers['x-forwarded-for']||'unknown').split(',')[0].trim();
   if(!admit(ip,entries.length)){res.setHeader('Retry-After','2');return reply(429,429,'CyberCity RPC rate limit');}
   const endpoint=new URL(env()||'');
   if(endpoint.protocol!=='https:'||endpoint.hostname!=='devnet.helius-rpc.com'||!endpoint.searchParams.get('api-key'))return reply(503,-32000,'Devnet provider unavailable');
   const upstream=await fetcher(endpoint.href,{method:'POST',headers:{'Content-Type':'application/json'},body:payload,signal:AbortSignal.timeout(4500),redirect:'error'});
   if(upstream.status===429){res.setHeader('Retry-After','2');return reply(429,429,'Devnet provider rate limit');}
   if(!upstream.ok)return reply(503,-32000,'Devnet provider unavailable');
   const result=await upstream.json(),rows=Array.isArray(result)?result:[result];
   if(rows.some(r=>r?.error?.code===429||/rate limit|too many requests/i.test(r?.error?.message||''))){res.setHeader('Retry-After','2');return reply(429,429,'Devnet provider rate limit');}
   if(rows.some(r=>r?.error&&/not supported|not available|not enabled|upgrade your plan/i.test(r.error.message||'')))return reply(503,-32000,'Devnet method unavailable');
   const serialized=JSON.stringify(result);if(serialized.includes(endpoint.searchParams.get('api-key')))return reply(502,-32000,'Unsafe provider response');
   res.setHeader('X-CyberCity-RPC','helius-devnet');
   return res.status(200).json(result);
  }catch{return reply(503,-32000,'Devnet provider temporarily unavailable');}
 };
}
module.exports=createHandler();module.exports.createHandler=createHandler;
