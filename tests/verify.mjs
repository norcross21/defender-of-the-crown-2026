import assert from 'node:assert/strict';
import { AMIGA } from '../src/data/amiga.js';
import {
  createNewGame, getPlayer, getOwnedTerritories, getMonthlyIncome,
  getValidConquestTargets, advanceMonth, checkCampaignEnd, UNIT_COSTS
} from '../src/state.js';

// 1. Verify authentic 1986 Amiga extracted dataset integrity
assert.equal(AMIGA.territories.length, 18, 'Must have exact 18 English/Welsh shires');
assert.equal(AMIGA.lords.length, 10, 'Must have exact 10 lords from Amiga HUNK_DATA');
assert.equal(AMIGA.territories[0].name, 'Cumbria');
assert.equal(AMIGA.territories[17].name, 'Sussex');
assert.ok(AMIGA.pcm.hooves.length > 1000, 'Authentic KaKlop.Data PCM missing');
assert.ok(AMIGA.pcm.clang.length > 400, 'Authentic Clang.Dat PCM missing');

// 2. Verify RLE map decode matches 240x200 and contains all 18 shires + Sherwood (253)
const bin = Buffer.from(AMIGA.mapRleB64, 'base64');
const grid = new Uint8Array(240 * 200);
let pos = 0;
for (let i = 0; i < bin.length; i += 2) {
  const v = bin[i], cnt = bin[i + 1];
  for (let k = 0; k < cnt && pos < grid.length; k++) grid[pos++] = v;
}
assert.equal(pos, 48000, 'RLE must decode to exact 48,000 pixels');
const seen = new Set(grid);
for (let id = 0; id < 18; id++) assert.ok(seen.has(id), `Shire ${id} missing from map mask`);
assert.ok(seen.has(253), 'Sherwood Forest canopy missing from map mask');

// 3. Verify all 4 Saxon hero starts, economics, conquest graph, AI turns, and victory detection
for (const heroId of [0, 1, 2, 3]) {
  const st = createNewGame(heroId, 1);
  const p = getPlayer(st);
  assert.equal(p.id, heroId);
  assert.equal(p.homeTerritory, 0);
  assert.equal(getOwnedTerritories(st, heroId).length, 1);
  assert.equal(getMonthlyIncome(st, heroId), 10);
  const targets = getValidConquestTargets(st);
  assert.ok(targets.includes(1) && targets.includes(3), 'Cumbria must border Yorkshire & Lancashire');

  // Simulate 6 monthly turns
  const startGold = p.gold;
  for (let m = 0; m < 6; m++) advanceMonth(st);
  assert.ok(p.gold > startGold, 'Monthly taxes must accumulate');
  assert.equal(st.turn, 7);

  // Eliminate all Normans -> must trigger Defender of the Crown victory!
  for (const id of st.activeLordIds) {
    if (st.lords[id].faction === 'norman') st.lords[id].alive = false;
  }
  const res = checkCampaignEnd(st);
  assert.equal(res.ended, true);
  assert.equal(res.victory, true);
}

console.log('PASSED ALL DEFENDER OF THE CROWN ENGINE & AMIGA DATA VERIFICATION TESTS!');
