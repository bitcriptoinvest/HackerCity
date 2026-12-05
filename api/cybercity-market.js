const address = value => typeof value === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value);
const pumpMarket = new Set(['pumpfun','pumpswap']);
const metric = value => {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

module.exports = async function(req,res) {
  res.setHeader('Cache-Control','s-maxage=30, stale-while-revalidate=60');
  if (req.method !== 'GET') {
    res.setHeader('Allow','GET');
    return res.status(405).end();
  }
  const mint = process.env.CYBERCITY_PUMP_MINT;
  if (!address(mint)) return res.status(200).json({status:'awaiting_mint'});
  try {
    const response = await fetch('https://api.dexscreener.com/token-pairs/v1/solana/'+mint, {
      signal:AbortSignal.timeout(4000),redirect:'error'
    });
    if (!response.ok) throw new Error('market unavailable');
    const pairs = await response.json();
    if (!Array.isArray(pairs)) throw new Error('invalid market response');
    const eligible = pairs.filter(pair=>pair.chainId === 'solana' && pumpMarket.has(pair.dexId) &&
      pair.baseToken?.address === mint && address(pair.pairAddress));
    eligible.sort((a,b)=>(metric(b.liquidity?.usd)??0)-(metric(a.liquidity?.usd)??0));
    const pair = eligible[0];
    if (!pair) return res.status(200).json({status:'awaiting_market',mint});
    return res.status(200).json({
      status:'ready',mint,pair:pair.pairAddress,price:metric(pair.priceUsd),
      volume:metric(pair.volume?.h24),liquidity:metric(pair.liquidity?.usd)
    });
  } catch {
    res.setHeader('Cache-Control','no-store');
    return res.status(503).json({status:'unavailable'});
  }
};
