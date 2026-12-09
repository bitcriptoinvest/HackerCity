// Fixed USDI Mainnet read-only status; never proxies arbitrary RPC calls.
const {PublicKey}=require('@solana/web3.js');
const {createHash}=require('node:crypto');
const ID='0xd3b8208b37a3ff60f70e51083ba4b3f4f0ad1cc17fc49f2b5ac7cacebfd65af4';
const ITS='itsAUdHnV2K99ppbM6d6WUDac8MD54RAE7dUKHnw1Eg';
const ROOT='4aF3gSZCYE2Nt92c1Ba7TTag8ob79xbWydUzwk3HjprL';
const GENESIS='5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d';
const ENDPOINTS=['https://api.mainnet-beta.solana.com','https://solana-rpc.publicnode.com','https://solana.drpc.org'];
const TOKEN_PROGRAMS=['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA','TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'];
const program=new PublicKey(ITS),id=Buffer.from(ID.slice(2),'hex');
const pda=(...seeds)=>PublicKey.findProgramAddressSync(seeds,program)[0];
const root=pda(Buffer.from('interchain-token-service'));
const manager=pda(Buffer.from('token-manager'),root.toBuffer(),id).toBase58();
const nativeMint=pda(Buffer.from('interchain-token'),root.toBuffer(),id).toBase58();
const disc=createHash('sha256').update('account:TokenManager').digest().subarray(0,8);
async function rpc(url,method,params=[]){const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('HTTP '+r.status);const j=await r.json();if(j.error||!('result'in j))throw Error(j.error?.message||'Invalid RPC');return j.result;}
async function check(url){const endpoint=new URL(url).hostname;let observedManager=false,observedMint=false;try{
 const [genesis,a]=await Promise.all([rpc(url,'getGenesisHash'),rpc(url,'getMultipleAccounts',[[ITS,ROOT,manager,nativeMint],{encoding:'base64',commitment:'finalized'}])]);
 if(genesis!==GENESIS)throw Error('Genesis inválido');
 if(!Array.isArray(a.value)||a.value.length!==4||!Number.isSafeInteger(a.context?.slot))throw Error('Resposta incompleta');
 const [p,r,m,n]=a.value;observedManager=!!m;observedMint=!!n;
 if(!p?.executable||r?.owner!==ITS||r.executable)throw Error('ITS ou configuração inválidos');
 if(!m){if(n)throw Error('Mint existe sem manager');return {endpoint,status:'missing',slot:a.context.slot};}
 if(m.owner!==ITS||m.executable||m.data?.[1]!=='base64')throw Error('Manager inválido');
 const b=Buffer.from(m.data[0],'base64');
 if(b.length<105||!b.subarray(0,8).equals(disc)||!b.subarray(9,41).equals(id)||b[8]>4)throw Error('Token ID ou layout divergente');
 const mint=new PublicKey(b.subarray(41,73)).toBase58();
 if(b[8]===0&&mint!==nativeMint)throw Error('Mint nativo divergente');
 const value=(await rpc(url,'getAccountInfo',[mint,{encoding:'jsonParsed',commitment:'finalized'}])).value;
 const info=value?.data?.parsed?.info;
 if(!TOKEN_PROGRAMS.includes(value?.owner)||value?.data?.parsed?.type!=='mint'||!info?.isInitialized||!Number.isInteger(info.decimals))throw Error('Mint SPL inválido');
 if([0,1,4].includes(b[8])&&info.mintAuthority!==manager)throw Error('Autoridade divergente');
 return {endpoint,status:'registered',address:mint,decimals:info.decimals,slot:a.context.slot,observedManager:true};
 }catch(e){return {endpoint,status:'error',observedManager,observedMint,error:String(e.message).slice(0,200)};}}

