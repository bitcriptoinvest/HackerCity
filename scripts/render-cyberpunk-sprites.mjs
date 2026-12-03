import sharp from 'sharp';
import assert from 'node:assert/strict';
import { mkdir,readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
await mkdir('dist/assets/sprites',{recursive:true});
// Four approved full-body models, four source poses each. Keep existing 8-phase movement API.
const sequence=[0,1,2,3,0,1,2,3];
for(let skin=0;skin<4;skin++){
 const path='assets/sprites/cc-sprite-row'+skin+'.webp',row=await readFile(path),metadata=await sharp(row).metadata();
 assert.equal(metadata.width,112);assert.equal(metadata.height,56);assert.ok(metadata.hasAlpha);
 const hashes=new Set();
 for(let frame=0;frame<8;frame++){
  const out=await sharp(row).extract({left:28*sequence[frame],top:0,width:28,height:56}).png().toBuffer();
  const info=await sharp(out).metadata();assert.ok(info.hasAlpha);assert.equal(info.width,28);assert.equal(info.height,56);
  hashes.add(createHash('sha256').update(out).digest('hex'));
  await sharp(out).toFile('dist/assets/sprites/cc-walk'+skin+'-'+frame+'.png');
 }
 assert.equal(hashes.size,4);
}
console.log('CyberPunk sprites: 4 approved models, 16 distinct poses, 32 frame files verified.');
