import { AMIGA } from './data/amiga.js';

export const MONTHS = [
  'January','February','March','April','May','June',
  'July','August','September','October','November','December'
];

export const UNIT_COSTS = {
  soldiers: 1,
  knights: 8,
  catapults: 15,
  castle: 20,
  tournament: 5
};

export const TOURNAMENT_PURSE = 14;

// Striking a horse: the first time costs one shire, after that all your outer shires and a season's banishment.
export function disgrace(state) {
  const outer = getOwnedTerritories(state, state.heroId).filter(t => t.homeCastleOf !== state.heroId).sort((a, b) => a.income - b.income);
  const again = !!state.fouls, lost = again ? outer : outer.slice(0, 1);
  state.fouls = (state.fouls || 0) + 1;
  for (const t of lost) t.owner = null;
  if (again) state.banishedUntil = state.turn + 6;
  return { again, lost, recalled: recallStrandedArmy(state) };
}
export const banished = state => state.turn < (state.banishedUntil || 0);

// Peacetime strength of a shire's own levy (home castles are held by the lord's home army instead).
export const baseGarrison = t => ({ soldiers: t.vassals * 2, knights: t.castle ? 2 : 0, catapults: 0 });

export const SKILL_LABEL = v => v >= 9 ? 'Strong' : v >= 7 ? 'Good' : v >= 4 ? 'Average' : 'Weak';

export const HERALDRY = {
  0: { color: '#2b5ca8', light: '#6696e3', border: '#f4d176', banner: 'Royal Azure & Gold', motto: 'Honour Above All', portrait: 'hero_wilfred.jpg', short: 'Wilfred' },
  1: { color: '#1f7a5c', light: '#4ec19a', border: '#f2d98c', banner: 'Emerald & Silver', motto: 'Steel Never Yields', portrait: 'hero_geoffrey.jpg', short: 'Geoffrey' },
  2: { color: '#8f5f1e', light: '#d7a147', border: '#fae5a6', banner: 'Saxon Ochre & Gold', motto: 'Hold Fast the Shire', portrait: 'hero_cedric.jpg', short: 'Cedric' },
  3: { color: '#2e6f8c', light: '#5fb4d9', border: '#f5dc99', banner: 'North Sea Teal', motto: 'Fury in the Lists', portrait: 'hero_wolfric.jpg', short: 'Wolfric' },
  4: { color: '#28612b', light: '#55a658', border: '#e3cc7b', banner: 'Lincoln Green', motto: 'For King Richard', portrait: 'sherwood.jpg', short: 'Robin' },
  5: { color: '#9c2424', light: '#de5b5b', border: '#f4c76b', banner: 'Templar Crimson', motto: 'Iron & Blood', short: 'Bois-Guilbert' },
  6: { color: '#6b2c78', light: '#b366c4', border: '#e8c474', banner: 'Norman Violet', motto: 'By Crown and Sword', short: 'Malvoisin' },
  7: { color: '#a84819', light: '#e8824c', border: '#f3cf7a', banner: 'Torquilstone Flame', motto: 'None Shall Stand', short: 'Front-de-Boeuf' },
  8: { color: '#474c5c', light: '#81899e', border: '#d9c598', banner: 'Iron Slate', motto: 'Mercy to None', short: 'Edmund' },
  9: { color: '#7a1f3d', light: '#c45276', border: '#f0ce82', banner: 'Claret Falcon', motto: 'Strike from Above', short: 'Falconbridge' }
};

export const CAPTIVE_LADIES = [
  { id: 'rebecca', name: 'Lady Rebecca of York', bonusGold: 22, quote: '“My lord, you braved Norman steel in the dead of night. My house and loyalty are yours forever.”' },
  { id: 'rowena', name: 'Lady Rowena of Rotherwood', bonusGold: 26, quote: '“England cries out for a true Saxon champion. Take my father’s war chest and unite the realm.”' },
  { id: 'katherine', name: 'Lady Katherine of Warwick', bonusGold: 30, quote: '“The Norman barons tremble at your name. Tonight we celebrate—tomorrow we reclaim the throne.”' }
];

const SAVE_KEY = 'dotc_2026_save_v1';

