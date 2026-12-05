// Read-only round-trip quotes. The provider never receives signing authority.
import {setTimeout as sleep} from 'node:timers/promises';
import {atomic} from './core.mjs';

const exchanges = ['jupiter','sushiswap','1inch','paraswap','kyberswap','openocean','aftermath','cetus','liquidswap','soroswap','sdex','sunswap','dodo'];
const bridges = ['across','arbitrum','gnosis','polygon','allbridge','mayanWH','mayanMCTP','stargateV2','cctp','cctpFast','relaydepository','celercircle','celercirclefast'];
const majors = new Set(['ETH','WETH','SOL','BNB','WBNB','BTC','WBTC','CBBTC','AVAX','WAVAX','POL','WPOL','SUI','TRX','XLM']);
const priority = [1151111081099710,56,1,8453,42161,10,137,43114];
const capital = 100000000n;
const quoteWindow = 20000;
const label = value => typeof value === 'string' && /^[\p{L}\p{N} ._()+-]{1,40}$/u.test(value);
const sameAddress = (a,b) => typeof a === 'string' && typeof b === 'string' &&
  (/^0x[0-9a-f]{40}$/i.test(a) ? a.toLowerCase() === b.toLowerCase() : a === b);
const sameToken = (a,b) => a?.chainId === b?.chainId && a?.decimals === b?.decimals &&
  sameAddress(a?.address,b?.address);

function routeTools(step) {
  if (Array.isArray(step?.includedSteps) && step.includedSteps.length) {
    return step.includedSteps.flatMap(routeTools);
  }
  if (step?.type === 'protocol' && step.tool === 'feeCollection') return [];
  if (step?.type === 'swap' && exchanges.includes(step.tool)) return [{kind:'dex',name:step.tool}];
  if (step?.type === 'cross' && bridges.includes(step.tool)) return [{kind:'bridge',name:step.tool}];
  throw new Error('unverified route provider');
}

function usdMicros(value) {
  const number = Number(value);
  if ((typeof value !== 'string' && typeof value !== 'number') || !Number.isFinite(number) || number < 0 || number > 1000000) {
    throw new Error('unknown USD cost');
  }
  return Math.ceil(number * 1e6);
}

function verifyRoute(route, from, to, amount) {
  if (!sameToken(route.fromToken,from) || !sameToken(route.toToken,to) ||
      atomic(route.fromAmount) !== amount || !Array.isArray(route.steps) || !route.steps.length) {
    throw new Error('quote does not match the requested transfer');
  }
  const minimum = atomic(route.toAmountMin);
  if (minimum <= 0n || minimum > atomic(route.toAmount)) throw new Error('missing minimum output');
  const tools = route.steps.flatMap(routeTools);
  const hasBridge = tools.some(step=>step.kind === 'bridge');
  if (hasBridge !== (from.chainId !== to.chainId) || !tools.some(step=>step.kind === 'dex')) {
    throw new Error('route must disclose its DEX and any required bridge');
  }
  const fees = route.steps.flatMap(step => step.estimate?.feeCosts ?? []);
  const externalFees = fees.reduce((sum,fee) => {
    if (fee.included === true) return sum;
    if (fee.included !== false) throw new Error('unknown fee inclusion');
    return sum + usdMicros(fee.amountUSD);
  },0);
  return {minimum,tools,cost:usdMicros(route.gasCostUSD)+externalFees};
}

const distinctDexes = (...quotes) => [...new Set(
  quotes.flatMap(quote=>quote.tools.filter(step=>step.kind === 'dex').map(step=>step.name))
)];

