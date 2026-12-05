const markets = require('../trading-engine/pairs.json');
const venues = new Set(['Raydium', 'Whirlpool', 'Meteora DLMM']);
const positiveAmount = value => typeof value === 'string' && /^[1-9]\d{0,8}$/.test(value);
const validTime = value => typeof value === 'string' && Number.isFinite(Date.parse(value));

module.exports = async function(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).end();
  }
  try {
    const endpoint = new URL(process.env.TRADING_MONITOR_URL);
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password) throw new Error('Invalid monitor URL');
    const response = await fetch(new URL('/api/public', endpoint), {
      redirect:'error', signal:AbortSignal.timeout(2000)
    });
    if (!response.ok) throw new Error('Monitor unavailable');
    const state = await response.json();
    if (state.mode !== 'paper' || !Array.isArray(state.opportunities)) throw new Error('Invalid monitor');
    const now = Date.now();
    const opportunities = state.opportunities.slice(0, Object.keys(markets).length * venues.size * (venues.size - 1))
      .flatMap(entry => {
        const {symbol,buyDex,sellDex,notionalAtomic,estimatedNetAtomic,expiresAt} = entry || {};
        const remainingMs = expiresAt - now;
        const valid = typeof symbol === 'string' && Object.hasOwn(markets,symbol) &&
          Number.isSafeInteger(expiresAt) && remainingMs > 0 && remainingMs <= 3000 &&
          venues.has(buyDex) && venues.has(sellDex) && buyDex !== sellDex &&
          positiveAmount(notionalAtomic) && positiveAmount(estimatedNetAtomic);
        return valid ? [{symbol,buyDex,sellDex,notionalAtomic,estimatedNetAtomic,remainingMs}] : [];
      });
    opportunities.sort((a,b) => Number(b.estimatedNetAtomic) - Number(a.estimatedNetAtomic));
    const lastScan = validTime(state.lastScan) ? state.lastScan : null;
    return res.status(200).json({
      healthy:state.healthy === true && now - Date.parse(lastScan) <= 120000,
      opportunities
    });
  } catch {
    return res.status(503).json({error:'monitor_unavailable'});
  }
};
