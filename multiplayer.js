// Public Devnet presence only. No token transfers, authority or economic data.
const config=window.HC_MULTIPLAYER_CONFIG||{};
const badge=document.getElementById('hcOnline');
const id=crypto.randomUUID();
const remotes=new Map();
let client=null,channel=null,owner=null,ready=false,starting=false,lastSent='',lastAt=0,generation=0;
let authOwner=null,authBusy=false,authChecked=null,authError='',clientPromise=null;
let listSignature='',listNode=null;const SEND_MS=500,RENDER_LAG=650;
const short=v=>v.slice(0,4)+'…'+v.slice(-4);
const validOwner=v=>typeof v==='string'&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v);
const rarities=['#a9c1ce','#39aaff','#bb70ff','#ffb340','#ff557d'];
const validId=v=>typeof v==='string'&&/^[0-9a-f-]{36}$/.test(v);
function status(message,on=false){const label='● '+message;if(badge.textContent!==label)badge.textContent=label;badge.classList.toggle('hc-online-active',on);}
function remove(key){const peer=remotes.get(key);if(peer){for(const a of peer.hackers.values())a.el.remove();remotes.delete(key);}}
function clear(){for(const key of remotes.keys())remove(key);}
function local(){const p=window.HC_MULTIPLAYER_PLAYER?.();return p&&validOwner(p.owner)?p:null;}
function renderList(){
 const list=document.getElementById('hcOnlineList');if(!list)return;
 const wallets=new Map();const p=local();if(p)wallets.set(p.owner,{count:p.rarities.length,local:true});
 for(const v of remotes.values())if(!wallets.has(v.owner))wallets.set(v.owner,{count:v.hackers.size,local:false});
 const sig=JSON.stringify([ready,authBusy,authOwner,authError,[...wallets]]);if(list===listNode&&sig===listSignature)return;listNode=list;listSignature=sig;
 list.replaceChildren();
 const intro=document.createElement('p');intro.textContent=ready?wallets.size+' jogador(es) nesta cidade · Devnet':'Multiplayer ainda não conectado.';list.append(intro);
 if(!ready&&local()){const b=document.createElement('button');b.type='button';b.className='action';b.textContent=authBusy?'Aguardando autenticação…':authOwner===local()?.owner?'Reconectar cidade':'Autenticar carteira · sem taxa';b.disabled=authBusy;b.onclick=()=>void authorize(true);list.append(b);const hint=document.createElement('p');hint.className='muted';hint.textContent=authError||'Assine uma mensagem de login para entrar na cidade compartilhada. Não é uma transação.';list.append(hint);}
 for(const [address,v] of wallets){const row=document.createElement('div');row.className='item';const title=document.createElement('span');title.textContent='Cyberpunk '+short(address)+(v.local?' (você)':'');const count=document.createElement('strong');count.textContent=v.count+' cyberpunk(s)';row.append(title,count);list.append(row);}
}
badge.onclick=()=>{openPanel('ranking');renderList();};
function count(){if(!ready)return;const unique=new Set([...remotes.values()].map(v=>v.owner));if(owner)unique.add(owner);status(unique.size+' online',true);renderList();}
function snapshot(){
 const p=local();if(!p)return null;
 const own=actors.filter(a=>!a.vehicle).slice(0,24);
 return {id,owner:p.owner,h:own.map((a,i)=>[Math.round(a.pos[0]*100)/100,Math.round(a.pos[1]*100)/100,a.dir<0?-1:1,a.queue.length?1:0,i%3,p.rarities[i]??0])};
}
function receive(payload){
 if(!ready||!payload||!validId(payload.id)||payload.id===id||!validOwner(payload.owner)||payload.owner===owner||!Array.isArray(payload.h)||payload.h.length>24)return;
 if(!payload.h.every(h=>Array.isArray(h)&&h.length===6&&Number.isFinite(h[0])&&h[0]>=0&&h[0]<=100&&Number.isFinite(h[1])&&h[1]>=0&&h[1]<=100&&[-1,1].includes(h[2])&&[0,1].includes(h[3])&&[0,1,2].includes(h[4])&&Number.isInteger(h[5])&&h[5]>=0&&h[5]<5))return;
 // Only show actors near the same legal sidewalk network; never add them to the local owned actor array.
 if(payload.h.some(h=>!edges.some(([u,v])=>{const a=nodes[u],b=nodes[v],dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((h[0]-a[0])*dx+(h[1]-a[1])*dy)/(dx*dx+dy*dy||1)));return Math.hypot(h[0]-a[0]-t*dx,h[1]-a[1]-t*dy)<1.2;})))return;
 if(!remotes.has(payload.id)&&remotes.size>=40)return;
 let peer=remotes.get(payload.id);
 if(peer&&peer.owner!==payload.owner){remove(payload.id);peer=null;}
 if(!peer){peer={owner:payload.owner,seen:Date.now(),hackers:new Map()};remotes.set(payload.id,peer);}
 peer.seen=Date.now();const received=performance.now();
 payload.h.forEach((h,i)=>{
  let a=peer.hackers.get(i);
  if(!a){const el=document.createElement('div');el.className='original-actor original-person hc-remote-person';const img=document.createElement('img');img.alt='';const tag=document.createElement('span');tag.className='hc-remote-tag';tag.textContent='Cyberpunk '+short(peer.owner)+(payload.h.length>1?' #'+(i+1):'');el.append(img,tag);document.getElementById('citizens').append(el);a={el,img,tag,x:h[0],y:h[1],phase:0,samples:[],lastSprite:null,lastDir:null,lastRarity:null};peer.hackers.set(i,a);}
  const last=a.samples.at(-1),point={t:received,x:h[0],y:h[1],dir:h[2],moving:h[3],sprite:h[4],rarity:h[5]};
  if(last&&(received-last.t>2000||Math.hypot(point.x-last.x,point.y-last.y)>10)){a.samples=[];if(!last.moving&&Math.hypot(point.x-last.x,point.y-last.y)<5)a.samples.push({...last,t:received-SEND_MS});}
  a.samples.push(point);if(a.samples.length>8)a.samples.shift();
 });
 for(const [i,a] of peer.hackers)if(i>=payload.h.length){a.el.remove();peer.hackers.delete(i);}
 count();
}
// A small playback buffer renders successive network snapshots at display refresh rate.
let previous=0;
function draw(time){const dt=Math.min(.1,(time-previous)/1000||0);previous=time;const playback=time-RENDER_LAG;
 for(const peer of remotes.values())for(const a of peer.hackers.values()){
  const frames=a.samples;if(!frames.length)continue;
  while(frames.length>2&&frames[1].t<=playback)frames.shift();
  const p=frames[0],q=frames[1]||p;
  const f=q.t===p.t?1:Math.max(0,Math.min(1,(playback-p.t)/(q.t-p.t)));
  const x=p.x+(q.x-p.x)*f,y=p.y+(q.y-p.y)*f;
  const travelled=Math.hypot((x-a.x)*1416/864,y-a.y);
  const moving=travelled>.0001||(q.moving===1&&playback<=q.t+150);
  if(moving)a.phase+=Math.max(travelled*3,dt*6);
  a.x=x;a.y=y;
  const state=f<1?p:q,src='assets/sprites/walk'+state.sprite+'-'+(moving?Math.floor(a.phase)%8:0)+'.png';
  if(a.lastSprite!==src){a.img.src=src;a.lastSprite=src;}
  if(a.lastDir!==state.dir){a.img.style.transform='scaleX('+state.dir+')';a.lastDir=state.dir;}
  if(a.lastRarity!==state.rarity){a.img.style.filter='drop-shadow(0 0 4px '+rarities[state.rarity]+')';a.lastRarity=state.rarity;}
  if(a.renderX!==x){a.el.style.left=x+'%';a.renderX=x;}
  if(a.renderY!==y){const scale=.65+y/100*.65;a.el.style.top=y+'%';a.el.style.width=2.6*scale+'%';a.el.style.height=7*scale+'%';const z=Math.round(y*10);if(a.renderZ!==z){a.el.style.zIndex=z;a.renderZ=z;}a.renderY=y;}
 }
 requestAnimationFrame(draw);
}
requestAnimationFrame(draw);
async function stop(){++generation;ready=false;starting=false;owner=null;lastSent='';clear();const c=channel;channel=null;if(c&&client)try{await client.removeChannel(c);}catch{}}
function matchesUser(user,address){
 if(!validOwner(address)||!Array.isArray(user?.identities))return false;
 const expected='web3:solana:'+address;
 return user.identities.some(i=>{
  if(i?.provider!=='web3')return false;
  const d=i.identity_data||{};
  if(d.chain&&d.chain!=='solana'||d.address&&d.address!==address)return false;
  return i.provider_id===expected||i.id===expected||d.sub===expected||(d.chain==='solana'&&d.address===address);
 });
}
// Canonical SIWS field ordering, required by strict Phantom message parsers.
function hcSiwsMessage(address,uri,nonce,issuedAt,expirationTime){
 const url=new URL(uri);
 if(!validOwner(address)||url.protocol!=='https:'||!/^[A-Za-z0-9]{8,}$/.test(nonce))throw Error('Dados de autenticação inválidos.');
 return [url.host+' wants you to sign in with your Solana account:',address,'','Sign in to CyberCity Devnet. No transaction or transfer is authorized.','','URI: '+url.href,'Version: 1','Nonce: '+nonce,'Issued At: '+issuedAt,'Expiration Time: '+expirationTime].join('\n');
}
async function getClient(){
 if(client)return client;
 if(!clientPromise)clientPromise=(async()=>{
  if(!config.url||!config.key)throw Error('Configuração indisponível');
  const {createClient}=await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm');
  client=createClient(config.url,config.key,{auth:{persistSession:true,storage:sessionStorage,storageKey:'hc-mp-auth-v1',autoRefreshToken:true,detectSessionInUrl:false},realtime:{params:{eventsPerSecond:2}}});
  client.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||(authOwner&&Array.isArray(session?.user?.identities)&&session.user.identities.length>0&&!matchesUser(session.user,authOwner))){authOwner=null;authChecked=null;void stop();}});
  return client;
 })().catch(e=>{clientPromise=null;throw e;});
 return clientPromise;
}
async function authorize(interactive=false){
 const p=local();if(!p||authBusy)return;
 if(ready)return;
 if(channel)await stop();
 authBusy=true;authChecked=p.owner;authError='';renderList();
 try{
  const c=await getClient();
  let {data:{session}}=await c.auth.getSession();
  let user=null;
  if(session){const response=await c.auth.getUser();if(!response.error)user=response.data.user;}
  if(!matchesUser(user,p.owner)){
   if(!interactive){status('Autenticar multiplayer');return;}
   const provider=walletProvider();
   const check=()=>{if(local()?.owner!==p.owner||walletProvider()!==provider||walletPublicKey(provider?.publicKey)!==p.owner)throw Error('A carteira mudou. Tente novamente.');};
   check();
   if(typeof provider?.signMessage!=='function')throw Error('Esta carteira não oferece assinatura de mensagem. Use uma carteira compatível.');
   const wallet={publicKey:{toBase58:()=>p.owner},signMessage:async(message)=>{
     check();const signed=await provider.signMessage(message,'utf8');check();
     const signature=signed?.signature??signed;
     if(!(signature instanceof Uint8Array)||signature.length!==64)throw Error('Assinatura inválida da carteira.');
     return signature;
   }};
   const uri=location.origin+'/',nonce=crypto.randomUUID().replaceAll('-',''),issuedAt=new Date().toISOString(),expirationTime=new Date(Date.now()+300000).toISOString();
   let response;
   if(activeWalletChoice==='brave'||provider.isBraveWallet){
    // Preserve the already validated Brave flow.
    response=await c.auth.signInWithWeb3({chain:'solana',wallet,statement:'Autenticar minha carteira no multiplayer CyberCity Devnet. Nenhuma transferencia ou transacao sera autorizada.',options:{url:uri,signInWithSolana:{nonce,expirationTime}}});
   }else{
    // Sign canonical SIWS bytes, then let Supabase verify the exact message and signature.
    const message=hcSiwsMessage(p.owner,uri,nonce,issuedAt,expirationTime);
    const signature=await wallet.signMessage(new TextEncoder().encode(message));
    check();
    response=await c.auth.signInWithWeb3({chain:'solana',message,signature});
   }
   if(response.error)throw response.error;
   session=response.data.session;
   check();
   if(!session)throw Error('Supabase não retornou uma sessão de login.');
   // Read the authoritative user profile; a token response may omit identities.
   const verified=await c.auth.getUser(session.access_token);
   if(verified.error)throw verified.error;
   user=verified.data.user;
   check();
   if(!matchesUser(user,p.owner))throw Error('A identidade Web3 verificada pelo Supabase não corresponde à carteira conectada.');
  }
  if(local()?.owner!==p.owner)return;
  authOwner=p.owner;await c.realtime.setAuth(session.access_token);
  if(local()?.owner!==p.owner){authOwner=null;return;}
  await start(p);
 }catch(e){authError=String(e?.message||e);status('Autenticar multiplayer');console.warn('CyberCity login:',authError);}
 finally{authBusy=false;renderList();}
}
async function start(p){
 if(starting||authOwner!==p.owner||ready)return;
 starting=true;const g=++generation;owner=p.owner;status('Conectando multiplayer');
 try{
  const c=client.channel('hackercity-devnet-global-v2',{config:{broadcast:{self:false},presence:{key:id},private:true}});
  channel=c;
  c.on('broadcast',{event:'state'},({payload})=>{if(g===generation)receive(payload);});
  c.on('presence',{event:'sync'},()=>{if(g!==generation)return;const keys=new Set(Object.keys(c.presenceState()));for(const key of remotes.keys())if(!keys.has(key))remove(key);count();});
  c.subscribe(async (state,err)=>{if(g!==generation)return;
   if(state==='SUBSCRIBED'){ready=true;starting=false;lastSent='';lastAt=0;authError='';try{await c.track({joined:true});if(g===generation){count();await send();}}catch(e){authError=String(e.message||e);}}
   else if(['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(state)){ready=false;starting=false;clear();authError=err?.message||'Canal privado indisponível. Verifique as políticas Realtime no Supabase.';status('Multiplayer: reconectar');renderList();}
  });
 }catch(e){if(g===generation){starting=false;ready=false;authError=String(e.message||e);status('Multiplayer indisponível');}}
}
async function send(){if(!ready||!channel)return;const p=snapshot();if(!p||p.owner!==owner)return;const text=JSON.stringify(p.h),now=Date.now();if(text===lastSent&&now-lastAt<10000)return;lastSent=text;lastAt=now;try{await channel.send({type:'broadcast',event:'state',payload:p});}catch{}}
let retryAt=0;
setInterval(async()=>{
 const p=local();
 if(!p){if(owner||channel)await stop();if(!connected){authOwner=null;authChecked=null;}status('Multiplayer: conecte e cadastre');return;}
 if(owner&&owner!==p.owner){await stop();authOwner=null;authChecked=null;}
 if(authOwner!==p.owner){if(!authBusy&&authChecked!==p.owner)void authorize(false);return;}
 if(!ready&&!starting&&!authBusy&&Date.now()>retryAt){retryAt=Date.now()+15000;await stop();await start(p);return;}
 for(const [key,v] of remotes)if(Date.now()-v.seen>22000)remove(key);
 if(ready){count();await send();}
},SEND_MS);
window.addEventListener('pagehide',()=>{if(channel)void channel.untrack();});
// Preload the same 24 walk frames used by the city, avoiding stalls when motion starts.
for(let i=0;i<3;i++)for(let j=0;j<8;j++){const img=new Image();img.src='assets/sprites/walk'+i+'-'+j+'.png';}
status('Multiplayer: aguardando carteira');
