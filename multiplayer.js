// Public Devnet presence only. No token transfers, authority or economic data.
const config=window.HC_MULTIPLAYER_CONFIG||{};
const badge=document.getElementById('hcOnline');
const id=crypto.randomUUID();
const remotes=new Map();
let client=null,channel=null,owner=null,ready=false,starting=false,lastSent='',lastAt=0,generation=0;
let authOwner=null,authBusy=false,authChecked=null,authError='',clientPromise=null;
let listSignature='',listNode=null;const SEND_MS=500,RENDER_LAG=650;
const SPEECH_MS=8000,SPEECH_COOLDOWN=5000,SPEECH_MAX=100,SPEECH_RANGE=24;
let speech=null,speechInput=null,speechActor=null,lastSpeechAt=0;
const visibleSpeech=new Map();let speechFrame=0;
function speechText(value){return typeof value==='string'?Array.from(value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim()).slice(0,SPEECH_MAX).join(''):'';}
function speechValid(v){return !!v&&typeof v==='object'&&validId(v.id)&&Number.isInteger(v.i)&&v.i>=0&&v.i<24&&typeof v.text==='string'&&v.text.length<=200&&speechText(v.text)===v.text&&v.text.length>0;}
const speechStyle=document.createElement('style');
speechStyle.textContent='.hc-speech,.hc-speech-input{position:absolute;left:50%;bottom:100%;transform:translateX(-50%);z-index:12;font:700 12px/1.35 system-ui,sans-serif;color:#fff;text-shadow:0 1px 3px #000;max-width:190px;box-sizing:border-box}.hc-speech{width:max-content;white-space:normal;overflow-wrap:anywhere;text-align:center;pointer-events:none;padding:5px 8px;background:#090b1be8;border:1px solid #55dfff;border-radius:5px;box-shadow:0 0 7px #39dcff44}.hc-remote-person .hc-speech{bottom:calc(100% + 18px)}.hc-speech-input{width:170px;max-width:none;background:#0e1023;border:1px solid #39dcff;border-radius:5px;padding:7px;outline:none;pointer-events:auto}.hc-speech-input:focus{box-shadow:0 0 9px #39dcff80}';
document.head.append(speechStyle);
// Render messages in a separate screen-space layer, above map occlusion and actor stacking contexts.
const speechLayer=document.createElement('div');speechLayer.style.cssText='position:fixed;inset:0;z-index:1000;pointer-events:none;overflow:hidden';speechLayer.setAttribute('aria-live','polite');document.body.append(speechLayer);
function drawSpeech(){
 speechFrame=0;const now=performance.now();const viewport=vp.getBoundingClientRect();
 for(const [key,b] of visibleSpeech){
  if(now>=b.until||!b.actor.el.isConnected){b.node.remove();visibleSpeech.delete(key);continue;}
  const rect=b.actor.el.getBoundingClientRect();const x=rect.left+rect.width/2,y=rect.top-(b.remote?18:5);
  b.node.hidden=rect.right<viewport.left||rect.left>viewport.right||rect.bottom<viewport.top||rect.top>viewport.bottom;
  b.node.style.left=Math.max(viewport.left+8,Math.min(viewport.right-8,x))+'px';b.node.style.top=Math.max(viewport.top+30,y)+'px';
 }
 if(visibleSpeech.size)speechFrame=requestAnimationFrame(drawSpeech);
}
function bubble(a,text){
 if(!a?.el?.isConnected)return;
 visibleSpeech.get(a)?.node.remove();
 const node=document.createElement('span');node.className='hc-speech';node.textContent=text;
 node.style.cssText='position:absolute;bottom:auto;transform:translate(-50%,-100%);font-size:14px;max-width:min(240px,80vw);padding:7px 11px;z-index:1';
 speechLayer.append(node);visibleSpeech.set(a,{actor:a,node,remote:a.el.classList.contains('hc-remote-person'),until:performance.now()+SPEECH_MS});
 if(!speechFrame)speechFrame=requestAnimationFrame(drawSpeech);
}
function closeSpeech(){const input=speechInput;speechInput=null;speechActor=null;input?.remove();}
function startSpeech(){
 if(!ready||!local()||!selected||selected.vehicle||!selected.el.isConnected||!modal.hidden)return;
 const a=selected,idx=actors.filter(x=>!x.vehicle).indexOf(a);if(idx<0||idx>=24)return;
 closeSpeech();const input=document.createElement('input');input.type='text';input.className='hc-speech-input';input.placeholder='Digite e pressione Enter';input.setAttribute('aria-label','Mensagem do personagem');input.maxLength=SPEECH_MAX;input.autocomplete='off';
 a.el.querySelector('.hc-speech')?.remove();speechInput=input;speechActor=a;a.el.append(input);
 input.addEventListener('pointerdown',e=>e.stopPropagation());input.addEventListener('click',e=>e.stopPropagation());
 input.addEventListener('blur',()=>{if(speechInput===input)closeSpeech()});
 input.addEventListener('keydown',e=>{e.stopPropagation();if(e.isComposing)return;if(e.key==='Escape'){e.preventDefault();closeSpeech();return;}if(e.key!=='Enter')return;e.preventDefault();const text=speechText(input.value),now=Date.now();if(!text){closeSpeech();return;}if(now-lastSpeechAt<SPEECH_COOLDOWN){input.setCustomValidity('Aguarde alguns segundos antes de enviar outra mensagem.');input.reportValidity();return;}if(!ready||local()?.owner!==owner||selected!==a||actors.filter(x=>!x.vehicle)[idx]!==a){input.setCustomValidity('Conexão ou personagem alterado. Tente novamente.');input.reportValidity();return;}lastSpeechAt=now;speech={id:crypto.randomUUID(),i:idx,text,until:now+SPEECH_MS};closeSpeech();bubble(a,text);void send();});
 input.addEventListener('input',()=>input.setCustomValidity(''));input.focus({preventScroll:true});
}
window.addEventListener('keydown',e=>{if(e.key!=='Enter'||e.repeat||e.isComposing||e.defaultPrevented||e.target?.closest?.('input,textarea,button,select,[contenteditable=true]')||!modal.hidden||!ready||!selected)return;e.preventDefault();e.stopPropagation();startSpeech();},true);
function receiveSpeech(peer,v){if(!speechValid(v)||peer.lastSpeechId===v.id)return;peer.lastSpeechId=v.id;const now=Date.now();if(now-(peer.lastSpeechAt||0)<SPEECH_COOLDOWN-500)return;peer.lastSpeechAt=now;const a=peer.hackers.get(v.i);if(!a)return;const near=actors.some(b=>!b.vehicle&&Math.hypot((b.pos[0]-a.x)*1416/864,b.pos[1]-a.y)<=SPEECH_RANGE);if(near)bubble(a,v.text);}

