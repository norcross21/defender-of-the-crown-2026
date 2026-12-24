// Rules and scene tests. Scenes run headless: a stub canvas swallows drawing, the game logic is the real thing.
//   node tests/rules.mjs          checks only
//   node tests/rules.mjs --odds   also prints how often fights are won
import assert from 'node:assert/strict';

const noop = () => {};
const ctx = new Proxy({}, {
  get: (t, k) => k in t ? t[k] : /Gradient$/.test(String(k)) ? () => ({ addColorStop: noop })
    : k === 'getImageData' || k === 'createImageData' ? (a, b, w = a, h = b) => ({ data: new Uint8ClampedArray((w || 1) * (h || 1) * 4), width: w, height: h }) : noop,
  set: (t, k, v) => (t[k] = v, true)
});
const makeCanvas = () => ({
  width: 1280, height: 720, clientWidth: 1280, clientHeight: 720, style: {}, getContext: () => ctx,
  addEventListener: noop, removeEventListener: noop, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
  parentElement: { clientWidth: 1280, clientHeight: 720 }
});
globalThis.window = Object.assign(globalThis.window || {}, { addEventListener: noop, removeEventListener: noop, devicePixelRatio: 1 });
globalThis.document = { createElement: makeCanvas };
globalThis.Image = class { set src(v) { this.complete = false; } get naturalWidth() { return 0; } };
const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };

const S = await import('../src/state.js');
const { JoustGame } = await import('../src/joust.js');
const { SwordGame } = await import('../src/sword.js');
const { SiegeGame } = await import('../src/siege.js');
const { BattleGame } = await import('../src/battle.js');

const army = (soldiers, knights = 0, catapults = 0) => ({ soldiers, knights, catapults });
const men = a => [a.soldiers, a.knights, a.catapults];
const play = (g, think = noop, limit = 60 * 180) => {
  let out = null;
  g.onComplete = r => { out = r; };
  for (let i = 0; i < limit && !out; i++) { think(g, i); g.step(1 / 60); if (i % 30 === 0) { g.render(); assert.ok(g.getHud().banner !== undefined); } }
  assert.ok(out, `${g.constructor.name} never finished`);
  return out;
};
const fresh = () => {
  const st = S.createNewGame(0, 1), p = S.getPlayer(st), foe = st.activeLordIds.map(i => st.lords[i]).find(l => l.faction === 'norman');
  return { st, p, foe };
};

