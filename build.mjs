import { build } from 'esbuild';
import { polyfillNode } from 'esbuild-plugin-polyfill-node';
import { createHash } from 'node:crypto';
import { mkdir, cp, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
for (const file of ['vehicles-3d.js','cyberpunks.js','app.js','chain.js','chain-config.js','multiplayer.js','creator-deploy.js','creator-reserve.js','creators.js']) execFileSync(process.execPath,['--check',file],{stdio:'inherit'});
execFileSync(process.execPath,['tests/multiplayer-identity.mjs'],{stdio:'inherit'});
execFileSync(process.execPath,['tests/traffic-performance.mjs'],{stdio:'inherit'});
execFileSync(process.execPath,['tests/login-wallets.mjs'],{stdio:'inherit'});
execFileSync(process.execPath,['tests/idlehub.mjs'],{stdio:'inherit'});
execFileSync(process.execPath,['--test','tests/whitelist.cjs','tests/creators.cjs','tests/creator-video-review.cjs','tests/creator-settlement.cjs'],{stdio:'inherit'});
execFileSync(process.execPath,['tests/team-panel.mjs'],{stdio:'inherit'});
execFileSync(process.execPath,['tests/mining-collection.mjs'],{stdio:'inherit'});
execFileSync(process.execPath,['tests/genesis-progress.mjs'],{stdio:'inherit'});
execFileSync(process.execPath,['tests/economy-stress.mjs'],{stdio:'inherit'});
execFileSync(process.execPath,['tests/cyberpunk-catalog.mjs'],{stdio:'inherit'});
execFileSync(process.execPath,['--test','trading-engine/core.test.mjs'],{stdio:'inherit'});
await mkdir('dist/vendor',{recursive:true});
await build({
  stdin:{contents:"import { getWallets } from '@wallet-standard/app'; globalThis.CCWalletStandard=getWallets();",resolveDir:process.cwd(),sourcefile:'wallet-standard-entry.mjs'},
  outfile:'dist/vendor/wallet-standard.js',bundle:true,format:'iife',platform:'browser',target:'es2022',logLevel:'info'
});
await build({
  stdin:{contents:"export { Randomness, getDefaultQueue } from '@switchboard-xyz/on-demand';",resolveDir:process.cwd(),sourcefile:'switchboard-entry.mjs'},
  outfile:'dist/vendor/switchboard.js',bundle:true,format:'esm',platform:'browser',target:'es2022',plugins:[polyfillNode()],logLevel:'info'
});
await build({stdin:{contents:"export { PublicKey, VersionedTransaction, TransactionMessage, ComputeBudgetProgram, Connection } from '@solana/web3.js';",resolveDir:process.cwd(),sourcefile:'usdi-recovery-entry.mjs'},outfile:'dist/vendor/usdi-recovery.js',bundle:true,format:'esm',platform:'browser',target:'es2022',plugins:[polyfillNode()],logLevel:'info'});
for (const file of ['bridge-terminal.mjs','bridge.html','usdi-bridge.html','usdi-devnet-check.html','index.html','landing.html','whitelist.html','creators.html','creators.js','creator-reserve.js','creator-deploy.js','en.html','cybercity-en.css','cybercity-en.js','vehicles-3d.js','cyberpunks.js','app.js','chain.js','chain-config.js','style.css','assets','multiplayer.js']) await cp(file,'dist/'+file,{recursive:true});

execFileSync(process.execPath,['scripts/render-cyberpunk-sprites.mjs'],{stdio:'inherit'});
execFileSync(process.execPath,['scripts/render-premium-traffic.mjs'],{stdio:'inherit'});

execFileSync(process.execPath,['scripts/render-cybercity-map.mjs'],{stdio:'inherit'});

const chainSource = await readFile('chain.js');
const chainHash = createHash('sha256').update(chainSource).digest('hex').slice(0,16);
const chainFile = 'chain.' + chainHash + '.js';
const template = await readFile('index.html','utf8');
const hashedHtml = template.replace(/src="chain\.js(?:\?v=\d+)?"/, 'src="' + chainFile + '"');
if (hashedHtml === template) throw new Error('Missing chain.js entry in index.html');
const html = hashedHtml.replace(/<script src="app\.js(?:\?v=\d+)?"><\/script>/, tag=>'<script src="vendor/wallet-standard.js"></script>\n'+tag);
if (html === hashedHtml) throw new Error('Missing app.js entry for Wallet Standard');
await writeFile('dist/' + chainFile, chainSource);
await writeFile('dist/game.html', html);
// The public marketing site is the default entry. The play host rewrites to game.html.
// Browser fallback preserves the invite URL if the hosting router serves the static index first.
const landing = await readFile('landing.html','utf8');
const playFallback = '<script>if(location.hostname==="play.cyber-city.fun"||location.hostname.endsWith(".vercel.app"))location.replace("/game.html"+location.search+location.hash);</script>';
await writeFile('dist/index.html', landing.replace('<head>', '<head>'+playFallback));

const mpUrl=process.env.NEXT_PUBLIC_SUPABASE_URL||'';
const mpKey=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY||'';
if(mpUrl&&!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(mpUrl))throw new Error('Invalid multiplayer endpoint');
if(mpKey&&!/^sb_publishable_[A-Za-z0-9_-]+$/.test(mpKey))throw new Error('Invalid multiplayer publishable key');
await writeFile('dist/multiplayer-config.js','window.HC_MULTIPLAYER_CONFIG='+JSON.stringify({url:mpUrl,key:mpKey})+';');