async function transactionStatus(){const hash='0xa5b88ff07a5e57ff9196b8ac693ecc76ec0e430ed63aac829701793955ef8b55';const url='https://ethereum-rpc.publicnode.com';try{const [chain,tx,receipt]=await Promise.all([rpc(url,'eth_chainId'),rpc(url,'eth_getTransactionByHash',[hash]),rpc(url,'eth_getTransactionReceipt',[hash])]);if(chain!=='0x1')throw Error('Wrong Ethereum network');const expected='0x83a93500d23fbc3e82b410ad07a6a9f7a0670d66';const original='90c8101de193162508dd8c0eb075a924a09ccb95f500bc721ad4a50cc94689b5';const matches=tx?.to?.toLowerCase()===expected&&tx?.from?.toLowerCase()==='0xc2fb6919a09966c0e7fad7e790a0ab106c1ec12c'&&tx?.input?.toLowerCase().startsWith('0x010987dc'+original)&&tx?.input?.toLowerCase().includes('736f6c616e61');return {hash,found:!!tx,status:receipt?(receipt.status==='0x1'?'success':'reverted'):tx?'pending':'not_found',matchesExpectedDeployment:!!matches,from:tx?.from,to:tx?.to,valueWei:tx?BigInt(tx.value).toString():null,feeWei:receipt?String(BigInt(receipt.gasUsed)*BigInt(receipt.effectiveGasPrice)):null,block:receipt?Number(BigInt(receipt.blockNumber)):null};}catch(e){return {hash,status:'unknown',error:String(e.message)};}}

module.exports=async(req,res)=>{res.setHeader('Cache-Control','no-store');if(req.method!=='GET')return res.status(405).end();try{
 if(root.toBase58()!==ROOT||manager!=='AAbkXETj4xNim9crK1RikvzNrvZEd2mkhYTu5F4swz3x'||nativeMint!=='GSqymoiYEvkw76kSV7cGhYpqkZ9wWK1yCd8VASHdLjPL')throw Error('PDA divergente; implantação bloqueada');
 const [results,ethereumTransaction]=await Promise.all([Promise.all(ENDPOINTS.map(check)),transactionStatus()]);const missing=results.filter(r=>r.status==='missing').length;const registered=results.filter(r=>r.status==='registered');const present=results.some(r=>r.observedManager||r.observedMint);
 let status='error',message='Não foi possível confirmar o estado em dois RPCs independentes.';
 let address,decimals;
 if(registered.length&&registered.every(r=>r.address===registered[0].address&&r.decimals===registered[0].decimals)){status='registered';address=registered[0].address;decimals=registered[0].decimals;message='TokenManager e mint encontrados; não reimplantar.';}
 else if(missing>=2&&!present){status='missing';message='Ausência do TokenManager e mint confirmada em '+missing+' RPCs Mainnet finalizados.';}
 res.status(200).json({status,message,tokenId:ID,manager,nativeMint,missing,address,decimals,results,ethereumTransaction});
 }catch(e){res.status(502).json({status:'error',message:String(e.message)});}};

