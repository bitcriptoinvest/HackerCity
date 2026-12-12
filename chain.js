// Devnet contract client; never imports local balances into the chain.
(()=>{
const cfg=window.HC_CHAIN;
const isCreator=()=>connected===cfg.creator && walletProvider()?.publicKey?.toString()===cfg.creator;
// Share one RPC connection per tab. Pace calls across menus and batch operations.
// Retry only explicitly read-only RPC methods on 429; never sign or resend a write.
function hcRpcFetchFactory(fetcher,clock=()=>Date.now(),sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
 let queue=Promise.resolve(),nextStart=0,cooldown=0;
 const readOnly=method=>typeof method==='string'&&(/^(get|is)[A-Z]/.test(method)||['simulateTransaction','minimumLedgerSlot'].includes(method));
 return (input,init)=>{
  let request=null;try{request=JSON.parse(init?.body||'null');}catch{}
  const messages=Array.isArray(request)?request:[request];
  const retryable=messages.length>0&&messages.every(x=>readOnly(x?.method));
  const queuedAt=clock();
  const run=async()=>{
   let response;
   for(let attempt=0;attempt<(retryable?3:1);attempt++){
    const delay=Math.max(0,nextStart-clock(),cooldown-clock());
    // Discard stale queued work rather than letting it block a new login
    // or transmit after the UI has already timed out.
    if(clock()-queuedAt+delay>7000)throw Error('RPC Devnet temporariamente ocupado (429 ou fila saturada). Nenhuma nova requisição enviada.');
    if(delay)await sleep(delay);
    if(init?.signal?.aborted)throw new DOMException('Consulta cancelada.','AbortError');
    nextStart=clock()+350;
    const controller=new AbortController(),signal=init?.signal;
    const abort=()=>controller.abort();
    signal?.addEventListener('abort',abort,{once:true});
    const timer=setTimeout(abort,8000);
    try{
     if(signal?.aborted)abort();
     response=await fetcher(input,{...init,signal:controller.signal});
    }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
    if(response.status!==429)return response;
    const raw=response.headers?.get('Retry-After'),seconds=raw!==null&&raw!==undefined&&raw!==''?Number(raw):NaN;
    const date=raw&&!Number.isFinite(seconds)?Date.parse(raw):NaN;
    const wait=Math.max(1500*(attempt+1),Number.isFinite(seconds)?seconds*1000:Number.isFinite(date)?date-clock():0);
    // Respect provider cooldown across all calls; do not hold the current request
    // through a long Retry-After or retry writes.
    cooldown=Math.max(cooldown,clock()+wait);
    if(!retryable||attempt===2||wait>5000||clock()-queuedAt+wait>7000)return response;
    try{await response.body?.cancel();}catch{}
   }
   return response;
  };
  const task=queue.then(run,run);queue=task.then(()=>{},()=>{});return task;
 };
}
let hcSharedRpc=null;
// All game RPC reads, signed writes and confirmation polling use Helius first.
// Only reads may fall back to the public Devnet endpoint.
function hcDevnetTransport(fetcher,origin){
 let relayUntil=0;
 return async(input,init)=>{
  let request=null;try{request=JSON.parse(init?.body||'null');}catch{}
  const messages=Array.isArray(request)?request:[request];
  const reads=messages.length>0&&messages.every(x=>typeof x?.method==='string'&&(/^(get|is)[A-Z]/.test(x.method)||['simulateTransaction','minimumLedgerSlot'].includes(x.method)));
  if(messages.length===1&&request?.method==='sendTransaction'){
   return fetcher(origin+'/api/devnet-rpc',init);
  }
  if(reads&&Date.now()>=relayUntil){
   try{
    const response=await fetcher(origin+'/api/devnet-rpc',init);
    if(response.ok)return response;
    if(![400,403,404,405,429,500,502,503,504].includes(response.status))return response;
    if([403,404,429,500,502,503,504].includes(response.status))relayUntil=Date.now()+15000;
    try{await response.body?.cancel();}catch{}
   }catch(err){
    if(init?.signal?.aborted)throw err;
    relayUntil=Date.now()+15000;
   }
  }
  return fetcher(input,init);
 };
}
// Confirm via HTTP signature status rather than the public RPC WebSocket.
async function hcConfirmDevnet(r,strategy,commitment='confirmed',clock=()=>Date.now(),sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
 const signature=typeof strategy==='string'?strategy:strategy.signature;
 const validHeight=typeof strategy==='object'?strategy.lastValidBlockHeight:null;
 const end=clock()+55000;
 let expired=false;
 while(clock()<end){
  if(strategy?.abortSignal?.aborted)throw Error('Consulta de confirmação cancelada: '+signature);
  try{
   const result=await r.getSignatureStatuses([signature],{searchTransactionHistory:expired});
   const value=result.value[0];
   if(value&&(value.confirmationStatus==='finalized'||(commitment!=='finalized'&&value.confirmationStatus==='confirmed')))return {context:result.context,value:{err:value.err}};
   if(!value&&expired)throw Object.assign(Error('Bloco expirado sem confirmação. Consulte a assinatura antes de repetir: '+signature),{hcExpired:true});
   if(!value&&Number.isSafeInteger(validHeight))expired=await r.getBlockHeight('confirmed')>validHeight;
  }catch(err){if(err.hcExpired)throw err;}
  await sleep(1400);
 }
 throw Error('Confirmação ainda não verificada. Consulte a assinatura antes de repetir: '+signature);
}
const rpc=()=>{
 if(!hcSharedRpc){
  const r=new solanaWeb3.Connection('https://api.devnet.solana.com',{commitment:'confirmed',disableRetryOnRateLimit:true,fetch:hcRpcFetchFactory(hcDevnetTransport((...args)=>fetch(...args),location.origin))});
  r.confirmTransaction=(strategy,commitment)=>hcConfirmDevnet(r,strategy,commitment);
  hcSharedRpc=r;
 }
 return hcSharedRpc;
};
const pk=x=>new solanaWeb3.PublicKey(x), enc=x=>new TextEncoder().encode(x);
const disc=async x=>new Uint8Array(await crypto.subtle.digest('SHA-256',enc(x))).slice(0,8);
const equal=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
let busy=false,busyLabel='',busySince=0;
function beginBusy(label){busy=true;busyLabel=label;busySince=Date.now();}
function busyMessage(){return 'Operação em andamento: '+(busyLabel||'desconhecida')+' ('+Math.floor((Date.now()-busySince)/1000)+' s). Confira a carteira e o status da operação. Não envie outra transação simultânea.';}
// Preserve a pending invitation in this browser tab, including wallet/faucet reloads.
const inviteStorageKey='hc-devnet-invite:'+cfg.program+':'+cfg.config;
const inviteParams=new URLSearchParams(location.search);
let incomingInvite=inviteParams.has('ref')?inviteParams.get('ref'):null;
try{
 if(inviteParams.has('ref'))sessionStorage.setItem(inviteStorageKey,incomingInvite||'');
 else if(sessionStorage.getItem(inviteStorageKey)!==null)incomingInvite=sessionStorage.getItem(inviteStorageKey);
}catch{}
const hasInvite=()=>incomingInvite!==null;
function clearPendingInvite(){incomingInvite=null;try{sessionStorage.removeItem(inviteStorageKey);}catch{}}
async function verifyReferral(c,ref){
 const a=await c.r.getAccountInfo(dexP(c,enc('referral'),c.config.toBytes(),c.owner.toBytes()),'confirmed');
 if(!a||!a.owner.equals(c.program)||a.data.length!==72||!equal(a.data.slice(0,8),await disc('account:Referral'))||!pk(a.data.slice(8,40)).equals(c.owner)||!pk(a.data.slice(40,72)).equals(ref))throw Error('Cadastro enviado, mas vínculo não confirmado. Consulte a blockchain antes de repetir.');
}
async function context(){
 if(!cfg.program||!cfg.config)throw Error('Contrato oficial Devnet ainda não configurado.');
 if(!connected)throw Error('Conecte a carteira.');
 const owner=pk(connected), program=pk(cfg.program), config=pk(cfg.config), r=rpc();
 const [player]=solanaWeb3.PublicKey.findProgramAddressSync([enc('player'),config.toBytes(),owner.toBytes()],program);
 const [prog,c]=await boxDeadline(r.getMultipleAccountsInfo([program,config]),15000,'A consulta da configuração Devnet demorou. Nenhuma transação enviada nesta consulta.');
 if(!prog?.executable||!c?.owner.equals(program)||c.data.length!==169||!equal(c.data.slice(0,8),await disc('account:Config')))throw Error('Configuração oficial inválida.');
 const admin=pk(c.data.slice(8,40));
 if(!admin.equals(pk(cfg.creator))||!pk(c.data.slice(137,169)).equals(pk(cfg.creator)))throw Error("Autoridade oficial inválida.");
 if(!solanaWeb3.PublicKey.findProgramAddressSync([enc('config'),admin.toBytes()],program)[0].equals(config))throw Error('PDA inválido.');
 return {owner,bootstrap:admin,admin:pk(c.data.slice(137,169)),mint:pk(c.data.slice(105,137)),program,config,player,r,buyback:pk(c.data.slice(40,72)),treasury:pk(c.data.slice(72,104)),paused:c.data[104]!==0};
}
function laboratoryKey(c){return dexP(c,enc('laboratories'),c.player.toBytes());}
async function readLaboratories(c){
 const a=await c.r.getAccountInfo(laboratoryKey(c),'confirmed');if(!a)return null;const d=a.data;
 if(!a.owner.equals(c.program)||d.length!==33||!equal(d.slice(0,8),await disc('account:MiningLaboratories'))||d[8]>5)throw Error('Conta de laboratórios inválida.');
 const extra=Array.from({length:8},(_,i)=>({active:d[9+i*3]===1,hacker:d[10+i*3],laptop:d[11+i*3]}));
 if(extra.some(e=>e.hacker>4||e.laptop>4))throw Error('Equipamento inválido.');
 return {labs:d[8],extra};
}
async function load(c){const a=await c.r.getAccountInfo(c.player);if(!a)return null;const d=a.data;if(!a.owner.equals(c.program)||d.length!==180||!equal(d.slice(0,8),await disc('account:Player'))||!pk(d.slice(8,40)).equals(c.owner)||!pk(d.slice(40,72)).equals(c.config))throw Error('Conta de jogador inválida.');const v=new DataView(d.buffer,d.byteOffset,d.byteLength),labs=await boxDeadline(readLaboratories(c),10000,'Consulta de laboratórios demorou.'),state=labs?await boxDeadline(readMiningState(c),10000,'Consulta de bônus demorou.'):{};return {last:v.getBigInt64(72,true),remainder:v.getBigUint64(96,true),hc:v.getBigUint64(88,true),pending:v.getBigUint64(80,true),equipment:[...Array.from({length:16},(_,i)=>({active:d[104+i*3]===1,hacker:d[105+i*3],laptop:d[106+i*3]})),...(labs?.extra||[])],premium:Array.from({length:7},(_,i)=>v.getUint32(152+i*4,true)),labs:labs?.labs??null,capacity:labs?4+4*labs.labs:null,...state};}
async function laboratoryMode(c,name='check_laboratories_v1',log='CheckLaboratoriesV1'){
 // These probes are read-only. Never sign, broadcast or infer a legacy version from a transport error.
 const ix=await dexIx(c,name,[meta(c.config)]);
 let failure='Resposta inconclusiva do RPC.';
 for(let attempt=0;attempt<3;attempt++){
  try{
   if(connected!==c.owner.toString()||walletProvider()?.publicKey?.toString()!==c.owner.toString())throw Error('Carteira mudou.');
   const latest=await boxDeadline(c.r.getLatestBlockhash('finalized'),10000,'Consulta de blockhash expirou.');
   const message=new solanaWeb3.TransactionMessage({payerKey:c.owner,recentBlockhash:latest.blockhash,instructions:[ix]}).compileToV0Message();
   const tx=new solanaWeb3.VersionedTransaction(message);
   // Server-side replacement avoids a stale hash when the public RPC routes to another node.
   const sim=await boxDeadline(c.r.simulateTransaction(tx,{commitment:'confirmed',sigVerify:false,replaceRecentBlockhash:true}),12000,'Simulação da versão demorou.');
   if(connected!==c.owner.toString()||walletProvider()?.publicKey?.toString()!==c.owner.toString())throw Error('Carteira mudou.');
   const value=sim?.value,logs=value?.logs||[];
   if(value&&!value.err&&logs.some(l=>l.includes('Program log: Instruction: '+log)))return true;
   if(value?.err&&logs.some(l=>l.includes('InstructionFallbackNotFound')||l.includes('Fallback functions are not supported')))return false;
   failure=value?.err?JSON.stringify(value.err)+(logs.length?' · '+logs.slice(-3).join(' '):''):'Simulação sem confirmação da instrução.';
   // Deterministic account failures need action, not repeated traffic.
   if(['AccountNotFound','InsufficientFundsForFee','InvalidAccountForFee'].includes(value?.err))break;
  }catch(err){
   if(connected!==c.owner.toString()||walletProvider()?.publicKey?.toString()!==c.owner.toString())throw Error('Carteira mudou. Nenhuma operação enviada nesta consulta.');
   failure=String(err?.message||err);
  }
  if(attempt<2)await new Promise(resolve=>setTimeout(resolve,350*(attempt+1)));
 }
 throw Error('Não foi possível confirmar a versão do contrato. Nenhuma operação enviada nesta consulta. Motivo: '+failure.slice(0,350)+' Verifique a conexão e o saldo SOL na Devnet.');
}
const bonusKey=c=>dexP(c,enc('mining-bonuses'),c.player.toBytes());
const cycleKey=c=>dexP(c,enc('mining-cycle'),c.player.toBytes());
const conditionKey=(c,item)=>dexP(c,enc('item-condition'),item.toBytes());
const cycleMode=c=>laboratoryMode(c,'check_mining_cycle_v1','CheckMiningCycleV1');
async function readMiningState(c){
 const [b,k,g,t]=await c.r.getMultipleAccountsInfo([bonusKey(c),cycleKey(c),genesisMissionKey(c),technologyKey(c)],'confirmed');
 let bonuses=null,cycle=null;
 if(b){const d=b.data;if(!b.owner.equals(c.program)||d.length!==20||!equal(d.slice(0,8),await disc('account:MiningBonuses'))||d[8]>1||d[9]>1)throw Error('Bônus inválido.');const v=new DataView(d.buffer,d.byteOffset,d.byteLength);bonuses={tools:!!d[8],server:!!d[9],vipUntil:v.getBigInt64(10,true),vipBps:v.getUint16(18,true)&0x0fff,genesisBps:Math.min(6,v.getUint16(18,true)>>12)*800};}
 if(k){const d=k.data;if(!k.owner.equals(c.program)||d.length!==224||!equal(d.slice(0,8),await disc('account:MiningCycle')))throw Error('Ciclo inválido.');const v=new DataView(d.buffer,d.byteOffset,d.byteLength);cycle=Array.from({length:24},(_,i)=>({energy:v.getUint32(8+9*i,true),wear:v.getUint32(12+9*i,true),resting:!!d[16+9*i]}));}
 if(bonuses&&g){const d=g.data;if(!g.owner.equals(c.program)||d.length!==49||!equal(d.slice(0,8),await disc('account:GenesisLiquidity')))throw Error('Missão Gênesis inválida.');bonuses.rewardStart=new DataView(d.buffer,d.byteOffset,d.byteLength).getBigInt64(41,true);}
 if(bonuses&&t)bonuses.technologyBps=500*(await decodeTechnology(c,t)).level;
 return {bonuses,cycle};
}
async function ensureCycle(c,lab){
 let state=await readMiningState(c);
 if(!state.bonuses||!state.cycle){
  if(!confirm('Ativar bônus, energia e durabilidade? Compras anteriores preservadas. Apenas aluguel de contas e taxas SOL Devnet.'))throw Error('Ativação cancelada.');
  const common=[meta(c.owner,true,true),meta(c.config),meta(c.player,false,true),meta(lab)];
  const ixs=[];
  if(!state.bonuses)ixs.push(await dexIx(c,'initialize_mining_bonuses',[...common,meta(dexP(c,enc('shop'),c.player.toBytes())),meta(bonusKey(c),false,true),meta(sys())]));
  if(!state.cycle)ixs.push(await dexIx(c,'initialize_mining_cycle',[...common,meta(bonusKey(c)),meta(cycleKey(c),false,true),meta(sys())]));
  await dexTx(c,ixs);
  state=await readMiningState(c);if(!state.bonuses||!state.cycle)throw Error('Consulte a ativação antes de repetir.');
 }
 return state;
}
async function laboratoryMetas(c,writable=false,bonusWritable=false){
 if(!await laboratoryMode(c))return [];
 const lab=await ensureLaboratories(c),keys=[meta(lab,false,writable)];
 if(await cycleMode(c)){await ensureCycle(c,lab);keys.push(meta(bonusKey(c),false,bonusWritable),meta(cycleKey(c),false,true));}
 return keys;
}
async function itemConditionMetas(c,keys,h,l,writable){
 if(keys.length<3)return keys;
 const items=[h,l],addresses=items.map(i=>conditionKey(c,i)),found=await c.r.getMultipleAccountsInfo(addresses,'confirmed'),ixs=[];
 for(let i=0;i<2;i++){if(!found[i])ixs.push(await dexIx(c,'initialize_item_condition',[meta(c.owner,true,true),meta(items[i]),meta(addresses[i],false,true),meta(sys())]));}
 if(ixs.length){if(!confirm('Registrar condição individual dos itens? Somente aluguel e taxa SOL Devnet.'))throw Error('Cancelado.');await dexTx(c,ixs);}
 return [...keys,...addresses.map(a=>meta(a,false,writable))];
}
async function ensureLaboratories(c){
 if(await readLaboratories(c))return laboratoryKey(c);
 if(!await laboratoryMode(c))throw Error('A expansão será liberada após o upgrade do contrato Devnet.');
 if(!confirm('Ativar laboratório inicial gratuito e recuperar expansões já compradas? Apenas aluguel da conta e taxa de rede em SOL Devnet; nenhum HC será cobrado.'))throw Error('Ativação cancelada.');
 const key=laboratoryKey(c);
 await dexTx(c,[await dexIx(c,'initialize_laboratories',[meta(c.owner,true,true),meta(c.config),meta(c.player,false,true),meta(dexP(c,enc('shop'),c.player.toBytes())),meta(key,false,true),meta(sys())])]);
 if(!await readLaboratories(c))throw Error('Ativação enviada. Consulte o progresso antes de repetir.');
 return key;
}

const meta=(pubkey,isSigner=false,isWritable=false)=>({pubkey,isSigner,isWritable});
// Shared adapter. Never automatically resubmit a signed transaction.
function hcWalletKind(provider){
 if(provider&&provider===activeWallet&&['brave','phantom','solflare'].includes(activeWalletChoice))return activeWalletChoice;
 if(provider&&(provider===window.braveSolana||provider===window.brave?.solana||provider.isBraveWallet===true))return 'brave';
 if(provider&&(provider===window.phantom?.solana||provider.isPhantom===true))return 'phantom';
 if(provider&&(provider===window.solflare||provider.isSolflare===true))return 'solflare';
 return 'unknown';
}
function hcWalletLabel(provider){return ({brave:'Brave Wallet',phantom:'Phantom Wallet',solflare:'Solflare Wallet'})[hcWalletKind(provider)]||'carteira conectada';}
function hcWalletAssert(provider,owner){
 const key=owner.toString();
 if(!provider||provider!==walletProvider()||connected!==key||walletPublicKey(provider.publicKey)!==key)throw Error('Carteira mudou. Reconecte a carteira correta.');
}
function hcPrepareLegacy(tx,provider,units=400000){
 if(['phantom','solflare'].includes(hcWalletKind(provider))&&!tx.instructions.some(ix=>ix.programId.equals(solanaWeb3.ComputeBudgetProgram.programId))){
  if(tx.signatures.some(x=>x.signature))throw Error('Preparação deve ocorrer antes das assinaturas.');
  tx.instructions.unshift(solanaWeb3.ComputeBudgetProgram.setComputeUnitLimit({units}),solanaWeb3.ComputeBudgetProgram.setComputeUnitPrice({microLamports:0}));
 }
 return tx;
}
// Solflare onboarding may adjust only the two compute budget parameters.
// Above the disclosed priority estimate, explicit approval of the exact signed
// fee is required. All other bytes remain immutable; simulate before sending.
const HC_LOGIN_SOLFLARE_PRIORITY_MICRO=1000;
// Devnet onboarding only: wallet-selected priority fee, not a platform fee.
const HC_LOGIN_SOLFLARE_PRIORITY_CAP=1000000n;
function hcLoginFeeSOL(lamports){const n=BigInt(lamports);return (n/1000000000n).toString()+','+(n%1000000000n).toString().padStart(9,'0');}
// Explain the missing SOL, rather than only showing a generic RPC error.
function hcMissingSol(balance,required){
 const have=BigInt(balance),need=BigInt(required),missing=need>have?need-have:0n;
 return 'Faltam '+hcLoginFeeSOL(missing)+' SOL de Devnet na sua carteira para concluir a transação. Adicione SOL de teste e tente novamente.';
}
function hcSimulationSolMessage(detail){
 const match=String(detail).match(/insufficient lamports\s+(\d+)\s*,\s*need\s+(\d+)/i);
 if(match&&BigInt(match[2])>BigInt(match[1]))return 'Faltam pelo menos '+hcLoginFeeSOL(BigInt(match[2])-BigInt(match[1]))+' SOL de Devnet para concluir esta etapa da transação. A conta sem saldo suficiente não pôde ser identificada.';
 return 'SOL de Devnet insuficiente para concluir a transação. Não foi possível calcular quanto falta; confira o saldo e tente novamente.';
}
function hcSolflareLoginBudgetOnly(expected,signed){
 try{
  const original=solanaWeb3.MessageV0.deserialize(expected);
  const updated=solanaWeb3.MessageV0.deserialize(signed.message.serialize());
  if(original.version!==0||updated.version!==0)return 'formato incompatível';
  const budget=solanaWeb3.ComputeBudgetProgram.programId;
  function inspect(msg){
   const prices=[],limits=[],rest=[];
   for(const ix of msg.compiledInstructions){
    if(!msg.staticAccountKeys[ix.programIdIndex]?.equals(budget)){rest.push(ix);continue;}
    if(ix.accountKeyIndexes.length!==0)return null;
    const view=new DataView(ix.data.buffer,ix.data.byteOffset,ix.data.byteLength);
    if(ix.data.length===9&&ix.data[0]===3)prices.push(view.getBigUint64(1,true));
    else if(ix.data.length===5&&ix.data[0]===2)limits.push(BigInt(view.getUint32(1,true)));
    else return null;
   }
   if(prices.length!==1||limits.length!==1)return null;
   return {price:prices[0],units:limits[0],rest};
  }
  const a=inspect(original),b=inspect(updated);
  if(!a||!b)return 'instruções de taxa incompatíveis';
  if(b.units<=0n||b.units>1400000n)return 'limite computacional inválido';
  const priorityFee=(b.price*b.units+999999n)/1000000n;
  // Recompilation may permute static key indices without changing privileges.
  // Never allow lookup tables, a new payer, new keys, changed privileges,
  // a different blockhash or any changed non-budget instruction.
  function canonical(msg,ixs){
   const keys=msg.staticAccountKeys;
   if(msg.addressTableLookups.length!==0||!keys.length)return null;
   const h=msg.header,n=keys.length;
   if(h.numRequiredSignatures<1||h.numRequiredSignatures>n||
      h.numReadonlySignedAccounts>=h.numRequiredSignatures||
      h.numReadonlyUnsignedAccounts>n-h.numRequiredSignatures)return null;
   const addresses=keys.map(k=>k.toBase58());
   if(new Set(addresses).size!==n)return null;
   const permissions=addresses.map((key,i)=>{
    const signer=i<h.numRequiredSignatures;
    const writable=signer?i<h.numRequiredSignatures-h.numReadonlySignedAccounts:i<n-h.numReadonlyUnsignedAccounts;
    return [key,signer,writable];
   }).sort((x,y)=>x[0]<y[0]?-1:x[0]>y[0]?1:0);
   const instructions=[];
   for(const ix of ixs){
    const program=addresses[ix.programIdIndex];
    const accounts=Array.from(ix.accountKeyIndexes,i=>addresses[i]);
    if(!program||accounts.some(key=>!key))return null;
    instructions.push([program,accounts,Array.from(ix.data)]);
   }
   return JSON.stringify([addresses[0],msg.recentBlockhash,permissions,instructions]);
  }
  const before=canonical(original,a.rest),after=canonical(updated,b.rest);
  return before!==null&&before===after?{priorityFee}:'outros dados da transação foram alterados';
 }catch{return 'não foi possível verificar a alteração';}
}
// Use the registered wallet's chain-aware signing interface when available.
// Keep the injected provider for older Solflare versions, never retry a failed
// signing request automatically, and keep the signed-message checks below.
async function hcSolflareSignDevnet(tx,owner,provider){
 const chain='solana:devnet';
 const registry=globalThis.CCWalletStandard;
 const wallets=registry?.get?.()||[];
 const wallet=wallets.find(w=>w.name==='Solflare'&&w.accounts?.some(a=>a.address===owner.toString()));
 const feature=wallet?.features?.['solana:signTransaction'];
 if(!feature||!feature.supportedTransactionVersions?.includes(0))return provider.signTransaction(tx);
 const account=wallet.accounts.find(a=>a.address===owner.toString());
 if(!account?.chains?.includes(chain)||!wallet.chains?.includes(chain))throw Error('A conta Solflare selecionada não anuncia suporte à Devnet no Wallet Standard. Nenhum envio realizado.');
 const outputs=await feature.signTransaction({account,chain,transaction:Uint8Array.from(tx.serialize())});
 if(!Array.isArray(outputs)||outputs.length!==1||!outputs[0]?.signedTransaction)throw Error('A Solflare não retornou uma transação assinada válida. Nenhum envio realizado.');
 return solanaWeb3.VersionedTransaction.deserialize(Uint8Array.from(outputs[0].signedTransaction));
}
async function hcSignWallet(tx,owner,provider=walletProvider(),options={}){
 hcWalletAssert(provider,owner);
 const legacy=typeof tx.serializeMessage==='function';
 const payer=legacy?tx.feePayer:tx.message.staticAccountKeys[0];
 if(!payer?.equals(pk(owner.toString())))throw Error('Pagador inválido.');
 const message=t=>legacy?t.serializeMessage():t.message.serialize();
 const expected=Uint8Array.from(message(tx));
 const useSolflareDevnet=options.solflareLoginPriority===true&&!legacy&&hcWalletKind(provider)==='solflare';
 let signed;
 try{
  signed=await boxDeadline(useSolflareDevnet?hcSolflareSignDevnet(tx,owner,provider):provider.signTransaction(tx),120000,'Assinatura não recebida da '+hcWalletLabel(provider)+'. Nenhum envio realizado nesta etapa.');
 }catch(err){
  if(!useSolflareDevnet||err?.code===4001||/reject|declin|recus|cancel/i.test(String(err?.message||err)))throw err;
  throw Error('SF-ASSINATURA: a Solflare não retornou assinatura: '+String(err?.message||err).slice(0,240)+'. Nenhum envio realizado.');
 }
 hcWalletAssert(provider,owner);
 if(!signed||typeof signed.serialize!=='function')throw Error(hcWalletLabel(provider)+' não devolveu uma transação assinada; nenhum envio realizado.');
 const receivedLegacy=typeof signed.serializeMessage==='function';
 if(receivedLegacy!==legacy)throw Error(hcWalletLabel(provider)+' alterou o formato da transação; envio bloqueado por segurança.');
 let reviewFee=null;
 if(!equal(expected,message(signed))){
  const eligible=options.solflareLoginPriority===true&&!legacy&&hcWalletKind(provider)==='solflare';
  const result=eligible?hcSolflareLoginBudgetOnly(expected,signed):'alteração não autorizada';
  if(typeof result==='string')throw Error(hcWalletLabel(provider)+' alterou a mensagem ('+(legacy?'legacy':'v0')+'); envio bloqueado por segurança: '+result+'. Nenhum envio realizado.');
  if(result.priorityFee>HC_LOGIN_SOLFLARE_PRIORITY_CAP){
   if(typeof options.confirmSolflareFee!=='function')throw Error(hcWalletLabel(provider)+' alterou a mensagem (v0): taxa de prioridade acima do limite: '+hcLoginFeeSOL(result.priorityFee)+' SOL solicitados; máximo '+hcLoginFeeSOL(HC_LOGIN_SOLFLARE_PRIORITY_CAP)+' SOL de teste sem confirmação adicional.');
   reviewFee=result.priorityFee;
  }
 }
 if(legacy)signed.serialize({requireAllSignatures:true,verifySignatures:true});
 else if(signed.signatures.length!==signed.message.header.numRequiredSignatures||signed.signatures.some(sig=>!sig.some(Boolean)))throw Error('Assinatura incompleta.');
 if(reviewFee!==null){
  const approvedBytes=Uint8Array.from(signed.serialize());
  if(await options.confirmSolflareFee(signed,reviewFee)!==true)throw Error('Autorização cancelada. Nenhum cadastro enviado.');
  hcWalletAssert(provider,owner);
  if(!equal(approvedBytes,signed.serialize()))throw Error('A transação mudou durante a confirmação. Nenhum envio realizado.');
 }
 return signed;
}

// Shared Devnet signing for ordinary single-signer game operations.
// Keep the original blockhash (confirmation callers retain its validity window),
// payer and instructions. Never convert or change a partially signed message.
async function hcSignGameTx(tx,owner,provider,r){
 if(hcWalletKind(provider)!=='solflare')return hcSignWallet(tx,owner,provider);
 hcWalletAssert(provider,owner);
 const legacy=typeof tx.serializeMessage==='function';
 if(legacy&&tx.signatures.some(s=>s.signature))return hcSignWallet(tx,owner,provider);
 if(!legacy&&(tx.message.header.numRequiredSignatures!==1||tx.signatures.some(sig=>sig.some(Boolean))))return hcSignWallet(tx,owner,provider);
 const genesis=await boxDeadline(r.getGenesisHash(),15000,'Não foi possível verificar a Devnet.');
 if(!genesis.startsWith('EtWTRABZaYq6iMfeYKouRu166VU2xqa1'))throw Error('Somente Devnet. Nenhum envio realizado.');
 const hash=legacy?tx.recentBlockhash:tx.message.recentBlockhash;
 const valid=await boxDeadline(r.isBlockhashValid(hash,{commitment:'finalized'}),15000,'Não foi possível verificar o bloco na Devnet.');
 if(valid?.value!==true)throw Error('Bloco finalizado da Devnet inválido. Nenhum envio realizado.');
 if(legacy){
  if(tx.compileMessage().header.numRequiredSignatures!==1||!tx.feePayer?.equals(owner))throw Error('Transação com assinantes adicionais requer assinatura estrita.');
  tx=new solanaWeb3.VersionedTransaction(new solanaWeb3.TransactionMessage({payerKey:owner,recentBlockhash:hash,instructions:tx.instructions}).compileToV0Message());
 }
 const signed=await hcSignWallet(tx,owner,provider,{solflareLoginPriority:true,confirmSolflareFee:async (signedTx,priorityFee)=>{
  const [fee,balance]=await boxDeadline(Promise.all([r.getFeeForMessage(signedTx.message,'confirmed'),r.getBalance(owner,'confirmed')]),15000,'Não foi possível verificar a taxa. Nenhum envio realizado.');
  if(!Number.isSafeInteger(fee.value)||!Number.isSafeInteger(balance)||fee.value<0||balance<fee.value||BigInt(fee.value)<priorityFee)throw Error('Taxa inválida ou saldo SOL Devnet insuficiente. Nenhum envio realizado.');
  hcWalletAssert(provider,owner);
  return confirm('A Solflare selecionou '+hcLoginFeeSOL(priorityFee)+' SOL de teste em prioridade. Taxa total de rede: '+hcLoginFeeSOL(fee.value)+' SOL de teste, além do valor da operação já autorizada. Confirma esta taxa?');
 }});
 const checked=await boxDeadline(r.simulateTransaction(signed,{sigVerify:true,commitment:'confirmed'}),20000,'Não foi possível verificar a assinatura na Devnet. Nenhum envio realizado.');
 if(!checked?.value||checked.value.err)throw Error('Simulação da transação assinada falhou na Devnet: '+JSON.stringify(checked?.value?.err||'resposta inválida')+'. Nenhum envio realizado.');
 hcWalletAssert(provider,owner);
 return signed;
}
async function send(c,name,keys,args=[],options={}){const provider=walletProvider();if(provider?.publicKey?.toString()!==c.owner.toString())throw Error('Carteira mudou.');const registration=name==='register_player';let registeredRef=null;if(registration){if(!hasInvite()&&!confirm('Nenhum convite foi detectado. Criar conta SEM afiliado? O vínculo não poderá ser adicionado depois. Se recebeu um convite, cancele e abra o link completo.'))throw Error('Cadastro cancelado. Abra o link de indicação.');const [balance,playerRent,refRent]=await Promise.all([c.r.getBalance(c.owner,'confirmed'),c.r.getMinimumBalanceForRentExemption(180),hasInvite()?c.r.getMinimumBalanceForRentExemption(72):Promise.resolve(0)]);if(balance<playerRent+refRent+5000)throw Error('SOL Devnet insuficiente para cadastro. Obtenha SOL de teste em faucet.solana.com e tente novamente.');}const latest=await c.r.getLatestBlockhash(hcWalletKind(provider)==='solflare'?'finalized':'confirmed');const tx=new solanaWeb3.Transaction({feePayer:c.owner,blockhash:latest.blockhash,lastValidBlockHeight:latest.lastValidBlockHeight});if(name==='register_player'){
 const raw=incomingInvite;
 if(hasInvite()){const P=solanaWeb3.PublicKey;if(!raw)throw Error('Link de indicação incompleto. Abra o convite original.');const ref=new P(raw);registeredRef=ref;if(ref.equals(c.owner))throw Error('Autoindicação não permitida.');
 const refPlayer=dexP(c,enc('player'),c.config.toBytes(),ref.toBytes());
 const refAccount=await c.r.getAccountInfo(refPlayer,'confirmed');if(!refAccount||!refAccount.owner.equals(c.program)||refAccount.data.length!==180||!equal(refAccount.data.slice(0,8),await disc('account:Player'))||!pk(refAccount.data.slice(8,40)).equals(ref)||!pk(refAccount.data.slice(40,72)).equals(c.config))throw Error('Convite inválido: afiliado não cadastrado.');
 if(options.confirmedRef!==ref.toBase58()&&!confirm('Registrar conta com afiliado '+ref.toBase58()+'? O vínculo é permanente.'))throw Error('Cadastro cancelado.');
 name='register_referred';keys=[meta(c.owner,true,true),meta(c.config),meta(c.player,false,true),meta(refPlayer),meta(dexP(c,enc('referral'),c.config.toBytes(),c.owner.toBytes()),false,true),meta(sys())];args=[];
 }}
 tx.add(await dexIx(c,name,keys,args));
 hcPrepareLegacy(tx,provider,registration||name==='purchase'?200000:400000);
 attachMiningExperience(tx);
 options.progress?.('Simulando '+name+' na Devnet…');const sim=await c.r.simulateTransaction(tx);if(sim.value.err)throw Error('Simulação: '+JSON.stringify(sim.value.err)+' '+(sim.value.logs||[]).slice(-4).join(' '));
 options.progress?.('Aguardando assinatura na '+hcWalletLabel(provider)+'…');const signed=await hcSignGameTx(tx,c.owner,provider,c.r);
options.progress?.('Enviando transação assinada à Devnet…');const signature=await c.r.sendRawTransaction(signed.serialize());options.submitted?.(signature);options.progress?.('Transação enviada. Aguardando confirmação…');const result=await c.r.confirmTransaction({...latest,signature},'confirmed');if(result.value.err)throw Error('Transação rejeitada: '+JSON.stringify(result.value.err));if(registeredRef){options.progress?.('Verificando vínculo na blockchain…');await verifyReferral(c,registeredRef);clearPendingInvite();}return signature;}
const sys=()=>solanaWeb3.SystemProgram.programId;
const amount=n=>`${n/1000000n}.${(n%1000000n).toString().padStart(6,'0')}`;
const usdiDisplay=n=>n===null?'—':n>0n&&n<10000n?'<0,01':(n/1000000n).toLocaleString('pt-BR')+','+((n%1000000n)/10000n).toString().padStart(2,'0');
let personalUSDI=null;
data.chain=['Progresso Solana · Devnet',()=>`<p>Conta independente do modo local. Créditos sem valor real.</p><p id="chainStatus">${cfg.program?'Consulte sua conta.':'Aguardando implantação oficial.'}</p><div class="actions"><button class="action" data-chain="load">Recuperar progresso</button><button class="action" data-chain="register">Criar conta</button><button class="action" data-chain="starter">Receber CyberPunk e notebook inicial</button><button class="action" data-chain="collect">COLETAR HC</button></div><small>Coleta diretamente para o saldo principal do jogo. Taxa de 2% sobre a nova produção.</small>`];
data.admin=['Painel administrativo · 4.55',()=>!isCreator()?`<p>Acesso administrativo restrito.</p>`:`<div class="hc-admin">
<div class="admin-banner"><strong>DEVNET · Ambiente de testes</strong><p>Nenhum dinheiro real. ${cfg.program&&cfg.config?'Consulte o contrato para começar.':'Contrato ainda não implantado/configurado. As operações estão bloqueadas.'}</p></div>
<section><h2>Abastecer reserva de mineração</h2><div class="admin-metrics"><div>HC na carteira administradora<strong id="hcAdminWalletHC">Não consultado</strong></div><div>Reserva HC atual<strong id="hcReserveBalance">Não consultada</strong></div><div>SOL arrecadado<strong>Indisponível</strong></div><div>HC recomprado<strong>Indisponível</strong></div></div><label for="hcReserveAmount">Quantidade de HC da carteira administradora para depositar na reserva</label><input id="hcReserveAmount" inputmode="numeric" placeholder="Informe a quantidade"><div class="actions"><button class="action" data-reserve="load">Consultar reserva HC</button><button class="action" data-reserve="init">Criar reserva de mineração</button><button class="action" data-reserve="deposit">ABASTECER RESERVA HC</button></div><p id="hcReserveStatus" role="status"></p><small>Depósitos não são reversíveis pelo painel. Depósitos na reserva existente podem ser realizados com a economia ativa.</small></section><section><h2>HC grátis para testes · Devnet</h2><p>Distribua HC do estoque da carteira administradora para outra carteira de teste. Não utiliza a reserva de mineração.</p><label for="hcFaucetDest">Carteira pública de destino</label><input id="hcFaucetDest" placeholder="Endereço Solana da carteira de teste"><label for="hcFaucetAmount">Quantidade HC</label><input id="hcFaucetAmount" type="number" min="1" max="1000000" step="1" value="100000"><button class="action" data-hc-faucet>Enviar HC grátis</button><p id="hcFaucetStatus" role="status"></p></section><section><h2>Atualizar contrato existente · Devnet</h2><p>Upgrade Devnet: Gênesis com principal protegido e migração auditada. Pause a economia e desative os aportes Gênesis antes de instalar. Não requer JSON da chave do programa.</p><p><a href="https://github.com/bitcriptoinvest/HackerCity/actions/runs/47300194339/artifacts/15823831802" target="_blank" rel="noopener noreferrer">Baixar ZIP oficial do upgrade (356717 bytes)</a></p><small>Build 1e4224a · principal protegido e migração auditada de 2 SOL + 132,673276 USDI. 36 testes Rust aprovados. Arquitetura SBPFv3 e testes Rust validados no GitHub Actions. Validação real na Devnet necessária. Use o ZIP original, sem extrair ou recomprimir.</small><label for="hcUpgradeZip">1. Selecione o ZIP oficial baixado</label><input type="file" id="hcUpgradeZip" accept=".zip,application/zip"><p id="hcUpgradeFileStatus" role="status">Nenhum ZIP selecionado. O arquivo é lido localmente, sem upload ao servidor.</p><input id="hcUpgradeResume" placeholder="Buffer de upgrade (opcional)"><button type="button" class="action dex-primary" data-upgrade-execute="1">2. ATUALIZAR CONTRATO (UPGRADE · 10 KiB)</button><button type="button" class="action" data-upgrade-execute="1" data-upgrade-fresh="1">INICIAR NOVO UPGRADE (NOVO BUFFER)</button><small>Use o novo buffer se o anterior for incompatível. A referência antiga e a chave temporária serão preservadas; o novo buffer exigirá SOL Devnet para aluguel e taxas.</small><p id="hcUpgradeProgress" role="status" aria-live="polite" style="white-space:pre-wrap;overflow-wrap:anywhere">Selecione o ZIP e clique em atualizar. A carteira solicitará assinatura após as verificações.</p><button type="button" class="action" data-operation-status>Consultar operação em andamento</button><p id="hcOperationStatus" role="status"></p><small>Experimental, somente Devnet. Pode exigir expansão e custos de rede.</small></section><section><h2>0. Implantação Devnet</h2><p><a href="https://github.com/bitcriptoinvest/HackerCity/actions" target="_blank" rel="noopener noreferrer">Abrir central de compilação GitHub Actions</a></p><p>Build aprovado no GitHub. Antes de implantar, verifique o endereço declarado do programa e a autoridade.</p><p class="admin-address">7CeVcqbzf9tvemcu4zoz3UhVVkfm2qNRkzWK9FRHN9ZP</p><button class="action" data-deploy-check="1">Verificar prontidão na Devnet</button><p><a href="https://github.com/bitcriptoinvest/HackerCity/actions/runs/46306210756/artifacts/15327784061" target="_blank" rel="noopener noreferrer">Baixar contrato compilado (ZIP oficial)</a></p><label for="hcProgramKey">JSON da chave do programa (somente local)</label><input type="file" id="hcProgramKey" accept=".json,application/json"><label for="hcBuildZip">ZIP original do GitHub Actions</label><input type="file" id="hcBuildZip" accept=".zip,application/zip"><button class="action" data-deploy-validate="1">Validar arquivos de implantação</button><button class="action" data-deploy-execute="1">Implantar contrato na Devnet (experimental)</button><label for="hcRecoverBuffer">Endereço do buffer interrompido</label><input id="hcRecoverBuffer" placeholder="Endereço do buffer interrompido"><button type="button" class="action" data-buffer-known>Selecionar buffer administrativo (1,68 SOL)</button><button type="button" class="action" data-buffer-fill>Selecionar outro buffer salvo</button><button type="button" class="action" data-buffer-history>Selecionar buffer anterior arquivado</button><button type="button" class="action" data-buffer-inspect>Consultar buffer e autoridade</button><button type="button" class="action" data-buffer-recover="1">Recuperar SOL do buffer Devnet</button><p id="hcRecoverStatus" role="status"></p><label for="hcResumeBuffer">Retomar buffer (opcional)</label><input id="hcResumeBuffer" placeholder="Endereço do buffer existente"><p id="hcDeployProgress" role="status"></p><p id="hcDeployValidation" role="status"></p><small>Nenhum arquivo é enviado ao servidor. Não selecione a chave da sua carteira Phantom.</small><button class="action" data-init-devnet="1">Inicializar contrato (somente primeira instalação)</button><small>Não use este botão para upgrade de um contrato já inicializado. Utilize a seção Atualizar contrato existente.</small><p id="hcInitStatus" role="status"></p><small>Preencha as duas carteiras de destino na seção 2. Disponível somente após implantação e verificação do programa.</small><p id="deployCheckStatus" role="status" aria-live="polite">Nenhuma consulta realizada.</p><small>Consulta somente leitura. Não solicita assinatura nem movimenta SOL. Implantação experimental disponível; ainda não validada em transações reais.</small></section><section><h2>1. Sua conta administrativa</h2><label for="adminCreator">Carteira criadora oficial</label><input id="adminCreator" readonly value="${cfg.creator}"><small>Preenchida automaticamente. Somente esta carteira pode autorizar alterações.</small><p id="adminStatus" role="status" aria-live="polite">Configuração ainda não consultada.</p><button class="action" data-admin="load">Consultar configuração na Solana</button></section>
<section><h2>2. Destino das compras em SOL</h2><div class="admin-split"><span>80% · Recompra</span><span>20% · Cofre</span></div><label for="adminBuyback">Carteira de recompra (80%)</label><input id="adminBuyback" placeholder="Cole o endereço público Solana" autocomplete="off" spellcheck="false"><small>Recebe SOL destinado à futura recompra de HC. A recompra automática ainda não está ativa.</small><label for="adminTreasury">Carteira de receita (20%)</label><input id="adminTreasury" placeholder="Cole outro endereço público Solana" autocomplete="off" spellcheck="false"><small>Recebe a receita do jogo. Use duas carteiras distintas existentes na Devnet.</small><button class="action" data-admin="destinations" disabled>Salvar carteiras na blockchain</button><small>Consulte e pause a economia antes de salvar. A carteira solicitará sua assinatura.</small></section>
<section><h2>3. Token HackerCity (HC)</h2><small>Mint registrado na Devnet:</small><p id="adminMint" class="admin-address">Não consultado</p><label for="adminMintInput">Endereço Mint do token de teste</label><input id="adminMintInput" placeholder="Cole o Mint SPL de teste" autocomplete="off" spellcheck="false"><small>Não é o endereço da sua carteira. Não use o futuro Mint Mainnet aqui. O registro é permanente neste contrato e a origem Pump.fun ainda exige verificação manual.</small><button class="action" data-admin="bind" disabled>Registrar Mint de teste</button></section>
<section><h2>4. Pump.fun — Devnet</h2><p>Prepare seu token de teste antes do lançamento oficial.</p><label for="pumpName">Nome do token</label><input id="pumpName" value="HackerCity Test" maxlength="32"><label for="pumpSymbol">Símbolo</label><input id="pumpSymbol" value="HC" maxlength="10"><label for="pumpUri">URI dos metadados (JSON público)</label><input id="pumpUri" placeholder="https://..." maxlength="200"><small>Os dados são apenas uma preparação local. Nenhum token é criado ao preencher.</small><div class="actions"><button class="action" data-pump="check">Consultar saldo SOL Devnet</button><button class="action" data-pump="copy">Copiar configuração do token</button></div><p id="pumpStatus" role="status" aria-live="polite">Aguardando consulta.</p><div class="actions"><button type="button" class="action" data-test-mint="1">Criar Mint HC de teste (SPL Devnet)</button><small>Mint SPL clássico sem metadados ou mercado Pump.fun. Oferta fixa escolhida por você; registro separado e permanente.</small><label for="hcTestSupply">Oferta total HC de teste (inteiros)</label><input id="hcTestSupply" inputmode="numeric" value="1000000000" readonly><p id="hcTestMintStatus" role="status"></p><button class="action" disabled>Comprar HC de teste</button><button class="action" disabled>Vender HC de teste</button><button class="action" disabled>Executar buyback</button><button class="action" disabled>Consultar taxas do criador</button></div><small>Operações bloqueadas até integração e validação do SDK oficial. <a href="https://github.com/pump-fun/pump-public-docs" target="_blank" rel="noopener noreferrer">Documentação oficial</a>.</small></section><section><h2>Equipamentos de teste Devnet</h2><label for="hcTestPlayer">Carteira pública do jogador (conta já criada)</label><input id="hcTestPlayer" value="${cfg.creator}" placeholder="Endereço público" autocomplete="off" spellcheck="false"><label for="hcTestSlot">Slot (0–23)</label><input id="hcTestSlot" type="number" min="0" max="23" value="0"><label for="hcTestHacker">Raridade do CyberPunk</label><select id="hcTestHacker"><option value="0">Comum</option><option value="1">Raro</option><option value="2">Épico</option><option value="3">Lendário</option><option value="4">Mítico</option></select><label for="hcTestLaptop">Raridade laptop</label><select id="hcTestLaptop"><option value="0">Comum</option><option value="1">Raro</option><option value="2">Épico</option><option value="3">Lendário</option><option value="4">Mítico</option></select><button class="action" data-grant-test="1">Conceder equipamento de teste</button><p id="hcGrantStatus" role="status"></p><small>Somente Devnet, economia ativa. Não representa compra de caixa.</small></section>
<section><h2>Taxas do jogo</h2><p>2% fixos no código. Compras SOL: taxa adicional para o cofre; colheita e saque: desconto retido na reserva HC. Contrato ainda não implantado.</p><small>Taxas locais de demonstração: ${fmt(s.demoFees?.hc||0)} HC / ${fmt(s.demoFees?.usdi||0)} USDI (não verificadas na blockchain).</small></section><section><h2>6. Segurança e lançamento</h2><div class="actions"><button class="action admin-danger" data-admin="pause">Pausar economia</button><button class="action" data-admin="resume">Retomar testes Devnet</button></div><small>Mainnet bloqueada até implantação, testes e auditoria. Nunca informe sua chave privada ou frase de recuperação.</small></section></div>`];
async function adminRun(action){if(busy){toast(busyMessage());return;}beginBusy("Configuração administrativa");try{if(!isCreator())throw Error("Carteira sem autorização administrativa.");const c=await context();if(!c.owner.equals(c.admin))throw Error('Carteira sem autorização administrativa.');const keys=[meta(c.owner,true),meta(c.config,false,true)];if(action==='pause'||action==='resume'){if(c.paused===(action==='pause')){toast(c.paused?'Economia já pausada.':'Economia já ativa.');return;}if(!confirm('Confirmar alteração na Devnet?'))return;await send(c,'set_paused',keys,[action==='pause'?1:0]);}else if(action==='bind'){if(!c.paused||!c.mint.equals(sys()))throw Error('Pause a economia; o Mint só pode ser registrado uma vez.');const mint=pk(document.getElementById('adminMintInput').value.trim());const info=await c.r.getParsedAccountInfo(mint);const parsed=info.value?.data?.parsed;if(!info.value||info.value.owner.toString()!=='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'||parsed?.type!=='mint'||!parsed.info?.isInitialized)throw Error('Informe um Mint SPL clássico válido na Devnet.');if(!confirm('Registro permanente do Mint de teste: '+mint+'\nConfirma que verificou a origem do token?'))return;await send(c,'bind_creator',[meta(c.owner,true),meta(c.owner,true),meta(c.config,false,true)],[...mint.toBytes()]);}else if(action==='destinations'){if(!c.paused)throw Error('Pause primeiro.');const b=pk(document.getElementById('adminBuyback').value.trim()),t=pk(document.getElementById('adminTreasury').value.trim());if(b.equals(t)||b.equals(sys())||t.equals(sys()))throw Error('Destinos inválidos.');const accounts=await c.r.getMultipleAccountsInfo([b,t]);if(accounts.some(a=>!a||!a.owner.equals(sys())||a.executable||a.data.length))throw Error('Use carteiras de sistema existentes na Devnet.');if(!confirm('Confirmar destinos Devnet?\n80%: '+b+'\n20%: '+t))return;await send(c,'set_destinations',keys,[...b.toBytes(),...t.toBytes()]);}const n=await context();if(!n.owner.equals(n.admin))throw Error('Carteira mudou.');openPanel('admin');document.getElementById('adminStatus').textContent=n.paused?'Economia pausada':'Economia de teste ativa';document.getElementById('adminMint').textContent=n.mint.equals(sys())?'Ainda não registrado':n.mint.toString();for(const [action,enabled] of Object.entries({pause:!n.paused,resume:n.paused,destinations:n.paused,bind:n.paused&&n.mint.equals(sys())})){document.querySelector('[data-admin="'+action+'"]').disabled=!enabled;}document.getElementById('adminBuyback').value=n.buyback.toString();document.getElementById('adminTreasury').value=n.treasury.toString();}catch(e){const status=document.getElementById('adminStatus');if(status)status.textContent=e.message;toast(e.message);}finally{busy=false;}}
body.addEventListener('click',async e=>{
 const action=e.target.closest('[data-reserve]')?.dataset.reserve;if(!action)return;
 const out=document.getElementById('hcReserveStatus');if(busy){out.textContent='Outra operação em andamento.';return;}beginBusy("Reserva HC");
 try{
 out.textContent='Consultando Devnet...';
 if(!isCreator())throw Error('Carteira não autorizada.');
 const c=await context();if(c.mint.equals(sys()))throw Error('Registre o Mint primeiro.');
 const token=pk('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'),ataProgram=pk('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
 const [vault]=solanaWeb3.PublicKey.findProgramAddressSync([enc('reserve'),c.config.toBytes()],c.program);
 const [source]=solanaWeb3.PublicKey.findProgramAddressSync([c.owner.toBytes(),token.toBytes(),c.mint.toBytes()],ataProgram);
 const mint=await c.r.getParsedAccountInfo(c.mint);const mi=mint.value?.data?.parsed?.info;
 if(!mint.value?.owner.equals(token)||mi?.decimals!==6||mi?.mintAuthority!==null||mi?.freezeAuthority!==null)throw Error('Mint incompatível com a reserva.');
 async function readVault(){const a=await c.r.getParsedAccountInfo(vault);if(!a.value)return null;const p=a.value.data?.parsed?.info;if(!a.value.owner.equals(token)||p?.mint!==c.mint.toString()||p?.owner!==c.config.toString())throw Error('Reserva inválida.');return BigInt(p.tokenAmount.amount);}
 let before=await readVault();
 if(action==='init'&&!c.paused)throw Error('Pause a economia primeiro para criar a reserva.');
 if(action==='init'){
 if(before!==null)throw Error('Reserva já existe. Consulte o saldo.');
 if(!confirm('Criar reserva Devnet controlada pelo contrato? '+vault))return;
 const sig=await send(c,'initialize_reserve',[meta(c.owner,true,true),meta(c.config),meta(c.mint),meta(vault,false,true),meta(token),meta(sys()),meta(solanaWeb3.SYSVAR_RENT_PUBKEY)]);
 out.textContent='Criação enviada: '+sig;
 }else if(action==='deposit'){
 if(before===null)throw Error('Crie a reserva primeiro.');
 const raw=document.getElementById('hcReserveAmount').value.trim();if(!/^[1-9][0-9]{0,12}$/.test(raw))throw Error('Informe quantidade inteira positiva.');
 const units=BigInt(raw)*1000000n;
 const a=await c.r.getParsedAccountInfo(source);const p=a.value?.data?.parsed?.info;
 if(!a.value?.owner.equals(token)||p?.owner!==c.owner.toString()||p?.mint!==c.mint.toString()||BigInt(p.tokenAmount.amount)<units)throw Error('Saldo HC insuficiente ou conta de origem inválida.');
 if(!confirm('Depositar '+raw+' HC de teste na reserva '+vault+'? Não há retirada administrativa pelo painel.'))return;
 const latest=await c.r.getLatestBlockhash('finalized');
 const tx=new solanaWeb3.Transaction({feePayer:c.owner,blockhash:latest.blockhash,lastValidBlockHeight:latest.lastValidBlockHeight}).add(new solanaWeb3.TransactionInstruction({programId:token,keys:[meta(source,false,true),meta(c.mint),meta(vault,false,true),meta(c.owner,true)],data:Uint8Array.from([12,...Array.from({length:8},(_,i)=>Number((units>>BigInt(i*8))&255n)),6])}));
 if(!isCreator())throw Error('Carteira mudou.');
 hcPrepareLegacy(tx,walletProvider());const signed=await hcSignGameTx(tx,c.owner,walletProvider(),c.r);
 const sig=await c.r.sendRawTransaction(signed.serialize());out.textContent='Depósito enviado: '+sig;
 const result=await c.r.confirmTransaction({...latest,signature:sig},'confirmed');if(result.value.err)throw Error('Depósito falhou: '+sig);
 const after=await readVault();if(after===null)throw Error('Depósito confirmado; consulte a reserva: '+sig);
 }
 const balance=await readVault();const walletAccounts=await c.r.getParsedTokenAccountsByOwner(c.owner,{mint:c.mint},'confirmed');document.getElementById('hcAdminWalletHC').textContent=amount(walletAccounts.value.reduce((sum,a)=>sum+BigInt(a.account.data.parsed.info.tokenAmount.amount),0n))+' HC';document.getElementById('hcReserveBalance').textContent=balance===null?'Não criada':amount(balance)+' HC';
 out.textContent=(balance===null?'Reserva ainda não criada.':'Reserva confirmada: '+amount(balance)+' HC')+' | '+vault;
 }catch(err){out.textContent+=' | '+err.message;}finally{busy=false;}
});
body.addEventListener('click',async e=>{
 if(!e.target.closest('[data-test-mint]'))return;
 const out=document.getElementById('hcTestMintStatus');if(busy){out.textContent="Outra operação em andamento.";return;}beginBusy("Criação do mint HC");out.textContent="Consultando configuração oficial na Devnet...";
 try{
 if(!isCreator())throw Error('Carteira não autorizada.');
 const c=await context();if(!c.paused||!c.mint.equals(sys()))throw Error('Economia deve estar pausada e sem Mint registrado.');
 const raw=document.getElementById('hcTestSupply').value.trim();if(!/^[1-9][0-9]{0,12}$/.test(raw))throw Error('Informe oferta inteira positiva de até 13 dígitos.');
 const units=BigInt(raw)*1000000n;
 const token=pk('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'),ataProgram=pk('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
 const mint=solanaWeb3.Keypair.generate();
 const [ata]=solanaWeb3.PublicKey.findProgramAddressSync([c.owner.toBytes(),token.toBytes(),mint.publicKey.toBytes()],ataProgram);
 const ix=(programId,keys,data)=>new solanaWeb3.TransactionInstruction({programId,keys,data:Uint8Array.from(data)});
 const rent=await c.r.getMinimumBalanceForRentExemption(82);
 if(!confirm('DEVNET: criar oferta fixa de '+raw+' HC de teste, sem autoridade de emissão ou congelamento. Mint '+mint.publicKey+'. Não é um token Pump.fun. Continuar?'))return;
 const latest=await c.r.getLatestBlockhash('finalized');
 const tx=new solanaWeb3.Transaction({feePayer:c.owner,blockhash:latest.blockhash,lastValidBlockHeight:latest.lastValidBlockHeight}).add(
 solanaWeb3.SystemProgram.createAccount({fromPubkey:c.owner,newAccountPubkey:mint.publicKey,lamports:rent,space:82,programId:token}),
 ix(token,[meta(mint.publicKey,false,true)],[20,6,...c.owner.toBytes(),0]),
 ix(ataProgram,[meta(c.owner,true,true),meta(ata,false,true),meta(c.owner),meta(mint.publicKey),meta(sys()),meta(token)],[1]),
 ix(token,[meta(mint.publicKey,false,true),meta(ata,false,true),meta(c.owner,true)],[7,...Array.from({length:8},(_,i)=>Number((units>>BigInt(8*i))&255n))]),
 ix(token,[meta(mint.publicKey,false,true),meta(c.owner,true)],[6,0,0])
 );
 hcPrepareLegacy(tx,walletProvider());tx.partialSign(mint);
 out.textContent='Mint proposto: '+mint.publicKey+' — aguardando assinatura.';
 const signed=await hcSignWallet(tx,c.owner);
 const sig=await c.r.sendRawTransaction(signed.serialize());
 out.textContent='Transação enviada: '+sig+' | Mint: '+mint.publicKey;
 const result=await c.r.confirmTransaction({...latest,signature:sig},'confirmed');if(result.value.err)throw Error('Falha na criação: '+sig);
 const info=await c.r.getParsedAccountInfo(mint.publicKey);const p=info.value?.data?.parsed?.info;
 if(!info.value?.owner.equals(token)||p?.decimals!==6||p?.supply!==units.toString()||p?.mintAuthority!==null||p?.freezeAuthority!==null)throw Error('Mint requer revisão: '+mint.publicKey);
 document.getElementById('adminMintInput').value=mint.publicKey.toBase58();
 out.textContent='Mint de teste confirmado: '+mint.publicKey+' | Oferta: '+raw+' HC. Registro ainda não realizado.';
 }catch(err){out.textContent+=' | '+err.message;}finally{busy=false;}
});
body.addEventListener('click',async e=>{const a=e.target.closest('[data-pump]')?.dataset.pump;if(!a)return;const out=document.getElementById('pumpStatus');try{if(!isCreator())throw Error('Carteira não autorizada.');if(a==='check'){const r=rpc();const balance=await r.getBalance(pk(cfg.creator));if(!isCreator())throw Error('Carteira mudou.');out.textContent='Saldo confirmado Devnet: '+(balance/1e9)+' SOL';}else if(a==='copy'){const name=document.getElementById('pumpName').value.trim(),symbol=document.getElementById('pumpSymbol').value.trim(),uri=document.getElementById('pumpUri').value.trim();if(!name||!symbol||!uri.startsWith('https://'))throw Error('Preencha nome, símbolo e URI HTTPS.');await navigator.clipboard.writeText(JSON.stringify({name,symbol,uri,network:'devnet',creator:cfg.creator},null,2));out.textContent='Configuração copiada. Nenhuma transação enviada.';}}catch(err){out.textContent=err.message;}});
body.addEventListener('click',e=>{const a=e.target.closest('[data-admin]')?.dataset.admin;if(a)adminRun(a);});
body.addEventListener('click',async e=>{
 if(!e.target.closest('[data-deploy-check]'))return;
 const out=document.getElementById('deployCheckStatus');
 try{
 if(!isCreator())throw Error('Carteira não autorizada.');
 out.textContent='Consultando Devnet...';
 const r=rpc(), program=pk('7CeVcqbzf9tvemcu4zoz3UhVVkfm2qNRkzWK9FRHN9ZP'), owner=pk(cfg.creator);
 const [config]=solanaWeb3.PublicKey.findProgramAddressSync([enc('config'),owner.toBytes()],program);
 const [balance,accounts]=await Promise.all([r.getBalance(owner),r.getMultipleAccountsInfo([program,config])]);
 if(!isCreator())throw Error('Carteira mudou.');
 const [p,conf]=accounts;
 let status='Saldo: '+(balance/1e9)+' SOL Devnet. ';
 if(!p)status+='Programa ausente. Valide a chave e o ZIP oficial antes da implantação.';
 else if(!p.executable)status+='Endereço ocupado por conta não executável. Não implantar sem revisão.';
 else status+='Programa executável encontrado; binário e autoridade ainda precisam ser verificados.';
 status+=' Config PDA: '+config.toString()+'. '+(conf?'Conta de configuração encontrada; requer validação.':'Configuração ausente.');
 out.textContent=status;
 }catch(err){if(out)out.textContent='Consulta falhou: '+err.message;}
});
body.addEventListener('click',async e=>{
 if(!e.target.closest('[data-deploy-validate]'))return;
 const out=document.getElementById('hcDeployValidation');
 let bytes, pair;
 try{
 if(!isCreator())throw Error('Carteira não autorizada.');
 const key=document.getElementById('hcProgramKey').files[0], zip=document.getElementById('hcBuildZip').files[0];
 if(!key||!zip)throw Error('Selecione os dois arquivos.');
 if(key.size>4096||zip.size!==88338)throw Error('Tamanho de arquivo inesperado.');
 const raw=JSON.parse(await key.text());
 if(!Array.isArray(raw)||raw.length!==64||!raw.every(n=>Number.isInteger(n)&&n>=0&&n<=255))throw Error('JSON de chave inválido.');
 bytes=Uint8Array.from(raw);raw.fill(0);
 pair=solanaWeb3.Keypair.fromSecretKey(bytes);
 if(pair.publicKey.toBase58()!=='7CeVcqbzf9tvemcu4zoz3UhVVkfm2qNRkzWK9FRHN9ZP')throw Error('A chave não corresponde ao Program ID oficial.');
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await zip.arrayBuffer())),n=>n.toString(16).padStart(2,'0')).join('');
 if(digest!=='b9c3fb739838b2abe79ce51935d58fe1817a32a95e68b9ee3e9c5e5118a32883')throw Error('ZIP não corresponde ao artefato oficial.');
 if(!isCreator())throw Error('Carteira mudou.');
 out.textContent='Chave e ZIP oficial validados. Nenhuma transação enviada. Implantação ainda indisponível.';
 }catch(err){if(out)out.textContent=err.message;}finally{if(bytes)bytes.fill(0);if(pair)pair.secretKey.fill(0);const input=document.getElementById('hcProgramKey');if(input)input.value='';}
});
body.addEventListener('click',async e=>{
 if(!e.target.closest('[data-init-devnet]'))return;
 const out=document.getElementById('hcInitStatus');if(busy){if(out)out.textContent=busyMessage();return;}
 beginBusy("Inicialização do contrato");if(out)out.textContent='Consultando programa na Devnet...';
 try{
 if(!isCreator())throw Error('Carteira não autorizada.');
 const r=rpc(),owner=pk(cfg.creator),program=pk('7CeVcqbzf9tvemcu4zoz3UhVVkfm2qNRkzWK9FRHN9ZP');
 const [config]=solanaWeb3.PublicKey.findProgramAddressSync([enc('config'),owner.toBytes()],program);
 const deployed=await r.getAccountInfo(program,'confirmed');if(!deployed?.executable)throw Error('Contrato ainda não publicado na Devnet. Use Implantar contrato antes de inicializar.');
 const bv=document.getElementById('adminBuyback').value.trim(),tv=document.getElementById('adminTreasury').value.trim();if(!bv||!tv)throw Error('Preencha as duas carteiras públicas na seção 2: recompra e receita.');
 let b,t;try{b=pk(bv);t=pk(tv);}catch{throw Error('Endereço de recompra ou receita inválido.');}
 if(b.equals(t)||b.equals(sys())||t.equals(sys()))throw Error('Informe dois destinos distintos e válidos.');
 const [p,conf,ba,ta]=await r.getMultipleAccountsInfo([program,config,b,t]);
 if(!p?.executable)throw Error('Implante o contrato primeiro.');
 if(conf)throw Error('Configuração já existe; consulte o painel.');
 if(!ba?.owner.equals(sys())||!ta?.owner.equals(sys()))throw Error('Destinos devem ser contas de sistema existentes na Devnet.');
 const loader=pk('BPFLoaderUpgradeab1e11111111111111111111111');
 if(!p.owner.equals(loader)||p.data.length!==36||new DataView(p.data.buffer,p.data.byteOffset,p.data.byteLength).getUint32(0,true)!==2)throw Error('Programa não reconhecido.');
 const pd=await r.getAccountInfo(pk(p.data.slice(4,36)));
 if(!pd?.owner.equals(loader)||pd.data.length<45||new DataView(pd.data.buffer,pd.data.byteOffset,pd.data.byteLength).getUint32(0,true)!==3||pd.data[12]!==1||!pk(pd.data.slice(13,45)).equals(owner))throw Error('Autoridade de upgrade não corresponde à carteira oficial.');
 if(!isCreator())throw Error('Carteira mudou.');
 if(!confirm('Inicializar exclusivamente na Devnet? Economia começará pausada. Destinos: '+b+' / '+t))return;
 const sig=await send({r,owner,program},'initialize',[meta(owner,true,true),meta(config,false,true),meta(b),meta(t),meta(sys())]);
 const account=await r.getAccountInfo(config);
 if(!account?.owner.equals(program)||account.data.length!==169||!equal(account.data.slice(0,8),await disc('account:Config'))||!pk(account.data.slice(8,40)).equals(owner)||!pk(account.data.slice(40,72)).equals(b)||!pk(account.data.slice(72,104)).equals(t)||account.data[104]!==1||!pk(account.data.slice(137,169)).equals(owner))throw Error('Transação enviada; configuração requer revisão: '+sig);
 out.textContent='Configuração confirmada na Devnet. Economia pausada. Transação: '+sig;
 }catch(err){if(out)out.textContent=err.message;}finally{busy=false;}
});
body.addEventListener('click',async e=>{
 if(!e.target.closest('[data-deploy-execute]')||busy)return;
 beginBusy("Implantação inicial");const out=document.getElementById('hcDeployProgress');let secret,programKey,buffer,stage='Validando arquivos';
 try{
 if(!isCreator())throw Error('Carteira não autorizada.');
 const key=document.getElementById('hcProgramKey').files[0],zip=document.getElementById('hcBuildZip').files[0];
 if(!key||!zip||key.size>4096||zip.size!==88338)throw Error('Selecione o JSON correto e ZIP oficial.');
 const raw=JSON.parse(await key.text());
 if(!Array.isArray(raw)||raw.length!==64||!raw.every(n=>Number.isInteger(n)&&n>=0&&n<=255))throw Error('JSON inválido.');
 secret=Uint8Array.from(raw);raw.fill(0);programKey=solanaWeb3.Keypair.fromSecretKey(secret);
 stage='Validando carteira e loader';const program=programKey.publicKey,owner=pk(cfg.creator),r=rpc(),loader=pk('BPFLoaderUpgradeab1e11111111111111111111111');
 if(program.toBase58()!=='7CeVcqbzf9tvemcu4zoz3UhVVkfm2qNRkzWK9FRHN9ZP')throw Error('Program ID incorreto.');
 const archive=new Uint8Array(await zip.arrayBuffer());
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',archive)),n=>n.toString(16).padStart(2,'0')).join('');
 if(digest!=='b9c3fb739838b2abe79ce51935d58fe1817a32a95e68b9ee3e9c5e5118a32883')throw Error('ZIP não oficial.');
 const v=new DataView(archive.buffer);let elf;
 for(let i=0;i+46<=archive.length;i++){
 if(v.getUint32(i,true)!==0x02014b50)continue;
 const n=v.getUint16(i+28,true),name=new TextDecoder().decode(archive.slice(i+46,i+46+n));
 if(!/(^|\/)hc_store\.so$/.test(name))continue;
 const off=v.getUint32(i+42,true),len=v.getUint32(i+20,true),size=v.getUint32(i+24,true),method=v.getUint16(i+10,true);
 if(size>2000000||off+30>archive.length||v.getUint32(off,true)!==0x04034b50)throw Error('ZIP inválido.');
 const begin=off+30+v.getUint16(off+26,true)+v.getUint16(off+28,true),part=archive.slice(begin,begin+len);
 if(method===0)elf=part;else if(method===8)elf=new Uint8Array(await new Response(new Blob([part]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());else throw Error('Compressão não suportada.');
 if(elf.length!==size)throw Error('Tamanho ELF inválido.');break;
 }
 if(!elf||elf[0]!==127||elf[1]!==69||elf[2]!==76||elf[3]!==70)throw Error('Binário ELF ausente.');
 if(elf.length<64||elf[4]!==2||elf[5]!==1||new DataView(elf.buffer,elf.byteOffset,elf.byteLength).getUint32(48,true)!==3)throw Error('Arquitetura ELF incompatível: esperado SBPFv3. Nenhum buffer será gravado.');
 if(await r.getAccountInfo(program))throw Error('Endereço já ocupado; não implantar novamente.');
 stage='Consultando programa e custos';const [pd]=solanaWeb3.PublicKey.findProgramAddressSync([program.toBytes()],loader);
 const max=elf.length,chunk=960,count=Math.ceil(max/chunk);
 const [br,pr,dr,balance]=await Promise.all([r.getMinimumBalanceForRentExemption(37+max),r.getMinimumBalanceForRentExemption(36),r.getMinimumBalanceForRentExemption(45+max),r.getBalance(owner)]);
 const storageKey='hc-buffer-'+program.toBase58();
 const saved=document.getElementById('hcResumeBuffer')?.value.trim()||localStorage.getItem(storageKey);
 let existing=null;
 if(saved){
 stage='Validando endereço do buffer';let address;try{address=pk(saved.trim());}catch{throw Error('Endereço de buffer inválido. Informe somente a chave pública Solana, sem texto adicional.');}
 existing=await r.getAccountInfo(address,'confirmed');
 if(existing){
 if(!existing.owner.equals(loader)||existing.executable||existing.data.length!==37+max||new DataView(existing.data.buffer,existing.data.byteOffset,existing.data.byteLength).getUint32(0,true)!==1||existing.data[4]!==1 )throw Error('Buffer salvo incompatível.');
 const savedTemp=localStorage.getItem('hc-deploy-temp-'+address.toBase58());const auth=pk(existing.data.slice(5,37));if(!auth.equals(owner)&&(!savedTemp||!auth.equals(solanaWeb3.Keypair.fromSecretKey(Uint8Array.from(JSON.parse(savedTemp))).publicKey)))throw Error('Autoridade do buffer incompatível.');
 buffer={publicKey:address};
 }
 }
 const estimate=(existing?0:br)+pr+dr+(count+5)*15000;
 if(balance<estimate)throw Error('Saldo insuficiente para estimativa conservadora: '+estimate/1e9+' SOL.');
 if(!confirm('DEVNET experimental. Até '+(count+2)+' transações (menos se retomar). Estimativa conservadora '+estimate/1e9+' SOL. A operação pode falhar e deixar saldo no buffer temporário. Continuar?'))return;
 if(!buffer)buffer=solanaWeb3.Keypair.generate();
 localStorage.setItem(storageKey,buffer.publicKey.toBase58());
 const u32=n=>[n&255,(n>>>8)&255,(n>>>16)&255,(n>>>24)&255],u64=n=>[...u32(n),...u32(0)];
 const ix=(keys,data)=>new solanaWeb3.TransactionInstruction({programId:loader,keys,data:Uint8Array.from(data)});
 async function submit(instructions,signers=[]){
 for(let attempt=0;attempt<3;attempt++){
 if(!isCreator())throw Error('Carteira mudou.');
 const latest=await r.getLatestBlockhash('confirmed'),tx=new solanaWeb3.Transaction({feePayer:owner,blockhash:latest.blockhash,lastValidBlockHeight:latest.lastValidBlockHeight});
 if(!(await r.isBlockhashValid(latest.blockhash,{commitment:'confirmed'})).value)continue;
 tx.add(...instructions);hcPrepareLegacy(tx,walletProvider());if(signers.length)tx.partialSign(...signers);
 const signed=await hcSignWallet(tx,owner);
 if(!(await r.isBlockhashValid(latest.blockhash,{commitment:'confirmed'})).value){out.textContent='Blockhash expirado. Renovando; confirme a nova assinatura.';continue;}
 const sig=await r.sendRawTransaction(signed.serialize(),{preflightCommitment:'confirmed',maxRetries:3});const result=await r.confirmTransaction({...latest,signature:sig},'confirmed');if(result.value.err)throw Error('Falha na transação '+sig);return sig;
 }
 throw Error('Blockhash expirado repetidamente. Retome o buffer salvo.');
 }
 stage='Criando ou retomando buffer';out.textContent='Criando buffer '+buffer.publicKey.toBase58();
 if(!existing)await submit([solanaWeb3.SystemProgram.createAccount({fromPubkey:owner,newAccountPubkey:buffer.publicKey,lamports:br,space:37+max,programId:loader}),ix([meta(buffer.publicKey,false,true),meta(owner)],[...u32(0)])],[buffer]);
 const pending=[];
 for(let offset=0;offset<max;offset+=chunk){
 const part=elf.slice(offset,offset+chunk);
 if(existing&&equal(existing.data.slice(37+offset,37+offset+part.length),part))continue;
 pending.push({offset,instruction:ix([meta(buffer.publicKey,false,true),meta(owner,true)],[...u32(1),...u32(offset),...u64(part.length),...part])});
 }
 if(pending.length||localStorage.getItem('hc-deploy-temp-'+buffer.publicKey.toBase58())){
 stage='Preparando gravação automática';
 const tempKey='hc-deploy-temp-'+buffer.publicKey.toBase58();
 let stored=localStorage.getItem(tempKey);
 let temp=stored?solanaWeb3.Keypair.fromSecretKey(Uint8Array.from(JSON.parse(stored))):solanaWeb3.Keypair.generate();
 const tempAddress=temp.publicKey;
 const current=await r.getAccountInfo(buffer.publicKey,'confirmed');
 const authority=pk(current.data.slice(5,37));
 if(!authority.equals(owner)&&!authority.equals(tempAddress))throw Error('Autoridade do buffer incompatível.');
 const budget=(pending.length+20)*10000;
 const funds=await r.getBalance(tempAddress,'confirmed');
 const topup=Math.max(0,budget-funds);
 if(!confirm('DEVNET: autorizar gravação automática pelo endereço temporário '+tempAddress+' com até '+topup/1e9+' SOL adicionais para taxas. A chave temporária ficará neste navegador até a devolução da autoridade e do saldo. Não limpe os dados do site. Continuar?'))return;
 if(!stored)localStorage.setItem(tempKey,JSON.stringify(Array.from(temp.secretKey)));
 const change=(from,to)=>ix([meta(buffer.publicKey,false,true),meta(from,true),meta(to)],[...u32(4)]);
 const setup=[];
 if(topup)setup.push(solanaWeb3.SystemProgram.transfer({fromPubkey:owner,toPubkey:tempAddress,lamports:topup}));
 if(authority.equals(owner))setup.push(change(owner,tempAddress));
 if(setup.length)await submit(setup);
 async function auto(instructions){
 const latest=await r.getLatestBlockhash('confirmed');
 const tx=new solanaWeb3.Transaction({feePayer:tempAddress,blockhash:latest.blockhash,lastValidBlockHeight:latest.lastValidBlockHeight}).add(...instructions);
 tx.sign(temp);
 const sig=await r.sendRawTransaction(tx.serialize(),{preflightCommitment:'confirmed',maxRetries:3});
 const result=await r.confirmTransaction({...latest,signature:sig},'confirmed');
 if(result.value.err)throw Error('Falha automática: '+sig);
 }
 for(let k=0;k<pending.length;k++){
 if(!isCreator())throw Error('Carteira mudou. Retome neste navegador.');
 const x=pending[k],part=elf.slice(x.offset,x.offset+chunk);
 stage='Gravação automática '+(k+1)+'/'+pending.length;
 out.textContent=stage+' · '+Math.floor((count-pending.length+k)/count*100)+'%';
 await auto([ix([meta(buffer.publicKey,false,true),meta(tempAddress,true)],[...u32(1),...u32(x.offset),...u64(part.length),...part])]);
 }
 const verified=await r.getAccountInfo(buffer.publicKey,'confirmed');
 if(!verified||!equal(verified.data.slice(37),elf))throw Error('Buffer divergente.');
 if(pk(verified.data.slice(5,37)).equals(tempAddress))await auto([change(tempAddress,owner)]);
 const restored=await r.getAccountInfo(buffer.publicKey,'confirmed');
 if(!restored||!pk(restored.data.slice(5,37)).equals(owner))throw Error('Autoridade ainda não restaurada.');
 const remaining=await r.getBalance(tempAddress,'confirmed');
 if(remaining>5000){
 const latest=await r.getLatestBlockhash('confirmed');
 const tx=new solanaWeb3.Transaction({feePayer:tempAddress,blockhash:latest.blockhash,lastValidBlockHeight:latest.lastValidBlockHeight}).add(solanaWeb3.SystemProgram.transfer({fromPubkey:tempAddress,toPubkey:owner,lamports:remaining-5000}));
 const fee=(await r.getFeeForMessage(tx.compileMessage(),'confirmed')).value;
 if(fee===null||fee>remaining)throw Error('Não foi possível calcular devolução.');
 tx.instructions[0]=solanaWeb3.SystemProgram.transfer({fromPubkey:tempAddress,toPubkey:owner,lamports:remaining-fee});
 tx.sign(temp);const sig=await r.sendRawTransaction(tx.serialize());const result=await r.confirmTransaction({...latest,signature:sig},'confirmed');if(result.value.err)throw Error('Devolução falhou.');
 }
 if(await r.getBalance(tempAddress,'confirmed')===0)localStorage.removeItem(tempKey);
 }
 const b=await r.getAccountInfo(buffer.publicKey);
 if(!b?.owner.equals(loader)||!equal(b.data.slice(37),elf))throw Error('Conteúdo do buffer divergente.');
 stage='Publicando programa';out.textContent='Publicando programa...';
 const sig=await submit([solanaWeb3.SystemProgram.createAccount({fromPubkey:owner,newAccountPubkey:program,lamports:pr,space:36,programId:loader}),ix([meta(owner,true,true),meta(pd,false,true),meta(program,false,true),meta(buffer.publicKey,false,true),meta(solanaWeb3.SYSVAR_RENT_PUBKEY),meta(solanaWeb3.SYSVAR_CLOCK_PUBKEY),meta(sys()),meta(owner,true)],[...u32(2),...u64(max)])],[programKey]);
 const p=await r.getAccountInfo(program);if(!p?.executable||!p.owner.equals(loader))throw Error('Publicação requer revisão: '+sig);
 localStorage.removeItem(storageKey);out.textContent='Programa executável confirmado na Devnet. Transação: '+sig;
 }catch(err){if(out)out.textContent=stage+': '+err.message+(buffer?' | Buffer: '+buffer.publicKey.toBase58():'');}finally{if(secret)secret.fill(0);const input=document.getElementById('hcProgramKey');if(input)input.value='';busy=false;}
});
body.addEventListener('click',e=>{if(!e.target.closest('[data-operation-status]'))return;const out=document.getElementById('hcOperationStatus');if(out)out.textContent=busy?busyMessage():'Nenhuma operação bloqueando esta aba. Confira outras abas e a carteira antes de iniciar.';});
body.addEventListener('change',e=>{
 if(e.target.id!=='hcUpgradeZip')return;
 const file=e.target.files?.[0],out=document.getElementById('hcUpgradeFileStatus');
 if(out)out.textContent=!file?'Nenhum ZIP selecionado.':file.size===356717?file.name+' · '+file.size+' bytes · Tamanho correto. Clique em atualizar para verificar a integridade.':file.name+' · '+file.size+' bytes · ZIP incorreto: esperado 356717 bytes. Baixe o ZIP oficial.';
});
body.addEventListener('click',async e=>{
 const btn=e.target.closest('[data-upgrade-execute]');if(!btn)return;
 const out=document.getElementById('hcUpgradeProgress');if(!out)return;
 if(busy){out.textContent=busyMessage();return;}
 beginBusy("Upgrade do contrato");btn.disabled=true;let buffer,stage='Validando arquivos';out.textContent='Validando ZIP oficial localmente…';
 try{
 if(!isCreator())throw Error('Carteira não autorizada.');
 const zip=document.getElementById('hcUpgradeZip').files[0];
 if(!zip)throw Error('Selecione o ZIP oficial do upgrade.');

 if(zip.size!==356717)throw Error('ZIP incorreto: esperado 356717 bytes (build 47300194339), recebido '+zip.size+'. Baixe o arquivo oficial indicado acima.');
 const program=pk('7CeVcqbzf9tvemcu4zoz3UhVVkfm2qNRkzWK9FRHN9ZP'),owner=pk(cfg.creator),r=rpc(),loader=pk('BPFLoaderUpgradeab1e11111111111111111111111');
 out.textContent='Lendo ZIP: '+zip.name+' ('+zip.size+' bytes)…';
 const archive=new Uint8Array(await zip.arrayBuffer());
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',archive)),n=>n.toString(16).padStart(2,'0')).join('');
 if(digest!=='e82ce490278f4b767cea6a8e62fc1ebc3232953a642653e0b23f52f6ae1dc5b6')throw Error('ZIP não oficial.');
 out.textContent='SHA-256 confirmado. Extraindo binário do contrato…';
 const v=new DataView(archive.buffer);let elf;
 for(let i=0;i+46<=archive.length;i++){
 if(v.getUint32(i,true)!==0x02014b50)continue;
 const n=v.getUint16(i+28,true),name=new TextDecoder().decode(archive.slice(i+46,i+46+n));
 if(!/(^|\/)hc_store\.so$/.test(name))continue;
 const off=v.getUint32(i+42,true),len=v.getUint32(i+20,true),size=v.getUint32(i+24,true),method=v.getUint16(i+10,true);
 if(size>2000000||off+30>archive.length||v.getUint32(off,true)!==0x04034b50)throw Error('ZIP inválido.');
 const begin=off+30+v.getUint16(off+26,true)+v.getUint16(off+28,true),part=archive.slice(begin,begin+len);
 if(method===0)elf=part;else if(method===8)elf=new Uint8Array(await new Response(new Blob([part]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());else throw Error('Compressão não suportada.');
 if(elf.length!==size)throw Error('Tamanho ELF inválido.');break;
 }
 if(!elf||elf[0]!==127||elf[1]!==69||elf[2]!==76||elf[3]!==70)throw Error('Binário ELF ausente.');
 if(elf.length<64||elf[4]!==2||elf[5]!==1||new DataView(elf.buffer,elf.byteOffset,elf.byteLength).getUint32(48,true)!==3)throw Error('Binário incompatível: esperado ELF SBPFv3. Nenhuma transação enviada.');

 stage='Consultando programa e custos';out.textContent=stage+'…';
 if(!(await r.getGenesisHash()).startsWith('EtWTRABZaYq6iMfeYKouRu166VU2xqa1'))throw Error('Rede incorreta. Somente Devnet.');
 const config=await context();if(!config.paused)throw Error('Pause a economia no administrativo antes do upgrade.');
 const audit=await genesisRead(config),m=audit.mission,p=audit.position;
 if(!m||m.enabled)throw Error('Desative os aportes Gênesis no administrativo antes do upgrade.');
 if(m.contributors!==1n||m.community!==265335495n||p?.shares!==265335495n||m.active!==265346552n||p.active!==265346552n)throw Error('A posição Gênesis mudou desde a auditoria. Não instale sem nova reconciliação.');
 const [auditSol,auditUsdi]=await dexRes(config,await dexPool(config,1));if(auditSol<2000000000n||auditUsdi<132673276n)throw Error('Reserva Gênesis insuficiente para a migração auditada.');
 const [pd]=solanaWeb3.PublicKey.findProgramAddressSync([program.toBytes()],loader);
 const deployed=await r.getAccountInfo(program,'confirmed'),pdAccount=await r.getAccountInfo(pd,'confirmed');
 if(!deployed?.executable||!deployed.owner.equals(loader)||deployed.data.length!==36||!pk(deployed.data.slice(4,36)).equals(pd)||!pdAccount?.owner.equals(loader)||pdAccount.data.length<45||pdAccount.data[12]!==1||!pk(pdAccount.data.slice(13,45)).equals(owner))throw Error('Programa ou autoridade de upgrade inválidos.');
 const max=elf.length,chunk=960,count=Math.ceil(max/chunk);
 function programDataTarget(currentSize,elfSize){
  const required=45+elfSize,limit=10*1024*1024;
  if(required>limit)throw Error('Contrato excede a capacidade máxima de ProgramData.');
  if(required<=currentSize)return currentSize;
  return Math.min(limit,Math.max(required,currentSize+10240));
 }
 const targetSize=programDataTarget(pdAccount.data.length,max);

 const [br,pr,dr,balance]=await Promise.all([r.getMinimumBalanceForRentExemption(37+max),r.getMinimumBalanceForRentExemption(36),r.getMinimumBalanceForRentExemption(targetSize),r.getBalance(owner)]);
 const storageKey='hc-upgrade-internal-box-buffer-'+program.toBase58();
 const fresh=btn.hasAttribute('data-upgrade-fresh'),previous=localStorage.getItem(storageKey),explicit=document.getElementById('hcUpgradeResume')?.value.trim();
 const saved=fresh?null:(explicit||previous);
 if(saved==='4hQnmvhK6PdpHLNnSMKj8QMKJo43k2azQqG4ZK3cx8nE')throw Error('Buffer da compilação anterior incompatível. Preserve seu endereço para recuperar o SOL. Selecione INICIAR NOVO UPGRADE (NOVO BUFFER).');
 if(fresh&&(previous||explicit)&&!confirm('Iniciar um novo buffer na Devnet, sem recuperar o anterior? O SOL do buffer antigo permanecerá nele e a referência e chave temporária serão preservadas. Feche outras abas que possam estar gravando o contrato.')){out.textContent='Novo upgrade cancelado. Nenhuma transação enviada.';return;}
 if(saved&&document.getElementById('hcUpgradeResume'))document.getElementById('hcUpgradeResume').value=saved;
 let existing=null;
 if(saved){
 stage='Validando endereço do buffer';let address;try{address=pk(saved.trim());}catch{throw Error('Endereço de buffer inválido. Informe somente a chave pública Solana, sem texto adicional.');}
 existing=await r.getAccountInfo(address,'confirmed');
 if(existing){
 if(!existing.owner.equals(loader)||existing.executable||existing.data.length<37||new DataView(existing.data.buffer,existing.data.byteOffset,existing.data.byteLength).getUint32(0,true)!==1||existing.data[4]!==1)throw Error('Conta indicada não é um buffer válido. Nenhuma gravação iniciada.');
 if(existing.data.length!==37+max){const recovery=document.getElementById('hcRecoverBuffer');if(recovery)recovery.value=address.toBase58();throw Error('Buffer salvo incompatível: '+address.toBase58()+' tem '+(existing.data.length-37)+' bytes; o novo contrato exige '+max+' bytes. Use INICIAR NOVO UPGRADE (NOVO BUFFER) para continuar sem recuperar o anterior.');}
 const savedTemp=localStorage.getItem('hc-deploy-temp-'+address.toBase58());const auth=pk(existing.data.slice(5,37));if(!auth.equals(owner)&&(!savedTemp||!auth.equals(solanaWeb3.Keypair.fromSecretKey(Uint8Array.from(JSON.parse(savedTemp))).publicKey)))throw Error('Autoridade do buffer incompatível.');
 buffer={publicKey:address};
 }else{throw Error('Buffer indicado não encontrado na Devnet. Confira o endereço; nenhum buffer novo foi criado.');}
 }
 const estimate=(existing?0:br)+Math.max(0,dr-pdAccount.lamports)+(count+25)*15000;
 if(balance<estimate)throw Error('Saldo insuficiente para estimativa conservadora: '+estimate/1e9+' SOL.');
 out.textContent='ZIP validado. Estimativa conservadora: '+estimate/1e9+' SOL Devnet. Aguardando confirmação.';
 if(!confirm('DEVNET experimental. Até '+(count+2)+' transações (menos se retomar). Estimativa conservadora '+estimate/1e9+' SOL. A operação pode falhar e deixar saldo no buffer temporário. Continuar?')){out.textContent='Upgrade cancelado antes de iniciar. Nenhuma nova transação enviada.';return;}
 if(!buffer)buffer=solanaWeb3.Keypair.generate();
 if(fresh){const archiveKey=storageKey+'-history';const archived=JSON.parse(localStorage.getItem(archiveKey)||'[]');if(!Array.isArray(archived))throw Error('Histórico de buffers inválido. Nenhuma transação enviada.');const keep=[...new Set([...archived,...[previous,explicit].filter(Boolean)])];localStorage.setItem(archiveKey,JSON.stringify(keep));}
 localStorage.setItem(storageKey,buffer.publicKey.toBase58());const resumeField=document.getElementById('hcUpgradeResume');if(resumeField)resumeField.value=buffer.publicKey.toBase58();
 const u32=n=>[n&255,(n>>>8)&255,(n>>>16)&255,(n>>>24)&255],u64=n=>[...u32(n),...u32(0)];
 const ix=(keys,data)=>new solanaWeb3.TransactionInstruction({programId:loader,keys,data:Uint8Array.from(data)});
 async function submit(instructions,signers=[]){
 for(let attempt=0;attempt<3;attempt++){
 if(!isCreator())throw Error('Carteira mudou.');
 const latest=await r.getLatestBlockhash('confirmed'),tx=new solanaWeb3.Transaction({feePayer:owner,blockhash:latest.blockhash,lastValidBlockHeight:latest.lastValidBlockHeight});
 if(!(await r.isBlockhashValid(latest.blockhash,{commitment:'confirmed'})).value)continue;
 tx.add(...instructions);hcPrepareLegacy(tx,walletProvider());if(signers.length)tx.partialSign(...signers);
 out.textContent=stage+' · Aguardando assinatura da carteira…';
 const signed=await hcSignWallet(tx,owner);
 if(!(await r.isBlockhashValid(latest.blockhash,{commitment:'confirmed'})).value){out.textContent='Blockhash expirado. Renovando; confirme a nova assinatura.';continue;}
 const sig=await r.sendRawTransaction(signed.serialize(),{preflightCommitment:'confirmed',maxRetries:3});const result=await r.confirmTransaction({...latest,signature:sig},'confirmed');if(result.value.err)throw Error('Falha na transação '+sig);return sig;
 }
 throw Error('Blockhash expirado repetidamente. Retome o buffer salvo.');
 }
 stage='Criando ou retomando buffer';out.textContent='Criando buffer '+buffer.publicKey.toBase58();
 if(!existing)await submit([solanaWeb3.SystemProgram.createAccount({fromPubkey:owner,newAccountPubkey:buffer.publicKey,lamports:br,space:37+max,programId:loader}),ix([meta(buffer.publicKey,false,true),meta(owner)],[...u32(0)])],[buffer]);
 const pending=[];
 for(let offset=0;offset<max;offset+=chunk){
 const part=elf.slice(offset,offset+chunk);
 if(existing&&equal(existing.data.slice(37+offset,37+offset+part.length),part))continue;
 pending.push({offset,instruction:ix([meta(buffer.publicKey,false,true),meta(owner,true)],[...u32(1),...u32(offset),...u64(part.length),...part])});
 }
 if(pending.length||localStorage.getItem('hc-deploy-temp-'+buffer.publicKey.toBase58())){
 stage='Preparando gravação automática';
 const tempKey='hc-deploy-temp-'+buffer.publicKey.toBase58();
 let stored=localStorage.getItem(tempKey);
 let temp=stored?solanaWeb3.Keypair.fromSecretKey(Uint8Array.from(JSON.parse(stored))):solanaWeb3.Keypair.generate();
 const tempAddress=temp.publicKey;
 const current=await r.getAccountInfo(buffer.publicKey,'confirmed');
 const authority=pk(current.data.slice(5,37));
 if(!authority.equals(owner)&&!authority.equals(tempAddress))throw Error('Autoridade do buffer incompatível.');
 const budget=(pending.length+20)*10000;
 const funds=await r.getBalance(tempAddress,'confirmed');
 const topup=Math.max(0,budget-funds);
 if(!confirm('DEVNET: autorizar gravação automática pelo endereço temporário '+tempAddress+' com até '+topup/1e9+' SOL adicionais para taxas. A chave temporária ficará neste navegador até a devolução da autoridade e do saldo. Não limpe os dados do site. Continuar?'))return;
 if(!stored)localStorage.setItem(tempKey,JSON.stringify(Array.from(temp.secretKey)));
 const change=(from,to)=>ix([meta(buffer.publicKey,false,true),meta(from,true),meta(to)],[...u32(4)]);
 const setup=[];
 if(topup)setup.push(solanaWeb3.SystemProgram.transfer({fromPubkey:owner,toPubkey:tempAddress,lamports:topup}));
 if(authority.equals(owner))setup.push(change(owner,tempAddress));
 if(setup.length)await submit(setup);
 async function auto(instructions,done){
 const transient=err=>/blockhash not found|blockhash.*expir|block height exceeded|blockheight exceeded|transactionexpiredblockheightexceeded|minimum context slot|429|503|502|504|failed to fetch|networkerror|fetch failed|timed? ?out/i.test(String(err?.message||err));
 for(let attempt=0;attempt<8;attempt++){
 if(!isCreator())throw Error('Carteira mudou. Retome neste navegador.');
 try{
 if(attempt>0&&done&&await done())return;
 const {context:slotContext,value:latest}=await r.getLatestBlockhashAndContext('finalized');
 const tx=new solanaWeb3.Transaction({feePayer:tempAddress,blockhash:latest.blockhash,lastValidBlockHeight:latest.lastValidBlockHeight}).add(...instructions);
 tx.sign(temp);
 const sig=await r.sendRawTransaction(tx.serialize(),{preflightCommitment:'confirmed',minContextSlot:slotContext.slot,maxRetries:3});
 const result=await r.confirmTransaction({...latest,signature:sig},'confirmed');
 if(result.value.err)throw Error('Falha automática: '+sig+' '+JSON.stringify(result.value.err));
 return;
 }catch(err){
 if(!transient(err)||attempt===7)throw err;
 out.textContent=stage+' · RPC temporariamente indisponível. Renovando blockhash ('+(attempt+1)+'/7). Buffer: '+buffer.publicKey.toBase58();
 await new Promise(resolve=>setTimeout(resolve,Math.min(10000,500*2**attempt)));
 }
 }
 }
 for(let k=0;k<pending.length;k++){
 if(!isCreator())throw Error('Carteira mudou. Retome neste navegador.');
 const x=pending[k],part=elf.slice(x.offset,x.offset+chunk);
 stage='Gravação automática '+(count-pending.length+k+1)+'/'+count;
 out.textContent=stage+' · '+Math.floor((count-pending.length+k)/count*100)+'%';
 await auto([ix([meta(buffer.publicKey,false,true),meta(tempAddress,true)],[...u32(1),...u32(x.offset),...u64(part.length),...part])],async()=>{const a=await r.getAccountInfo(buffer.publicKey,'confirmed');return !!a?.owner.equals(loader)&&equal(a.data.slice(37+x.offset,37+x.offset+part.length),part);});
 }
 const verified=await r.getAccountInfo(buffer.publicKey,'confirmed');
 if(!verified||!equal(verified.data.slice(37),elf))throw Error('Buffer divergente.');
 if(pk(verified.data.slice(5,37)).equals(tempAddress))await auto([change(tempAddress,owner)],async()=>{const a=await r.getAccountInfo(buffer.publicKey,'confirmed');return !!a?.owner.equals(loader)&&pk(a.data.slice(5,37)).equals(owner);});
 const restored=await r.getAccountInfo(buffer.publicKey,'confirmed');
 if(!restored||!pk(restored.data.slice(5,37)).equals(owner))throw Error('Autoridade ainda não restaurada.');
 const remaining=await r.getBalance(tempAddress,'confirmed');
 if(remaining>5000){
 const latest=await r.getLatestBlockhash('confirmed');
 const tx=new solanaWeb3.Transaction({feePayer:tempAddress,blockhash:latest.blockhash,lastValidBlockHeight:latest.lastValidBlockHeight}).add(solanaWeb3.SystemProgram.transfer({fromPubkey:tempAddress,toPubkey:owner,lamports:remaining-5000}));
 const fee=(await r.getFeeForMessage(tx.compileMessage(),'confirmed')).value;
 if(fee===null||fee>remaining)throw Error('Não foi possível calcular devolução.');
 tx.instructions[0]=solanaWeb3.SystemProgram.transfer({fromPubkey:tempAddress,toPubkey:owner,lamports:remaining-fee});
 tx.sign(temp);const sig=await r.sendRawTransaction(tx.serialize());const result=await r.confirmTransaction({...latest,signature:sig},'confirmed');if(result.value.err)throw Error('Devolução falhou.');
 }
 if(await r.getBalance(tempAddress,'confirmed')===0)localStorage.removeItem(tempKey);
 }
 const b=await r.getAccountInfo(buffer.publicKey);
 if(!b?.owner.equals(loader)||!equal(b.data.slice(37),elf))throw Error('Conteúdo do buffer divergente.');
 stage='Verificando capacidade e autoridade';
 const currentPD=await r.getAccountInfo(pd,'confirmed');
 if(!currentPD?.owner.equals(loader)||currentPD.data[12]!==1||!pk(currentPD.data.slice(13,45)).equals(owner))throw Error('Autoridade mudou.');
 const grow=programDataTarget(currentPD.data.length,max)-currentPD.data.length;
 if(grow){stage='Expandindo ProgramData em '+grow+' bytes';out.textContent=stage;
 if(!confirm('Expandir ProgramData em '+grow+' bytes na Devnet?'))return;
 await submit([ix([meta(pd,false,true),meta(program,false,true),meta(sys()),meta(owner,true,true)],[...u32(6),...u32(grow)])]);}
 const expanded=await r.getAccountInfo(pd,'confirmed');if(!expanded||expanded.data.length<45+max)throw Error('Capacidade insuficiente.');
 stage='Atualizando programa existente';out.textContent=stage;
 if(!confirm('Aplicar upgrade ao Program ID '+program+'? O token e as contas existentes serão preservados.'))return;
 const sig=await submit([ix([meta(pd,false,true),meta(program,false,true),meta(buffer.publicKey,false,true),meta(owner,false,true),meta(solanaWeb3.SYSVAR_RENT_PUBKEY),meta(solanaWeb3.SYSVAR_CLOCK_PUBKEY),meta(owner,true)],[...u32(3)])]);
 const updated=await r.getAccountInfo(pd,'confirmed');
 if(!updated||!equal(updated.data.slice(45,45+max),elf))throw Error('Upgrade requer revisão: '+sig);
 localStorage.removeItem(storageKey);out.textContent='Upgrade confirmado na Devnet. Transação: '+sig;
 }catch(err){if(out)out.textContent=stage+': '+err.message+(buffer?' | Buffer: '+buffer.publicKey.toBase58()+' · Preserve o endereço do buffer e os dados locais. Se houver erro de arquitetura, não repita o upgrade antes de verificar a compatibilidade.':'');}finally{busy=false;btn.disabled=false;}
});
body.addEventListener('click',async e=>{
 const b=e.target.closest('[data-buffer-recover],[data-buffer-fill],[data-buffer-known],[data-buffer-inspect],[data-buffer-history]');if(!b)return;
 const out=document.getElementById('hcRecoverStatus'),field=document.getElementById('hcRecoverBuffer');if(!out||!field)return;
 const storageKey='hc-upgrade-internal-box-buffer-7CeVcqbzf9tvemcu4zoz3UhVVkfm2qNRkzWK9FRHN9ZP';
 if(b.hasAttribute('data-buffer-known')){field.value='CTwtKN1yoJuDajii6uC7ZSE1FRFtJbozThzATUgoMsDs';out.textContent='Buffer administrativo selecionado. Consulte seu saldo atual antes de recuperar.';return;}
 if(b.hasAttribute('data-buffer-history')){try{const archived=JSON.parse(localStorage.getItem(storageKey+'-history')||'[]');const old=archived.at(-1);if(old){field.value=old;out.textContent='Buffer anterior arquivado: '+old+'. Consulte antes de recuperar.';}else out.textContent='Nenhum buffer anterior arquivado.';}catch{out.textContent='Não foi possível ler o histórico. Informe o endereço manualmente.';}return;}
 if(b.hasAttribute('data-buffer-fill')){const saved=localStorage.getItem(storageKey);if(saved){field.value=saved;out.textContent='Outro buffer salvo: '+saved+'. Pode ser de um upgrade diferente. Consulte antes de recuperar.';}else out.textContent='Nenhum buffer de upgrade salvo neste navegador.';return;}
 const inspectOnly=b.hasAttribute('data-buffer-inspect');if(busy&&!inspectOnly){out.textContent=busyMessage();return;}
 if(!inspectOnly)beginBusy('Recuperação de buffer');b.disabled=true;out.textContent='Consultando buffer na Devnet…';
 try{
 if(!isCreator())throw Error('Carteira não autorizada.');
 const r=rpc(),owner=pk(cfg.creator),address=field.value.trim();if(!address)throw Error('Selecione ou informe explicitamente o endereço público do buffer.');const buffer=pk(address),loader=pk('BPFLoaderUpgradeab1e11111111111111111111111');field.value=buffer.toBase58();
 if(!(await boxDeadline(r.getGenesisHash(),15000,'Consulta de rede demorou.')).startsWith('EtWTRABZaYq6iMfeYKouRu166VU2xqa1'))throw Error('Recuperação disponível somente na Devnet.');
 const tempKey='hc-deploy-temp-'+buffer.toBase58();
 const clearSaved=()=>{if(localStorage.getItem(storageKey)===buffer.toBase58())localStorage.removeItem(storageKey);const resume=document.getElementById('hcUpgradeResume');if(resume?.value.trim()===buffer.toBase58())resume.value='';field.value='';};
 const a=await boxDeadline(r.getAccountInfo(buffer,'confirmed'),15000,'Consulta de buffer demorou.');
 if(!a){if(!b.hasAttribute('data-buffer-inspect')&&localStorage.getItem(storageKey)===buffer.toBase58()&&confirm('Este buffer não existe mais na Devnet. Remover apenas a referência local? A chave temporária será preservada.')){clearSaved();out.textContent='Referência removida. Nenhuma transação enviada.';return;}throw Error('Buffer não encontrado na Devnet: '+buffer.toBase58());}
 if(!a.owner.equals(loader)||a.executable||a.data.length<37||new DataView(a.data.buffer,a.data.byteOffset,a.data.byteLength).getUint32(0,true)!==1||a.data[4]!==1)throw Error('Conta não é um buffer recuperável.');
 const authority=pk(a.data.slice(5,37));let temp=null;
 if(!authority.equals(owner)){const stored=localStorage.getItem(tempKey);if(stored){try{const candidate=solanaWeb3.Keypair.fromSecretKey(Uint8Array.from(JSON.parse(stored)));if(candidate.publicKey.equals(authority))temp=candidate;}catch{}}}
 const detail='Buffer: '+buffer.toBase58()+' | Saldo: '+a.lamports/1e9+' SOL | Autoridade: '+authority.toBase58()+' | '+(authority.equals(owner)?'Carteira administrativa':temp?'Chave temporária correspondente neste navegador':'Autoridade não disponível neste navegador');
 out.textContent=detail;
 if(b.hasAttribute('data-buffer-inspect'))return;
 if(!authority.equals(owner)&&!temp)throw Error(detail+' — Não é possível recuperar sem a chave autorizada. Não apague os dados locais.');
 if(!confirm(detail+'\n\nFechar somente este buffer e devolver seu saldo à carteira administrativa '+owner.toBase58()+'? A gravação parcial será descartada. Confirme apenas se não houver outra aba gravando este buffer.')){out.textContent='Recuperação cancelada. Nenhuma transação enviada.';return;}
 if(!isCreator())throw Error('Carteira mudou.');
 const current=await r.getAccountInfo(buffer,'confirmed');if(!current||!current.owner.equals(loader)||current.data.length!==a.data.length||current.data[0]!==1||current.data[4]!==1||!pk(current.data.slice(5,37)).equals(authority)||current.lamports!==a.lamports)throw Error('Buffer mudou durante a confirmação. Consulte novamente.');
 const latest=await r.getLatestBlockhash('confirmed'),tx=new solanaWeb3.Transaction({feePayer:owner,blockhash:latest.blockhash,lastValidBlockHeight:latest.lastValidBlockHeight});
 tx.add(new solanaWeb3.TransactionInstruction({programId:loader,keys:[meta(buffer,false,true),meta(owner,false,true),meta(authority,true)],data:Uint8Array.of(5,0,0,0)}));
 hcPrepareLegacy(tx,walletProvider());if(temp)tx.partialSign(temp);
 out.textContent='Confirme na carteira a recuperação do buffer '+buffer.toBase58()+'…';
 const signed=await hcSignWallet(tx,owner);
 if(!(await r.isBlockhashValid(latest.blockhash,{commitment:'confirmed'})).value)throw Error('Blockhash expirou. Consulte o buffer antes de repetir.');
 const sig=await r.sendRawTransaction(signed.serialize(),{preflightCommitment:'confirmed'});
 const result=await r.confirmTransaction({...latest,signature:sig},'confirmed');
 if(result.value.err)throw Error('Transação falhou: '+sig);
 const remaining=await r.getAccountInfo(buffer,'confirmed');
 if(remaining?.lamports)throw Error('Recuperação requer revisão: '+sig);
 clearSaved();out.textContent='Buffer fechado. SOL devolvido à carteira administrativa. Transação: '+sig+(localStorage.getItem(tempKey)?' | Chave temporária preservada para eventual saldo residual.':'')+(localStorage.getItem(storageKey)?' | Existe outro buffer salvo: '+localStorage.getItem(storageKey):'');
 }catch(err){if(out)out.textContent=err.message;}finally{if(!inspectOnly)busy=false;b.disabled=false;}
});
// City actors are a read-only projection of verified player equipment.
let cityChainOwner=null,cityChainPlayer=null,cityChainEpoch=0;
function syncCityActors(p,owner){
 const active=p?p.equipment.filter(e=>e.active):[];
 for(const a of actors.filter(a=>!a.vehicle)){a.el.remove();actors.splice(actors.indexOf(a),1);}
 selected=null;following=false;
 active.forEach(()=>addCitizen());
 cityChainOwner=owner;cityChainPlayer=p;
 paintChainHUD();
}
let hcWalletBalance=null;
let personalHC=null,personalSOL=null;
window.HC_MULTIPLAYER_PLAYER=()=>cityChainOwner===connected&&cityChainPlayer&&connected?{owner:connected,rarities:cityChainPlayer.equipment.filter(e=>e.active).map(e=>e.hacker)}:null;
function paintChainHUD(){
 const p=cityChainPlayer;
 $('hc').textContent=cityChainOwner===connected&&connected&&personalHC!==null?amount(personalHC):'—';
 $('usdi').textContent=cityChainOwner===connected?usdiDisplay(personalUSDI):'—';
 $('playerAvatar').hidden=!p?.equipment.some(e=>e.active);
 $('playerStatus').textContent=p?p.equipment.filter(e=>e.active).length+' CyberPunks · Devnet':'Conecte a carteira';
 $('hc').closest('.wallet').querySelector('small').textContent='HC NO JOGO · DEVNET';
 $('hc').title='Saldo principal do jogo.'+(p?.hc>0n?' HC antigo a recuperar na próxima coleta: '+amount(p.hc):'');
 $('solBalance').closest('.wallet').querySelector('small').textContent='SOL NA CARTEIRA · DEVNET';
 $('solBalance').title='SOL no jogo: '+(personalSOL===null?'—':dexFmt(personalSOL,2));
 $('usdi').closest('.wallet').querySelector('small').textContent='USDI NO JOGO · DEVNET';
}
const localRefresh=refresh;refresh=function(){localRefresh();paintChainHUD();};
syncCityActors(null,null);
let cityProgressStatus='Conecte a carteira.';
function cityProgressNotice(message){
 cityProgressStatus=message;
 const status=document.getElementById('chainStatus');
 if(status)status.textContent=message;
}
function renderCurrentMining(p,c){
 const el=document.getElementById('hcChainDetails');if(el&&p)showChainDetails(p,c);
}
let hcCitySyncInFlight=null;
 async function syncWalletCity(){
 const owner=connected;
 if(owner&&typeof window.HC_MULTIPLAYER_LOGIN_READY==='function'&&!window.HC_MULTIPLAYER_LOGIN_READY())return;
 if(hcCitySyncInFlight?.owner===owner)return hcCitySyncInFlight.task;
 const marker={owner,task:null};hcCitySyncInFlight=marker;
 marker.task=hcSyncWalletCityNow().finally(()=>{if(hcCitySyncInFlight===marker)hcCitySyncInFlight=null;});return marker.task;
}
async function hcSyncWalletCityNow(){
 const epoch=++cityChainEpoch,owner=connected;
 const current=()=>epoch===cityChainEpoch&&connected===owner&&walletProvider()?.publicKey?.toString()===owner;
 const shelf=document.getElementById('hcPendingBoxes');if(shelf&&shelf.dataset.owner!==(owner||''))void refreshBoxShelf();
 if(!owner||walletProvider()?.publicKey?.toString()!==owner){personalUSDI=null;personalHC=null;personalSOL=null;hcWalletBalance=null;if(cityChainOwner||cityChainPlayer)syncCityActors(null,null);cityProgressNotice('Conecte a carteira.');return;}
 if(cityChainOwner!==owner){personalUSDI=null;personalHC=null;personalSOL=null;hcWalletBalance=null;syncCityActors(null,owner);}
 cityProgressNotice('Atualizando seu progresso…');
 try{
  const c=await boxDeadline(context(),15000,'A Devnet demorou a responder.'),p=await boxDeadline(load(c),15000,'A consulta do jogador demorou.');
  if(!current())return;
  const before=JSON.stringify(cityChainPlayer?.equipment),after=JSON.stringify(p?.equipment);
  ccTeamProfiles={owner,slots:new Map(),state:'loading'};
  if(before!==after||cityChainOwner!==owner)syncCityActors(p,owner);else{cityChainPlayer=p;paintChainHUD();}
  cityProgressNotice(p?'Progresso atualizado · '+p.equipment.filter(e=>e.active).length+' CyberPunks equipados.':'Você ainda não possui cadastro.');
  void ccTeamReadProfiles(c,p,current);
  renderCurrentMining(p,c);const base=document.getElementById('hcBaseCycle');if(base&&!busy)base.innerHTML=baseCycleCards(p);
  // Balance lookups must never delay or erase the confirmed player state.
  const tasks=[
   [async()=>{const accounts=await c.r.getParsedTokenAccountsByOwner(c.owner,{mint:c.mint},'confirmed');return accounts.value.reduce((sum,a)=>sum+BigInt(a.account.data.parsed.info.tokenAmount.amount),0n);},v=>{hcWalletBalance=v;}],
   [async()=>dexInternal(c,0,{mint:c.mint,personal:dexP(c,enc('personal'),c.player.toBytes())}),v=>{personalHC=v;}],
   [async()=>dexInternal(c,1,await dexPool(c,1)),v=>{personalUSDI=v;}],
   [async()=>dexInternal(c,2,null),v=>{personalSOL=v;}]
  ];
  await Promise.allSettled(tasks.map(async ([read,write])=>{const value=await boxDeadline(read(),12000,'Consulta de saldo demorou.');if(current()){write(value);paintChainHUD();}}));
 }catch(err){if(current()){console.warn('Atualização do progresso:',err);cityProgressNotice('Não foi possível atualizar. '+(cityChainPlayer?'Seu último progresso confirmado foi preservado.':'A atualização será tentada novamente.'));paintChainHUD();}}
}

setInterval(()=>{if(!busy&&!document.hidden&&!body.querySelector('.dex-terminal'))syncWalletCity();},30000);
body.addEventListener('click',e=>{if(e.target.id==='disconnectWallet'){++cityChainEpoch;personalHC=null;personalUSDI=null;personalSOL=null;hcWalletBalance=null;syncCityActors(null,null);}if(e.target.id==='connectWallet')setTimeout(syncWalletCity,1500);});
const rarityNames=['Comum','Raro','Épico','Lendário','Mítico'];
const chainControls=()=>'<section class="hc-menu-card"><h3>Minha produção</h3><div class="actions"><button class="action harvest-button" data-chain="collect">COLETAR HC</button></div><small class="muted">Crédito no saldo principal do jogo. Taxa de 2% sobre a nova produção.</small></section><div class="actions"><button class="action" data-open="inventory">Equipamentos</button><button class="action" data-open="shop">Expandir base</button></div>';
const chainView=()=>{setTimeout(()=>{if(document.getElementById('hcChainDetails')&&connected&&!busy)void syncWalletCity();},0);return '<p>Produção com ativos de teste, sem valor real.</p><p id="chainStatus" role="status" aria-live="polite">Consultando progresso…</p><div id="hcChainDetails"></div>'+chainControls();};
data.chain[1]=chainView;
data.servers=['Mineração · Solana Devnet',chainView];
data.inventory=['Equipe · Solana Devnet',()=>'<p>Seus CyberPunks e notebooks.</p><div class="hc-section-head"><h3>Equipamentos individuais</h3><button class="action hc-quiet" data-inventory-load>↻ Atualizar</button></div><div id="hcInventoryItems" role="status">Carregando equipe…</div>'];
body.addEventListener('click',async e=>{
 const trigger=e.target.closest('[data-inventory-load]');if(!trigger||busy)return;
 const out=document.getElementById('hcInventoryItems');if(!out)return;
 const fixedSlot=out.hasAttribute('data-equip-slot')?Number(out.dataset.equipSlot):null;
 beginBusy("Consulta do inventário");out.textContent='Consultando Solana Devnet...';
 try{
 const c=await context(), discriminator=await disc('account:InventoryItem');
 const accounts=await c.r.getProgramAccounts(c.program,{commitment:'confirmed',filters:[{dataSize:43},{memcmp:{offset:8,bytes:c.owner.toBase58()}}]});
 if(connected!==c.owner.toBase58()||!out.isConnected)return;
 const items=accounts.filter(x=>equal(x.account.data.slice(0,8),discriminator)&&x.account.data[40]<2&&x.account.data[41]<5&&x.account.data[42]<2);
 const identities=await characterIdentities(c,items.filter(x=>x.account.data[40]===0).map(x=>x.pubkey));
 if(connected!==c.owner.toBase58()||!out.isConnected)return;
 for(const x of items){const profile=identities.get(x.pubkey.toBase58());if(profile&&profile.rarity!==x.account.data[41])throw Error('Raridade da identidade inconsistente.');}
 out.replaceChildren();
 if(!items.length&&fixedSlot===null){out.textContent='Nenhum equipamento individual adquirido. O equipamento inicial permanece no painel de mineração.';return;}
 if(fixedSlot===null)for(const [i,x] of items.entries()){const d=x.account.data,row=document.createElement('div');row.className='item';const name=document.createElement('span');const profile=identities.get(x.pubkey.toBase58());name.textContent=(profile?profile.name+' · '+profile.id:(d[40]===0?'CyberPunk legado':'Notebook')+' #'+(i+1))+' · '+rarityNames[d[41]];name.style.color=['#b7c8d6','#65b5ff','#c597ff','#ffcf76','#ff829b'][d[41]];const state=document.createElement('strong');state.textContent=d[42]?'Equipado':'Disponível';row.append(name,state);if(profile){const portrait=document.createElement('img');portrait.src=CCCharacterCatalog.sprite(profile.id,0);portrait.alt=profile.name;portrait.width=38;portrait.height=56;portrait.style.objectFit='contain';row.prepend(portrait);const attrs=document.createElement('small');attrs.textContent=characterCombatAttributes(profile).map(([label,value])=>label+' '+value).join(' · ');attrs.style.cssText='display:block;width:100%;color:#eaf7ff;font-weight:700;line-height:1.6';row.append(attrs);}row.title=x.pubkey.toBase58();out.appendChild(row);}
 const free=items.filter(x=>!x.account.data[42]);
 const h=free.filter(x=>x.account.data[40]===0),l=free.filter(x=>x.account.data[40]===1);
 const p=await load(c);if(!p||!out.isConnected)return;const upgraded=await laboratoryMode(c);if(!out.isConnected||connected!==c.owner.toString())return;
 const info=document.createElement('p');info.textContent=!upgraded?'16 posições disponíveis. Expansões ainda indisponíveis.':p.labs===null?'Ative o laboratório gratuito no menu Mineração para equipar.':(p.equipment.filter(e=>e.active).length+' ocupados / '+p.capacity+' slots liberados · '+p.labs+' expansões · +'+(2*p.labs)+'% produção');out.prepend(info);
 const slots=p.equipment.map((v,i)=>v.active&&(fixedSlot===null||fixedSlot===i)?i:-1).filter(i=>i>=0);
 const assignmentKeys=slots.map(i=>dexP(c,enc('assignment'),c.player.toBytes(),Uint8Array.of(i)));
 const assignments=assignmentKeys.length?await c.r.getMultipleAccountsInfo(assignmentKeys,'confirmed'):[];
 const assignmentDisc=await disc('account:EquipmentAssignment');
 for(let i=0;i<assignments.length;i++){const a=assignments[i];
 if(!a||(a.owner.equals(sys())&&a.data.length===0)){
  const slotId=slots[i],b=document.createElement('button');b.type='button';b.className='action';b.textContent='DESEQUIPAR CYBERPUNK · SLOT '+(slotId+1);
  const status=document.createElement('p');status.setAttribute('role','status');status.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere';
  b.onclick=async()=>{if(busy)return;beginBusy('Converter equipamento antigo');b.disabled=true;let submitted=null;
   try{
    const f=await context();if(!f.owner.equals(c.owner)||!f.config.equals(c.config))throw Error('Carteira alterada.');
    status.textContent='Verificando suporte à migração na Devnet…';
    if(!await laboratoryMode(f,'check_legacy_equipment_v1','CheckLegacyEquipmentV1'))throw Error('A conversão dos equipamentos antigos depende do próximo upgrade Devnet. Nenhuma transação enviada.');
    const current=await load(f),assignment=dexP(f,enc('assignment'),f.player.toBytes(),Uint8Array.of(slotId));
    const assigned=await f.r.getAccountInfo(assignment,'confirmed');
    if(!current?.equipment[slotId]?.active||(assigned&&(!assigned.owner.equals(sys())||assigned.data.length)))throw Error('Posição alterada. Atualize o inventário.');
    if(!confirm('Desequipar CyberPunk e notebook antigos do slot '+(slotId+1)+'? Seus itens serão registrados individualmente, preservando raridade, energia, desgaste e produção acumulada. Apenas aluguel das contas e taxas SOL Devnet.'))return;
    const extra=await laboratoryMetas(f,true);if(extra.length!==3)throw Error('Ciclo de mineração indisponível.');
    const nonce=crypto.getRandomValues(new Uint8Array(8)),slotSeed=Uint8Array.of(slotId);
    const item=kind=>dexP(f,enc('legacy-item'),f.player.toBytes(),slotSeed,nonce,Uint8Array.of(kind)),hk=item(0),lk=item(1);
    await send(f,'unequip_legacy_pair',[meta(f.owner,true,true),meta(f.config),meta(f.player,false,true),meta(assignment),...extra,meta(hk,false,true),meta(lk,false,true),meta(conditionKey(f,hk),false,true),meta(conditionKey(f,lk),false,true),meta(sys())],[slotId,...nonce],{progress:msg=>{status.textContent=msg;},submitted:sig=>{submitted=sig;}});
    await syncWalletCity();status.textContent='Equipamentos preservados no inventário. Slot '+(slotId+1)+' liberado.';if(out.isConnected){openPanel('inventory');toast('CyberPunk e notebook devolvidos ao inventário.');}
   }catch(err){status.textContent=String(err.message||err)+(submitted?'\nTransação enviada: '+submitted+'\nVerifique a confirmação antes de repetir.':'');}
   finally{busy=false;b.disabled=!!submitted;}
  };out.append(b,status);continue;
 }
 if(!a.owner.equals(c.program)||a.data.length!==72||!equal(a.data.slice(0,8),assignmentDisc)){out.append('Registro de atribuição inválido no slot '+(slots[i]+1)+'.');continue;}
 const slotId=slots[i],hk=pk(a.data.slice(8,40)),lk=pk(a.data.slice(40,72)),b=document.createElement('button');b.className='action';b.textContent='DESEQUIPAR CYBERPUNK · SLOT '+(slotId+1);
 b.onclick=async()=>{if(busy)return;beginBusy("Desequipar equipamentos");b.disabled=true;try{const f=await context();if(!f.owner.equals(c.owner)||!f.config.equals(c.config))throw Error('Carteira alterada.');
 if(!confirm('Desequipar CyberPunk e notebook? A produção acumulada será contabilizada.'))return;
 await dexTx(f,[await dexIx(f,'unequip_pair',[meta(f.owner,true,true),meta(f.config),meta(f.player,false,true),meta(hk,false,true),meta(lk,false,true),meta(assignmentKeys[i],false,true),...await itemConditionMetas(f,await laboratoryMetas(f,true),hk,lk,true)],[slotId])]);
 await syncWalletCity();out.textContent='Equipamentos liberados. Consulte novamente o inventário.';if(fixedSlot!==null){openPanel('inventory');toast('CyberPunk desequipado do slot '+(slotId+1)+'.');}
 }catch(e){out.textContent=e.message;}finally{busy=false;b.disabled=false;}};out.appendChild(b);}
 if(!out.isConnected||connected!==c.owner.toString())return;
 if(fixedSlot!==null&&p.equipment[fixedSlot]?.active)return;
 if(c.paused){out.append('Economia pausada. Não é possível equipar neste momento.');return;}
 if(upgraded&&p.labs===null){const activate=document.createElement('button');activate.className='action';activate.textContent='Ativar laboratório gratuito';activate.onclick=()=>openPanel('chain');out.append(activate);return;}
 const limit=upgraded?p.capacity:16;const freeSlots=p.equipment.map((x,i)=>i<limit&&!x.active&&(fixedSlot===null||fixedSlot===i)?i:-1).filter(i=>i>=0);let slot=freeSlots.includes(ccTeamFocus)?ccTeamFocus:(freeSlots[0]??-1);if(slot<0||p.equipment.filter(e=>e.active).length>=limit){out.append('Não há slots disponíveis. Expanda o laboratório.');return;}
 if(fixedSlot===null&&h.length&&l.length){
  const all=document.createElement('button');all.type='button';all.className='action';
  const available=Math.min(h.length,l.length,freeSlots.length),maximum=Math.min(available,3);
  const batchLabel=document.createElement('label');batchLabel.textContent='Pares por lote (até 3)';
  const atomicNote=document.createElement('small');atomicNote.textContent=hcWalletKind(walletProvider())==='brave'?'Brave: até a quantidade selecionada, limitada ao que cabe em uma única transação. Os demais pares ficam disponíveis para o próximo lote.':'Uma solicitação de assinatura por lote compatível.';
  const batchQuantity=document.createElement('select');batchQuantity.setAttribute('aria-label','Quantidade de pares para equipar');
  for(let n=1;n<=maximum;n++){const opt=document.createElement('option');opt.value=String(n);opt.textContent=String(n);batchQuantity.append(opt);}
  batchQuantity.value=String(maximum);
  const paintBatch=()=>{const n=Number(batchQuantity.value);all.textContent=n===available?'EQUIPAR TODOS ('+n+')':'EQUIPAR '+n+' PARES';};
  batchQuantity.onchange=paintBatch;paintBatch();batchLabel.append(batchQuantity);
  const bulkStatus=document.createElement('p');bulkStatus.setAttribute('role','status');bulkStatus.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere';
  all.onclick=async()=>{
   if(busy){bulkStatus.textContent=busyMessage();return;}beginBusy('Equipar todos');all.disabled=true;batchQuantity.disabled=true;let done=0,planned=0;const attempted=[],confirmed=new Set();bulkStatus.textContent='Consultando slots livres e itens disponíveis…';
   try{
    const f=await context();if(!f.owner.equals(c.owner)||!f.config.equals(c.config)||f.paused)throw Error('Carteira alterada ou economia pausada.');
    if(!(await f.r.getGenesisHash()).startsWith('EtWTRABZaYq6iMfeYKouRu166VU2xqa1'))throw Error('Somente Devnet.');
    const current=await load(f),mode=await laboratoryMode(f),cap=mode?current?.capacity:16;if(!current||!cap)throw Error('Laboratório indisponível.');
    const records=await f.r.getProgramAccounts(f.program,{commitment:'confirmed',filters:[{dataSize:43},{memcmp:{offset:8,bytes:f.owner.toBase58()}}]});
    const free=records.filter(x=>x.account.owner.equals(f.program)&&equal(x.account.data.slice(0,8),discriminator)&&x.account.data[42]===0&&x.account.data[40]<2&&x.account.data[41]<5);
    const rank=(a,b)=>b.account.data[41]-a.account.data[41]||a.pubkey.toBase58().localeCompare(b.pubkey.toBase58());
    const chars=free.filter(x=>x.account.data[40]===0).sort(rank),books=free.filter(x=>x.account.data[40]===1).sort(rank);
    const positions=current.equipment.map((x,i)=>i<cap&&!x.active?i:-1).filter(i=>i>=0);
    const requested=Number(batchQuantity.value);if(!Number.isInteger(requested)||requested<1||requested>3)throw Error('Escolha de 1 a 3 pares.');
    planned=Math.min(requested,chars.length,books.length,positions.length);
    if(!planned)throw Error('Nenhum par ou slot livre. Atualize o inventário.');
    const labMetas=mode?[meta(laboratoryKey(f),false,true)]:[];
    if(mode&&await cycleMode(f)){
     const state=await readMiningState(f);
     if(!state.bonuses||!state.cycle)throw Error('Ative primeiro os bônus e o ciclo de mineração no menu Mineração. Nenhuma equipagem enviada.');
     labMetas.push(meta(bonusKey(f)),meta(cycleKey(f),false,true));
    }
    const selected=Array.from({length:planned},(_,i)=>({hk:chars[i].pubkey,lk:books[i].pubkey,slotId:positions[i]}));
    const addresses=selected.flatMap(p=>[p.hk,p.lk]);
    const states=await boxDeadline(f.r.getMultipleAccountsInfo(addresses,'confirmed'),15000,'Não foi possível verificar os equipamentos.');
    for(let i=0;i<states.length;i++){const a=states[i];if(!a||!a.owner.equals(f.program)||a.data.length!==43||!equal(a.data.slice(0,8),discriminator)||!pk(a.data.slice(8,40)).equals(f.owner)||a.data[40]!==i%2||a.data[42]!==0)throw Error('Equipamento não está mais disponível. Atualize o inventário.');}
    const conditions=labMetas.length>=3?addresses.map(item=>conditionKey(f,item)):[];
    const conditionStates=conditions.length?await boxDeadline(f.r.getMultipleAccountsInfo(conditions,'confirmed'),15000,'Não foi possível verificar a condição dos itens.'):[];
    const plans=[];
    for(let i=0;i<selected.length;i++){
     if(connected!==f.owner.toString()||walletProvider()?.publicKey?.toString()!==f.owner.toString())throw Error('Carteira alterada.');
     const {hk,lk,slotId}=selected[i],ixs=[],extra=[...labMetas];
     // Include missing condition accounts in the same transaction as the pair.
     // No hidden initialization signature is requested.
     if(conditions.length)for(let k=0;k<2;k++){
      const index=i*2+k,address=conditions[index],item=addresses[index];
      if(!conditionStates[index])ixs.push(await dexIx(f,'initialize_item_condition',[meta(f.owner,true,true),meta(item),meta(address,false,true),meta(sys())]));
      extra.push(meta(address,false,false));
     }
     const assignment=dexP(f,enc('assignment'),f.player.toBytes(),Uint8Array.of(slotId));
     ixs.push(await dexIx(f,'equip_pair',[meta(f.owner,true,true),meta(f.config),meta(f.player,false,true),meta(hk,false,true),meta(lk,false,true),meta(assignment,false,true),meta(sys()),...extra],[slotId]));
     plans.push({slotId,ixs});
    }
    bulkStatus.textContent='Preparando '+planned+' pares para uma autorização na carteira. Nenhuma compra em HC ou USDI.';
    const update=msg=>{bulkStatus.textContent=msg;},record=(plan,sig)=>{done++;confirmed.add(sig);},sent=sig=>{attempted.push(sig);};
    if(hcWalletKind(walletProvider())==='brave')await hcEquipBraveAtomic(f,plans,update,record,sent);
    else await hcBuySignedBoxBatch(f,plans,update,record,sent,'equipar');
    bulkStatus.textContent=done+' pares equipados e confirmados!'+(planned>done?' '+(planned-done)+' pares do lote ainda disponíveis; clique novamente para equipar o próximo lote.':'')+' Atualize os equipamentos para ver os slots.';
   }catch(err){const unresolved=attempted.filter(sig=>!confirmed.has(sig));bulkStatus.textContent=done+'/'+planned+' pares confirmados. '+String(err.message||err)+(unresolved.length?'\nTransações a conferir: '+unresolved.join('\n'):'')+'\nAtualize o inventário antes de retomar.';}
   finally{busy=false;all.disabled=false;batchQuantity.disabled=false;void syncWalletCity();}
  };
  out.append(batchLabel,atomicNote,all,bulkStatus);
 }
 const hs=document.createElement('select'),ls=document.createElement('select');
 for(const [select,entries] of [[hs,h],[ls,l]])for(const x of entries){const opt=document.createElement('option');opt.value=x.pubkey.toBase58();const profile=identities.get(x.pubkey.toBase58());opt.textContent=(profile?profile.name+' · '+profile.id+' · ':'')+rarityNames[x.account.data[41]]+' · Item '+(items.indexOf(x)+1);select.appendChild(opt);}
 const position=document.createElement('select');position.setAttribute('aria-label','Posição da equipe');position.id='ccTeamEquipPosition';for(const i of freeSlots){const opt=document.createElement('option');opt.value=String(i);opt.textContent='Slot '+(i+1);position.append(opt);}position.value=String(slot);
 const button=document.createElement('button');button.type='button';button.className='action';button.textContent='EQUIPAR CYBERPUNK · SLOT '+(slot+1);position.onchange=()=>{slot=Number(position.value);button.textContent='EQUIPAR CYBERPUNK · SLOT '+(slot+1);};
 if(fixedSlot!==null)position.disabled=true;
 for(const [select,entries,label] of [[hs,h,'Nenhum CyberPunk disponível'],[ls,l,'Nenhum notebook disponível']]){if(!entries.length){const option=document.createElement('option');option.textContent=label;option.value='';select.append(option);select.disabled=true;}}
 button.disabled=!h.length||!l.length;
 const counts=document.createElement('p');counts.textContent='Disponíveis: '+h.length+' CyberPunk(s) · '+l.length+' notebook(s).';out.append(counts);
 for(const [label,control] of [['Posição',position],['CyberPunk',hs],['Notebook',ls]]){const row=document.createElement('label');row.style.cssText='display:grid;gap:5px;margin:10px 0;';row.append(label,control);out.append(row);}
 out.append(button);const equipStatus=document.createElement('p');equipStatus.setAttribute('role','status');equipStatus.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere';out.append(equipStatus);
 if(!h.length||!l.length){equipStatus.textContent='Para equipar, é necessário um CyberPunk e um notebook disponíveis. Adquira apenas o item que estiver faltando.';const buy=document.createElement('button');buy.type='button';buy.className='action';buy.textContent='Ver caixas';buy.onclick=()=>openPanel('market');out.append(buy);}
 button.onclick=async()=>{if(busy||!h.length||!l.length)return;beginBusy("Equipar equipamentos");let submitted=null;try{
 const chosenSlot=slot;position.disabled=true;button.disabled=true;hs.disabled=true;ls.disabled=true;equipStatus.textContent='Validando equipamentos e posição na Solana…';
 const fresh=await context();if(!fresh.owner.equals(c.owner)||!fresh.config.equals(c.config))throw Error('Carteira alterada.');
 const player=await load(fresh),nowUpgraded=await laboratoryMode(fresh);if(slot!==chosenSlot)throw Error('Posição alterada.');if(nowUpgraded!==upgraded)throw Error('Contrato atualizado. Consulte o inventário novamente.');const cap=nowUpgraded?player?.capacity:16;if(!player||!cap||slot>=cap||player.equipment.filter(e=>e.active).length>=cap||player.equipment[slot]?.active||fresh.paused)throw Error('Posição indisponível. Atualize o inventário.');
 const P=solanaWeb3.PublicKey;
 const [assignment]=P.findProgramAddressSync([enc('assignment'),fresh.player.toBytes(),Uint8Array.of(slot)],fresh.program);
 if(!confirm('Equipar na posição '+(slot+1)+'? Taxas de rede em SOL podem ser cobradas.'))return;
 await send(fresh,'equip_pair',[meta(fresh.owner,true,true),meta(fresh.config),meta(fresh.player,false,true),meta(new P(hs.value),false,true),meta(new P(ls.value),false,true),meta(assignment,false,true),meta(sys()),...await itemConditionMetas(fresh,await laboratoryMetas(fresh,true),new P(hs.value),new P(ls.value),false)],[chosenSlot],{progress:message=>{equipStatus.textContent=message;},submitted:sig=>{submitted=sig;}});
 await syncWalletCity();out.textContent='Equipamento confirmado no slot '+(chosenSlot+1)+'.';if(fixedSlot!==null){openPanel('inventory');toast('CyberPunk equipado no slot '+(chosenSlot+1)+'.');}else{const go=document.createElement('button');go.className='action';go.textContent='Ver mineração';go.onclick=()=>openPanel('chain');out.append(go);}
 }catch(err){equipStatus.textContent=String(err.message||err)+(submitted?'\nTransação enviada: '+submitted+'\nConsulte a confirmação antes de repetir.':'');}finally{busy=false;position.disabled=fixedSlot!==null;hs.disabled=false;ls.disabled=false;button.disabled=!!submitted;}};
 }catch(err){out.textContent=err.message;}finally{busy=false;}
});
data.referrals=['Afiliados · Solana Devnet',()=>'<section class="hc-menu-card"><div class="hc-section-head"><h3>Meu link de indicação</h3><button type="button" hidden aria-hidden="true" tabindex="-1" data-referral-link></button></div><p id="hcReferralLink" role="status">Carregando link…</p><h3>Quem me indicou</h3><div id="hcReferralStatus" role="status" style="color:#fff;overflow-wrap:anywhere">Consultando indicação…</div></section>'];
body.addEventListener('click',async e=>{
 if(!e.target.closest('[data-referral-link]'))return;
 const out=document.getElementById('hcReferralLink');if(!out)return;
 const address=connected;try{const c=await context();if(!await load(c))throw Error('Cadastre sua carteira primeiro.');if(!out.isConnected||connected!==c.owner.toBase58())return;
 const url=new URL('https://play.cyber-city.fun/');url.searchParams.set('ref',c.owner.toBase58());const a=document.createElement('a');a.href=url.href;a.textContent=url.href;a.style.overflowWrap='anywhere';const copy=document.createElement('button');copy.className='action';copy.textContent='Copiar link';copy.onclick=async()=>{try{await navigator.clipboard.writeText(url.href);copy.textContent='Link copiado';}catch{copy.textContent='Selecione e copie o link acima';}};out.replaceChildren(a,copy);
 }catch(err){if(out.isConnected&&connected===address)out.textContent=err.message;}
});
// Read the registered referrer automatically; no signing or transaction is needed.
let referralReadNode=null,referralReadOwner=null,referralReadVersion=0;
async function refreshMyReferrer(){
 const out=document.getElementById('hcReferralStatus');
 if(connected&&!window.HC_MULTIPLAYER_LOGIN_READY?.())return;
 if(!out){referralReadNode=null;referralReadOwner=null;++referralReadVersion;return;}
 const address=connected||null;
 if(out===referralReadNode&&address===referralReadOwner)return;
 referralReadNode=out;referralReadOwner=address;
 const version=++referralReadVersion;
 const current=()=>out.isConnected&&document.getElementById('hcReferralStatus')===out&&(connected||null)===address&&version===referralReadVersion;
 if(!address){out.textContent='Conecte sua carteira para visualizar seu indicador.';return;}
 out.textContent='Consultando indicação na Solana…';
 try{
  const c=await context(),P=solanaWeb3.PublicKey;
  if(!current()||c.owner.toBase58()!==address)return;
  const [link]=P.findProgramAddressSync([enc('referral'),c.config.toBytes(),c.owner.toBytes()],c.program);
  const existing=await boxDeadline(c.r.getAccountInfo(link,'confirmed'),15000,'A consulta da indicação demorou.');
  if(!current())return;
  if(existing){
   if(!existing.owner.equals(c.program)||existing.data.length!==72||!equal(existing.data.slice(0,8),await disc('account:Referral'))||!new P(existing.data.slice(8,40)).equals(c.owner))throw Error('Registro de indicação inválido.');
   if(!current())return;
   const ref=new P(existing.data.slice(40,72)).toBase58();
   out.textContent=ref;
   return;
  }
  const player=await boxDeadline(c.r.getAccountInfo(c.player,'confirmed'),15000,'A consulta do cadastro demorou.');
  if(!current())return;
  if(player&&(!player.owner.equals(c.program)||player.data.length!==180||!equal(player.data.slice(0,8),await disc('account:Player'))||!new P(player.data.slice(8,40)).equals(c.owner)||!new P(player.data.slice(40,72)).equals(c.config)))throw Error('Cadastro inválido.');
  if(current())out.textContent=player?'Você não possui indicador registrado.':'Sua carteira ainda não possui cadastro. O indicador é definido no cadastro pelo link de convite.';
 }catch(err){
  if(!current())return;
  out.textContent='Não foi possível consultar a indicação: '+String(err.message||err);
  const retry=document.createElement('button');retry.type='button';retry.className='action';retry.textContent='Tentar novamente';retry.onclick=()=>{if(current()){referralReadNode=null;void refreshMyReferrer();}};out.append(retry);
 }
}
new MutationObserver(()=>{void refreshMyReferrer();}).observe(body,{childList:true,subtree:true});
setInterval(()=>{if(document.getElementById('hcReferralStatus'))void refreshMyReferrer();},1000);
data.shop=['Loja · Equipamentos',()=>'<h3>Equipamentos e infraestrutura</h3><div class="item">Kit de ferramentas</div><button class="action" disabled>Comprar kit</button><div class="item">Servidor</div><button class="action" disabled>Comprar servidor</button><p>Compras diretas aguardam integração ao contrato. Nenhum pagamento será solicitado.</p><button class="action" data-open="inventory">Minha equipe</button>'];
const crateStyle=document.createElement('style');crateStyle.textContent='.hc-crate{transition:transform .22s ease,filter .22s ease;max-width:300px;margin:12px auto}.hc-crate:hover{transform:scale(1.05);filter:brightness(1.25)}@media(prefers-reduced-motion:reduce){.hc-crate{transition:none}.hc-crate:hover{transform:none}}';document.head.appendChild(crateStyle);

const dexP=(c,...seeds)=>solanaWeb3.PublicKey.findProgramAddressSync(seeds,c.program)[0];
const dexToken=()=>pk('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const dexRent=()=>pk('SysvarRent111111111111111111111111111111111');
const dexU64=n=>{if(n<0n||n>18446744073709551615n)throw Error('Quantidade inválida');const b=new Uint8Array(8);new DataView(b.buffer).setBigUint64(0,n,true);return [...b]};
const dexUnits=(s,d)=>{if(!/^\d+(\.\d+)?$/.test(s))throw Error('Quantidade inválida');const [a,b='']=s.split('.');if(b.length>d)throw Error('Precisão excessiva');const n=BigInt(a)*10n**BigInt(d)+BigInt(b.padEnd(d,'0'));if(n<=0n)throw Error('Quantidade inválida');return n};
const dexFmt=(n,k)=>k===2?(n/1000000000n)+'.'+(n%1000000000n).toString().padStart(9,'0'):amount(n);
const dexNames=['HC','USDI','SOL'];
const dexDisplay=(n,k)=>n===null?'—':k===1?usdiDisplay(n):dexFmt(n,k);
const dexAssets=()=>'<div class="dex-heading">SALDOS DA CARTEIRA E DO JOGO</div><div class="dex-assets">'+dexNames.map((n,k)=>'<div class="dex-asset">'+dexCoin(k)+'<div><strong>'+n+'</strong><small>No jogo: <b data-dex-internal="'+k+'">—</b></small><small>Na carteira: <b data-dex-external="'+k+'">—</b></small></div></div>').join('')+'</div>';
const dexPoolsView=()=>'<div class="dex-details" data-dex-pools><div><span>HC/SOL</span><strong data-dex-reserve="0">Consultando…</strong></div><div><span>USDI/SOL</span><strong data-dex-reserve="1">Consultando…</strong></div><div><span>Referência USDI</span><strong>US$ 1,00</strong></div><div><span>Oráculo SOL/USD</span><strong data-dex-oracle>Consultando…</strong></div></div><p class="dex-substatus" data-dex-snapshot role="status">Consultando blockchain…</p><button type="button" class="action hc-quiet" data-wallet-balances>↻ Atualizar</button>';
const dexMarketView=()=>'<div class="dex-details"><div><span>Cotação HC</span><strong data-dex-hc-price>Consultando…</strong></div><div><span>Referência USDI</span><strong>US$ 1,00</strong></div><div><span>Oráculo SOL/USD</span><strong data-dex-oracle>Consultando…</strong></div></div><p class="dex-substatus" data-dex-snapshot role="status">Consultando blockchain…</p><button type="button" class="action hc-quiet" data-wallet-balances>↻ Atualizar</button>';
const dexOptions='<option value="0">HC</option><option value="1">USDI</option><option value="2">SOL</option>';
const dexCoin=k=>'<span class="dex-coin coin-'+k+'">'+['HC','$','≋'][k]+'</span>';
const dexSelect=(id,k)=>'<select id="'+id+'" aria-label="'+(id==='hcDexFrom'?'Moeda de origem':'Moeda de destino')+'">'+dexNames.map((n,i)=>'<option value="'+i+'"'+(i===k?' selected':'')+'>'+n+'</option>').join('')+'</select>';
data.exchange=['Crypto Exchange',()=>`<section class="dex-terminal"><nav class="dex-tabs"><span class="dex-tab active">Conversão</span><button type="button" class="dex-tab" data-open="custody">Depósito / Saque</button>${isCreator()?'<button type="button" class="dex-tab" data-open="liquidity">Liquidez</button>':''}</nav>${dexAssets()}
<div class="dex-card"><div class="dex-card-head"><h3>Converter ativos</h3><span>CONVERSÃO</span></div><div class="dex-field"><label for="hcDexAmount">Você paga</label><div class="dex-row"><input id="hcDexAmount" inputmode="decimal" value="1" autocomplete="off"><div class="dex-select"><span id="dexFromCoin">${dexCoin(0)}</span>${dexSelect('hcDexFrom',0)}</div></div></div><div class="dex-flip-row"><button type="button" data-dex-flip class="dex-flip" aria-label="Inverter moedas">⇅</button></div><div class="dex-field"><label for="hcDexTo">Você recebe (estimativa)</label><div class="dex-row"><output id="dexQuoteValue">—</output><div class="dex-select"><span id="dexToCoin">${dexCoin(1)}</span>${dexSelect('hcDexTo',1)}</div></div></div><div class="dex-details"><div><span>Rota</span><strong id="dexRoute">HC → SOL → USDI</strong></div><div><span>Taxa por etapa</span><strong>2%</strong></div><div><span>Impacto no preço do HC</span><strong id="dexImpact">—</strong></div><div><label for="hcDexSlippage">Tolerância de preço por etapa</label><select id="hcDexSlippage"><option value="0">0%</option><option value="50" selected>0,5%</option><option value="100">1%</option><option value="200">2%</option><option value="500">5%</option></select></div><div><span>Mínimo a receber</span><strong id="dexMinimum">—</strong></div><div><span>Rede</span><strong>Solana Devnet</strong></div></div><div class="dex-actions"><button type="button" class="action dex-primary" data-dex-swap>Converter agora →</button></div><p id="hcDexStatus" class="dex-status" role="status" aria-live="polite">Calculando cotação automaticamente…</p></div>${dexMarketView()}<p class="dex-substatus">Conversões usam o saldo do jogo. USDI tem referência de US$ 1,00, sujeita à disponibilidade de preço e reservas. Sem garantia de resgate real.</p></section>`];
function dexRefreshUI(){const a=document.getElementById('hcDexFrom'),b=document.getElementById('hcDexTo');if(!a||!b)return;const from=Number(a.value),to=Number(b.value);document.getElementById('dexFromCoin').innerHTML=dexCoin(from);document.getElementById('dexToCoin').innerHTML=dexCoin(to);document.getElementById('dexRoute').textContent=from===to?'Escolha moedas diferentes':from===2||to===2?dexNames[from]+' → '+dexNames[to]:dexNames[from]+' → SOL → '+dexNames[to];document.getElementById('dexQuoteValue').textContent='—';scheduleDexQuote();}
let dexQuoteTimer,dexQuoteVersion=0;
function dexSlippage(){const bps=Number(document.getElementById('hcDexSlippage')?.value);if(![0,50,100,200,500].includes(bps))throw Error('Tolerância inválida');return BigInt(bps);}
function dexMin(n,bps){return (n*(10000n-bps)+9999n)/10000n;}
function dexImpactBps(reserveIn,input){const net=input-(input+49n)/50n;return (net*10000n+(reserveIn+net)-1n)/(reserveIn+net);}
function dexImpactText(bps){return (Number(bps)/100).toFixed(2).replace('.',',')+'%';}
function dexPaintQuote(value,to,impact,min){const q=document.getElementById('dexQuoteValue'),p=document.getElementById('dexImpact'),m=document.getElementById('dexMinimum');if(q)q.textContent=dexFmt(value,to);if(p){p.textContent=dexImpactText(impact)+(impact>500n?' · ALTO':'');p.style.color=impact>500n?'#ffb86b':'';}if(m)m.textContent=dexFmt(min,to)+' '+dexNames[to];}
async function dexCheckFunds(c,from,n){
 const pool=from===2?null:await dexPool(c,from);
 const balance=await dexInternal(c,from,pool);
 if(balance<n)throw Error('Saldo interno de '+dexNames[from]+' insuficiente. Disponível no jogo: '+dexFmt(balance,from)+' '+dexNames[from]+'. Deposite pela aba Depósito / Saque ou diminua o valor.');
}
async function dexPlan(c,from,to,n,bps){
 const legs=[],route=from===2?[[to,true]]:to===2?[[from,false]]:[[from,false],[to,true]];
 let value=n,floor=n,impact=0n;
 for(const [k,sell] of route){const p=await dexPool(c,k),[s,t]=await dexRes(c,p);
  // The second leg spends only the guaranteed first-leg minimum, never an optimistic output.
  const input=floor;let o;try{o=await dexLeg(c,k,sell,s,t,input);}catch(err){
 if(/Liquidez.*insuficiente/i.test(String(err.message)))throw Error('Liquidez insuficiente para esta quantidade de '+dexNames[sell?k:2]+'. Reduza o valor da conversão.');
 throw err;
 }
 const min=dexMin(o,bps);
  if(min<=0n)throw Error('Valor mínimo inválido');
  if(k===0)impact=dexImpactBps(sell?s:t,input);
  legs.push({k,sell,p,input,min});value=o;floor=min;
 }
 return {legs,value,minimum:floor,impact};
}
function dexQuoteMoved(sim){
 const err=sim?.value?.err?.InstructionError;
 return Array.isArray(err)&&err[1]?.Custom===6001&&(sim.value.logs||[]).some(l=>/AnchorError thrown in programs\/hc_store\/src\/lib\.rs:(?:308|336)\. Error Code: InvalidItem\b/.test(l));
}
function scheduleDexQuote(priceMoved=false){
 clearTimeout(dexQuoteTimer);const version=++dexQuoteVersion;
 const a=document.getElementById('hcDexFrom'),b=document.getElementById('hcDexTo'),input=document.getElementById('hcDexAmount'),out=document.getElementById('hcDexStatus'),quote=document.getElementById('dexQuoteValue'),button=body.querySelector('[data-dex-swap]');
 if(!a||!b||!input||!out||!quote||!button)return;
 const from=Number(a.value),to=Number(b.value),raw=input.value,account=connected,bps=dexSlippage();
 const current=()=>version===dexQuoteVersion&&out.isConnected&&connected===account&&a.value===String(from)&&b.value===String(to)&&input.value===raw&&dexSlippage()===bps;
 button.disabled=true;quote.textContent='—';document.getElementById('dexImpact').textContent='—';document.getElementById('dexMinimum').textContent='—';out.classList.toggle('dex-warning',priceMoved);
 let n;try{if(from===to)throw Error('Escolha moedas diferentes.');n=dexUnits(raw,from===2?9:6);}catch(err){out.textContent=err.message;return;}
 out.textContent=priceMoved?'A cotação mudou. Atualizando o preço…':'Calculando cotação…';
 dexQuoteTimer=setTimeout(async()=>{try{
 if(!current())return;const c=await context();if(!(await c.r.getGenesisHash()).startsWith('EtWTRABZaYq6iMfeYKouRu166VU2xqa1'))throw Error('Somente Devnet');
 const plan=await dexPlan(c,from,to,n,bps);
 if(!current())return;dexPaintQuote(plan.value,to,plan.impact,plan.minimum);out.classList.toggle('dex-warning',plan.impact>500n||priceMoved);out.textContent=c.paused?'Economia pausada.':plan.impact>500n?'Atenção: impacto alto no preço do HC (acima de 5%).':priceMoved?'A cotação mudou. A troca anterior não foi realizada. Confira o preço atualizado.':'Cotação estimada · recalculada antes da conversão.';button.disabled=c.paused||busy;
 }catch(err){if(current())out.textContent=priceMoved?'A cotação mudou e a atualização está indisponível. A troca anterior não foi realizada. Altere a quantidade para consultar novamente.':err.message;}},350);
}
body.addEventListener('input',e=>{if(['hcDexFrom','hcDexTo','hcDexAmount'].includes(e.target.id))dexRefreshUI();});
body.addEventListener('change',e=>{if(['hcDexFrom','hcDexTo','hcDexSlippage'].includes(e.target.id))dexRefreshUI();});
new MutationObserver(records=>{if(records.some(r=>Array.from(r.addedNodes).some(n=>n.nodeType===1&&(n.matches?.('.dex-terminal')||n.querySelector?.('#hcDexAmount'))))&&document.getElementById('hcDexAmount'))scheduleDexQuote();}).observe(body,{childList:true,subtree:true});
body.addEventListener('click',e=>{if(!e.target.closest('[data-dex-flip]')||busy)return;const a=document.getElementById('hcDexFrom'),b=document.getElementById('hcDexTo');[a.value,b.value]=[b.value,a.value];dexRefreshUI();});
data.crypto=data.exchange;
data.liquidity=['Liquidez · Devnet',()=>isCreator()?'<section class="dex-terminal"><nav class="dex-tabs"><button type="button" class="dex-tab" data-open="crypto">Conversão</button><span class="dex-tab active">Liquidez</span></nav>'+dexPoolsView()+dexAssets()+'<div class="dex-card"><h3>Administrar reservas</h3><label for="hcPoolCurrency">Pool</label><select id="hcPoolCurrency"><option value="0">HC/SOL</option><option value="1">USDI/SOL</option></select><button type="button" class="action" data-pool-init>Inicializar pool (economia pausada)</button><label for="hcPoolTokens">Quantidade de tokens</label><input id="hcPoolTokens" inputmode="decimal" placeholder="0"><label for="hcPoolSol">Quantidade de SOL</label><input id="hcPoolSol" inputmode="decimal" placeholder="0"><p class="dex-substatus">Abasteça ou retire um ou ambos os ativos. Deixe o outro campo vazio ou em zero. Para retirar, pause a economia. Não é necessário transferir ao saldo interno. HC/SOL segue AMM; USDI/SOL depende do oráculo e do contrato atualizado.</p><div class="dex-actions"><button type="button" class="action dex-primary" data-pool-fund>Abastecer liquidez</button><button type="button" class="action" data-pool-withdraw>Retirar liquidez (pausado)</button></div><p id="hcDexStatus" class="dex-status" role="status">Selecione o pool e a operação.</p></div></section>':'Acesso restrito.'];
async function dexPool(c,k){const usdi=dexP(c,enc('usdi'),c.config.toBytes());let mint=c.mint;if(k===1){const a=await c.r.getAccountInfo(usdi);if(!a||!a.owner.equals(c.program)||a.data.length!==40||!equal(a.data.slice(0,8),await disc('account:UsdiConfig')))throw Error('USDI não configurado');mint=pk(a.data.slice(8,40));}return {usdi,mint,token:dexP(c,enc('exchange'),c.config.toBytes(),Uint8Array.of(k)),sol:dexP(c,enc('exchange-sol-v2'),c.config.toBytes(),Uint8Array.of(k)),personal:dexP(c,enc(k===0?'personal':'personal-usdi'),c.player.toBytes())}}
async function dexInternal(c,k,p){
 const address=k===2?dexP(c,enc('personal-sol'),c.player.toBytes()):p.personal;
 const a=await c.r.getParsedAccountInfo(address,'confirmed');if(!a.value)return 0n;
 if(k===2){const v=a.value;if(!v.owner.equals(c.program)||!v.data?.length||v.data.length!==40||!equal(v.data.slice(0,8),await disc('account:PersonalSolWallet'))||!pk(v.data.slice(8,40)).equals(c.owner))throw Error('Cofre SOL inválido');return BigInt(v.lamports)-BigInt(await c.r.getMinimumBalanceForRentExemption(40));}
 const v=a.value,info=v.data?.parsed?.info;if(!v.owner.equals(dexToken())||info?.mint!==p.mint.toBase58()||info?.owner!==c.config.toBase58())throw Error('Cofre de token inválido');
 return BigInt(info.tokenAmount.amount);
}
async function dexExternal(c,k,p){
 if(k===2)return BigInt(await c.r.getBalance(c.owner,'confirmed'));
 const accounts=await c.r.getParsedTokenAccountsByOwner(c.owner,{mint:p.mint},'confirmed');
 return accounts.value.reduce((n,a)=>n+BigInt(a.account.data.parsed.info.tokenAmount.amount),0n);
}
let dexSnapshotVersion=0,dexSnapshotInFlight=false,dexSnapshotQueued=false;
async function refreshDexSnapshot(){
 const root=body.querySelector('.dex-terminal');if(!root||modal.hidden||document.hidden||!connected||!window.HC_MULTIPLAYER_LOGIN_READY?.())return;if(busy||dexSnapshotInFlight){dexSnapshotQueued=true;return;}dexSnapshotQueued=false;
 const owner=connected,version=++dexSnapshotVersion;dexSnapshotInFlight=true;
 const valid=()=>version===dexSnapshotVersion&&root.isConnected&&!modal.hidden&&owner===connected&&!busy;
 const write=(sel,value)=>{if(valid()){const el=root.querySelector(sel);if(el)el.textContent=value;}};
 try{
 const c=await context();
 const p=await Promise.allSettled([dexPool(c,0),dexPool(c,1)]),internals=[null,null,null],externals=[null,null,null];
 await Promise.all([0,1,2].map(async k=>{
 const pool=k===2?null:p[k].status==='fulfilled'?p[k].value:null;
 if(k!==2&&!pool){write('[data-dex-internal="'+k+'"]','—');write('[data-dex-external="'+k+'"]','—');write('[data-dex-reserve="'+k+'"]','Não configurado / indisponível');return;}
 const [internal,external,reserves]=await Promise.allSettled([dexInternal(c,k,pool),dexExternal(c,k,pool),k===2||!root.querySelector('[data-dex-reserve="'+k+'"]')?Promise.resolve(null):dexRes(c,pool)]);if(internal.status==='fulfilled')internals[k]=internal.value;if(external.status==='fulfilled')externals[k]=external.value;
 write('[data-dex-internal="'+k+'"]',internal.status==='fulfilled'?dexDisplay(internal.value,k):'Indisponível');
 write('[data-dex-external="'+k+'"]',external.status==='fulfilled'?dexDisplay(external.value,k):'Indisponível');
 if(k!==2&&root.querySelector('[data-dex-reserve="'+k+'"]'))write('[data-dex-reserve="'+k+'"]',reserves.status==='fulfilled'&&reserves.value?dexDisplay(reserves.value[1],k)+' '+dexNames[k]+' / '+dexDisplay(reserves.value[0],2)+' SOL':'Não inicializado / indisponível');
 }));
 if(valid()&&walletProvider()?.publicKey?.toString()===owner){if(cityChainOwner!==owner)syncCityActors(null,owner);personalHC=internals[0];personalUSDI=internals[1];personalSOL=internals[2];hcWalletBalance=externals[0];$('solBalance').textContent=externals[2]===null?'—':dexFmt(externals[2],2)+' SOL';paintChainHUD();}
 if(root.querySelector('[data-dex-hc-price]'))try{if(p[0].status!=='fulfilled')throw Error('HC indisponível');const [s,t]=await dexRes(c,p[0].value);if(s<=0n||t<=0n)throw Error('Sem liquidez');const scaled=s*1000000n*1000000000000n/(t*1000000000n);const sol=scaled/1000000000000n+'.'+(scaled%1000000000000n).toString().padStart(12,'0');write('[data-dex-hc-price]',scaled===0n?'Menor que 0,000000000001 SOL':'1 HC = '+sol+' SOL');}catch{write('[data-dex-hc-price]','Indisponível');}
 if(root.querySelector('[data-dex-oracle]'))try{const price=await dexSolUsd(c);write('[data-dex-oracle]','US$ '+usdiDisplay(price));}catch{write('[data-dex-oracle]','Indisponível · USDI bloqueado');}
 write('[data-dex-snapshot]','Última consulta: '+new Date().toLocaleTimeString('pt-BR')+' · Devnet');
 }catch(err){if(valid()){root.querySelectorAll('[data-dex-internal],[data-dex-external],[data-dex-reserve],[data-dex-oracle]').forEach(el=>el.textContent='Indisponível');}console.warn('Atualização da DEX:',err);write('[data-dex-snapshot]','Não foi possível atualizar os saldos e cotações.');}finally{dexSnapshotInFlight=false;if(!busy&&!modal.hidden&&(dexSnapshotQueued||root!==body.querySelector('.dex-terminal')))refreshDexSnapshot();}
}
new MutationObserver(records=>{if(records.some(r=>Array.from(r.addedNodes).some(n=>n.nodeType===1&&(n.matches?.('.dex-terminal')||n.querySelector?.('.dex-terminal')))))refreshDexSnapshot();}).observe(body,{childList:true,subtree:true});
setInterval(refreshDexSnapshot,45000);
body.addEventListener('click',e=>{if(e.target.closest('[data-wallet-balances]'))refreshDexSnapshot();});
async function dexRes(c,p){const [a,b]=await c.r.getMultipleAccountsInfo([p.sol,p.token]);if(!a||!b||!a.owner.equals(c.program)||!b.owner.equals(dexToken())||!equal(a.data.slice(0,8),await disc('account:PersonalSolWallet'))||!pk(b.data.slice(0,32)).equals(p.mint)||!pk(b.data.slice(32,64)).equals(c.config))throw Error('Pool não inicializada');return [BigInt(a.lamports)-BigInt(await c.r.getMinimumBalanceForRentExemption(a.data.length)),new DataView(b.data.buffer,b.data.byteOffset,b.data.byteLength).getBigUint64(64,true)]}
function dexOut(a,b,n){const net=n-(n+49n)/50n;if(a<=0n||b<=0n||net<=0n)throw Error('Liquidez insuficiente');const o=b*net/(a+net);if(o<=0n||o>=b)throw Error('Liquidez insuficiente');return o}
const dexSolUsdFeed=()=>pk('7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE');
async function dexSolUsd(c){
 const a=await c.r.getAccountInfo(dexSolUsdFeed(),'confirmed');
 if(!a||!a.owner.equals(pk('rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ')))throw Error('Oráculo SOL/USD indisponível na Devnet.');
 const d=a.data,hex=x=>Array.from(x,b=>b.toString(16).padStart(2,'0')).join('');
 if(d.length<101||hex(d.slice(0,8))!=='22f123639d7ef4cd'||d[40]!==1||hex(d.slice(41,73))!=='ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d')throw Error('Oráculo SOL/USD inválido.');
 const v=new DataView(d.buffer,d.byteOffset,d.byteLength),p=v.getBigInt64(73,true),conf=v.getBigUint64(81,true),expo=v.getInt32(89,true),time=v.getBigInt64(93,true),age=BigInt(Math.floor(Date.now()/1000))-time;
 if(age<0n||age>120n||p<=0n||conf*10000n>p*50n||expo< -12||expo>0)throw Error('Oráculo SOL/USD desatualizado ou impreciso. Conversão USDI indisponível.');
 const shift=expo+6,price=shift>=0?p*10n**BigInt(shift):p/10n**BigInt(-shift);
 if(price<=0n||price>18446744073709551615n)throw Error('Preço inválido.');
 return price;
}
async function dexLeg(c,k,sell,s,t,n){
 if(k===0)return dexOut(sell?s:t,sell?t:s,n);
 const price=await dexSolUsd(c),net=n-(n+49n)/50n,output=sell?net*price/1000000000n:net*1000000000n/price;
 if(net<=0n||output<=0n||output>(sell?t:s)||output>18446744073709551615n)throw Error('Liquidez USDI/SOL insuficiente.');
 return output;
}
async function dexTx(c,ixs,progress=()=>{}){
 const provider=walletProvider();hcWalletAssert(provider,c.owner);
 // Use a finalized hash across load-balanced Devnet RPC nodes and renew it after simulation.
 const fresh=async()=>boxDeadline(c.r.getLatestBlockhashAndContext('finalized'),15000,'Devnet indisponível ao consultar blockhash.');
 let {context:slot,value:latest}=await fresh();
 const tx=new solanaWeb3.Transaction({feePayer:c.owner,blockhash:latest.blockhash,lastValidBlockHeight:latest.lastValidBlockHeight});tx.add(...ixs);hcPrepareLegacy(tx,provider);
 attachMiningExperience(tx);
 let sim=await boxDeadline(c.r.simulateTransaction(tx),20000,'Não foi possível simular a transação.');
 if(sim.value.err==='BlockhashNotFound'){
  ({context:slot,value:latest}=await fresh());tx.recentBlockhash=latest.blockhash;tx.lastValidBlockHeight=latest.lastValidBlockHeight;
  sim=await boxDeadline(c.r.simulateTransaction(tx),20000,'Não foi possível simular a transação.');
 }
 if(sim.value.err){const error=Error('Simulação: '+JSON.stringify(sim.value.err)+' '+(sim.value.logs||[]).slice(-5).join(' '));error.dexQuoteMoved=dexQuoteMoved(sim);error.dexReserve=Array.isArray(sim.value.err?.InstructionError)&&sim.value.err.InstructionError[1]?.Custom===6008&&(sim.value.logs||[]).some(l=>/Instruction: Swap(?:Usdi|Sol)Internal\b/.test(l));throw error;}
 // No transaction has been sent yet: refreshing the unsigned message is safe.
 ({context:slot,value:latest}=await fresh());tx.recentBlockhash=latest.blockhash;tx.lastValidBlockHeight=latest.lastValidBlockHeight;
 progress('Confirme a compra na sua carteira.');
 const signed=await hcSignGameTx(tx,c.owner,provider,c.r);
 const valid=await boxDeadline(c.r.isBlockhashValid(latest.blockhash,{commitment:'confirmed',minContextSlot:slot.slot}),15000,'Não foi possível verificar o blockhash. Nenhuma transação enviada.');
 if(!valid.value)throw Error('Blockhash expirou durante a assinatura. Nenhuma transação enviada. Atualize os dados e tente novamente, assinando logo que a carteira abrir.');
 const raw=signed.serialize();
 const signature=loginSignatureId(signed);
 try{
  progress('Processando transação: '+signature+'…');
  const sent=await c.r.sendRawTransaction(raw,{preflightCommitment:'confirmed',minContextSlot:slot.slot,maxRetries:3});
  if(sent!==signature)throw Error('Assinatura de envio divergente.');
  const result=await c.r.confirmTransaction({...latest,signature},'confirmed');if(result.value.err)throw Error('Transação rejeitada: '+JSON.stringify(result.value.err));return signature;
 }catch(err){
  // Never resend an operation with a fresh signature after an ambiguous broadcast.
  let status;try{status=(await boxDeadline(c.r.getSignatureStatuses([signature],{searchTransactionHistory:true}),15000,'Consulta indisponível.')).value[0];}catch{}
  if(status?.err)throw Error('Transação rejeitada: '+JSON.stringify(status.err)+' | Assinatura: '+signature);
  if(status&&(status.confirmationStatus==='confirmed'||status.confirmationStatus==='finalized'))return signature;
  throw Error('Envio ou confirmação não verificados. Consulte a assinatura na Devnet antes de repetir: '+signature+' | '+String(err.message||err));
 }
}
const genesisSettlingInstructions=new Set(["initialize_laboratories","initialize_mining_cycle","set_base_rest","service_equipment","initialize_mining_bonuses","recover_vip_bonus","grant_equipment","claim_starter","equip_pair","unequip_legacy_pair","unequip_pair","harvest","claim_tokens","collect_hc","purchase_shop","purchase"]);
const genesisMissionKey=c=>dexP(c,enc('genesis-liquidity-v2'),c.config.toBytes());
const technologyKey=c=>dexP(c,enc('technology-v1'),c.player.toBytes());
const technologyMiningInstructions=new Set(['set_base_rest','service_equipment','recover_vip_bonus','grant_equipment','claim_starter','equip_pair','unequip_legacy_pair','unequip_pair','harvest','claim_tokens','collect_hc','purchase_shop','purchase','checkpoint_mining_experience']);
const technologyGenesisInstructions=new Set(['deposit_genesis_principal','withdraw_genesis_principal','withdraw_genesis_liquidity','withdraw_genesis_internal']);
async function dexIx(c,name,keys,args=[]){
 if(technologyMiningInstructions.has(name)||technologyGenesisInstructions.has(name)){
  const player=name==='grant_equipment'?keys[2].pubkey:c.player;
  const tech=dexP(c,enc('technology-v1'),player.toBytes());
  // Avoid adding unnecessary accounts for users who have not researched technology.
  if(await c.r.getAccountInfo(tech,'confirmed'))keys=[...keys,meta(tech)];
 }
 const genesisLast=genesisSettlingInstructions.has(name)||name==='checkpoint_mining_experience'||name==='reveal_technology';
 if(genesisLast)keys=[...keys,meta(genesisMissionKey(c))];
 const ix=new solanaWeb3.TransactionInstruction({programId:c.program,keys,data:Uint8Array.from([...await disc('global:'+name),...args])});
 if(technologyMiningInstructions.has(name)||technologyGenesisInstructions.has(name)||name==='reveal_technology'){
  const player=name==='grant_equipment'?keys[2].pubkey:c.player;
  const pairs=await miningExperiencePairs(c,player);
  if(pairs.length)experienceInstructions.set(ix,{pairs,genesisLast});
 }
 return ix;
}
body.addEventListener('click',async e=>{const btn=e.target.closest('[data-dex-refresh],[data-dex-swap],[data-pool-init],[data-pool-fund],[data-pool-withdraw]');if(!btn||busy)return;if(btn.hasAttribute('data-dex-swap')){clearTimeout(dexQuoteTimer);++dexQuoteVersion;}const out=document.getElementById('hcDexStatus');if(!out)return;let priceMoved=false;++dexSnapshotVersion;beginBusy("Operação DEX");btn.disabled=true;out.classList.remove('dex-warning');try{const c=await context();if(!(await c.r.getGenesisHash()).startsWith('EtWTRABZaYq6iMfeYKouRu166VU2xqa1'))throw Error('Somente Devnet');const m=meta,w=k=>m(k,false,true),owner=m(c.owner,true,true),config=m(c.config),player=m(c.player),token=m(dexToken()),system=m(sys()),rent=m(dexRent());
if(btn.hasAttribute('data-pool-init')||btn.hasAttribute('data-pool-fund')||btn.hasAttribute('data-pool-withdraw')){if(!isCreator())throw Error('Acesso restrito');const k=Number(document.getElementById('hcPoolCurrency').value),p=await dexPool(c,k);if(btn.hasAttribute('data-pool-init')){if(!c.paused)throw Error('Pause a economia primeiro');const ixs=[];if(!await c.r.getAccountInfo(p.token))ixs.push(await dexIx(c,'initialize_exchange',[owner,config,m(p.mint),m(p.usdi),w(p.token),token,system,rent],[k]));if(!await c.r.getAccountInfo(p.sol))ixs.push(await dexIx(c,'initialize_sol_pool',[owner,config,w(p.sol),system],[k]));if(ixs.length)await dexTx(c,ixs);}else if(btn.hasAttribute('data-pool-withdraw')){if(!c.paused)throw Error('Pause a economia primeiro');const optional=(raw,dec)=>{const v=raw.trim().replace(',','.');return !v||/^0+(?:\.0+)?$/.test(v)?0n:dexUnits(v,dec)};const n=optional(document.getElementById('hcPoolTokens').value,6),s=optional(document.getElementById('hcPoolSol').value,9);if(n===0n&&s===0n)throw Error('Informe pelo menos um valor positivo para retirar.');const [rs,rt]=await dexRes(c,p);if(n>rt||s>rs)throw Error('Reservas insuficientes');const ap=pk('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'),ata=solanaWeb3.PublicKey.findProgramAddressSync([c.owner.toBytes(),dexToken().toBytes(),p.mint.toBytes()],ap)[0];if(!confirm('Retirar '+dexFmt(n,k)+' '+dexNames[k]+' e '+dexFmt(s,2)+' SOL para a carteira administrativa?'))return;await dexTx(c,[new solanaWeb3.TransactionInstruction({programId:ap,keys:[owner,w(ata),m(c.owner),m(p.mint),system,token],data:Uint8Array.of(1)}),await dexIx(c,'withdraw_pool_liquidity',[owner,config,w(p.sol),m(p.mint),w(p.token),w(ata),token,...(k===1?[m(dexP(c,enc('genesis-liquidity-v2'),c.config.toBytes()))]:[])],[k,...dexU64(s),...dexU64(n)])]);}else{await dexRes(c,p);const optional=(raw,dec)=>!raw.trim()||/^0+(?:\.0+)?$/.test(raw.trim())?0n:dexUnits(raw.trim(),dec);const n=optional(document.getElementById('hcPoolTokens').value,6),s=optional(document.getElementById('hcPoolSol').value,9);if(n===0n&&s===0n)throw Error('Informe pelo menos um valor positivo.');const ata=solanaWeb3.PublicKey.findProgramAddressSync([c.owner.toBytes(),dexToken().toBytes(),p.mint.toBytes()],pk('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'))[0];if(!confirm('Doar liquidez de '+dexFmt(n,k)+' '+dexNames[k]+' e '+dexFmt(s,2)+' SOL? Retirada administrativa somente com economia pausada.'))return;await dexTx(c,[...(n>0n?[new solanaWeb3.TransactionInstruction({programId:dexToken(),keys:[w(ata),m(p.mint),w(p.token),owner],data:Uint8Array.from([12,...dexU64(n),6])})]:[]),...(s>0n?[solanaWeb3.SystemProgram.transfer({fromPubkey:c.owner,toPubkey:p.sol,lamports:s})]:[])]);}const [s,t]=await dexRes(c,p);out.textContent='Reservas: '+dexDisplay(t,k)+' '+dexNames[k]+' / '+dexDisplay(s,2)+' SOL';refreshDexSnapshot();return;}
const from=Number(document.getElementById('hcDexFrom').value),to=Number(document.getElementById('hcDexTo').value);if(from===to)throw Error('Escolha moedas diferentes');const raw=document.getElementById('hcDexAmount').value,n=dexUnits(raw,from===2?9:6),bps=dexSlippage(),wallet=dexP(c,enc('personal-sol'),c.player.toBytes()),ixs=[];await dexCheckFunds(c,from,n);const plan=await dexPlan(c,from,to,n,bps);
for(const {k,sell,p,input,min} of plan.legs){ixs.push(await dexIx(c,k===1?'swap_usdi_internal':'swap_sol_internal',[owner,config,player,w(wallet),w(p.sol),m(p.mint),w(p.personal),w(p.token),token,...(k===1?[m(dexSolUsdFeed())]:[])],[k,Number(sell),...dexU64(input),...dexU64(min)]));}
if(!out.isConnected||connected!==c.owner.toBase58()||document.getElementById('hcDexFrom').value!==String(from)||document.getElementById('hcDexTo').value!==String(to)||document.getElementById('hcDexAmount').value!==raw||dexSlippage()!==bps)throw Error('Cotação alterada; consulte novamente.');
dexPaintQuote(plan.value,to,plan.impact,plan.minimum);
out.classList.toggle('dex-warning',plan.impact>500n);out.textContent='Receber estimado: '+dexFmt(plan.value,to)+' '+dexNames[to]+' | mínimo: '+dexFmt(plan.minimum,to)+' '+dexNames[to]+' | impacto HC: '+dexImpactText(plan.impact)+(plan.impact>500n?' — ATENÇÃO: impacto acima de 5%.':'')+(plan.legs.length===2?' | eventual excedente da primeira etapa permanece em SOL interno.':'');if(btn.hasAttribute('data-dex-swap')){if(c.paused)throw Error('Economia pausada');if(!await load(c))throw Error('Cadastre seu jogador primeiro.');const init=[];if(!await c.r.getAccountInfo(wallet))init.push(await dexIx(c,'initialize_sol_wallet',[owner,config,player,w(wallet),system]));for(const k of new Set([from,to].filter(k=>k!==2))){const p=await dexPool(c,k);if(!await c.r.getAccountInfo(p.personal))init.push(await dexIx(c,k===0?'initialize_personal':'initialize_personal_usdi',[owner,config,player,...(k===1?[m(p.usdi)]:[]),m(p.mint),w(p.personal),token,system,rent]));}if(!confirm(out.textContent+(init.length?' — inclui criação dos cofres necessários e custos de rede.':'')))return;await dexCheckFunds(c,from,n);const sig=await dexTx(c,[...init,...ixs]);out.textContent='Conversão confirmada: '+sig;await syncWalletCity();refreshDexSnapshot();}
}catch(err){priceMoved=btn.hasAttribute('data-dex-swap')&&err.dexQuoteMoved===true;if(priceMoved){out.classList.add('dex-warning');out.textContent='A cotação mudou. A troca não foi realizada. Atualizando preço…';}else if(err.dexReserve&&btn.hasAttribute('data-dex-swap')){out.classList.add('dex-warning');out.textContent='Conversão não realizada: saldo interno ou liquidez insuficiente no momento da simulação (6008). Confira seu saldo no jogo, reduza a quantidade ou tente novamente com uma nova cotação. USDI mantém a referência fixa de US$ 1,00.';}else out.textContent=err.message;}finally{busy=false;btn.disabled=false;if(priceMoved&&out.isConnected)scheduleDexQuote(true);refreshDexSnapshot();}});

data.custody=['Carteira interna · Devnet',()=>'<section class="dex-terminal"><nav class="dex-tabs"><button type="button" class="dex-tab" data-open="crypto">Conversão</button><span class="dex-tab active">Depósito / Saque</span></nav>'+dexAssets()+'<div class="dex-card"><h3>Movimentar ativos</h3><p class="dex-substatus">Transfira entre sua carteira Solana e o saldo do jogo.</p><label for="hcCustCurrency">Moeda</label><select id="hcCustCurrency">'+dexOptions+'</select><label for="hcCustAmount">Quantidade</label><input id="hcCustAmount" inputmode="decimal" placeholder="0.00"><div class="dex-actions"><button type="button" class="action dex-primary" data-cust="deposit">Depositar ↓</button><button type="button" class="action" data-cust="withdraw">Sacar ↑ (2%)</button></div><p id="hcCustStatus" class="dex-status" role="status" aria-live="polite">Selecione a moeda e a operação.</p></div></section>'];
data.wallet=['Carteira · Solana Devnet',()=>'<section class="dex-terminal hc-wallet-live">'+dexAssets()+'<p class="dex-substatus">Saldo no jogo: disponível para compras e conversões. Saldo na carteira: fora do jogo.</p><div class="dex-actions"><button class="action" data-open="custody">Depositar / sacar</button><button class="action" data-open="crypto">Abrir exchange</button></div><button class="action hc-quiet" data-wallet-balances>↻ Atualizar</button><p data-dex-snapshot role="status">Consultando Devnet…</p></section>'];
body.addEventListener('click',async e=>{const btn=e.target.closest('[data-cust]');if(!btn||busy)return;const out=document.getElementById('hcCustStatus');if(!out)return;++dexSnapshotVersion;beginBusy("Depósito ou saque");btn.disabled=true;try{
const c=await context();if(!(await c.r.getGenesisHash()).startsWith('EtWTRABZaYq6iMfeYKouRu166VU2xqa1')||!await load(c))throw Error('Conta Devnet necessária');const k=Number(document.getElementById('hcCustCurrency').value),action=btn.dataset.cust,m=meta,w=x=>m(x,false,true),owner=m(c.owner,true,true),config=m(c.config),player=m(c.player),token=m(dexToken()),system=m(sys()),rent=m(dexRent()),ixs=[];
const p=k===2?null:await dexPool(c,k),vault=k===2?dexP(c,enc('personal-sol'),c.player.toBytes()):p.personal;
const info=await c.r.getAccountInfo(vault);if(action==='balance'){let n=0n;if(info)n=k===2?BigInt(info.lamports)-BigInt(await c.r.getMinimumBalanceForRentExemption(info.data.length)):BigInt((await c.r.getTokenAccountBalance(vault)).value.amount);out.textContent='Saldo interno disponível: '+dexDisplay(n,k)+' '+dexNames[k];return;}
if(c.paused)throw Error('Economia pausada');const n=dexUnits(document.getElementById('hcCustAmount').value,k===2?9:6);if(!confirm((action==='deposit'?'Depositar ':'Sacar ')+dexFmt(n,k)+' '+dexNames[k]+(action==='withdraw'?' (taxa de 2%)':'')))return;
if(!info){if(action==='withdraw')throw Error('Saldo inexistente');if(k===2)ixs.push(await dexIx(c,'initialize_sol_wallet',[owner,config,player,w(vault),system]));else ixs.push(await dexIx(c,k===0?'initialize_personal':'initialize_personal_usdi',[owner,config,player,...(k===1?[m(p.usdi)]:[]),m(p.mint),w(vault),token,system,rent]));}
if(k===2)ixs.push(await dexIx(c,action==='deposit'?'deposit_sol':'withdraw_sol',[owner,config,player,w(vault),w(c.treasury),system],dexU64(n)));else{const ataProgram=pk('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'),external=solanaWeb3.PublicKey.findProgramAddressSync([c.owner.toBytes(),dexToken().toBytes(),p.mint.toBytes()],ataProgram)[0],reserve=dexP(c,enc(k===0?'reserve':'reserve-usdi'),c.config.toBytes());if(action==='withdraw')ixs.push(new solanaWeb3.TransactionInstruction({programId:ataProgram,keys:[owner,w(external),m(c.owner),m(p.mint),system,token],data:Uint8Array.of(1)}));const keys=k===1?[owner,config,player,m(p.usdi),m(p.mint),w(external),w(vault),w(reserve),token]:action==='deposit'?[owner,config,player,m(p.mint),w(external),w(vault),token]:[owner,config,player,m(p.mint),w(vault),w(reserve),w(external),token];ixs.push(await dexIx(c,k===1?action+'_usdi':action==='deposit'?'deposit_hc':'withdraw_personal',keys,dexU64(n)));}
const sig=await dexTx(c,ixs);out.textContent='Confirmado: '+sig;await syncWalletCity();
}catch(err){out.textContent=err.message;}finally{busy=false;btn.disabled=false;refreshDexSnapshot();}});
function hcBoxBatchKinds(kind,quantity){
 if(![0,1].includes(kind)||!Number.isInteger(quantity)||quantity<1||quantity>10)throw Error('Escolha de 1 a 10 caixas do mesmo tipo.');
 return Array.from({length:quantity},()=>kind);
}
function hcBoxBatchControls(kind){
 const options=Array.from({length:10},(_,i)=>'<option value="'+(i+1)+'"'+(i===0?' selected':'')+'>'+(i+1)+'</option>').join('');
 const name=kind===0?'CyberPunk':'Notebook';
 return '<div class="hc-box-batch" data-box-batch-panel="'+kind+'"><label for="hcBatchQty'+kind+'">Quantidade de caixas '+name+' (1–10)</label><select id="hcBatchQty'+kind+'" data-box-quantity="'+kind+'">'+options+'</select><p data-box-total role="status">1 caixa · 25.000 HC ou 2,5 USDI</p><div class="actions"><button type="button" class="action" data-box-batch="0" data-box-kind="'+kind+'">COMPRAR COM HC</button><button type="button" class="action" data-box-batch="1" data-box-kind="'+kind+'">COMPRAR COM USDI</button></div><small>Uma solicitação de assinatura por lote compatível. Abra suas compras em Minhas caixas. Custos de rede e ORAO em SOL Devnet são adicionais.</small></div>';
}
body.addEventListener('change',e=>{
 const select=e.target.closest('[data-box-quantity]');if(!select)return;
 const total=select.closest('[data-box-batch-panel]')?.querySelector('[data-box-total]'),quantity=Number(select.value);
 if(total&&Number.isInteger(quantity)&&quantity>=1&&quantity<=10)total.textContent=quantity+(quantity===1?' caixa · ':' caixas · ')+(quantity*25000).toLocaleString('pt-BR')+' HC ou '+(quantity*2.5).toLocaleString('pt-BR')+' USDI';
});
data.market=['Caixas · Solana Devnet',()=>{setTimeout(refreshBoxShelf,0);return '<div class="hc-box-grid">'+[['CyberPunk','caixa-hacker'],['Notebook','caixa-notebook']].map(([name,asset],i)=>'<article class="hc-menu-card hc-box-card"><div class="hc-crate"><img class="hc-crate-art" src="assets/'+asset+'.webp?v=1" alt="Caixa '+name+'" width="900" height="900" decoding="async"></div><h3>Caixa '+name+'</h3>'+hcBoxBatchControls(i)+'</article>').join('')+'</div>'+'<p class="muted">Preço inclui 2%. Custos adicionais de sorteio e rede em SOL. Compra com saldo do jogo.</p><section class="hc-menu-card"><h3>Minhas caixas</h3><div id="hcPendingBoxes" role="status">Carregando caixas…</div></section><section class="hc-menu-card"><h3>Chances de raridade</h3><div class="hc-rarity-strip">'+[['Comum',55,'#b7c8d6'],['Raro',28,'#65b5ff'],['Épico',12,'#c597ff'],['Lendário',4,'#ffcf76'],['Mítico',1,'#ff829b']].map(([n,p,c])=>'<div style="--rarity:'+c+'"><strong>'+p+'%</strong><small>'+n+'</small></div>').join('')+'</div></section><details class="hc-menu-card hc-menu-details"><summary>Como abrir uma caixa</summary><p>Compre até 10 caixas do mesmo tipo por lote. Em Minhas caixas, abra individualmente ou em lotes de até 10 caixas do mesmo tipo. Autorize a entrega na carteira quando os sorteios terminarem. Se interromper, retome as caixas já compradas sem pagar novamente o preço da compra.</p><small>Sorteio verificável por ORAO na Devnet.</small></details>'}];
const notebookSeconds=i=>[168,336,504,720,1080][i]*3600;
function miningProjection(p,now=Math.floor(Date.now()/1000)){
 const elapsed=Math.max(0,now-Number(p.last)),window=Math.min(28800,elapsed);
 const b=p.bonuses,permanent=200*(p.labs??0)+(b?[500,1500,250,750,300,100].reduce((n,x,i)=>n+(p.premium[i]?x:0),0)+(b.tools?50:0)+(b.server?100:0)+(b.genesisBps||0)+(b.technologyBps||0):0);
 const vip=b?Math.min(3000,b.vipBps):0,vipWindow=b?Math.max(0,Math.min(window,Number(b.vipUntil-p.last))):0;
 const rewardStart=Number(b?.rewardStart||0),rewardEnd=rewardStart+2592000,rewardActive=rewardStart>0&&now>=rewardStart&&now<rewardEnd;
 let numerator=p.remainder,rate=0n;const slots=[];
 p.equipment.forEach((e,i)=>{if(!e.active)return;const state=p.cycle?.[i],base=BigInt([5,8,12,20,30][e.laptop])*BigInt([100,105,110,120,130][e.hacker])*10000n;
 let seconds=window,energy=state?.energy,wear=state?.wear;
 if(state){if(state.resting){seconds=0;energy=Math.min(28800,energy+elapsed*2);}else{seconds=Math.min(window,energy,wear);energy-=seconds;wear-=seconds;}}
 const v=Math.min(seconds,vipWindow),normal=base*BigInt(10000+permanent)/10000n,boost=base*BigInt(10000+permanent+vip)/10000n;
 const rewardSeconds=rewardStart>0?Math.max(0,Math.min(Number(p.last)+seconds,rewardEnd)-Math.max(Number(p.last),rewardStart)):0;
 numerator+=normal*BigInt(seconds-v)+boost*BigInt(v)+base/10n*BigInt(rewardSeconds);
 const running=!state||(!state.resting&&energy>0&&wear>0);if(running)rate+=(b&&Number(b.vipUntil)>now?boost:normal)+(rewardActive?base/10n:0n);
 slots.push({...e,i,energy,wear,resting:state?.resting,running});
 });
 return {slots,rate,pending:p.pending+numerator/3600n,bonus:permanent+(b&&Number(b.vipUntil)>now?vip:0)+(rewardActive?1000:0)};
}
function showChainDetails(p,c){
 const el=document.getElementById('hcChainDetails');if(!el||!p)return;const v=miningProjection(p);
 el.innerHTML='<div class="stats"><div class="stat"><small>Produção HC/h</small><b id="hcCurrentRate">'+amount(v.rate)+'</b></div>'+(p.hc>0n?'<div class="stat"><small>HC antigo a recuperar</small><b>'+amount(p.hc)+'</b></div>':'')+'<div class="stat"><small>Estimativa pendente</small><b id="hcChainEstimate">—</b></div></div><p>'+(c.paused?'Economia pausada':'Economia ativa')+' · '+v.slots.length+' / '+(p.capacity??16)+' slots · Bônus +'+v.bonus/100+'%</p>'+v.slots.map(e=>'<div class="item">Slot '+(e.i+1)+' · CyberPunk '+rarityNames[e.hacker]+' · Notebook '+rarityNames[e.laptop]+' · '+(e.running?'Minerando':e.resting?'Na BASE':'Parado')+'</div>').join('')+'<button class="action" data-open="properties">Energia e manutenção na BASE</button>';
 el.querySelector('[data-open="properties"]').onclick=()=>openPanel('properties');const estimate=el.querySelector('#hcChainEstimate'),rate=el.querySelector('#hcCurrentRate');const tick=()=>{if(!estimate?.isConnected)return;const v=miningProjection(p);estimate.textContent=amount(v.pending)+' HC';rate.textContent=amount(v.rate);setTimeout(tick,1000);};tick();
}
const hcConsumables=[
 {name:'Energético CyberPunk',image:'energetico',energy:25,price:'102',tone:'cyan'},
 {name:'Cyber Coffee',image:'coffee',energy:50,price:'183,6',tone:'violet'},
 {name:'NeuroCharge',image:'neuro',energy:100,price:'306',tone:'blue'}
];
function hcConsumableCards(slot,energy){
 return '<div class="hc-consumable-grid" aria-label="Consumíveis de energia">'+hcConsumables.map((item,i)=>'<button type="button" class="action hc-consumable hc-consumable--'+item.tone+'" data-service="'+slot+':'+i+'" '+(energy>=100?'disabled title="Energia já está completa"':'')+' aria-label="Usar '+item.name+', recuperar até '+item.energy+'% de energia por '+item.price+' HC"><img src="assets/consumiveis/'+item.image+'.webp" width="112" height="112" alt="" loading="lazy" decoding="async"><span class="hc-consumable-name">'+item.name+'</span><span class="hc-consumable-energy">+'+item.energy+'% energia</span><strong class="hc-consumable-price">'+item.price+' HC</strong><span class="hc-consumable-cta">'+(energy>=100?'Energia cheia':'Comprar e usar')+'</span></button>').join('')+'</div><small class="hc-consumable-note">Uso imediato no CyberPunk selecionado. Preços incluem taxa de 2%.</small>';
}
function baseCycleCards(p){
 if(!p)return '<p>Consultando seus CyberPunks…</p>';
 const v=miningProjection(p);
 return '<h3>CyberPunks ativos</h3><p>'+v.slots.length+' de '+(p.capacity??16)+' posições ocupadas · Bônus +'+v.bonus/100+'%</p>'+(!p.cycle?'<button class="action" data-chain="laboratories">Ativar / recuperar laboratórios e energia</button><p>Energia disponível após upgrade e ativação.</p>':'<div class="actions"><button class="action" data-base-rest="255:1">Descansar todos na BASE</button><button class="action" data-base-rest="255:0">Retomar mineração</button></div>')+v.slots.map((e,i)=>{const energy=Math.floor((e.energy??28800)*100/28800),wear=Math.floor((e.wear??notebookSeconds(e.laptop))*100/notebookSeconds(e.laptop)),service=[100,200,350,600,1000][e.laptop]*(p.bonuses?.tools ? 0.8 : 1)*1.02;
 return '<article class="item" style="display:block"><strong>CyberPunk '+(e.i+1)+' · '+rarityNames[e.hacker]+'</strong><p>Notebook '+rarityNames[e.laptop]+' · '+(e.resting?'Descansando na BASE':e.running?'Minerando':'Parado')+'</p>'+(p.cycle?'<label>Energia '+energy+'%</label><progress max="100" value="'+energy+'" style="width:100%;accent-color:#39dbad"></progress><label>Durabilidade '+wear+'%</label><progress max="100" value="'+wear+'" style="width:100%;accent-color:#a78bfa"></progress><div class="actions"><button class="action" data-base-rest="'+e.i+':'+(e.resting?0:1)+'">'+(e.resting?'Voltar a minerar':'Descansar na BASE')+'</button></div><h4 class="hc-consumable-heading">Recarregar energia</h4>'+hcConsumableCards(e.i,energy)+'<div class="actions"><button class="action" data-service="'+e.i+':3">Manutenção · '+service.toLocaleString('pt-BR',{maximumFractionDigits:2})+' HC</button></div>':'')+'<button class="action" data-action="select:'+i+'">Selecionar</button></article>';}).join('');
}
data.properties=['Base · Meus CyberPunks',()=>{const p=cityChainOwner===connected?cityChainPlayer:null;return '<div id="hcBaseCycle">'+baseCycleCards(p)+'</div><p id="hcBaseStatus" role="status"></p><div class="actions"><button class="action" data-open="inventory">Gerenciar equipamentos</button><button class="action" data-open="servers">Mineração</button></div>';}];
body.addEventListener('click',async e=>{
 const btn=e.target.closest('[data-base-rest],[data-service]');if(!btn||busy)return;
 const out=document.getElementById('hcBaseStatus'),owner=connected;beginBusy("Energia e manutenção");btn.disabled=true;
 const say=m=>{if(out?.isConnected&&owner===connected)out.textContent=m;};
 try{const c=await context(),p=await load(c);if(!p?.cycle||!await cycleMode(c))throw Error('Ative o ciclo após upgrade.');
 const keys=[meta(c.owner,true),meta(c.config),meta(c.player,false,true),meta(laboratoryKey(c)),meta(bonusKey(c)),meta(cycleKey(c),false,true)];
 const [slot,action]=(btn.dataset.baseRest??btn.dataset.service).split(':').map(Number);
 if(btn.hasAttribute('data-base-rest')){
 if(!confirm(action?'Enviar CyberPunks para descanso gratuito na BASE? A mineração será interrompida.':'Voltar a minerar com a energia disponível?'))return;
 say('Aguardando assinatura…');await send(c,'set_base_rest',keys,[slot,action]);
 }else{
 const e=p.equipment[slot];if(!e?.active)throw Error('Slot não equipado.');
 const price=(action===3?[100,200,350,600,1000][e.laptop]*(p.bonuses.tools ? 0.8 : 1):[100,180,300][action])*1.02;
 if(!confirm('Consumir serviço por '+price.toLocaleString('pt-BR',{maximumFractionDigits:2})+' HC do saldo interno, incluindo 2%?'))return;
 say('Aguardando assinatura…');await send(c,'service_equipment',[...keys,meta(c.mint),meta(dexP(c,enc('personal'),c.player.toBytes()),false,true),meta(dexP(c,enc('reserve'),c.config.toBytes()),false,true),meta(dexToken())],[slot,action]);
 }
 await syncWalletCity();if(connected===owner&&document.getElementById('hcBaseCycle')){document.getElementById('hcBaseCycle').innerHTML=baseCycleCards(cityChainPlayer);say('Confirmado na blockchain.');}
 }catch(err){say(String(err.message||err));}finally{busy=false;btn.disabled=false;}
});
data.profile=['Perfil do CyberPunk',()=>data.properties[1]()];
data.team=['Afiliados · Solana Devnet',()=>'<div class="hc-menu-card hc-team-intro"><small>PROGRAMA DE INDICAÇÕES</small><strong>10%</strong><p>Comissão sobre caixas elegíveis.</p></div>' + data.referrals[1]() + '<section class="hc-menu-card"><div class="hc-section-head"><h3>Minha rede de indicações</h3><button class="action hc-quiet" data-team-refresh>↻ Atualizar</button></div><div id="hcTeamList" role="status">Carregando afiliados…</div></section><details class="hc-menu-card hc-menu-details"><summary>Histórico de comissões</summary><p class="muted">Histórico recente; pode não incluir todos os pagamentos.</p><button class="action" data-commission-load>↻ Atualizar pagamentos</button><div id="hcCommissionHistory" role="status"></div></details>'];
body.addEventListener('click',async e=>{const btn=e.target.closest('[data-team-refresh]');if(!btn)return;const out=document.getElementById('hcTeamList');if(!out)return;btn.disabled=true;out.textContent='Consultando Devnet...';try{const c=await context();const rows=await c.r.getProgramAccounts(c.program,{commitment:'confirmed',filters:[{dataSize:72},{memcmp:{offset:40,bytes:c.owner.toBase58()}}]});const disc=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('account:Referral'))).slice(0,8);const owners=[];for(const row of rows){const d=new Uint8Array(row.account.data);if(!disc.every((v,i)=>d[i]===v))continue;const owner=new c.owner.constructor(d.slice(8,40));const [expected]=c.owner.constructor.findProgramAddressSync([new TextEncoder().encode('referral'),c.config.toBytes(),owner.toBytes()],c.program);if(expected.equals(row.pubkey))owners.push(owner.toBase58());}if(!out.isConnected||connected!==c.owner.toBase58())return;out.replaceChildren();const total=document.createElement('p');total.textContent='Indicados registrados: '+owners.length;out.append(total);for(const address of owners.sort()){const line=document.createElement('div');line.className='item';line.style.overflowWrap='anywhere';line.textContent=address;out.append(line);}}catch(err){out.textContent='Não foi possível consultar os afiliados: '+String(err.message||err);}finally{btn.disabled=false;}});



const oldWallet=data.wallet[1];data.wallet[1]=()=>`<div class="actions"><button class="action" data-open="chain">Progresso Solana / Mineração</button>${isCreator()?'<button class="action" data-open="admin">Painel administrativo</button>':''}</div>`+oldWallet();
body.addEventListener('click',async e=>{
 if(!e.target.closest('[data-hc-faucet]')||busy)return;beginBusy("Distribuição HC de teste");const out=document.getElementById('hcFaucetStatus');
 try{if(!isCreator())throw Error('Acesso restrito.');const c=await context();if(!c.owner.equals(c.admin)||!c.mint.equals(pk('J2Uh2yB9FYjbAH9rCqC14sgRUvuiBtBnP4G6ZiCYPSua')))throw Error('Somente o mint de teste autorizado.');
 const genesis=await c.r.getGenesisHash();if(!genesis.startsWith('EtWTRABZaYq6iMfeYKouRu166VU2xqa1'))throw Error('Rede não é Devnet.');
 const destOwner=pk(document.getElementById('hcFaucetDest').value.trim()),n=Number(document.getElementById('hcFaucetAmount').value);if(destOwner.equals(c.owner)||!solanaWeb3.PublicKey.isOnCurve(destOwner.toBytes()))throw Error('Informe outra carteira de teste válida.');if(!Number.isSafeInteger(n)||n<1||n>1000000)throw Error('Quantidade entre 1 e 1.000.000 HC.');
 const P=solanaWeb3.PublicKey,token=pk('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'),ata=pk('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
 const account=o=>P.findProgramAddressSync([o.toBytes(),token.toBytes(),c.mint.toBytes()],ata)[0],source=account(c.owner),dest=account(destOwner),units=BigInt(n)*1000000n;
 const bal=await c.r.getTokenAccountBalance(source);if(BigInt(bal.value.amount)<units)throw Error('Estoque HC insuficiente.');
 if(!confirm('Enviar '+n+' HC Devnet para '+destOwner.toBase58()+'? A carteira administradora paga a taxa de rede.')){out.textContent='Cancelado.';return;}
 const provider=walletProvider();if(provider?.publicKey?.toString()!==c.owner.toString())throw Error('Carteira mudou.');
 const latest=await c.r.getLatestBlockhash('finalized'),tx=new solanaWeb3.Transaction({feePayer:c.owner,blockhash:latest.blockhash,lastValidBlockHeight:latest.lastValidBlockHeight});
 tx.add(new solanaWeb3.TransactionInstruction({programId:ata,keys:[meta(c.owner,true,true),meta(dest,false,true),meta(destOwner),meta(c.mint),meta(sys()),meta(token)],data:Uint8Array.of(1)}));
 const data=new Uint8Array(10);data[0]=12;new DataView(data.buffer).setBigUint64(1,units,true);data[9]=6;
 tx.add(new solanaWeb3.TransactionInstruction({programId:token,keys:[meta(source,false,true),meta(c.mint),meta(dest,false,true),meta(c.owner,true)],data}));
 out.textContent='Aguardando assinatura...';hcPrepareLegacy(tx,provider);const signed=await hcSignGameTx(tx,c.owner,provider,c.r);
 const signature=await c.r.sendRawTransaction(signed.serialize());out.textContent='Confirmando: '+signature;const result=await c.r.confirmTransaction({...latest,signature},'confirmed');if(result.value.err)throw Error('Transferência rejeitada: '+signature);out.textContent='HC enviados: '+n+' · '+signature;
 }catch(err){out.textContent=String(err.message||err);}finally{busy=false;}
});
async function collectHC(c){
 const m=meta,w=x=>m(x,false,true),owner=m(c.owner,true,true),config=m(c.config),player=m(c.player),token=m(dexToken());
 if(c.mint.equals(sys()))throw Error('Mint não registrado.');
 const personal=dexP(c,enc('personal'),c.player.toBytes()),reserve=dexP(c,enc('reserve'),c.config.toBytes());
 const labKeys=await laboratoryMetas(c);
 if(labKeys.length!==3)throw Error('Ative os laboratórios e o ciclo de mineração antes de coletar.');
 const ixs=[];
 if(!await c.r.getAccountInfo(personal,'confirmed'))ixs.push(await dexIx(c,'initialize_personal',[owner,config,player,m(c.mint),w(personal),token,m(sys()),m(dexRent())]));
 ixs.push(await dexIx(c,'collect_hc',[owner,config,w(c.player),m(c.mint),w(reserve),w(personal),token,...labKeys]));
 const sig=await dexTx(c,ixs);
 toast('Coleta confirmada: '+sig);
 await syncWalletCity();
 return sig;
}
async function claimHC(c){
 if(c.mint.equals(sys()))throw Error('Mint não registrado.');
 const token=pk('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'),ata=pk('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
 const [vault]=solanaWeb3.PublicKey.findProgramAddressSync([enc('reserve'),c.config.toBytes()],c.program);
 const [dest]=solanaWeb3.PublicKey.findProgramAddressSync([c.owner.toBytes(),token.toBytes(),c.mint.toBytes()],ata);
 if(!confirm('Sacar todo HC disponível na Devnet? Taxa de saque de 2%, mais taxa de colheita sobre pendências e custos de rede.'))return;
 const labKeys=await laboratoryMetas(c);
 const provider=walletProvider();if(provider?.publicKey?.toString()!==c.owner.toString())throw Error('Carteira mudou.');
 const createAta=new solanaWeb3.TransactionInstruction({programId:ata,keys:[meta(c.owner,true,true),meta(dest,false,true),meta(c.owner),meta(c.mint),meta(sys()),meta(token)],data:Uint8Array.of(1)});
 const claim=await dexIx(c,'claim_tokens',[meta(c.owner,true),meta(c.config),meta(c.player,false,true),meta(c.mint),meta(vault,false,true),meta(dest,false,true),meta(token),...labKeys]);
 const signature=await dexTx(c,[createAta,claim]);toast('Saque confirmado: '+signature);
}
body.addEventListener('click',async e=>{
 if(!e.target.closest('[data-grant-test]')||busy)return;beginBusy("Concessão de equipamento");const out=document.getElementById('hcGrantStatus');
 try{if(!isCreator())throw Error('Carteira não autorizada.');const c=await context();if(c.paused)throw Error('Ative a economia de teste primeiro.');
 const address=document.getElementById('hcTestPlayer').value.trim();let owner;try{owner=pk(address);}catch{throw Error('Informe um endereço público Solana válido no campo Carteira pública do jogador.');}const [player]=solanaWeb3.PublicKey.findProgramAddressSync([enc('player'),c.config.toBytes(),owner.toBytes()],c.program);
 const slot=Number(document.getElementById('hcTestSlot').value),hacker=Number(document.getElementById('hcTestHacker').value),laptop=Number(document.getElementById('hcTestLaptop').value);
 if(!Number.isInteger(slot)||slot<0||slot>23||![0,1,2,3,4].includes(hacker)||![0,1,2,3,4].includes(laptop))throw Error('Equipamento inválido.');
 const p=await load({...c,owner,player});if(!p)throw Error('Jogador deve criar conta primeiro.');const upgraded=await laboratoryMode(c);if(upgraded&&p.labs===null)throw Error('Jogador deve ativar o laboratório primeiro.');if(slot>=(upgraded?p.capacity:16))throw Error('Slot ainda bloqueado.');
 if(!confirm('Conceder equipamento Devnet ao jogador '+owner+' no slot '+slot+'? Somente posições vazias são aceitas pelo contrato.'))return;
 const target={...c,owner,player},cycle=upgraded&&await cycleMode(c);if(cycle&&!p.cycle)throw Error('Jogador deve ativar energia e bônus primeiro.');
 const sig=await send(c,'grant_equipment',[meta(c.owner,true),meta(c.config),meta(player,false,true),...(upgraded?[meta(laboratoryKey(target),false,true)]:[]),...(cycle?[meta(bonusKey(target)),meta(cycleKey(target),false,true)]:[])],[slot,hacker,laptop]);
 const n=await load({...c,owner,player});if(!n?.equipment[slot]?.active||n.equipment[slot].hacker!==hacker||n.equipment[slot].laptop!==laptop)throw Error('Conferir transação '+sig);out.textContent='Equipamento confirmado: '+sig;
 }catch(err){out.textContent=err.message;}finally{busy=false;}
});
async function run(action,item){if(busy)return;beginBusy("Mineração / cadastro");try{const c=await context();let p=await load(c);if(action==='register'&&!p){await send(c,'register_player',[meta(c.owner,true,true),meta(c.config),meta(c.player,false,true),meta(sys())]);}else if(action==='laboratories'){if(!p)throw Error('Cadastre a carteira primeiro.');await laboratoryMetas(c);}else if(action==='starter'){if(!p||c.paused)throw Error('Crie sua conta e aguarde a economia ativa.');if(p.equipment.some(e=>e.active))throw Error('Você já possui equipamento.');const [starter]=solanaWeb3.PublicKey.findProgramAddressSync([enc('starter'),c.config.toBytes(),c.owner.toBytes()],c.program);if(await c.r.getAccountInfo(starter))throw Error('Benefício inicial já recebido.');if(!confirm('Receber equipamento inicial gratuito na Devnet? Apenas custos de rede e aluguel da conta. Requer atualização do programa.'))return;await send(c,'claim_starter',[meta(c.owner,true,true),meta(c.config),meta(c.player,false,true),meta(starter,false,true),meta(sys()),...await laboratoryMetas(c,true)]);}else if(['collect','claim','harvest'].includes(action)){if(!p||c.paused)throw Error('Conta ausente ou contrato pausado.');await collectHC(c);return;}else if(action==='purchase'){if(!p||c.paused)throw Error('Conta ausente ou contrato pausado.');{const i=premiumCatalog.indexOf(item);if(i<0||(i!==6&&p.premium[i]))throw Error('Item inválido ou já adquirido.');if(!confirm('Compra exclusivamente Devnet: '+solFmt(item[2]*1.02)+' (inclui 2% de taxa do jogo) + taxas de rede e aluguel.'))return;const order=crypto.getRandomValues(new Uint8Array(8));const [receipt]=solanaWeb3.PublicKey.findProgramAddressSync([enc('receipt'),c.config.toBytes(),c.owner.toBytes(),order],c.program);await send(c,'purchase',[meta(c.owner,true,true),meta(c.config),meta(c.player,false,true),meta(c.buyback,false,true),meta(c.treasury,false,true),meta(receipt,false,true),meta(sys()),...await premiumBonusMetas(c)],[i,...order]);}}p=await load(c);if(connected!==c.owner.toString())throw Error('Carteira mudou; consulte novamente.');syncCityActors(p,c.owner.toString());openPanel(body.dataset.panel==='servers'?'servers':'chain');const el=document.getElementById('chainStatus');el.textContent=p?'Progresso atualizado.':'Nenhuma conta registrada.';showChainDetails(p,c);}catch(e){const status=document.getElementById('chainStatus');if(status)status.textContent=e.message;toast(e.message);}finally{busy=false;}}
body.addEventListener('click',e=>{const a=e.target.closest('[data-chain]')?.dataset.chain;if(a)run(a);});
// Disable the legacy direct transfers and local ownership checks for purchases.
const oldAct=act;act=function(a){if(a.startsWith('premium:')){const item=premiumCatalog.find(p=>p[0]===a.split(':')[1]);if(item)hcPremiumPurchase(item);return;}if(a.startsWith('select:'))return oldAct(a);toast('Ação de demonstração desativada na economia Devnet.');};
purchaseDevnet=async p=>hcPremiumPurchase(p);

const SB_PID='Aio4gaXjXzJNVLtzwtNVmSqGKpANtXhybbkhtAC94ji2',SB_QUEUE='EYiAmGSdsQTuCw413V5BzaruWuCCSDgTPtBGvLkXHbe7';
const SB_LAYOUT_MIN=408;
function validSbAccount(a,owner){return !!a&&a.owner.toString()===SB_PID&&a.data.length>=SB_LAYOUT_MIN&&equal(a.data.slice(0,8),Uint8Array.of(10,66,229,135,220,239,217,114))&&pk(a.data.slice(8,40)).equals(owner)&&pk(a.data.slice(40,72)).equals(pk(SB_QUEUE));}
async function boxSdk(c){
 const sb=await import('./vendor/switchboard.js').catch(()=>{throw Error('SDK Switchboard ainda não publicado. Nenhuma compra realizada.')});
 const queue=await sb.getDefaultQueue(c.r.rpcEndpoint);
 if(queue.pubkey.toString()!==SB_QUEUE||queue.program.programId.toString()!==SB_PID)throw Error('Fila ou programa Switchboard inválido');
 return {sb,queue};
}
async function requireRandomUpgrade(c){
 const latest=await c.r.getLatestBlockhash('confirmed');
 const tx=new solanaWeb3.Transaction({feePayer:c.owner,blockhash:latest.blockhash,lastValidBlockHeight:latest.lastValidBlockHeight}).add(await dexIx(c,'check_box_layout_v3',[meta(c.config)]));
 const sim=await c.r.simulateTransaction(tx);
 if(sim.value.err||!(sim.value.logs||[]).some(l=>l.includes('Instruction: CheckBoxLayoutV3')))throw Error('Caixas temporariamente indisponíveis: atualização de compatibilidade do Switchboard pendente. Nenhuma conta foi criada nem compra realizada.');
}
function boxDeadline(read,ms,message){
 let timer;
 return Promise.race([read,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(message)),ms);})]).finally(()=>clearTimeout(timer));
}
async function sbBoxTx(c,ixs,signers=[],status=()=>{},onSigning=null,onSubmitted=null,computeUnits=1000000){
 const provider=walletProvider(),owner=c.owner.toString(),label=hcWalletLabel(provider);
 const assertWallet=()=>{if(!provider||walletProvider()!==provider||connected!==owner||provider.publicKey?.toString()!==owner)throw Error('Carteira mudou. Retome com a carteira compradora.');};
 assertWallet();
 const read=p=>boxDeadline(p,20000,'A rede demorou para responder. Consulte Minhas caixas antes de repetir.');
 const fresh=()=>read(c.r.getLatestBlockhashAndContext('finalized'));
 const copy=ix=>new solanaWeb3.TransactionInstruction({programId:pk(ix.programId.toString()),keys:ix.keys.map(k=>meta(pk(k.pubkey.toString()),k.isSigner,k.isWritable)),data:Uint8Array.from(ix.data)});
 const mobile=['phantom','solflare'].includes(hcWalletKind(provider));
 const instructions=[solanaWeb3.ComputeBudgetProgram.setComputeUnitLimit({units:computeUnits}),...(mobile?[solanaWeb3.ComputeBudgetProgram.setComputeUnitPrice({microLamports:0})]:[]),...ixs.map(copy)];
 const build=latest=>{
  if(mobile&&!signers.length)return new solanaWeb3.Transaction({feePayer:c.owner,blockhash:latest.blockhash,lastValidBlockHeight:latest.lastValidBlockHeight}).add(...instructions);
  const tx=new solanaWeb3.VersionedTransaction(new solanaWeb3.TransactionMessage({payerKey:c.owner,recentBlockhash:latest.blockhash,instructions}).compileToV0Message());
  if(signers.length)tx.sign(signers);return tx;
 };
 status('Preparando transação na Devnet…');
 let {context:slot,value:latest}=await fresh(),tx=build(latest);
 const simulate=()=>mobile&&!signers.length?read(c.r.simulateTransaction(tx)):read(c.r.simulateTransaction(tx,{sigVerify:false,commitment:'confirmed',replaceRecentBlockhash:true}));
 let sim=await simulate();
 if(sim.value.err==='BlockhashNotFound'){
  ({context:slot,value:latest}=await fresh());tx=build(latest);sim=await simulate();
 }
 if(sim.value.err){
  const logs=(sim.value.logs||[]).join('\n');
  if(/insufficient lamports|insufficient funds for (?:fee|rent)|InsufficientFundsForRent|InsufficientFundsForFee/i.test(logs+' '+JSON.stringify(sim.value.err)))throw Error(hcSimulationSolMessage(logs+' '+JSON.stringify(sim.value.err))+' Nenhuma transação desta etapa foi enviada.');
  throw Error('Simulação falhou: '+JSON.stringify(sim.value.err)+'\n'+(sim.value.logs||[]).slice(-8).join('\n'));
 }
 // Renew before each signing attempt. Never retry after a broadcast attempt.
 const solflare=hcWalletKind(provider)==='solflare';
 const blockhashFailure=err=>err?.code!==4001&&!/reject|declin|recus|cancel|denied/i.test(String(err?.message||err))&&/blockhash|block hash|bloco finalizado da devnet inválido/i.test(String(err?.message||err));
 let signed;
 for(let attempt=0;attempt<2;attempt++){
  assertWallet();
  // Solflare requires a finalized hash; other wallets can use a fresher
  // confirmed hash on recovery when their signing RPC rejects the first hash.
  const commitment=attempt&&!solflare?'confirmed':'finalized';
  ({context:slot,value:latest}=await read(c.r.getLatestBlockhashAndContext(commitment)));
  tx=build(latest);
  const before=await read(c.r.isBlockhashValid(latest.blockhash,{commitment:'confirmed',minContextSlot:slot.slot}));
  const height=await read(c.r.getBlockHeight({commitment:'confirmed',minContextSlot:slot.slot}));
  if(!before.value||latest.lastValidBlockHeight-height<30){
   if(!attempt){status('Renovando bloco da Devnet antes de assinar…');continue;}
   throw Error('Não foi possível obter um blockhash válido. Nenhuma transação desta etapa foi enviada. Consulte Minhas caixas.');
  }
  assertWallet();status('Aguardando '+label+'...');onSigning?.(true,label);
  let retry=false;
  try{
   signed=signers.length?await hcSignWallet(tx,c.owner,provider):await hcSignGameTx(tx,c.owner,provider,c.r);
   assertWallet();
   const valid=await read(c.r.isBlockhashValid(latest.blockhash,{commitment:'confirmed',minContextSlot:slot.slot}));
   if(!valid.value)throw Error('Blockhash expirou durante a assinatura.');
  }catch(err){
   if(!blockhashFailure(err))throw err;
   if(attempt||!confirm('O bloco da Devnet não foi validado. Nenhuma transação desta etapa foi enviada. Renovar o bloco e assinar a MESMA operação novamente?'))throw Error('A carteira não validou o blockhash da Devnet. Nenhuma transação desta etapa foi enviada. Consulte Minhas caixas antes de tentar novamente.');
   retry=true;signed=null;
  }finally{onSigning?.(false,label);}
  if(retry){status('Renovando blockhash da mesma operação…');continue;}
  break;
 }
 if(!signed)throw Error('Nenhuma assinatura válida recebida. Consulte Minhas caixas.');
 assertWallet();
 const raw=signed.serialize(),sig=loginSignatureId(signed);
 const uncertain='Envio ainda não confirmado. Confira o inventário e Minhas caixas antes de retomar. Não compre novamente. Transação: '+sig;
 onSubmitted?.(sig);status('Enviando: '+sig);
 try{
  const sent=await boxDeadline(c.r.sendRawTransaction(raw,{preflightCommitment:'confirmed',minContextSlot:slot.slot,maxRetries:3}),30000,uncertain);
  if(sent!==sig)throw Error('Assinatura de envio divergente.');
  status('Enviada: '+sig);
  const result=await boxDeadline(c.r.confirmTransaction({...latest,signature:sig},'confirmed'),65000,uncertain);
  if(result.value.err)throw Error('Transação rejeitada: '+sig);
  return sig;
 }catch(err){
  let found;try{found=(await boxDeadline(c.r.getSignatureStatuses([sig],{searchTransactionHistory:true}),15000,'Consulta indisponível.')).value[0];}catch{}
  if(found?.err)throw Error('Transação rejeitada: '+sig+' | '+JSON.stringify(found.err));
  if(found&&['confirmed','finalized'].includes(found.confirmationStatus))return sig;
  throw Error(uncertain+' | '+String(err?.message||err));
 }
}

// Batch purchase: the wallet authorizes the exact set once, then only these
// signed messages are submitted. No automatic single-sign fallback or re-sign.
async function hcSignBoxBatch(provider,owner,txs){
 hcWalletAssert(provider,owner);
 const kind=hcWalletKind(provider),legacy=kind==='phantom';
 const message=t=>legacy?t.serializeMessage():t.message.serialize();
 const expected=txs.map(t=>Uint8Array.from(message(t)));
 const walletNames={phantom:['Phantom'],solflare:['Solflare'],brave:['Brave','Brave Wallet']}[kind]||[];
 const wallet=(globalThis.CCWalletStandard?.get?.()||[]).find(w=>walletNames.includes(w.name)&&w.accounts?.some(a=>a.address===owner.toString()));
 const feature=wallet?.features?.['solana:signTransaction'],account=wallet?.accounts?.find(a=>a.address===owner.toString());
 const standard=feature&&account?.chains?.includes('solana:devnet')&&wallet.chains?.includes('solana:devnet')&&feature.supportedTransactionVersions?.includes(legacy?'legacy':0);
 let signed;
 // A packed batch of one transaction can use the normal Brave signing method.
 if(txs.length===1&&kind==='brave'&&!standard&&typeof provider.signTransaction==='function'){
  signed=[await boxDeadline(provider.signTransaction(txs[0]),120000,'Assinatura não recebida. Nenhum envio realizado.')];
 }else if((kind==='solflare'||kind==='brave')&&standard){
  const outputs=await boxDeadline(feature.signTransaction(...txs.map(tx=>({account,chain:'solana:devnet',transaction:Uint8Array.from(tx.serialize())}))),120000,'Assinatura do lote não recebida. Nenhum envio realizado.');
  if(!Array.isArray(outputs)||outputs.length!==txs.length)throw Error('A carteira não retornou todas as assinaturas. Nenhum envio realizado.');
  signed=outputs.map(o=>solanaWeb3.VersionedTransaction.deserialize(Uint8Array.from(o.signedTransaction)));
 }else if(typeof provider.signAllTransactions==='function'){
  signed=await boxDeadline(provider.signAllTransactions(txs),120000,'Assinatura do lote não recebida. Nenhum envio realizado.');
 }else if(standard){
  const outputs=await boxDeadline(feature.signTransaction(...txs.map(tx=>({account,chain:'solana:devnet',transaction:Uint8Array.from(legacy?tx.serialize({requireAllSignatures:false,verifySignatures:false}):tx.serialize())}))),120000,'Assinatura do lote não recebida. Nenhum envio realizado.');
  if(!Array.isArray(outputs)||outputs.length!==txs.length)throw Error('A carteira não retornou todas as assinaturas. Nenhum envio realizado.');
  signed=outputs.map(o=>legacy?solanaWeb3.Transaction.from(o.signedTransaction):solanaWeb3.VersionedTransaction.deserialize(o.signedTransaction));
 }else throw Error('Esta carteira não oferece assinatura em lote na Devnet. Use uma carteira compatível, como Phantom. Nenhuma compra enviada.');
 hcWalletAssert(provider,owner);
 if(!Array.isArray(signed)||signed.length!==txs.length)throw Error('A carteira não assinou todo o lote. Nenhum envio realizado.');
 const reviewed=[];
 for(let i=0;i<signed.length;i++){
  const tx=signed[i];
  if(!tx||typeof tx.serialize!=='function'||(typeof tx.serializeMessage==='function')!==legacy)throw Error('Formato de assinatura alterado. Nenhum envio realizado.');
  let extraPriority=0n;
  if(!equal(expected[i],message(tx))){
   const result=kind==='solflare'&&!legacy?hcSolflareLoginBudgetOnly(expected[i],tx):'alteração não autorizada';
   if(typeof result==='string'||result.priorityFee>HC_LOGIN_SOLFLARE_PRIORITY_CAP)throw Error('A carteira alterou a compra ou excedeu o limite de taxa. Nenhum envio realizado.');
   extraPriority=result.priorityFee;
  }
  if(legacy)tx.serialize({requireAllSignatures:true,verifySignatures:true});
  else if(tx.message.header.numRequiredSignatures!==1||tx.signatures.length!==1||!tx.signatures[0].some(Boolean))throw Error('Assinatura incompleta. Nenhum envio realizado.');
  reviewed.push({tx,extraPriority});
 }
 return reviewed;
}
// A real single transaction for Brave equipment. Do not send partially
// signed batches or use signAllTransactions for this operation. Fit a prefix
// of the requested pairs, report the exact count before the wallet prompt.
async function hcSelectAtomicEquip(plans,fits,simulate){
 for(let count=plans.length;count>=1;count--){
  const members=plans.slice(0,count),ixs=members.flatMap(p=>p.ixs);
  if(!fits(ixs))continue;
  const sim=await simulate(ixs);
  if(!sim?.value)throw Error('Simulação da equipagem indisponível. Nenhuma transação enviada.');
  if(!sim.value.err)return {members,ixs};
  const reason=JSON.stringify(sim.value.err)+' '+(sim.value.logs||[]).join(' ');
  // Only reduce for transaction resource limits; do not hide contract,
  // insufficient balance, stale item or permission failures.
  if(count>1&&/ComputationalBudgetExceeded|exceeded (?:the )?compute|compute units exceeded|ProgramFailedToComplete|MaxLoadedAccountsDataSizeExceeded|TooManyAccountLocks|MaxInstructionTraceLengthExceeded|TransactionTooLarge/i.test(reason))continue;
  throw Error('Simulação da equipagem falhou. Nenhuma transação enviada: '+JSON.stringify(sim.value.err)+'\n'+(sim.value.logs||[]).slice(-12).join('\n'));
 }
 throw Error('Nenhum par cabe na transação. Nenhuma transação enviada.');
}
async function hcEquipBraveAtomic(c,plans,status,onConfirmed,onAttempted){
 const provider=walletProvider();
 hcWalletAssert(provider,c.owner);
 const read=p=>boxDeadline(p,20000,'RPC Devnet indisponível. Nenhuma nova assinatura solicitada nesta consulta.');
 if(!(await read(c.r.getGenesisHash())).startsWith('EtWTRABZaYq6iMfeYKouRu166VU2xqa1'))throw Error('Somente Devnet.');
 const latest=await read(c.r.getLatestBlockhash('finalized'));
 const units=1400000;
 const build=ixs=>new solanaWeb3.VersionedTransaction(new solanaWeb3.TransactionMessage({payerKey:c.owner,recentBlockhash:latest.blockhash,instructions:[solanaWeb3.ComputeBudgetProgram.setComputeUnitLimit({units}),...ixs]}).compileToV0Message());
 const fits=ixs=>{try{return build(ixs).serialize().length<=1232;}catch{return false;}};
 status('Calculando quantos dos '+plans.length+' pares cabem em uma única transação…');
 const picked=await hcSelectAtomicEquip(plans,fits,ixs=>read(c.r.simulateTransaction(build(ixs),{sigVerify:false,commitment:'confirmed',replaceRecentBlockhash:true})));
 const count=picked.members.length,remaining=plans.length-count;
 const prefix=count+' pares em UMA transação'+(remaining?' · '+remaining+' ficam disponíveis para o próximo lote':'')+' · ';
 hcWalletAssert(provider,c.owner);
 const sig=await sbBoxTx(c,picked.ixs,[],msg=>status(prefix+msg),null,onAttempted,units);
 for(const member of picked.members)onConfirmed(member,sig);
 return count;
}
async function hcBuySignedBoxBatch(c,plans,status,onConfirmed,onAttempted,operation='compra'){
 const action=operation==='equipar'?'equipagem':operation==='abertura'?'abertura':'compra',unitLabel=operation==='equipar'?'pares':'caixas';
 const provider=walletProvider(),owner=c.owner,kind=hcWalletKind(provider),legacy=kind==='phantom';
 hcWalletAssert(provider,owner);
 const read=p=>boxDeadline(p,20000,'RPC Devnet indisponível. Consulte Minhas caixas antes de repetir.');
 if(!(await read(c.r.getGenesisHash())).startsWith('EtWTRABZaYq6iMfeYKouRu166VU2xqa1'))throw Error('Somente Devnet.');
 const boxCount=plans.length;
 const build=(plan,latest,asLegacy=legacy)=>{
  const instructions=[solanaWeb3.ComputeBudgetProgram.setComputeUnitLimit({units:plan.members?.length>1?1400000:1000000}),solanaWeb3.ComputeBudgetProgram.setComputeUnitPrice({microLamports:0}),...plan.ixs];
  return asLegacy?new solanaWeb3.Transaction({feePayer:owner,blockhash:latest.blockhash,lastValidBlockHeight:latest.lastValidBlockHeight}).add(...instructions):new solanaWeb3.VersionedTransaction(new solanaWeb3.TransactionMessage({payerKey:owner,recentBlockhash:latest.blockhash,instructions}).compileToV0Message());
 };
 status('Verificando '+action+' de '+plans.length+' '+unitLabel+' e o saldo SOL…');
 const initial=await read(c.r.getLatestBlockhashAndContext('finalized'));
 const balance=await read(c.r.getBalance(owner,'confirmed'));
 let estimate=0;
 // Brave independently validates the blockhash of every transaction. Pack
 // multiple existing instructions per transaction when size and simulation
 // allow; keep one signature request for the entire resulting set.
 if((kind==='brave'||operation==='equipar')&&plans.length>1){
  const packed=[];
  const simulation=plan=>read(c.r.simulateTransaction(build(plan,initial.value,false),{sigVerify:false,commitment:'confirmed',replaceRecentBlockhash:true,accounts:{encoding:'base64',addresses:[owner.toString()]}}));
  const pack=async members=>{
   const candidate={members,ixs:members.flatMap(p=>p.ixs)};
   let fits=false;try{const candidateTx=build(candidate,initial.value);fits=(legacy?candidateTx.serialize({requireAllSignatures:false,verifySignatures:false}):candidateTx.serialize()).length<=1232;}catch{}
   if(fits){
    const sim=await simulation(candidate);
    if(!sim.value.err){packed.push({...candidate,preflight:sim});return;}
   }
   if(members.length===1){packed.push(members[0]);return;}
   const mid=Math.ceil(members.length/2);await pack(members.slice(0,mid));await pack(members.slice(mid));
  };
  for(let i=0;i<plans.length;i+=4)await pack(plans.slice(i,i+4));
  plans=packed;
 }
 // Independent simulations intentionally overestimate shared ATA creation.
 for(let i=0;i<plans.length;i+=4){
  const sims=await Promise.all(plans.slice(i,i+4).map(plan=>plan.preflight?Promise.resolve(plan.preflight):read(c.r.simulateTransaction(build(plan,initial.value,false),{sigVerify:false,commitment:'confirmed',replaceRecentBlockhash:true,accounts:{encoding:'base64',addresses:[owner.toString()]}}))));
  for(const sim of sims){
   if(sim.value.err){
    const detail=JSON.stringify(sim.value.err)+' '+(sim.value.logs||[]).join(' ');
    if(/insufficient lamports|insufficient funds for (?:fee|rent)|InsufficientFundsForRent|InsufficientFundsForFee/i.test(detail))throw Error(hcSimulationSolMessage(detail)+' Nenhuma transação deste lote foi enviada.');
    throw Error('Falha na simulação de '+action+'. Nenhuma transação deste lote enviada: '+JSON.stringify(sim.value.err)+'\n'+(sim.value.logs||[]).slice(-12).join('\n'));
   }
   const post=sim.value.accounts?.[0]?.lamports;
   if(!Number.isSafeInteger(post))throw Error('Não foi possível estimar os custos SOL. Nenhuma compra enviada.');
   estimate+=Math.max(0,balance-post)+5000;
  }
 }
 if(!Number.isSafeInteger(estimate)||estimate<0)throw Error('Não foi possível calcular o custo do lote. Nenhuma transação enviada.');
 if(balance<estimate)throw Error(hcMissingSol(balance,estimate)+' (Estimativa do lote.) Nenhuma transação enviada.');
 let slot,latest,reviewed;
 for(let attempt=0;attempt<(kind==='brave'?2:1);attempt++){
  hcWalletAssert(provider,owner);
  ({context:slot,value:latest}=await read(c.r.getLatestBlockhashAndContext(kind==='brave'&&attempt===1?'confirmed':'finalized')));
  const height=await read(c.r.getBlockHeight({commitment:'confirmed',minContextSlot:slot.slot}));
  if(latest.lastValidBlockHeight-height<45||!(await read(c.r.isBlockhashValid(latest.blockhash,{commitment:'confirmed',minContextSlot:slot.slot}))).value)throw Error('Blockhash sem validade suficiente. Nenhuma transação enviada.');
  const txs=plans.map(plan=>build(plan,latest));
  status('Autorize a '+action+' do lote inteiro na '+hcWalletLabel(provider)+' · '+boxCount+' '+unitLabel+' em '+plans.length+' transações. Estimativa SOL: '+hcLoginFeeSOL(estimate)+(kind==='solflare'?' + eventual prioridade de até '+hcLoginFeeSOL(BigInt(plans.length)*HC_LOGIN_SOLFLARE_PRIORITY_CAP):''));
  try{reviewed=await hcSignBoxBatch(provider,owner,txs);break;}
  catch(err){
   const detail=String(err?.message||err);
   const blockFailure=err?.code!==4001&&!/reject|declin|recus|cancel|denied/i.test(detail)&&/blockhash|block hash/i.test(detail);
   if(kind!=='brave'||!blockFailure)throw err;
   if(attempt)throw Error('BRAVE-DEVNET: a carteira rejeitou dois blocos válidos no RPC Devnet. Nenhuma transação desta etapa foi enviada. Em Brave Wallet, confira se a rede Solana selecionada é Devnet (RPC https://api.devnet.solana.com). Reconecte a mesma carteira e retome a operação.');
   status('Brave não validou o bloco. Renovando a mesma operação antes do envio…');
   await new Promise(resolve=>setTimeout(resolve,1500));
  }
 }
 if(!reviewed)throw Error('Nenhuma assinatura recebida. Nenhuma transação enviada.');
 const extra=reviewed.reduce((n,x)=>n+x.extraPriority,0n);
 const signedBalance=BigInt(await read(c.r.getBalance(owner,'confirmed'))),signedCost=BigInt(estimate)+extra;
 if(signedBalance<signedCost)throw Error(hcMissingSol(signedBalance,signedCost)+' (Estimativa do lote assinado.) Nenhuma transação enviada.');
 // Verify all signed message bytes and signatures before any broadcast.
 const entries=[];
 for(let i=0;i<reviewed.length;i++){
  const tx=reviewed[i].tx;
  if(!legacy){
   if(crypto.subtle){
    let verified;
    try{const key=await crypto.subtle.importKey('raw',owner.toBytes(),{name:'Ed25519'},false,['verify']);verified=await crypto.subtle.verify({name:'Ed25519'},key,tx.signatures[0],tx.message.serialize());}
    catch{const sim=await read(c.r.simulateTransaction(tx,{sigVerify:true,commitment:'confirmed'}));verified=!sim.value.err;}
    if(!verified)throw Error('Assinatura do lote inválida. Nenhuma compra enviada.');
   }else{const sim=await read(c.r.simulateTransaction(tx,{sigVerify:true,commitment:'confirmed'}));if(sim.value.err)throw Error('Assinatura do lote inválida. Nenhuma compra enviada.');}
  }
  entries.push({plan:plans[i],raw:tx.serialize(),sig:loginSignatureId(tx)});
 }
 hcWalletAssert(provider,owner);
 if(new Set(entries.map(e=>e.sig)).size!==entries.length)throw Error('Assinaturas duplicadas. Nenhuma compra enviada.');
 if(!(await read(c.r.isBlockhashValid(latest.blockhash,{commitment:'confirmed',minContextSlot:slot.slot}))).value)throw Error('O lote expirou durante a assinatura. Nenhuma compra enviada.');
 const attempted=[];let stopReason='';
 // Submit small concurrent groups without waiting for individual confirmation.
 // Every attempted signature is retained, including RPC timeouts.
 for(let i=0;i<entries.length;i+=4){
  try{hcWalletAssert(provider,owner);}catch(err){stopReason=err.message;break;}
  const group=entries.slice(i,i+4);
  group.forEach(e=>{attempted.push(e);onAttempted(e.sig);});
  status('Enviando lote assinado · '+attempted.length+'/'+entries.length+'…');
  const sent=await Promise.allSettled(group.map(async e=>{
   const sig=await boxDeadline(c.r.sendRawTransaction(e.raw,{preflightCommitment:'confirmed',minContextSlot:slot.slot,maxRetries:3}),15000,'Envio não confirmado.');
   if(sig!==e.sig)throw Error('Assinatura de envio divergente.');
  }));
  if(sent.some(x=>x.status==='rejected')){stopReason='Parte do lote não teve envio confirmado.';break;}
 }
 // A single status query per polling round avoids opening many WebSockets
 // and hitting the public Devnet RPC with one request per signature.
 const remaining=new Map(attempted.map(e=>[e.sig,e]));let rejected=0,settled=0;
 const until=Date.now()+65000;
 while(remaining.size&&Date.now()<until){
  const signatures=[...remaining.keys()];
  try{
   const response=await boxDeadline(c.r.getSignatureStatuses(signatures,{searchTransactionHistory:true}),8000,'Consulta de confirmação indisponível.');
   for(let i=0;i<signatures.length;i++){
    const found=response.value[i],e=remaining.get(signatures[i]);
    if(found?.err){remaining.delete(e.sig);rejected++;}
    else if(found&&['confirmed','finalized'].includes(found.confirmationStatus)){remaining.delete(e.sig);for(const member of e.plan.members||[e.plan]){settled++;onConfirmed(member,e.sig);}}
   }
  }catch{}
  status('Confirmando '+action+' · '+settled+'/'+boxCount+' '+unitLabel+' confirmados'+(rejected?' · '+rejected+' rejeitadas':'')+'…');
  if(remaining.size)await new Promise(resolve=>setTimeout(resolve,2000));
 }
 if(stopReason||remaining.size||rejected||attempted.length!==entries.length)throw Error((stopReason||'Nem todas as transações de '+action+' foram confirmadas.')+' Confira Minhas caixas, o inventário e as assinaturas antes de repetir. Nenhuma transação foi assinada novamente.');
}

const characterRegistryKey=c=>dexP(c,enc('character-registry-v1'),c.config.toBytes());
const characterIdentityKey=(c,item)=>dexP(c,enc('character-identity-v1'),item.toBytes());
async function characterRegistryRead(c){
 const a=await c.r.getAccountInfo(characterRegistryKey(c),'confirmed');
 if(!a)return null;
 const d=a.data;if(!a.owner.equals(c.program)||d.length!==160||!equal(d.slice(0,8),await disc('account:CharacterRegistry')))throw Error('Registro de CyberPunks inválido.');
 let used=0;for(const byte of d.slice(8,158))for(let bit=0;bit<8;bit++)used+=(byte>>bit)&1;
 const pending=new DataView(d.buffer,d.byteOffset,d.byteLength).getUint16(158,true);
 if(used+pending>1200)throw Error('Estoque de CyberPunks inconsistente.');
 return {used,pending,available:1200-used-pending};
}
async function characterIdentities(c,items){
 const map=new Map(),d=await disc('account:CharacterIdentity');
 for(let i=0;i<items.length;i+=100){
  const batch=items.slice(i,i+100),rows=await c.r.getMultipleAccountsInfo(batch.map(item=>characterIdentityKey(c,item)),'confirmed');
  rows.forEach((a,j)=>{if(!a)return;const x=a.data,item=batch[j];
   if(!a.owner.equals(c.program)||x.length!==50||!equal(x.slice(0,8),d)||!pk(x.slice(8,40)).equals(item))throw Error('Identidade CyberPunk inválida.');
   const v=new DataView(x.buffer,x.byteOffset,x.byteLength),id=v.getUint16(40,true),profile=globalThis.CCCharacterCatalog?.get('CP-'+String(id).padStart(4,'0'));
   if(!profile||id<1||id>1200||v.getUint16(42,true)!==profile.stats.vida||v.getUint16(44,true)!==profile.stats.ataque||v.getUint16(46,true)!==profile.stats.defesa||v.getUint16(48,true)!==profile.stats.mana)throw Error('Identidade ou atributos fora do catálogo.');
   map.set(item.toBase58(),profile);
  });
 }
 return map;
}
async function readBoxReward(c,item,kind,expectIdentity=false){
 const received=await c.r.getAccountInfo(item,'confirmed');
 const profiles=kind===0?await characterIdentities(c,[item]):new Map();
 return hcDecodeBoxReward(c,item,kind,expectIdentity,received,profiles);
}
async function hcDecodeBoxReward(c,item,kind,expectIdentity,received,profiles){
 if(!received||!received.owner.equals(c.program)||received.data.length!==43||!equal(received.data.slice(0,8),await disc('account:InventoryItem'))||!pk(received.data.slice(8,40)).equals(c.owner)||received.data[40]!==kind||received.data[41]>4)throw Error('Abertura registrada; consulte inventário.');
 const rarity=received.data[41],profile=kind===0?profiles.get(item.toBase58()):null;
 if(profile&&profile.rarity!==rarity)throw Error('Raridade da identidade inconsistente.');
 if(kind===0&&expectIdentity&&!profile)throw Error('Caixa nova já aberta, mas a identidade individual ainda não foi localizada na Devnet. Consulte o inventário e o estoque; não compre outra caixa para corrigir. Item: '+item.toBase58());
 if(profile)return {rarity,name:profile.name+' · '+profile.id,profile};
 return {rarity,name:(kind===0?'CyberPunk':'Notebook')+' '+['Comum','Raro','Épico','Lendário','Mítico'][rarity]};
}
// The lid contour follows the seam in the Hacker and Notebook crate artwork.
const boxRarityColors = ['#c4d0df', '#49aaff', '#bb65ff', '#ffcf28', '#ff4c79'];

// Recolor the illuminated panels while preserving brushed metal, shadows and transparency.
function makeRarityBoxArt(art, rarity, surface) {
  surface.width=art.naturalWidth || art.width;
  surface.height=art.naturalHeight || art.height;
  const ctx=surface.getContext('2d');
  ctx.drawImage(art,0,0);
  const pixels=ctx.getImageData(0,0,surface.width,surface.height), rgba=pixels.data;
  const rgb=boxRarityColors[rarity].slice(1).match(/../g).map(value=>parseInt(value,16));
  for(let i=0;i<rgba.length;i+=4){
    if(!rgba[i+3])continue;
    const red=rgba[i],green=rgba[i+1],blue=rgba[i+2];
    const strength=Math.min(1,Math.max(0,(blue-Math.min(red,green)-8)/48));
    if(!strength)continue;
    const high=Math.max(red,green,blue), low=Math.min(red,green,blue);
    for(let channel=0;channel<3;channel++){
      const tinted=low+(high-low)*rgb[channel]/255;
      rgba[i+channel]+=(tinted-rgba[i+channel])*strength;
    }
  }
  ctx.putImageData(pixels,0,0);
  return surface;
}

function paintBoxOpening(ctx, art, seconds, progress, rarity) {
  const color = boxRarityColors[rarity] || '#edf2ff';
  const seam = [[0,104],[15,112],[61,151],[85,154],[104,151],[119,132],[163,125],[174,135],[198,133],[199,155],[214,162],[239,155],[246,147],[249,123],[304,115],[321,130],[337,129],[350,122],[360,121]];
  const polygon = points => {
    ctx.beginPath();
    points.forEach(([x,y],i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
    ctx.closePath();
  };
  const drawPart = upper => {
    ctx.save();
    polygon([...seam,[360,upper ? 0 : 360],[0,upper ? 0 : 360]]);
    ctx.clip();
    ctx.drawImage(art,0,0,360,360);
    ctx.restore();
  };
  ctx.save();
  ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);
  ctx.scale(ctx.canvas.width/420,ctx.canvas.height/370);
  ctx.translate(30,18);
  if (!progress) {
    const shake = Math.sin(seconds * 6);
    ctx.translate(180,180);ctx.rotate(.021*shake);ctx.scale(1+.014*shake,1+.014*shake);ctx.translate(-180,-180);
    ctx.drawImage(art,0,0,360,360);
  } else {
    // The rear edge stays near its hinge while the front edge lifts.
    ctx.save();
    ctx.translate(0,-18*progress);
    ctx.translate(180,40);ctx.scale(1-.035*progress,1-.75*progress);ctx.translate(-180,-40);
    drawPart(true);ctx.restore();
    if(progress>.45){
      const lift=(progress-.45)/.55;
      ctx.save();ctx.globalAlpha=lift;
      polygon([[52,45],[303,30],[326,30-36*lift],[30,45-36*lift]]);
      ctx.fillStyle='#262635';ctx.fill();ctx.strokeStyle='#686378';ctx.lineWidth=2;ctx.stroke();
      polygon([[65,39],[292,25],[306,26-21*lift],[54,40-21*lift]]);
      ctx.fillStyle='#151823';ctx.fill();ctx.restore();
    }
    polygon([[16,111],[52,78-37*progress],[302,58-30*progress],[344,115],[313,123],[83,157]]);
    ctx.fillStyle='#161427';ctx.fill();
    ctx.save();ctx.globalAlpha=progress;
    ctx.translate(180,125);ctx.scale(1,.45);
    const glow=ctx.createRadialGradient(0,0,0,0,0,169);
    glow.addColorStop(0,'#ffffff');glow.addColorStop(.24,color);glow.addColorStop(1,color+'00');
    ctx.fillStyle=glow;ctx.fillRect(-170,-170,340,340);ctx.restore();
    drawPart(false);
    ctx.save();ctx.globalAlpha=progress*.72;
    const ray=ctx.createLinearGradient(0,13,0,145);
    ray.addColorStop(0,color+'00');ray.addColorStop(.8,color+'aa');ray.addColorStop(1,'#ffffff');
    ctx.fillStyle=ray;
    for(let i=0;i<7;i++){
      const x=78+i*33, top=x+(i-3)*15;
      polygon([[x-8,139-i*2],[top-11,9+8*Math.cos(seconds*2+i)],[top+4,13],[x+8,139-i*2]]);
      ctx.fill();
    }
    ctx.fillStyle=color;
    for(let i=0;i<20;i++){
      const t=(seconds*.52+i*.618)%1;
      ctx.globalAlpha=progress*Math.sin(Math.PI*t);
      const x=55+(i*109)%247+7*Math.sin(t*4+i),y=125-106*t;
      ctx.beginPath();ctx.arc(x,y,1+i%3*.55,0,Math.PI*2);ctx.fill();
    }
    ctx.restore();
  }
  ctx.restore();
}

function characterCombatAttributes(profile){const s=profile.stats;return [['Ataque',s.ataque],['Defesa',s.defesa],['HP',s.vida],['Mana',s.mana]];}
function startBoxPresentation(kind){
 const dialog=document.createElement('dialog');
 dialog.style.cssText='background:#0b1020;color:white;text-align:center;width:min(420px,90vw);border:1px solid #7560bb;border-radius:16px';
 const art=new Image(),canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
 const label=kind===0?'Caixa CyberPunk':'Caixa Notebook';
 canvas.width=630;canvas.height=555;canvas.style.cssText='width:min(100%,380px);max-height:42vh;object-fit:contain';
 canvas.setAttribute('role','img');canvas.setAttribute('aria-label',label);
 art.src=kind===0?'assets/caixa-hacker.webp?v=1':'assets/caixa-notebook.webp?v=1';
 const title=document.createElement('h2'),status=document.createElement('p'),close=document.createElement('button');
 title.textContent='Abrindo '+label;title.setAttribute('aria-live','polite');
 status.setAttribute('role','status');status.style.overflowWrap='anywhere';status.hidden=true;
 close.className='action';close.hidden=true;
 const gif=document.createElement('img');gif.hidden=true;gif.style.cssText='width:min(100%,380px);max-height:42vh;object-fit:contain';gif.alt=label;
 const portrait=document.createElement('img');portrait.hidden=true;portrait.style.cssText='max-width:84px;max-height:112px;object-fit:contain;margin:0 auto';portrait.alt='';const attributes=document.createElement('div');attributes.hidden=true;attributes.style.cssText='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin:12px auto;max-width:320px';attributes.style.display='none';dialog.append(canvas,gif,portrait,title,attributes,status,close);document.body.append(dialog);dialog.showModal();
 dialog.oncancel=e=>{if(close.hidden)e.preventDefault()};
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 const start=performance.now();let reward=null,openedAt=null,frame=0,failed=false,rarityArt=null;
 function render(now){
  const elapsed=openedAt===null?0:Math.min(1,(now-openedAt)/850);
  const progress=openedAt===null?0:reduced?1:1-(1-elapsed)**3;
  if(reward&&art.naturalWidth&&!rarityArt)rarityArt=makeRarityBoxArt(art,reward.rarity,document.createElement('canvas'));
  if(ctx&&art.naturalWidth)paintBoxOpening(ctx,progress>0&&rarityArt?rarityArt:art,reduced?0:(now-start)/1000,progress,reward?.rarity);
  if(progress===1&&close.hidden){
   title.textContent='Você ganhou '+reward.name+'!';status.hidden=false;status.textContent='Item recebido na equipe.';
   close.hidden=false;close.textContent='Ir à equipe';close.focus();
  }
  if(!failed&&dialog.open&&(!reduced||!art.complete)&&!(openedAt!==null&&now-openedAt>2800))frame=requestAnimationFrame(render);
 }
 art.onload=()=>{cancelAnimationFrame(frame);if(dialog.open&&!failed)render(performance.now());};
 frame=requestAnimationFrame(render);
 close.onclick=()=>dialog.close();dialog.onclose=()=>{cancelAnimationFrame(frame);dialog.remove();if(reward)openPanel('inventory')};
 return {setStatus:message=>{status.textContent=message;status.hidden=false;},onSigning:(active,label)=>{status.textContent=active?'Confirme a abertura na '+(label||'carteira conectada')+'.':'Confirmando transação na Devnet…';status.hidden=false;},finish:(result,error)=>{
  cancelAnimationFrame(frame);
  if(result){reward=result;failed=true;canvas.hidden=true;gif.hidden=false;gif.alt=result.name;gif.src='assets/caixas/'+(kind===0?'hacker':'notebook')+'-'+['comum','raro','epico','lendario','mitico'][result.rarity]+'.gif';gif.onerror=()=>{gif.hidden=true;};title.textContent='Você ganhou '+result.name+'!';if(result.profile){portrait.src=CCCharacterCatalog.sprite(result.profile.id,0);portrait.alt=result.profile.name;portrait.hidden=false;portrait.style.display='block';for(const [label,value] of characterCombatAttributes(result.profile)){const card=document.createElement('div');card.className='cc-team-stat';const l=document.createElement('small'),v=document.createElement('b');l.textContent=label;v.textContent=String(value);card.append(l,v);attributes.append(card);}attributes.hidden=false;attributes.style.display='grid';}status.hidden=false;status.textContent=kind===0&&!result.profile?'CyberPunk de caixa legada, sem atributos individuais.':'Item recebido na equipe.';close.hidden=false;close.textContent='Ir à equipe';close.focus();}
  else {failed=true;title.textContent='Abertura interrompida';status.hidden=false;status.textContent=error;close.hidden=false;close.textContent='Voltar às caixas';close.focus();}
 }};
}
const ORAO_PID='VRFzZoJdhFWL8rkvu87LpKM3RbcVezpMEc6X5GVDr7y';
function oraoP(...seeds){return solanaWeb3.PublicKey.findProgramAddressSync(seeds,pk(ORAO_PID))[0]}
async function oraoSetup(c,receipt,networkState=null){
 const seed=crypto.getRandomValues(new Uint8Array(32));
 const network=oraoP(enc('orao-vrf-network-configuration')),randomness=oraoP(enc('orao-vrf-randomness-request'),seed),request=dexP(c,enc('box-orao'),receipt.toBytes());
 const state=networkState||await boxDeadline(c.r.getAccountInfo(network,'confirmed'),15000,'Configuração ORAO indisponível.');
 if(!state||!state.owner.equals(pk(ORAO_PID))||state.data.length<80||!equal(state.data.slice(0,8),Uint8Array.of(212,237,148,56,97,245,51,169)))throw Error('ORAO Devnet indisponível: configuração não encontrada.');
 const treasury=pk(state.data.slice(40,72));
 return {seed,randomness,request,keys:[meta(network,false,true),meta(treasury,false,true),meta(randomness,false,true),meta(pk(ORAO_PID)),meta(request,false,true)]};
}
// Bounded HTTP polling through the same Helius transport; no public WebSocket required.
function waitOraoResult(c,randomness,seed){
 return new Promise((resolve,reject)=>{
  let done=false,subscription=null,pollTimer=null,deadline=null;
  const finish=(err,value)=>{
   if(done)return;done=true;clearTimeout(pollTimer);clearTimeout(deadline);
   if(subscription!==null){try{Promise.resolve(c.r.removeAccountChangeListener(subscription)).catch(()=>{});}catch{}}
   if(err)reject(err);else resolve(value);
  };
  function inspect(oracle){
   if(done||!oracle)return;
   if(!oracle.owner.equals(pk(ORAO_PID))||oracle.data.length<73||!equal(oracle.data.slice(0,8),Uint8Array.of(139,239,184,215,227,86,191,226)))return;
   if(oracle.data[8]!==1)return;
   if(oracle.data.length<137||!pk(oracle.data.slice(9,41)).equals(c.owner)||!equal(oracle.data.slice(41,73),seed)){finish(Error('Resultado ORAO inválido.'));return;}
   finish(null,true);
  }
  async function poll(){
   if(done)return;
   try{inspect(await boxDeadline(c.r.getAccountInfo(randomness,'confirmed'),5000,'RPC temporariamente indisponível.'));}catch{}
   if(!done)pollTimer=setTimeout(poll,900);
  }
  deadline=setTimeout(()=>finish(null,false),60000);
  void poll();
 });
}
async function prepareBoxOpening(receipt,oldKey,kind,scene){
 const c=await context();if(!(await c.r.getGenesisHash()).startsWith('EtWTRABZaYq6iMfeYKouRu166VU2xqa1'))throw Error('Somente Devnet');
 const request=dexP(c,enc('box-orao'),receipt.toBytes()),item=dexP(c,enc('item'),receipt.toBytes());
 const rr=await c.r.getAccountInfo(receipt,'confirmed');
 if(!rr||!rr.owner.equals(c.program)||rr.data.length!==59||!equal(rr.data.slice(0,8),await disc('account:BoxReceipt'))||!pk(rr.data.slice(8,40)).equals(c.owner)||rr.data[40]!==kind)throw Error('Recibo inválido.');
 if(rr.data[58]===1){const existing=await c.r.getAccountInfo(request,'confirmed');if(existing&&(!existing.owner.equals(c.program)||![104,105].includes(existing.data.length)||!equal(existing.data.slice(0,8),await disc('account:BoxOraoRequest'))||!pk(existing.data.slice(8,40)).equals(receipt)))throw Error('Pedido ORAO inválido. Consulte o inventário.');return {c,item,ixs:[],unique:kind===0&&existing?.data.length===105};}
 let ra=await c.r.getAccountInfo(request,'confirmed');
 if(!ra){
  if(!oldKey)throw Error('Pedido de sorteio não localizado.');
  const oldRequest=dexP(c,enc('box-random'),oldKey.toBytes());
  const [legacy,oracle]=await c.r.getMultipleAccountsInfo([oldRequest,oldKey],'confirmed');
  if(!legacy||!legacy.owner.equals(c.program)||legacy.data.length!==184||!equal(legacy.data.slice(0,8),await disc('account:BoxRandomRequest'))||!pk(legacy.data.slice(8,40)).equals(receipt)||!pk(legacy.data.slice(112,144)).equals(oldKey)||!validSbAccount(oracle,c.owner))throw Error('Compromisso antigo inválido. Nenhuma nova cobrança realizada.');
  const view=new DataView(oracle.data.buffer,oracle.data.byteOffset,oracle.data.byteLength);
  if(view.getBigUint64(144,true)>view.getBigUint64(104,true))return {c,item,ixs:[await dexIx(c,'reveal_box_random',[meta(c.owner,true,true),meta(c.config),meta(receipt,false,true),meta(oldKey),meta(oldRequest),meta(request),meta(item,false,true),meta(sys())])]};
  if(!confirm('Migrar esta caixa comprada para ORAO? Não haverá nova cobrança em HC ou USDI. A solicitação exige taxa do oráculo e rede em SOL Devnet.'))throw Error('Migração cancelada. Sua caixa continua disponível.');
  const o=await oraoSetup(c,receipt);
  const migrate=await dexIx(c,'migrate_box_orao',[meta(c.owner,true,true),meta(c.config),meta(receipt),meta(oldKey),meta(oldRequest),...o.keys,meta(sys())],Array.from(o.seed));
  await sbBoxTx(c,[migrate],[],undefined,scene.onSigning);
  ra=await c.r.getAccountInfo(request,'confirmed');
 }
 if(!ra||!ra.owner.equals(c.program)||![104,105].includes(ra.data.length)||!equal(ra.data.slice(0,8),await disc('account:BoxOraoRequest'))||!pk(ra.data.slice(8,40)).equals(receipt))throw Error('Pedido ORAO inválido; consulte Minhas caixas.');
 const seed=ra.data.slice(40,72),randomness=pk(ra.data.slice(72,104));
 if(!randomness.equals(oraoP(enc('orao-vrf-randomness-request'),seed)))throw Error('Conta ORAO inválida.');
 scene.setStatus('Aguardando confirmação do sorteio ORAO…');
 const fulfilled=await waitOraoResult(c,randomness,seed);
 if(!fulfilled)throw Error('Sorteio ainda pendente. Abra a mesma caixa novamente, sem pagar outra compra.');
 scene.setStatus('Sorteio confirmado. Preparando entrega do item…');
 const unique=kind===0&&ra.data.length===105;
 return {c,item,unique,ixs:[await dexIx(c,unique?'reveal_character_orao':'reveal_box_orao',[meta(c.owner,true,true),meta(c.config),meta(receipt,false,true),meta(randomness),meta(request),meta(item,false,true),meta(sys()),...(unique?[meta(characterRegistryKey(c),false,true),meta(characterIdentityKey(c,item),false,true)]:[])])]};

}
// Prepare the entire reveal batch before requesting any signatures.
 // Use a single ORAO snapshot per polling round; no per-box waits or migration
 // prompts in a batch. All existing receipts stay independently recoverable.
async function hcPrepareRevealBatch(c,pending,status){
 const owner=c.owner.toString(),provider=walletProvider();
 hcWalletAssert(provider,c.owner);
 const read=p=>boxDeadline(p,12000,'Consulta Devnet demorou. Suas caixas continuam disponíveis.');
 if(!(await read(c.r.getGenesisHash())).startsWith('EtWTRABZaYq6iMfeYKouRu166VU2xqa1'))throw Error('Somente Devnet.');
 const receipts=pending.map(e=>pk(e.receipt));
 if(!receipts.length||receipts.length>10||new Set(pending.map(e=>e.receipt)).size!==receipts.length||pending.some(e=>![0,1].includes(e.kind)||e.kind!==pending[0].kind))throw Error('Selecione até 10 caixas do mesmo tipo.');
 const requestKeys=receipts.map(receipt=>dexP(c,enc('box-orao'),receipt.toBytes()));
 const [rows,requests,receiptDisc,requestDisc]=await Promise.all([read(c.r.getMultipleAccountsInfo(receipts,'confirmed')),read(c.r.getMultipleAccountsInfo(requestKeys,'confirmed')),disc('account:BoxReceipt'),disc('account:BoxOraoRequest')]);
 const active=[],already=[];
 for(let i=0;i<receipts.length;i++){
  const receipt=receipts[i],kind=pending[i].kind,rr=rows[i],ra=requests[i],request=requestKeys[i],item=dexP(c,enc('item'),receipt.toBytes());
  if(!rr||!rr.owner.equals(c.program)||rr.data.length!==59||!equal(rr.data.slice(0,8),receiptDisc)||!pk(rr.data.slice(8,40)).equals(c.owner)||rr.data[40]!==kind||![0,1].includes(rr.data[58]))throw Error('Recibo de caixa inválido. Nenhuma entrega enviada.');
  const validRequest=ra&&ra.owner.equals(c.program)&&[104,105].includes(ra.data.length)&&equal(ra.data.slice(0,8),requestDisc)&&pk(ra.data.slice(8,40)).equals(receipt);
  if(rr.data[58]===1){if(ra&&!validRequest)throw Error('Pedido ORAO inválido.');already.push({receipt,item,kind,unique:kind===0&&ra?.data.length===105});continue;}
  if(!validRequest)throw Error(pending[i].oldKey?'Existe uma caixa antiga que precisa ser recuperada individualmente antes da abertura em lote. Nenhuma entrega enviada.':'Pedido ORAO não localizado ou inválido. Atualize Minhas caixas. Nenhuma entrega enviada.');
  const seed=ra.data.slice(40,72),randomness=pk(ra.data.slice(72,104));
  if(!randomness.equals(oraoP(enc('orao-vrf-randomness-request'),seed)))throw Error('Conta ORAO inválida.');
  active.push({receipt,item,kind,request,seed,randomness,unique:kind===0&&ra.data.length===105});
 }
 const ready=new Set(),deadline=Date.now()+75000;
 while(ready.size<active.length&&Date.now()<deadline){
  hcWalletAssert(provider,c.owner);
  const remaining=active.filter(e=>!ready.has(e.receipt.toString()));
  let oracles=null;try{oracles=await read(c.r.getMultipleAccountsInfo(remaining.map(e=>e.randomness),'confirmed'));}catch{}
  if(oracles)for(let i=0;i<remaining.length;i++){
   const oracle=oracles[i],e=remaining[i];
   if(!oracle||!oracle.owner.equals(pk(ORAO_PID))||oracle.data.length<73||!equal(oracle.data.slice(0,8),Uint8Array.of(139,239,184,215,227,86,191,226)))continue;
   if(oracle.data[8]!==1)continue;
   if(oracle.data.length<137||!pk(oracle.data.slice(9,41)).equals(c.owner)||!equal(oracle.data.slice(41,73),e.seed))throw Error('Resultado ORAO inválido. Nenhuma entrega enviada.');
   ready.add(e.receipt.toString());
  }
  status('Sorteios ORAO confirmados: '+ready.size+'/'+active.length+' · aguardando os demais antes da assinatura única…');
  if(ready.size<active.length)await new Promise(resolve=>setTimeout(resolve,1800));
 }
 if(ready.size!==active.length)throw Error(ready.size+'/'+active.length+' sorteios concluídos. Os demais continuam pendentes no ORAO. Nenhuma entrega enviada. Atualize Minhas caixas e retome sem comprar novamente.');
 hcWalletAssert(provider,c.owner);
 const plans=[];
 for(const e of active){
  const ix=await dexIx(c,e.unique?'reveal_character_orao':'reveal_box_orao',[meta(c.owner,true,true),meta(c.config),meta(e.receipt,false,true),meta(e.randomness),meta(e.request),meta(e.item,false,true),meta(sys()),...(e.unique?[meta(characterRegistryKey(c),false,true),meta(characterIdentityKey(c,e.item),false,true)]:[])]);
  plans.push({...e,ixs:[ix]});
 }
 return {plans,already};
}
function hcSelectRevealBatch(entries,kind){
 if(![0,1].includes(kind))throw Error('Tipo de caixa inválido.');
 return entries.filter(e=>e.kind===kind).slice(0,10);
}
let boxShelfVersion=0;
async function refreshBoxShelf(){
 const out=document.getElementById('hcPendingBoxes');if(!out)return;
 if(connected&&!window.HC_MULTIPLAYER_LOGIN_READY?.()){out.textContent='Conclua a conexão da carteira para consultar as caixas.';return;}
 const version=++boxShelfVersion,owner=connected;
 if(out.dataset.owner!==(owner||'')){out.textContent='Buscando suas caixas…';out.dataset.owner=owner||'';}
 if(!owner){out.textContent='Conecte a carteira para ver suas caixas.';return;}
 const current=()=>version===boxShelfVersion&&out.isConnected&&connected===owner;
 try{
 const c=await context();
 const receipts=await boxDeadline(c.r.getProgramAccounts(c.program,{commitment:'confirmed',filters:[{dataSize:59},{memcmp:{offset:8,bytes:c.owner.toString()}}]}),15000,'Consulta de caixas demorou.');
 const receiptDisc=await disc('account:BoxReceipt');
 const pending=receipts.filter(r=>r.account.owner.equals(c.program)&&equal(r.account.data.slice(0,8),receiptDisc)&&r.account.data[58]===0&&[0,1].includes(r.account.data[40])).sort((a,b)=>a.pubkey.toString().localeCompare(b.pubkey.toString()));
 const groups=[[],[]],markers=[];
 for(let i=0;i<pending.length;i+=100){
  const keys=pending.slice(i,i+100).map(r=>dexP(c,enc('box-orao'),r.pubkey.toBytes()));
  markers.push(...await boxDeadline(c.r.getMultipleAccountsInfo(keys,'confirmed'),15000,'Consulta de sorteios demorou.'));
 }
 for(let i=0;i<pending.length;i++){const r=pending[i],d=r.account.data,marker=markers[i];
 let oldKey='';
 if(!marker){
 const requests=await c.r.getProgramAccounts(c.program,{commitment:'confirmed',filters:[{dataSize:184},{memcmp:{offset:8,bytes:r.pubkey.toString()}}]});
 const q=requests.find(q=>q.account.data.length===184&&q.account.owner.equals(c.program));
 if(q&&equal(q.account.data.slice(0,8),await disc('account:BoxRandomRequest')))oldKey=pk(q.account.data.slice(112,144)).toString();
 }
 const b=document.createElement('button');b.className='action';b.dataset.boxReveal=r.pubkey.toString();b.dataset.randomness=oldKey;b.dataset.kind=String(d[40]);b.textContent='Abrir caixa '+(d[40]===0?'CyberPunk':'Notebook');b.title=r.pubkey.toString();groups[d[40]].push(b);}
 if(current()){if(groups.some(g=>g.length)){
  const content=document.createDocumentFragment();
  for(let kind=0;kind<2;kind++){
   const entries=groups[kind];if(!entries.length)continue;
   const name=kind===0?'CyberPunks':'Notebooks';
   const section=document.createElement('div');section.style.cssText='display:flex;flex-direction:column;gap:8px;margin:12px 0';
   const title=document.createElement('strong');title.textContent=name+' · '+entries.length+' pendente(s)';section.append(title);
   if(entries.length>1){
    const all=document.createElement('button');all.type='button';all.className='action';all.dataset.boxOpenAll=String(kind);all.textContent='ABRIR '+Math.min(entries.length,10)+' '+name.toUpperCase();section.append(all);
   }
   const individual=document.createElement('details');const summary=document.createElement('summary');summary.textContent='Abrir individualmente';individual.append(summary,...entries);section.append(individual);
   if(entries.length===1){section.append(entries[0]);individual.remove();}
   content.append(section);
  }
  out.replaceChildren(content);
 }else out.textContent='Você ainda não tem caixas para abrir.';}
 }catch(err){if(current()){console.warn('Consulta de caixas:',err);out.textContent='Não foi possível carregar suas caixas. Tente atualizar.';}}
}
setInterval(()=>{const shelf=document.getElementById('hcPendingBoxes');if(shelf&&!document.hidden&&!busy)refreshBoxShelf();},30000);
body.addEventListener('click',async e=>{
 const btn=e.target.closest('[data-box-reveal]');if(!btn||busy)return;
 const kind=Number(btn.dataset.kind),scene=startBoxPresentation(kind);beginBusy("Abertura de caixa");btn.disabled=true;
 try{
 const {c,item,ixs,unique}=await prepareBoxOpening(pk(btn.dataset.boxReveal),btn.dataset.randomness?pk(btn.dataset.randomness):null,kind,scene);
 if(ixs.length)await sbBoxTx(c,ixs,[],undefined,scene.onSigning);
 const reward=await boxDeadline(readBoxReward(c,item,kind,unique),15000,'A abertura foi registrada. Consulte seu inventário.');
 scene.finish(reward);void syncWalletCity();
 }catch(err){scene.finish(null,err.message);}
 finally{busy=false;btn.disabled=false;void refreshBoxShelf();}
});
body.addEventListener('click',async e=>{
 const btn=e.target.closest('[data-box-open-all]');if(!btn||busy)return;
 const out=document.getElementById('hcPendingBoxes');if(!out)return;
 const kind=Number(btn.dataset.boxOpenAll);
 if(![0,1].includes(kind))return;
 const pending=hcSelectRevealBatch(Array.from(out.querySelectorAll('[data-box-reveal]'),b=>({receipt:b.dataset.boxReveal,oldKey:b.dataset.randomness,kind:Number(b.dataset.kind)})),kind);
 if(!pending.length)return;
 const owner=connected;beginBusy('Abrir caixas em lote');btn.disabled=true;const status=document.createElement('p');status.setAttribute('role','status');status.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere';out.before(status);
 const say=msg=>{status.textContent=msg;};let completed=[],attempted=[],error=null,c=null;
 try{
  say('Verificando caixas compradas e sorteios ORAO… Nenhum HC ou USDI será cobrado novamente.');
  c=await boxDeadline(context(),15000,'Carteira ou RPC indisponível.');if(c.owner.toString()!==owner)throw Error('Carteira alterada.');
  const {plans,already}=await hcPrepareRevealBatch(c,pending,say);
  completed=already.map(plan=>({plan,sig:null}));
  if(plans.length)await hcBuySignedBoxBatch(c,plans,say,(plan,sig)=>{completed.push({plan,sig});},sig=>{attempted.push(sig);},'abertura');
 }catch(err){const detail=String(err.message||err);error=/429|rate limit|too many requests/i.test(detail)?'RPC Devnet temporariamente ocupado (429). As caixas não confirmadas continuam disponíveis. Retome o mesmo lote depois que o limite liberar; não compre novamente.':detail;}
 try{
  const verified=[],unverified=[];
  if(c&&connected===owner){
   if(completed.length)try{
    const plans=completed.map(e=>e.plan);
    const rows=await boxDeadline(c.r.getMultipleAccountsInfo(plans.map(p=>p.item),'confirmed'),15000,'Consulte inventário.');
    const characters=plans.filter(p=>p.kind===0).map(p=>p.item);
    const profiles=characters.length?await boxDeadline(characterIdentities(c,characters),15000,'Consulte inventário.'):new Map();
    const results=await Promise.allSettled(plans.map((p,j)=>hcDecodeBoxReward(c,p.item,p.kind,p.unique,rows[j],profiles)));
    results.forEach((result,j)=>{if(result.status==='fulfilled')verified.push(result.value.name);else unverified.push(plans[j].item.toString());});
   }catch{unverified.push(...completed.map(e=>e.plan.item.toString()));}
  }
  const confirmedSigs=new Set(completed.map(e=>e.sig)),uncertain=attempted.filter(sig=>!confirmedSigs.has(sig));
  say(completed.length+'/'+pending.length+' caixas com abertura confirmada.'+(verified.length?'\n'+verified.join(' · '):'')+(unverified.length?'\nAlguns itens ainda não puderam ser consultados. Atualize o inventário.':'')+(error?'\n'+error:'')+(uncertain.length?'\nAssinaturas a conferir:\n'+uncertain.join('\n'):'')+'\nCaixas restantes permanecem em Minhas caixas. Não compre novamente.');
 }finally{busy=false;btn.disabled=false;void refreshBoxShelf();void syncWalletCity();}
});
body.addEventListener('click',async e=>{
 const btn=e.target.closest('[data-test-box],[data-box-batch]');if(!btn||busy)return;beginBusy("Compra de caixa");btn.disabled=true;
 const batch=btn.hasAttribute('data-box-batch');
 let signature=null,scene=null,stage='Preparando compra',confirmed=[],intended=0,submitted=null,batchAttempted=[];const status=document.createElement('p');status.setAttribute('role','status');status.style.cssText='color:#facc15;white-space:pre-wrap;overflow-wrap:anywhere';btn.parentElement.after(status);const progress=s=>{stage=s;status.textContent=s;};progress(stage);
 try{
 const selectedKind=Number(batch?btn.dataset.boxKind:btn.dataset.testBox);
 const quantity=batch?Number(btn.closest('[data-box-batch-panel]')?.querySelector('[data-box-quantity]')?.value):1;
 const kinds=hcBoxBatchKinds(selectedKind,quantity);intended=kinds.length;
 const currency=Number(batch?btn.dataset.boxBatch:btn.dataset.currency||0);
 if(![0,1].includes(currency)||kinds.some(k=>k!==0&&k!==1))throw Error('Caixa ou moeda inválida.');
 const c=await context(),P=solanaWeb3.PublicKey;
 if(c.paused||!await load(c))throw Error('Economia pausada ou jogador não cadastrado.');
 if(!(await c.r.getGenesisHash()).startsWith('EtWTRABZaYq6iMfeYKouRu166VU2xqa1')||c.mint.toString()!=='J2Uh2yB9FYjbAH9rCqC14sgRUvuiBtBnP4G6ZiCYPSua')throw Error('Somente Devnet de teste.');
 const pool=await dexPool(c,currency),mint=pool.mint;
 const token=pk('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'),ata=pk('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
 const pda=(...seeds)=>P.findProgramAddressSync(seeds,c.program)[0],account=o=>P.findProgramAddressSync([o.toBytes(),token.toBytes(),mint.toBytes()],ata)[0];
 const referral=pda(enc('referral'),c.config.toBytes(),c.owner.toBytes()),link=await c.r.getAccountInfo(referral,'confirmed');
 let ref=null;if(link){if(!link.owner.equals(c.program)||link.data.length!==72||!equal(link.data.slice(0,8),await disc('account:Referral'))||!new P(link.data.slice(8,40)).equals(c.owner))throw Error('Indicação inválida.');ref=new P(link.data.slice(40,72));}
 const source=pool.personal,ecosystem=account(c.treasury),affiliate=ref?account(ref):source,vault=pda(enc(currency===0?'reserve':'reserve-usdi'),c.config.toBytes()),usdi=pda(enc('usdi'),c.config.toBytes());
 const bal=await c.r.getTokenAccountBalance(source,'confirmed'),unit=currency===0?25000000000n:2500000n;if(BigInt(bal.value.amount)<unit*BigInt(kinds.length))throw Error('Saldo insuficiente no cofre pessoal para toda a quantidade selecionada.');
 const stock=await characterRegistryRead(c);if(!stock)throw Error('Registro dos CyberPunks ainda não inicializado pelo administrador. Nenhuma compra enviada.');if(stock.available<kinds.filter(k=>k===0).length)throw Error('Estoque de CyberPunks insuficiente para o lote. Nenhuma compra enviada.');
 const total=(kinds.length*(currency===0?25000:2.5)).toLocaleString('pt-BR')+(currency===0?' HC':' USDI');
 if(!batch&&!confirm('Comprar e abrir caixa de teste por '+total+' do saldo interno? Após a compra, o jogo solicitará a assinatura da entrega automaticamente. Custos do oráculo e da rede em SOL são adicionais.'))return;
 const plans=[];
 const oracleState=batch?await boxDeadline(c.r.getAccountInfo(oraoP(enc('orao-vrf-network-configuration')),'confirmed'),15000,'Configuração ORAO indisponível. Nenhuma compra enviada.'):null;
 if(batch&&!oracleState)throw Error('Configuração ORAO indisponível. Nenhuma compra enviada.');
 let lastReceipt=null;
 for(const kind of kinds){
 if(connected!==c.owner.toBase58()||walletProvider()?.publicKey?.toString()!==c.owner.toBase58())throw Error('Carteira alterada. Consulte Minhas caixas.');
 submitted=null;
 const order=crypto.getRandomValues(new Uint8Array(8)),receipt=pda(enc('box'),c.config.toBytes(),c.owner.toBytes(),order);
 const o=await oraoSetup(c,receipt,oracleState),ixs=[];
 for(const owner of [c.treasury,...(ref?[ref]:[])])ixs.push(new solanaWeb3.TransactionInstruction({programId:ata,keys:[meta(c.owner,true,true),meta(account(owner),false,true),meta(owner),meta(mint),meta(sys()),meta(token)],data:Uint8Array.of(1)}));
 const purchase=await dexIx(c,'buy_box_orao',[meta(c.owner,true,true),meta(c.config),meta(c.player),meta(referral),meta(usdi),meta(mint),meta(source,false,true),meta(vault,false,true),meta(ecosystem,false,true),meta(affiliate,false,true),meta(receipt,false,true),...o.keys,meta(token),meta(sys()),meta(characterRegistryKey(c),false,true)],[kind,currency,...order,...o.seed]);
 if(batch){plans.push({receipt,kind,ixs:[...ixs,purchase]});continue;}
 progress('Registrando sua compra…');signature=await sbBoxTx(c,[...ixs,purchase],[],progress,null,sig=>{submitted=sig;});
 confirmed.push({signature,receipt,kind});submitted=null;lastReceipt=receipt;
 }
 if(batch){
  await hcBuySignedBoxBatch(c,plans,msg=>progress(total+' · '+msg),(plan,sig)=>{confirmed.push({signature:sig,receipt:plan.receipt,kind:plan.kind});},sig=>{batchAttempted.push(sig);});
  progress(confirmed.length+' / '+intended+' caixas compradas e confirmadas. Abra todas em Minhas caixas.');void syncWalletCity();return;
 }
 const kind=kinds[0],receipt=lastReceipt;
 progress('Compra confirmada. Abrindo sua caixa…');
 if(connected!==c.owner.toBase58()||walletProvider()?.publicKey?.toString()!==c.owner.toBase58())throw Error('Carteira alterada. Retome a caixa com a carteira compradora.');
 scene=startBoxPresentation(kind);
 scene.setStatus('Compra confirmada. Sorteando raridade…');
 const opening=await prepareBoxOpening(receipt,null,kind,scene);
 if(!opening.c.owner.equals(c.owner))throw Error('Carteira alterada. Retome a caixa com a carteira compradora.');
 if(opening.ixs.length)await sbBoxTx(opening.c,opening.ixs,[],undefined,scene.onSigning);
 const reward=await boxDeadline(readBoxReward(opening.c,opening.item,kind,kind===0),15000,'Entrega enviada. Consulte o inventário antes de retomar.');
 scene.finish(reward);progress('Compra e abertura confirmadas: '+reward.name);void syncWalletCity();
 }catch(err){const reason=String(err.message||err);const recovery=confirmed.length?'\n'+confirmed.length+'/'+intended+' compras confirmadas.\n'+confirmed.map(x=>x.signature).join('\n')+'\nConfira Minhas caixas e o inventário. Não repita as compras confirmadas.':'';const unresolved=batchAttempted.filter(sig=>!confirmed.some(x=>x.signature===sig));const uncertain=(submitted||unresolved.length)?'\nEnvios a conferir: '+[...(submitted?[submitted]:[]),...unresolved].join('\n')+'\nNão repita antes de verificar a confirmação.':'';if(scene)scene.finish(null,reason+recovery+uncertain);const msg=stage+' — '+reason+recovery+uncertain;status.textContent=msg;status.style.color='#fca5a5';console.error('HC box purchase/open',err);if(!scene&&!batch)toast(msg);}finally{busy=false;btn.disabled=false;void refreshBoxShelf();if(batch)void syncWalletCity();}
});


const adminBeforeUsdi=data.admin[1];data.admin[1]=()=>adminBeforeUsdi()+(isCreator()?'<section><h2>USDI · Mint SPL de teste</h2><p>O registro é permanente. Use um mint SPL clássico exclusivo da Devnet, com seis casas decimais. Não é uma ponte com a USDI de outras redes.</p><div class="item"><div><strong>Criar USDI na Devnet</strong><p>Cria um token SPL de 6 decimais, registra o mint e cria a reserva em uma única transação. A oferta de teste vai para sua carteira administrativa. Sem emissão adicional nem congelamento. Não representa dólares lastreados.</p><label for="hcUsdiSupply">Oferta inicial inteira de teste (USDI)</label><input id="hcUsdiSupply" inputmode="numeric" autocomplete="off" placeholder="Informe a quantidade"><button type="button" class="action dex-primary" data-usdi-admin="create">CRIAR E REGISTRAR USDI</button></div></div><label for="hcUsdiMint">Ou registrar um mint existente</label><input id="hcUsdiMint" placeholder="Endereço público do mint USDI"><button class="action" data-usdi-admin="load">Consultar USDI e reservas</button><button class="action" data-usdi-admin="init">Registrar mint e criar reserva (pausado)</button><p id="hcUsdiAdminStatus" role="status" aria-live="polite" style="white-space:pre-wrap;overflow-wrap:anywhere">Informe a oferta inicial sem pontos ou vírgulas. Pause a economia antes de criar.</p><button class="action" data-open="liquidity">Administrar pools</button></section>':'');
body.addEventListener('click',async e=>{const b=e.target.closest('[data-usdi-admin]');if(!b)return;const out=document.getElementById('hcUsdiAdminStatus');if(!out)return;if(busy){out.textContent='Outra operação em andamento. Aguarde sua conclusão.';return;}beginBusy("Configuração USDI");b.disabled=true;let stage='Consultando configuração',sig='',proposed='';out.textContent=stage+'…';try{
 const c=await context();if(!isCreator()||!c.owner.equals(c.admin)||!(await c.r.getGenesisHash()).startsWith('EtWTRABZaYq6iMfeYKouRu166VU2xqa1'))throw Error('Somente administração Devnet');
 const usdi=dexP(c,enc('usdi'),c.config.toBytes()),reserve=dexP(c,enc('reserve-usdi'),c.config.toBytes());
 if(b.dataset.usdiAdmin==='create'){
 if(!c.paused)throw Error('Pause a economia antes de criar o USDI.');
 if(await c.r.getAccountInfo(usdi,'confirmed')){const p=await dexPool(c,1),balance=await c.r.getTokenAccountBalance(reserve,'confirmed');document.getElementById('hcUsdiMint').value=p.mint.toBase58();out.textContent='USDI já registrada: '+p.mint.toBase58()+' | Reserva: '+amount(BigInt(balance.value.amount))+' USDI. Não é necessário criar novamente.';return;}
 const raw=document.getElementById('hcUsdiSupply').value.trim();
 if(!/^[1-9][0-9]{0,12}$/.test(raw))throw Error('Informe uma oferta inicial inteira positiva de até 13 dígitos.');
 const units=BigInt(raw)*1000000n,token=dexToken(),ataProgram=pk('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
 stage='Preparando criação';out.textContent=stage+'…';const mint=solanaWeb3.Keypair.generate(),address=mint.publicKey;proposed=address.toBase58();
 const [ata]=solanaWeb3.PublicKey.findProgramAddressSync([c.owner.toBytes(),token.toBytes(),address.toBytes()],ataProgram);
 const rent=await c.r.getMinimumBalanceForRentExemption(82);
 const ix=(programId,keys,data)=>new solanaWeb3.TransactionInstruction({programId,keys,data:Uint8Array.from(data)});
 if(!confirm('DEVNET: criar '+raw+' USDI de teste, com oferta fixa e sem autoridade de congelamento. Registrar permanentemente o mint '+address.toBase58()+' no HackerCity, criar sua reserva e enviar a oferta para sua carteira administrativa? Sem lastro real. Custos de rede e aluguel se aplicam.'))return;
 if(!isCreator()||walletProvider()?.publicKey?.toString()!==c.owner.toString())throw Error('Carteira mudou.');
 const latest=await c.r.getLatestBlockhash('confirmed');
 const tx=new solanaWeb3.Transaction({feePayer:c.owner,blockhash:latest.blockhash,lastValidBlockHeight:latest.lastValidBlockHeight}).add(
 solanaWeb3.SystemProgram.createAccount({fromPubkey:c.owner,newAccountPubkey:address,lamports:rent,space:82,programId:token}),
 ix(token,[meta(address,false,true)],[20,6,...c.owner.toBytes(),0]),
 ix(ataProgram,[meta(c.owner,true,true),meta(ata,false,true),meta(c.owner),meta(address),meta(sys()),meta(token)],[1]),
 ix(token,[meta(address,false,true),meta(ata,false,true),meta(c.owner,true)],[7,...dexU64(units)]),
 ix(token,[meta(address,false,true),meta(c.owner,true)],[6,0,0]),
 await dexIx(c,'initialize_usdi',[meta(c.owner,true,true),meta(c.config),meta(address),meta(usdi,false,true),meta(reserve,false,true),meta(token),meta(sys()),meta(dexRent())])
 );
 hcPrepareLegacy(tx,walletProvider());stage='Verificando saldo e simulando';out.textContent=stage+'…';
 const [balance,ataRent,configRent,fee]=await Promise.all([c.r.getBalance(c.owner,'confirmed'),c.r.getMinimumBalanceForRentExemption(165),c.r.getMinimumBalanceForRentExemption(40),c.r.getFeeForMessage(tx.compileMessage(),'confirmed')]);
 const needed=rent+2*ataRent+configRent+(fee.value??10000);
 if(balance<needed)throw Error('SOL Devnet insuficiente na carteira externa. Necessário aproximadamente '+(needed/1e9).toFixed(6)+' SOL; disponível '+(balance/1e9).toFixed(6)+' SOL.');
 const sim=await c.r.simulateTransaction(tx);if(sim.value.err)throw Error(JSON.stringify(sim.value.err)+'\n'+(sim.value.logs||[]).slice(-12).join('\n'));
 if(walletProvider()?.publicKey?.toString()!==c.owner.toString())throw Error('Carteira mudou.');
 const fresh=await c.r.getLatestBlockhash('confirmed');tx.recentBlockhash=fresh.blockhash;tx.lastValidBlockHeight=fresh.lastValidBlockHeight;
 hcPrepareLegacy(tx,walletProvider());tx.partialSign(mint);stage='Assinatura da carteira';
 out.textContent='Mint proposto: '+address.toBase58()+' · Aguardando assinatura da carteira.';
 const signed=await hcSignWallet(tx,c.owner);
 stage='Envio à Devnet';sig=await c.r.sendRawTransaction(signed.serialize(),{preflightCommitment:'confirmed',maxRetries:3});
 out.textContent='Transação enviada: '+sig+' | Mint: '+address.toBase58();
 stage='Confirmação na Devnet';const result=await c.r.confirmTransaction({...fresh,signature:sig},'confirmed');
 if(result.value.err)throw Error('Criação falhou: '+sig);
 stage='Verificação do mint e reservas';const info=await c.r.getParsedAccountInfo(address,'confirmed'),m=info.value?.data?.parsed?.info,p=await dexPool(c,1);
 if(!info.value?.owner.equals(token)||m?.decimals!==6||m.supply!==units.toString()||m.mintAuthority!==null||m.freezeAuthority!==null||!p.mint.equals(address))throw Error('Verificação requer revisão: '+sig);
 const [walletBalance,reserveBalance]=await Promise.all([c.r.getTokenAccountBalance(ata,'confirmed'),c.r.getTokenAccountBalance(reserve,'confirmed')]);
 if(walletBalance.value.amount!==units.toString()||reserveBalance.value.amount!=='0')throw Error('Saldos requerem revisão: '+sig);
 const input=document.getElementById('hcUsdiMint');if(input)input.value=address.toBase58();
 out.textContent='USDI criado e registrado na Devnet. Mint: '+address.toBase58()+' | Oferta na carteira: '+raw+' USDI | Reserva: 0 USDI | Transação: '+sig;
 return;
 }
 if(b.dataset.usdiAdmin==='init'){
 if(!c.paused)throw Error('Pause a economia antes de registrar');if(await c.r.getAccountInfo(usdi))throw Error('USDI já registrada');
 const mint=pk(document.getElementById('hcUsdiMint').value.trim()),a=await c.r.getParsedAccountInfo(mint),m=a.value?.data?.parsed;
 if(mint.equals(c.mint)||!a.value?.owner.equals(dexToken())||m?.type!=='mint'||m.info.decimals!==6||!m.info.isInitialized)throw Error('Mint SPL de teste inválido');
 if(!confirm('Registro permanente na Devnet: '+mint.toString()+'?'))return;
 await dexTx(c,[await dexIx(c,'initialize_usdi',[meta(c.owner,true,true),meta(c.config),meta(mint),meta(usdi,false,true),meta(reserve,false,true),meta(dexToken()),meta(sys()),meta(dexRent())])]);
 }
 const p=await dexPool(c,1);const balance=await c.r.getTokenAccountBalance(reserve,'confirmed');out.textContent='USDI: '+p.mint.toString()+' | Reserva: '+amount(BigInt(balance.value.amount))+' USDI';
 }catch(e){const logs=Array.isArray(e.logs)?'\n'+e.logs.slice(-12).join('\n'):'';out.textContent=stage+': '+(e.message||String(e))+logs+(proposed?'\nMint proposto: '+proposed:'')+(sig?'\nTransação: '+sig+'\nConsulte USDI e reservas antes de tentar novamente.':'');console.error('USDI admin',e);}finally{busy=false;b.disabled=false;}});


 // ORAO commissions are verified from successful purchase instructions and actual SPL transfers.
 function hcDecode58(raw){
  const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';let n=0n;
  for(const ch of raw){const digit=alphabet.indexOf(ch);if(digit<0)throw Error('Base58 inválido');n=n*58n+BigInt(digit);}
  const bytes=[];while(n){bytes.unshift(Number(n&255n));n>>=8n;}for(const ch of raw){if(ch!=='1')break;bytes.unshift(0);}return Uint8Array.from(bytes);
 }

 // Read each purchase transaction individually; public RPCs may reject batched requests.
 async function hcCommissionRead(fn){
  try{return await fn();}catch(err){if(!/429|rate.limit|too many|503|fetch|timeout/i.test(String(err.message||err)))throw err;await new Promise(r=>setTimeout(r,1200));return await fn();}
 }
 async function hcOraoCommissionPage(c,k,mint,limit=25){
  const token=dexToken(),ataProgram=pk('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
  const dest=solanaWeb3.PublicKey.findProgramAddressSync([c.owner.toBytes(),token.toBytes(),mint.toBytes()],ataProgram)[0];
  const d=await disc('global:buy_box_orao'),entries=[],seen=new Set(),issues=[];let partial=false;
  const expected=k===0?2500000000n:250000n;
  const read=async signature=>{
   if(seen.has(signature))return;seen.add(signature);
   let tx;try{tx=await hcCommissionRead(()=>c.r.getParsedTransaction(signature,{commitment:'confirmed',maxSupportedTransactionVersion:0}));}catch(err){partial=true;issues.push(String(err.message||err));return;}
   if(!tx||!tx.meta){partial=true;issues.push('Transação indisponível: '+signature.slice(0,8));return;}if(tx.meta.err)return;
   const instructions=tx.transaction.message.instructions;
   for(let ixIndex=0;ixIndex<instructions.length;ixIndex++){
    const ix=instructions[ixIndex];
    if(ix.programId.toString()!==c.program.toString()||!ix.data||!Array.isArray(ix.accounts))continue;
    let raw;try{raw=hcDecode58(ix.data);}catch{continue;}
    if(raw.length!==50||!equal(raw.slice(0,8),d)||raw[8]>1||raw[9]!==k||ix.accounts.length<11)continue;
    const a=ix.accounts.map(x=>x.toString()),buyer=pk(a[0]);
    if(a[1]!==c.config.toString()||a[5]!==mint.toString()||a[9]!==dest.toString()||buyer.equals(c.owner))continue;
    if(a[3]!==dexP(c,enc('referral'),c.config.toBytes(),buyer.toBytes()).toString()||a[10]!==dexP(c,enc('box'),c.config.toBytes(),buyer.toBytes(),raw.slice(10,18)).toString())continue;
    const transfers=tx.meta.innerInstructions?.find(x=>x.index===ixIndex)?.instructions;
    if(!transfers){partial=true;issues.push('Transferências internas indisponíveis');continue;}
    const paid=transfers.some(x=>{const p=x.parsed,info=p?.info;return x.programId.toString()===token.toString()&&p?.type==='transferChecked'&&info?.source===a[6]&&info?.destination===dest.toString()&&info?.mint===mint.toString()&&info?.authority===c.config.toString()&&info?.tokenAmount?.amount===expected.toString()&&Number(info?.tokenAmount?.decimals)===6;});
    if(paid)entries.push({n:expected,k,receipt:pk(a[10]),signature});
    else {partial=true;issues.push('Compra localizada sem transferência de comissão verificável: '+signature.slice(0,8));}
   }
  };
  try{const rows=await hcCommissionRead(()=>c.r.getSignaturesForAddress(dest,{limit},'confirmed'));partial=rows.length===limit;for(const row of rows)if(!row.err)await read(row.signature);}catch(err){partial=true;issues.push(String(err.message||err));}
  // Independent receipt path: use canonical referrals and their box receipts, not wallet balances.
  try{
   const rd=await disc('account:Referral'),bd=await disc('account:BoxReceipt');
   const links=await hcCommissionRead(()=>c.r.getProgramAccounts(c.program,{commitment:'confirmed',filters:[{dataSize:72},{memcmp:{offset:40,bytes:c.owner.toBase58()}}]}));
   const owners=links.filter(x=>equal(x.account.data.slice(0,8),rd)&&dexP(c,enc('referral'),c.config.toBytes(),x.account.data.slice(8,40)).equals(x.pubkey)).map(x=>pk(x.account.data.slice(8,40)));
   if(owners.length>10)partial=true;
   let count=0;
   for(const buyer of owners.slice(0,10)){
    const boxes=await hcCommissionRead(()=>c.r.getProgramAccounts(c.program,{commitment:'confirmed',filters:[{dataSize:59},{memcmp:{offset:8,bytes:buyer.toBase58()}}]}));
    for(const box of boxes){
     const data=box.account.data;if(!equal(data.slice(0,8),bd)||data[41]!==k||!dexP(c,enc('box'),c.config.toBytes(),buyer.toBytes(),data.slice(42,50)).equals(box.pubkey)||entries.some(e=>e.receipt.equals(box.pubkey)))continue;
     if(count++>=limit){partial=true;break;}
     const rows=await hcCommissionRead(()=>c.r.getSignaturesForAddress(box.pubkey,{limit:8},'confirmed'));
     if(rows.length===8)partial=true;
     for(const row of rows.reverse()){if(!row.err)await read(row.signature);if(entries.some(e=>e.receipt.equals(box.pubkey)))break;}
    }
    if(count>=limit)break;
   }
  }catch(err){partial=true;issues.push(String(err.message||err));}
  return {entries,partial,issues:[...new Set(issues)].slice(0,3)};
 }

 body.addEventListener('click',async e=>{
  const b=e.target.closest('[data-commission-load]');if(!b||busy)return;const out=document.getElementById('hcCommissionHistory');if(!out)return;beginBusy("Consulta de comissões");b.disabled=true;out.textContent='Consultando pagamentos na Devnet…';try{
   const c=await context(),entries=[],issues=[];let partial=false;
   try{
    const d=await disc('account:BoxRandomRequest'),rd=await disc('account:BoxReceipt'),rows=await c.r.getProgramAccounts(c.program,{commitment:'confirmed',filters:[{dataSize:184},{memcmp:{offset:144,bytes:c.owner.toString()}}]});
    for(const row of rows){const v=row.account.data;if(!equal(v.slice(0,8),d)||!pk(v.slice(144,176)).equals(c.owner)||!dexP(c,enc('box-random'),v.slice(112,144)).equals(row.pubkey))continue;const receipt=pk(v.slice(8,40)),a=await c.r.getAccountInfo(receipt,'confirmed');if(!a||!a.owner.equals(c.program)||a.data.length!==59||!equal(a.data.slice(0,8),rd)||a.data[41]>1||!dexP(c,enc('box'),c.config.toBytes(),a.data.slice(8,40),a.data.slice(42,50)).equals(receipt))continue;const n=new DataView(v.buffer,v.byteOffset,v.byteLength).getBigUint64(176,true);if(n>0n)entries.push({n,k:a.data[41],receipt});}
   }catch(err){partial=true;issues.push('Switchboard: '+String(err.message||err));}
   for(const k of [0,1]){try{const p=await dexPool(c,k),page=await hcOraoCommissionPage(c,k,p.mint);entries.push(...page.entries);partial=partial||page.partial;issues.push(...page.issues.map(x=>dexNames[k]+': '+x));}catch(err){partial=true;issues.push(dexNames[k]+': '+String(err.message||err));}}
   if(!out.isConnected||connected!==c.owner.toString())return;
   const totals=[0n,0n],seen=new Set(),unique=[];for(const x of entries){const key=x.receipt.toString();if(seen.has(key))continue;seen.add(key);totals[x.k]+=x.n;unique.push(x);}
   out.replaceChildren();
   const summary=document.createElement('h3');summary.textContent='Comissões identificadas';out.append(summary);
   const metrics=document.createElement('div');metrics.className='stats';
   for(const k of [0,1]){const card=document.createElement('div');card.className='stat';const label=document.createElement('small');label.textContent=dexNames[k]+' recebidos';const value=document.createElement('b');value.textContent=amount(totals[k]);card.append(label,value);metrics.append(card);}out.append(metrics);
   const note=document.createElement('p');note.className='muted';note.textContent=partial?'Consulta parcial. Alguns pagamentos podem não aparecer.':'Pagamentos recentes, não o saldo da carteira.';out.append(note);
   if(!unique.length){const empty=document.createElement('p');empty.textContent='Nenhuma comissão encontrada nesta consulta.';out.append(empty);}
   const details=document.createElement('details');details.className='hc-menu-details';const title=document.createElement('summary');title.textContent='Limites da consulta';const info=document.createElement('small');info.textContent='ORAO: últimas 25 transações por conta de token e até 25 recibos por moeda, de até 10 indicados. Inclui recibos antigos do Switchboard. O histórico pode não abranger todos os pagamentos.';details.append(title,info);if(issues.length){const detail=document.createElement('p');detail.textContent='Detalhes técnicos: '+issues.slice(0,4).join(' | ');details.append(detail);}out.append(details);
   for(const x of unique){const p=document.createElement('div');p.className='item';p.textContent='+'+amount(x.n)+' '+dexNames[x.k]+' · Comissão de caixa';p.title=x.receipt.toString();if(x.signature){const a=document.createElement('a');a.href='https://explorer.solana.com/tx/'+x.signature+'?cluster=devnet';a.target='_blank';a.rel='noopener noreferrer';a.textContent=' Ver pagamento';p.append(a);}out.append(p);}
  }catch(err){out.textContent=String(err.message||err);}finally{busy=false;b.disabled=false;}
 });

 // Shop ownership is read from a separate on-chain PDA, never localStorage.
 const hcShopCatalog=[['Kit de ferramentas',510n],['Servidor',1020n],['Laboratório adicional',51000n]];
 const hcShopArt=(i)=>{const x=(i%4)*96,y=Math.floor(i/4)*96;return '<div class="hc-shop-art-frame" aria-hidden="true"><svg class="hc-shop-art" xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="'+x+' '+y+' 96 96" preserveAspectRatio="xMidYMid meet" focusable="false"><image href="assets/loja/catalogo.webp" x="0" y="0" width="384" height="288" preserveAspectRatio="none"/></svg></div>';};
 const hcShopPanel=()=>'<h3>Equipamentos e infraestrutura · Devnet</h3><p>Compre com HC do jogo. Preços incluem taxa de 2%. Laboratório inicial: 4 posições grátis. Cada expansão libera mais 4 posições e +2% de produção, até 24 posições.</p>'+'<div class="hc-illustrated-shop hc-shop-hc">'+hcShopCatalog.map(([name,total],i)=>'<article class="hc-shop-card">'+hcShopArt(i)+'<h3>'+name+'</h3><p class="hc-shop-benefit">'+['+0,5% mineração · 20% de desconto na manutenção','+1% mineração','+4 slots · +2% mineração'][i]+'</p><strong>'+(i===2?'51.000 HC iniciais':total+' HC')+'</strong>'+(i===2?'<small>Preço dobra a cada expansão</small>':'')+'<button type="button" class="action" data-hc-shop-buy="'+i+'">Comprar</button></article>').join('')+'</div>'+'<div class="hc-section-head"><h3>Meu patrimônio</h3><button class="action hc-quiet" data-hc-shop-load>↻ Atualizar</button></div><p id="hcShopStatus" role="status">Carregando patrimônio…</p><button class="action" data-open="inventory">Equipe</button><button class="action" data-open="premium">Loja premium · SOL</button>';
 data.shop=['Loja · Equipamentos',hcShopPanel];
 const hcBasePanel=data.properties[1];data.properties[1]=()=>hcBasePanel()+'<button class="action" data-open="shop">Expandir base</button><button class="action" data-open="premium">Propriedades premium</button>';
 const hcInventoryPanel=data.inventory[1];data.inventory[1]=()=>hcInventoryPanel()+'<button class="action" data-open="shop">Ver infraestrutura</button>';
 async function hcShopRead(c,shop){
   const a=await c.r.getAccountInfo(shop,'confirmed');if(!a)return null;
   const d=a.data;if(!a.owner.equals(c.program)||d.length!==84||!equal(d.slice(0,8),await disc('account:ShopInventory'))||!pk(d.slice(8,40)).equals(c.owner)||!pk(d.slice(40,72)).equals(c.config))throw Error('Patrimônio inválido');
   const v=new DataView(d.buffer,d.byteOffset,d.byteLength);return [v.getUint32(72,true),v.getUint32(76,true),v.getUint32(80,true)];
 }
 function hcShopSummary(counts,p,upgraded){
   const [tools,server,n]=counts||[0,0,0],fmt=x=>x.toLocaleString('pt-BR');
   const owned='Kit de ferramentas: '+tools+' · Servidor: '+server+' · Laboratório adicional: '+n;
   const next=n<5?'Próximo laboratório: '+(51000n*2n**BigInt(n)).toLocaleString('pt-BR')+' HC':'Todas as expansões adquiridas';
   if(!upgraded)return owned+' | Novo sistema de laboratórios aguarda upgrade.';
   const labs=p?.labs,b=p?.bonuses;
   if(labs==null||!b)return owned+' | '+(4+4*n)+' slots após ativação | Bônus ativos ainda não verificados | '+next;
   const kit=b.tools?0.5:0,sv=b.server?1:0,lab=2*labs;
   const mismatch=!!tools!==b.tools||!!server!==b.server||n!==labs;
   return owned+' | '+(4+4*labs)+' slots ativos | Bônus de infraestrutura: Kit +'+fmt(kit)+'% · Servidor +'+fmt(sv)+'% · Laboratórios +'+fmt(lab)+'% · Total +'+fmt(kit+sv+lab)+'%'+(mismatch?' | Patrimônio e bônus divergentes; consulte a Devnet antes de comprar novamente.':'')+' | '+next;
 }
 let hcShopReadEpoch=0,hcShopQuote=null;
 body.addEventListener('click',async e=>{
   const b=e.target.closest('[data-hc-shop-buy],[data-hc-shop-load]');if(!b)return;
   const buying=b.hasAttribute('data-hc-shop-buy'),out=document.getElementById('hcShopStatus');if(!out)return;
   if(busy){if(buying)toast(busyMessage());return;}
   const ownerId=connected;
   if(!ownerId){out.textContent='Conecte a carteira.';return;}
   const k=buying?Number(b.dataset.hcShopBuy):-1;
   let quote=null;
   if(buying){
     if(!Number.isInteger(k)||k<0||k>=hcShopCatalog.length){out.textContent='Item inválido.';return;}
     const [name,base]=hcShopCatalog[k];
     if(k===2){
       if(hcShopQuote?.owner!==ownerId){out.textContent='Consulte o patrimônio para confirmar o preço da próxima expansão.';return;}
       if(hcShopQuote.count>=5){out.textContent='Limite de cinco expansões atingido.';return;}
       quote=base*2n**BigInt(hcShopQuote.count);
     }else quote=base;
     if(!confirm('Comprar '+name+' por '+quote.toLocaleString('pt-BR')+' HC? Custos de rede adicionais em SOL.'))return;
     beginBusy('Compra na loja HC');
   }
   const epoch=++hcShopReadEpoch;
   b.disabled=true;
   let signature=null;
   const current=()=>epoch===hcShopReadEpoch&&connected===ownerId&&out.isConnected;
   const progress=message=>{if(current())out.textContent=message;};
   const read=(promise,label,ms=12000)=>boxDeadline(promise,ms,label+' demorou.');
   try{
     progress(buying?'Preparando compra…':'Consultando patrimônio e bônus ativos…');
     const c=await read(context(),'Conexão com a Devnet',18000),shop=dexP(c,enc('shop'),c.player.toBytes());
     const [network,initial,inventory]=await Promise.all([
       read(c.r.getGenesisHash(),'Identificação da rede'),read(load(c),'Consulta de jogador',30000),read(hcShopRead(c,shop),'Consulta de patrimônio')
     ]);
     if(!current())return;
     if(!network.startsWith('EtWTRABZaYq6iMfeYKouRu166VU2xqa1')||!initial)throw Error('Conta Devnet registrada necessária');
     hcWalletAssert(walletProvider(),c.owner);
     let p=initial,counts=inventory,upgraded=p.labs!=null;
     hcShopQuote={owner:ownerId,count:counts?.[2]||0};
     if(buying){
       if(c.paused)throw Error('Economia pausada');
       const count=counts?.[k]||0;
       if(k===2&&count>=5)throw Error('Limite de cinco expansões atingido.');
       if(k<2&&count>0)throw Error('Item já adquirido; bônus não acumulável.');
       const [name,base]=hcShopCatalog[k],total=k===2?base*2n**BigInt(count):base;
       if(total!==quote)throw Error('Preço atualizado: '+total.toLocaleString('pt-BR')+' HC. Confira e clique em Comprar novamente. Nenhum pagamento enviado.');
       const source=dexP(c,enc('personal'),c.player.toBytes()),reserve=dexP(c,enc('reserve'),c.config.toBytes());
       // Available HC is enforced by purchase_shop and transaction simulation.
       if(!current())return;
       const order=crypto.getRandomValues(new Uint8Array(8)),receipt=dexP(c,enc('shop-receipt'),c.player.toBytes(),order);
       const owner=meta(c.owner,true,true),config=meta(c.config),w=x=>meta(x,false,true),system=meta(sys());
       const ready=p.labs!=null&&!!p.bonuses&&!!p.cycle;
       let extra;
       if(ready){
         if(!!(counts?.[0])!==p.bonuses.tools||!!(counts?.[1])!==p.bonuses.server||(counts?.[2]||0)!==p.labs)throw Error('Patrimônio e bônus divergentes. Nenhuma compra enviada.');
         extra=[meta(laboratoryKey(c),false,true),meta(bonusKey(c),false,true),meta(cycleKey(c),false,true)];
       }else{
         progress('Verificando ativação das contas de mineração…');
         if(!await cycleMode(c))throw Error('Contrato sem suporte aos bônus de infraestrutura. Nenhuma compra enviada.');
         extra=await laboratoryMetas(c,true,true);
         if(extra.length!==3)throw Error('Bônus ainda não ativados. Nenhuma compra do item enviada.');
       }
       if(!current())return;
       hcWalletAssert(walletProvider(),c.owner);
       const expected=new Uint8Array(4);new DataView(expected.buffer).setUint32(0,count,true);
       const ixs=[];if(!counts)ixs.push(await dexIx(c,'initialize_shop',[owner,config,meta(c.player),w(shop),system]));
       ixs.push(await dexIx(c,'purchase_shop',[owner,config,w(c.player),w(shop),meta(c.mint),w(source),w(reserve),w(receipt),meta(dexToken()),system,...extra],[k,...order,...expected]));
       progress('Preparando assinatura da compra de '+name+'…');
       try{signature=await dexTx(c,ixs,progress);}catch(err){
         if(/Simulação:.*(?:InsufficientReserve|"Custom":6008)/i.test(String(err.message||err)))throw Error('Saldo HC interno insuficiente para comprar '+name+'. Nenhum pagamento enviado.');
         throw err;
       }
       progress('Compra confirmada: '+signature+' | Atualizando bônus…');
       [counts,p]=await Promise.all([read(hcShopRead(c,shop),'Consulta de patrimônio após pagamento'),read(load(c),'Consulta de bônus após pagamento',30000)]);
       if(!current())return;
       if(!counts||counts[k]!==count+1)throw Error('Patrimônio ainda não confirmado; consulte o recibo '+receipt.toString()+' antes de repetir.');
       if(!p||!p.bonuses||p.labs==null||(k===0&&!p.bonuses.tools)||(k===1&&!p.bonuses.server)||(k===2&&p.labs!==count+1))throw Error('Bônus do item ainda não confirmado.');
       upgraded=true;hcShopQuote={owner:ownerId,count:counts[2]};
     }
     progress((signature?'Compra confirmada: '+signature+' | ':'')+hcShopSummary(counts,p,upgraded));
     if(buying)void syncWalletCity();
   }catch(err){progress((signature?'Transação confirmada: '+signature+' | Não repita a compra sem consultar o patrimônio. | ':'')+String(err.message||err));}
   finally{if(buying)busy=false;b.disabled=false;}
 });

 // Read authoritative premium receipts, including VIP validity from the last purchase.
 async function hcPremiumReceipts(c){
   const d=await disc('account:Receipt'),rows=await c.r.getProgramAccounts(c.program,{commitment:'confirmed',filters:[{dataSize:97},{memcmp:{offset:8,bytes:c.owner.toBase58()}},{memcmp:{offset:40,bytes:c.config.toBase58()}}]});
   return rows.flatMap(row=>{const a=row.account.data;if(!equal(a.slice(0,8),d)||a[72]>=7||!dexP(c,enc('receipt'),c.config.toBytes(),c.owner.toBytes(),a.slice(73,81)).equals(row.pubkey))return [];const v=new DataView(a.buffer,a.byteOffset,a.byteLength);return [{key:row.pubkey.toString(),item:a[72],total:v.getBigUint64(81,true),time:v.getBigInt64(89,true)}];});
 }
 function hcPremiumTotal(item){return BigInt(item[2])+BigInt(item[2])/50n;}
 async function premiumBonusMetas(c){if(!await cycleMode(c))throw Error('Compras premium serão liberadas após o upgrade de bônus. Nenhum pagamento realizado.');return laboratoryMetas(c,false,true);}
 function hcPremiumOwned(i){return cityChainOwner===connected&&!!cityChainPlayer?.premium[i];}
 data.premium=['Loja premium · SOL',()=>'<p>Devnet · 80% do preço base para a carteira de recompra, 20% para tesouraria, mais taxa de 2%. A transferência não executa automaticamente a recompra de HC.</p><p>SOL na carteira: <strong>'+($('solBalance').textContent||'—')+'</strong></p><div class="premium-grid">'+premiumCatalog.map(([id,name,price,desc],i)=>'<article class="premium-item hc-shop-card">'+hcShopArt(i+3)+'<h3>'+name+'</h3><p>'+desc+'</p><p class="hc-shop-benefit">+'+[5,15,2.5,7.5,3,1,30][i].toLocaleString('pt-BR')+'% mineração'+(i===6?' · 30 dias':'')+'</p><strong>'+dexFmt(hcPremiumTotal(premiumCatalog[i]),2)+' SOL</strong><button class="action" data-action="premium:'+id+'" '+(i!==6&&hcPremiumOwned(i)?'disabled':'')+'>'+(i!==6&&hcPremiumOwned(i)?'Adquirido':i===6?'Comprar / renovar':'Comprar')+'</button></article>').join('')+'</div><button class="action" data-hc-premium-load>↻ Atualizar patrimônio</button><div id="hcPremiumStatus" role="status" aria-live="polite"></div><button class="action" data-open="buyback">Histórico de compras</button>'];
 data.buyback=['Compras premium · Devnet',()=>'<p>Suas compras premium. O histórico não comprova recompra de HC.</p><button class="action" data-hc-premium-load>↻ Atualizar histórico</button><div id="hcPremiumStatus" role="status" aria-live="polite"></div>'];
 const hcPremiumInventory=data.inventory[1];data.inventory[1]=()=>hcPremiumInventory()+'<button class="action" data-open="premium">Ver itens premium</button>';
 body.addEventListener('click',async e=>{const b=e.target.closest('[data-recover-vip]');if(!b||busy)return;beginBusy("Recuperação VIP");b.disabled=true;try{const c=await context(),keys=await premiumBonusMetas(c);await send(c,'recover_vip_bonus',[meta(c.owner,true),meta(c.config),meta(c.player,false,true),...keys.slice(0,2),meta(pk(b.dataset.recoverVip)),keys[2]]);await syncWalletCity();openPanel('premium','Passe recuperado.');}catch(err){toast(String(err.message||err));}finally{busy=false;b.disabled=false;}});
 function hcPremiumRender(out,p,rows){
  const vip=rows.filter(x=>x.item===6).reduce((n,x)=>x.time>n?x.time:n,0n),until=p.bonuses?.vipUntil||(vip>0n?vip+2592000n:0n),active=until>BigInt(Math.floor(Date.now()/1000));
  const summary=document.createElement('p');summary.textContent='Patrimônio: '+premiumCatalog.slice(0,6).map((x,i)=>x[1]+': '+p.premium[i]).join(' · ')+(until?' | Passe '+(active?'ativo até ':'expirado em ')+new Date(Number(until)*1000).toLocaleString('pt-BR'):' | Nenhum passe registrado');out.append(summary);
  const old=rows.filter(x=>x.item===6&&x.time+2592000n>BigInt(Math.floor(Date.now()/1000))&&x.time+2592000n>(p.bonuses?.vipUntil||0n)).sort((a,b)=>a.time>b.time?-1:1)[0];
  if(old){const b=document.createElement('button');b.className='action';b.textContent='Recuperar bônus do passe anterior';b.dataset.recoverVip=old.key;out.append(b);}
  for(const x of rows.sort((a,b)=>a.time>b.time?-1:a.time<b.time?1:0)){const row=document.createElement('div');row.className='item';row.textContent=premiumCatalog[x.item][1]+' · '+dexFmt(x.total,2)+' SOL · '+new Date(Number(x.time)*1000).toLocaleString('pt-BR');out.append(row);}
  for(const [i,item] of premiumCatalog.entries()){const button=body.querySelector('[data-action="premium:'+item[0]+'"]');if(button&&i!==6&&p.premium[i]){button.disabled=true;button.textContent='Adquirido';}}
 }
 async function hcPremiumPurchase(item){
  const out=document.getElementById('hcPremiumStatus');if(!out||busy)return;beginBusy("Compra premium");const owner=connected,button=body.querySelector('[data-action="premium:'+item[0]+'"]');if(button)button.disabled=true;let receipt=null,signature=null,verified=false;
  const progress=message=>{if(out.isConnected&&connected===owner)out.textContent=message;};
  try{
   progress('Consultando cadastro e saldo SOL na Devnet…');const c=await context(),p=await load(c),i=premiumCatalog.indexOf(item);
   if(!p||c.paused)throw Error('Cadastre a carteira e verifique se a economia está ativa.');
   if(i<0||(i!==6&&p.premium[i]))throw Error('Item inválido ou já adquirido.');
   const total=hcPremiumTotal(item),order=crypto.getRandomValues(new Uint8Array(8));receipt=dexP(c,enc('receipt'),c.config.toBytes(),c.owner.toBytes(),order);
   const [balance,rent]=await Promise.all([c.r.getBalance(c.owner,'confirmed'),c.r.getMinimumBalanceForRentExemption(97)]);
   const needed=total+BigInt(rent)+5000n;
   if(BigInt(balance)<needed)throw Error('SOL insuficiente na carteira externa. Necessário aproximadamente '+dexFmt(needed,2)+' SOL; disponível '+dexFmt(BigInt(balance),2)+' SOL.');
   if(!out.isConnected||connected!==owner)throw Error('Carteira ou painel alterado.');
   if(!confirm('Comprar '+item[1]+' por '+dexFmt(total,2)+' SOL Devnet, incluindo taxa de 2%, mais aluguel do recibo e taxa de rede?'+(i===6?' O passe vale 30 dias a partir desta compra.':''))){progress('Compra cancelada.');return;}
   signature=await send(c,'purchase',[meta(c.owner,true,true),meta(c.config),meta(c.player,false,true),meta(c.buyback,false,true),meta(c.treasury,false,true),meta(receipt,false,true),meta(sys()),...await premiumBonusMetas(c)],[i,...order],{progress,submitted:sig=>{signature=sig;}});
   progress('Compra confirmada. Verificando propriedade…');
   const account=await c.r.getAccountInfo(receipt,'confirmed'),updated=await load(c);
   const d=account?.data;if(!account||!account.owner.equals(c.program)||d.length!==97||!equal(d.slice(0,8),await disc('account:Receipt'))||!pk(d.slice(8,40)).equals(c.owner)||!pk(d.slice(40,72)).equals(c.config)||d[72]!==i||!equal(d.slice(73,81),order)||new DataView(d.buffer,d.byteOffset,d.byteLength).getBigUint64(81,true)!==total||!updated||updated.premium[i]<=p.premium[i])throw Error('Compra enviada; propriedade ainda não verificada.');
   verified=true;if(connected!==owner)return;cityChainOwner=owner;cityChainPlayer=updated;progress('Compra e propriedade confirmadas na blockchain.');if(out.isConnected){const link=document.createElement('a');link.href='https://explorer.solana.com/tx/'+signature+'?cluster=devnet';link.target='_blank';link.rel='noopener noreferrer';link.textContent=' Ver transação';out.append(link);hcPremiumRender(out,updated,[]);}
   try{const rows=await hcPremiumReceipts(c);if(out.isConnected&&connected===owner){out.replaceChildren();const status=document.createElement('p');status.textContent='Compra confirmada: '+item[1];out.append(status);hcPremiumRender(out,updated,rows);}}catch{if(out.isConnected&&connected===owner)out.append(' Histórico temporariamente indisponível; recibo confirmado.');}
   void syncWalletCity();
  }catch(err){progress(String(err.message||err)+(signature?' | Transação: '+signature+' — consulte patrimônio antes de repetir.':receipt?' | Recibo previsto: '+receipt.toBase58()+' — se assinou, consulte patrimônio antes de repetir.':''));}
  finally{busy=false;if(button&&button.isConnected){button.disabled=verified&&item[0]!=='vip'||!!signature&&!verified; if(verified&&item[0]!=='vip')button.textContent='Adquirido';}}
 }
 body.addEventListener('click',async e=>{
   const b=e.target.closest('[data-hc-premium-load]');if(!b)return;const out=document.getElementById('hcPremiumStatus');if(!out)return;if(busy){out.textContent='Outra operação em andamento.';return;}beginBusy("Consulta de patrimônio premium");b.disabled=true;out.textContent='Consultando patrimônio na Devnet…';
   try{const c=await context(),p=await load(c);if(!p)throw Error('Cadastre a carteira primeiro.');const rows=await hcPremiumReceipts(c);if(!out.isConnected||connected!==c.owner.toString())return;out.replaceChildren();hcPremiumRender(out,p,rows);}
   catch(err){if(out.isConnected)out.textContent=String(err.message||err);}finally{busy=false;b.disabled=false;}
 });

 // Registration and starter kit are prepared at wallet login. All new accounts
 // are initialized atomically; the on-chain StarterReceipt prevents repeat grants.
 let loginOwner=null,loginEpoch=0,loginDialog=null,loginComplete=null;
 const originalGate=setWalletGate;
 function loginCurrent(owner,epoch){return epoch===loginEpoch&&connected===owner&&walletPublicKey(walletProvider()?.publicKey)===owner;}
 window.HC_MULTIPLAYER_LOGIN_READY=()=>!!connected&&loginComplete===connected;
 async function finishLogin(owner,epoch){if(!loginCurrent(owner,epoch))return;loginComplete=owner;try{await window.CCGameSessionLogin?.();}catch(e){console.warn('CyberCity session:',e);}if(!loginCurrent(owner,epoch))return;originalGate();window.CCLoading?.finish();void syncWalletCity();}
 // Login preflight reads can be repeated; signed registrations cannot.
 async function loginRead(read,label,current,ms=12000){
  let last;
  for(let attempt=0;attempt<2;attempt++){
   if(!current())throw Error('Carteira alterada.');
   try{const value=await boxDeadline(read(),ms,label+' demorou.');if(!current())throw Error('Carteira alterada.');return value;}
   catch(err){if(!current())throw Error('Carteira alterada.');last=err;if(/inválid[ao]|carteira alterada|não configurado/i.test(String(err?.message||err)))throw err;if(attempt===0)await new Promise(resolve=>setTimeout(resolve,350));}
  }
  throw Error(label+' indisponível. '+String(last?.message||last)+' Confira a conexão e tente novamente.');
 }
 async function loginPlan(c){
  const p=await boxDeadline(load(c),15000,'Não foi possível verificar seu cadastro.');
  const owner=meta(c.owner,true,true),config=meta(c.config),player=meta(c.player,false,true),system=meta(sys()),lab=laboratoryKey(c),bonus=bonusKey(c),cycle=cycleKey(c),shop=dexP(c,enc('shop'),c.player.toBytes()),starter=dexP(c,enc('starter'),c.config.toBytes(),c.owner.toBytes());
  let receipt=null,ref=null;const ixs=[],sizes=[];
  if(p&&!p.equipment.some(e=>e.active)){
   receipt=await boxDeadline(c.r.getAccountInfo(starter,'confirmed'),15000,'Não foi possível verificar o kit inicial.');
   if(receipt&&(!receipt.owner.equals(c.program)||receipt.data.length!==40||!equal(receipt.data.slice(0,8),await disc('account:StarterReceipt'))||!pk(receipt.data.slice(8,40)).equals(c.owner)))throw Error('Registro do kit inicial inválido.');
  }
  const kit=!p||(!p.equipment.some(e=>e.active)&&!receipt);
  const needLab=!p||p.labs===null,needBonus=!p||!p.bonuses,needCycle=!p||!p.cycle;
  if(p&&!kit&&!needLab&&!needBonus&&!needCycle)return {p,ixs,sizes,kit:false,ref:null};
  if(c.paused&&kit)throw Error('Cadastro e kit inicial temporariamente indisponíveis. Tente novamente quando a economia estiver ativa.');
  if(!(await laboratoryMode(c))||!(await cycleMode(c)))throw Error('O cadastro inicial ainda não está disponível nesta versão.');
  if(!p){
   if(hasInvite()){
    if(!incomingInvite)throw Error('Convite incompleto. Abra o link original.');
    ref=pk(incomingInvite);if(ref.equals(c.owner))throw Error('Autoindicação não permitida.');
    const refPlayer=dexP(c,enc('player'),c.config.toBytes(),ref.toBytes()),account=await boxDeadline(c.r.getAccountInfo(refPlayer,'confirmed'),15000,'Consulta do indicador demorou.');
    if(!account||!account.owner.equals(c.program)||account.data.length!==180||!equal(account.data.slice(0,8),await disc('account:Player'))||!pk(account.data.slice(8,40)).equals(ref)||!pk(account.data.slice(40,72)).equals(c.config))throw Error('Convite inválido. O indicador precisa ter conta no jogo.');
    ixs.push(await dexIx(c,'register_referred',[owner,config,player,meta(refPlayer),meta(dexP(c,enc('referral'),c.config.toBytes(),c.owner.toBytes()),false,true),system]));sizes.push(180,72);
   }else{ixs.push(await dexIx(c,'register_player',[owner,config,player,system]));sizes.push(180);}
  }
  if(needLab){ixs.push(await dexIx(c,'initialize_laboratories',[owner,config,player,meta(shop),meta(lab,false,true),system]));sizes.push(33);}
  if(needBonus){ixs.push(await dexIx(c,'initialize_mining_bonuses',[owner,config,player,meta(lab),meta(shop),meta(bonus,false,true),system]));sizes.push(20);}
  if(needCycle){ixs.push(await dexIx(c,'initialize_mining_cycle',[owner,config,player,meta(lab),meta(bonus),meta(cycle,false,true),system]));sizes.push(224);}
  if(kit){ixs.push(await dexIx(c,'claim_starter',[owner,config,player,meta(starter,false,true),system,meta(lab,false,true),meta(bonus),meta(cycle,false,true)]));sizes.push(40);}
  return {p,ixs,sizes,kit,ref};
 }
 // Solflare mobile and extension use v0 for onboarding to avoid legacy message reserialization.
 // Phantom retains its validated legacy flow. Never accept a modified signed message.
 function loginWalletFormat(kind){return ['brave','solflare'].includes(kind)?'v0':'legacy';}
 function loginSignatureId(signed){
  const bytes=typeof signed.serializeMessage==='function'?signed.signature:signed.signatures?.[0];
  if(!bytes||bytes.length!==64||!bytes.some(Boolean))throw Error('Assinatura não recebida.');
  const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  let n=0n;for(const v of bytes)n=(n<<8n)+BigInt(v);let id='';while(n){id=alphabet[Number(n%58n)]+id;n/=58n;}for(const v of bytes){if(v)break;id='1'+id;}
  return id;
 }
 async function loginTransaction(c,plan,provider=walletProvider()){
  hcWalletAssert(provider,c.owner);
  // Solflare's network classifier can misidentify a very new Devnet blockhash.
  // Use a recent finalized block instead, only for Solflare registration.
  const solflare=hcWalletKind(provider)==='solflare';
  const latest=await boxDeadline(c.r.getLatestBlockhash(solflare?'finalized':'confirmed'),15000,'A rede está indisponível.');
  if(solflare){
   const valid=await boxDeadline(c.r.isBlockhashValid(latest.blockhash,{commitment:'finalized'}),15000,'Não foi possível verificar o bloco na Devnet.');
   if(valid?.value!==true)throw Error('O bloco finalizado da Devnet não está válido. Nenhum envio realizado. Tente novamente.');
  }
  const format=loginWalletFormat(hcWalletKind(provider));
  const instructions=[solanaWeb3.ComputeBudgetProgram.setComputeUnitLimit({units:1000000}),solanaWeb3.ComputeBudgetProgram.setComputeUnitPrice({microLamports:hcWalletKind(provider)==='solflare'?HC_LOGIN_SOLFLARE_PRIORITY_MICRO:0}),...plan.ixs];
  const tx=format==='v0'?new solanaWeb3.VersionedTransaction(new solanaWeb3.TransactionMessage({payerKey:c.owner,recentBlockhash:latest.blockhash,instructions}).compileToV0Message()):new solanaWeb3.Transaction({feePayer:c.owner,blockhash:latest.blockhash,lastValidBlockHeight:latest.lastValidBlockHeight}).add(...instructions);
  return {latest,tx,format,message:format==='v0'?tx.message:tx.compileMessage()};
 }
 const loginPendingCache=new Map();
 function loginPendingKey(owner){return 'hc-login-pending:'+cfg.program+':'+cfg.config+':'+owner;}
 function readLoginPending(owner){
  const key=loginPendingKey(owner);let value=loginPendingCache.get(key);
  if(!value)try{value=JSON.parse(sessionStorage.getItem(key)||'null');}catch{}
  return value&&/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(value.signature)&&Number.isSafeInteger(value.lastValidBlockHeight)?value:null;
 }
 function writeLoginPending(owner,value){
  const key=loginPendingKey(owner);
  if(value)loginPendingCache.set(key,value);else loginPendingCache.delete(key);
  try{if(value)sessionStorage.setItem(key,JSON.stringify(value));else sessionStorage.removeItem(key);}catch{}
 }
 function showLogin(){
  const owner=connected;if(!owner||loginDialog?.open||loginComplete===owner)return;
  const epoch=++loginEpoch;void presentLogin(owner,epoch);
 }
 setWalletGate=function(){
  originalGate();const owner=connected;
  if(owner!==loginOwner){loginOwner=owner;loginComplete=null;++loginEpoch;if(loginDialog?.open)loginDialog.close();}
  if(!owner){window.CCLoading?.release();void syncWalletCity();return;}
  if(loginComplete!==owner){
   window.CCLoading?.start();window.CCLoading?.set(65);
   const game=document.querySelector('main.game');if(game){game.inert=true;game.setAttribute('aria-hidden','true');}
   modal.inert=true;modal.hidden=true;queueMicrotask(showLogin);
  }else void syncWalletCity();
 };
 async function presentLogin(owner,epoch){
  const current=()=>loginCurrent(owner,epoch);
  if(!current())return;
  const dialog=document.createElement('dialog');loginDialog=dialog;dialog.className='hc-login-dialog';dialog.style.cssText='background:linear-gradient(145deg,#17293e,#0a1022);color:#effaff;border:1px solid #438ba6;border-radius:16px;width:min(440px,90vw);padding:24px;box-sizing:border-box;overflow-wrap:anywhere';
  const title=document.createElement('h2'),status=document.createElement('p'),gift=document.createElement('div'),register=document.createElement('button'),retry=document.createElement('button'),close=document.createElement('button'),faucet=document.createElement('a'),receipt=document.createElement('p');
  title.textContent='Entrando na cidade';status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.textContent='Verificando seu cadastro…';
  gift.style.cssText='display:none;padding:14px;margin:12px 0;border:1px solid #42687e;border-radius:12px;background:#10263a;color:#c7f8ef';
  gift.textContent='Seu presente inicial: 1 CyberPunk Comum + 1 Notebook Comum, já equipados.';
  register.className=retry.className=close.className=faucet.className='action';register.textContent='Começar a jogar';register.style.display='none';retry.textContent='Tentar novamente';retry.style.display='none';close.textContent='Trocar carteira';faucet.textContent='Obter SOL de teste';faucet.href='https://faucet.solana.com/';faucet.target='_blank';faucet.rel='noopener noreferrer';faucet.style.display='none';
  dialog.append(title,gift,status,receipt,register,retry,faucet,close);document.body.append(dialog);
  dialog.oncancel=e=>e.preventDefault();
  dialog.onclose=()=>{dialog.remove();if(loginDialog===dialog)loginDialog=null;};
  close.onclick=async()=>{if(!current()||busy)return;ccWalletRemember(null);try{await walletProvider()?.disconnect();}catch{}if(current()){++walletAttempt;activeWallet=null;activeWalletChoice=null;connected=null;setWalletGate();showWalletStatus('Escolha sua carteira para entrar.');}};
  const splash=window.CCLoading;
  if(splash?.active()){
   dialog.show();
   splash.onRelease(()=>{if(dialog.open&&current()&&!dialog.matches(':modal')){dialog.removeAttribute('open');dialog.showModal();}});
  }else dialog.showModal();
  const provider=walletProvider();const walletName=hcWalletLabel(provider);
  let c,plan,checking=false,submitting=false,pending=readLoginPending(owner);
  const say=message=>{if(current()&&dialog.open)status.textContent=message;};
  const retryVisible=(label='Tentar novamente')=>{retry.textContent=label;retry.style.display='inline-block';splash?.release();};
  const finish=async()=>{if(!current())return;writeLoginPending(owner,null);if(hasInvite())clearPendingInvite();say('Preparando sua sessão CyberCity…');await finishLogin(owner,epoch);if(current())dialog.close();};
  async function verify(){
   if(checking||submitting||!current()||!dialog.open)return;checking=true;register.disabled=true;register.style.display='none';retry.style.display='none';faucet.style.display='none';
   try{
    say('Conectando à Devnet e verificando o contrato…');
    c=await loginRead(()=>context(),'Consulta do contrato',current,16000);splash?.set(76);
    say('Confirmando a rede Solana Devnet…');
    if(!(await loginRead(()=>c.r.getGenesisHash(),'Verificação da rede',current)).startsWith('EtWTRABZaYq6iMfeYKouRu166VU2xqa1'))throw Error('Conecte-se à Solana Devnet.');
    say('Consultando cadastro, equipamentos e compatibilidade…');
    plan=await boxDeadline(loginPlan(c),180000,'Consulta de cadastro demorou. Tente novamente.');if(!current())return;splash?.set(91);
    if(!plan.ixs.length){if(pending?.ref)await loginRead(()=>verifyReferral(c,pk(pending.ref)),'Confirmação do vínculo',current);if(current()){syncCityActors(plan.p,owner);await finish();}return;}
    splash?.release();
    if(pending){const result=await boxDeadline(c.r.getSignatureStatuses([pending.signature],{searchTransactionHistory:true}),15000,'Não foi possível verificar a confirmação.');const value=result.value[0];if(value&&!value.err){say('Aguardando confirmação do cadastro.');retryVisible('Verificar confirmação');return;}if(!value&&await boxDeadline(c.r.getBlockHeight('confirmed'),15000,'Não foi possível verificar a rede.')<=pending.lastValidBlockHeight){say('Aguardando confirmação do cadastro.');retryVisible('Verificar confirmação');return;}pending=null;writeLoginPending(owner,null);}
    title.textContent=plan.kit?'Bem-vindo à cidade':'Concluir preparação da conta';gift.style.display=plan.kit?'block':'none';
    say('Consultando saldo SOL e custo de criação das contas…');
    const [{message},balance,rents]=await loginRead(()=>Promise.all([loginTransaction(c,plan,provider),c.r.getBalance(c.owner,'confirmed'),Promise.all(plan.sizes.map(size=>c.r.getMinimumBalanceForRentExemption(size)))]),'Consulta de saldo e taxas',current,16000);
    const fee=await loginRead(()=>c.r.getFeeForMessage(message,'confirmed'),'Consulta da taxa da rede',current);if(!current())return;
    if(fee.value===null)throw Error('Não foi possível calcular a taxa da rede.');
    const solflarePriority=hcWalletKind(provider)==='solflare';
    const needed=rents.reduce((a,b)=>a+b,0)+fee.value+(solflarePriority?Number(HC_LOGIN_SOLFLARE_PRIORITY_CAP)-HC_LOGIN_SOLFLARE_PRIORITY_MICRO:0);
    const referral=plan.ref?' Indicador: '+plan.ref.toBase58()+'. O vínculo é permanente.':!plan.p?' Cadastro sem indicador. O vínculo não poderá ser adicionado depois.':'';
    say((plan.kit?'O kit é gratuito. ':'')+(solflarePriority?'Custo estimado de rede e criação das contas: ':'Custo estimado de rede e criação das contas: ')+(needed/1e9).toFixed(6)+' SOL de teste.'+(solflarePriority?' Inclui uma reserva de 0,001 SOL de teste para prioridade. Se a Solflare solicitar mais, o valor exato será exibido para sua confirmação antes do envio. ':'')+referral+(balance<needed?' '+hcMissingSol(balance,needed):''));
    faucet.style.display=balance<needed?'inline-block':'none';
    register.style.display=balance>=needed?'inline-block':'none';register.disabled=balance<needed;
    if(balance<needed)retryVisible('Atualizar saldo');
   }catch(err){console.warn('Login:',err);const detail=String(err.message||err);say(/429|rate limit|temporariamente ocupado|demorou|timeout|abort|failed to fetch/i.test(detail)?'A rede Solana Devnet está temporariamente ocupada ou não respondeu. Nenhum cadastro foi enviado nesta consulta. Tente novamente sem trocar de carteira.':detail);retryVisible();}
   finally{checking=false;}
  }
  retry.onclick=()=>void verify();
  register.onclick=async()=>{
   if(checking||submitting||busy||!current()||!plan?.ixs.length||pending)return;
   submitting=true;beginBusy('Cadastro inicial');register.disabled=true;close.disabled=true;retry.style.display='none';
   try{
    const fresh=await context(),next=await loginPlan(fresh);
    if(!current())return;
    if(hcWalletKind(provider)==='solflare'&&!(await boxDeadline(fresh.r.getGenesisHash(),15000,'Não foi possível verificar a rede.')).startsWith('EtWTRABZaYq6iMfeYKouRu166VU2xqa1'))throw Error('Cadastro Solflare disponível somente na Devnet.');
    if(!current())return;
    if(!next.ixs.length){await finish();return;}
    const previousRef=plan.ref?.toBase58()||null,nextRef=next.ref?.toBase58()||null;
    if(previousRef!==nextRef||!!plan.p!==!!next.p||plan.kit!==next.kit||!equal(plan.sizes,next.sizes))throw Error('O cadastro mudou. Confira novamente antes de autorizar.');
    const {latest,tx,format}=await loginTransaction(fresh,next,provider);
    say('Preparando seu cadastro…');const sim=await boxDeadline(format==='v0'?fresh.r.simulateTransaction(tx,{sigVerify:false,commitment:'confirmed'}):fresh.r.simulateTransaction(tx),20000,'A rede demorou a responder.');
    if(sim.value.err){console.warn('Simulação do cadastro:',sim.value);throw Error('Não foi possível preparar o cadastro. Verifique o saldo e tente novamente.');}
    const solflarePriority=hcWalletKind(provider)==='solflare';
    async function confirmSolflareFee(signedTx,priorityFee){
     // Read the exact signed message fee from the Devnet RPC. Nothing is sent
     // until the player explicitly accepts an above-estimate fee.
     say('Consultando a taxa escolhida pela Solflare…');
     const [fee,balance,rents]=await boxDeadline(Promise.all([fresh.r.getFeeForMessage(signedTx.message,'confirmed'),fresh.r.getBalance(fresh.owner,'confirmed'),Promise.all(next.sizes.map(size=>fresh.r.getMinimumBalanceForRentExemption(size)))]),15000,'Não foi possível consultar a taxa assinada. Nenhum envio realizado.');
     if(!current())return false;
     hcWalletAssert(provider,fresh.owner);
     if(!Number.isSafeInteger(fee.value)||!Number.isSafeInteger(balance)||!rents.every(Number.isSafeInteger)||fee.value<0||balance<0||rents.some(v=>v<0)||BigInt(fee.value)<priorityFee)throw Error('Não foi possível validar a taxa assinada. Nenhum envio realizado.');
     const total=BigInt(fee.value)+rents.reduce((a,b)=>a+BigInt(b),0n);
     if(total>BigInt(balance))throw Error(hcMissingSol(balance,total)+' Nenhum envio realizado.');
     say('A Solflare selecionou '+hcLoginFeeSOL(priorityFee)+' SOL de teste em prioridade. Taxa total da rede: '+hcLoginFeeSOL(fee.value)+' SOL. Custo estimado com criação de contas: '+hcLoginFeeSOL(total)+' SOL. Confirme somente se concordar com esses valores.');
     const yes=document.createElement('button'),no=document.createElement('button');
     yes.className=no.className='action';yes.type=no.type='button';yes.textContent='Confirmar taxa e cadastrar';no.textContent='Cancelar';
     dialog.append(yes,no);
     const accepted=await new Promise(resolve=>{
      let done=false;
      const finishReview=value=>{if(done)return;done=true;clearTimeout(timer);yes.remove();no.remove();resolve(value);};
      const timer=setTimeout(()=>finishReview(false),35000);
      yes.onclick=()=>finishReview(current()&&dialog.open);no.onclick=()=>finishReview(false);
     });
     if(!accepted||!current())return false;
     hcWalletAssert(provider,fresh.owner);
     if(await boxDeadline(fresh.r.getBlockHeight('confirmed'),15000,'Não foi possível verificar a validade da transação.')>latest.lastValidBlockHeight)throw Error('A assinatura expirou. Tente novamente; nenhum envio realizado.');
     return current();
    }
    say('Autorize o cadastro na '+walletName+'.');const signed=await hcSignWallet(tx,fresh.owner,provider,{solflareLoginPriority:solflarePriority,confirmSolflareFee:solflarePriority?confirmSolflareFee:undefined});
    if(!current())return;
    if(solflarePriority){
     // Verify the exact returned signed transaction, including signature and fees,
     // on the game's Devnet RPC before any broadcast.
     say('Validando assinatura e taxa na Devnet…');
     const checked=await boxDeadline(fresh.r.simulateTransaction(signed,{sigVerify:true,commitment:'confirmed'}),20000,'Não foi possível verificar a assinatura. Nenhum envio realizado.');
     if(checked.value.err)throw Error('A transação assinada não passou na validação Devnet. Nenhum envio realizado.');
     hcWalletAssert(provider,fresh.owner);
     if(!current())return;
    }
    // Store the signed transaction ID before sending; if delivery is uncertain,
    // only query its confirmation until the blockhash expires.
    const id=loginSignatureId(signed);
    pending={signature:id,lastValidBlockHeight:latest.lastValidBlockHeight,ref:next.ref?.toBase58()||null};writeLoginPending(owner,pending);
    say('Confirmando seu cadastro e os equipamentos…');
    const signature=await boxDeadline(fresh.r.sendRawTransaction(signed.serialize(),{preflightCommitment:'confirmed',maxRetries:3}),30000,'Envio ainda não confirmado. Verifique a confirmação.');
    if(signature!==id)throw Error('Verifique a confirmação da transação.');
    const result=await boxDeadline(fresh.r.confirmTransaction({...latest,signature},'confirmed'),65000,'Cadastro aguardando confirmação.');
    if(result.value.err)throw Error('O cadastro não foi concluído. Verifique novamente.');
    if(next.ref)await verifyReferral(fresh,next.ref);
    const saved=await load(fresh);if(!saved||next.kit&&!saved.equipment.some(e=>e.active))throw Error('Cadastro aguardando confirmação.');
    if(current()){syncCityActors(saved,owner);finish();}
   }catch(err){console.warn('Cadastro:',err);say(pending?'Confira a confirmação antes de tentar novamente.':(err?.code===4001||/reject|declin|recus|cancel/i.test(String(err.message||err)))?'Autorização cancelada. Nenhum cadastro enviado nesta tentativa.':String(err.message||err));retryVisible(pending?'Verificar confirmação':'Tentar novamente');}
   finally{submitting=false;busy=false;close.disabled=false;}
  };
  await verify();
 }
 if(connected)queueMicrotask(showLogin);

const hcAutoReads=new WeakMap();
function hcLoadVisibleMenu(){
 if(modal.hidden||document.hidden||!connected||busy||!window.HC_MULTIPLAYER_LOGIN_READY?.())return;
 for(const selector of ['[data-referral-link]','[data-team-refresh]','[data-inventory-load]','[data-hc-shop-load]','[data-hc-premium-load]']){
  const button=body.querySelector(selector);
  if(!button||button.disabled||hcAutoReads.get(button)===connected)continue;
  hcAutoReads.set(button,connected);button.click();
  if(busy)break;
 }
}
setInterval(hcLoadVisibleMenu,650);

// CyberCity squad command panel. Preferences affect appearance only; equipment and production remain on-chain.
function ccTeamChoose(equipment, preferred){
 const active=equipment.map((e,i)=>e.active?i:-1).filter(i=>i>=0);
 return active.includes(preferred)?preferred:(active[0]??-1);
}
function ccTeamSkin(value){return Number.isInteger(value)&&value>=0&&value<=2?value:0;}
let ccTeamOwner=null,ccTeamPrefs={leader:-1,skins:{}},ccTeamFocus=-1,ccTeamSignature='';
function ccTeamRead(owner){
 if(owner===ccTeamOwner)return;
 ccTeamOwner=owner;ccTeamPrefs={leader:-1,skins:{}};ccTeamFocus=-1;ccTeamSignature='';
 if(!owner)return;
 try{const saved=JSON.parse(localStorage.getItem('cc.team.v1:'+owner)||'null');if(saved&&typeof saved==='object'){ccTeamPrefs.leader=Number.isInteger(saved.leader)?saved.leader:-1;for(let i=0;i<24;i++)if(Number.isInteger(saved.skins?.[i]))ccTeamPrefs.skins[i]=ccTeamSkin(saved.skins[i]);}}catch{}
}
function ccTeamSave(){
 if(!ccTeamOwner||ccTeamOwner!==connected)return;
 try{localStorage.setItem('cc.team.v1:'+ccTeamOwner,JSON.stringify(ccTeamPrefs));}catch{}
}
function ccTeamLeader(p){return ccTeamChoose(p?.equipment||[],ccTeamPrefs.leader);}
function ccTeamAppearance(slot){return ccTeamSkin(ccTeamPrefs.skins[slot]??(slot%3));}
function ccTeamApply(p,owner){
 ccTeamRead(owner);
 const i=ccTeamLeader(p),people=actors.filter(a=>!a.vehicle),same=cityChainOwner===owner;
 let actor=same?people[0]:null;
 for(const a of people)if(a!==actor||i<0){a.el.remove();actors.splice(actors.indexOf(a),1);if(selected===a)selected=null;}
 if(i<0){selected=null;following=false;return;}
 if(!actor){addCitizen();actor=selected;}
 actor.teamRarity=p.equipment[i].hacker;actor.teamSkin=ccTeamAppearance(i);actor.teamSlot=i;actor.teamCharacter=ccTeamProfiles.owner===owner&&ccTeamProfiles.state==='ready'?ccTeamProfiles.slots.get(i)?.id:null;select(actor);
 if(ccTeamPrefs.leader!==i){ccTeamPrefs.leader=i;ccTeamSave();}
}
syncCityActors=function(p,owner){ccTeamApply(p,owner);cityChainOwner=owner;cityChainPlayer=p;paintChainHUD();ccTeamRender();};
window.HC_MULTIPLAYER_PLAYER=()=>{
 if(!connected||cityChainOwner!==connected||!cityChainPlayer)return null;
 const i=ccTeamLeader(cityChainPlayer);
 return {owner:connected,rarities:i<0?[]:[cityChainPlayer.equipment[i].hacker]};
};
const ccTeamColors=['#b7c8d6','#65b5ff','#c597ff','#ffcf76','#ff829b'];

let ccTeamProfiles={owner:null,slots:new Map(),state:'loading'};
async function ccTeamReadProfiles(c,p,current){
 const owner=c.owner.toBase58();
 try{
  const slots=(p?.equipment||[]).map((e,i)=>e.active?i:-1).filter(i=>i>=0);
  const keys=slots.map(i=>dexP(c,enc('assignment'),c.player.toBytes(),Uint8Array.of(i)));
  const records=keys.length?await c.r.getMultipleAccountsInfo(keys,'confirmed'):[];
  const ad=await disc('account:EquipmentAssignment'),items=[],indexes=[],profiles=new Map();
  records.forEach((a,j)=>{
   const i=slots[j];
   if(!a||(a.owner.equals(sys())&&!a.data.length)){profiles.set(i,null);return;}
   if(!a.owner.equals(c.program)||a.data.length!==72||!equal(a.data.slice(0,8),ad))throw Error('Registro de equipamento inválido.');
   items.push(pk(a.data.slice(8,40)));indexes.push(i);
  });
  const rows=items.length?await c.r.getMultipleAccountsInfo(items,'confirmed'):[],id=await disc('account:InventoryItem');
  rows.forEach((a,j)=>{if(!a||!a.owner.equals(c.program)||a.data.length!==43||!equal(a.data.slice(0,8),id)||!pk(a.data.slice(8,40)).equals(c.owner)||a.data[40]!==0||a.data[41]!==p.equipment[indexes[j]].hacker||a.data[42]!==1)throw Error('CyberPunk equipado inválido.');});
  const identities=await characterIdentities(c,items);
  const experience=await readCharacterExperience(c,items);
  const membership=await militaryRecord(c,militaryMembershipKey(c),'MilitaryMembership',112),representative=membership?pk(membership.slice(72,104)).toBase58():null;
  const xpBySlot=new Map(items.map((item,j)=>[indexes[j],{...experience.get(item.toBase58()),representative:representative===item.toBase58()}]));

  items.forEach((item,j)=>{const profile=identities.get(item.toBase58())||null;if(profile&&profile.rarity!==p.equipment[indexes[j]].hacker)throw Error('Raridade inconsistente.');profiles.set(indexes[j],profile);});
  if(current()){ccTeamProfiles={owner,slots:profiles,experience:xpBySlot,state:'ready'};for(const actor of actors)if(!actor.vehicle){actor.teamCharacter=profiles.get(actor.teamSlot)?.id||null;}ccTeamRender(true);}
 }catch(err){if(current()){ccTeamProfiles={owner,slots:new Map(),state:'error'};for(const actor of actors)if(!actor.vehicle)actor.teamCharacter=null;ccTeamRender(true);console.warn('Identidades da equipe:',err);}}
}
function ccTeamProfileHtml(profile,state){
 if(!profile)return '<p class="cc-team-identity-note">'+(state==='ready'?'Personagem legado · sem ficha PvP individual.':state==='error'?'Não foi possível consultar os atributos. Atualize a equipe.':'Consultando atributos na Solana…')+'</p>';
 const esc=v=>String(v).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
 return '<div class="cc-team-identity"><strong>'+esc(profile.name)+'</strong><small>'+esc(profile.id)+' · '+esc(profile.role)+'</small></div><div class="cc-team-combat" aria-label="Atributos de combate">'+[['Ataque',profile.stats.ataque],['Defesa',profile.stats.defesa],['HP',profile.stats.vida],['Mana',profile.stats.mana]].map(([label,value])=>'<div><small>'+label+'</small><b>'+esc(value)+'</b></div>').join('')+'</div>';
}

function ccTeamRender(force=false){
 const root=document.getElementById('ccTeamRoot');if(!root)return;
 const owner=connected||null;ccTeamRead(owner);
 const p=cityChainOwner===owner?cityChainPlayer:null;
 if(!p){if(root.dataset.ready!=='loading'){root.innerHTML=ccTeamLoadingGrid;root.dataset.ready='loading';ccTeamSignature='';}return;}
 const lead=ccTeamLeader(p),cap=p.capacity??16,active=p.equipment.filter(e=>e.active).length;
 const projection=miningProjection(p);
 if(ccTeamFocus<0||ccTeamFocus>=p.equipment.length)ccTeamFocus=lead>=0?lead:0;
 const slot=ccTeamFocus,e=p.equipment[slot],v=projection.slots.find(x=>x.i===slot);
 const identityState=e?.active&&ccTeamProfiles.owner===owner?ccTeamProfiles.state:'loading',profile=e?.active&&identityState==='ready'?ccTeamProfiles.slots.get(slot):null;
 const xp=identityState==='ready'?ccTeamProfiles.experience?.get(slot):null;
 const sig=JSON.stringify([owner,cap,p.equipment,lead,ccTeamPrefs.skins,ccTeamFocus,projection.rate.toString(),projection.bonus,v?.running,v?.resting,root.dataset.ready,identityState,profile?.id,xp?.minedNumerator?.toString(),xp?.registered,xp?.representative]);
 if(!force&&sig===ccTeamSignature&&root.dataset.ready==='1')return;
 root.dataset.ready='1';ccTeamSignature=sig;
 const rate=Number(projection.rate)/1000000;
 const grid=Array.from({length:24},(_,i)=>{
  const item=p.equipment[i],locked=i>=cap||!item,occupied=!locked&&item.active;
  const rarity=occupied?rarityNames[item.hacker]:'',color=occupied?ccTeamColors[item.hacker]:'#a9c5d7';
  return '<button type="button" class="cc-team-slot '+(i===lead?'is-leader':'')+'" data-cc-team-slot="'+i+'" aria-pressed="'+(i===slot)+'" aria-label="Slot '+(i+1)+' '+(locked?'bloqueado':occupied?rarity:'livre')+'" '+(locked?'disabled':'')+' style="--rarity:'+color+'"><span class="cc-slot-num">'+String(i+1).padStart(2,'0')+'</span>'+(i===lead?'<span class="cc-leader-crown" aria-hidden="true">♛</span>':'')+(occupied?'<img src="'+(globalThis.CCCharacterCatalog?.sprite(ccTeamProfiles.owner===owner&&ccTeamProfiles.state==='ready'?ccTeamProfiles.slots.get(i)?.id:null,0)||'assets/sprites/walk'+ccTeamAppearance(i)+'-0.png')+'" alt="" width="38" height="42"><span class="cc-slot-label">'+rarity+'</span>':'<span class="cc-slot-mark">'+(locked?'▣':'+')+'</span><span class="cc-slot-label">'+(locked?'Bloqueado':'Livre')+'</span>')+'</button>';
 }).join('');
 const detail=e?.active?'<h3>CyberPunk · '+rarityNames[e.hacker]+'</h3><p>Slot '+(slot+1)+' · Notebook '+rarityNames[e.laptop]+' · '+(v?.resting?'Na BASE':v?.running?'Minerando':'Parado')+'</p>'+ccTeamProfileHtml(profile,identityState)+characterExperienceHtml(xp,identityState)+'<p>Bônus de raridade: +'+[0,5,10,20,30][e.hacker]+'% na produção individual.</p><button class="action" type="button" data-cc-team-leader '+(slot===lead?'disabled':'')+'>'+(slot===lead?'✓ Líder atual':'Definir como líder')+'</button><button class="action" type="button" data-cc-team-manage>DESEQUIPAR CYBERPUNK</button>':'<h3>Slot '+(slot+1)+' · '+(slot>=cap?'Bloqueado':'Livre')+'</h3><p>'+(slot>=cap?'Expanda seu laboratório para desbloquear posições.':'Equipe um CyberPunk e um notebook disponíveis no inventário.')+'</p><button class="action" type="button" data-cc-team-manage>EQUIPAR CYBERPUNK</button>';
 root.innerHTML='<div class="cc-team-head"><div><small>CYBERCITY // COMANDO</small><strong>Minha equipe</strong></div><span class="cc-team-count">'+active+' / '+cap+' ativos</span></div><div class="cc-team-stats"><div class="cc-team-stat"><small>Produção estimada</small><b>'+rate.toLocaleString('pt-BR',{maximumFractionDigits:2})+' HC/h</b></div><div class="cc-team-stat"><small>Bônus global</small><b>+'+(projection.bonus/100).toLocaleString('pt-BR')+'%</b></div><div class="cc-team-stat"><small>Mineração ativa</small><b>'+projection.slots.filter(x=>x.running).length+' / '+active+'</b></div></div><div class="cc-team-grid">'+grid+'</div>'+'<div class="cc-team-detail">'+detail+'</div><button class="action" type="button" data-cc-team-inventory>VER TODOS OS CYBERPUNKS</button><small class="cc-team-note">Somente o líder aparece na cidade. Todos os equipamentos ativos continuam produzindo conforme as regras do contrato. O líder é salvo neste navegador por carteira.</small>';
}
const ccTeamDock=document.getElementById('ccTeamDock');
const ccTeamLoadingGrid=document.getElementById('ccTeamRoot').innerHTML;
// Redeemable mission: fail closed until a safe on-chain position and redemption model is deployed.
const GENESIS_GOAL=10000000000n;
function genesisProgress(activeUsd){
 if(typeof activeUsd!=='bigint'||activeUsd<0n)throw Error('Liquidez inválida');
 return Number((activeUsd>GENESIS_GOAL?GENESIS_GOAL:activeUsd)*10000n/GENESIS_GOAL)/100;
}
function genesisTierBps(activeUsd){
 if(typeof activeUsd!=='bigint'||activeUsd<0n)throw Error('Liquidez inválida');
 if(activeUsd>=5000000000n)return 4800;
 if(activeUsd>=2500000000n)return 4000;
 if(activeUsd>=1000000000n)return 3200;
 if(activeUsd>=500000000n)return 2400;
 if(activeUsd>=250000000n)return 1600;
 return activeUsd>100000000n?800:0;
}
function genesisRequiredUsdi(lamports,price){
 if([lamports,price].some(x=>typeof x!=='bigint'||x<=0n))throw Error('Valor ou cotação inválida');
 const value=lamports*price/1000000000n;
 if(value<=0n||value>18446744073709551615n)throw Error('Valor fora do limite');
 return value;
}
function genesisUsdText(n){return (n/1000000n).toLocaleString('pt-BR')+','+((n%1000000n)/10000n).toString().padStart(2,'0');}
function genesisPaintActive(activeUsd){
 const pct=genesisProgress(activeUsd),bar=document.getElementById('genesisProgress'),label=document.getElementById('genesisRaised');
 if(bar){bar.querySelector('i').style.width=pct+'%';bar.setAttribute('aria-valuemin','0');bar.setAttribute('aria-valuemax','100');bar.setAttribute('aria-valuenow',String(pct));bar.setAttribute('aria-valuetext',pct+'%');}
 if(label)label.textContent='Liquidez ativa: US$ '+genesisUsdText(activeUsd)+' · '+pct.toFixed(2)+'%';
 const mapBar=document.getElementById('questbar');if(mapBar)mapBar.style.width=pct+'%';
}
// Read and validate canonical mission and owner position; absence means not initialized.
const genesisPositionKey=c=>dexP(c,enc('genesis-position-v2'),genesisMissionKey(c).toBytes(),c.owner.toBytes());
const genesisPrincipalKey=c=>dexP(c,enc('genesis-principal-v3'),c.player.toBytes());
const genesisPrincipalUsdiKey=c=>dexP(c,enc('genesis-usdi-v3'),genesisPrincipalKey(c).toBytes());
async function genesisRead(c){
 const [m,p,g]=await c.r.getMultipleAccountsInfo([genesisMissionKey(c),genesisPositionKey(c),genesisPrincipalKey(c)],'confirmed');
 let mission=null,position=null;
 if(m){const d=m.data;if(!m.owner.equals(c.program)||d.length!==49||d[8]>1||!equal(d.slice(0,8),await disc('account:GenesisLiquidity')))throw Error('Conta da missão incompatível.');const v=new DataView(d.buffer,d.byteOffset,d.byteLength);
 mission={enabled:!!d[8],total:v.getBigUint64(9,true),community:v.getBigUint64(17,true),active:v.getBigUint64(25,true),contributors:v.getBigUint64(33,true),rewardStart:v.getBigInt64(41,true)};
 if(mission.community>mission.total)throw Error('Cotas inválidas.');}
 if(p){const d=p.data;if(!mission||!p.owner.equals(c.program)||d.length!==56||!equal(d.slice(0,8),await disc('account:GenesisPosition'))||!pk(d.slice(8,40)).equals(c.owner))throw Error('Posição inválida.');const v=new DataView(d.buffer,d.byteOffset,d.byteLength);position={shares:v.getBigUint64(40,true),active:v.getBigUint64(48,true)};if(position.shares>mission.community||position.active>mission.active)throw Error('Posição inconsistente.');}
 let principal=null;
 if(g){const d=g.data;if(!mission||!g.owner.equals(c.program)||d.length!==64||!equal(d.slice(0,8),await disc('account:GenesisPrincipal'))||!pk(d.slice(8,40)).equals(c.owner))throw Error('Reserva protegida inválida.');const v=new DataView(d.buffer,d.byteOffset,d.byteLength);principal={sol:v.getBigUint64(40,true),usdi:v.getBigUint64(48,true),active:v.getBigUint64(56,true)};if(principal.active>mission.active||mission.community!==0n||position?.shares>0n)throw Error('Posição incompatível.');}
 return {mission,position,principal};
}
function genesisPrincipalQuote(raw,p){
 const pct=dexUnits(raw.trim().replace(',','.'),2);if(pct>10000n)throw Error('Informe entre 0,01% e 100%.');
 const sol=p.sol*pct/10000n,usdi=p.usdi*pct/10000n;if(!sol&&!usdi)throw Error('Percentual abaixo da precisão.');return {pct,sol,usdi};
}
function genesisPrincipalBounds(usdi,funds){
 // 0.5% maximum move in either direction, never above available balance.
 const delta=(usdi*50n+9999n)/10000n,min=usdi>delta?usdi-delta:1n,max=usdi+delta<funds?usdi+delta:funds;
 if(max<usdi||max>18446744073709551615n)throw Error('Saldo USDI insuficiente.');return {min,max};
}
function genesisWithdrawQuote(shares,total,sol,usdi){
 if(shares<=0n||total<=0n||shares>total||sol<0n||usdi<0n)throw Error('Cotas inválidas.');
 const a=shares*sol/total,b=shares*usdi/total;if(a===0n&&b===0n)throw Error('Posição abaixo da precisão de resgate.');return [a,b];
}
function genesisDepositShares(sol,usdi,price,reserves,mission){
 const value=genesisRequiredUsdi(sol,price)+usdi;
 const nav=reserves[0]*price/1000000000n+reserves[1],total=mission.community===0n?nav:mission.total;
 if(usdi!==genesisRequiredUsdi(sol,price))throw Error('Aporte precisa ser 50/50.');
 if(total===0n){if(nav!==0n)throw Error('Pool inválido.');return value;}
 if(nav<=0n)throw Error('Pool sem patrimônio.');
 const shares=value*total/nav;if(shares<=0n||shares>18446744073709551615n)throw Error('Cotas fora do limite.');return shares;
}
function genesisPercentShares(raw,shares){const pct=dexUnits(raw.trim().replace(',','.'),2);if(pct>10000n)throw Error('Informe entre 0,01% e 100%.');const n=shares*pct/10000n;if(!n)throw Error('Percentual abaixo da precisão.');return n;}
function genesisAta(c,p){const program=pk('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');return {program,key:solanaWeb3.PublicKey.findProgramAddressSync([c.owner.toBytes(),dexToken().toBytes(),p.mint.toBytes()],program)[0]};}
function genesisAtaIx(c,p,a){return new solanaWeb3.TransactionInstruction({programId:a.program,keys:[meta(c.owner,true,true),meta(a.key,false,true),meta(c.owner),meta(p.mint),meta(sys()),meta(dexToken())],data:Uint8Array.of(1)});}
function genesisChangeKeys(c,p,a,lab){return [meta(c.owner,true,true),meta(c.config),meta(c.player,false,true),meta(lab),meta(bonusKey(c),false,true),meta(cycleKey(c),false,true),meta(genesisMissionKey(c),false,true),meta(genesisPositionKey(c),false,true),meta(p.sol,false,true),meta(p.usdi),meta(p.mint),meta(p.token,false,true),meta(a.key,false,true),meta(dexSolUsdFeed()),meta(dexToken()),meta(sys())];}
function genesisInternalKeys(c,p,lab){return [meta(c.owner,true,true),meta(c.config),meta(c.player,false,true),meta(lab),meta(bonusKey(c),false,true),meta(cycleKey(c),false,true),meta(genesisMissionKey(c),false,true),meta(genesisPositionKey(c),false,true),meta(p.sol,false,true),meta(p.usdi),meta(p.mint),meta(p.token,false,true),meta(dexP(c,enc('personal-sol'),c.player.toBytes()),false,true),meta(p.personal,false,true),meta(dexSolUsdFeed()),meta(dexToken()),meta(sys())];}
function genesisCreatorMigrationKeys(c,p){return [meta(c.owner,true,true),meta(c.config),meta(c.player),meta(genesisMissionKey(c),false,true),meta(genesisPositionKey(c),false,true),meta(p.usdi),meta(p.mint),meta(genesisPrincipalKey(c),false,true),meta(genesisPrincipalUsdiKey(c),false,true),meta(p.sol,false,true),meta(p.token,false,true),meta(dexToken()),meta(sys())];}
function genesisPrincipalInitKeys(c,p){return [meta(c.owner,true,true),meta(c.config),meta(c.player),meta(genesisMissionKey(c)),meta(p.usdi),meta(p.mint),meta(genesisPrincipalKey(c),false,true),meta(genesisPrincipalUsdiKey(c),false,true),meta(dexToken()),meta(sys())];}
function genesisPrincipalKeys(c,p,lab){return [meta(c.owner,true,true),meta(c.config),meta(c.player,false,true),meta(lab),meta(bonusKey(c),false,true),meta(cycleKey(c),false,true),meta(genesisMissionKey(c),false,true),meta(genesisPrincipalKey(c),false,true),meta(p.usdi),meta(p.mint),meta(genesisPrincipalUsdiKey(c),false,true),meta(dexP(c,enc('personal-sol'),c.player.toBytes()),false,true),meta(p.personal,false,true),meta(dexSolUsdFeed()),meta(dexToken()),meta(sys())];}
async function genesisFundingBalances(c,p){
 return Promise.all([dexInternal(c,2,null),dexInternal(c,1,p)]);
}
let genesisReading=false,genesisLast=0,genesisNode=null,genesisReserves=null,genesisRefreshVersion=0;
function genesisPaintPair(){
 const input=document.getElementById('genesisAmount'),out=document.getElementById('genesisUsdiAmount'),total=document.getElementById('genesisDepositTotal'),btn=body.querySelector('[data-genesis-contribute]');
 if(!input||!out)return;out.value='';if(total)total.textContent='—';if(btn)btn.disabled=true;
 const status=document.getElementById('genesisDepositReason'),say=msg=>{if(status)status.textContent=msg;};
 const s=genesisReserves?.address===connected?genesisReserves:null,funds=s?.balances;
 const balance=document.getElementById('genesisFundingBalance');
 if(balance)balance.textContent=funds?'Saldo no jogo: '+dexFmt(funds[0],2)+' SOL + '+amount(funds[1])+' USDI':s?.balanceError?'Não foi possível consultar os saldos: '+s.balanceError:'Consultando saldos do jogo…';
 if(!connected)return say('Conecte a carteira.');
 if(busy)return say('Outra operação está em andamento.');
 if(!s)return say('Consultando missão. Use Atualizar missão se necessário.');
 if(s.price&&input.value.trim()){
  try{const n=dexUnits(input.value.trim().replace(',','.'),9),units=genesisRequiredUsdi(n,s.price);out.value=amount(units);if(total)total.textContent='US$ '+genesisUsdText(units*2n);}catch{}
 }
 if(!s.mission)return say('Missão ainda não inicializada.');
 if(s.paused)return say('Economia pausada. Despause no painel administrativo.');
 if(!s.mission.enabled)return say('Aportes desativados. Ative no painel administrativo.');
 if(s.mission.community>0n)return say('Aportes protegidos bloqueados até a regularização das posições antigas.');
 if(!s.price)return say('Cotação SOL/USD indisponível: '+(s.priceError||'aguarde e atualize a missão.'));
 if(!funds)return say('Não foi possível validar o saldo interno. '+(s.balanceError||'Atualize a missão.'));
 if(!input.value.trim())return say('Informe a quantidade de SOL para calcular o USDI correspondente.');
 try{
  const n=dexUnits(input.value.trim().replace(',','.'),9),units=genesisRequiredUsdi(n,s.price);
  const missing=[];
  if(funds[0]<n)missing.push(dexFmt(n-funds[0],2)+' SOL');
  if(funds[1]<units)missing.push(amount(units-funds[1])+' USDI');
  if(missing.length)return say('Falta no saldo interno: '+missing.join(' e ')+'. Deposite no Exchange ou reduza o aporte.');
  if(!s.canDeposit)return say('Aporte indisponível. Atualize a missão.');
  if(btn)btn.disabled=false;
  say('Aporte disponível. Confira os valores antes de assinar.');
 }catch(e){say('Quantidade inválida: '+String(e.message||e));}
}
function genesisPaintWithdrawal(){
 const input=document.getElementById('genesisWithdrawAmount'),out=document.getElementById('genesisWithdrawQuote'),btn=body.querySelector('[data-genesis-withdraw]');
 if(!input||!out||!btn)return;btn.disabled=true;out.textContent='—';
 const s=genesisReserves;if(busy||!s||s.address!==connected||!s.mission)return;
 try{
  let sol,usdi;
  if(s.principal&&(s.principal.sol>0n||s.principal.usdi>0n)){({sol,usdi}=genesisPrincipalQuote(input.value,s.principal));}
  else if(s.position?.shares){const shares=genesisPercentShares(input.value,s.position.shares);[sol,usdi]=genesisWithdrawQuote(shares,s.mission.total,...s.reserves);}
  else return;
  out.textContent=dexFmt(sol,2)+' SOL + '+amount(usdi)+' USDI';btn.disabled=false;
 }catch{}
}
body.addEventListener('input',e=>{if(e.target.id==='genesisAmount')genesisPaintPair();if(e.target.id==='genesisWithdrawAmount')genesisPaintWithdrawal();});
async function genesisRefresh(force=false){
 const out=document.getElementById('genesisStatus');if(!out||modal.hidden||!connected||busy||!window.HC_MULTIPLAYER_LOGIN_READY?.()||(!force&&genesisReading))return;
 if(!force&&genesisNode===out&&Date.now()-genesisLast<15000)return;
 const version=++genesisRefreshVersion;
 genesisNode=out;genesisLast=Date.now();genesisReading=true;genesisReserves=null;genesisPaintPair();genesisPaintWithdrawal();
 const address=connected,valid=()=>version===genesisRefreshVersion&&out.isConnected&&connected===address&&!modal.hidden&&!busy;
 const show=(id,value)=>{const el=document.getElementById(id);if(el)el.textContent=value;};
 try{
  const c=await context();if(!(await c.r.getGenesisHash()).startsWith('EtWTRABZaYq6iMfeYKouRu166VU2xqa1'))throw Error('Somente Devnet.');
  const pool=await dexPool(c,1),[reserves,state]=await Promise.all([dexRes(c,pool),genesisRead(c)]);if(!valid())return;
  const {mission,position,principal}=state;
  show('genesisPool',mission?.community>0n?'Posições antigas: reserva compartilhada de '+dexFmt(reserves[0],2)+' SOL / '+amount(reserves[1])+' USDI. Regularização necessária.':'Reserva protegida individual, separada da Exchange.');
  show('genesisPrincipalBalance',principal?dexFmt(principal.sol,2)+' SOL + '+amount(principal.usdi)+' USDI':position?.shares?'Posição legada · requer regularização':'0 SOL + 0 USDI');
  if(mission){
    genesisPaintActive(mission.active);show('genesisDonors',mission.contributors.toString());
    show('genesisSol',mission.community>0n?dexFmt(reserves[0]*mission.community/mission.total,2)+' SOL (legado)':'Reservas individuais');
    show('genesisMyLiquidity','US$ '+genesisUsdText(principal?.active||position?.active||0n));
    show('genesisMyBonus','+'+genesisTierBps(principal?.active||position?.active||0n)/100+'% de mineração');
    const start=Number(mission.rewardStart),end=start+2592000,now=Math.floor(Date.now()/1000);
    show('genesisRewardStatus',start===0?'BLOQUEADO':now<end?'ATIVO ATÉ '+new Date(end*1000).toLocaleDateString('pt-BR'):'ENCERRADO');
    show('genesisRewardInfo',start===0?'A recompensa começa na primeira conquista da meta.':now<end?'Bônus comunitário de mineração de HC ativo para todos os jogadores.':'O período único de 30 dias terminou.');
  }
  let price=null,balances=null,priceError='',balanceError='';try{price=await dexSolUsd(c);}catch(e){priceError=String(e.message||e);}try{balances=await genesisFundingBalances(c,pool);}catch(e){balanceError=String(e.message||e);}if(!valid())return;
  genesisReserves={address,price,reserves,mission,position,principal,balances,paused:c.paused,priceError,balanceError,canDeposit:!!(mission?.enabled&&!c.paused&&price&&mission.community===0n&&mission.total===0n)};
  const withdrawal=document.getElementById('genesisWithdrawAmount');if(withdrawal)withdrawal.disabled=!(position?.shares||principal?.sol||principal?.usdi);
  genesisPaintPair();genesisPaintWithdrawal();
  out.textContent=!mission?'Aguardando inicialização da missão após upgrade.':c.paused?'Economia pausada. Resgates continuam disponíveis.':!mission.enabled?'Aportes desativados. Resgates continuam disponíveis.':!price?'Cotação Pyth indisponível. Resgates continuam disponíveis.':mission.community>0n?'Aportes protegidos bloqueados até regularização das posições legadas.':'Devnet · reserva protegida. Confirme os limites de cotação antes de assinar.';
 }catch(e){if(valid())out.textContent='Consulta indisponível · '+String(e.message||e);}finally{if(version===genesisRefreshVersion)genesisReading=false;}
}

// IdleHub: public wallet is the canonical player identity. Never send authentication secrets.
// Reuse the normal custody withdrawal route; this is a balance read, never a second payout.
const idlehubMissionView=data.missions[1];
data.missions[1]=()=>idlehubMissionView().replace(
 '<button type="button" class="action hc-quiet" data-idlehub-refresh>Atualizar missão IdleHub</button>',
 '<div class="op-metrics"><div><small>SALDO DISPONÍVEL NO COFRE HC</small><b id="idlehubVaultBalance" aria-live="polite">—</b></div></div><p><small>Os 100 HC por voto entram automaticamente neste saldo, junto com os demais créditos do jogo. Não é necessário resgatar o voto. O saque para a carteira tem taxa de 2%.</small></p><div class="actions"><button type="button" class="action hc-quiet" data-idlehub-refresh>ATUALIZAR SALDO</button><button type="button" class="action op-cta" data-open="custody" data-idlehub-withdraw disabled>SACAR HC PARA WALLET</button></div>'
);
let idlehubReadVersion=0,idlehubNode=null,idlehubLast=0,idlehubReading=false,idlehubOwner=null;
async function refreshIdleHubMission(force=false){
 const out=document.getElementById('idlehubMissionStatus'),link=document.getElementById('idlehubVoteLink'),prepare=body.querySelector('[data-idlehub-prepare]'),balance=document.getElementById('idlehubVaultBalance'),withdraw=body.querySelector('[data-idlehub-withdraw]');
 if(!out||!link||!prepare||!balance||!withdraw||modal.hidden||(connected&&!window.HC_MULTIPLAYER_LOGIN_READY?.()))return;
 const address=connected,changed=idlehubNode!==out||idlehubOwner!==address;
 if(!changed&&!force&&(busy||idlehubReading||Date.now()-idlehubLast<15000))return;
 const version=++idlehubReadVersion;
 idlehubNode=out;idlehubOwner=address;idlehubLast=Date.now();idlehubReading=true;
 const valid=()=>version===idlehubReadVersion&&out.isConnected&&address===connected&&!modal.hidden;
 if(changed||force){balance.textContent='—';withdraw.disabled=true;link.hidden=true;link.removeAttribute('href');prepare.hidden=true;}
 try{
  if(!address||walletProvider()?.publicKey?.toString()!==address){balance.textContent='—';withdraw.disabled=true;link.hidden=true;prepare.hidden=true;out.textContent='Conecte a carteira.';return;}
  if(changed||force)out.textContent='Consultando saldo HC na Devnet…';
  const c=await context(),personal=dexP(c,enc('personal'),c.player.toBytes());
  const [player,vault]=await c.r.getMultipleAccountsInfo([c.player,personal],'confirmed');if(!valid())return;
  if(walletProvider()?.publicKey?.toString()!==address){balance.textContent='—';withdraw.disabled=true;link.hidden=true;prepare.hidden=true;out.textContent='Reconecte sua carteira.';return;}
  if(!player){balance.textContent='0 HC';withdraw.disabled=true;link.hidden=true;prepare.hidden=true;out.textContent='Conclua o cadastro no jogo antes de votar.';return;}
  let n=0n;
  if(vault){
   if(!vault.owner.equals(dexToken())||vault.data.length!==165||!pk(vault.data.slice(0,32)).equals(c.mint)||!pk(vault.data.slice(32,64)).equals(c.config)||vault.data[108]!==1)throw Error('Cofre HC inválido.');
   n=new DataView(vault.data.buffer,vault.data.byteOffset,vault.data.byteLength).getBigUint64(64,true);
  }
  balance.textContent=dexDisplay(n,0)+' HC';withdraw.disabled=!vault||n===0n||c.paused;
  if(cityChainOwner===address&&!busy){personalHC=n;paintChainHUD();}
  if(c.paused){link.hidden=true;prepare.hidden=true;out.textContent='Economia pausada temporariamente. Saldo preservado.';return;}
  if(!vault){link.hidden=true;prepare.hidden=false;out.textContent='Ative seu cofre HC uma única vez para receber os votos.';return;}
  prepare.hidden=true;
  // Readiness and payout balance are independent: existing HC remains visible even if IdleHub is unavailable.
  try{
   const response=await fetch('/api/idlehub-status',{cache:'no-store',signal:AbortSignal.timeout(6000)});
   if(!response.ok)throw Error('Consulta indisponível.');
   const state=await response.json();if(!valid())return;
   if(!state.enabled||typeof state.jogo!=='string'||!/^[-a-z0-9]{1,100}$/.test(state.jogo)){link.hidden=true;out.textContent='Novos votos aguardando configuração no servidor. Saldo do cofre atualizado.';return;}
   const url=new URL('https://idlehub.io/votar/'+state.jogo);url.searchParams.set('jogador',address);
   link.href=url.href;link.hidden=false;out.textContent='Saldo atualizado na Devnet. A recompensa de 100 HC entra automaticamente após confirmação do voto.';
  }catch{if(valid()){link.hidden=true;out.textContent='Saldo atualizado. Consulta de novos votos indisponível no momento.';}}
 }catch{if(valid()){balance.textContent='Indisponível';withdraw.disabled=true;link.hidden=true;prepare.hidden=true;out.textContent='Não foi possível consultar o cofre. Atualize e tente novamente.';}}
 finally{if(version===idlehubReadVersion)idlehubReading=false;}
}
body.addEventListener('click',async e=>{
 const refresh=e.target.closest('[data-idlehub-refresh]');if(refresh){void refreshIdleHubMission(true);return;}
 const btn=e.target.closest('[data-idlehub-prepare]');if(!btn||busy)return;
 const out=document.getElementById('idlehubMissionStatus');if(!out)return;
 beginBusy('Ativação de cofre IdleHub');btn.disabled=true;
 try{
  const c=await context();if(c.paused)throw Error('Economia pausada.');if(!await c.r.getAccountInfo(c.player,'confirmed'))throw Error('Conclua o cadastro antes.');
  const personal=dexP(c,enc('personal'),c.player.toBytes());
  if(!await c.r.getAccountInfo(personal,'confirmed')){
   if(!confirm('Ativar cofre HC para receber recompensas? Apenas aluguel da conta e taxa de rede na Devnet.'))return;
   await dexTx(c,[await dexIx(c,'initialize_personal',[meta(c.owner,true,true),meta(c.config),meta(c.player),meta(c.mint),meta(personal,false,true),meta(dexToken()),meta(sys()),meta(dexRent())])]);
  }
 }catch(err){out.textContent=String(err.message||err);return;}
 finally{busy=false;btn.disabled=false;void refreshIdleHubMission(true);}
});
setInterval(()=>void refreshIdleHubMission(),1000);

const genesisAdmin=data.admin[1];data.admin[1]=()=>genesisAdmin()+(isCreator()?'<section class="hc-menu-card"><h2>Operação Gênesis · Devnet</h2><p>Inicialize com a economia pausada. Ative apenas para testes controlados após o upgrade. Desativar aportes não bloqueia resgates.</p><div class="actions"><button class="action" data-genesis-admin="init">INICIALIZAR MISSÃO</button><button class="action" data-genesis-admin="enable">ATIVAR APORTES</button><button class="action" data-genesis-admin="disable">DESATIVAR APORTES</button><button class="action" data-genesis-admin="migrate">MIGRAR APORTE AUDITADO (2 SOL)</button></div><p id="genesisAdminStatus" role="status">Consulte a missão antes de ativar.</p></section>':'');
body.addEventListener('click',async e=>{
 const btn=e.target.closest('[data-genesis-refresh],[data-genesis-contribute],[data-genesis-withdraw],[data-genesis-admin]');if(!btn)return;
 if(btn.hasAttribute('data-genesis-refresh')){void genesisRefresh(true);return;}if(busy||btn.disabled)return;
 const out=document.getElementById(btn.hasAttribute('data-genesis-admin')?'genesisAdminStatus':'genesisStatus');if(!out)return;
 const requestedSol=document.getElementById('genesisAmount')?.value,requestedUsdi=document.getElementById('genesisUsdiAmount')?.value,requestedPct=document.getElementById('genesisWithdrawAmount')?.value;
 const resultOut=btn.hasAttribute('data-genesis-admin')?out:document.getElementById('genesisOperationResult')||out;
 resultOut.textContent='Preparando operação…';
 beginBusy('Operação Gênesis');btn.disabled=true;
 // Invalidate all in-flight pre-operation snapshots, including a manual refresh.
 ++genesisRefreshVersion;genesisReading=false;genesisReserves=null;genesisPaintPair();genesisPaintWithdrawal();
 try{
  const c=await context();if(!(await c.r.getGenesisHash()).startsWith('EtWTRABZaYq6iMfeYKouRu166VU2xqa1'))throw Error('Somente Devnet.');
  const {mission,position}=await genesisRead(c);const key=genesisMissionKey(c);let signature;
  if(btn.hasAttribute('data-genesis-admin')){
   if(!isCreator()||!c.owner.equals(c.admin))throw Error('Acesso administrativo restrito.');
   const action=btn.dataset.genesisAdmin;
   if(action==='init'){
    if(mission)throw Error('Missão já inicializada.');if(!c.paused)throw Error('Pause a economia primeiro.');
    if(!confirm('Inicializar Operação Gênesis desativada na Devnet? Taxa e aluguel de conta em SOL Devnet.'))throw Error('Cancelado.');
    signature=await dexTx(c,[await dexIx(c,'initialize_genesis_liquidity',[meta(c.owner,true,true),meta(c.config),meta(dexP(c,enc('genesis-mission'),c.config.toBytes())),meta(key,false,true),meta(sys())])]);
   }else if(action==='migrate'){
    if(!c.paused||!mission||mission.enabled)throw Error('Pause a economia e desative aportes antes de migrar.');
    const {mission:m,position:old,principal}=await genesisRead(c);
    if(principal||m?.contributors!==1n||m.community!==265335495n||old?.shares!==265335495n||m.active!==265346552n||old.active!==265346552n)throw Error('Posição mudou desde a auditoria. Não migrar sem nova reconciliação.');
    const p=await dexPool(c,1),[sol,usdi]=await dexRes(c,p);
    if(sol<2000000000n||usdi<132673276n)throw Error('Reserva insuficiente. Não migrar sem recomposição.');
    if(!confirm('DEVNET: migrar sua posição antiga integralmente para a reserva protegida de 2 SOL + 132,673276 USDI? O bônus e a base de aporte são preservados. Esta instrução retira essas quantidades do pool compartilhado e encerra as cotas antigas. Taxa e aluguel adicionais.'))throw Error('Cancelado.');
    signature=await dexTx(c,[await dexIx(c,'migrate_genesis_creator_principal',genesisCreatorMigrationKeys(c,p))]);
   }else{
    if(!mission)throw Error('Inicialize a missão primeiro.');
    const enable=action==='enable';if(!confirm(enable?'Ativar somente para testes controlados na Devnet? Resgates serão possíveis sem bloqueio; não use fundos reais.':'Desativar novos aportes? Resgates continuarão disponíveis.'))throw Error('Cancelado.');
    signature=await dexTx(c,[await dexIx(c,'set_genesis_liquidity_enabled',[meta(c.owner,true),meta(c.config),meta(key,false,true)],[enable?1:0])]);
   }
  }else{
   if(!mission)throw Error('Missão não inicializada.');
   const deposit=btn.hasAttribute('data-genesis-contribute'),p=await dexPool(c,1);
   if(deposit&&(!mission.enabled||c.paused))throw Error('Aportes desativados.');
   if(deposit&&(mission.community!==0n||mission.total!==0n))throw Error('Regularize as posições legadas antes de novos aportes.');
   // Require the existing player and mining accounts for withdrawals; never ask for new accounts to redeem.
   const lab=deposit?await ensureLaboratories(c):laboratoryKey(c);
   if(deposit)await ensureCycle(c,lab);
   const [fresh,reserves]=await Promise.all([genesisRead(c),dexRes(c,p)]);if(!fresh.mission)throw Error('Missão indisponível.');
   const ixs=[];
   if(deposit){
    const sol=dexUnits(requestedSol.trim().replace(',','.'),9),funds=await genesisFundingBalances(c,p),price=await dexSolUsd(c),usdi=genesisRequiredUsdi(sol,price);
    const quoteChanged=requestedUsdi!==amount(usdi);
    const shownUsdi=document.getElementById('genesisUsdiAmount'),shownTotal=document.getElementById('genesisDepositTotal');
    if(shownUsdi)shownUsdi.value=amount(usdi);if(shownTotal)shownTotal.textContent='US$ '+genesisUsdText(usdi*2n);
    if(fresh.mission.community!==0n||fresh.mission.total!==0n)throw Error('Regularize as posições legadas antes de novos aportes.');
    if(funds[0]<sol||funds[1]<usdi)throw Error('Saldo SOL ou USDI insuficiente no jogo.');
    const {min,max}=genesisPrincipalBounds(usdi,funds[1]);
    if(!confirm((quoteChanged?'Cotação atualizada. Confira os novos valores.\n\n':'')+'DEVNET: aplicar '+dexFmt(sol,2)+' SOL + aproximadamente '+amount(usdi)+' USDI. Autoriza USDI entre '+amount(min)+' e '+amount(max)+' (variação máxima de 0,5%). O valor efetivamente depositado em cada moeda fica protegido. Taxas de rede e eventual aluguel adicionais.'))throw Error('Cancelado.');
    if(!fresh.principal)ixs.push(await dexIx(c,'initialize_genesis_principal',genesisPrincipalInitKeys(c,p)));
    ixs.push(await dexIx(c,'deposit_genesis_principal',genesisPrincipalKeys(c,p,lab),[...dexU64(sol),...dexU64(min),...dexU64(max)]));
   }else if(fresh.principal&&(fresh.principal.sol>0n||fresh.principal.usdi>0n)){
    const {pct,sol,usdi}=genesisPrincipalQuote(requestedPct,fresh.principal);
    if(!confirm('DEVNET: resgatar '+requestedPct+'% do principal protegido: '+dexFmt(sol,2)+' SOL + '+amount(usdi)+' USDI para o saldo interno do jogo? O bônus individual será recalculado.'))throw Error('Cancelado.');
    ixs.push(await dexIx(c,'withdraw_genesis_principal',genesisPrincipalKeys(c,p,lab),[Number(pct&255n),Number(pct>>8n),...dexU64(sol),...dexU64(usdi)]));
   }else{
    if(!fresh.position?.shares)throw Error('Nenhuma posição ativa.');
    const shares=genesisPercentShares(requestedPct,fresh.position.shares),[sol,usdi]=genesisWithdrawQuote(shares,fresh.mission.total,...reserves);
    if(!confirm('ATENÇÃO: posição legada. Este resgate proporcional não restitui necessariamente o principal original. Confira a regularização antes de prosseguir. Resgatar '+dexFmt(sol,2)+' SOL + '+amount(usdi)+' USDI para o saldo interno?'))throw Error('Cancelado.');
    ixs.push(await dexIx(c,'withdraw_genesis_internal',genesisInternalKeys(c,p,lab),[...dexU64(shares),...dexU64(sol),...dexU64(usdi)]));
   }
   signature=await dexTx(c,ixs);
  }
  resultOut.textContent='Transação confirmada: '+signature;toast('Operação Gênesis confirmada na Devnet.');
  if(btn.hasAttribute('data-genesis-contribute')){const field=document.getElementById('genesisAmount');if(field&&field.value===requestedSol)field.value='';}
 }catch(err){resultOut.textContent=String(err.message||err);toast('Confira o status antes de repetir.');}
 finally{busy=false;genesisReserves=null;genesisPaintPair();genesisPaintWithdrawal();if(btn.hasAttribute('data-genesis-admin'))btn.disabled=false;else{btn.disabled=true;await genesisRefresh(true);void syncWalletCity();}}
});
setInterval(()=>void genesisRefresh(),1000);
const ccTeamOpenOriginal=openPanel;
data.ownedInventory=['Meus CyberPunks e notebooks · Devnet',()=>data.inventory[1]()+'<button class="action" type="button" data-open="teamDock">Voltar à equipe</button>'];
data.teamSlot=['Equipar / desequipar CyberPunk · Devnet',()=>'<section class="hc-menu-card"><h3>Slot '+(ccTeamFocus+1)+'</h3><button type="button" class="action hc-quiet" data-inventory-load>Atualizar equipamentos</button><div id="hcInventoryItems" data-equip-slot="'+ccTeamFocus+'" role="status">Consultando equipamentos…</div></section><button type="button" class="action" data-open="teamDock">Voltar à equipe</button>'];
function ccTeamOpenSlot(){ccTeamOpenOriginal('teamSlot');const refresh=body.querySelector('[data-inventory-load]');if(refresh&&!busy){hcAutoReads.set(refresh,connected);refresh.click();}}
// A vacant, unlocked team position offers the existing kind-0 CyberPunk box.
// No purchase or equipment change happens until the player explicitly authorizes it.
data.mercenaryBox=['Adicionar mercenário · Devnet',()=>{
 const slot=ccTeamFocus;
 setTimeout(refreshBoxShelf,0);
 return '<section class="hc-menu-card"><h3>Adicionar mercenário ao slot '+(slot+1)+'</h3><p>Já tem um CyberPunk? Selecione um mercenário e um notebook disponíveis no inventário para equipar nesta posição, sem comprar outra caixa.</p><button type="button" class="action" data-cc-team-add>EQUIPAR CYBERPUNK</button></section><section class="hc-menu-card hc-box-card"><div class="hc-crate"><img class="hc-crate-art" src="assets/caixa-hacker.webp?v=1" alt="Caixa de mercenário" width="900" height="900" decoding="async"></div><h3>Recrute um mercenário</h3><p>Adquira um CyberPunk para sua equipe'+(Number.isInteger(slot)&&slot>=0?' · posição '+(slot+1):'')+'. A raridade é sorteada pelo ORAO. Depois da abertura, equipe o personagem com um notebook disponível.</p><small>Escolha como pagar</small><div class="actions"><button type="button" class="action" data-test-box="0">25.000 HC</button><button type="button" class="action" data-test-box="0" data-currency="1">2,5 USDI</button></div><p class="muted">Preço inclui 2%. Custos de rede e oráculo em SOL são adicionais. Nenhuma compra sem sua autorização.</p></section><section class="hc-menu-card"><h3>Minhas caixas pendentes</h3><div id="hcPendingBoxes" role="status">Carregando caixas…</div></section><div class="actions"><button type="button" class="action" data-open="market">Ver todas as caixas</button><button type="button" class="action" data-open="teamDock">Voltar à equipe</button></div>';
}];
openPanel=function(key,note=''){
 if(key==='teamDock'&&ccTeamDock){modal.hidden=true;ccTeamDock.open=true;ccTeamRender(true);if(note)toast(note);if(connected&&!busy&&!cityChainPlayer)void syncWalletCity();return;}
 return ccTeamOpenOriginal(key,note);
};
body.addEventListener('click',e=>{
 const button=e.target.closest('[data-cc-team-add]');
 if(!button||body.dataset.panel!=='mercenaryBox')return;
 if(busy){toast('Conclua a operação atual primeiro.');return;}
 const p=cityChainOwner===connected?cityChainPlayer:null;
 if(!p||!Number.isInteger(ccTeamFocus)||ccTeamFocus<0||ccTeamFocus>=(p.capacity??16)||!p.equipment[ccTeamFocus]||p.equipment[ccTeamFocus].active){toast('Esta posição não está mais disponível. Consulte sua equipe.');return;}
 ccTeamOpenSlot();
});
ccTeamDock.addEventListener('click',e=>{
 const b=e.target.closest('[data-cc-team-slot],[data-cc-team-leader],[data-cc-team-manage],[data-cc-team-inventory]');if(!b||!connected||cityChainOwner!==connected||!cityChainPlayer)return;
 if(b.hasAttribute('data-cc-team-inventory')){ccTeamOpenOriginal('ownedInventory');return;}
 const p=cityChainPlayer,cap=p.capacity??16;
 if(b.hasAttribute('data-cc-team-slot')){const i=Number(b.dataset.ccTeamSlot);if(!Number.isInteger(i)||i<0||i>=cap||!p.equipment[i])return;ccTeamFocus=i;ccTeamRender(true);if(!p.equipment[i].active){ccTeamOpenOriginal('mercenaryBox');return;}}
 else if(b.hasAttribute('data-cc-team-manage')){if(busy){toast('Conclua a operação atual primeiro.');return;}ccTeamOpenSlot();return;}
 else if(b.hasAttribute('data-cc-team-leader')&&p.equipment[ccTeamFocus]?.active){
  ccTeamPrefs.leader=ccTeamFocus;
  ccTeamSave();ccTeamApply(p,connected);
 }
 ccTeamRender(true);
});
const ccTeamPreviousAct=act;
act=function(a){
 if(a.startsWith('select:')&&connected&&cityChainOwner===connected&&cityChainPlayer){const active=cityChainPlayer.equipment.map((e,i)=>e.active?i:-1).filter(i=>i>=0),slot=active[Number(a.split(':')[1])];if(slot!==undefined){ccTeamPrefs.leader=slot;ccTeamFocus=slot;ccTeamSave();ccTeamApply(cityChainPlayer,connected);modal.hidden=true;}return;}
 return ccTeamPreviousAct(a);
};
ccTeamDock.addEventListener('toggle',()=>{if(ccTeamDock.open)ccTeamRender(true);});
setInterval(()=>{if(!document.hidden&&ccTeamDock.open)ccTeamRender();},1000);


const characterAdminPanel=data.admin[1];
data.admin[1]=()=>characterAdminPanel()+(isCreator()?'<section class="hc-menu-card"><h2>CyberPunks · lote inicial</h2><p>1.200 identidades exclusivas. Personagens anteriores são preservados.</p><button class="action" data-character-registry="init">INICIALIZAR REGISTRO</button><button class="action" data-character-registry="read">Consultar estoque</button><button class="action" data-character-registry="creator-epics">RESERVAR 40 ÉPICOS PARA CREATOR REWARDS</button><p id="characterRegistryStatus" role="status">Inicialize uma vez após o upgrade.</p></section>':'');
body.addEventListener('click',async e=>{
 const b=e.target.closest('[data-character-registry]');if(!b||busy)return;
 const out=document.getElementById('characterRegistryStatus');if(!out)return;
 beginBusy('Registro de CyberPunks');b.disabled=true;
 try{
  const c=await context();if(!isCreator()||!c.owner.equals(c.admin)||!(await c.r.getGenesisHash()).startsWith('EtWTRABZaYq6iMfeYKouRu166VU2xqa1'))throw Error('Somente administração Devnet.');
  let stock=await characterRegistryRead(c);
  if(!stock&&b.dataset.characterRegistry==='init'){
   if(!confirm('Inicializar o registro global dos 1.200 CyberPunks? Custo de rede e aluguel em SOL Devnet.'))return;
   await dexTx(c,[await dexIx(c,'initialize_character_registry',[meta(c.owner,true,true),meta(c.config),meta(characterRegistryKey(c),false,true),meta(sys())])]);
   stock=await characterRegistryRead(c);
  }
  if(b.dataset.characterRegistry==='creator-epics'){
   if(!stock)throw Error('Inicialize o registro global primeiro.');
   const pool=dexP(c,enc('creator-epic-pool-v1'),c.config.toBytes());
   const existing=await c.r.getAccountInfo(pool,'finalized');
   if(existing){if(!existing.owner.equals(c.program||pk('7CeVcqbzf9tvemcu4zoz3UhVVkfm2qNRkzWK9FRHN9ZP'))||existing.data.length!==89)throw Error('Reserva épica inválida.');out.textContent='Reserva épica já inicializada: '+(40-existing.data[88])+' disponíveis.';return;}
   if(!confirm('Reservar 40 CyberPunks épicos exclusivos para os criadores? Serão retirados do estoque de caixas, sem custo em CC. Apenas aluguel da conta e taxa SOL Devnet.'))return;
   await dexTx(c,[await dexIx(c,'initialize_creator_epic_pool',[meta(c.owner,true,true),meta(c.config),meta(characterRegistryKey(c),false,true),meta(pool,false,true),meta(sys())])]);
   const p=await c.r.getAccountInfo(pool,'confirmed');if(!p||p.data.length!==89)throw Error('Reserva ainda não confirmada.');
   out.textContent='40 CyberPunks épicos reservados para Creator Rewards.';return;
  }
  out.textContent=stock?'Disponíveis: '+stock.available+' · Reservados: '+stock.pending+' · Emitidos: '+stock.used:'Registro não inicializado. Faça o upgrade antes de inicializar.';
 }catch(e){out.textContent=String(e.message||e);}finally{busy=false;b.disabled=false;}
});

async function decodeTechnology(c,a){
 if(!a)return {level:0,attempts:0,pending:false,seed:null};
 const d=a.data;if(!a.owner.equals(c.program)||d.length!==79||!equal(d.slice(0,8),await disc('account:TechnologyProgress'))||!pk(d.slice(8,40)).equals(c.owner)||d[46]>1)throw Error('Conta de tecnologia inválida.');
 const v=new DataView(d.buffer,d.byteOffset,d.byteLength),level=v.getUint16(40,true);
 if(level>10)throw Error('Nível tecnológico inválido.');
 return {level,attempts:v.getUint32(42,true),pending:!!d[46],seed:d.slice(47,79)};
}
const researchPrice=level=>{let p=1000000000n;for(let i=0;i<level;i++)p=p*3n/2n;return p;};
const researchLabel=level=>Number(researchPrice(level))/1e6;
const researchFormat=level=>researchLabel(level).toLocaleString('pt-BR',{maximumFractionDigits:6});
data.lab=['Central Tecnológica',()=>{
 setTimeout(()=>{if(!busy&&document.getElementById('hcTechState'))void refreshTechnology();},0);
 return '<section class="hc-menu-card"><h3>PESQUISA E DESENVOLVIMENTO</h3><div id="hcTechState" role="status">Consultando tecnologia na Devnet…</div><div class="item">Nível atual <strong id="hcTechLevel">—</strong></div><div class="item">Preço por tentativa <strong id="hcTechPrice">—</strong></div><div class="item">Chance de sucesso <strong id="hcTechChance">—</strong></div><div class="item">Bônus de produção <strong id="hcTechBonus">—</strong></div><p class="muted">Cada descoberta avança um nível. Uma falha consome o custo da tentativa. Taxas ORAO e SOL adicionais.</p><div class="actions"><button class="action" data-tech-refresh>Atualizar</button><button class="action" data-tech-start disabled>PESQUISAR</button><button class="action" data-tech-reveal hidden>REVELAR RESULTADO</button></div><details><summary>Progressão tecnológica</summary>'+Array.from({length:10},(_,i)=>'<div class="item">Nível '+(i+1)+' · +'+(i+1)*5+'% produção <strong>'+researchFormat(i)+' HC · '+(60-5*i)+'%</strong></div>').join('')+'</details></section>';
}];
function paintTechnology(state,message){
 const out=document.getElementById('hcTechState');if(!out)return;
 const set=(id,v)=>{const n=document.getElementById(id);if(n)n.textContent=v;};
 set('hcTechState',message||(state.pending?'Sorteio solicitado. Revele quando o ORAO confirmar.':'Tentativas registradas: '+state.attempts));
 set('hcTechLevel',state.level+'/10');set('hcTechBonus','+'+state.level*5+'%');
 set('hcTechPrice',state.level===10?'Concluído':researchFormat(state.level)+' HC');set('hcTechChance',state.level===10?'—':(60-state.level*5)+'%');
 const start=document.querySelector('[data-tech-start]'),reveal=document.querySelector('[data-tech-reveal]');
 if(start){start.disabled=state.pending||state.level>=10;start.textContent=state.level===10?'NÍVEL MÁXIMO':'PESQUISAR · '+researchFormat(state.level)+' HC';}
 if(reveal){reveal.hidden=!state.pending;reveal.disabled=false;}
}
async function refreshTechnology(){
 const out=document.getElementById('hcTechState');if(!out)return;
 try{const c=await context();const a=await c.r.getAccountInfo(technologyKey(c),'confirmed');if(!out.isConnected||connected!==c.owner.toString())return;paintTechnology(await decodeTechnology(c,a));}
 catch(e){if(out.isConnected)out.textContent=String(e.message||e);}
}
body.addEventListener('click',async e=>{
 const btn=e.target.closest('[data-tech-refresh],[data-tech-start],[data-tech-reveal]');if(!btn||busy)return;
 if(btn.hasAttribute('data-tech-refresh')){await refreshTechnology();return;}
 const out=document.getElementById('hcTechState');if(!out)return;
 beginBusy('Pesquisa tecnológica');btn.disabled=true;
 try{
  const c=await context();if(!(await c.r.getGenesisHash()).startsWith('EtWTRABZaYq6iMfeYKouRu166VU2xqa1'))throw Error('Somente Devnet.');
  const key=technologyKey(c),a=await c.r.getAccountInfo(key,'confirmed'),before=await decodeTechnology(c,a);
  const own=meta(c.owner,true,true),config=meta(c.config),player=meta(c.player),tech=meta(key,false,true);
  if(btn.hasAttribute('data-tech-start')){
   if(before.pending||before.level>=10)throw Error('Pesquisa pendente ou nível máximo.');
   if(!confirm('Pesquisar por '+researchFormat(before.level)+' HC? Chance: '+(60-before.level*5)+'%. Taxas ORAO e SOL adicionais.'))return;
   const source=dexP(c,enc('personal'),c.player.toBytes()),reserve=dexP(c,enc('reserve'),c.config.toBytes());
   const oracle=await oraoSetup(c,key),ixs=[];
   if(!a)ixs.push(await dexIx(c,'initialize_technology',[own,config,player,tech,meta(sys())]));
   ixs.push(await dexIx(c,'start_technology',[own,config,player,tech,meta(c.mint),meta(source,false,true),meta(reserve,false,true),...oracle.keys.slice(0,4),meta(dexToken()),meta(sys())],Array.from(oracle.seed)));
   await dexTx(c,ixs,v=>{if(out.isConnected)out.textContent=v;});
   paintTechnology(await decodeTechnology(c,await c.r.getAccountInfo(key,'confirmed')),'Pesquisa enviada ao ORAO.');
  }else{
   if(!before.pending)throw Error('Nenhuma pesquisa pendente.');
   const randomness=oraoP(enc('orao-vrf-randomness-request'),before.seed);
   const oracle=await c.r.getAccountInfo(randomness,'confirmed');
   if(!oracle||!oracle.owner.equals(pk(ORAO_PID))||oracle.data.length<137||oracle.data[8]!==1)throw Error('Sorteio ainda pendente no ORAO. Tente revelar novamente, sem nova cobrança em HC.');
   const labs=await laboratoryMetas(c);if(labs.length!==3)throw Error('Ative o ciclo de mineração.');
   await dexTx(c,[await dexIx(c,'reveal_technology',[own,config,meta(c.player,false,true),tech,meta(randomness),...labs])],v=>{if(out.isConnected)out.textContent=v;});
   const after=await decodeTechnology(c,await c.r.getAccountInfo(key,'confirmed'));
   paintTechnology(after,after.level>before.level?'Parabéns! Tecnologia nível '+after.level+' desbloqueada.':'Pesquisa sem sucesso. Seu progresso foi preservado.');
  }
  await syncWalletCity();
 }catch(err){if(out.isConnected)out.textContent=String(err.message||err);}
 finally{busy=false;if(btn.isConnected)btn.disabled=false;}
});

const characterExperienceKey=(c,item)=>dexP(c,enc('character-xp-v1'),item.toBytes());
async function readCharacterExperience(c,items){
 const keys=items.map(i=>characterExperienceKey(c,i)),rows=keys.length?await c.r.getMultipleAccountsInfo(keys,'confirmed'):[],d=await disc('account:CharacterExperience');
 return new Map(items.map((item,i)=>{
  const a=rows[i];
  if(!a)return [item.toBase58(),{item:item.toBase58(),registered:false,minedNumerator:0n}];
  if(!a.owner.equals(c.program)||a.data.length!==56||!equal(a.data.slice(0,8),d)||!pk(a.data.slice(8,40)).equals(item))throw Error('Registro de experiência inválido.');
  return [item.toBase58(),{item:item.toBase58(),registered:true,minedNumerator:new DataView(a.data.buffer,a.data.byteOffset,a.data.byteLength).getBigUint64(40,true)+(new DataView(a.data.buffer,a.data.byteOffset,a.data.byteLength).getBigUint64(48,true)<<64n)}];
 }));
}
const militaryRanks=['Recruta','Soldado','Sargento','Capitão','Coronel','General'];
function experienceThreshold(level){const n=Math.min(100,Math.max(1,level))-1;return 100*n+Math.floor(90100*n*Math.max(0,n-1)/(99*98));}
function characterExperienceHtml(x,state){
 if(!x)return '<p class="muted">'+(state==='ready'?'Equipe um personagem com identidade individual para registrar XP.':'Consultando experiência…')+'</p>';
 if(x.representative===false)return '<p class="muted">XP militar: somente o representante fixo do clã evolui. Este CyberPunk continua minerando HC.</p>';
 const xp=x.minedNumerator/1800000000n;
 let level=1;while(level<100&&xp>=BigInt(experienceThreshold(level+1)))level++;
 const rank=Math.min(5,Math.floor(level/20)),maximum=level===100,required=maximum?100000:experienceThreshold(level+1)-experienceThreshold(level),progress=maximum?100000:Number(xp-BigInt(experienceThreshold(level)));
 return '<section style="margin:10px 0;padding:10px;border:1px solid #554078;border-radius:8px;background:#171426"><div style="display:flex;justify-content:space-between;gap:8px"><strong>Nível '+level+' · '+militaryRanks[rank]+'</strong><small>'+(maximum?'NÍVEL MÁXIMO':progress.toLocaleString('pt-BR')+' / '+required.toLocaleString('pt-BR')+' XP')+'</small></div><progress aria-label="Experiência até o próximo nível" value="'+progress+'" max="'+required+'" style="width:100%;height:10px;accent-color:#a66bff"></progress><small>XP total: '+xp.toLocaleString('pt-BR')+' · 2 XP por HC minerado'+' · '+(rank<5?'Próxima patente: '+militaryRanks[rank+1]+' (nível '+(rank+1)*20+')':'Patente máxima')+'</small>'+(!x.registered?'<button type="button" class="action" data-character-xp-init="'+x.item+'">ATIVAR XP</button><small>Registro inicial: aluguel e taxa de rede em SOL Devnet.</small>':'<small style="display:block">Experiência confirmada na blockchain.</small>')+'</section>';
}
body.addEventListener('click',async e=>{
 const b=e.target.closest('[data-character-xp-init]');if(!b||busy)return;
 if(!confirm('Registrar XP deste CyberPunk? Nenhum HC será cobrado. Aluguel da conta e taxa em SOL Devnet.'))return;
 beginBusy('Ativação de XP');b.disabled=true;
 try{
  const c=await context(),item=pk(b.dataset.characterXpInit),key=characterExperienceKey(c,item);
  if(!await c.r.getAccountInfo(key,'confirmed'))await dexTx(c,[await dexIx(c,'initialize_character_experience',[meta(c.owner,true,true),meta(item),meta(key,false,true),meta(sys())])]);
  await syncWalletCity();ccTeamRender(true);toast('Registro de XP confirmado.');
 }catch(err){toast(String(err.message||err));}finally{busy=false;if(b.isConnected)b.disabled=false;}
});

const experienceInstructions=new WeakMap();
async function miningExperiencePairs(c,player){
 // Exactly one representative: at most three additional account keys, independent of team size.
 const membership=militaryMembershipKey(c,player),d=await militaryRecord(c,membership,'MilitaryMembership',112);
 if(!d)return [];
 const hacker=pk(d.slice(72,104));
 const assignments=Array.from({length:24},(_,i)=>dexP(c,enc('assignment'),player.toBytes(),Uint8Array.of(i)));
 const records=await c.r.getMultipleAccountsInfo(assignments,'confirmed'),ad=await disc('account:EquipmentAssignment');
 const i=records.findIndex(a=>a&&a.owner.equals(c.program)&&a.data.length===72&&equal(a.data.slice(0,8),ad)&&pk(a.data.slice(8,40)).equals(hacker));
 if(i<0)return [];
 const xp=await readCharacterExperience(c,[hacker]);
 if(!xp.get(hacker.toBase58())?.registered)return [];
 return [[meta(membership),meta(assignments[i]),meta(characterExperienceKey(c,hacker),false,true)]];
}
function attachMiningExperience(tx){
 // Respect the Solana legacy packet limit; never create an oversized transaction.
 // If a large team does not fit, fail before signature rather than silently dropping XP.
 for(const ix of tx.instructions){
  const entry=experienceInstructions.get(ix);if(!entry)continue;
  const offset=ix.keys.length-(entry.genesisLast?1:0);
  ix.keys.splice(offset,0,...entry.pairs.flat());
 }
 let fits=false;try{const message=tx.compileMessage();fits=message.serialize().length+1+message.header.numRequiredSignatures*64<=1232;}catch{}
 if(!fits&&tx.instructions.some(ix=>experienceInstructions.has(ix)))throw Error('A transação com XP militar excede o limite da rede. Nenhuma transação foi enviada.');
}

const militaryMembershipKey=(c,player=c.player)=>dexP(c,enc('military-member-v1'),player.toBytes());
const militaryInviteKey=(c,clan,recipient)=>dexP(c,enc('military-invite-v1'),clan.toBytes(),recipient.toBytes());
async function militaryRecord(c,key,type,size){
 const a=await c.r.getAccountInfo(key,'confirmed');
 if(!a)return null;
 if(!a.owner.equals(c.program)||a.data.length!==size||!equal(a.data.slice(0,8),await disc('account:'+type)))throw Error('Registro militar inválido: '+type);
 return a.data;
}
async function militaryClanRead(c,key){
 const d=await militaryRecord(c,key,'MilitaryClan',87);if(!d)return null;
 let pos=40;const v=new DataView(d.buffer,d.byteOffset,d.byteLength);
 const str=max=>{const n=v.getUint32(pos,true);pos+=4;if(n>max||pos+n>d.length)throw Error('Clã inválido.');const text=new TextDecoder().decode(d.slice(pos,pos+n));pos+=n;return text;};
 const name=str(32),tag=str(6),members=d[pos];if(members>20)throw Error('Capacidade inválida.');
 return {key,leader:pk(d.slice(8,40)),name,tag,members};
}
async function militaryRows(c,type,field){
 const d=await disc('account:'+type),rows=await c.r.getProgramAccounts(c.program,{commitment:'confirmed',filters:[{dataSize:type==='MilitaryMembership'?112:104},{memcmp:{offset:40,bytes:field.toBase58()}}]});
 return rows.filter(x=>equal(x.account.data.slice(0,8),d));
}
async function militaryChoices(c){
 const p=await load(c);if(!p)throw Error('Cadastre sua carteira.');
 const keys=p.equipment.map((e,i)=>e.active?{i,key:dexP(c,enc('assignment'),c.player.toBytes(),Uint8Array.of(i))}:null).filter(Boolean);
 const rows=keys.length?await c.r.getMultipleAccountsInfo(keys.map(x=>x.key),'confirmed'):[],ad=await disc('account:EquipmentAssignment'),items=[];
 rows.forEach((a,j)=>{if(a&&a.owner.equals(c.program)&&a.data.length===72&&equal(a.data.slice(0,8),ad))items.push({slot:keys[j].i,key:pk(a.data.slice(8,40))});});
 const records=items.length?await c.r.getMultipleAccountsInfo(items.map(x=>x.key),'confirmed'):[],id=await disc('account:InventoryItem');
 const valid=items.filter((x,j)=>{const a=records[j];return a&&a.owner.equals(c.program)&&a.data.length===43&&equal(a.data.slice(0,8),id)&&pk(a.data.slice(8,40)).equals(c.owner)&&a.data[40]===0&&a.data[42]===1;});
 const identities=await characterIdentities(c,valid.map(x=>x.key)),xp=await readCharacterExperience(c,valid.map(x=>x.key));
 return valid.map(x=>({...x,profile:identities.get(x.key.toBase58()),xp:xp.get(x.key.toBase58())}));
}
function militaryLevel(x){const xp=(x?.minedNumerator||0n)/1800000000n;let l=1;while(l<100&&xp>=BigInt(experienceThreshold(l+1)))l++;return l;}
function militaryString(s){const bytes=enc(s),len=new Uint8Array(4);new DataView(len.buffer).setUint32(0,bytes.length,true);return [...len,...bytes];}
async function renderMilitaryClan(root,expectedOwner){
 if(!root?.isConnected)return;
 const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
 root.replaceChildren(node('h3','CYBER COMMAND · CLÃ MILITAR'),node('p','Consultando blockchain…','muted'));
 const status=root.lastChild;
 try{
  const c=await context();if(c.owner.toBase58()!==expectedOwner||!root.isConnected)return;
  const m=militaryMembershipKey(c),d=await militaryRecord(c,m,'MilitaryMembership',112);
  if(d&&!pk(d.slice(8,40)).equals(c.owner))throw Error('Membro inválido.');
  const clan=d?await militaryClanRead(c,pk(d.slice(40,72))):null;
  if(d&&(!clan||!clan.members))throw Error('Vínculo de clã inválido.');
  if(!root.isConnected||connected!==expectedOwner)return;
  status.textContent='';
  const owner=meta(c.owner,true,true),config=meta(c.config),player=meta(c.player),system=meta(sys()),w=k=>meta(k,false,true);
  const input=(label,max)=>{const l=node('label',label),i=node('input');i.maxLength=max;l.append(i);root.append(l);return i;};
  const action=(parent,label,fn)=>{const b=node('button',label,'action');b.type='button';b.onclick=async()=>{if(busy)return;if(connected!==expectedOwner){status.textContent='Carteira mudou.';return;}beginBusy(label);b.disabled=true;try{const ix=await fn();if(ix){await dexTx(c,Array.isArray(ix)?ix:[ix]);if(root.isConnected)await renderMilitaryClan(root,expectedOwner);}}catch(e){status.textContent=String(e.message||e);}finally{busy=false;b.disabled=false;}};parent.append(b);return b;};
  if(!clan){
   root.append(node('p','Escolha um único CyberPunk equipado. Ele permanecerá vinculado até você sair do clã.'));
   const choices=await militaryChoices(c),select=node('select'),empty=node('option','Selecione seu representante');empty.value='';select.append(empty);
   for(const x of choices){const level=militaryLevel(x.xp),o=node('option','Slot '+(x.slot+1)+' · '+(x.profile?.name||'CyberPunk')+' · Nível '+level+' · '+militaryRanks[Math.floor(level/20)]);o.value=x.key.toBase58();select.append(o);}
   root.append(select);if(!choices.length)root.append(node('p','Equipe um CyberPunk com registro individual para participar.','muted'));
   const selected=()=>{const x=choices.find(x=>x.key.toBase58()===select.value);if(!x)throw Error('Escolha seu representante.');return x.key;};
   const withExperience=async(hacker,ix)=>{const key=characterExperienceKey(c,hacker),xp=await readCharacterExperience(c,[hacker]);return xp.get(hacker.toBase58())?.registered?[ix]:[await dexIx(c,'initialize_character_experience',[owner,meta(hacker),w(key),system]),ix];};
   const name=input('Nome do clã',32),tag=input('Sigla (2–6 caracteres)',6);
   action(root,'CRIAR CLÃ · 50.000 HC',async()=>{const hacker=selected(),n=name.value.trim(),t=tag.value.trim().toUpperCase();if(!n||enc(n).length>32||!/^[A-Z0-9]{2,6}$/.test(t))throw Error('Nome ou sigla inválidos.');if(!confirm('Criar clã por 50.000 HC e fixar este CyberPunk como representante?'))return;
    const nonce=crypto.getRandomValues(new Uint8Array(8)),key=dexP(c,enc('military-clan-v1'),c.player.toBytes(),nonce);
    return withExperience(hacker,await dexIx(c,'create_military_clan',[owner,config,player,w(key),meta(hacker),w(m),meta(c.mint),w(dexP(c,enc('personal'),c.player.toBytes())),w(dexP(c,enc('reserve'),c.config.toBytes())),meta(dexToken()),system],[...militaryString(n),...militaryString(t),...nonce]));});
   root.append(node('h3','Convites militares'));
   const invites=await militaryRows(c,'MilitaryInvite',c.owner);for(const row of invites){const x=row.account.data,k=pk(x.slice(8,40)),payer=pk(x.slice(72,104)),other=await militaryClanRead(c,k);if(!other?.members)continue;
    const line=node('div','['+other.tag+'] '+other.name,'item');root.append(line);
    action(line,'Aceitar com representante',async()=>{const hacker=selected();if(!confirm('Fixar este CyberPunk como representante do clã?'))return;return withExperience(hacker,await dexIx(c,'accept_military_invite',[owner,config,player,w(k),w(row.pubkey),w(payer),meta(hacker),w(m),system]));});
    action(line,'Recusar',()=>dexIx(c,'cancel_military_invite',[owner,w(row.pubkey),w(payer)]));
   }
  }else{
   const hacker=pk(d.slice(72,104)),xp=(await readCharacterExperience(c,[hacker])).get(hacker.toBase58()),profile=(await characterIdentities(c,[hacker])).get(hacker.toBase58()),level=militaryLevel(xp),leader=clan.leader.equals(c.owner);
   root.append(node('h3','['+clan.tag+'] '+clan.name),node('p',clan.members+'/20 membros · '+(leader?'Líder':'Membro')),node('strong','Representante fixo: '+(profile?.name||hacker.toBase58())),node('p','Nível '+level+' · '+militaryRanks[Math.floor(level/20)]),node('p','Trocar o líder da equipe não muda seu representante.','muted'));
   if(leader){const recipient=input('Carteira do jogador',44);action(root,'Convidar',async()=>{const r=pk(recipient.value.trim());if(r.equals(c.owner))throw Error('Não é possível convidar a si mesmo.');return dexIx(c,'invite_military_member',[owner,config,meta(clan.key),meta(r),w(militaryInviteKey(c,clan.key,r)),system]);});}
   root.append(node('h3','Membros'));
   const members=await militaryRows(c,'MilitaryMembership',clan.key);
   for(const row of members){const member=pk(row.account.data.slice(8,40)),character=pk(row.account.data.slice(72,104)),line=node('div',member.toBase58()+' · '+character.toBase58(),'item');root.append(line);if(leader&&!member.equals(c.owner)){
    action(line,'Expulsar',async()=>confirm('Expulsar membro?')?dexIx(c,'kick_military_member',[owner,w(clan.key),w(row.pubkey),w(member)]):null);
    action(line,'Transferir liderança',async()=>confirm('Transferir liderança?')?dexIx(c,'transfer_military_leadership',[owner,w(clan.key),meta(row.pubkey)]):null);
   }}
   if(!leader||clan.members===1)action(root,leader?'Encerrar clã':'Sair do clã',async()=>confirm('Encerrar seu vínculo militar?')?dexIx(c,leader?'disband_military_clan':'leave_military_clan',leader?[owner,w(clan.key),w(m)]:[owner,config,player,w(clan.key),w(m)]):null);
   root.append(node('p','Guerra e recompensas ainda desativadas.','muted'));
  }
 }catch(e){status.textContent=String(e.message||e);}
};

if(typeof window!=='undefined')window.CCMilitaryClan=renderMilitaryClan;

})();
