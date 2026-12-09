// Read-only recovery of the original public deployment salt. No signing.
const TOKEN='0xb77af25abad8f4f1709a74599771171c8f4c418c';
const ID='0xd3b8208b37a3ff60f70e51083ba4b3f4f0ad1cc17fc49f2b5ac7cacebfd65af4';
const FACTORY='0x83a93500d23Fbc3e82B410aD07A6a9F7A0670D66';
const CREATOR='0xc2fb6919a09966c0e7fad7e790a0ab106c1ec12c';
const BC='https://eth.blockscout.com/api/v2';
const ETH='https://ethereum-rpc.publicnode.com';
const SOL='https://api.mainnet-beta.solana.com';
async function json(url,opts={}){const r=await fetch(url,{...opts,signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('HTTP '+r.status);return r.json();}
async function rpc(url,method,params=[]){const j=await json(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});if(j.error)throw Error(j.error.message);return j.result;}
const address=x=>/^0x[0-9a-f]{40}$/i.test(x||'');
const hash=x=>/^0x[0-9a-f]{64}$/i.test(x||'');
function collect(v,out){if(!v||typeof v!=='object')return;for(const [k,x] of Object.entries(v)){if((k.toLowerCase().includes('salt')||(v.name==='salt'&&k==='value'))&&hash(x))out.add(x.toLowerCase());else if(typeof x==='object')collect(x,out);}}
module.exports=async(req,res)=>{res.setHeader('Cache-Control','no-store');if(req.method!=='GET')return res.status(405).end();const report={token:TOKEN,tokenId:ID,verified:false,errors:[]};try{
const solCheck=(async()=>{try{const genesis=await rpc(SOL,'getGenesisHash');if(!genesis.startsWith('5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp'))throw Error('Unexpected genesis');const accounts=await rpc(SOL,'getMultipleAccounts',[['itsAUdHnV2K99ppbM6d6WUDac8MD54RAE7dUKHnw1Eg','AAbkXETj4xNim9crK1RikvzNrvZEd2mkhYTu5F4swz3x','GSqymoiYEvkw76kSV7cGhYpqkZ9wWK1yCd8VASHdLjPL'],{encoding:'jsonParsed',commitment:'confirmed'}]);report.solana={programExecutable:accounts.value[0]?.executable===true,expectedManagerPresent:!!accounts.value[1],expectedMintPresent:!!accounts.value[2],slot:accounts.context.slot};}catch(e){report.errors.push('Solana: '+e.message);}})();
let txs=[];try{const a=await json(BC+'/addresses/'+TOKEN);const h=a.creation_transaction_hash||a.creation_tx_hash;if(hash(h)){const t=await json(BC+'/transactions/'+h);txs.push(t);report.creationTransaction=h;}}catch(e){report.errors.push('Creation lookup: '+e.message);}
if(!txs.length){try{const j=await json(BC+'/addresses/'+CREATOR+'/transactions?filter=from');txs=(j.items||[]).filter(t=>t.to?.hash?.toLowerCase()===FACTORY.toLowerCase()).slice(0,12);}catch(e){report.errors.push('History: '+e.message);}}
const chain=await rpc(ETH,'eth_chainId');if(chain!=='0x1')throw Error('Wrong Ethereum network');
const candidates=[];for(const t of txs){const who=t.from?.hash||t.from;if(!address(who))continue;const raw=(t.raw_input||t.input||'').toLowerCase();const words=new Set();collect(t.decoded_input,words);if(/^0x[0-9a-f]+$/.test(raw)){for(let i=10;i+64<=raw.length&&words.size<160;i+=8){const w='0x'+raw.slice(i,i+64);if(!/^0x0{64}$/.test(w))words.add(w);}}for(const salt of words)candidates.push({who,salt,tx:t.hash});}
report.candidates=candidates.length;
for(let i=0;i<candidates.length;i+=25){const group=candidates.slice(i,i+25);const calls=group.map((c,id)=>({jsonrpc:'2.0',id,method:'eth_call',params:[{to:FACTORY,data:'0xa5269ef1'+c.who.slice(2).padStart(64,'0')+c.salt.slice(2)},'latest']}));try{const answers=await json(ETH,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(calls)});if(!Array.isArray(answers))throw Error('RPC batch unsupported');const hit=answers.find(a=>a.result?.toLowerCase()===ID);if(hit){const c=group[hit.id];report.verified=true;report.salt=c.salt;report.deployer=c.who;report.transaction=c.tx;break;}}catch(e){report.errors.push('Validation: '+e.message);break;}}
await solCheck;res.status(200).json(report);}catch(e){report.errors.push(e.message);res.status(502).json(report);}};