const short=v=>v.slice(0,4)+'…'+v.slice(-4);
const validOwner=v=>typeof v==='string'&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v);
const rarities=['#a9c1ce','#39aaff','#bb70ff','#ffb340','#ff557d'];
const validId=v=>typeof v==='string'&&/^[0-9a-f-]{36}$/.test(v);
function status(message,on=false){const label='● '+message;if(badge.textContent!==label)badge.textContent=label;badge.classList.toggle('hc-online-active',on);}
function remove(key){const peer=remotes.get(key);if(peer){for(const a of peer.hackers.values())a.el.remove();remotes.delete(key);}}
function clear(){for(const key of remotes.keys())remove(key);}
function local(){if(window.HC_MULTIPLAYER_LOGIN_READY?.()!==true)return null;const p=window.HC_MULTIPLAYER_PLAYER?.();return p&&validOwner(p.owner)?p:null;}
// Prompt at most once per connected wallet session; a rejected signature is never looped.
function shouldAutoAuthorize(p){return !!p&&!authBusy&&authOwner!==p.owner&&authChecked!==p.owner;}
function renderList(){
 const list=document.getElementById('hcOnlineList');if(!list)return;
 const wallets=new Map();const p=local();if(p)wallets.set(p.owner,{count:p.rarities.length,local:true});
 for(const v of remotes.values())if(!wallets.has(v.owner))wallets.set(v.owner,{count:v.hackers.size,local:false});
 const sig=JSON.stringify([ready,authBusy,authOwner,authError,[...wallets]]);if(list===listNode&&sig===listSignature)return;listNode=list;listSignature=sig;
 list.replaceChildren();
 const intro=document.createElement('p');intro.textContent=ready?wallets.size+' jogador(es) nesta cidade · Devnet':'Multiplayer ainda não conectado.';list.append(intro);
 if(!ready&&local()){const hint=document.createElement('p');hint.className='muted';hint.textContent=authError||'Conexão automática com a cidade compartilhada.';list.append(hint);if(authOwner===local()?.owner){const b=document.createElement('button');b.type='button';b.className='action';b.textContent='Reconectar cidade';b.onclick=()=>void authorize(false);list.append(b);}}
 for(const [address,v] of wallets){const row=document.createElement('div');row.className='item';const title=document.createElement('span');title.textContent='CyberPunk '+short(address)+(v.local?' (você)':'');const count=document.createElement('strong');count.textContent=v.count+' CyberPunk(s)';row.append(title,count);list.append(row);}
}
badge.onclick=()=>{openPanel('ranking');renderList();};
function count(){if(!ready)return;const unique=new Set([...remotes.values()].map(v=>v.owner));if(owner)unique.add(owner);status(unique.size+' online',true);renderList();}
function snapshot(){
 const p=local();if(!p)return null;
 const own=actors.filter(a=>!a.vehicle).slice(0,1);
 return {id,owner:p.owner,character:globalThis.CCCharacterCatalog?.sprite(own[0]?.teamCharacter,0)?own[0].teamCharacter:null,h:own.map((a,i)=>[Math.round(a.pos[0]*100)/100,Math.round(a.pos[1]*100)/100,a.dir<0?-1:1,a.queue.length?1:0,Number.isInteger(a.teamSkin)&&a.teamSkin>=0&&a.teamSkin<=2?a.teamSkin:i%3,p.rarities[i]??0]),speech:speech&&Date.now()<speech.until&&speech.i<own.length?{id:speech.id,i:speech.i,text:speech.text}:null};
}
function receive(payload){
 if(!ready||!payload||!validId(payload.id)||payload.id===id||!validOwner(payload.owner)||payload.owner===owner||!Array.isArray(payload.h)||payload.h.length>1)return;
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
  if(!a){const el=document.createElement('div');el.className='original-actor original-person hc-remote-person';const img=document.createElement('img');img.alt='';const tag=document.createElement('span');tag.className='hc-remote-tag';tag.textContent='CyberPunk '+short(peer.owner)+(payload.h.length>1?' #'+(i+1):'');el.append(img,tag);document.getElementById('citizens').append(el);a={el,img,tag,x:h[0],y:h[1],phase:0,samples:[],lastSprite:null,lastDir:null,lastRarity:null};peer.hackers.set(i,a);}
  const last=a.samples.at(-1),point={t:received,x:h[0],y:h[1],dir:h[2],moving:h[3],sprite:h[4],rarity:h[5],character:globalThis.CCCharacterCatalog?.sprite(payload.character,0)?payload.character:null};
  if(last&&(received-last.t>2000||Math.hypot(point.x-last.x,point.y-last.y)>10)){a.samples=[];if(!last.moving&&Math.hypot(point.x-last.x,point.y-last.y)<5)a.samples.push({...last,t:received-SEND_MS});}
  a.samples.push(point);if(a.samples.length>8)a.samples.shift();
 });
 for(const [i,a] of peer.hackers)if(i>=payload.h.length){a.el.remove();peer.hackers.delete(i);}
 receiveSpeech(peer,payload.speech);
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
  const state=f<1?p:q,src=globalThis.CCCharacterCatalog?.sprite(state.character,moving?Math.floor(a.phase)%8:0)||'assets/sprites/walk'+state.sprite+'-'+(moving?Math.floor(a.phase)%8:0)+'.png';
  if(a.lastSprite!==src){a.img.src=src;a.lastSprite=src;}
  if(a.lastDir!==state.dir){a.img.style.transform='scaleX('+state.dir+')';a.lastDir=state.dir;}
  if(a.lastRarity!==state.rarity){a.img.style.filter='drop-shadow(0 0 4px '+rarities[state.rarity]+')';a.lastRarity=state.rarity;}
  if(a.renderX!==x){a.el.style.left=x+'%';a.renderX=x;}
  if(a.renderY!==y){const scale=.65+y/100*.65;a.el.style.top=y+'%';a.el.style.width=2.6*scale+'%';a.el.style.height=7*scale+'%';const z=Math.round(y*10);if(a.renderZ!==z){a.el.style.zIndex=z;a.renderZ=z;}a.renderY=y;}
 }
 requestAnimationFrame(draw);
}
requestAnimationFrame(draw);
async function stop(){closeSpeech();for(const b of visibleSpeech.values())b.node.remove();visibleSpeech.clear();speech=null;lastSpeechAt=0;++generation;ready=false;starting=false;owner=null;lastSent='';clear();const c=channel;channel=null;if(c&&client)try{await client.removeChannel(c);}catch{}}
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
  client=createClient(config.url,config.key,{auth:{persistSession:true,storage:localStorage,storageKey:'hc-mp-auth-v1',autoRefreshToken:true,detectSessionInUrl:false},realtime:{params:{eventsPerSecond:2}}});
  client.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||(authOwner&&Array.isArray(session?.user?.identities)&&session.user.identities.length>0&&!matchesUser(session.user,authOwner))){authOwner=null;authChecked=null;void stop();}});
  return client;
 })().catch(e=>{clientPromise=null;throw e;});
 return clientPromise;
}
async function authorize(interactive=false){
 const p=local();if(!p||authBusy)return;
 if(ready)return;
 if(channel)await stop();
 authBusy=true;authChecked=p.owner;authError='';status('Entrando na cidade compartilhada');renderList();
 try{
  const c=await getClient();
  let {data:{session}}=await c.auth.getSession();
  let user=null;
  if(session){const response=await c.auth.getUser();if(!response.error)user=response.data.user;}
  if(!matchesUser(user,p.owner)){
   if(!interactive){status('Sessão indisponível · entre novamente');return;}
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
 }catch(e){authError=String(e?.message||e);status('Sessão indisponível');console.warn('CyberCity login:',authError);}
 finally{authBusy=false;renderList();}
}
window.CCGameSessionLogin=()=>authorize(true);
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
let stateSending=false;
async function send(){if(!ready||!channel||stateSending)return;const p=snapshot();if(!p||p.owner!==owner)return;const text=JSON.stringify([p.h,p.speech,p.character]),now=Date.now();if(text===lastSent&&now-lastAt<10000)return;
 const c=channel,g=generation;stateSending=true;
 try{const result=await c.send({type:'broadcast',event:'state',payload:p});if(result==='ok'&&g===generation&&c===channel){lastSent=text;lastAt=now;}}
 catch{}finally{stateSending=false;}
}
let retryAt=0;
setInterval(async()=>{
 if(speechInput&&(!ready||selected!==speechActor||!speechActor?.el.isConnected||!modal.hidden))closeSpeech();
 const p=local();
 if(!p){if(owner||channel)await stop();if(!connected){authOwner=null;authChecked=null;}status('Multiplayer: conecte e cadastre');return;}
 if(owner&&owner!==p.owner){await stop();authOwner=null;authChecked=null;}
 if(authOwner!==p.owner){if(shouldAutoAuthorize(p))void authorize(false);return;}
 if(!ready&&!starting&&!authBusy&&Date.now()>retryAt){retryAt=Date.now()+15000;await stop();await start(p);return;}
 for(const [key,v] of remotes)if(Date.now()-v.seen>22000)remove(key);
 if(ready){count();await send();}
},SEND_MS);
window.addEventListener('pagehide',()=>{if(channel)void channel.untrack();});
// Preload the same 24 walk frames used by the city, avoiding stalls when motion starts.
for(let i=0;i<3;i++)for(let j=0;j<8;j++){const img=new Image();img.src='assets/sprites/walk'+i+'-'+j+'.png';}
status('Multiplayer: aguardando carteira');

// Clans are persisted server-side, bound to the verified multiplayer wallet.
// No local HC deduction, bonus, or payout is performed.
data.clan=['Clã',()=>'<section id="ccClanPanel" class="hc-menu-card"><h3>CLÃS · DEVNET</h3><p>Crie sua comunidade e convide outros CyberPunks.</p><p class="muted">Criação gratuita durante os testes. Bônus e comissões ainda não estão ativos.</p><div id="ccClanState" role="status">Conectando ao serviço de clãs…</div></section>'];
let clanLoading=false,clanRoot=null,clanOwner=null;
const clanRoles={leader:'Líder',officer:'Oficial',member:'Membro'};
const clanNode=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;if(cls)n.className=cls;return n;};
function clanButton(parent,label,fn){const b=clanNode('button',label,'action');b.type='button';b.onclick=fn;parent.append(b);return b;}
function clanInput(parent,label,max){const l=clanNode('label',label),i=document.createElement('input');i.maxLength=max;i.autocomplete='off';l.append(i);parent.append(l);return i;}
async function clanRequest(action='state',payload={}){
 const p=local();if(!p)throw Error('Conecte a carteira e conclua o cadastro.');
 const c=await getClient();const {data:{session}}=await c.auth.getSession();
 if(!session)throw Error('Sessão do jogo indisponível. Entre novamente pelo endereço oficial.');
 const verified=await c.auth.getUser(session.access_token);if(verified.error||!matchesUser(verified.data.user,p.owner))throw Error('Sessão do jogo inválida. Entre novamente.');
 const r=await fetch('/api/clans',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify({wallet:p.owner,action,data:payload}),signal:AbortSignal.timeout(16000)});
 const result=await r.json();if(!r.ok)throw Error(result.error||'Serviço indisponível.');
 if(local()?.owner!==p.owner)throw Error('A carteira mudou.');
 return result;
}
async function clanRun(root,action='state',payload={}){
 if(clanLoading||!root?.isConnected)return;clanLoading=true;
 const status=root.querySelector('#ccClanStatus')||clanNode('p','', 'muted');status.id='ccClanStatus';
 if(!status.isConnected)root.prepend(status);
 status.textContent='Processando…';for(const b of root.querySelectorAll('button'))b.disabled=true;
 try{const state=await clanRequest(action,payload);if(root.isConnected)clanRender(root,state);}
 catch(e){if(root.isConnected){status.textContent=String(e.message||e);for(const b of root.querySelectorAll('button'))b.disabled=false;if(!root.querySelector('button'))clanLoginControls(root);}}
 finally{clanLoading=false;}
}
function clanLoginControls(root){
 clanButton(root,'Atualizar',()=>void clanRun(root));
}
function clanRender(root,state){
 root.replaceChildren();
 const status=clanNode('p','','muted');status.id='ccClanStatus';status.setAttribute('role','status');root.append(status);
 const me=local()?.owner;const clan=state.clan;
 const run=(a,d)=>void clanRun(root,a,d);
 clanButton(root,'↻ Atualizar',()=>run('state'));
 if(!clan){
  root.append(clanNode('h3','Criar clã · gratuito na Devnet'));
  const name=clanInput(root,'Nome do clã',32),tag=clanInput(root,'Sigla (2–6 caracteres)',6);
  const label=clanNode('label','Emblema');const emblem=document.createElement('select');
  for(const v of ['⚡','🛡','🔥','💎','👑','☠']){const o=clanNode('option',v);o.value=v;emblem.append(o);}label.append(emblem);root.append(label);
  clanButton(root,'CRIAR CLÃ',()=>run('create',{name:name.value,tag:tag.value.toUpperCase(),emblem:emblem.value}));
  root.append(clanNode('h3','Convites recebidos'));
  if(!state.invites?.length)root.append(clanNode('p','Nenhum convite pendente.','muted'));
  for(const i of state.invites||[]){const row=clanNode('div',undefined,'item');row.append(clanNode('strong',i.emblem+' ['+i.tag+'] '+i.name));clanButton(row,'Aceitar',()=>run('accept',{clan_id:i.clan_id}));clanButton(row,'Recusar',()=>run('decline',{clan_id:i.clan_id}));root.append(row);}
 }else{
  root.append(clanNode('h3',clan.emblem+' ['+clan.tag+'] '+clan.name),clanNode('p',clanRoles[clan.role]+' · '+state.members.length+'/'+clan.capacity+' membros'));
  if(['leader','officer'].includes(clan.role)){
   const address=clanInput(root,'Carteira Solana do jogador',44);
   clanButton(root,'Convidar jogador',()=>run('invite',{wallet:address.value.trim()}));
   for(const i of state.outgoing||[]){const row=clanNode('div',undefined,'item');row.append(clanNode('span','Convite: '+short(i.wallet)));clanButton(row,'Cancelar convite',()=>run('cancel_invite',{wallet:i.wallet}));root.append(row);}
  }
  const command=clanNode('section',undefined,'hc-command-panel');
  command.style.cssText='border:1px solid #8271bd;border-radius:10px;padding:12px;margin:12px 0;background:#151529';
  command.append(clanNode('h3','⚔ CYBER COMMAND'),clanNode('p','Hierarquia militar · patentes por experiência'),clanNode('p','Patente pessoal: aguardando integração da experiência.','muted'));
  for(const [rank,level,emblem] of [['Soldado',10,'🛡'],['Sargento',20,'🎖'],['Capitão',30,'⭐'],['Coronel',40,'🌟'],['General',50,'👑']]){
   const line=clanNode('div',undefined,'item');line.append(clanNode('strong',emblem+' '+rank),clanNode('span','Nível '+level+' · 2% futuro'));command.append(line);
  }
  command.append(clanNode('p','Guerra e recompensas de comando desativadas. Nenhuma comissão é cobrada ou paga.','muted'));root.append(command);
  root.append(clanNode('h3','Membros'));
  for(const m of state.members){const row=clanNode('div',undefined,'item');const t=clanNode('span',short(m.wallet)+(m.wallet===me?' (você)':'')+' · '+clanRoles[m.role]);t.title=m.wallet;row.append(t);
   if(clan.role==='leader'&&m.wallet!==me){clanButton(row,m.role==='officer'?'Rebaixar':'Promover',()=>run(m.role==='officer'?'demote':'promote',{wallet:m.wallet}));clanButton(row,'Expulsar',()=>{if(confirm('Remover este membro?'))run('kick',{wallet:m.wallet});});clanButton(row,'Transferir liderança',()=>{if(confirm('Transferir a liderança para este jogador?'))run('transfer',{wallet:m.wallet});});}
   root.append(row);
  }
  clanButton(root,clan.role==='leader'&&state.members.length===1?'Encerrar clã':'Sair do clã',()=>{if(confirm('Confirma sair do clã?'))run('leave');});
 }
 root.append(clanNode('h3','Ranking de clãs · por membros'));
 if(!state.ranking?.length)root.append(clanNode('p','Ainda não há clãs.','muted'));
 for(const [i,r] of (state.ranking||[]).entries()){const row=clanNode('div',undefined,'item');row.append(clanNode('strong',(i+1)+'. '+r.emblem+' ['+r.tag+'] '+r.name),clanNode('span',r.members+' membros'));root.append(row);}
}
setInterval(()=>{
 const root=document.getElementById('ccClanState'),p=local();
 if(!root||modal.hidden){clanRoot=null;return;}
 if(root===clanRoot&&clanOwner===p?.owner)return;
 if(clanLoading)return;
 clanRoot=root;clanOwner=p?.owner;
 root.replaceChildren();const status=clanNode('p','Autenticando carteira…','muted');status.id='ccClanStatus';root.append(status);
 if(p)void clanRun(root);else{status.textContent='Entre na cidade para acessar os clãs.';clanLoginControls(root);}
},650);


 // Persistent invitations: independent of realtime presence; never prompt for a wallet signature.
 let inviteOwner=null,inviteNotice=null,inviteSeen=new Set(),inviteBusy=false,inviteNext=0,inviteEpoch=0;
 function clearInviteNotice(){inviteNotice?.remove();inviteNotice=null;}
 function showClanInvite(wallet,invite){
  clearInviteNotice();
  const panel=clanNode('section');inviteNotice=panel;panel.setAttribute('role','status');
  panel.style.cssText='position:fixed;right:16px;top:88px;z-index:1100;width:min(340px,calc(100vw - 32px));box-sizing:border-box;padding:18px;border:1px solid #a56aff;border-radius:12px;background:#10172b;color:#effaff;box-shadow:0 10px 40px #0009';
  panel.append(clanNode('h3','Novo convite de clã'),clanNode('p',invite.emblem+' ['+invite.tag+'] '+invite.name),clanNode('p','Você foi convidado para integrar este clã.'));
  const msg=clanNode('p','','muted');panel.append(msg);
  async function respond(action){
   if(inviteBusy||local()?.owner!==wallet||inviteNotice!==panel)return;
   inviteBusy=true;for(const b of panel.querySelectorAll('button'))b.disabled=true;
   try{const state=await clanRequest(action,{clan_id:invite.clan_id});if(local()?.owner!==wallet||inviteNotice!==panel)return;clearInviteNotice();const root=document.getElementById('ccClanState');if(root?.isConnected&&!clanLoading)clanRender(root,state);if(action==='accept'&&state.clan){panel.replaceChildren(clanNode('h3','🎉 Parabéns!'),clanNode('p','Agora você faz parte do clã '+state.clan.emblem+' ['+state.clan.tag+'] '+state.clan.name+'!'));panel.style.borderColor='#42e7a5';clanButton(panel,'Continuar',()=>panel.remove());document.body.append(panel);setTimeout(()=>panel.remove(),15000);}inviteNext=0;}
   catch(e){if(inviteNotice===panel){msg.textContent=String(e.message||e);for(const b of panel.querySelectorAll('button'))b.disabled=false;}}
   finally{inviteBusy=false;}
  }
  clanButton(panel,'Aceitar',()=>void respond('accept'));
  clanButton(panel,'Recusar',()=>void respond('decline'));
  clanButton(panel,'Ver depois',()=>{clearInviteNotice();});
  document.body.append(panel);
 }
 async function checkClanInvites(){
  const p=local(),wallet=p?.owner||null;
  if(wallet!==inviteOwner){inviteOwner=wallet;inviteEpoch++;inviteSeen.clear();clearInviteNotice();inviteNext=0;}
  if(!wallet||inviteBusy||authBusy||document.hidden||Date.now()<inviteNext)return;
  inviteNext=Date.now()+15000;inviteBusy=true;const epoch=inviteEpoch;
  try{
   const state=await clanRequest();
   if(epoch!==inviteEpoch||local()?.owner!==wallet)return;
   const pending=state.clan?[]:(state.invites||[]);
   const ids=new Set(pending.map(i=>String(i.clan_id)));
   for(const key of inviteSeen)if(!ids.has(key))inviteSeen.delete(key);
   if(inviteNotice&&!ids.has(inviteNotice.dataset.clanId))clearInviteNotice();
   if(!inviteNotice){const next=pending.find(i=>!inviteSeen.has(String(i.clan_id)));if(next){inviteSeen.add(String(next.clan_id));showClanInvite(wallet,next);inviteNotice.dataset.clanId=String(next.clan_id);}}
  }catch{}finally{inviteBusy=false;}
 }
 setInterval(()=>void checkClanInvites(),1000);
 window.addEventListener('focus',()=>{inviteNext=0;void checkClanInvites();});
