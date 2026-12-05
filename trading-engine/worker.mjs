import {startCrossChainMonitor} from './cross-chain.mjs';
import {bases,volatileBases,markets,policy,simulationSize,validateQuote,evaluate,assertPaperMode,atomic,validMint,validSymbol} from './core.mjs';
import {writeFile,rename,readFile,mkdir} from 'node:fs/promises';
import {createServer} from 'node:http';
import {resolve,dirname} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
assertPaperMode(process.env.TRADING_MODE||'paper');
const key=process.env.JUPITER_API_KEY,taker=process.env.TRADING_PUBLIC_KEY;
if(!key||!taker||!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(taker))throw Error('Configure API key and a dedicated public address, never a secret wallet key');
const amount=atomic(process.env.TRADE_NOTIONAL_ATOMIC||'10000000');
if(amount<=0n||amount>policy.maxNotional)throw Error('invalid notional');
const period=Number(process.env.SCAN_INTERVAL_MS||2000);
if(!Number.isSafeInteger(period)||period<1000)throw Error('interval too short');
const venues=['Raydium','Whirlpool','Meteora DLMM'];
const venueRoutes=venues.flatMap(buyDex=>venues.filter(sellDex=>sellDex!==buyDex).map(sellDex=>({buyDex,sellDex})));
const fixedMints=new Set(Object.values(markets));
const fixedTokens=Object.entries(markets).map(([symbol,mint])=>({symbol,mint}));
const buildRoutes=(tokens,settlementBases,routes=venueRoutes)=>tokens.flatMap(({symbol,mint})=>Object.entries(settlementBases)
 .filter(([,base])=>mint!==base)
 .flatMap(([currency,base])=>routes.map(venue=>({symbol,mint,currency,base,...venue}))));
