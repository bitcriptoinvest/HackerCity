import assert from 'node:assert/strict';
// Deterministic upper-bound projection, not a balance, prediction or solvency proof.
// Contract rates 5/8/12/20/30, multipliers 100/105/110/120/130, 24 slots.
// Premium + lab + tools + server maximum = 4550 bps; VIP 3000, Genesis 4800, community 1000.
const maxBps=4550n+3000n+4800n+1000n;
const base=30n*130n*10000n*24n;
const rate=base*(10000n+maxBps)/10000n;
assert.equal(maxBps,13350n);
assert.equal(rate,2185560000n);
const maxDaily=rate*24n;
assert.equal(maxDaily,52453440000n);
for(const hours of [8n,16n,24n])for(const players of [1n,10n,100n,1000n]){
 const gross=rate*hours*players;
 const harvest=gross-gross/50n;
 const payout=harvest-harvest/50n;
 assert.ok(payout<=gross);
 assert.ok(payout>0n);
}
console.log('Economic stress bounds verified: 12 activity/population cases, gross upper bound '+maxDaily/1000000n+' HC/player/day. Not a solvency proof.');