// The disk lists Nottingham as a neighbour of Glamorgan, but not the other way round, and they are half of England
// apart. A border counts only when both sides agree on it.
const bordersOf = t => t.neighbors.filter(n => AMIGA.territories[n].neighbors.includes(t.id));

export function createNewGame(heroId = 0, difficulty = 1) {
  // Exact 18 territories from 1986 Amiga Defender HUNK_DATA
  const territories = AMIGA.territories.map(t => ({
    ...t,
    neighbors: bordersOf(t),
    owner: null, // lord id or null (unclaimed)
    castle: false,
    homeCastleOf: null,
    garrison: { soldiers: t.vassals * 2 + 4, knights: 0, catapults: 0 },
    wallIntegrity: 100
  }));

  // 3 Saxon Lords (Player + 2 fellow Saxons) vs 3 Norman Barons (exact 6 castles visible on Amiga gmap.scene!)
  const otherSaxons = [0, 1, 2, 3].filter(id => id !== heroId).slice(0, 2);
  const activeLordIds = [heroId, otherSaxons[0], otherSaxons[1], 5, 6, 7];
  const homeShires = {
    [heroId]: 0,           // Cumbria (NW Saxon stronghold)
    [otherSaxons[0]]: 7,   // Clwyd (Welsh Marches)
    [otherSaxons[1]]: 4,   // Nottingham (edge of Sherwood Forest)
    5: 10,                 // Brian de Bois-Guilbert -> Norfolk
    6: 12,                 // Philip Malvoisin -> Buckingham
    7: 14                  // Reginald Front-de-Boeuf -> Cornwall
  };

  const diffMult = difficulty === 0 ? 0.8 : difficulty === 2 ? 1.25 : 1.0;
  const lords = {};

  for (const id of activeLordIds) {
    const raw = AMIGA.lords[id];
    const isNorm = raw.faction === 'norman';
    const home = homeShires[id];
    lords[id] = {
      ...raw,
      ...HERALDRY[id],
      alive: true,
      homeTerritory: home,
      gold: isNorm ? Math.round(34 * diffMult) : id === heroId ? 28 : 24,
      fame: id === heroId ? 10 : 12,
      homeArmy: {
        soldiers: isNorm ? Math.round(24 * diffMult) : id === heroId ? 22 : 20,
        knights: isNorm ? Math.round(4 * diffMult) : id === heroId ? 3 : 2,
        catapults: isNorm ? 1 : id === heroId ? 1 : 0
      },
      campaignArmy: {
        soldiers: 0,
        knights: 0,
        catapults: 0,
        location: home
      },
      captiveLady: null
    };
    territories[home].owner = id;
    territories[home].castle = true;
    territories[home].homeCastleOf = id;
    territories[home].garrison = { soldiers: 0, knights: 0, catapults: 0 };
  }

  // Assign an initial captive Saxon lady inside Philip Malvoisin's castle (Buckingham) for authentic early raid intrigue!
  lords[6].captiveLady = CAPTIVE_LADIES[0].id;

  return {
    version: 2,
    heroId,
    difficulty, // 0=Squire, 1=Knight, 2=Lord of the Realm
    year: 1149,
    month: 2, // March 1149
    turn: 1,
    activeLordIds,
    lords,
    territories,
    robinFavors: 3,
    robinRaidBoost: false,
    robinBattleBoost: false,
    lastTournamentTurn: -5,
    rescuedLadies: [],
    chronicle: [
      'March 1149 — King Richard has been assassinated and the Crown stolen. Norman barons carve up England while the Saxon lords rally to reclaim the throne.'
    ],
    stats: {
      battlesWon: 0,
      siegesWon: 0,
      joustsWon: 0,
      raidsWon: 0,
      goldPlundered: 0,
      ladiesRescued: 0
    },
    pendingAction: null,
    selectedTerritory: homeShires[heroId],
    artMode: 'hd' // 'hd' (2026) | 'amiga' (1986)
  };
}

export function getPlayer(state) {
  return state.lords[state.heroId];
}

export function getOwnedTerritories(state, lordId) {
  return state.territories.filter(t => t.owner === lordId);
}