export function evaluateCrossChain({outbound, inbound, from, via, expiresAt}) {
  const first = verifyRoute(outbound,from,via,capital);
  const second = verifyRoute(inbound,via,from,first.minimum);
  const tools = [...first.tools,...second.tools];
  const dexes = distinctDexes(first,second);
  if (dexes.length < 2) return null;
  const sourcePrice = Number(outbound.fromToken.priceUSD);
  if (!Number.isFinite(sourcePrice) || sourcePrice < 0.98 || sourcePrice > 1.02) return null;
  const net = second.minimum - capital - BigInt(Math.ceil((first.cost+second.cost)/sourcePrice)) - 150000n;
  if (net < 500000n) return null;
  return {
    symbol:via.symbol,currency:'USDC',decimals:6,fromNetwork:from.network,toNetwork:via.network,
    dexes,bridges:[...new Set(tools.filter(step=>step.kind === 'bridge').map(step=>step.name))],
    notionalAtomic:String(capital),estimatedNetAtomic:String(net),expiresAt
  };
}

export function startCrossChainMonitor() {
  const state = {networks:0,attempts:0,quoted:0,compared:0,lastQuote:null,lastError:null,opportunities:[]};
  const tokenLists = new Map();
  let chains = [];
  let nextCatalogue = 0;
  let quotesCursor = 0;
  let featuredCursor = 0;
  let sameChainCursor = 0;
  let running = true;
  let cooldownUntil = 0;

  async function request(path, body) {
    const key = process.env.LIFI_API_KEY;
    const response = await fetch('https://li.quest/v1'+path,{
      method:body?'POST':'GET',
      headers:{'Accept':'application/json','User-Agent':'CyberCity/1.0',...(body?{'Content-Type':'application/json'}:{}),...(key?{'x-lifi-api-key':key}:{})},
      body:body?JSON.stringify(body):undefined,
      signal:AbortSignal.timeout(7500)
    });
    if (response.status === 429) {
      const header=response.headers.get('retry-after');
      const seconds=Number(header);
      const delay=header && Number.isFinite(seconds) ? seconds*1000 : Date.parse(header)-Date.now();
      cooldownUntil=Date.now()+Math.max(60000,Number.isFinite(delay)?delay:0);
    }
    if (!response.ok) throw new Error('LI.FI HTTP '+response.status);
    return response.json();
  }

  async function loadCatalogue() {
    if (Date.now() < nextCatalogue) return;
    nextCatalogue = Date.now()+60000;
    const result = await request('/chains?chainTypes=EVM,SVM,UTXO,MVM');
    if (!Array.isArray(result.chains)) throw new Error('Invalid LI.FI network catalogue');
    chains = result.chains.filter(chain => chain.mainnet === true && Number.isSafeInteger(chain.id) && label(chain.name));
    const rank = id => priority.includes(id) ? priority.indexOf(id) : priority.length;
    chains.sort((a,b)=>rank(a.id)-rank(b.id)||a.id-b.id);
    state.networks = chains.length;
    tokenLists.clear();
    nextCatalogue = Date.now()+3600000;
  }

  async function loadTokens(chain) {
    if (tokenLists.has(chain.id)) return tokenLists.get(chain.id);
    const result = await request('/tokens?chains='+chain.id);
    const raw = result.tokens?.[chain.id];
    if (!Array.isArray(raw)) throw new Error('Invalid LI.FI token catalogue');
    const tokens = raw.filter(token=>token.chainId === chain.id && (token.verificationStatus === 'verified' ||
      (chain.id === 1151111081099710 && token.address === '11111111111111111111111111111111' && token.symbol === 'SOL')) &&
      typeof token.address === 'string' && token.address.length > 0 && token.address.length <= 128 &&
      Number.isInteger(token.decimals) && token.decimals >= 0 && token.decimals <= 18 && label(token.symbol));
    const stable = tokens.find(token=>token.coinKey === 'USDC' && token.symbol === 'USDC' && token.decimals === 6);
    const volatile = tokens.filter(token=>majors.has(token.symbol.toUpperCase()) && majors.has(String(token.coinKey).toUpperCase()));
    volatile.sort((a,b)=>(b.symbol === chain.coin)-(a.symbol === chain.coin));
    const selected = {stable:stable&&{...stable,network:chain.name},majors:volatile.map(token=>({...token,network:chain.name}))};
    tokenLists.set(chain.id,selected);
    return selected;
  }

  async function getQuotes(from,to,amount) {
    const result = await request('/advanced/routes',{
      fromChainId:from.chainId,toChainId:to.chainId,
      fromTokenAddress:from.address,toTokenAddress:to.address,fromAmount:String(amount),
      options:{slippage:0.003,order:'RECOMMENDED',allowSwitchChain:true,exchanges:{allow:exchanges},bridges:{allow:from.chainId===to.chainId?['none']:bridges}}
    });
    const routes = Array.isArray(result.routes)?result.routes:[];
    const verified = routes.flatMap(route => {
      try { return [{route,validated:verifyRoute(route,from,to,amount)}]; }
      catch { return []; }
    });
    if (!verified.length) throw new Error('No transparent DEX and bridge route');
    return verified;
  }

  function outboundChoices(quotes) {
    const seen = new Set();
    return quotes.filter(({validated}) => {
      const key = distinctDexes(validated).sort().join('/');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0,2);
  }

  function selectNetworks() {
    const next = quotesCursor++;
    if(next%3===0){
      const supported=chains.filter(chain=>chain.chainType==='EVM' && chain.id!==1151111081099710);
      if(supported.length){
        const candidate=supported[sameChainCursor++%supported.length];
        return [candidate,candidate,sameChainCursor];
      }
    }
    const featured = chains.filter(chain=>priority.includes(chain.id));
    const catalog = next%2===0 && featured.length>1 ? featured : chains;
    const cursor = catalog===featured ? featuredCursor++ : Math.floor(next/2);
    const index = cursor%catalog.length;
    const offset = 1+Math.floor(cursor/catalog.length)%(catalog.length-1);
    return [catalog[index],catalog[(index+offset)%catalog.length],cursor];
  }

  async function scan() {
    state.opportunities = state.opportunities.filter(entry=>entry.expiresAt>Date.now());
    await loadCatalogue();
    if (chains.length < 2) return;
    const [origin,destination,cursor] = selectNetworks();
    const originRequest=loadTokens(origin);
    const [originTokens,destinationTokens] = await Promise.all([
      originRequest,origin.id===destination.id?originRequest:loadTokens(destination)
    ]);
    const from = originTokens.stable;
    const volatile = destinationTokens.majors;
    const via = volatile.length ? volatile[Math.floor(cursor/chains.length)%volatile.length] : null;
    if (!from || !via) return;
    state.attempts++;
    const expiresAt = Date.now()+quoteWindow;
    const outbound = outboundChoices(await getQuotes(from,via,capital));
    const returns = new Map();
    for (const {validated} of outbound) {
      const amount = validated.minimum;
      if (!returns.has(amount)) returns.set(amount,getQuotes(via,from,amount));
    }
    const alternatives = await Promise.allSettled(outbound.map(async first => ({
      first,second:await returns.get(first.validated.minimum)
    })));
    const completed = alternatives.flatMap(result=>result.status==='fulfilled'?[result.value]:[]);
    if (!completed.length) throw alternatives[0].reason;
    if (Date.now() >= expiresAt) return;
    state.lastQuote = new Date().toISOString();
    state.quoted++;
    let best = null;
    for (const {first,second} of completed) {
      for (const inbound of second) {
        if (distinctDexes(first.validated,inbound.validated).length < 2) continue;
        state.compared++;
        const opportunity = evaluateCrossChain({outbound:first.route,inbound:inbound.route,from,via,expiresAt});
        if (opportunity && (!best || atomic(opportunity.estimatedNetAtomic)>atomic(best.estimatedNetAtomic))) {
          best=opportunity;
        }
      }
    }
    if (best) state.opportunities.push(best);
  }

  void (async()=>{
    while (running) {
      try {
        await scan();
        state.lastError = null;
      } catch (error) {
        state.lastError = /^LI\.FI HTTP [1-5][0-9]{2}$/.test(error?.message)
          ? error.message : 'Cross-chain quote unavailable for last route';
      }
      if (running) await sleep(Math.max(6000,cooldownUntil-Date.now()));
    }
  })();
  return {
    snapshot:()=>({...state,opportunities:state.opportunities.filter(entry=>entry.expiresAt>Date.now())}),
    stop:()=>{running=false;}
  };
}
