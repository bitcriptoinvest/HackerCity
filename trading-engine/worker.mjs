import {USDC,markets,policy,validateQuote,evaluate,assertPaperMode,atomic} from './core.mjs';
import {writeFile,rename,readFile,mkdir} from 'node:fs/promises';
import {createServer} from 'node:http';
import {resolve,dirname} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
assertPaperMode(process.env.TRADING_MODE||'paper');
const key=process.env.JUPITER_API_KEY,taker=process.env.TRADING_PUBLIC_KEY;
if(!key||!taker||!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(taker))throw Error('Configure API key and a dedicated public address, never a secret wallet key');
const amount=atomic(process.env.TRADE_NOTIONAL_ATOMIC||'10000000');
if(amount<=0n||amount>policy.maxNotional)throw Error('invalid notional');
const period=Number(process.env.SCAN_INTERVAL_MS||15000);
if(!Number.isSafeInteger(period)||period<10000)throw Error('interval too short');
const venues=['Raydium','Whirlpool','Meteora DLMM'];
const file=resolve(process.env.STATE_PATH||'./data/paper-state.json');
const port=Number(process.env.PORT||8787);
if(!Number.isSafeInteger(port)||port<1||port>65535)throw Error('invalid port');
let state={version:1,mode:'paper',cycles:0,validPairs:0,candidates:0,quoteErrors:0,lastScan:null,lastCandidate:null,lastError:null,realizedProfitAtomic:'0',transfersAtomic:'0',realTrades:0};
await mkdir(dirname(file),{recursive:true});
try{const old=JSON.parse(await readFile(file,'utf8'));if(old.version!==1||old.mode!=='paper')throw Error('invalid state');for(const k of ['cycles','validPairs','candidates','quoteErrors']){if(!Number.isSafeInteger(old[k])||old[k]<0)throw Error('invalid counter');state[k]=old[k];}state.lastScan=old.lastScan||null;}catch(e){if(e.code!=='ENOENT')throw e;}
let running=true,healthy=false,failures=0,lastRequest=0;
const activeOpportunities=new Map();
async function save(){await writeFile(file+'.tmp',JSON.stringify(state),{mode:0o600});await rename(file+'.tmp',file);}
async function quote(input,output,quantity,dex){
 await sleep(Math.max(0,1100-(Date.now()-lastRequest)));lastRequest=Date.now();
 const started=Date.now();
 const q=new URLSearchParams({inputMint:input,outputMint:output,amount:String(quantity),taker,slippageBps:String(policy.slippageBps),dexes:dex,wrapAndUnwrapSol:'false',transactionVersion:'0'});
 const res=await fetch('https://api.jup.ag/swap/v2/build?'+q,{headers:{'x-api-key':key},signal:AbortSignal.timeout(policy.maxQuoteMs)});
 if(!res.ok)throw Error('quote HTTP '+res.status);
 const raw=await res.json();if(Date.now()-started>policy.maxQuoteMs)throw Error('quote timeout');
 return {...validateQuote(raw,{input,output,amount:quantity,dex}),requestedAt:started};
}
async function scan(){
 let valid=0,errors=0;
 // Rotate tokens for each venue combination and share one API rate limit.
 for(const a of venues)for(const b of venues){
  if(a===b)continue;
  for(const [symbol,mint] of Object.entries(markets)){
   if(!running)return;
   const route=[symbol,a,b].join('/');
   activeOpportunities.delete(route);
   try{
    const buy=await quote(USDC,mint,amount,a);
    const sell=await quote(mint,USDC,buy.min,b);
    const now=Date.now();
    const result=evaluate({buy,sell,startedAt:buy.requestedAt,now});
    if(result.reason==='stale'){errors++;continue;}
    valid++;
    if(result.eligible){
     activeOpportunities.set(route,{
      symbol,buyDex:buy.dex,sellDex:sell.dex,notionalAtomic:String(result.notional),
      estimatedNetAtomic:String(result.net),expiresAt:buy.requestedAt+policy.maxAgeMs
     });
     state.candidates++;
     state.lastCandidate={at:new Date(now).toISOString(),estimatedNetAtomic:String(result.net)};
    }
   }catch{errors++;}
  }
 }
 state.cycles++;state.validPairs+=valid;state.quoteErrors+=errors;state.lastScan=new Date().toISOString();
 healthy=valid>0;failures=healthy?0:Math.min(failures+1,5);
 state.lastError=healthy?null:'No valid quote pair; check API access, venue labels and rate limits';
 await save();
}
const page=await readFile(new URL('./public.html',import.meta.url));
const server=createServer((req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'");
 if(req.method!=='GET'){res.writeHead(405);res.end();return;}
 if(req.url==='/health'){res.writeHead(healthy?200:503,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:healthy,lastScan:state.lastScan,mode:'paper'}));return;}
 if(req.url==='/api/public'){res.writeHead(200,{'Content-Type':'application/json'});const now=Date.now();
  const opportunities=[...activeOpportunities.values()].filter(entry=>entry.expiresAt>now);
  res.end(JSON.stringify({...state,healthy,opportunities}));return;}
 if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(page);return;}
 res.writeHead(404);res.end();
});
server.listen(port,'0.0.0.0');
for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>{running=false;server.close();});
while(running){await scan();if(running)await sleep(Math.min(120000,period*2**failures));}