// ---- Invasions
{ // Village militia win: losses are written back and the invaders' survivors go home.
  const { st, foe } = fresh(), t = st.territories[1];
  t.owner = 0; t.garrison = army(12, 1);
  const home = foe.homeArmy.soldiers;
  assert.equal(S.resolveInvasion(st, { attackerId: foe.id, territoryId: 1 }, { won: true, playerArmy: army(7, 1), enemyArmy: army(3) }).lost, false);
  assert.deepEqual(men(t.garrison), [7, 1, 0]);
  assert.equal(foe.homeArmy.soldiers, home + 3);
  assert.equal(st.pendingAction, null);
}
{ // Shire lost with the campaign army camped there: the army retreats home instead of staying in enemy land.
  const { st, p, foe } = fresh(), t = st.territories[1];
  t.owner = 0; p.campaignArmy = { ...army(20, 2, 1), location: 1 };
  const before = p.homeArmy.soldiers;
  assert.equal(S.resolveInvasion(st, { attackerId: foe.id, territoryId: 1 }, { won: false, retreated: true, playerArmy: army(9, 1), enemyArmy: army(8) }).lost, true);
  assert.equal(t.owner, foe.id);
  assert.equal(p.homeArmy.soldiers, before + 9);
  assert.equal(S.getTotalArmy(p.campaignArmy), 0);
  assert.equal(p.campaignArmy.location, p.homeTerritory);
}
{ // Losing the home castle ends the campaign.
  const { st, p, foe } = fresh();
  S.resolveInvasion(st, { attackerId: foe.id, territoryId: p.homeTerritory }, { won: false, playerArmy: army(0), enemyArmy: army(8) });
  assert.equal(S.checkCampaignEnd(st).ended, true);
}
{ // Long campaigns stay sane, and an attack in progress survives a reload.
  let sawPending = false, sawInvite = false;
  for (let n = 0; n < 40; n++) {
    const { st } = fresh();
    for (let m = 0; m < 40; m++) {
      const r = S.advanceMonth(st);
      for (const l of Object.values(st.lords)) for (const a of [l.homeArmy, l.campaignArmy]) for (const v of men(a)) assert.ok(v >= 0 && Number.isInteger(v), `${l.name} has ${v} troops`);
      for (const t of st.territories) for (const v of men(t.garrison)) assert.ok(v >= 0 && Number.isInteger(v));
      if (st.pendingAction?.type === 'tournament') {
        sawInvite = true;
        S.saveGame(st);
        assert.equal(S.loadGame().pendingAction.hostId, r.tournamentInvite);
        assert.ok(st.lastTournamentTurn < st.turn, 'an invitation nobody has taken up is not a tournament');
      } else if (st.pendingAction) {
        sawPending = true;
        S.saveGame(st);
        assert.deepEqual(S.loadGame().pendingAction, st.pendingAction);
        S.resolveInvasion(st, st.pendingAction, { won: true, playerArmy: S.getGarrisonForTerritory(st, st.pendingAction.territoryId), enemyArmy: army(0) });
      }
    }
  }
  assert.ok(sawPending, 'the player was never attacked in 1600 months');
  assert.ok(sawInvite, 'the player was never invited to a tournament');
}
{ // An army camped in a shire fights beside its militia, and neither gains nor loses a man by the counting.
  const { st, p } = fresh(), t = st.territories[1];
  t.owner = 0; t.garrison = army(12, 2); p.campaignArmy = { ...army(3, 0, 1), location: 1 };
  assert.deepEqual(men(S.getGarrisonForTerritory(st, 1)), [15, 2, 1]);
  for (let s = 0; s <= 15; s++) for (let k = 0; k <= 2; k++) for (let c = 0; c <= 1; c++) {
    t.garrison = army(12, 2); p.campaignArmy = { ...army(3, 0, 1), location: 1 };
    S.setGarrisonForTerritory(st, 1, army(s, k, c));
    assert.deepEqual(men(S.addArmies(t.garrison, p.campaignArmy)), [s, k, c]);
    assert.ok(t.garrison.soldiers <= 12 && p.campaignArmy.soldiers <= 3 && p.campaignArmy.knights === 0);
    assert.equal(p.campaignArmy.location, S.getTotalArmy(p.campaignArmy) ? 1 : p.homeTerritory);
  }
}
{ // Saves from the live version load.
  const { st } = fresh(), old = JSON.parse(JSON.stringify(st));
  old.version = 1; delete old.pendingAction;
  old.territories.forEach(t => { t.garrison = { soldiers: t.vassals * 2 + 4, knights: 0, catapults: 0 }; }); // what version 1 wrote
  store.set('dotc_2026_save_v1', JSON.stringify(old));
  const got = S.loadGame();
  assert.equal(got.version, 2);
  assert.ok(got.territories.filter(t => t.castle && t.homeCastleOf === null).every(t => t.garrison.knights > 0), 'castles in old saves must keep their knights');
}

{ // A shire wagered away with the campaign army in it: the army goes home. One that is still yours keeps it.
  const { st, p, foe } = fresh();
  st.territories[1].owner = 0; p.campaignArmy = { ...army(20, 2, 1), location: 1 };
  assert.equal(S.recallStrandedArmy(st), false);
  assert.equal(p.campaignArmy.location, 1);
  const before = men(p.homeArmy);
  st.territories[1].owner = foe.id;
  assert.equal(S.recallStrandedArmy(st), true);
  assert.deepEqual(men(p.homeArmy), [before[0] + 20, before[1] + 2, before[2] + 1]);
  assert.deepEqual([S.getTotalArmy(p.campaignArmy), p.campaignArmy.location], [0, p.homeTerritory]);
}
{ // Borders run both ways, in new games and in old saves.
  const { st } = fresh();
  const oneWay = s => s.territories.flatMap(t => t.neighbors.filter(n => !s.territories[n].neighbors.includes(t.id)).map(n => `${t.name} > ${s.territories[n].name}`));
  assert.deepEqual(oneWay(st), []);
  st.territories[6].neighbors.push(4);
  S.saveGame(st);
  assert.deepEqual(oneWay(S.loadGame()), []);
}