export function getMonthlyIncome(state, lordId) {
  const owned = getOwnedTerritories(state, lordId);
  return owned.reduce((sum, t) => sum + t.income, 0);
}

export function getTotalArmy(army) {
  return (army.soldiers || 0) + (army.knights || 0) + (army.catapults || 0);
}

// Fighting strength. The battle itself and the advice given on the map use this same sum, so they never disagree.
export function armyPower(a, leadership = 6, wall = 0) {
  const raw = (a.soldiers || 0) + (a.knights || 0) * 7.2 + (a.catapults || 0) * 9.5;
  return raw * (0.82 + leadership * 0.055) * (1 + wall * 0.005);
}

// Your men are one army: some stay to guard the home castle and the rest march when you say so, wherever they are now.
export function homeGuard(state) {
  const p = getPlayer(state), all = addArmies(p.homeArmy, p.campaignArmy);
  const near = state.territories[p.homeTerritory].neighbors.some(n => state.lords[state.territories[n].owner]?.faction === 'norman');
  const want = p.guard || { soldiers: near ? Math.max(4, Math.ceil(all.soldiers / 4)) : 4, knights: 0, catapults: 0 };
  const keep = u => Math.max(0, Math.min(all[u], want[u]));
  return { soldiers: keep('soldiers'), knights: keep('knights'), catapults: keep('catapults') };
}

// A knight or catapult newly raised is free to march. The guard you once ordered is not topped up from it after a defeat.
export function recruit(state, unit, qty) {
  const p = getPlayer(state);
  if (p.guard && unit !== 'soldiers') p.guard = { ...p.guard, [unit]: homeGuard(state)[unit] };
  p.homeArmy[unit] += qty;
}

export function strikeForce(state) {
  const p = getPlayer(state), all = addArmies(p.homeArmy, p.campaignArmy), g = homeGuard(state);
  return { soldiers: all.soldiers - g.soldiers, knights: all.knights - g.knights, catapults: all.catapults - g.catapults };
}

export function commitMuster(state) {
  const p = getPlayer(state), force = strikeForce(state), guard = homeGuard(state);
  p.campaignArmy = { ...force, location: p.campaignArmy.location };
  p.homeArmy = guard;
}

// The likely result of a battle between two armies, each with its leader and any walls it stands behind.
const ODDS = [[1.12, 'You should win', 'good'], [0.92, 'Evenly matched', 'even'], [0.72, 'Against the odds', 'poor'], [0, 'Near hopeless', 'bad']];
export function chances(mine, lead, wall, theirs, foeLead, foeWall, robin) {
  const ratio = (armyPower(mine, lead + (robin ? 2.5 : 0), wall) + 6) / (armyPower(theirs, foeLead, foeWall) + 6) * (robin ? 1.4 : 1);
  const [, word, tone] = ODDS.find(o => ratio >= o[0]);
  return { ratio, word, tone };
}

// How marching on a shire is likely to go, for the men you would send.
export function outlook(state, terrId) {
  const p = getPlayer(state), t = state.territories[terrId], force = strikeForce(state), foe = getGarrisonForTerritory(state, terrId);
  const robin = state.robinBattleBoost, foeLead = t.owner === null ? 4 : state.lords[t.owner].leadership;
  const against = wall => chances(force, p.leadership, 0, foe, foeLead, wall, robin);
  const need = Math.ceil(foe.soldiers * 1.5), free = t.owner === null && !t.castle;
  // How many soldiers to buy before enough can march: some of every levy stay behind on guard.
  let short = Math.max(0, need - getTotalArmy(force));
  const marching = n => getTotalArmy(strikeForce({ ...state, lords: { ...state.lords, [state.heroId]: { ...p, homeArmy: { ...p.homeArmy, soldiers: p.homeArmy.soldiers + n } } } }));
  while (short && short < 400 && marching(short) < need) short++;
  return {
    force, foe, need, free, short, reach: getValidConquestTargets(state).includes(terrId),
    yields: free && getTotalArmy(force) >= need,
    ...against(0), walled: t.castle ? against(t.wallIntegrity) : null
  };
}

