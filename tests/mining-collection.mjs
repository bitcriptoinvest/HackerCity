import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const rs=readFileSync(new URL('../contracts/programs/hc_store/src/lib.rs',import.meta.url),'utf8');
const js=readFileSync(new URL('../chain.js',import.meta.url),'utf8');
const collect=rs.split('pub fn collect_hc(')[1].split('// Permissionless funding')[0];
assert.match(collect,/p\.internal_hc\.checked_add\(p\.pending_hc-game_fee\(p\.pending_hc\)\)/);
assert.ok(collect.indexOf('token::transfer_checked')<collect.indexOf('p.internal_hc=0'));
assert.match(collect,/to:ctx\.accounts\.personal\.to_account_info\(\)/);
assert.match(rs,/seeds=\[b"personal", player\.key\(\)\.as_ref\(\)\]/);
assert.match(js,/data-chain="collect">COLETAR HC/);
assert.doesNotMatch(js,/data-chain="(?:harvest|claim)"/);
assert.match(js,/dexIx\(c,'collect_hc'/);
console.log('Mining collection wiring checks passed');

assert.match(js,/p\.hc>0n\?'<div class="stat"><small>HC antigo a recuperar/);
assert.ok(js.includes('5747e4df3ac541e946ef9fc30f3fd3823c5d7e0b73b748494b4505b8f5d8dcf9'));
assert.doesNotMatch(js,/throw Error\('Upgrade temporariamente bloqueado/);
