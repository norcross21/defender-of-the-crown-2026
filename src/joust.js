import { sound } from './audio.js';
import { W, H, clamp, SceneView, loadImage, ready, drawBackdrop, softShadow, puff, vignette, dyeCloth, AmigaInks, LISTS_INKS } from './stage.js';
import { Cine, Debris } from './cine.js';

// First-person joust. The knight gallops in two paintings, one for each leading leg. When he is struck, a third
// shows him thrown and a fourth his riderless horse, so he leaves the saddle without taking the horse with him.
// axis: the middle of his helmet. boss: the middle of his shield. chest: his horse's chest.
const SPRITE = { h: 991, axisX: 330, bossX: 465, bossY: 243, chestX: 370, chestY: 600, half: 300 };

// The two riders pass left side to left side with the barrier between them, so he keeps to the far lane.
// vx, vy: where the lanes meet on the horizon. x, y, h: how far left and down he stands, and how tall, at full size (s = 1).
// near: his size as the lances meet. eye: where you are looking by then, and how closely.
const LANE = {
  hd: { vx: 689, vy: 367, x: 579, y: 312, h: 545, far: 0.19, near: 0.75, eye: { x: 440, y: 346, zoom: 1.42 } },
  amiga: { vx: 610, vy: 453, x: 300, y: 292, h: 460, far: 0.2, near: 0.8, eye: { x: 520, y: 412, zoom: 1.24 } }
};
const RAIL = { x: 200, y: 373, w: 492.6, h: 323.2 }; // the painted barrier, cut out so that he can ride behind it
// The same barrier on the 1986 plate (320×200).
const WALL = [[147, 137], [153, 137], [153, 150], [149, 170], [147, 200], [119, 200], [131, 172], [142, 148]];

