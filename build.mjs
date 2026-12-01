import { build } from 'esbuild';
import { polyfillNode } from 'esbuild-plugin-polyfill-node';
import { mkdir, cp } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
for (const file of ['vehicles-3d.js','app.js','chain.js','chain-config.js']) execFileSync(process.execPath,['--check',file],{stdio:'inherit'});
await mkdir('dist/vendor',{recursive:true});
await build({
  stdin:{contents:"export { Randomness, getDefaultQueue } from '@switchboard-xyz/on-demand';",resolveDir:process.cwd(),sourcefile:'switchboard-entry.mjs'},
  outfile:'dist/vendor/switchboard.js',bundle:true,format:'esm',platform:'browser',target:'es2022',plugins:[polyfillNode()],logLevel:'info'
});
for (const file of ['index.html','vehicles-3d.js','app.js','chain.js','chain-config.js','style.css','assets']) await cp(file,'dist/'+file,{recursive:true});