// ---- Marching
{ // The men who march and the men who stay add up, and the guard is what you were shown.
  const { st, p } = fresh();
  p.homeArmy = army(30, 3, 1); p.campaignArmy = { ...army(10, 1), location: p.homeTerritory };
  const go = S.strikeForce(st), stay = S.homeGuard(st);
  assert.deepEqual([go.soldiers + stay.soldiers, go.knights + stay.knights, go.catapults + stay.catapults], [40, 4, 1]);
  assert.ok(stay.soldiers >= 4, 'somebody must keep the gate');
  S.commitMuster(st);
  assert.deepEqual([men(p.campaignArmy), men(p.homeArmy)], [men(go), men(stay)]);
  p.guard = army(999, 999, 999);
  assert.equal(S.getTotalArmy(S.strikeForce(st)), 0, 'told to stay, they stay');
}
{ // Every shire on your border can be reached. The advice grows bolder with your army, and a promise to yield is kept.
  const { st, p } = fresh();
  const near = st.territories[p.homeTerritory].neighbors, open = near.find(n => st.territories[n].owner === null && !st.territories[n].castle);
  for (const n of near) assert.ok(S.getValidConquestTargets(st).includes(n));
  let last = -1;
  for (const n of [5, 12, 25, 60]) { p.homeArmy = army(n + 4); const o = S.outlook(st, open); assert.ok(o.ratio > last); last = o.ratio; assert.equal(o.yields, n >= o.need); }
  assert.equal(S.outlook(st, open).tone, 'good');
}
{ // "Raise N more soldiers and they will yield": buying exactly N is enough, one fewer is not, whoever guards the castle.
  for (const guard of [null, army(10, 0, 0)]) for (const norman of [false, true]) for (const have of [4, 9, 14, 21]) {
    const { st, p, foe } = fresh(), near = st.territories[p.homeTerritory].neighbors, open = near.find(n => st.territories[n].owner === null && !st.territories[n].castle);
    if (norman) st.territories[near.find(n => n !== open)].owner = foe.id;
    p.guard = guard; p.homeArmy = army(have); st.territories[open].garrison = army(18);
    const { short, yields } = S.outlook(st, open);
    assert.ok(short > 0 && !yields);
    S.recruit(st, 'soldiers', short - 1); assert.equal(S.outlook(st, open).yields, false);
    S.recruit(st, 'soldiers', 1); assert.equal(S.outlook(st, open).yields, true);
  }
}
{ // A catapult bought to march does march, even if the last one was on guard when it was lost.
  const { st, p } = fresh();
  p.guard = army(4, 1, 1); p.homeArmy = army(20);
  S.recruit(st, 'catapults', 1); S.recruit(st, 'knights', 1);
  assert.deepEqual(men(S.strikeForce(st)), [16, 1, 1]);
}
{ // Greek fire that takes the last of the wall brings it down, as a boulder would.
  const g = new SiegeGame(makeCanvas(), { playerLord: fresh().p, castleName: 'X', defenderName: 'Y', playerArmy: army(20, 0, 1), garrison: army(20, 2), wallIntegrity: 8 });
  g._resolveImpact({ ammo: 'fire', hitCastle: true, short: false, destX: 0.4, destY: 0.5 });
  assert.equal(g.wallHp, 0); assert.ok(g.fallen);
}
{ // A tap lands on the part of the man you see, however close the camera has drawn in.
  const { p, foe } = fresh(), g = new SwordGame(makeCanvas(), { playerLord: p, targetLord: foe, castleName: 'X' });
  for (let i = 0; i < 90; i++) g.step(1 / 60);
  const c = g.cine, z = c.zoom + c.punch, back = c.at({ x: 300, y: 200 }), mid = c.at({ x: 640, y: 360 });
  assert.ok(z > 1 && Math.abs((back.x - mid.x) * z + 340) < 1e-6 && Math.abs((back.y - mid.y) * z + 160) < 1e-6);
}
{ // Striking his horse: the first time costs one poor shire, the second all but your home, and the lists are closed to you for a while.
  const { st, p } = fresh(), mine = st.territories.filter(t => t.owner === null && !t.castle).slice(0, 3);
  for (const t of mine) t.owner = st.heroId;
  const a = S.disgrace(st);
  assert.deepEqual([a.again, a.lost.length, S.banished(st)], [false, 1, false]);
  assert.equal(a.lost[0].income, Math.min(...mine.map(t => t.income)));
  const b = S.disgrace(st);
  assert.deepEqual([b.again, b.lost.length, S.banished(st)], [true, 2, true]);
  assert.equal(st.territories[p.homeTerritory].owner, st.heroId);
  st.turn += 6; assert.equal(S.banished(st), false);
}