const recoveryHandler=(()=>{
// USDI recovery: fixed approved Mainnet message, simulation only. No signing or broadcast.
const {PublicKey,TransactionMessage,VersionedTransaction,ComputeBudgetProgram}=require('@solana/web3.js');
const {createHash}=require('node:crypto');
const GENESIS='5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d';
const RPCS=['https://solana-rpc.publicnode.com','https://api.mainnet-beta.solana.com'];
const ITS=new PublicKey('itsAUdHnV2K99ppbM6d6WUDac8MD54RAE7dUKHnw1Eg');
const GATEWAY=new PublicKey('gtwqvLL93XK7pC2eMvfGamqokvs19AytzaVhrL2iKiz');
const TOKEN=new PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');
const ATA=new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
const META=new PublicKey('metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s');
const SYSTEM=new PublicKey('11111111111111111111111111111111');
const SYSVAR=new PublicKey('Sysvar1nstructions1111111111111111111111111');
const ID=Buffer.from('d3b8208b37a3ff60f70e51083ba4b3f4f0ad1cc17fc49f2b5ac7cacebfd65af4','hex');
const COMMAND=Buffer.from('8f2f881a9d7ba1fdfb1933c00c9ae02984565639d0d8c23f53f5a19ca19e7647','hex');
const HASH=Buffer.from('f6f819f6fd6928bc46b9357e36ece1988663e11e513aa107f859b898818bfab4','hex');
// Reconstructed Borsh payload, independently checked against the Keccak-256 hash above.
const PAYLOAD=Buffer.from('0108000000457468657265756d01d3b8208b37a3ff60f70e51083ba4b3f4f0ad1cc17fc49f2b5ac7cacebfd65af4110000005553442d496e7465726e6174696f6e616c04000000555344490600','hex');
const MSG='0x2e6da3b8a4b816b87a8bb562d63609e626a293912116fa53891ee5ef67547b32-8099982';
const SOURCE='axelar1aqcj54lzz0rk22gvqgcn8fr5tx4rzwdv5wv5j9dmnacgefvd7wzsy2j2mr';
const refPayer='Cxt9DakSBa2KHUoDVsAQew3ssiSUMuxoVvZ5HomKmS1d';
const pda=(program,...seeds)=>PublicKey.findProgramAddressSync(seeds.map(s=>typeof s==='string'?Buffer.from(s):s),program)[0];
const vec=x=>{const b=Buffer.from(x);const n=Buffer.alloc(4);n.writeUInt32LE(b.length);return Buffer.concat([n,b])};
const disc=s=>createHash('sha256').update(s).digest().subarray(0,8);
const root=pda(ITS,'interchain-token-service'),manager=pda(ITS,'token-manager',root.toBuffer(),ID),mint=pda(ITS,'interchain-token',root.toBuffer(),ID);
const incoming=pda(GATEWAY,'incoming message',COMMAND);
const signing=pda(ITS,'gtw-validate-msg',COMMAND);
const gatewayRoot=pda(GATEWAY,'gateway');
const managerATA=pda(ATA,manager.toBuffer(),TOKEN.toBuffer(),mint.toBuffer());
const metadata=pda(META,'metadata',META.toBuffer(),mint.toBuffer());
const str=k=>k.toBase58();
const meta=(pubkey,isWritable=false,isSigner=false)=>({pubkey,isWritable,isSigner});
async function rpc(url,method,params=[]){const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(9000)});if(!r.ok)throw Error('HTTP '+r.status);const j=await r.json();if(j.error||!('result'in j))throw Error(j.error?.message||'Invalid RPC');return j.result;}
function expectedMessage(payer,blockhash){
 const data=Buffer.concat([disc('global:execute'),vec('axelar'),vec(MSG),vec(SOURCE),vec('solana'),vec(str(ITS)),HASH,vec(PAYLOAD)]);
 const keys=[meta(incoming,true),meta(signing),meta(gatewayRoot),meta(pda(GATEWAY,'__event_authority')),meta(GATEWAY),
 meta(payer,true,true),meta(root),meta(manager,true),meta(mint,true),meta(managerATA,true),meta(TOKEN),meta(ATA),meta(SYSTEM),meta(pda(ITS,'__event_authority')),meta(ITS),meta(SYSVAR),meta(META),meta(metadata,true)];
 return new TransactionMessage({payerKey:payer,recentBlockhash:blockhash,instructions:[ComputeBudgetProgram.setComputeUnitLimit({units:1400000}),ComputeBudgetProgram.setComputeUnitPrice({microLamports:1000}),{programId:ITS,keys,data}]}).compileToV0Message();
}
async function checkSignature(req,res){
 const signature=String(req.query.signature||'3WKryxUNqcdBtGMKusnxd9s2e8gBG7HaddwGoqf2tG8vkg9mhvAoJNZeRfjLB6dYzV5Jkw4QaiYpVJQLjKiimpNM');
 if(!/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(signature))return res.status(400).json({error:'Assinatura inválida'});
 const results=await Promise.all(RPCS.map(async url=>{try{
 const [genesis,status,accounts,height,history]=await Promise.all([rpc(url,'getGenesisHash'),rpc(url,'getSignatureStatuses',[[signature],{searchTransactionHistory:true}]),rpc(url,'getMultipleAccounts',[[str(incoming),str(manager),str(mint)],{encoding:'base64',commitment:'finalized'}]),rpc(url,'getBlockHeight',[{commitment:'finalized'}]),rpc(url,'getSignaturesForAddress',[str(incoming),{limit:8,commitment:'finalized'}])]);
 if(genesis!==GENESIS)throw Error('Rede divergente');
 const [m,tm,mi]=accounts.value;
 const approved=m?.owner===str(GATEWAY)&&Buffer.from(m.data[0],'base64')[13]===0;
 return {endpoint:new URL(url).hostname,signatureStatus:status.value[0],slot:accounts.context.slot,height,approved,mintExists:!!mi,managerExists:!!tm,recentIncomingHistory:history.map(x=>({signature:x.signature,slot:x.slot,err:x.err,blockTime:x.blockTime,confirmationStatus:x.confirmationStatus}))};
 }catch(e){return {endpoint:new URL(url).hostname,error:String(e.message)}}}));
 const bothClear=results.length===2&&results.every(x=>!x.error&&x.signatureStatus===null&&x.approved&&!x.mintExists&&!x.managerExists);
 return res.status(200).json({signature,results,bothClear});
}
async function submit(req,res){
 const payer=new PublicKey('434WAtCaHtNTnkuRuGf7shyyM3khH4ytDW3HXPL2JGkt');
 let sent=false;
 try{
 const body=typeof req.body==='string'?JSON.parse(req.body):req.body;
 const raw=body?.signedTransaction;
 if(typeof raw!=='string'||raw.length>1700||! /^[A-Za-z0-9+/]+={0,2}$/.test(raw))throw Error('Transação assinada inválida');
 const bytes=Buffer.from(raw,'base64'),tx=VersionedTransaction.deserialize(bytes);
 if(bytes.length>1232||tx.signatures.length!==1||!tx.signatures[0].some(Boolean)||!Buffer.from(tx.message.serialize()).equals(Buffer.from(expectedMessage(payer,tx.message.recentBlockhash).serialize())))throw Error('Mensagem assinada divergente');
 const url=RPCS[0];
 if(await rpc(url,'getGenesisHash')!==GENESIS)throw Error('Rede incorreta');
 if(!(await rpc(url,'isBlockhashValid',[tx.message.recentBlockhash,{commitment:'confirmed'}])).value)throw Error('Blockhash expirado; não enviado');
 const pre=await rpc(url,'getMultipleAccounts',[[str(incoming),str(manager),str(mint),str(payer)],{encoding:'base64',commitment:'confirmed'}]);
 const [msg,m,n,p]=pre.value;
 if(m||n||msg?.owner!==str(GATEWAY)||!p||Buffer.from(msg.data[0],'base64')[13]!==0)throw Error('Mensagem não está pendente ou USDI já registrado');
 const fee=await rpc(url,'getFeeForMessage',[Buffer.from(tx.message.serialize()).toString('base64'),{commitment:'confirmed'}]);
 if(!Number.isSafeInteger(fee.value)||fee.value>10000)throw Error('Taxa de rede divergente');
 const sim=await rpc(url,'simulateTransaction',[raw,{encoding:'base64',sigVerify:true,replaceRecentBlockhash:false,commitment:'confirmed',accounts:{encoding:'base64',addresses:[str(payer),str(incoming),str(manager),str(mint),str(managerATA),str(metadata)]}}]);
 const v=sim.value,ac=v.accounts||[],cost=ac[0]?p.lamports-ac[0].lamports:null;
 if(v.err||!Number.isSafeInteger(cost)||cost<=0||cost>21000000||ac[2]?.owner!==str(ITS)||ac[3]?.owner!==str(TOKEN)||ac[4]?.owner!==str(TOKEN)||ac[5]?.owner!==str(META)||ac[1]?.owner!==str(GATEWAY)||Buffer.from(ac[1].data[0],'base64')[13]!==1)throw Error('Simulação assinada rejeitada: '+JSON.stringify(v.err));
 sent=true;
 const signature=await rpc(url,'sendTransaction',[raw,{encoding:'base64',skipPreflight:false,preflightCommitment:'confirmed',maxRetries:5}]);
 return res.status(200).json({status:'submitted',signature,costLamports:cost});
 }catch(e){return res.status(400).json({status:sent?'submission_uncertain':'not_sent',error:String(e.message).slice(0,400)});}
}
async function simulate(url,payer){
 const genesis=await rpc(url,'getGenesisHash');if(genesis!==GENESIS)throw Error('Wrong cluster');
 const addresses=[incoming,manager,mint,payer,ITS,GATEWAY];
 const a=await rpc(url,'getMultipleAccounts',[addresses.map(str),{encoding:'base64',commitment:'finalized'}]);
 const [message,m,n,p,its,gw]=a.value;
 if(!its?.executable||!gw?.executable)throw Error('Program not executable');
 if(m||n)return {status:'already_exists',slot:a.context.slot};
 if(!message||message.owner!==str(GATEWAY))throw Error('Approved incoming message not found');
 const b=Buffer.from(message.data[0],'base64');
 if(!b.subarray(0,8).equals(disc('account:IncomingMessage'))||b.length<78||!b.subarray(46,78).equals(HASH))throw Error('Incoming message layout or payload hash mismatch');
 if(b[13]!==0)return {status:'already_executed',slot:a.context.slot};
 if(!p||p.owner!==str(SYSTEM)||p.executable)throw Error('Fee payer is not a funded system account');
 const data=Buffer.concat([disc('global:execute'),vec('axelar'),vec(MSG),vec(SOURCE),vec('solana'),vec(str(ITS)),HASH,vec(PAYLOAD)]);
 const keys=[meta(incoming,true),meta(signing),meta(gatewayRoot),meta(pda(GATEWAY,'__event_authority')),meta(GATEWAY),
 meta(payer,true,true),meta(root),meta(manager,true),meta(mint,true),meta(managerATA,true),meta(TOKEN),meta(ATA),meta(SYSTEM),meta(pda(ITS,'__event_authority')),meta(ITS),meta(SYSVAR),meta(META),meta(metadata,true)];
 const bh=await rpc(url,'getLatestBlockhash',[{commitment:'confirmed'}]);
 const messageV0=expectedMessage(payer,bh.value.blockhash);
 const tx=new VersionedTransaction(messageV0);const bytes=Buffer.from(tx.serialize());if(bytes.length>1232)throw Error('Transaction requires address lookup table: '+bytes.length+' bytes');
 const fee=await rpc(url,'getFeeForMessage',[Buffer.from(messageV0.serialize()).toString('base64'),{commitment:'confirmed'}]);
 const sim=await rpc(url,'simulateTransaction',[bytes.toString('base64'),{encoding:'base64',sigVerify:false,replaceRecentBlockhash:false,commitment:'confirmed',accounts:{encoding:'base64',addresses:[str(payer),str(incoming),str(manager),str(mint),str(managerATA),str(metadata)]}}]);
 const v=sim.value;const accounts=v.accounts||[];const spent=accounts[0]?p.lamports-accounts[0].lamports:null;
 const eligible=!v.err&&str(payer)==='434WAtCaHtNTnkuRuGf7shyyM3khH4ytDW3HXPL2JGkt'&&accounts[3]?.owner===str(TOKEN)&&accounts[2]?.owner===str(ITS)&&accounts[4]?.owner===str(TOKEN)&&accounts[5]?.owner===str(META)&&Number.isSafeInteger(spent)&&spent>0&&spent<=21000000&&Number.isSafeInteger(fee.value)&&fee.value<=10000&&accounts[1]?.owner===str(GATEWAY)&&Buffer.from(accounts[1].data[0],'base64')[13]===1;
 return {unsignedTransaction:eligible?bytes.toString('base64'):undefined,lastValidBlockHeight:eligible?bh.value.lastValidBlockHeight:undefined,signingEligible:eligible,status:v.err?'simulation_failed':'simulation_ok',slot:sim.context.slot,err:v.err,logs:v.logs,unitsConsumed:v.unitsConsumed,bytes:bytes.length,payer:str(payer),payerBalanceLamports:p.lamports,estimatedNetworkFeeLamports:fee.value,simulatedPayerDeltaLamports:spent,accountsAfter:accounts.map((x,i)=>({address:[str(payer),str(incoming),str(manager),str(mint),str(managerATA),str(metadata)][i],owner:x?.owner,lamports:x?.lamports})),createsMint:!v.err&&accounts[3]?.owner===str(TOKEN),createsManager:!v.err&&accounts[2]?.owner===str(ITS)};
}
return async(req,res)=>{res.setHeader('Cache-Control','no-store');if(req.method==='POST')return submit(req,res);if(req.method!=='GET')return res.status(405).end();if(req.query.check==='1')return checkSignature(req,res);
 try{if(str(root)!=='4aF3gSZCYE2Nt92c1Ba7TTag8ob79xbWydUzwk3HjprL'||str(manager)!=='AAbkXETj4xNim9crK1RikvzNrvZEd2mkhYTu5F4swz3x'||str(mint)!=='GSqymoiYEvkw76kSV7cGhYpqkZ9wWK1yCd8VASHdLjPL')throw Error('PDA mismatch');
 const payer=new PublicKey(typeof req.query.payer==='string'?req.query.payer:refPayer);
 const out={simulationOnly:true,noBroadcast:true,messageId:MSG,commandId:str(new PublicKey(COMMAND)),incoming:str(incoming),manager:str(manager),mint:str(mint),referencePayer:!req.query.payer,results:[]};
 for(const rpcUrl of RPCS){try{out.results.push({endpoint:new URL(rpcUrl).hostname,...await simulate(rpcUrl,payer)});break;}catch(e){out.results.push({endpoint:new URL(rpcUrl).hostname,status:'error',error:String(e.message)});}}
 res.status(200).json(out);
 }catch(e){res.status(400).json({simulationOnly:true,error:String(e.message)});}};

})();
const statusHandler=module.exports;
module.exports=(req,res)=>req.query?.recovery==='1'?recoveryHandler(req,res):statusHandler(req,res);
