// Funded Devnet SPL payout plus immutable event receipt in a single transaction.
const {createHash}=require('node:crypto');
const {Connection,PublicKey,Keypair,SystemProgram,Transaction,TransactionInstruction}=require('@solana/web3.js');
const PROGRAM=new PublicKey('7CeVcqbzf9tvemcu4zoz3UhVVkfm2qNRkzWK9FRHN9ZP');
const CONFIG=new PublicKey('6jCXDTTviBHyAoj1BWNRUuXyumVAf9m7yoTN81KQLmwp');
const CREATOR=new PublicKey('434WAtCaHtNTnkuRuGf7shyyM3khH4ytDW3HXPL2JGkt');
const MINT=new PublicKey('J2Uh2yB9FYjbAH9rCqC14sgRUvuiBtBnP4G6ZiCYPSua');
const TOKEN=new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const ATA=new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
const MEMO=new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const REWARD=100000000n,RECEIPT_SPACE=1;
const RPC='https://api.devnet.solana.com';
const hash=x=>createHash('sha256').update(x).digest();
const discriminator=x=>hash('account:'+x).subarray(0,8);
const pda=(...seeds)=>PublicKey.findProgramAddressSync(seeds,PROGRAM)[0];
const ata=(owner,mint)=>PublicKey.findProgramAddressSync([owner.toBuffer(),TOKEN.toBuffer(),mint.toBuffer()],ATA)[0];
const validKey=key=>typeof key==='string'&&/^ih_[A-Za-z0-9]{40}$/.test(key);
const slug=()=>process.env.IDLEHUB_JOGO||'';
function identity(raw){try{if(typeof raw!=='string'||!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(raw))return null;const p=new PublicKey(raw);return p.toBase58()===raw?p:null;}catch{return null;}}
function settings(){
 if(!validKey(process.env.IDLEHUB_CHAVE)||process.env.IDLEHUB_REWARD_ENABLED!=='true'||!/^[-a-z0-9]{1,100}$/.test(slug()))throw Error('disabled');
 const a=JSON.parse(process.env.IDLEHUB_REWARD_SIGNER_JSON||'null');
 if(!Array.isArray(a)||a.length!==64||a.some(n=>!Number.isInteger(n)||n<0||n>255))throw Error('signer');
 const signer=Keypair.fromSecretKey(Uint8Array.from(a));
 // Stable namespace: never rotate silently; rotating the secret would change event receipts.
 if(signer.publicKey.equals(CREATOR)||signer.publicKey.toBase58()!==process.env.IDLEHUB_REWARD_PUBLIC_KEY)throw Error('signer mismatch');
 return signer;
}
function connection(deadline){return new Connection(RPC,{commitment:'confirmed',disableRetryOnRateLimit:true,fetch:(url,opts)=>fetch(url,{...opts,signal:AbortSignal.timeout(Math.max(1,deadline-Date.now()))})});}
function eventSeed(event){return hash('cybercity:idlehub:devnet:v1:'+event).toString('base64url').slice(0,32);}
function accountValid(a,kind,size){return !!a&&a.owner.equals(PROGRAM)&&a.data.length===size&&a.data.subarray(0,8).equals(discriminator(kind));}
function tokenValid(a,owner){return !!a&&a.owner.equals(TOKEN)&&a.data.length===165&&a.data.subarray(0,32).equals(MINT.toBuffer())&&a.data.subarray(32,64).equals(owner.toBuffer())&&a.data[108]===1;}
function paid(a){return !!a&&a.owner.equals(MEMO)&&a.data.length===RECEIPT_SPACE&&a.data[0]===0;}
function blank(a){return !a||(a.owner.equals(SystemProgram.programId)&&a.data.length===0);}
function transferIx(source,destination,signer){
 const data=Buffer.alloc(10);data[0]=12;data.writeBigUInt64LE(REWARD,1);data[9]=6;
 return new TransactionInstruction({programId:TOKEN,keys:[{pubkey:source,isSigner:false,isWritable:true},{pubkey:MINT,isSigner:false,isWritable:false},{pubkey:destination,isSigner:false,isWritable:true},{pubkey:signer,isSigner:true,isWritable:false}],data});
}
async function receiptAddress(signer,event){return PublicKey.createWithSeed(signer,eventSeed(event),MEMO);}
function payoutInstructions({signer,receipt,event,receiptAccount,rent,source,destination}){
 if(!blank(receiptAccount))throw Error('receipt unavailable');
 const deficit=Math.max(0,rent-(receiptAccount?.lamports||0)),ixs=[];
 if(deficit)ixs.push(SystemProgram.transfer({fromPubkey:signer,toPubkey:receipt,lamports:deficit}));
 // Allocate+assign with the dedicated signer as seed base. This also handles a pre-funded
 // empty system account; outsiders cannot allocate/assign at this derived address.
 ixs.push(SystemProgram.allocate({accountPubkey:receipt,basePubkey:signer,seed:eventSeed(event),space:RECEIPT_SPACE,programId:MEMO}));
 ixs.push(transferIx(source,destination,signer));return ixs;
}
async function payVote({event,jogador,deadline}){
 let signer;try{signer=settings();}catch{return {status:503,body:{erro:'pagamento_indisponivel'}};}
 const owner=identity(jogador);if(!owner)return {status:404,body:{erro:'jogador'}};
 const rpc=connection(deadline),base=signer.publicKey,receipt=await receiptAddress(base,event);
 const player=pda(Buffer.from('player'),CONFIG.toBuffer(),owner.toBuffer()),destination=pda(Buffer.from('personal'),player.toBuffer()),source=ata(base,MINT);
 // Event is global, not keyed by nickname. Check it before looking up corrected nick.
 if(paid(await rpc.getAccountInfo(receipt,'finalized')))return {status:409,body:{ok:true,repetido:true}};
 const [genesis,accounts,rent]=await Promise.all([rpc.getGenesisHash(),rpc.getMultipleAccountsInfo([receipt,CONFIG,player,destination,source,base],'confirmed'),rpc.getMinimumBalanceForRentExemption(RECEIPT_SPACE,'confirmed')]);
 if(!genesis.startsWith('EtWTRABZaYq6iMfeYKouRu166VU2xqa1'))throw Error('network');
 const [mark,c,p,d,s,b]=accounts;
 if(paid(mark))return {status:503,body:{erro:'confirmacao_pendente'}};
 if(!blank(mark)||!accountValid(c,'Config',169)||!c.data.subarray(105,137).equals(MINT.toBuffer())||!c.data.subarray(137,169).equals(CREATOR.toBuffer()))throw Error('configuration');
 if(!p)return {status:404,body:{erro:'jogador'}};
 if(!accountValid(p,'Player',180)||!p.data.subarray(8,40).equals(owner.toBuffer())||!p.data.subarray(40,72).equals(CONFIG.toBuffer()))return {status:404,body:{erro:'jogador'}};
 if(c.data[104]!==0||!tokenValid(d,CONFIG)||!tokenValid(s,base)||s.data.readBigUInt64LE(64)<REWARD||!b||b.lamports<Math.max(0,rent-(mark?.lamports||0))+20000)return {status:503,body:{erro:'pagamento_indisponivel'}};
 const latest=await rpc.getLatestBlockhash('confirmed');
 const tx=new Transaction({feePayer:base,blockhash:latest.blockhash,lastValidBlockHeight:latest.lastValidBlockHeight}).add(...payoutInstructions({signer:base,receipt,event,receiptAccount:mark,rent,source,destination}));
 tx.sign(signer);
 if(Date.now()>deadline-650)return {status:503,body:{erro:'tempo'}};
 let signature;try{signature=await rpc.sendRawTransaction(tx.serialize(),{skipPreflight:false,preflightCommitment:'confirmed',maxRetries:0});}catch{
  // Ambiguous submission or a concurrent worker: only a finalized receipt proves payment.
  if(paid(await rpc.getAccountInfo(receipt,'finalized')))return {status:409,body:{ok:true,repetido:true}};
  return {status:503,body:{erro:'confirmacao_pendente'}};
 }
 while(Date.now()<deadline-350){
  const v=(await rpc.getSignatureStatuses([signature])).value[0];
  if(v?.err)break;
  if(v?.confirmationStatus==='finalized'&&paid(await rpc.getAccountInfo(receipt,'finalized')))return {status:200,body:{ok:true,premio:100,assinatura:signature}};
  await new Promise(resolve=>setTimeout(resolve,200));
 }
 // Never acknowledge an unfinalized payout. Retries converge on the permanent receipt.
 if(Date.now()<deadline-200&&paid(await rpc.getAccountInfo(receipt,'finalized')))return {status:409,body:{ok:true,repetido:true}};
 return {status:503,body:{erro:'confirmacao_pendente'}};
}
module.exports={payVote,settings,slug,identity,eventSeed,receiptAddress,payoutInstructions,paid,blank,tokenValid,REWARD,MEMO,MINT,TOKEN,PROGRAM,CONFIG,ata,pda};
