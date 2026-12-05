const currencies = new Set(['USDC','USDT','SOL','cbBTC','WETH']);
const venues = new Set(['Raydium', 'Whirlpool', 'Meteora DLMM']);
const positiveAmount = value => typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value);

module.exports = async function(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).end();
  }
  const monitorUrl = process.env.TRADING_MONITOR_URL;
  if (!monitorUrl) return res.status(503).json({error:'monitor_not_configured'});
  try {
    const endpoint = new URL(monitorUrl);
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password) throw new Error('Invalid monitor URL');
    const response = await fetch(new URL('/api/public', endpoint), {
      redirect:'error', signal:AbortSignal.timeout(2000)
    });
    if (!response.ok) throw new Error('Monitor unavailable');
    const state = await response.json();
    if (state.mode !== 'paper' || !Array.isArray(state.opportunities)) throw new Error('Invalid monitor');
    const now = Date.now();
    const opportunities = state.opportunities
      .flatMap(entry => {
        const {symbol,currency,buyDex,sellDex,notionalAtomic,estimatedNetAtomic,expiresAt} = entry || {};
        const decimals = entry?.decimals ?? (['USDC','USDT'].includes(currency) ? 6 : null);
        const remainingMs = expiresAt - now;
        const valid = typeof symbol === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,15}$/.test(symbol) && currencies.has(currency) &&
          Number.isInteger(decimals) && decimals >= 0 && decimals <= 12 &&
          Number.isSafeInteger(expiresAt) && remainingMs > 0 && remainingMs <= 3000 &&
          venues.has(buyDex) && venues.has(sellDex) && buyDex !== sellDex &&
          positiveAmount(notionalAtomic) && positiveAmount(estimatedNetAtomic);
        return valid ? [{symbol,currency,decimals,buyDex,sellDex,notionalAtomic,estimatedNetAtomic,remainingMs}] : [];
      });
    opportunities.sort((a,b) => Number(b.estimatedNetAtomic) / Number(b.notionalAtomic) - Number(a.estimatedNetAtomic) / Number(a.notionalAtomic));
    return res.status(200).json({
      healthy:state.healthy === true,
      catalogueRoutes:Number.isSafeInteger(state.catalogueRoutes) && state.catalogueRoutes >= 0 ? state.catalogueRoutes : null,
      opportunities
    });
  } catch {
    return res.status(503).json({error:'monitor_unavailable'});
  }
};
