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
 const messageV0=new TransactionMessage({payerKey:payer,recentBlockhash:bh.value.blockhash,instructions:[ComputeBudgetProgram.setComputeUnitLimit({units:1400000}),{programId:ITS,keys,data}]}).compileToV0Message();
 const tx=new VersionedTransaction(messageV0);const bytes=Buffer.from(tx.serialize());if(bytes.length>1232)throw Error('Transaction requires address lookup table: '+bytes.length+' bytes');
 const fee=await rpc(url,'getFeeForMessage',[Buffer.from(messageV0.serialize()).toString('base64'),{commitment:'confirmed'}]);
 const sim=await rpc(url,'simulateTransaction',[bytes.toString('base64'),{encoding:'base64',sigVerify:false,replaceRecentBlockhash:true,commitment:'confirmed',accounts:{encoding:'base64',addresses:[str(payer),str(incoming),str(manager),str(mint),str(managerATA),str(metadata)]}}]);
 const v=sim.value;const accounts=v.accounts||[];const spent=accounts[0]?p.lamports-accounts[0].lamports:null;
 return {status:v.err?'simulation_failed':'simulation_ok',slot:sim.context.slot,err:v.err,logs:v.logs,unitsConsumed:v.unitsConsumed,bytes:bytes.length,payer:str(payer),payerBalanceLamports:p.lamports,estimatedNetworkFeeLamports:fee.value,simulatedPayerDeltaLamports:spent,accountsAfter:accounts.map((x,i)=>({address:[str(payer),str(incoming),str(manager),str(mint),str(managerATA),str(metadata)][i],owner:x?.owner,lamports:x?.lamports})),createsMint:!v.err&&accounts[3]?.owner===str(TOKEN),createsManager:!v.err&&accounts[2]?.owner===str(ITS)};
}
module.exports=async(req,res)=>{res.setHeader('Cache-Control','no-store');if(req.method!=='GET')return res.status(405).end();
 try{if(str(root)!=='4aF3gSZCYE2Nt92c1Ba7TTag8ob79xbWydUzwk3HjprL'||str(manager)!=='AAbkXETj4xNim9crK1RikvzNrvZEd2mkhYTu5F4swz3x'||str(mint)!=='GSqymoiYEvkw76kSV7cGhYpqkZ9wWK1yCd8VASHdLjPL')throw Error('PDA mismatch');
 const payer=new PublicKey(typeof req.query.payer==='string'?req.query.payer:refPayer);
 const out={simulationOnly:true,noBroadcast:true,messageId:MSG,commandId:str(new PublicKey(COMMAND)),incoming:str(incoming),manager:str(manager),mint:str(mint),referencePayer:!req.query.payer,results:[]};
 for(const rpcUrl of RPCS){try{out.results.push({endpoint:new URL(rpcUrl).hostname,...await simulate(rpcUrl,payer)});break;}catch(e){out.results.push({endpoint:new URL(rpcUrl).hostname,status:'error',error:String(e.message)});}}
 res.status(200).json(out);
 }catch(e){res.status(400).json({simulationOnly:true,error:String(e.message)});}};