// ---- Joust
const W = 1280, H = 720;
const lord = (jousting, swordplay = 6, leadership = 7) => ({ name: 'Test Lord', short: 'Lord', color: '#2b5ca8', jousting, swordplay, leadership });
const joust = (mine, theirs, aimAt, wobble = 0) => play(new JoustGame(makeCanvas(), { playerLord: lord(mine), opponent: lord(theirs), stakes: 'fame', artMode: 'hd' }), g => {
  if (g.phase === 'ready') { g.startCharge(); g.wob = [Math.random() - 0.5, Math.random() - 0.5]; }
  if (g.phase === 'charging') {
    const p = g._onScreen(g._knight()[aimAt === 'horse' ? 'chest' : 'boss']);
    const miss = aimAt === 'sky' ? -300 : 0;
    g.targetAimX = (p.x + (g.wob[0] * wobble * 2) - W / 2) / (W * 0.34);
    g.targetAimY = (p.y + miss + (g.wob[1] * wobble * 2) - H / 2) / (H * 0.34);
  }
});
assert.equal(joust(7, 7, 'boss').won, true, 'a lance on the boss must win');
assert.equal(joust(7, 7, 'horse').result, 'disgraced', 'hitting the horse must disgrace you');
{
  const seen = new Set();
  for (let i = 0; i < 60; i++) { const r = joust(4, 4, 'sky'); seen.add(r.result); assert.ok(!(r.won && r.result !== 'win')); }
  assert.ok(!seen.has('win'), 'missing every pass must never win');
}

for (const artMode of ['hd', 'amiga']) {
  // He rides the far side of the barrier, to your left, all the way in. Your lance starts on the edge of his shield, never on his horse.
  const g = new JoustGame(makeCanvas(), { playerLord: lord(7), opponent: lord(7), stakes: 'fame', artMode });
  g.startCharge();
  while (g.phase === 'charging') { const k = g._knight(); assert.ok(k.x < W / 2 + 1 && Math.abs((g._onScreen(k.boss).x - W / 2) / (W * 0.34)) < 0.9, 'his shield must be within reach'); g.step(1 / 60); }
  for (let i = 0; i < 40; i++) {
    const r = play(new JoustGame(makeCanvas(), { playerLord: lord(5), opponent: lord(5), stakes: 'fame', artMode }), q => { if (q.phase === 'ready') q.startCharge(); });
    assert.notEqual(r.result, 'disgraced', 'holding still must not strike the horse');
  }
}

// ---- Siege: the green zone tells the truth at every angle and wind
for (let i = 0; i < 400; i++) {
  const g = new SiegeGame(makeCanvas(), { castleName: 'X', playerLord: lord(7), playerArmy: army(30, 4, 1), garrison: army(20, 3), wallIntegrity: 100, artMode: 'hd' });
  g.angle = 25 + Math.random() * 40; g.wind = Math.random() * 16 - 8;
  const z = g.greenZone(), v = Math.random();
  g.beginCharge(); g.power = v; g.releaseShot();
  if (z.hi < 1 && z.lo > 0) assert.equal(g.projectile.hitCastle, v >= z.lo && v <= z.hi, `angle ${g.angle} wind ${g.wind} power ${v} zone ${z.lo}-${z.hi}`);
}

// ---- Battle: walls help whoever is standing on them
const battle = (p, e, opts = {}, tactic = 'stand') => {
  const g = new BattleGame(makeCanvas(), { territoryName: 'X', playerLord: lord(7), enemyName: 'Y', enemyLeadership: 7, playerArmy: p, enemyArmy: e, artMode: 'hd', ...opts });
  return play(g, (q, i) => { if (i === 5 && tactic !== 'stand') q.setTactic(tactic); });
};
const rate = (n, f) => { let k = 0; for (let i = 0; i < n; i++) if (f().won) k++; return k / n; };
const even = () => [army(20, 3), army(20, 3)];
const field = rate(150, () => battle(...even())), held = rate(150, () => battle(...even(), { mode: 'defend', wall: 100 })), storm = rate(150, () => battle(...even(), { mode: 'storm', wall: 100 }));
assert.ok(held > field && field > storm, `walls: defending ${held}, field ${field}, storming ${storm}`);
{
  const r = battle(army(20, 2), army(20, 2), {}, 'retreat');
  assert.ok(r.retreated && !r.won && r.playerArmy.soldiers > 0);
}

