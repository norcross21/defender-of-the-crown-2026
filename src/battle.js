import { armyPower } from './state.js';
import { sound } from './audio.js';
import { W, H, clamp, lerp, SceneView, loadImage, ready, drawBackdrop, puff, vignette, dyeCloth, AmigaInks, SIEGE_INKS, FIELD_INKS } from './stage.js';
import { FOOT, HORSE, HOST } from './figures.js';
import { Cine, Debris } from './cine.js';

// Field battle, seen from a rise beside the field: two hosts in deep ranks, shields and spears in front,
// archers behind, knights on the wings. Every man you command is drawn as several, so ranks thin out as men
// fall, those behind step up into the gaps, and the line moves towards whoever is losing.
const ROUND = 0.9;          // seconds between exchanges of blows
const CRY = { lo: 0.64, hi: 0.96 }; // call the rally in this part of the beat and every man hears it
const FIELD = { top: 468, bottom: 694, far: 0.185, near: 0.4 };   // open country: where the farthest and nearest men stand, and their size
const CASTLE = { top: 512, bottom: 698, far: 0.225, near: 0.4 };  // under the walls
const FILE = 78;                                                  // from one man's back to the next, in the men's own scale
const WAIT = 270;                                                 // how far each host stands off until the order comes
const SHEET = { foot: [FOOT, 0.76], host: [HOST, 1], horse: [HORSE, 0.98] }; // the sheets were painted at different sizes
// How many figures stand for an army. The same rule for both sides, so what you see is a fair comparison.
const crowd = (n, few, many, most) => Math.min(most, n <= 16 ? n * few : 16 * few + (n - 16) * many);

