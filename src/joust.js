import { sound } from './audio.js';
import { W, H, clamp, SceneView, loadImage, ready, drawBackdrop, softShadow, puff, vignette, dyeCloth } from './stage.js';

// First-person joust. The rider, his horse and his lance are separate cut-outs of the game's own paintings,
// so he can be thrown from the saddle without taking the horse with him.
const SPRITE = { w: 400, h: 1006, axisX: 262, bossX: 351, bossY: 468, chestX: 262, chestY: 720 };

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
    this.riderHd = loadImage('/art/hd/sprites/joust_rider.png');
    this.horseHd = loadImage('/art/hd/sprites/joust_horse.png');
    this.horseBareHd = loadImage('/art/hd/sprites/joust_horse_bare.png');
    this.lanceHd = loadImage('/art/hd/sprites/joust_lance_hd.png');
    this.knightAmiga = loadImage('/art/amiga/sprites/joust_knight_amiga.png');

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
    this.shake = 0;
    this.flash = 0;
    this.outcome = null;
    this.bannerMsg = '';
    this.aimX = this.targetAimX = 0.08;
    this.aimY = this.targetAimY = -0.05;
    this.keys = {};
    this.particles = [];
    this.dust = [];
    this.fall = null;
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
    const aim = this.artMode === 'amiga' ? 'Aim for the cross on his shield.' : 'Hold your lance on the gold boss of his shield.';
    this.phase = 'charging';
    this.z = 1;
    this.hoofTimer = 0;
    this.particles = [];
    this.dust = [];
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
    const prog = 1 - this.z;
    const near = Math.pow(prog, 1.8);
    const amiga = this.artMode === 'amiga';
    const past = this.phase === 'impact' && !this.outcome ? Math.pow(this.impactT * 1.5, 1.6) : 0;
    const h = H * (amiga ? 0.15 + near * 0.62 : 0.15 + near * 0.93) * (1 + past * 0.5);
    const x = W * (0.552 - near * 0.012) - past * 520;
    const feet = H * (0.555 + near * 0.375) + past * 90;
    const w = h * (amiga ? 0.56 : SPRITE.w / SPRITE.h);
    const bob = this.phase === 'charging' ? Math.abs(Math.sin(this.gallop)) * (2 + near * 13) : 0;
    const at = (sx, sy) => ({ x: x + (sx - SPRITE.axisX) / SPRITE.h * h, y: feet - bob - (1 - sy / SPRITE.h) * h });
    const boss = amiga ? { x: x + w * 0.14, y: feet - bob - h * 0.67 } : at(SPRITE.bossX, SPRITE.bossY);
    const chest = amiga ? { x, y: feet - bob - h * 0.3 } : at(SPRITE.chestX, SPRITE.chestY);
    return { x, feet, h, w, near, bob, boss, chest };
  }

  _camera() {
    const riding = this.phase === 'charging' || this.phase === 'impact' || this.phase === 'done';
    const prog = 1 - this.z;
    return {
      zoom: riding ? 1 + prog * 0.12 : 1,
      dy: this.phase === 'charging' ? Math.sin(this.gallop) * 5 : 0
    };
  }

  // The same transform the picture is drawn with, so what you see is what you hit.
  _onScreen(p) {
    const c = this._camera();
    return { x: W / 2 + (p.x - W / 2) * c.zoom, y: H / 2 + c.dy + (p.y - H / 2) * c.zoom };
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
        life: 0.75 + Math.random() * 0.7
      });
    }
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
      this.fall = { x: 0, y: 0, vx: 150, vy: -300, rot: 0 };
      this.hitStop = 0.09; this.shake = 1.1; this.flash = 0.8;
      sound.playLanceCrash(true);
      this._splinters(boss.x, boss.y, 44);
      this._splinters(boss.x, boss.y, 14, true);
      this.bannerMsg = `A perfect strike! ${this.opponent.short} is thrown from the saddle!`;
      this.outcome = { result: 'win', won: true, message: `With a thunderous strike on the shield, you unhorse ${this.opponent.name}!` };
      this.impactTimer = 2.6;
      return;
    }

    if (dist > glance * 0.75 && Math.hypot((tip.x - chest.x) / 72, (tip.y - chest.y) / 135) < 1) {
      sound.playLanceCrash(false);
      sound.playCrowdCheer(true);
      this.shake = 1; this.flash = 0.5;
      this._splinters(tip.x, tip.y, 24);
      this.bannerMsg = 'Foul blow! You struck his horse and are banished in disgrace!';
      this.outcome = { result: 'disgraced', won: false, message: 'Because you killed a horse you are banished from the tournament!' };
      this.impactTimer = 2.6;
      return;
    }

    if (dist > glance && Math.random() < clamp((eSkill - pSkill) * 0.07 + 0.32, 0.15, 0.68)) {
      this.playerUnhorsed = true;
      this.hitStop = 0.08; this.shake = 1.25; this.flash = 0.7;
      sound.playLanceCrash(true);
      this._splinters(W / 2, H / 2, 36);
      this.bannerMsg = `${this.opponent.short}’s lance finds your shield. You are unhorsed!`;
      this.outcome = { result: 'lose', won: false, message: `${this.opponent.name} shatters his lance squarely against your breastplate and unhorses you!` };
      this.impactTimer = 2.5;
      return;
    }

    if (dist <= glance) {
      sound.playLanceCrash(false);
      this.shake = 0.65; this.flash = 0.35;
      this._splinters(tip.x, tip.y, 24);
      this.playerHits++;
      this.bannerMsg = 'A glancing blow on his shield. One point to you.';
    } else if (Math.random() < 0.55) {
      sound.playLanceCrash(false);
      this.shake = 0.5;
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
    this.t += dt;
    this.shake = Math.max(0, this.shake - dt * 2.4);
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

    for (const p of this.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 680 * dt; p.rot += p.vr * dt; p.life -= dt; }
    this.particles = this.particles.filter(p => p.life > 0);
    for (const d of this.dust) { d.x += d.vx * dt; d.y += d.vy * dt; d.r += d.grow * dt; d.life -= dt; }
    this.dust = this.dust.filter(d => d.life > 0).slice(-60);

    if (this.phase === 'charging') {
      const prog = 1 - this.z;
      this.z -= (0.25 + prog * 0.27) * dt;
      this.gallop += dt * (13 + prog * 6);
      this.hoofTimer -= dt;
      if (this.hoofTimer <= 0) {
        this.hoofTimer = 0.24 - prog * 0.08;
        sound.playHooves(0.55 + prog * 0.45, 0.92 + prog * 0.22);
        const n = this._knight();
        for (let i = 0; i < 4; i++) {
          this.dust.push({
            x: n.x + (Math.random() - 0.5) * n.w * 0.7, y: n.feet - Math.random() * 8,
            vx: (Math.random() - 0.5) * 60, vy: -10 - Math.random() * 24,
            r: 5 + n.near * 30, grow: 14 + n.near * 26, life: 0.7 + Math.random() * 0.4, max: 1.1
          });
        }
      }
      if (this.z <= 0) { this.z = 0; this._evaluateImpact(); }
    } else if (this.phase === 'impact') {
      this.impactT += dt;
      if (this.fall) {
        const f = this.fall;
        f.vy += 760 * dt;
        f.x += f.vx * dt; f.y += f.vy * dt;
        f.rot = Math.min(1.5, f.rot + dt * 1.9);
        if (f.y > 150) {
          if (!f.down) {
            f.down = true;
            sound.playHitFlesh();
            const n = this._knight();
            for (let i = 0; i < 12; i++) this.dust.push({ x: n.x + f.x + (Math.random() - 0.5) * 220, y: n.feet - 6, vx: (Math.random() - 0.5) * 130, vy: -20 - Math.random() * 40, r: 26, grow: 50, life: 1.1, max: 1.1 });
          }
          f.y = 150; f.vy = 0; f.vx *= 0.86; f.rot = 1.5;
        }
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

    if (this.artMode === 'amiga') {
      if (!ready(this.knightAmiga)) return;
      const fw = this.knightAmiga.naturalWidth / 6, fh = this.knightAmiga.naturalHeight;
      const fi = this.phase === 'charging' ? Math.floor(this.gallop * 0.8) % 5 : 0;
      g.save();
      if (this.fall) { g.translate(k.x + this.fall.x, k.feet - k.h * 0.4 + this.fall.y); g.rotate(this.fall.rot); g.translate(-k.x, -(k.feet - k.h * 0.4)); }
      g.drawImage(this.knightAmiga, fi * fw, 0, fw, fh, k.x - k.w / 2, k.feet - k.h - k.bob, k.w, k.h);
      g.restore();
      return;
    }

    const rider = dyeCloth(this.riderHd, this.opponent.color || '#9c2424');
    if (!rider || !ready(this.horseHd)) return;
    const s = k.h / SPRITE.h;
    const put = (img) => g.drawImage(img, -SPRITE.axisX * s, -k.h, SPRITE.w * s, k.h);
    g.save();
    g.translate(k.x, k.feet - k.bob);
    if (this.phase === 'charging') g.rotate(Math.sin(this.gallop) * 0.02);
    if (!this.fall) {
      put(rider); put(this.horseHd);
    } else {
      // The riderless horse canters off to the left while the knight comes down behind it.
      const run = this.impactT;
      g.save();
      g.translate(this.fall.x + 40, this.fall.y - k.h * 0.42);
      g.rotate(this.fall.rot);
      g.translate(0, k.h * 0.52);
      put(rider);
      g.restore();
      g.translate(-run * run * 230, run * run * 34 - Math.abs(Math.sin(run * 11)) * 12);
      g.scale(1 + run * 0.22, 1 + run * 0.22);
      put(this.horseBareHd);
    }
    g.restore();
  }

  _drawLance(g) {
    const tip = this._tip();
    const bx = W * 0.9, by = H * 1.1;
    const dist = Math.hypot(bx - tip.x, by - tip.y), ang = Math.atan2(by - tip.y, bx - tip.x);
    if (this.artMode === 'amiga') {
      g.save(); g.translate(tip.x, tip.y); g.rotate(ang);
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
      g.drawImage(this.lanceHd, 0, -h / 2, len, h);
      g.restore();
    }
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
      banner: this.bannerMsg || 'Click, tap or press Space to lower your lance and charge.'
    };
  }

  render() {
    const amiga = this.artMode === 'amiga';
    const g = this.view.begin(amiga);
    g.save();
    const c = this._camera();
    const jx = (Math.random() - 0.5) * 26 * this.shake, jy = (Math.random() - 0.5) * 26 * this.shake;
    g.translate(W / 2 + jx, H / 2 + c.dy + jy);
    if (this.playerUnhorsed) { const f = Math.min(1, this.impactT * 0.9); g.rotate(f * 0.62); g.translate(0, f * 60); g.scale(1 + f * 0.35, 1 + f * 0.35); }
    g.scale(c.zoom, c.zoom);
    g.translate(-W / 2, -H / 2);
    drawBackdrop(g, amiga ? this.bgAmiga : this.bgHd, '#4e7844', amiga ? 0 : 22);
    this._drawKnight(g);
    g.restore();

    for (const p of this.particles) {
      g.save();
      g.translate(p.x, p.y); g.rotate(p.rot);
      g.globalAlpha = clamp(p.life, 0, 1);
      g.fillStyle = p.col;
      g.fillRect(-p.len / 2, -p.thick / 2, p.len, p.thick);
      g.restore();
    }
    if (!this.playerUnhorsed && this.phase !== 'done') this._drawLance(g);
    if (!amiga) vignette(g, 0.42);
    if (this.flash > 0) { g.fillStyle = `rgba(255, 240, 200, ${this.flash * 0.3})`; g.fillRect(0, 0, W, H); }
    this.view.end();
  }
}
