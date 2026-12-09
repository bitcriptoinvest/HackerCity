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