export class JoustGame {
  constructor(canvas, opts) {
    this.view = new SceneView(canvas, 820);
    this.canvas = canvas;
    this.playerLord = opts.playerLord;
    this.opponent = opts.opponent;
    this.stakesText = opts.stakesText;
    this.artMode = opts.artMode || 'hd';
    this.onComplete = opts.onComplete;

    this.bgHd = loadImage('/art/hd/joust.jpg');
    this.bgAmiga = loadImage('/art/amiga/charge.png');
    const art = n => loadImage(`/art/hd/sprites/fig_joust_${n}.webp`);
    this.knights = [art('knight1'), art('knight2')];
    this.bareHorse = art('bare');
    this.thrown = art('thrown');
    this.rail = art('rail');
    this.lanceHd = loadImage('/art/hd/sprites/joust_lance_hd.png');
    this.inks = new AmigaInks(LISTS_INKS, [this.opponent.color || '#9c2424'], 1.3);

    this.phase = 'ready';
    this.pass = 1;
    this.maxPasses = 3;
    this.playerHits = 0;
    this.enemyHits = 0;
    this.z = 1;
    this.t = 0;
    this.gallop = 0;
    this.impactT = 0;
    this.impactTimer = 0;
    this.hitStop = 0;
    this.hoofTimer = 0;
    this.cine = new Cine();
    this.debris = new Debris();
    this.broken = null;     // your lance, once it has shattered
    this.flash = 0;
    this.outcome = null;
    this.bannerMsg = '';
    this.keys = {};
    this.particles = [];
    this.dust = [];
    this.fall = null;
    // A lance held where it starts still finds the edge of his shield.
    this.phase = 'charging'; this.z = 0; const b = this._onScreen(this._knight().boss); this.z = 1; this.phase = 'ready';
    this.aimX = this.targetAimX = (b.x + 70 - W / 2) / (W * 0.34);
    this.aimY = this.targetAimY = (b.y + 34 - H / 2) / (H * 0.34);
    this.playerUnhorsed = false;
    this.enemyUnhorsed = false;

    this._onKeyDown = e => {
      this.keys[e.code] = true;
      if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); this.startCharge(); }
      if (e.code.startsWith('Arrow')) e.preventDefault();
    };
    this._onKeyUp = e => { this.keys[e.code] = false; };
    this._onMove = e => {
      const p = this.view.toScene(e);
      this.targetAimX = clamp((p.x - W / 2) / (W * 0.34), -0.85, 0.85);
      this.targetAimY = clamp((p.y - H / 2) / (H * 0.34), -0.95, 0.95);
    };
    this._onDown = e => { this._onMove(e); this.startCharge(); };
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    canvas.addEventListener('pointermove', this._onMove);
    canvas.addEventListener('pointerdown', this._onDown);
  }

  destroy() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    this.canvas.removeEventListener('pointermove', this._onMove);
    this.canvas.removeEventListener('pointerdown', this._onDown);
  }

  startCharge() {
    if (this.phase !== 'ready') return;
    const aim = 'Hold your lance on the lion of his shield.';
    this.phase = 'charging';
    this.z = 1;
    this.hoofTimer = 0;
    this.particles = [];
    this.dust = [];
    this.broken = null;
    this.braced = false;
    this.bannerMsg = this.pass > this.maxPasses
      ? `The deciding pass! ${aim}`
      : `Pass ${this.pass}. ${aim}`;
    sound.playHorn([67, 71, 74, 79]);
  }

  forfeit() {
    if (!this.onComplete) return;
    const cb = this.onComplete; this.onComplete = null;
    const res = this.ifLeft();
    this.phase = 'done';
    cb(res);
  }

  // How the fight ends if the player walks away this instant. Changes nothing.
  ifLeft() {
    return this.outcome || { result: 'lose', won: false, message: `You ride out of the lists. The field belongs to ${this.opponent.name}.` };
  }

  // Where the opponent stands on the painting, before the camera moves.
  _knight() {
    const near = Math.pow(1 - this.z, 1.8), L = LANE[this.artMode === 'amiga' ? 'amiga' : 'hd'];
    const past = this.phase === 'impact' && (!this.outcome || this.playerUnhorsed) ? Math.pow(this.impactT * 1.3, 1.7) : 0;
    const p = this._lane(L.far + near * (L.near - L.far) + past);
    const w = p.h * 0.63;
    const bob = this.phase === 'charging' ? Math.abs(Math.sin(this.gallop)) * (2 + near * 8) : 0;
    const at = (sx, sy) => ({ x: p.x + (sx - SPRITE.axisX) / SPRITE.h * p.h, y: p.feet - bob - (1 - sy / SPRITE.h) * p.h });
    const boss = at(SPRITE.bossX, SPRITE.bossY), chest = at(SPRITE.chestX, SPRITE.chestY);
    return { ...p, w, near, bob, boss, chest };
  }

  // The far lane in perspective: s is his size.
  _lane(s) {
    const L = LANE[this.artMode === 'amiga' ? 'amiga' : 'hd'];
    return { s, x: L.vx - L.x * s, feet: L.vy + L.y * s, h: L.h * s };
  }

  // Your head turns to follow him as he comes up on your left.
  _camera() {
    const riding = this.phase === 'charging' || this.phase === 'impact' || this.phase === 'done';
    const prog = riding ? 1 - this.z : 0, e = Math.pow(prog, 1.5), eye = LANE[this.artMode === 'amiga' ? 'amiga' : 'hd'].eye;
    return {
      zoom: 1 + (eye.zoom - 1) * e, x: W / 2 + (eye.x - W / 2) * e, y: H / 2 + (eye.y - H / 2) * e,
      dy: this.phase === 'charging' ? Math.sin(this.gallop) * (4 + prog * 7) : 0
    };
  }

  // The same transform the picture is drawn with, so what you see is what you hit.
  _onScreen(p) {
    const c = this._camera();
    return { x: W / 2 + (p.x - c.x) * c.zoom, y: H / 2 + c.dy + (p.y - c.y) * c.zoom };
  }

  _tip() { return { x: W / 2 + this.aimX * W * 0.34, y: H / 2 + this.aimY * H * 0.34 }; }

  _splinters(x, y, count, gold = false) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, sp = 140 + Math.random() * 480;
      this.particles.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 140,
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 20,
        len: 9 + Math.random() * 26, thick: 2 + Math.random() * 3.5,
        col: gold ? '#e9c465' : ['#c9a268', '#8f6233', '#5d3a1b'][i % 3],
        grow: i % 6 ? 1.2 : 5, // a few come straight at you
        life: 0.75 + Math.random() * 0.7
      });
    }
  }

  // The lance shatters: the front half spins away and you are left holding a stump.
  _shatter(x, y) {
    this.broken = { x, y, vx: -120 - Math.random() * 120, vy: -420, rot: 0, vr: -5.5 - Math.random() * 2, t: 0 };
    this.debris.light(x, y, 270, '255, 226, 160', 0.2);
    this.debris.sparks(x, y, 26, '#ffe6a0', 1.4);
  }

  _evaluateImpact() {
    const k = this._knight();
    const boss = this._onScreen(k.boss), chest = this._onScreen(k.chest), tip = this._tip();
    const dist = Math.hypot(tip.x - boss.x, tip.y - boss.y);
    const pSkill = this.playerLord.jousting, eSkill = this.opponent.jousting;
    const sweet = 40 + pSkill * 2.4;
    const glance = 92 + pSkill * 3.4;
    this.phase = 'impact';
    this.impactT = 0;

    if (dist <= sweet) {
      this.enemyUnhorsed = true;
      this.fall = { x: 0, y: 0, vx: 120, vy: -200, rot: 0 };
      this.hitStop = 0.07; this.flash = 0.8;
      this.cine.jolt(1.15, 0.09); this.cine.slow(0.26, 1.5, true);
      this._shatter(boss.x, boss.y);
      sound.playLanceCrash(true); sound.playThud(1.1);
      this._splinters(boss.x, boss.y, 44);
      this._splinters(boss.x, boss.y, 14, true);
      this.bannerMsg = `A perfect strike! ${this.opponent.short} is thrown from the saddle!`;
      this.outcome = { result: 'win', won: true, message: `With a thunderous strike on the shield, you unhorse ${this.opponent.name}!` };
      this.impactTimer = 2.6;
      return;
    }

    if (dist > glance * 0.75 && Math.hypot((tip.x - chest.x) / 56, (tip.y - chest.y) / 100) < 1) {
      sound.playLanceCrash(false);
      sound.playCrowdCheer(true);
      this.cine.jolt(1); this.cine.slow(0.4, 0.7, true); this.flash = 0.5;
      this._shatter(tip.x, tip.y);
      this._splinters(tip.x, tip.y, 24);
      this.bannerMsg = 'Foul blow! You struck his horse and are banished in disgrace!';
      this.outcome = { result: 'disgraced', won: false, message: 'Because you killed a horse you are banished from the tournament!' };
      this.impactTimer = 2.6;
      return;
    }

    if (dist > glance && Math.random() < clamp((eSkill - pSkill) * 0.07 + 0.32, 0.15, 0.68)) {
      this.playerUnhorsed = true;
      this.hitStop = 0.08; this.flash = 0.7;
      this.cine.jolt(1.3, 0.12); this.cine.slow(0.4, 0.9, true); this.cine.pain = 1.4;
      sound.playLanceCrash(true); sound.playThud(1.2);
      this._splinters(W / 2, H / 2, 36);
      this.bannerMsg = `${this.opponent.short}’s lance finds your shield. You are unhorsed!`;
      this.outcome = { result: 'lose', won: false, message: `${this.opponent.name} shatters his lance squarely against your breastplate and unhorses you!` };
      this.impactTimer = 2.5;
      return;
    }

    if (dist <= glance) {
      sound.playLanceCrash(false); sound.playThud(0.7);
      this.cine.jolt(0.75); this.flash = 0.35;
      this._shatter(tip.x, tip.y);
      this._splinters(tip.x, tip.y, 24);
      this.playerHits++;
      this.bannerMsg = 'A glancing blow on his shield. One point to you.';
    } else if (Math.random() < 0.55) {
      sound.playLanceCrash(false); sound.playThud(0.8);
      this.cine.jolt(0.9, 0.07); this.cine.pain = 0.9;
      this._splinters(W * 0.42, H * 0.62, 26);
      this.enemyHits++;
      this.bannerMsg = `Your lance goes wide and ${this.opponent.short} clips your shield. One point to him.`;
    } else {
      sound.playCrowdCheer(true);
      this.bannerMsg = 'Both lances go wide.';
    }
    this.impactTimer = 1.7;
  }

  _nextPass() {
    const level = this.playerHits === this.enemyHits;
    // Level after three passes: one more to decide it.
    if (this.pass < this.maxPasses || (this.pass === this.maxPasses && level)) {
      this.pass++;
      this.z = 1;
      this.phase = 'ready';
      this.broken = null;
      this.bannerMsg = this.pass > this.maxPasses
        ? 'All square after three passes. One more will decide it: click, tap or press Space.'
        : `Pass ${this.pass} of ${this.maxPasses}. Click, tap or press Space to charge.`;
      return;
    }
    this.phase = 'done';
    const score = `${this.playerHits}–${this.enemyHits}`;
    const won = this.playerHits > this.enemyHits;
    const cb = this.onComplete; this.onComplete = null;
    cb?.({
      result: won ? 'win' : level ? 'draw' : 'lose', won,
      message: won ? `The judges give you the match on points (${score}) over ${this.opponent.name}!`
        : level ? `The judges cannot separate you and ${this.opponent.name} (${score}). Honours are even.`
          : `${this.opponent.name} takes the match on points (${score}).`
    });
  }

  step(dt) {
    dt = this.cine.time(dt);
    this.t += dt;
    this.flash = Math.max(0, this.flash - dt * 3.2);
    if (this.hitStop > 0) { this.hitStop -= dt; return; }

    const k = this.keys, spd = 1.25 * dt;
    if (k.ArrowLeft || k.KeyA) this.targetAimX = Math.max(-0.85, this.targetAimX - spd);
    if (k.ArrowRight || k.KeyD) this.targetAimX = Math.min(0.85, this.targetAimX + spd);
    if (k.ArrowUp || k.KeyW) this.targetAimY = Math.max(-0.95, this.targetAimY - spd);
    if (k.ArrowDown || k.KeyS) this.targetAimY = Math.min(0.95, this.targetAimY + spd);
    const sway = this.phase === 'charging' ? Math.max(0.03, 0.14 - this.playerLord.jousting * 0.011) : 0.014;
    const ease = Math.min(1, dt * 11);
    this.aimX += (this.targetAimX + Math.sin(this.t * 6.8) * sway - this.aimX) * ease;
    this.aimY += (this.targetAimY + Math.cos(this.t * 11.4) * sway * 1.2 - this.aimY) * ease;

    for (const p of this.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 680 * dt; p.rot += p.vr * dt; p.size = (p.size || 1) + p.grow * dt; p.life -= dt; }
    this.debris.step(dt);
    if (this.broken) { const b = this.broken; b.t += dt; b.x += b.vx * dt; b.y += b.vy * dt; b.vy += 900 * dt; b.rot += b.vr * dt; }
    this.particles = this.particles.filter(p => p.life > 0);
    for (const d of this.dust) { d.x += d.vx * dt; d.y += d.vy * dt; d.r += d.grow * dt; d.life -= dt; }
    this.dust = this.dust.filter(d => d.life > 0).slice(-60);

    if (this.phase === 'charging') {
      const prog = 1 - this.z;
      this.z -= (0.25 + prog * 0.27) * dt;
      this.gallop += dt * (13 + prog * 6);
      // Time stretches as the points come together: one last chance to steady your aim.
      if (this.z < 0.09 && !this.braced) { this.braced = true; this.cine.slow(0.5, 0.32); }
      this.hoofTimer -= dt;
      if (this.hoofTimer <= 0) {
        this.hoofTimer = 0.24 - prog * 0.08;
        sound.playHooves(0.55 + prog * 0.45, 0.92 + prog * 0.22);
        const n = this._knight();
        if (prog > 0.25) this.debris.dirt(W * (0.3 + Math.random() * 0.5), H * 1.02, 5, 0.6 + prog * 0.7, ['#6d5230', '#8a6b40', '#4d6328']);
        this.cine.jolt(0.1 + prog * 0.22, 0);
        for (let i = 0; i < 4; i++) {
          this.dust.push({
            x: n.x + (Math.random() - 0.5) * n.w * 0.7, y: n.feet - Math.random() * 8,
            vx: (Math.random() - 0.5) * 60, vy: -10 - Math.random() * 24,
            r: 4 + n.near * 20, grow: 10 + n.near * 18, life: 0.7 + Math.random() * 0.4, max: 1.1
          });
        }
      }
      if (this.z <= 0) { this.z = 0; this._evaluateImpact(); }
    } else if (this.phase === 'impact') {
      this.impactT += dt;
      if (this.fall) {
        const f = this.fall;
        f.vy += 460 * dt;
        f.x += f.vx * dt; f.y += f.vy * dt;
        f.rot = Math.min(1.5, f.rot + dt * 1.9);
        if (f.y > 90) {
          if (!f.down) {
            f.down = true;
            sound.playHitFlesh(); sound.playThud(1);
            this.cine.jolt(0.8);
            const n = this._knight();
            for (let i = 0; i < 12; i++) this.dust.push({ x: n.x + f.x + (Math.random() - 0.5) * 150, y: n.feet - 6, vx: (Math.random() - 0.5) * 130, vy: -20 - Math.random() * 40, r: 18, grow: 36, life: 1.1, max: 1.1 });
          }
          f.y = 90; f.vy = 0; f.vx *= 0.86; f.rot = 1.5;
        }
      }
      if (this.playerUnhorsed && this.impactT > 1 && !this.landed) {
        this.landed = true;
        this.cine.jolt(1.2); sound.playThud(1.2); sound.playHitFlesh();
        this.debris.dirt(W / 2, H * 1.02, 40, 1.5, ['#6d5230', '#8a6b40', '#4d6328']);
      }
      this.impactTimer -= dt;
      if (this.impactTimer <= 0) {
        if (this.outcome) {
          this.phase = 'done';
          const cb = this.onComplete; this.onComplete = null;
          cb?.(this.outcome);
        } else this._nextPass();
      }
    }
  }

  _drawKnight(g) {
    const k = this._knight();
    softShadow(g, k.x + k.h * 0.05, k.feet - k.h * 0.012, k.h * 0.24, k.h * 0.055, 0.62, '30, 21, 10');
    for (const d of this.dust) puff(g, d.x, d.y, d.r, '205, 178, 130', (d.life / d.max) * 0.4);

    const dye = img => dyeCloth(img, this.opponent.color || '#9c2424');
    const s = k.h / SPRITE.h, stride = Math.sin(this.gallop);
    g.save();
    g.translate(k.x, k.feet - k.bob);
    if (!this.fall) {
      const lead = this.phase === 'charging' && stride < 0 ? 1 : 0;
      const knight = dye(this.knights[lead]);
      if (knight) {
        if (this.phase === 'charging') { g.translate(0, -k.h * 0.5); g.rotate(Math.sin(this.gallop * 0.5) * 0.016); g.translate(0, k.h * 0.5); }
        g.drawImage(knight, -(lead ? 319 : SPRITE.axisX) * s, -k.h, knight.width * s, knight.height * s);
      }
    } else {
      // The riderless horse canters on past you while the knight comes down against the barrier.
      const run = this.impactT, thrown = dye(this.thrown), bare = dye(this.bareHorse), t = s * 0.93, b = s * 0.967;
      if (thrown) {
        g.save();
        g.translate(this.fall.x, this.fall.y - k.h * 0.68);
        g.rotate(this.fall.rot * 0.5);
        g.drawImage(thrown, -thrown.width * t / 2, -thrown.height * t * 0.45, thrown.width * t, thrown.height * t);
        g.restore();
      }
      const on = this._lane(k.s + run * run * 0.34), grow = on.h / k.h;
      g.translate(on.x - k.x, on.feet - k.feet - Math.abs(Math.sin(run * 11)) * 8);
      g.scale(grow, grow);
      if (bare) g.drawImage(bare, -340 * b, -bare.height * b, bare.width * b, bare.height * b);
    }
    g.restore();
    this._drawBarrier(g);
    if (this.pass === 1 && this.phase === 'charging') this._drawMark(g, k);
  }

  // The barrier stands between you, so it is drawn again over his horse's legs.
  _drawBarrier(g) {
    if (this.artMode !== 'amiga') { if (ready(this.rail)) g.drawImage(this.rail, RAIL.x, RAIL.y, RAIL.w, RAIL.h); return; }
    if (!ready(this.bgAmiga)) return;
    g.save();
    g.beginPath(); WALL.forEach(([x, y]) => g.lineTo(x * W / 320, y * H / 200)); g.closePath(); g.clip();
    drawBackdrop(g, this.bgAmiga, '#4e7844');
    g.restore();
  }

  // On the first pass, a mark on the spot to hit.
  _drawMark(g, k) {
    const amiga = this.view.pixel, r = Math.max(11, k.h * 0.085) + Math.sin(this.t * 7) * 2;
    g.save();
    if (!amiga) { g.shadowColor = 'rgba(30, 14, 0, 0.9)'; g.shadowBlur = 6; }
    g.strokeStyle = amiga ? '#ffff00' : 'rgba(255, 226, 130, 0.95)'; g.lineWidth = amiga ? 5 : 3.5;
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.35; g.beginPath(); g.arc(k.boss.x, k.boss.y, r, a, a + 0.87); g.stroke(); }
    g.restore();
  }

  _drawLance(g) {
    const tip = this._tip();
    const bx = W * 0.9, by = H * 1.1;
    const dist = Math.hypot(bx - tip.x, by - tip.y), ang = Math.atan2(by - tip.y, bx - tip.x);
    if (this.artMode === 'amiga') {
      g.save(); g.translate(tip.x, tip.y); g.rotate(ang);
      if (this.broken) { g.beginPath(); g.rect(dist * 0.46, -200, dist, 400); g.clip(); }
      for (const [y, h, c] of [[-1, 1, '#ccaa77'], [0, 1, '#885522']]) {
        g.fillStyle = c; g.beginPath(); g.moveTo(0, 0); g.lineTo(dist, y * 26); g.lineTo(dist, (y + h) * 26); g.closePath(); g.fill();
      }
      g.fillStyle = '#aaaaaa'; g.beginPath(); g.moveTo(dist * 0.78, -18); g.lineTo(dist * 0.88, -70); g.lineTo(dist * 0.88, 70); g.lineTo(dist * 0.78, 18); g.closePath(); g.fill();
      g.restore();
    } else if (ready(this.lanceHd)) {
      const len = dist * 1.1, h = len * this.lanceHd.naturalHeight / this.lanceHd.naturalWidth;
      g.save();
      g.translate(tip.x, tip.y);
      g.rotate(ang);
      g.shadowColor = 'rgba(14, 9, 4, 0.5)'; g.shadowBlur = 16; g.shadowOffsetY = 9;
      if (!this.broken) g.drawImage(this.lanceHd, 0, -h / 2, len, h);
      else {
        // The stump, driven back by the blow.
        const cut = 0.46, iw = this.lanceHd.naturalWidth, ih = this.lanceHd.naturalHeight, kick = Math.max(0, 1 - this.broken.t * 3) * 60;
        g.translate(kick, 0);
        g.drawImage(this.lanceHd, iw * cut, 0, iw * (1 - cut), ih, len * cut, -h / 2, len * (1 - cut), h);
        g.shadowColor = 'transparent';
        const e = h * 0.13;
        for (const [y, l, c] of [[-0.7, 34, '#b98a4e'], [-0.2, 58, '#e0bd84'], [0.3, 40, '#94652f'], [0.75, 22, '#c99c5e']]) {
          g.fillStyle = c; g.beginPath(); g.moveTo(len * cut + 3, (y - 0.32) * e); g.lineTo(len * cut - l, y * e * 1.3); g.lineTo(len * cut + 3, (y + 0.32) * e); g.closePath(); g.fill();
        }
      }
      g.restore();
      const b = this.broken;
      if (b && b.y < H * 1.3) {
        const iw = this.lanceHd.naturalWidth, ih = this.lanceHd.naturalHeight, l = len * 0.46, s = 1 + b.t * 0.5;
        g.save(); g.translate(b.x, b.y); g.rotate(ang + b.rot); g.scale(s, s);
        g.drawImage(this.lanceHd, 0, 0, iw * 0.46, ih, -l / 2, -h / 2, l, h);
        g.restore();
      }
    }
    if (this.phase === 'impact') return;
    g.save();
    g.strokeStyle = 'rgba(255, 238, 176, 0.9)';
    g.lineWidth = this.view.pixel ? 4 : 2;
    g.beginPath(); g.arc(tip.x, tip.y, 16, 0, Math.PI * 2);
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(tip.x + a * 9, tip.y + b * 9); g.lineTo(tip.x + a * 25, tip.y + b * 25); }
    g.stroke();
    g.restore();
  }

  getHud() {
    return {
      left: { title: this.playerLord.short, sub: `${this.playerHits} ${this.playerHits === 1 ? 'point' : 'points'}` },
      mid: { title: 'Ashby-de-la-Zouche', sub: `${this.pass > this.maxPasses ? 'Deciding pass' : `Pass ${this.pass} of ${this.maxPasses}`} · ${this.stakesText}` },
      right: { title: this.opponent.short, sub: `${this.enemyHits} ${this.enemyHits === 1 ? 'point' : 'points'}` },
      banner: this.bannerMsg || 'He rides the far side of the barrier. Click, tap or press Space to charge.'
    };
  }

  render() {
    const amiga = this.artMode === 'amiga';
    const g = this.view.begin(amiga);
    if (amiga) drawBackdrop(g, this.bgAmiga, '#4e7844'); // under the shaken picture, so no edge shows
    g.save();
    const c = this._camera();
    const j = this.cine.shift(26), jump = 1 + this.cine.punch * (amiga ? 0 : 1);
    g.translate(W / 2 + j.x, H / 2 + c.dy + j.y);
    if (this.playerUnhorsed) {
      // Thrown backwards: the world tips, and is drawn large enough that its corners never show.
      const f = Math.min(1, this.impactT * 0.95), a = f * f * 0.42, s = (Math.cos(a) + W / H * Math.sin(a)) * (1 + f * 0.1);
      g.rotate(a); g.scale(s, s);
    }
    g.scale(c.zoom * jump, c.zoom * jump);
    g.translate(-c.x, -c.y);
    const bg = amiga ? this.bgAmiga : this.bgHd;
    drawBackdrop(g, bg, '#4e7844', amiga ? 0 : 22);
    const rush = this.phase === 'charging' && !this.cine.calm ? 1 - this.z : 0;
    if (rush > 0.2 && !amiga && ready(bg)) {
      // The faster you ride, the more the lists smear away from the point you ride at.
      for (let i = 1; i <= 3; i++) {
        const s = 1 + i * 0.017 * rush;
        g.save(); g.globalAlpha = 0.3 * rush; g.translate(689, 367); g.scale(s, s); g.translate(-689, -367);
        drawBackdrop(g, bg, '#4e7844', 22); g.restore();
      }
    }
    this._drawKnight(g);
    g.restore();

    for (const p of this.particles) {
      g.save();
      g.translate(p.x, p.y); g.rotate(p.rot);
      g.scale(p.size || 1, p.size || 1);
      g.globalAlpha = clamp(p.life * 1.4, 0, 1);
      g.fillStyle = p.col;
      g.beginPath(); g.moveTo(-p.len / 2, 0); g.lineTo(-p.len * 0.2, -p.thick / 2); g.lineTo(p.len / 2, -p.thick * 0.2); g.lineTo(p.len * 0.3, p.thick / 2); g.closePath(); g.fill();
      g.restore();
    }
    if (!this.playerUnhorsed && this.phase !== 'done') this._drawLance(g);
    if (!amiga) vignette(g, 0.42);
    this.debris.draw(g, amiga);
    if (this.flash > 0) { g.fillStyle = `rgba(255, 240, 200, ${this.flash * 0.34})`; g.fillRect(0, 0, W, H); }
    if (this.landed) { g.fillStyle = `rgba(12, 6, 3, ${Math.min(0.86, (this.impactT - 1) * 1.1)})`; g.fillRect(0, 0, W, H); }
    this.cine.close(g, amiga);
    if (amiga) this.inks.apply(g);
    this.view.end();
  }
}