{ // Nothing happens until the first order, and the men on the field are always the men in the army.
  const g = new BattleGame(makeCanvas(), { territoryName: 'X', playerLord: lord(7), enemyName: 'Y', playerArmy: army(30, 4), enemyArmy: army(12, 1), artMode: 'hd', waits: true });
  for (let i = 0; i < 1200; i++) g.step(1 / 60);
  g.rally();
  assert.deepEqual([men(g.pArmy), men(g.eArmy), g.rallies], [[30, 4, 0], [12, 1, 0], 2]);
  const shown = (h, kind) => h.units.filter(u => u.alive && u.kind === kind).length;
  assert.ok(shown(g.hosts.p, 'foot') > shown(g.hosts.e, 'foot') && shown(g.hosts.p, 'foot') > 90, 'the larger army must look it');
  g.setTactic('stand');
  while (!g.finished) {
    g.step(1 / 60);
    if (!g.finished) for (const [h, a] of [[g.hosts.p, g.pArmy], [g.hosts.e, g.eArmy]]) {
      assert.equal(shown(h, 'foot') > 0, a.soldiers > 0); assert.equal(shown(h, 'horse') > 0, a.knights > 0);
      for (const u of h.units) if (u.row >= 0 && u.alive) assert.ok(u.rank >= 0);
    }
  }
}

{ // Outflanking ends with the last knight, and cannot be ordered without one.
  const g = new BattleGame(makeCanvas(), { territoryName: 'X', playerLord: lord(7), enemyName: 'Y', playerArmy: army(60, 1), enemyArmy: army(60), artMode: 'hd' });
  g.setTactic('outflank'); assert.equal(g.tactic, 'outflank');
  g.pArmy.knights = 0; g._clashRound(); assert.equal(g.tactic, 'stand');
  g.setTactic('outflank'); assert.equal(g.tactic, 'stand');
}

{ // 1986 mode: a frame comes out in at most 32 colours, and pixels already in one of them are not touched.
  const { AmigaInks, SIEGE_INKS, FIELD_INKS } = await import('../src/stage.js');
  for (const set of [SIEGE_INKS, FIELD_INKS]) {
    const inks = new AmigaInks(set, ['#2b5ca8', '#9c2424'], 1.3), d = new Uint8ClampedArray(320 * 200 * 4).map((_, i) => (i % 4 === 3 ? 255 : (i * 7919) % 256));
    const kept = set[5]; d.set([...kept, 255], 400);
    inks.apply({ getImageData: () => ({ data: d }), putImageData() {} });
    const seen = new Set(); for (let i = 0; i < d.length; i += 4) seen.add(`${d[i]},${d[i + 1]},${d[i + 2]}`);
    assert.ok(inks.inks.length <= 32 && seen.size <= 32, `${seen.size} colours`);
    assert.deepEqual([...d.slice(400, 403)], kept);
    assert.ok(inks.inks.flat().every(v => v % 17 === 0), 'an Amiga channel has 16 steps');
  }
}

{ // What a scene says would happen if you left is what happens, asking changes nothing, and a decided fight stays decided.
  const scenes = () => [
    new JoustGame(makeCanvas(), { playerLord: lord(7), opponent: lord(7), stakes: 'fame', artMode: 'hd' }),
    new SwordGame(makeCanvas(), { playerLord: lord(7), targetLord: lord(7), castleName: 'X', artMode: 'hd' }),
    new SiegeGame(makeCanvas(), { castleName: 'X', playerLord: lord(7), playerArmy: army(30, 4, 1), garrison: army(20, 3), wallIntegrity: 80, artMode: 'hd' }),
    new BattleGame(makeCanvas(), { territoryName: 'X', playerLord: lord(7), enemyName: 'Y', playerArmy: army(20, 3), enemyArmy: army(20, 3), artMode: 'hd' })
  ];
  for (const g of scenes()) {
    const said = JSON.stringify(g.ifLeft());
    assert.equal(JSON.stringify(g.ifLeft()), said, `${g.constructor.name}: asking changed the answer`);
    assert.ok(!g.ifLeft().won, `${g.constructor.name}: leaving won`);
    let r = null; g.onComplete = x => { r = x; }; g.forfeit();
    for (let i = 0; i < 400 && !r; i++) g.step(1 / 60);
    assert.equal(JSON.stringify(r), said, `${g.constructor.name}: leaving is not what it said`);
  }
  const b = scenes()[3];
  for (let i = 0; i < 1e4 && !b.outcome; i++) b.step(1 / 60);
  assert.equal(b.ifLeft(), b.outcome);
  const mid = scenes()[3];
  for (let i = 0; i < 1e4 && mid.pArmy.soldiers > 14 && !mid.outcome; i++) mid.step(1 / 60);
  assert.ok(mid.ifLeft().playerArmy.soldiers <= mid.pArmy.soldiers, 'men already lost must stay lost');
}

