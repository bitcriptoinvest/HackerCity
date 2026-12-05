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
      redirect:'error', signal:AbortSignal.timeout(4000)
    });
    if (!response.ok) throw new Error('Monitor unavailable');
    const state = await response.json();
    if (state.mode !== 'paper' || !Array.isArray(state.history)) throw new Error('Invalid monitor');
    const history = state.history.slice(0, 5).flatMap(entry => {
      const {at,buyDex,sellDex,notionalAtomic,estimatedNetAtomic} = entry || {};
      if (!validTime(at) || !venues.has(buyDex) || !venues.has(sellDex) || buyDex === sellDex ||
          !positiveAmount(notionalAtomic) || !positiveAmount(estimatedNetAtomic)) return [];
      return [{at,buyDex,sellDex,notionalAtomic,estimatedNetAtomic}];
    });
    const lastScan = validTime(state.lastScan) ? state.lastScan : null;
    return res.status(200).json({healthy:state.healthy === true && lastScan !== null,lastScan,history});
  } catch {
    return res.status(503).json({error:'monitor_unavailable'});
  }
};
