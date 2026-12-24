import { sound } from './audio.js';
import { W, H, clamp, lerp, SceneView, loadImage, ready, drawBackdrop, softShadow, puff, vignette, dyeCloth, imgW, imgH, AmigaInks, SIEGE_INKS, FIELD_INKS } from './stage.js';

// Field battle. The two hosts on screen are the two armies: figures thin out as men fall,
// and the line moves towards whoever is losing.
const ROUND = 0.9;          // seconds between exchanges of blows
const MAX_FOOT = 20, MAX_HORSE = 5;
const GROUND = { top: H * 0.68, bottom: H * 0.955 };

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
    this.bgAmiga = loadImage(castle ? '/art/amiga/siege.png' : '/art/hd/battle.jpg');
    this.art = Object.fromEntries(['foot_a', 'foot_b', 'cav_lance', 'cav_pair', 'cav_front'].map(n => [n, loadImage(`/art/hd/sprites/${n}.webp`)]));
    this.boulderHd = loadImage('/art/hd/sprites/siege_boulder.png');

    // The disks have no picture of a field battle, so in 1986 mode ours is repainted in Amiga colours.
    this.inks = new AmigaInks(castle ? SIEGE_INKS : FIELD_INKS, [this.playerLord.color, this.enemyColor], castle ? 1.1 : 1.35);

    this.tactic = 'stand';
    this.t = 0;
    this.roundTimer = -0.6;
    this.line = 0;            // -1 (you are pushed back) … 1 (they are)
    this.shake = 0;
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
      : this.mode === 'storm' ? `Storm ${place} Castle! Choose how your men attack.`
        : this.robinBoost ? 'Robin’s archers are in the trees behind you. Command your men!'
          : `The battle for ${place}. Choose your tactics.`;
    sound.playHorn([62, 65, 69, 74]);
  }

  destroy() {}

  forfeit() { this.setTactic('retreat'); this.finishTimer = 0; }

  // How the fight ends if the player walks away this instant. Changes nothing.
  ifLeft() {
    return this.outcome || { won: false, retreated: true, playerArmy: this._retreating(), enemyArmy: { ...this.eArmy } };
  }

  _retreating() { return { ...this.pArmy, soldiers: Math.floor(this.pArmy.soldiers * 0.85) }; }

  // Turn an army into figures standing in ranks. side: 1 faces right (you), -1 faces left.
  _muster(army, side) {
    const units = [];
    const foot = Math.min(MAX_FOOT, army.soldiers), horse = Math.min(MAX_HORSE, army.knights);
    const rows = foot > 10 ? 4 : foot > 4 ? 3 : 2;
    for (let i = 0; i < foot; i++) {
      const row = i % rows, rank = Math.floor(i / rows);
      units.push({ kind: 'foot', art: (i * 7 + row) % 3 ? 'foot_a' : 'foot_b', depth: (row + 0.5 + (Math.random() - 0.5) * 0.5) / rows, back: 26 + rank * 74 + (row % 2) * 34 + Math.random() * 16 });
    }
    for (let i = 0; i < horse; i++) {
      units.push({ kind: 'horse', art: 'cav_lance', depth: [0.92, 0.12, 0.6, 0.34, 0.78][i], back: 110 + i * 84 + Math.random() * 24 });
    }
    for (const u of units) Object.assign(u, { ph: Math.random() * 6.28, off: 260 + Math.random() * 60, alive: true });
    return { units, side, foot0: Math.max(1, army.soldiers), horse0: Math.max(1, army.knights), footN: foot, horseN: horse };
  }

  _thin(host, army) {
    const cull = (kind, want) => {
      const men = host.units.filter(u => u.alive && u.kind === kind).sort((a, b) => a.back - b.back);
      while (men.length > want) {
        const u = men.splice(Math.floor(Math.random() * Math.min(4, men.length)), 1)[0];
        u.alive = false;
        this.fallen.push({ ...u, side: host.side, x: this._unitX(host, u), t: 0 });
      }
    };
    const share = (n, n0, shown) => (n <= 0 ? 0 : Math.max(1, Math.ceil(n / n0 * shown)));
    cull('foot', share(army.soldiers, host.foot0, host.footN));
    cull('horse', share(army.knights, host.horse0, host.horseN));
  }

  _unitX(host, u) {
    const mine = host.side === 1;
    let reach = u.back + u.off;
    if (u.kind === 'horse') {
      if (mine && this.tactic === 'ferocious') reach -= 90 + Math.max(0, Math.sin(this.t * 2.4 + u.ph)) * 60;
      if (mine && this.tactic === 'outflank') reach -= 150 + Math.max(0, Math.sin(this.t * 1.8 + u.ph)) * 110;
    } else if (mine && this.tactic === 'ferocious') reach -= 16;
    return W * (0.5 + this.line * 0.2) - host.side * reach;
  }

  setTactic(tac) {
    if (this.finished) return;
    if (tac === 'outflank' && this.pArmy.knights <= 0) { this.banner = 'You have no knights left to outflank them.'; return; }
    this.tactic = tac;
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
    this.outcome = { ...result, playerArmy: this.pArmy, enemyArmy: this.eArmy };
  }

  _total(a) {
    return (a.soldiers || 0) + (a.knights || 0) + (a.catapults || 0);
  }

  _power(a, lead, wall = 0) {
    const mult = 0.82 + lead * 0.055;
    const raw = (a.soldiers || 0) * 1.0 + (a.knights || 0) * 7.2 + (a.catapults || 0) * 9.5;
    return raw * mult * (1 + wall * 0.005);
  }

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

    // Fortune turns one way or the other each round, so an even fight is a gamble and a mismatch is not.
    const ratio = (pPow + 6) / (ePow + 6), luck = 1 + (Math.random() * 2 - 1) * swing;
    const some = v => Math.floor(v + Math.random()); // keeps small losses from always rounding the same way
    const eLoss = Math.max(1, some(3.05 * pOff * luck * Math.pow(ratio, 0.58) * (this.robinBoost ? 1.25 : 1)));
    const pLoss = some(3.05 * pDef * (2 - luck) * Math.pow(1 / ratio, 0.58));

    this._applyLoss(this.eArmy, eLoss);
    if (this._total(this.eArmy) > 0 && pLoss > 0) this._applyLoss(this.pArmy, pLoss);

    this._thin(this.hosts.p, this.pArmy);
    this._thin(this.hosts.e, this.eArmy);
    this.shake = this.tactic === 'ferocious' ? 0.5 : 0.25;
    sound.playSwordClang(Math.random() < 0.38);

    const cx = W * (0.5 + this.line * 0.2);
    for (let i = 0; i < 5; i++) {
      this.smoke.push({
        x: cx + (Math.random() - 0.5) * 420, y: lerp(GROUND.top + 20, GROUND.bottom, Math.random()),
        vx: (Math.random() - 0.5) * 40, vy: -8 - Math.random() * 14, r: 22 + Math.random() * 26, grow: 26,
        life: 1.5 + Math.random(), max: 2.5
      });
    }
    const volley = (n, side) => {
      for (let i = 0; i < n; i++) {
        const from = side > 0 ? W * (-0.02 + Math.random() * 0.22) : W * (0.8 + Math.random() * 0.22);
        this.arrows.push({ x0: from, x1: cx + side * (90 + Math.random() * 330), y0: H * 0.72, y1: lerp(GROUND.top, GROUND.bottom, Math.random()) - 10, t: -Math.random() * 0.35, dur: 0.95 + Math.random() * 0.2, h: 330 + Math.random() * 90 });
      }
    };
    if (this.pArmy.soldiers > 3) volley(this.robinBoost ? 16 : 5, 1);
    if (this.eArmy.soldiers > 3) volley(5, -1);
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

  _shareNow() {
    const lead = this.playerLord.leadership + (this.robinBoost ? 2.5 : 0);
    const p = this._power(this.pArmy, lead, this.playerWall), e = this._power(this.eArmy, this.enemyLeadership, this.enemyWall);
    return p / Math.max(1, p + e);
  }

  step(dt) {
    this.t += dt;
    this.shake = Math.max(0, this.shake - dt * 2);
    this.line += ((this._shareNow() - 0.5) * 1.6 - this.line) * Math.min(1, dt * 1.6);
    for (const host of [this.hosts.p, this.hosts.e]) {
      const leaving = this.finished && (this.outcome.won ? host.side === -1 : host.side === 1);
      for (const u of host.units) u.off = leaving ? u.off + dt * 260 : Math.max(0, u.off - dt * (u.kind === 'horse' ? 420 : 330));
    }
    if (this.finished && this.outcome.won) this.glow = Math.min(1, this.glow + dt * 0.7);
    for (const f of this.fallen) f.t += dt;
    for (const a of this.arrows) a.t += dt;
    this.arrows = this.arrows.filter(a => a.t < a.dur + 0.5);
    for (const b of this.boulders) {
      b.t += dt;
      if (b.t >= b.dur) {
        this.shake = Math.max(this.shake, 0.4);
        for (let i = 0; i < 7; i++) this.smoke.push({ x: b.x1 + (Math.random() - 0.5) * 70, y: H * 0.8 + (Math.random() - 0.5) * 24, vx: (Math.random() - 0.5) * 90, vy: -30 - Math.random() * 60, r: 18, grow: 44, life: 1.3, max: 1.3 });
      }
    }
    this.boulders = this.boulders.filter(b => b.t < b.dur);
    for (const s of this.smoke) { s.x += s.vx * dt; s.y += s.vy * dt; s.r += s.grow * dt; s.life -= dt; }
    this.smoke = this.smoke.filter(s => s.life > 0).slice(-70);

    if (this.finished) {
      this.finishTimer -= dt;
      if (this.finishTimer <= 0 && this.onComplete) {
        const cb = this.onComplete; this.onComplete = null;
        cb(this.outcome);
      }
      return;
    }
    this.roundTimer += dt;
    if (this.roundTimer >= ROUND) { this.roundTimer = 0; this._clashRound(); }
  }

  _drawUnit(g, u, side, x, dead = 0) {
    const horse = u.kind === 'horse';
    const img = dyeCloth(this.art[u.art], side === 1 ? this.playerLord.color : this.enemyColor);
    if (!img) return;
    const y = lerp(GROUND.top, GROUND.bottom, u.depth), size = lerp(0.62, 1, u.depth);
    const h = (horse ? 268 : 222) * size, w = h * imgW(img) / imgH(img);
    const moving = !dead && (u.off > 0 || (horse && side === 1 && this.tactic !== 'stand'));
    const gait = Math.sin(this.t * (horse ? 11 : 9) + u.ph);
    const jab = !dead && !this.finished && !horse && u.back < 110 ? Math.max(0, Math.sin(this.t * 5 + u.ph)) : 0;
    if (dead < 0.5) softShadow(g, x, y - 2, w * (horse ? 0.4 : 0.34), h * 0.055, 0.55 * (1 - dead * 2), '16, 17, 8');
    g.save();
    g.translate(x + side * jab * 13 * size, y - (moving ? Math.abs(gait) * (horse ? 8 : 4) * size : 0));
    g.scale(side, 1);
    if (dead) {
      const f = Math.min(1, dead * 2.4), e = f * f * (3 - 2 * f);
      g.globalAlpha = clamp(3.4 - dead * 1.1, 0, 1);
      if (horse) { g.translate(0, h * 0.10 * e); g.rotate(-e * 0.9); g.globalAlpha *= 1 - e * 0.35; } else { g.translate(0, -h * 0.04 * e); g.rotate(-e * 1.45); }
    } else g.rotate((jab * 5 + (moving ? gait * (horse ? 1.6 : 1.2) : 0)) * Math.PI / 180);
    g.drawImage(img, -w * (horse ? 0.5 : 0.44), -h, w, h);
    g.restore();
  }

  getHud() {
    const men = a => `${a.soldiers} ${a.soldiers === 1 ? 'soldier' : 'soldiers'}, ${a.knights} ${a.knights === 1 ? 'knight' : 'knights'}${a.catapults ? `, ${a.catapults} ${a.catapults === 1 ? 'catapult' : 'catapults'}` : ''}`;
    const wall = w => `Walls +${Math.round(w * 0.5)}%`;
    const extra = this.enemyWall ? `${wall(this.enemyWall)} for them` : this.playerWall ? `${wall(this.playerWall)} for you` : this.robinBoost ? 'Sherwood archers with you' : 'Who is winning';
    return {
      left: { title: this.playerLord.short, sub: men(this.pArmy) },
      mid: { title: `Battle for ${this.territoryName}`, sub: extra, tug: { v: this._shareNow(), a: this.playerLord.color, b: this.enemyColor } },
      right: { title: this.enemyName, sub: men(this.eArmy) },
      banner: this.banner
    };
  }

  render() {
    const amiga = this.artMode === 'amiga';
    const g = this.view.begin(amiga);
    g.imageSmoothingEnabled = !(amiga && this.mode !== 'field'); // the siege plate is already pixels
    g.save();
    g.translate((Math.random() - 0.5) * 12 * this.shake, (Math.random() - 0.5) * 9 * this.shake);
    drawBackdrop(g, amiga ? this.bgAmiga : this.bgHd, '#3d4d35', amiga ? 0 : 10);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = amiga ? 'medium' : 'high';

    const list = this.fallen.map(f => ({ d: f.depth - 0.02, draw: () => this._drawUnit(g, f, f.side, f.x, Math.max(0.01, f.t)) }));
    for (const host of [this.hosts.e, this.hosts.p]) {
      for (const u of host.units) if (u.alive) list.push({ d: u.depth, draw: () => this._drawUnit(g, u, host.side, this._unitX(host, u)) });
    }
    list.sort((a, b) => a.d - b.d).forEach(o => o.draw());

    for (const s of this.smoke) puff(g, s.x, s.y, s.r, '176, 158, 122', s.life / s.max * 0.26);
    g.strokeStyle = 'rgba(38, 29, 20, 0.85)';
    g.lineWidth = amiga ? 4 : 1.8;
    for (const a of this.arrows) {
      if (a.t < 0) continue;
      const pos = u => [lerp(a.x0, a.x1, u), lerp(a.y0, a.y1, u) - Math.sin(u * Math.PI) * a.h];
      const u = Math.min(1, a.t / a.dur), [x, y] = pos(u), [px, py] = pos(u - 0.02);
      const n = Math.hypot(x - px, y - py) || 1;
      g.globalAlpha = a.t > a.dur ? 1 - (a.t - a.dur) * 2 : 1;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x - (x - px) / n * 30, y - (y - py) / n * 30); g.stroke();
    }
    g.globalAlpha = 1;
    for (const b of this.boulders) {
      if (!ready(this.boulderHd)) break;
      const u = b.t / b.dur, x = lerp(b.x0, b.x1, u), y = lerp(H * 0.6, H * 0.8, u) - Math.sin(u * Math.PI) * H * 0.42;
      g.save(); g.translate(x, y); g.rotate(b.t * 6); g.drawImage(this.boulderHd, -15, -15, 30, 30); g.restore();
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
    if (!amiga) vignette(g, 0.4);
    g.restore();
    if (amiga) this.inks.apply(g);
    this.view.end();
  }
}