// ---- Every scene can be walked out of, and says you lost
for (const g of [
  new JoustGame(makeCanvas(), { playerLord: lord(7), opponent: lord(7), stakes: 'fame', artMode: 'hd' }),
  new SwordGame(makeCanvas(), { playerLord: lord(7), targetLord: lord(7), castleName: 'X', artMode: 'hd' }),
  new SiegeGame(makeCanvas(), { castleName: 'X', playerLord: lord(7), playerArmy: army(30, 4, 1), garrison: army(20, 3), wallIntegrity: 100, artMode: 'hd' }),
  new BattleGame(makeCanvas(), { territoryName: 'X', playerLord: lord(7), enemyName: 'Y', playerArmy: army(20), enemyArmy: army(20), artMode: 'hd' })
]) {
  let r = null; g.onComplete = x => { r = x; };
  g.step(1 / 60); g.forfeit();
  for (let i = 0; i < 400 && !r; i++) g.step(1 / 60);
  assert.ok(r, `${g.constructor.name}: forfeit does nothing`);
  assert.ok(!r.won && r.outcome !== 'stormed', `${g.constructor.name}: forfeit won`);
}

// ---- Swords: a parry held down is not a shield
const sword = (skill, think) => play(new SwordGame(makeCanvas(), { playerLord: { ...lord(7), swordplay: skill }, targetLord: lord(7, 7), castleName: 'X', artMode: 'hd' }), think);
// mash: strike at every chance. Otherwise parry the raised blade this often, and strike when he reels.
// seen: how often he notices which side is open.
const fighter = (react, mash = false, seen = 0.7) => () => {
  let was = '', decide = false, wait = 0;
  return g => {
    const e = g.enemy;
    g.keys.ArrowRight = e.x - g.player.x > 0.32;
    if (mash) return g.doStrike();
    if (e.state === 'windup' && was !== 'windup') { decide = Math.random() < react; wait = 15; }
    was = e.state;
    if (e.state === 'windup' && decide && --wait <= 0) g.doParry();
    else if (e.stunned > 0) g.doStrike();
    else if (e.state === 'idle' && Math.random() < 0.02) g.doStrike(Math.random() < seen ? g.cue() : undefined);
  };
};
assert.ok(rate(60, () => sword(6, g => { g.doParry(); if (g.t > 90) g.forfeit(); })) === 0, 'parrying alone won a raid');

// ---- Fairness: an even fight is a gamble, and parrying beats mashing
assert.ok(field > 0.5 && field < 0.93, `even field battle won ${field}`);
assert.ok(rate(100, () => sword(4, fighter(0.9)())) > rate(100, () => sword(4, fighter(0, true)())) + 0.2, 'mashing works as well as parrying');

if (process.argv.includes('--odds')) {
  const pct = v => `${Math.round(v * 100)}%`;
  console.log('field, equal armies      ', pct(field), ' | defending walls', pct(held), ' | storming walls', pct(storm));
  for (const t of ['stand', 'ferocious', 'outflank']) console.log(`field, equal, ${t.padEnd(10)}`, pct(rate(150, () => battle(...even(), {}, t))));
  for (const w of [20, 50, 90, 140]) console.log(`joust aim error ±${w}px`.padEnd(25), [4, 7, 9].map(s => `skill ${s} ${pct(rate(120, () => joust(s, 7, 'boss', w)))}`).join('  '));
  for (const [n, f] of [['mashing strike', fighter(0, true)], ['parries 40%', fighter(0.4)], ['parries 65%', fighter(0.65)], ['parries 90%', fighter(0.9)]])
    console.log(`raid, ${n}`.padEnd(25), [4, 7, 9].map(s => `skill ${s} ${pct(rate(120, () => sword(s, f())))}`).join('  '));
  for (const k of [0.6, 0.8, 1.25, 1.6]) console.log(`field, your army ×${k}`.padEnd(25), ['stand', 'ferocious', 'outflank'].map(t => `${t} ${pct(rate(200, () => battle(army(Math.round(20 * k), Math.round(3 * k)), army(20, 3), {}, t)))}`).join('  '));
}
console.log('PASSED RULES AND SCENE TESTS');