export class BattleGame {
  constructor(canvas, opts) {
    this.view = new SceneView(canvas, 900);
    this.canvas = canvas;
    this.territoryName = opts.territoryName;
    this.playerLord = opts.playerLord;
    this.enemyName = opts.enemyName;
    this.enemyColor = opts.enemyColor || '#9c2424';
    this.enemyLeadership = opts.enemyLeadership ?? 6;
    const own = a => ({ soldiers: a.soldiers || 0, knights: a.knights || 0, catapults: a.catapults || 0 });
    this.pArmy = own(opts.playerArmy);
    this.eArmy = own(opts.enemyArmy);
    // 'field' in the open, 'storm' when you attack a castle, 'defend' when yours is attacked.
    this.mode = opts.mode || 'field';
    this.enemyWall = this.mode === 'storm' ? opts.wall || 0 : 0;
    this.playerWall = this.mode === 'defend' ? opts.wall || 0 : 0;
    this.robinBoost = !!opts.robinBoost;
    this.artMode = opts.artMode || 'hd';
    this.onComplete = opts.onComplete;

    const castle = this.mode !== 'field';
    this.bgHd = loadImage(castle ? '/art/hd/siege.jpg' : '/art/hd/battle.jpg');
    this.bgAmiga = this.bgHd; // repainted in Amiga colours: the disks have no field battle, and their castle has giants painted on the grass
    this.art = { foot: loadImage('/art/hd/sprites/fig_foot.webp'), horse: loadImage('/art/hd/sprites/fig_horse.webp'), host: loadImage('/art/hd/sprites/fig_host.webp') };
    this.ground = castle ? CASTLE : FIELD;
    this.sprites = new Map();
    this.loosed = 9;          // seconds since the last flight of arrows
    this.boulderHd = loadImage('/art/hd/sprites/siege_boulder.png');

    this.inks = new AmigaInks(castle ? SIEGE_INKS : FIELD_INKS, [this.playerLord.color, this.enemyColor], castle ? 1.1 : 1.35);

    this.tactic = 'stand';
    this.t = 0;
    this.roundTimer = -0.6;
    this.waiting = !!opts.waits; // both lines stand until you give the first order
    this.line = 0;            // -1 (you are pushed back) … 1 (they are)
    this.cine = new Cine();
    this.debris = new Debris(0.42);
    this.surge = 0;           // the front ranks throwing themselves at each other
    this.stuck = [];          // arrows standing in the turf
    this.rallies = 2;
    this.cry = null;          // 'full' or 'ragged', spent in the next exchange
    this.cryGlow = 0;
    this.finished = false;
    this.finishTimer = 0;
    this.outcome = null;
    this.glow = 0;
    this.arrows = [];
    this.smoke = [];
    this.boulders = [];
    this.fallen = [];
    this.hosts = { p: this._muster(this.pArmy, 1), e: this._muster(this.eArmy, -1) };

    const place = this.territoryName;
    this.banner = this.mode === 'defend' ? `${place} is under attack. Hold the walls!`
      : this.mode === 'storm' ? `Storm ${place} Castle! The battle waits for your order.`
        : this.robinBoost ? 'Robin’s archers are in the trees behind you. Give the order!'
          : `The battle for ${place}. The battle waits for your order.`;
    sound.playHorn([62, 65, 69, 74]);
    sound.playRoar(0.22);
    this.cine.zoom = 1.4; this.cine.y = H * 0.78; // open close on the lines and draw back

    this._onKeyDown = e => {
      if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) this.rally(); }
      if (e.code === 'Digit1') this.setTactic('ferocious');
      if (e.code === 'Digit2') this.setTactic('stand');
      if (e.code === 'Digit3') this.setTactic('outflank');
    };
    window.addEventListener('keydown', this._onKeyDown);
  }

  destroy() { window.removeEventListener('keydown', this._onKeyDown); }

  // Twice in a battle you can call on your men. Timed with their stride it carries the whole line.
  rally() {
    if (this.finished || this.waiting || this.rallies <= 0 || this.cry) return;
    this.rallies--;
    const beat = this.roundTimer / ROUND, full = beat >= CRY.lo && beat <= CRY.hi;
    this.cry = full ? 'full' : 'ragged';
    this.cryGlow = full ? 1 : 0.4;
    this.banner = full ? 'As one man! Your line surges forward!' : 'A ragged cheer. Call when the marker is in the green.';
    sound.playRoar(full ? 0.55 : 0.2);
    sound.playHorn(full ? [62, 69, 74] : [62, 65]);
    if (full) this.cine.jolt(0.5, 0.05);
  }

  forfeit() { this.setTactic('retreat'); this.finishTimer = 0; }

  // How the fight ends if the player walks away this instant. Changes nothing.
  ifLeft() {
    return this.outcome || { won: false, retreated: true, playerArmy: this._retreating(), enemyArmy: { ...this.eArmy } };
  }

  _retreating() { return { ...this.pArmy, soldiers: Math.floor(this.pArmy.soldiers * 0.85) }; }

  // Draw up an army: files deep, spears in front, a few banners in the middle, archers behind, knights on both wings.
  // side: 1 faces right (you), -1 faces left.
  _muster(army, side) {
    const units = [], amiga = this.artMode === 'amiga';
    const men = amiga ? crowd(army.soldiers, 3, 2, 96) : crowd(army.soldiers, 5, 3, 170);
    const riders = Math.min(amiga ? 8 : 20, army.knights * 2);
    const bows = men >= 15 ? Math.round(men * 0.2) : 0, line = men - bows;
    const rows = clamp(Math.round(Math.sqrt(line * 0.95)), 2, amiga ? 9 : 12), span = 0.74 * Math.min(1, (rows + 1) / (amiga ? 8 : 10));
    const at = row => 0.5 + ((row + 0.5) / rows - 0.5) * span;
    const ranks = Math.ceil(line / rows), jig = n => (Math.random() - 0.5) * n;
    for (let i = 0; i < line; i++) {
      const rank = Math.floor(i / rows), row = i % rows;
      const flag = line >= 10 && rank === Math.min(3, ranks - 1) && row % 4 === 1;
      units.push({ kind: 'foot', role: flag ? 'banner' : 'line', row, rank, depth: at(row) + jig(0.02) });
    }
    for (let i = 0; i < bows; i++) {
      const row = i % rows;
      units.push({ kind: 'foot', role: 'bow', row: -1, rank: ranks + 1 + Math.floor(i / rows) * 1.1, depth: at(row) + jig(0.02) });
    }
    for (let i = 0; i < riders; i++) {
      const far = i % 2, j = i >> 1, edge = 0.5 + (span / 2 + 0.035) * (far ? -1 : 1);
      units.push({ kind: 'horse', role: 'wing', row: -1, rank: 3.2 + Math.floor(j / 2) * 2.5 + (j % 2) * 1.1, depth: clamp(edge + (j % 2) * (far ? -0.055 : 0.055), 0, 1) });
    }
    for (const u of units) Object.assign(u, { back: u.rank, jx: jig(26), size: 0.95 + Math.random() * 0.11, ph: Math.random() * 6.28, off: WAIT + 230 + Math.random() * 60, alive: true });
    return { units, side, foot0: Math.max(1, army.soldiers), horse0: Math.max(1, army.knights), footN: men, horseN: riders };
  }

  _thin(host, army) {
    const broken = this._total(army) <= 0; // a beaten host is not cut down to the last man: most of them run
    const cull = (kind, want) => {
      const men = host.units.filter(u => u.alive && u.kind === kind).sort((a, b) => a.rank + (a.role === 'banner' ? 40 : 0) - b.rank - (b.role === 'banner' ? 40 : 0));
      if (broken) want = Math.floor(men.length * 0.72);
      while (men.length > want) {
        const u = men.splice(Math.floor(Math.random() * Math.min(16, men.length)), 1)[0];
        u.alive = false;
        this.fallen.push({
          ...u, side: host.side, t: -Math.random() * 0.25, lie: Math.random() < 0.5 ? -1 : 1,
          x: this._unitX(host, u) + (Math.random() - 0.5) * 70 * this._size(u.depth), depth: clamp(u.depth + (Math.random() - 0.5) * 0.07, 0, 1)
        });
        // The man behind steps over him.
        if (u.row >= 0) for (const v of host.units) if (v.alive && v.row === u.row && v.rank > u.rank) v.rank--;
      }
    };
    const share = (n, n0, shown) => (n <= 0 ? 0 : Math.max(1, Math.ceil(n / n0 * shown)));
    cull('foot', share(army.soldiers, host.foot0, host.footN));
    cull('horse', share(army.knights, host.horse0, host.horseN));
    this.fallen = this.fallen.slice(-56);
  }

  _y(depth) { return lerp(this.ground.top, this.ground.bottom, depth); }
  _size(depth) { return lerp(this.ground.far, this.ground.near, depth) * (this.artMode === 'amiga' ? 1.3 : 1); } // on 320×200 a man needs a few more dots

  // Where the two lines meet. No line of men is ever straight.
  _front(depth) { return W * (0.5 + this.line * 0.2) + Math.sin(depth * 9 + 1) * 15 + Math.sin(depth * 23 + this.t * 0.7) * 5; }

  _unitX(host, u) {
    const mine = host.side === 1, fight = !(this.finished && this._losing(host.side));
    let reach = 50 + u.back * FILE + u.jx + u.off - (fight ? this.surge * (u.back < 3 ? 34 : 16) : 0);
    if (u.kind === 'horse') {
      if (mine && this.tactic === 'ferocious') reach -= 210 + Math.max(0, Math.sin(this.t * 2.4 + u.ph)) * 90;
      if (mine && this.tactic === 'outflank') reach -= 520 + Math.max(0, Math.sin(this.t * 1.8 + u.ph)) * 190;
    } else if (mine && this.tactic === 'ferocious') reach -= 18;
    return this._front(u.depth) - host.side * reach * this._size(u.depth);
  }

  setTactic(tac) {
    if (this.finished) return;
    if (tac === 'outflank' && this.pArmy.knights <= 0) { this.banner = 'You have no knights left to outflank them.'; return; }
    this.tactic = tac;
    if (this.waiting && tac !== 'retreat') { this.roundTimer = -0.75; this.cine.jolt(0.35); sound.playRoar(0.45); } // both hosts charge, and meet on the first blow
    this.waiting = false;
    sound.playClick();
    if (tac === 'ferocious') {
      this.banner = 'Ferocious attack! You hit harder, and lose more men doing it.';
      sound.playHorn([69, 74]); sound.playHooves(0.85, 1.08);
    } else if (tac === 'stand') {
      this.banner = 'Stand and fight. Shields locked, fewer losses.';
    } else if (tac === 'outflank') {
      this.banner = 'Your knights sweep round their flank!';
      sound.playHooves(0.75, 1.05);
    } else if (tac === 'retreat') {
      this.banner = 'Sound the retreat! Save what men you can.';
      sound.playHorn([62, 57, 53]);
      this.pArmy = this._retreating();
      this._end({ won: false, retreated: true }, 1.6);
    }
  }

  _end(result, wait) {
    this.finished = true;
    this.finishTimer = wait;
    if (!result.retreated) { this.cine.slow(0.3, 1.3, true); this.cine.jolt(1); sound.playRoar(result.won ? 0.6 : 0.3); }
    this.outcome = { ...result, playerArmy: this.pArmy, enemyArmy: this.eArmy };
  }

  _total(a) {
    return (a.soldiers || 0) + (a.knights || 0) + (a.catapults || 0);
  }

  _power(a, lead, wall = 0) { return armyPower(a, lead, wall); }

  _applyLoss(a, dmg) {
    let rem = Math.max(1, Math.round(dmg));
    const sHit = Math.min(a.soldiers, rem);
    a.soldiers -= sHit;
    rem -= sHit;
    if (rem > 2 && a.knights > 0 && Math.random() < 0.45) {
      const kHit = Math.min(a.knights, Math.max(1, Math.floor(rem / 6)));
      a.knights -= kHit;
      rem -= kHit * 6;
    }
    if (a.soldiers <= 0 && a.knights > 0) a.knights = Math.max(0, a.knights - 1);
    if (a.soldiers <= 0 && a.knights <= 0 && a.catapults > 0) a.catapults = Math.max(0, a.catapults - 1);
  }

  _clashRound() {
    const pLead = this.playerLord.leadership + (this.robinBoost ? 2.5 : 0);
    const pPow = this._power(this.pArmy, pLead, this.playerWall);
    const ePow = this._power(this.eArmy, this.enemyLeadership, this.enemyWall);

    // Stand & fight is steady. A ferocious attack is quick and wild: the weaker side's gamble.
    // Outflanking is only as good as the share of knights you have to do it with.
    const horse = Math.min(1, this.pArmy.knights * 6 / Math.max(1, this.pArmy.soldiers + this.pArmy.knights));
    let pOff = 1.0, pDef = 0.9, swing = 0.5;
    if (this.tactic === 'ferocious') { pOff = 1.5; pDef = 1.36; swing = 0.85; }
    else if (this.tactic === 'outflank') { pOff = 0.86 + horse * 0.3; pDef = 1.04 - horse * 0.12; swing = 0.7; }

    if (this.cry) { pOff *= this.cry === 'full' ? 1.45 : 1.12; pDef *= this.cry === 'full' ? 0.6 : 0.95; }

    // Fortune turns one way or the other each round, so an even fight is a gamble and a mismatch is not.
    const ratio = (pPow + 6) / (ePow + 6), luck = 1 + (Math.random() * 2 - 1) * swing;
    const some = v => Math.floor(v + Math.random()); // keeps small losses from always rounding the same way
    const eLoss = Math.max(1, some(3.05 * pOff * luck * Math.pow(ratio, 0.58) * (this.robinBoost ? 1.25 : 1)));
    const pLoss = some(3.05 * pDef * (2 - luck) * Math.pow(1 / ratio, 0.58));

    this._applyLoss(this.eArmy, eLoss);
    if (this._total(this.eArmy) > 0 && pLoss > 0) this._applyLoss(this.pArmy, pLoss);

    this._meet(eLoss, pLoss);
    this.cry = null;
    this._thin(this.hosts.p, this.pArmy);
    this._thin(this.hosts.e, this.eArmy);
    this.cine.jolt(this.tactic === 'ferocious' ? 0.62 : 0.42, this.tactic === 'ferocious' ? 0.03 : 0.015);
    sound.playThud(0.45);
    sound.playSwordClang(Math.random() < 0.38);

    const cx = W * (0.5 + this.line * 0.2);
    for (let i = 0; i < 5; i++) {
      this.smoke.push({
        x: cx + (Math.random() - 0.5) * 420, y: this._y(Math.random()),
        vx: (Math.random() - 0.5) * 26, vy: -5 - Math.random() * 9, r: 16 + Math.random() * 22, grow: 20,
        life: 1.5 + Math.random(), max: 2.5
      });
    }
    const volley = (n, host) => {
      const bows = host.units.filter(u => u.alive && u.role === 'bow'), foe = host === this.hosts.p ? this.hosts.e : this.hosts.p;
      for (let i = 0; i < n; i++) {
        const u = bows[i % Math.max(1, bows.length)], from = u && i < bows.length * 2 ? { x: this._unitX(host, u), y: this._y(u.depth) - 170 * this._size(u.depth) } : { x: host.side > 0 ? -20 : W + 20, y: this._y(Math.random()) - 60 };
        const d = Math.random(), k = this._size(d);
        this.arrows.push({ x0: from.x, x1: this._front(d) + host.side * (120 + Math.random() * 900) * k, y0: from.y, y1: this._y(d) - 6, k: k / this.ground.near, t: -Math.random() * 0.3, dur: 0.95 + Math.random() * 0.25, h: 150 + Math.random() * 60, foe: foe.side });
      }
    };
    this.loosed = 0;
    if (this.pArmy.soldiers > 3 || this.eArmy.soldiers > 3) sound.playArrows();
    if (this.pArmy.soldiers > 3) volley(this.robinBoost ? 60 : 22, this.hosts.p);
    if (this.eArmy.soldiers > 3) volley(22, this.hosts.e);
    const lob = side => this.boulders.push({ x0: side > 0 ? -40 : W + 40, x1: cx + side * (150 + Math.random() * 200), t: 0, dur: 1.2 });
    if (this.pArmy.catapults > 0 && Math.random() < 0.5) lob(1);
    if (this.eArmy.catapults > 0 && Math.random() < 0.5) lob(-1);

    if (this._total(this.eArmy) <= 0) {
      this.banner = this.mode === 'defend' ? `The attack is broken. ${this.territoryName} holds!` : `Victory! ${this.territoryName} is yours.`;
      this._end({ won: true, retreated: false }, 2.4);
      sound.playHorn([60, 64, 67, 72]);
    } else if (this._total(this.pArmy) <= 0) {
      this.banner = this.mode === 'defend' ? `${this.territoryName} has fallen.` : 'Your army is destroyed.';
      this._end({ won: false, retreated: false }, 2.2);
      sound.playHorn([57, 53, 50]);
    } else if (this.tactic === 'outflank' && this.pArmy.knights <= 0) {
      this.tactic = 'stand';
      this.banner = 'Your last knight has fallen. The foot soldiers stand and fight.';
    }
  }

  // Shield on shield: sparks, turf and blood along the whole front.
  _meet(eLoss, pLoss) {
    this.surge = this.cry === 'full' ? 1.6 : 1;
    const cx = W * (0.5 + this.line * 0.2);
    for (let i = 0; i < 8; i++) {
      const d = 0.14 + (i + Math.random()) / 8 * 0.72, k = this._size(d), y = this._y(d), x = this._front(d) + (Math.random() - 0.5) * 70 * k;
      this.debris.sparks(x, y - (120 + Math.random() * 90) * k, 4, '#ffe2a0', 0.9);
      if (i % 2) this.debris.light(x, y - 150 * k, 110 * k, '255, 226, 160', 0.12);
      this.debris.dirt(x, y, 3, 0.8);
    }
    for (const [n, side] of [[eLoss, 1], [pLoss, -1]]) for (let i = 0; i < Math.min(5, n); i++) {
      const d = 0.14 + Math.random() * 0.72, k = this._size(d), y = this._y(d);
      this.debris.blood(this._front(d) + side * 60 * k, y - 130 * k, side, 4, y);
    }
  }

  _shareNow() {
    const lead = this.playerLord.leadership + (this.robinBoost ? 2.5 : 0);
    const p = this._power(this.pArmy, lead, this.playerWall), e = this._power(this.eArmy, this.enemyLeadership, this.enemyWall);
    return p / Math.max(1, p + e);
  }

  step(dt) {
    dt = this.cine.time(dt);
    this.t += dt;
    this.debris.step(dt);
    this.surge *= Math.exp(-dt * 5);
    this.cryGlow = Math.max(0, this.cryGlow - dt * 1.3);
    this.loosed += dt;
    this.cine.look(W * (0.5 + this.line * 0.16), H * 0.78, this.finished ? 1.32 : (this.waiting ? 1.16 : this.tactic === 'ferocious' ? 1.3 : 1.22) + Math.sin(this.t * 0.5) * 0.015, 1.4);
    this.line += ((this._shareNow() - 0.5) * 1.6 - this.line) * Math.min(1, dt * 1.6);
    for (const host of [this.hosts.p, this.hosts.e]) {
      const leaving = this.finished && this._losing(host.side), stand = this.waiting ? WAIT : 0;
      for (const u of host.units) {
        const pace = dt * (u.kind === 'horse' ? 560 : 380) * (0.85 + u.size * 0.2);
        u.off = leaving ? u.off + pace * 1.15 : Math.max(stand, u.off - pace);
        u.back += clamp(u.rank - u.back, -dt * 2.2, dt * 2.2);
      }
    }
    if (this.finished && this.outcome.won) this.glow = Math.min(1, this.glow + dt * 0.7);
    for (const f of this.fallen) f.t += dt;
    for (const a of this.arrows) a.t += dt;
    for (const a of this.arrows) if (a.t >= a.dur) this.stuck.push({ x: a.x1, y: a.y1 + 6, lean: Math.sign(a.x1 - a.x0) * (0.5 + Math.random() * 0.5), len: (15 + Math.random() * 6) * a.k });
    this.arrows = this.arrows.filter(a => a.t < a.dur);
    this.stuck = this.stuck.slice(-130);
    for (const b of this.boulders) {
      b.t += dt;
      if (b.t >= b.dur) {
        this.cine.jolt(0.75, 0.02); sound.playThud(0.9);
        this.debris.dirt(b.x1, H * 0.8, 30, 1.7);
        for (let i = 0; i < 7; i++) this.smoke.push({ x: b.x1 + (Math.random() - 0.5) * 44, y: H * 0.8 + (Math.random() - 0.5) * 16, vx: (Math.random() - 0.5) * 60, vy: -20 - Math.random() * 40, r: 12, grow: 32, life: 1.3, max: 1.3 });
      }
    }
    this.boulders = this.boulders.filter(b => b.t < b.dur);
    for (const s of this.smoke) { s.x += s.vx * dt; s.y += s.vy * dt; s.r += s.grow * dt; s.life -= dt; }
    this.smoke = this.smoke.filter(s => s.life > 0).slice(-90);

    if (this.finished) {
      this.finishTimer -= dt;
      if (this.finishTimer <= 0 && this.onComplete) {
        const cb = this.onComplete; this.onComplete = null;
        cb(this.outcome);
      }
      return;
    }
    if (!this.waiting) this.roundTimer += dt;
    if (this.roundTimer >= ROUND) { this.roundTimer = 0; this._clashRound(); }
  }

  // Which painting shows a man now: [sheet, pose]. The beat runs a little differently in each, so no two move together.
  _poseOf(u, side, dead) {
    const horse = u.kind === 'horse', beat = this.t * (horse ? 2.1 : 1.45) + u.ph, lost = this.finished && this._losing(side);
    const moving = u.off > (this.waiting ? WAIT : 0);
    if (horse) {
      if (dead) return ['horse', 'thrown'];
      if (this.finished && !lost) return ['horse', Math.sin(beat * 1.6) > 0.2 ? 'rear' : 'stand'];
      const riding = moving || (!this.waiting && (side === 1 ? this.tactic !== 'stand' : this.line < -0.12));
      if (riding) return ['horse', ['g1', 'g2', 'g3', 'g4'][Math.floor(beat * 4.6) & 3]];
      return ['horse', Math.sin(beat * 0.9) > 0.55 ? 'paw' : 'stand'];
    }
    if (dead) return ['foot', dead < 0.34 ? 'fall' : 'dead'];
    if (lost) return ['foot', 'charge'];
    if (u.role === 'banner') return ['host', 'banner'];
    if (u.role === 'bow') {
      if (this.waiting || moving || this.finished) return ['host', 'nock'];
      return ['host', this.loosed < 0.1 + u.size * 0.08 || this.loosed > 0.32 + u.ph * 0.05 ? 'draw' : 'nock'];
    }
    if (this.finished) return u.rank < 3 ? ['host', Math.sin(beat * 3) > -0.3 ? 'raise' : 'rank'] : ['host', 'rank'];
    if (this.waiting) return moving || u.rank >= 1 ? ['host', 'rank'] : ['foot', 'brace'];
    if (moving) return u.rank < 4 ? ['foot', 'charge'] : ['host', 'rank'];
    if (u.rank < 1) {
      // Shield to shield: some hold, some stab over the rim, some hack.
      const w = Math.sin(beat * 3.4);
      if (u.ph < 2.4) return ['host', w > 0 ? 'raise' : 'cut'];
      return ['foot', w > (this.surge > 0.3 ? -0.2 : 0.35) ? 'thrust' : 'brace'];
    }
    if (u.rank < 2) return ['foot', Math.sin(beat * 2.3) > 0.2 ? 'thrust' : 'brace'];
    if (u.rank < 3 && u.ph < 3) return ['foot', 'charge'];
    return ['host', 'rank'];
  }

  _losing(side) { return this.outcome ? (this.outcome.won ? side === -1 : side === 1) : false; }

  // Hundreds of men are drawn every frame, so each pose is dyed, shrunk and hazed by distance once and kept.
  _sprite(side, sheet, pose, depth) {
    const amiga = this.artMode === 'amiga', fine = amiga ? 0.5 : clamp(this.canvas.width / (W - this.view.offX * 2) * 1.15, 0.8, 2.3);
    // The art style was switched or the phone turned: men drawn for the old picture are the wrong size for this one.
    if (this.cutFor !== `${amiga}${fine.toFixed(1)}`) { this.sprites.clear(); this.cutFor = `${amiga}${fine.toFixed(1)}`; }
    const step = Math.round(depth * 6), key = `${side}${sheet}${pose}${step}`;
    if (this.sprites.has(key)) return this.sprites.get(key);
    const img = dyeCloth(this.art[sheet], side === 1 ? this.playerLord.color : this.enemyColor);
    if (!img) return null;
    const [frames, paint] = SHEET[sheet], f = frames[pose];
    const size = this._size(step / 6) * paint, k = Math.min(1, size * fine);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(f[2] * k)); c.height = Math.max(1, Math.ceil(f[3] * k));
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, f[0], f[1], f[2], f[3], 0, 0, f[2] * k, f[3] * k);
    if (!amiga) {
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = `rgba(142, 140, 128, ${0.3 * (1 - step / 6)})`; g.fillRect(0, 0, c.width, c.height);
    }
    const s = { c, x: -f[4] * paint, y: -f[5] * paint, w: c.width / k * paint, h: c.height / k * paint };
    this.sprites.set(key, s);
    return s;
  }

  _shadow() {
    if (this.shade) return this.shade;
    const c = this.shade = document.createElement('canvas'); c.width = c.height = 48;
    puff(c.getContext('2d'), 24, 24, 24, '14, 16, 7', 0.8);
    return c;
  }

  _drawUnit(g, u, side, x, dead = 0) {
    const horse = u.kind === 'horse', [sheet, pose] = this._poseOf(u, side, dead);
    if (dead && horse && dead > 1.3) return;
    const p = this._sprite(side, sheet, pose, u.depth);
    if (!p) return;
    const y = this._y(u.depth), s = this._size(u.depth) * u.size;
    const turned = !dead && this.finished && this._losing(side); // beaten men turn and run
    const gait = this.t * (horse ? 9.6 : 8.7) + u.ph, moving = !dead && (u.off > (this.waiting ? WAIT : 0) || pose[0] === 'g');
    const lunge = pose === 'thrust' || pose === 'cut' ? 20 * s : 0, reach = (horse ? 170 : pose === 'dead' ? 120 : 74) * s;
    g.drawImage(this._shadow(), x - reach, y - reach * 0.2, reach * 2, reach * 0.4);
    g.save();
    g.translate(x + side * lunge - (dead && !horse ? side * Math.min(0.34, dead) * 90 * s : 0), y - (moving ? Math.abs(Math.sin(gait)) * (horse ? 10 : 7) * s : 0));
    g.scale(side * (turned ? -1 : 1) * (pose === 'dead' ? u.lie * 0.86 : 1) * s, (pose === 'dead' ? 0.8 : 1) * s);
    if (dead && horse) {
      // The horse stumbles, goes down and is gone from the line.
      const e = Math.min(1, dead * 1.5);
      g.translate(e * 60, e * e * 46); g.rotate(e * e * 0.34); g.globalAlpha = clamp(1.9 - dead * 1.5, 0, 1);
    }
    g.drawImage(p.c, p.x, p.y, p.w, p.h);
    g.restore();
  }

  getHud() {
    const men = a => `${a.soldiers} ${a.soldiers === 1 ? 'soldier' : 'soldiers'}, ${a.knights} ${a.knights === 1 ? 'knight' : 'knights'}${a.catapults ? `, ${a.catapults} ${a.catapults === 1 ? 'catapult' : 'catapults'}` : ''}`;
    const wall = w => `Walls +${Math.round(w * 0.5)}%`;
    const extra = this.enemyWall ? `${wall(this.enemyWall)} for them` : this.playerWall ? `${wall(this.playerWall)} for you` : this.robinBoost ? 'Sherwood archers with you' : 'Who is winning';
    return {
      left: { title: this.playerLord.short, sub: men(this.pArmy) },
      meter: this.rallies > 0 && !this.finished && !this.waiting ? { v: clamp(this.roundTimer / ROUND, 0, 1), ...CRY, label: `Rally in the green · ${this.rallies} left` } : undefined,
      mid: { title: `Battle for ${this.territoryName}`, sub: extra, tug: { v: this._shareNow(), a: this.playerLord.color, b: this.enemyColor } },
      right: { title: this.enemyName, sub: men(this.eArmy) },
      banner: this.banner
    };
  }

  render() {
    const amiga = this.artMode === 'amiga';
    const g = this.view.begin(amiga);
    g.imageSmoothingEnabled = true;
    if (amiga) drawBackdrop(g, this.bgAmiga, '#3d4d35'); // under the shaken picture, so no edge shows
    g.save();
    this.cine.open(g, amiga);
    drawBackdrop(g, amiga ? this.bgAmiga : this.bgHd, '#3d4d35', amiga ? 0 : 10);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'medium';

    this.debris.drawMarks(g);
    g.lineCap = 'round';
    for (const a of this.stuck) {
      g.strokeStyle = '#3a2a18'; g.lineWidth = amiga ? 3 : 1.1;
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(a.x - a.lean * a.len * 0.7, a.y - a.len); g.stroke();
      g.strokeStyle = '#d9cfb8'; g.lineWidth = amiga ? 3 : 2;
      g.beginPath(); g.moveTo(a.x - a.lean * a.len * 0.52, a.y - a.len * 0.75); g.lineTo(a.x - a.lean * a.len * 0.7, a.y - a.len); g.stroke();
    }
    const list = this.fallen.map(f => ({ d: f.depth - 0.012, u: f, side: f.side, x: f.x, dead: Math.max(0.01, f.t) }));
    for (const host of [this.hosts.e, this.hosts.p]) {
      for (const u of host.units) if (u.alive) {
        const x = this._unitX(host, u);
        if (x > -90 && x < W + 90) list.push({ d: u.depth, u, side: host.side, x, dead: 0 });
      }
    }
    list.sort((a, b) => a.d - b.d);
    for (const o of list) this._drawUnit(g, o.u, o.side, o.x, o.dead);

    for (const s of this.smoke) puff(g, s.x, s.y, s.r, '176, 158, 122', s.life / s.max * 0.26);
    for (const a of this.arrows) {
      if (a.t < 0) continue;
      const pos = u => [lerp(a.x0, a.x1, u), lerp(a.y0, a.y1, u) - Math.sin(u * Math.PI) * a.h];
      const u = Math.min(1, a.t / a.dur), [x, y] = pos(u), [px, py] = pos(u - 0.02);
      const n = Math.hypot(x - px, y - py) || 1;
      const dx = (x - px) / n, dy = (y - py) / n, line = (from, to, col, w) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(x - dx * from, y - dy * from); g.lineTo(x - dx * to, y - dy * to); g.stroke(); };
      if (!amiga) line(18, 52, 'rgba(236, 226, 204, 0.1)', 1.1); // the air it has torn
      line(0, 21 * a.k, '#2c2014', amiga ? 4 : 1.25);
      if (!amiga) line(17 * a.k, 21 * a.k, '#b9ab8c', 2);
    }
    g.globalAlpha = 1;
    for (const b of this.boulders) {
      if (!ready(this.boulderHd)) break;
      const u = b.t / b.dur, x = lerp(b.x0, b.x1, u), y = lerp(H * 0.6, H * 0.8, u) - Math.sin(u * Math.PI) * H * 0.42;
      g.save(); g.translate(x, y); g.rotate(b.t * 6); g.drawImage(this.boulderHd, -14, -14, 28, 28); g.restore();
    }
    this.debris.draw(g, amiga);
    if (this.cryGlow > 0) {
      // Your side of the field catches the light as they cheer.
      g.save(); g.globalCompositeOperation = 'lighter';
      puff(g, W * 0.34, H * 0.8, W * 0.36, '255, 206, 110', this.cryGlow * 0.3);
      g.restore();
    }
    if (this.glow > 0) {
      // Victory: the clouds part. A warm wash, not a second painting laid over the first.
      g.save();
      g.globalCompositeOperation = 'soft-light';
      const s = g.createRadialGradient(W * 0.6, H * 0.28, 0, W * 0.6, H * 0.28, W * 0.8);
      s.addColorStop(0, `rgba(255, 214, 128, ${this.glow * 0.95})`); s.addColorStop(1, `rgba(255, 176, 90, ${this.glow * 0.4})`);
      g.fillStyle = s; g.fillRect(0, 0, W, H);
      g.restore();
    }
    g.restore();
    if (!amiga) vignette(g, 0.46);
    this.cine.close(g, amiga);
    if (amiga) this.inks.apply(g);
    this.view.end();
  }
}
