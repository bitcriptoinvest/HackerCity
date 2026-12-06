// Read-only optional social checks. No rewards, writes to social accounts, or stored social identities.
const {randomBytes,createHash,timingSafeEqual}=require('node:crypto');
const ORIGIN='https://www.cyber-city.fun';
const ALLOWED=new Set([ORIGIN,'https://cyber-city.fun']);
const CALLBACK=ORIGIN+'/api/whitelist-social';
const PROVIDERS=['discord','x'];
function config(provider){
 if(!PROVIDERS.includes(provider))return null;
 const prefix='WHITELIST_'+provider.toUpperCase()+'_';
 const client=process.env[prefix+'CLIENT_ID'],secret=process.env[prefix+'CLIENT_SECRET'];
 const target=process.env[prefix+(provider==='discord'?'GUILD_ID':'TARGET_USER_ID')];
 if(process.env.WHITELIST_ENABLED!=='true'||process.env[prefix+'ENABLED']!=='true'||!client||!secret||!/^\d{1,25}$/.test(target||''))return null;
 return {provider,client,secret,target};
}
const random=()=>randomBytes(32).toString('base64url');
function equal(a,b){if(typeof a!=='string'||typeof b!=='string')return false;const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y)}
function cookieName(p){return '__Host-cc-social-'+p}
function cookie(p,value,maxAge){return cookieName(p)+'='+value+'; Max-Age='+maxAge+'; Path=/; Secure; HttpOnly; SameSite=Lax'}
function readCookie(req,p){const item=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName(p)+'='));return item?.slice(cookieName(p).length+1)||''}
function authorize(c,origin){
 if(!ALLOWED.has(origin))throw Error('origin');
 const state=random(),verifier=random(),packed=Buffer.from(JSON.stringify({state,verifier,origin,exp:Date.now()+600000})).toString('base64url');
 const u=new URL(c.provider==='discord'?'https://discord.com/oauth2/authorize':'https://x.com/i/oauth2/authorize');
 const query={response_type:'code',client_id:c.client,redirect_uri:CALLBACK+'?provider='+c.provider,scope:c.provider==='discord'?'guilds.members.read':'tweet.read users.read follows.read',state};
 if(c.provider==='x'){query.code_challenge=createHash('sha256').update(verifier).digest('base64url');query.code_challenge_method='S256'}
 u.search=new URLSearchParams(query);
 return {url:u.href,cookie:cookie(c.provider,packed,600)};
}
function readFlow(req,p,state){
 const raw=readCookie(req,p);if(!raw||raw.length>1000)throw Error('cookie');
 const x=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'));
 if(!ALLOWED.has(x.origin)||!equal(x.state,state)||!/^[A-Za-z0-9_-]{43}$/.test(x.verifier||'')||!Number.isFinite(x.exp)||x.exp<Date.now()||x.exp>Date.now()+600000)throw Error('state');
 return x;
}
async function request(url,opts={},ms=4000){
 const r=await fetch(url,{...opts,redirect:'error',signal:AbortSignal.timeout(ms)});
 return {status:r.status,ok:r.ok,data:await r.json().catch(()=>null)};
}
async function exchange(c,code,verifier){
 if(typeof code!=='string'||!code||code.length>2048)throw Error('code');
 const form=new URLSearchParams({grant_type:'authorization_code',code,redirect_uri:CALLBACK+'?provider='+c.provider,client_id:c.client});
 const headers={'Content-Type':'application/x-www-form-urlencoded'};
 if(c.provider==='x'){form.set('code_verifier',verifier);headers.Authorization='Basic '+Buffer.from(c.client+':'+c.secret).toString('base64')}
 else form.set('client_secret',c.secret);
 const r=await request(c.provider==='discord'?'https://discord.com/api/v10/oauth2/token':'https://api.x.com/2/oauth2/token',{method:'POST',headers,body:form});
 if(!r.ok||typeof r.data?.access_token!=='string')throw Error('exchange');
 return r.data.access_token;
}
async function check(c,token,call=request){
 const headers={Authorization:'Bearer '+token};
 if(c.provider==='discord'){
  const r=await call('https://discord.com/api/v10/users/@me/guilds/'+c.target+'/member',{headers});
  if(r.ok&&r.data?.user?.id&&r.data.pending!==true)return 'verified';
  if(r.status===404&&r.data?.code===10007)return 'not_member';
  return 'unknown';
 }
 const me=await call('https://api.x.com/2/users/me',{headers});
 const id=me.data?.data?.id;if(!me.ok||!/^\d{1,25}$/.test(id||''))return 'unknown';
 // Bound read costs: incomplete pagination never counts as a negative.
 let cursor='';
 for(let i=0;i<3;i++){
  const u=new URL('https://api.x.com/2/users/'+id+'/following');
  u.searchParams.set('max_results','100');
  if(cursor)u.searchParams.set('pagination_token',cursor);
  const r=await call(u.href,{headers});
  if(!r.ok||r.data?.errors?.length||!r.data?.meta)return 'unknown';
  if(r.data.data?.some(x=>x.id===c.target))return 'verified';
  cursor=r.data.meta.next_token;
  if(!cursor)return 'not_member';
 }
 return 'unknown';
}
function finish(res,p,result,origin){
 const payload=JSON.stringify({type:'cc-social-result',provider:p,result});
 const nonce=randomBytes(16).toString('base64');
 res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'nonce-"+nonce+"'; base-uri 'none'; frame-ancestors 'none'");
 res.setHeader('Content-Type','text/html; charset=utf-8');
 res.status(200).send('<!doctype html><meta charset="utf-8"><title>CyberCity</title><p>Verificação concluída. Volte à CyberCity.</p><script nonce="'+nonce+'">if(window.opener){window.opener.postMessage('+payload+','+JSON.stringify(origin)+');window.close()}<\/script>');
}
module.exports={ORIGIN,ALLOWED,PROVIDERS,config,authorize,readFlow,exchange,check,finish,cookie};