const fixedRoutes=venueRoutes.flatMap(venue=>buildRoutes(fixedTokens,bases,[venue]));
const directTokens=fixedTokens.filter(({symbol})=>!Object.hasOwn(bases,symbol));
const directRoutes=venueRoutes.flatMap(venue=>buildRoutes(directTokens,volatileBases,[venue]));
let discoveredRoutes=[],fixedCursor=0,directCursor=0,discoveryCursor=0,nextDiscovery=0,lastValidQuoteAt=0;
let references={},referenceAt=0,nextReference=0;
const file=resolve(process.env.STATE_PATH||'./data/paper-state.json');
const port=Number(process.env.PORT||8787);
if(!Number.isSafeInteger(port)||port<1||port>65535)throw Error('invalid port');
let state={version:1,mode:'paper',cycles:0,validPairs:0,candidates:0,quoteErrors:0,lastScan:null,lastCandidate:null,lastError:null,realizedProfitAtomic:'0',transfersAtomic:'0',realTrades:0};
await mkdir(dirname(file),{recursive:true});
try{const old=JSON.parse(await readFile(file,'utf8'));if(old.version!==1||old.mode!=='paper')throw Error('invalid state');for(const k of ['cycles','validPairs','candidates','quoteErrors']){if(!Number.isSafeInteger(old[k])||old[k]<0)throw Error('invalid counter');state[k]=old[k];}state.lastScan=old.lastScan||null;}catch(e){if(e.code!=='ENOENT')throw e;}
let running=true,healthy=false,failures=0,lastRequest=0,rateLimitUntil=0;
const activeOpportunities=new Map();
const recentRoutes=new Map();
const priorityRoutes=new Map();
const routeId=({base,mint,buyDex,sellDex})=>[base,mint,buyDex,sellDex].join('/');
const quoteFailures=new Map();
const quoteValidationErrors=new Set([
 'quote timeout','invalid amount','quote mismatch','price impact','slippage mismatch',
 'invalid minimum','not a single direct pool','unexpected pool','no route on selected DEX'
]);
function recordQuoteFailure(error){
 const message=error?.message;
 const known=quoteValidationErrors.has(message)||/^Jupiter HTTP [1-5][0-9]{2}$/.test(message);
 const label=error?.name==='TimeoutError'?'request timeout':known?message:'request or response error';
 quoteFailures.set(label,(quoteFailures.get(label)||0)+1);
}
async function save(){await writeFile(file+'.tmp',JSON.stringify(state),{mode:0o600});await rename(file+'.tmp',file);}
async function jupiter(path){
 await sleep(Math.max(0,Math.max(lastRequest+1100,rateLimitUntil)-Date.now()));
 const started=lastRequest=Date.now();
 const res=await fetch('https://api.jup.ag'+path,{headers:{'x-api-key':key},signal:AbortSignal.timeout(policy.maxQuoteMs)});
 if(!res.ok){
  if(res.status===429){
   const retryAfter=Number(res.headers.get('Retry-After'));
   rateLimitUntil=Date.now()+Math.min(120000,Math.max(5000,(retryAfter||0)*1000));
  }
  if(res.status===400){
   const body=await res.json().catch(()=>null);
   if(body?.error==='No routes found')throw Error('no route on selected DEX');
  }
  throw Error('Jupiter HTTP '+res.status);
 }
 return {raw:await res.json(),started};
}
async function refreshReferences(){
 if(Date.now()<nextReference)return;
 nextReference=Date.now()+60000;
 try{
  const {raw}=await jupiter('/price/v3?'+new URLSearchParams({ids:Object.values(volatileBases).join(',')}));
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('invalid price references');
  references=raw;
  referenceAt=Date.now();
 }catch{
  console.warn('Price references unavailable for volatile settlement assets.');
 }
}
async function refreshCatalogue(){
 if(Date.now()<nextDiscovery)return;
 nextDiscovery=Date.now()+60000;
 try{
  const {raw}=await jupiter('/tokens/v2/tag?query=verified');
  if(!Array.isArray(raw))throw Error('invalid token catalogue');
  const tokens=new Map();
  for(const token of raw){
   if(token?.isVerified!==true||!validMint(token.id)||!validSymbol(token.symbol)||
      fixedMints.has(token.id)||Object.hasOwn(markets,token.symbol)||
      !Number.isFinite(token.liquidity)||token.liquidity<100000)continue;
   tokens.set(token.id,{symbol:token.symbol,mint:token.id});
  }
  discoveredRoutes=buildRoutes([...tokens.values()].sort((a,b)=>a.mint.localeCompare(b.mint)),{...bases,...volatileBases});
  nextDiscovery=Date.now()+3600000;
 }catch(error){
  console.warn('Token catalogue unavailable:',error.message);
 }
}
async function quote(input,output,quantity,dex){
 const q=new URLSearchParams({inputMint:input,outputMint:output,amount:String(quantity),taker,slippageBps:String(policy.slippageBps),dexes:dex,wrapAndUnwrapSol:'false',transactionVersion:'0'});
 const {raw,started}=await jupiter('/swap/v2/build?'+q);
 if(Date.now()-started>policy.maxQuoteMs)throw Error('quote timeout');
 return {...validateQuote(raw,{input,output,amount:quantity,dex}),requestedAt:started};
}
async function scan(){
 let valid=0,errors=0;
 await refreshCatalogue();
 const now=Date.now();
 for(const [route,entry] of activeOpportunities){
  if(entry.expiresAt<=now)activeOpportunities.delete(route);
 }
 await refreshReferences();
 const sizes=new Map(Object.values(bases).map(base=>[base,{amount,decimals:6,config:policy}]));
 if(Date.now()-referenceAt<=120000){
  for(const base of Object.values(volatileBases)){
   const size=simulationSize(amount,references[base]??{});
   if(size)sizes.set(base,size);
  }
 }
 for(const [id,route] of priorityRoutes){
  if(now-route.checkedAt>300000)priorityRoutes.delete(id);
 }
 const priority=[...priorityRoutes.values()].filter(route=>sizes.has(route.base)).slice(0,4);
 const batch=new Map(priority.map(route=>[routeId(route),route]));
 const nextFixed=()=>fixedRoutes[fixedCursor++%fixedRoutes.length];
 const nextDirect=()=>sizes.size>Object.keys(bases).length
  ?directRoutes[directCursor++%directRoutes.length]:nextFixed();
 const nextDiscovered=()=>discoveredRoutes.length
  ?discoveredRoutes[discoveryCursor++%discoveredRoutes.length]:nextFixed();
 for(let i=0;i<4;i++){
  for(const route of [i%2===0?nextFixed():nextDirect(),nextDiscovered()]){
   if(sizes.has(route.base))batch.set(routeId(route),route);
  }
 }
 while(batch.size<12){
  const route=nextFixed();
  batch.set(routeId(route),route);
 }
 for(const route of batch.values()){
  if(!running)return;
  await checkRoute(route,sizes.get(route.base));
 }
 async function checkRoute(routeInfo,size){
  if(!running)return;
  const {symbol,mint,currency,base,buyDex,sellDex}=routeInfo;
  const route=routeId(routeInfo);
  priorityRoutes.delete(route);
  activeOpportunities.delete(route);
  try{
   const buy=await quote(base,mint,size.amount,buyDex);
   const sell=await quote(mint,base,buy.min,sellDex);
   const checkedAt=Date.now();
   const result=evaluate({buy,sell,base,asset:mint,config:size.config,startedAt:buy.requestedAt,now:checkedAt});
   if(result.reason==='stale'){errors++;recordQuoteFailure(new Error('quote timeout'));return;}
   recentRoutes.delete(route);
   recentRoutes.set(route,{
    symbol,currency,buyDex,sellDex,checkedAt:new Date(checkedAt).toISOString(),
    result:result.eligible?'eligible':result.reason
   });
   if(recentRoutes.size>24)recentRoutes.delete(recentRoutes.keys().next().value);
   lastValidQuoteAt=checkedAt;
   valid++;
   priorityRoutes.set(route,{...routeInfo,checkedAt});
   if(priorityRoutes.size>8)priorityRoutes.delete(priorityRoutes.keys().next().value);
   if(result.eligible){
    activeOpportunities.set(route,{
     symbol,currency,decimals:size.decimals,buyDex,sellDex,notionalAtomic:String(result.notional),
     estimatedNetAtomic:String(result.net),expiresAt:buy.requestedAt+policy.maxAgeMs
    });
    state.candidates++;
    state.lastCandidate={at:new Date(checkedAt).toISOString(),estimatedNetAtomic:String(result.net),currency,decimals:size.decimals};
   }
  }catch(error){errors++;recordQuoteFailure(error);}
 }
 state.cycles++;state.validPairs+=valid;state.quoteErrors+=errors;state.lastScan=new Date().toISOString();
 healthy=valid>0;failures=healthy?0:Math.min(failures+1,5);
 state.lastError=healthy?null:'No valid quote pair; check API access, venue labels and rate limits';
 await save();
}
const crossChain=startCrossChainMonitor();
const page=await readFile(new URL('./public.html',import.meta.url));
const server=createServer((req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'");
 if(req.method!=='GET'){res.writeHead(405);res.end();return;}
 if(req.url==='/health'){res.writeHead(healthy?200:503,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:healthy,lastScan:state.lastScan,mode:'paper'}));return;}
 if(req.url==='/api/public'){res.writeHead(200,{'Content-Type':'application/json'});const now=Date.now();
  const opportunities=[...activeOpportunities.values()].filter(entry=>entry.expiresAt>now);
  res.end(JSON.stringify({...state,healthy:now-lastValidQuoteAt<=120000,opportunities,multichain:crossChain.snapshot(),priorityRoutes:priorityRoutes.size,recentRoutes:[...recentRoutes.values()].reverse(),quoteFailures:Object.fromEntries(quoteFailures),directCatalogueRoutes:directRoutes.length+discoveredRoutes.filter(({base,mint})=>!Object.values(bases).includes(base)&&!Object.values(bases).includes(mint)).length,catalogueRoutes:fixedRoutes.length+directRoutes.length+discoveredRoutes.length}));return;}
 if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(page);return;}
 res.writeHead(404);res.end();
});
server.listen(port,'0.0.0.0');
for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>{running=false;crossChain.stop();server.close();});
while(running){await scan();if(running)await sleep(Math.min(120000,Math.max(period,failures?5000*2**(failures-1):0)));}
