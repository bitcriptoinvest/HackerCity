// CyberCity Trading Engine: conservative read-only opportunity evaluation.
import pairs from './pairs.json' with {type:'json'};

export const USDC='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const WSOL=pairs.SOL;
export const markets=Object.freeze(pairs);
const marketMints=new Set(Object.values(markets));
export const atomic=x=>{if(typeof x!=='string'||!/^\d{1,20}$/.test(x))throw Error('invalid amount');return BigInt(x)};
export const policy=Object.freeze({maxNotional:100_000_000n,minMarginBps:30n,costBuffer:150_000n,maxAgeMs:3000,maxQuoteMs:2000,slippageBps:20});
export function validateQuote(q,{input,output,amount,dex}){
 if(q.inputMint!==input||q.outputMint!==output||atomic(q.inAmount)!==amount||q.swapMode!=='ExactIn')throw Error('quote mismatch');
 if(typeof q.priceImpactPct!=='string'||!Number.isFinite(Number(q.priceImpactPct))||Math.abs(Number(q.priceImpactPct))>0.005)throw Error('price impact');
 if(q.slippageBps!==policy.slippageBps)throw Error('slippage mismatch');
 const out=atomic(q.outAmount),min=atomic(q.otherAmountThreshold);
 if(min<=0n||out<min||min*10000n<out*(10000n-BigInt(policy.slippageBps))-10000n)throw Error('invalid minimum');
 if(!Array.isArray(q.routePlan)||q.routePlan.length!==1)throw Error('not a single direct pool');
 const s=q.routePlan[0].swapInfo;
 if(s.label!==dex||s.inputMint!==input||s.outputMint!==output||atomic(s.inAmount)!==amount||atomic(s.outAmount)!==out||!s.ammKey)throw Error('unexpected pool');
 return {input,output,amount,out,min,pool:s.ammKey,dex};
}
export function evaluate({buy,sell,startedAt,now,config=policy}){
 const no=reason=>({eligible:false,reason});
 if(!Number.isFinite(now)||!Number.isFinite(startedAt)||now<startedAt||now-startedAt>config.maxAgeMs)return no('stale');
 if(buy.input!==USDC||!marketMints.has(buy.output)||sell.input!==buy.output||sell.output!==USDC||buy.dex===sell.dex||buy.pool===sell.pool)return no('route');
 if(buy.amount<=0n||buy.amount>config.maxNotional||sell.amount!==buy.min)return no('size');
 const net=sell.min-buy.amount-config.costBuffer;
 if(net<=0n||net*10000n<buy.amount*config.minMarginBps)return no('margin');
 return {eligible:true,net,minimumFinal:sell.min,notional:buy.amount};
}
export function splitRealized(profit){
 if(typeof profit!=='bigint'||profit<=0n)return {reinvest:0n,buyback:0n,reserve:0n,development:0n};
 const buyback=profit*30n/100n,reserve=profit/10n,development=profit/10n;
 return {reinvest:profit-buyback-reserve-development,buyback,reserve,development};
}
// Fail closed: real order signing and fund transfers are intentionally not available in V1.
export function assertPaperMode(mode){if(mode!=='paper')throw Error('LIVE execution unavailable');}
