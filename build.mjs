import { build } from 'esbuild';
import { polyfillNode } from 'esbuild-plugin-polyfill-node';
import { createHash } from 'node:crypto';
import { mkdir, cp, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
for (const file of ['vehicles-3d.js','app.js','chain.js','chain-config.js']) execFileSync(process.execPath,['--check',file],{stdio:'inherit'});
await mkdir('dist/vendor',{recursive:true});
await build({
  stdin:{contents:"export { Randomness, getDefaultQueue } from '@switchboard-xyz/on-demand';",resolveDir:process.cwd(),sourcefile:'switchboard-entry.mjs'},
  outfile:'dist/vendor/switchboard.js',bundle:true,format:'esm',platform:'browser',target:'es2022',plugins:[polyfillNode()],logLevel:'info'
});
for (const file of ['index.html','vehicles-3d.js','app.js','chain.js','chain-config.js','style.css','assets']) await cp(file,'dist/'+file,{recursive:true});

const chainSource = await readFile('chain.js');
const chainHash = createHash('sha256').update(chainSource).digest('hex').slice(0,16);
const chainFile = 'chain.' + chainHash + '.js';
const template = await readFile('index.html','utf8');
const html = template.replace(/src="chain\.js(?:\?v=\d+)?"/, 'src="' + chainFile + '"');
if (html === template) throw new Error('Missing chain.js entry in index.html');
await writeFile('dist/' + chainFile, chainSource);
await writeFile('dist/index.html', html);
