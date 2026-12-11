// Server-only clans API. Identity is verified against Supabase Auth for every request.
const {PublicKey}=require('@solana/web3.js');
const actions=new Set(['state','create','invite','accept','decline','promote','demote','kick','transfer','leave','cancel_invite']);
function validWallet(s){try{return typeof s==='string'&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)&&new PublicKey(s).toBase58()===s&&PublicKey.isOnCurve(new PublicKey(s).toBytes());}catch{return false;}}
function identity(user,address){
 if(!validWallet(address)||!Array.isArray(user?.identities))return false;
 const expected='web3:solana:'+address;
 return user.identities.some(i=>{const d=i?.identity_data||{};return i?.provider==='web3'&&(!d.chain||d.chain==='solana')&&(!d.address||d.address===address)&&(i.provider_id===expected||i.id===expected||d.sub===expected||(d.chain==='solana'&&d.address===address));});
}
async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 const fail=(status,error)=>res.status(status).json({error});
 if(req.method!=='POST'){res.setHeader('Allow','POST');return fail(405,'Método inválido.');}
 if(req.headers.origin!=='https://play.cyber-city.fun')return fail(403,'Origem inválida.');
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL||'',key=process.env.WHITELIST_SUPABASE_SERVICE_ROLE_KEY||'';
 if(!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url)||!key)return fail(503,'Serviço de clãs indisponível.');
 try{
  let b=req.body;if(typeof b==='string')b=JSON.parse(b);
  if(!b||JSON.stringify(b).length>4096||!actions.has(b.action)||!validWallet(b.wallet))return fail(400,'Solicitação inválida.');
  const auth=req.headers.authorization;
  if(typeof auth!=='string'||!/^Bearer [A-Za-z0-9._-]{20,8192}$/.test(auth))return fail(401,'Autentique sua carteira no multiplayer.');
  const u=await fetch(url+'/auth/v1/user',{headers:{apikey:key,Authorization:auth},signal:AbortSignal.timeout(6000)});
  if(!u.ok||!identity(await u.json(),b.wallet))return fail(401,'A identidade da carteira não foi confirmada.');
  const data=b.data||{};
  if(['invite','promote','demote','kick','transfer','cancel_invite'].includes(b.action)&&!validWallet(data.wallet))return fail(400,'Endereço da carteira inválido.');
  const r=await fetch(url+'/rest/v1/rpc/cc_clan_action',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({p_wallet:b.wallet,p_action:b.action,p_data:data}),signal:AbortSignal.timeout(7000)});
  const result=await r.json();
  if(!r.ok){
   if(result.code==='23505')return fail(409,'Nome ou sigla já em uso, ou jogador já pertence a um clã.');
   if(result.code==='P0001')return fail(400,String(result.message||'Operação recusada.').slice(0,200));
   return fail(503,'Não foi possível concluir a operação de clã.');
  }
  return res.status(200).json(result);
 }catch{return fail(503,'Serviço de clãs temporariamente indisponível.');}
}
module.exports=handler;module.exports.identity=identity;
