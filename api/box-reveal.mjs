import { Randomness, getDefaultQueue } from '@switchboard-xyz/on-demand';
const rpc='https://api.devnet.solana.com';
const queueId='EYiAmGSdsQTuCw413V5BzaruWuCCSDgTPtBGvLkXHbe7';
const programId='Aio4gaXjXzJNVLtzwtNVmSqGKpANtXhybbkhtAC94ji2';
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).json({error:'Método inválido'});
 try{
 const {owner,randomness}=typeof req.body==='string'?JSON.parse(req.body):req.body||{};
 if(![owner,randomness].every(x=>typeof x==='string'&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(x)))return res.status(400).json({error:'Chaves inválidas'});
 const queue=await getDefaultQueue(rpc);
 if(queue.pubkey.toString()!==queueId||queue.program.programId.toString()!==programId)throw Error('Fila inválida');
 const P=queue.pubkey.constructor, key=new P(randomness), authority=new P(owner);
 const account=await queue.program.provider.connection.getAccountInfo(key,'confirmed');
 if(!account||account.owner.toString()!==programId||account.data.length<408||!new P(account.data.slice(8,40)).equals(authority)||!new P(account.data.slice(40,72)).equals(queue.pubkey))return res.status(400).json({error:'Conta de sorteio inválida'});
 const committed=new DataView(account.data.buffer,account.data.byteOffset,account.data.byteLength).getBigUint64(104,true);
 const slot=await queue.program.provider.connection.getSlot('confirmed');
 let ix,last;
 for(let attempt=0;attempt<3;attempt++){
  try{ix=await new Randomness(queue.program,key).revealIx(authority);break;}
  catch(e){
   last=e;
   const details=[];let x=e;
   for(let depth=0;x&&depth<5;depth++,x=x.cause){
    details.push({name:x.name,message:String(x.message||'').slice(0,300),code:x.code,status:x.response?.status,oracleResponse:typeof x.response?.data==='string'?x.response.data.slice(0,400):undefined});
   }
   console.error('Box reveal failed',JSON.stringify({randomness,seedSlot:String(committed),currentSlot:slot,oracle:new P(account.data.slice(112,144)).toString(),attempt:attempt+1,details}));
   if(attempt<2)await new Promise(resolve=>setTimeout(resolve,750*(attempt+1)));
  }
 }
 if(!ix)throw last;
 return res.status(200).json({programId:ix.programId.toString(),keys:ix.keys.map(k=>({pubkey:k.pubkey.toString(),isSigner:k.isSigner,isWritable:k.isWritable})),data:Array.from(ix.data)});
 }catch(e){return res.status(502).json({error:'Switchboard: '+String(e.message||e).slice(0,300)});}
}