export function getGarrisonForTerritory(state, terrId) {
  const t = state.territories[terrId];
  if (t.owner === null) return { ...t.garrison };
  const lord = state.lords[t.owner];
  const camped = lord.campaignArmy.location === terrId && getTotalArmy(lord.campaignArmy) > 0;
  if (t.homeCastleOf === t.owner) {
    // Troops mustered but not yet marched still stand on the castle walls.
    return camped ? addArmies(lord.homeArmy, lord.campaignArmy) : { ...lord.homeArmy };
  }
  // The shire's own men fight beside an army camped there.
  return camped ? addArmies(t.garrison, lord.campaignArmy) : { ...t.garrison };
}

export function addArmies(a, b) {
  return { soldiers: a.soldiers + b.soldiers, knights: a.knights + b.knights, catapults: a.catapults + b.catapults };
}

const emptyArmy = location => ({ soldiers: 0, knights: 0, catapults: 0, location });

// Write surviving defenders back to wherever they came from, so losses in a siege or battle stick.
export function setGarrisonForTerritory(state, terrId, army) {
  const t = state.territories[terrId];
  const left = { soldiers: army.soldiers, knights: army.knights, catapults: army.catapults };
  const lord = t.owner === null ? null : state.lords[t.owner];
  const camped = lord && lord.campaignArmy.location === terrId && getTotalArmy(lord.campaignArmy) > 0;
  if (lord && t.homeCastleOf === t.owner) {
    lord.homeArmy = left;
    if (camped) lord.campaignArmy = emptyArmy(lord.homeTerritory);
  } else if (camped) {
    // The army and the shire's own men share the losses.
    const share = u => {
      const all = lord.campaignArmy[u] + t.garrison[u];
      return all ? Math.round(left[u] * lord.campaignArmy[u] / all) : 0;
    };
    const mine = { soldiers: share('soldiers'), knights: share('knights'), catapults: share('catapults') };
    t.garrison = { soldiers: left.soldiers - mine.soldiers, knights: left.knights - mine.knights, catapults: left.catapults - mine.catapults };
    lord.campaignArmy = { ...mine, location: getTotalArmy(mine) ? terrId : lord.homeTerritory };
  } else {
    t.garrison = left;
  }
}

// The campaign army cannot stay in a shire that has stopped being yours (wagered away, or stripped in disgrace).
export function recallStrandedArmy(state) {
  const p = getPlayer(state);
  if (state.territories[p.campaignArmy.location].owner === state.heroId) return false;
  const stranded = getTotalArmy(p.campaignArmy) > 0;
  p.homeArmy = addArmies(p.homeArmy, p.campaignArmy);
  p.campaignArmy = emptyArmy(p.homeTerritory);
  return stranded;
}

// Settle a Norman invasion of one of the player's shires.
export function resolveInvasion(state, attack, res) {
  const terr = state.territories[attack.territoryId];
  const atk = state.lords[attack.attackerId];
  const p = getPlayer(state);
  const survivors = { ...res.playerArmy };
  state.pendingAction = null;
  // The invaders who are still standing march home (they used to vanish, win or lose).
  atk.homeArmy = addArmies(atk.homeArmy, res.enemyArmy);
  if (res.won) {
    setGarrisonForTerritory(state, terr.id, survivors);
    return { lost: false };
  }
  if (terr.homeCastleOf === state.heroId) {
    p.homeArmy = survivors;
    p.alive = false;
    return { lost: true };
  }
  // Anyone who got away, militia or campaign army, falls back to the home castle.
  if (p.campaignArmy.location === terr.id) p.campaignArmy = emptyArmy(p.homeTerritory);
  p.homeArmy = addArmies(p.homeArmy, survivors);
  terr.owner = atk.id;
  terr.garrison = baseGarrison(terr);
  return { lost: true };
}

// Your army may cross your own land freely, so it can strike at anything on your borders or go to any shire of yours.
export function getValidConquestTargets(state) {
  const p = getPlayer(state), valid = new Set();
  for (const t of getOwnedTerritories(state, state.heroId)) {
    valid.add(t.id);
    for (const n of t.neighbors) valid.add(n);
  }
  valid.delete(getTotalArmy(p.campaignArmy) ? p.campaignArmy.location : p.homeTerritory);
  return [...valid];
}

