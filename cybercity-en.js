const byId = name => document.getElementById(name);
const params = new URLSearchParams(location.search);
const usd = new Intl.NumberFormat('en-US', {style:'currency',currency:'USD',maximumFractionDigits:10});
const count = new Intl.NumberFormat('en-US');

for (const link of document.querySelectorAll('[data-play]')) {
  const play = new URL(link.href);
  for (const key of ['ref','invite']) {
    const value = params.get(key);
    if (value && value.length <= 128) play.searchParams.set(key,value);
  }
  link.href = play.href;
}

async function refreshScanner() {
  try {
    const response = await fetch('/api/trading-status', {signal:AbortSignal.timeout(4500),cache:'no-store'});
    if (!response.ok) throw new Error('scanner unavailable');
    const {healthy,multichain} = await response.json();
    byId('scanner-status').textContent = healthy || multichain?.quoted
      ? 'Monitoring DEX quotes' : 'Waiting for valid quotes';
    byId('scanner-networks').textContent = multichain?.networks ? count.format(multichain.networks) : '—';
    byId('scanner-compared').textContent = multichain ? count.format(multichain.compared ?? 0) : '—';
  } catch {
    byId('scanner-status').textContent = 'Scanner status temporarily unavailable';
    byId('scanner-networks').textContent = '—';
    byId('scanner-compared').textContent = '—';
  }
}

let chartPair;
async function refreshMarket() {
  try {
    const response = await fetch('/api/cybercity-market',{signal:AbortSignal.timeout(5500)});
    if (!response.ok) throw new Error('market unavailable');
    const market = await response.json();
    if (market.status === 'awaiting_mint') return;
    if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(market.mint ?? '')) {
      const pump = byId('pump-link');
      pump.href = 'https://pump.fun/coin/'+market.mint;
      pump.hidden = false;
    }
    if (market.status !== 'ready' || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(market.pair ?? '')) {
      if (!chartPair) byId('chart-status').textContent = 'Waiting for the official Pump.fun market to be indexed.';
      return;
    }
    for (const [field,id] of [['price','market-price'],['volume','market-volume'],['liquidity','market-liquidity']]) {
      byId(id).textContent = Number.isFinite(market[field]) ? usd.format(market[field]) : '—';
    }
    if (chartPair === market.pair) return;
    const frame = document.createElement('iframe');
    frame.title = 'CyberCity $CC price chart for its Pump.fun market';
    frame.src = 'https://dexscreener.com/solana/'+market.pair+'?embed=1&theme=dark&info=0';
    frame.loading = 'lazy';
    byId('chart-content').replaceChildren(frame);
    chartPair = market.pair;
  } catch {
    if (!chartPair) byId('chart-status').textContent = 'Market data temporarily unavailable.';
  }
}

refreshScanner();
refreshMarket();
setInterval(()=>{if(!document.hidden) refreshScanner();},30000);
setInterval(()=>{if(!document.hidden) refreshMarket();},60000);

function openWhitepaperChapter() {
  const chapter = document.getElementById(location.hash.slice(1));
  if (chapter instanceof HTMLDetailsElement && chapter.closest('#whitepaper')) {
    chapter.open = true;
    chapter.scrollIntoView();
  }
}
openWhitepaperChapter();
addEventListener('hashchange',openWhitepaperChapter);