export function checkCampaignEnd(state) {
  const p = getPlayer(state);
  const normansAlive = state.activeLordIds.filter(id => state.lords[id].faction === 'norman' && state.lords[id].alive);
  if (!p.alive || getOwnedTerritories(state, state.heroId).length === 0) {
    return { ended: true, victory: false, reason: 'Your stronghold has fallen to the Norman usurpers.' };
  }
  if (normansAlive.length === 0) {
    return { ended: true, victory: true, reason: 'Every Norman fortress has fallen! England hails you as Defender of the Crown!' };
  }
  if (getOwnedTerritories(state, state.heroId).length >= 13) {
    return { ended: true, victory: true, reason: 'Thirteen shires fly your banner! The nobles kneel and proclaim you King of England!' };
  }
  return { ended: false };
}

export function advanceMonth(state) {
  const events = [];
  state.month++;
  if (state.month >= 12) {
    state.month = 0;
    state.year++;
  }
  state.turn++;
  const dateStr = `${MONTHS[state.month]} ${state.year}`;

  // 1. Collect monthly taxes for every living lord
  for (const id of state.activeLordIds) {
    const l = state.lords[id];
    if (!l.alive) continue;
    const inc = getMonthlyIncome(state, id);
    l.gold += inc;
    if (id === state.heroId) {
      events.push(`${dateStr}: Collected ${inc} gold in shire taxes (Treasury: ${l.gold}g).`);
    }
  }

  // 2. Periodically a Norman baron kidnaps an unrescued Saxon lady (classic Cinemaware event!)
  const unrescued = CAPTIVE_LADIES.filter(ld =>
    !state.rescuedLadies.includes(ld.id) &&
    !state.activeLordIds.some(id => state.lords[id].captiveLady === ld.id)
  );
  if (unrescued.length && state.turn % 4 === 0) {
    const normans = state.activeLordIds.filter(id => state.lords[id].faction === 'norman' && state.lords[id].alive && !state.lords[id].captiveLady);
    if (normans.length) {
      const kidnapper = state.lords[normans[state.turn % normans.length]];
      const lady = unrescued[0];
      kidnapper.captiveLady = lady.id;
      const homeName = state.territories[kidnapper.homeTerritory].name;
      events.push(`ILL TIDINGS! ${kidnapper.name} has abducted ${lady.name} and holds her in ${homeName} Castle! Raid ${homeName} to rescue her!`);
    }
  }

  // Shire levies slowly refill after a fight.
  for (const t of state.territories) {
    if (t.homeCastleOf !== null) continue;
    const full = baseGarrison(t);
    if (t.garrison.soldiers < full.soldiers) t.garrison.soldiers = Math.min(full.soldiers, t.garrison.soldiers + 2);
    if (t.garrison.knights < full.knights) t.garrison.knights++;
  }

  // 3. AI Lord actions (recruitment, territorial expansion, occasional skirmishes)
  let incomingAttack = null;
  let tournamentInvite = null;
  const diffScale = state.difficulty === 0 ? 0.78 : state.difficulty === 2 ? 1.25 : 1.0;

  for (const id of state.activeLordIds) {
    if (id === state.heroId) continue;
    const l = state.lords[id];
    if (!l.alive) continue;

    // Recruit troops at home castle
    if (l.gold >= 16 && l.homeArmy.catapults < 2 && Math.random() < 0.35) {
      l.gold -= 15; l.homeArmy.catapults++;
    }
    if (l.gold >= 10 && Math.random() < 0.55) {
      l.gold -= 8; l.homeArmy.knights++;
    }
    if (l.gold >= 6) {
      const buy = Math.min(Math.floor(l.gold * 0.65), Math.round(12 * diffScale));
      l.gold -= buy;
      l.homeArmy.soldiers += buy;
    }

    // Find neighboring expansion targets
    const owned = getOwnedTerritories(state, id);
    const frontier = [];
    for (const t of owned) {
      for (const nid of t.neighbors) {
        const nt = state.territories[nid];
        if (nt.owner !== id) frontier.push(nt);
      }
    }

    // Prefer unclaimed shires first!
    const unclaimed = frontier.filter(t => t.owner === null);
    if (unclaimed.length && l.homeArmy.soldiers >= 10 && Math.random() < 0.58) {
      const target = unclaimed.sort((a, b) => b.income - a.income)[0];
      target.owner = id;
      l.homeArmy.soldiers = Math.max(6, l.homeArmy.soldiers - Math.max(2, Math.floor(target.vassals * 0.6)));
      events.push(`${l.name} marched into ${target.name} and claimed its taxes (${target.income}g/mo).`);
    } else if (l.faction === 'norman' && state.turn >= 4 && !incomingAttack && Math.random() < 0.24 * diffScale) {
      // Aggressive Norman challenges a player border territory (non-castle first, or castle if they have catapults)
      const playerBorder = frontier.filter(t => t.owner === state.heroId && (!t.castle || l.homeArmy.catapults > 0));
      if (playerBorder.length && l.homeArmy.soldiers >= 16) {
        const target = playerBorder[0];
        const raidForce = {
          soldiers: Math.max(8, Math.floor(l.homeArmy.soldiers * 0.62)),
          knights: Math.min(l.homeArmy.knights, Math.max(1, Math.floor(l.homeArmy.knights * 0.6))),
          catapults: target.castle ? Math.min(1, l.homeArmy.catapults) : 0
        };
        l.homeArmy.soldiers -= raidForce.soldiers;
        l.homeArmy.knights -= raidForce.knights;
        l.homeArmy.catapults -= raidForce.catapults;
        incomingAttack = { attackerId: id, territoryId: target.id, army: raidForce };
      }
    } else if (frontier.length && Math.random() < 0.22) {
      // AI vs AI clash
      const rivalTerr = frontier.find(t => t.owner !== null && t.owner !== state.heroId && !t.castle);
      if (rivalTerr && l.homeArmy.soldiers >= 14) {
        const def = state.lords[rivalTerr.owner];
        if (def && l.leadership + Math.random() * 6 > def.leadership + Math.random() * 5) {
          rivalTerr.owner = id;
          l.homeArmy.soldiers = Math.max(8, l.homeArmy.soldiers - 4);
          events.push(`${l.name} seized ${rivalTerr.name} from ${def.name}!`);
        }
      }
    }
  }

  // Occasional Norman-hosted tournament invitation at Ashby!
  if (!incomingAttack && !banished(state) && state.turn - Math.max(state.lastTournamentTurn, state.lastInviteTurn ?? -5) >= 5 && state.turn >= 3 && Math.random() < 0.35) {
    const hosts = state.activeLordIds.filter(id => id !== state.heroId && state.lords[id].alive);
    if (hosts.length) {
      tournamentInvite = hosts[state.turn % hosts.length];
      state.lastInviteTurn = state.turn;
    }
  }

  // Saved with the game, so reloading the page can neither dodge the fight nor lose the invitation.
  state.pendingAction = incomingAttack ? { type: 'invasion', ...incomingAttack }
    : tournamentInvite !== null ? { type: 'tournament', hostId: tournamentInvite } : null;

  for (const e of events) state.chronicle.unshift(e);
  state.chronicle = state.chronicle.slice(0, 32);
  saveGame(state);

  return { events, incomingAttack, tournamentInvite };
}

export function saveGame(state) {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(state)); } catch {}
}

export function loadGame() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    return raw ? migrateSave(JSON.parse(raw)) : null;
  } catch { return null; }
}

// Version 1 saves never recorded garrison knights (they were assumed for every castle).
function migrateSave(state) {
  if ((state.version || 1) < 2) {
    for (const t of state.territories) {
      if (t.homeCastleOf === null) {
        t.garrison = { ...baseGarrison(t), soldiers: Math.max(t.vassals * 2, t.garrison.soldiers || 0) };
      }
    }
    state.version = 2;
  }
  for (const t of state.territories) t.neighbors = bordersOf(AMIGA.territories[t.id]);
  recallStrandedArmy(state);
  return state;
}

export function clearSave() {
  try { localStorage.removeItem(SAVE_KEY); } catch {}
}
