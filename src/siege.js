import { sound } from './audio.js';

// 2026 Cinematic Catapult / Mangonel Fortress Siege Engine (60 FPS)
// Composites our 2026 normal-mapped weathered oak siege catapult (empty hollow cup!),
// real museum-grade oil-painted Saxon siege commander, dynamic loaded munition that actually
// leaves the cup on release, pure multi-layered blazing Greek Fireball (zero black blobs!),
// volumetric storm smoke, wall firelight, and crumbling masonry breaches!
export class SiegeGame {
  constructor(canvas, opts) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.castleName = opts.castleName;
    this.defenderName = opts.defenderName;
    this.defenderColor = opts.defenderColor || '#9c2424';
    this.playerArmy = opts.playerArmy;
    this.garrison = { ...opts.garrison };
    this.wallHp = opts.wallIntegrity ?? 100;
    this.artMode = opts.artMode || 'hd';
    this.onComplete = opts.onComplete;

    this.bgHd = new Image(); this.bgHd.src = '/art/hd/siege.jpg';
    this.bgAmiga = new Image(); this.bgAmiga.src = '/art/amiga/siege.png';

    this.catapultHd = new Image(); this.catapultHd.src = '/art/hd/sprites/siege_catapult.png'; // 3 crisp empty-cup frames!
    this.commanderHd = new Image(); this.commanderHd.src = '/art/hd/sprites/siege_commander.png'; // real 2026 oil-painted commander!
    this.boulderHd = new Image(); this.boulderHd.src = '/art/hd/sprites/siege_boulder.png';

    this.t = 0;
    this.day = 1;
    this.maxDays = 6;
    this.ammo = 'boulder';
    this.ammoStock = { boulder: 99, fire: 2 + (this.playerArmy.catapults || 1), disease: 2 };
    this.angle = 44;
    this.power = 0;
    this.powerDir = 1;
    this.charging = false;
    this.wind = (Math.random() - 0.5) * 12;
    this.plagued = false;
    this.armSpring = 0;
    this.recoil = 0;
    this.shake = 0;
    this.flash = 0;
    this.projectile = null;
    this.scars = [];
    this.fires = [];
    this.smoke = [];
    this.sparks = [];
    this.rubble = [];
    this.banner = 'CHOOSE MUNITION · HOLD TO CRANK THE TORSION ARM & RELEASE IN THE GREEN ZONE!';

    this.motes = Array.from({ length: 28 }, () => ({
      x: Math.random(), y: Math.random(), s: 0.5 + Math.random() * 1.4, p: Math.random() * 6.28
    }));

    this._onKeyDown = e => {
      if (e.code === 'Digit1') this.setAmmo('boulder');
      if (e.code === 'Digit2') this.setAmmo('fire');
      if (e.code === 'Digit3') this.setAmmo('disease');
      if (e.code === 'ArrowUp' || e.code === 'KeyW') this.angle = Math.min(64, this.angle + 2);
      if (e.code === 'ArrowDown' || e.code === 'KeyS') this.angle = Math.max(22, this.angle - 2);
      if (e.code === 'Space' && !e.repeat) { e.preventDefault(); this.beginCharge(); }
    };
    this._onKeyUp = e => {
      if (e.code === 'Space') { e.preventDefault(); this.releaseShot(); }
    };
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
  }

  destroy() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
  }

  setAmmo(kind) {
    if (this.projectile || this.ammoStock[kind] <= 0) return;
    this.ammo = kind;
    sound.playClick();
  }

  beginCharge() {
    if (this.projectile || this.day > this.maxDays) return;
    if (this.ammoStock[this.ammo] <= 0) this.ammo = 'boulder';
    this.charging = true;
    this.power = 0.08;
    this.powerDir = 1;
  }

  releaseShot() {
    if (!this.charging || this.projectile) return;
    this.charging = false;
    const pwr = this.power;
    this.power = 0;
    this.armSpring = 1.15; // Holds throwing arm dramatically upright against crossbar after launch!
    this.recoil = 1.0;
    if (this.ammo !== 'boulder') this.ammoStock[this.ammo]--;

    const rad = (this.angle * Math.PI) / 180;
    const rangeScore = Math.sin(2 * rad) * (0.44 + pwr * 0.86) + this.wind * 0.01;
    const targetZ = Math.max(0.35, Math.min(1.42, rangeScore));
    const hitCastle = targetZ >= 0.76 && targetZ <= 1.20;
    const destX = hitCastle ? (0.38 + Math.random() * 0.24 + this.wind * 0.008) : (targetZ < 0.76 ? 0.48 : 0.54);
    const destY = hitCastle ? (0.36 + (1.0 - targetZ) * 0.14) : (targetZ < 0.76 ? 0.61 : 0.21);

    this.projectile = {
      ammo: this.ammo,
      t: 0, dur: 1.40,
      startX: 0.46, startY: 0.66,
      destX, destY, targetZ, hitCastle,
      trailTimer: 0
    };
    sound.playCatapultLaunch();
    const W = this.canvas.width, H = this.canvas.height;
    for (let i = 0; i < 16; i++) {
      this.smoke.push({
        x: W * (0.36 + Math.random() * 0.20), y: H * 0.89,
        vx: (Math.random() - 0.5) * 55, vy: -14 - Math.random() * 32,
        r: 14 + Math.random() * 20, grow: 20, alpha: 0.34,
        col: [132, 126, 98], life: 1.15, maxLife: 1.15
      });
    }
    this.banner = `LOOSE! ${this.ammo.toUpperCase()} SOARING TOWARD ${this.castleName.toUpperCase()} CASTLE...`;
  }

  stormNow() {
    if (this.onComplete) {
      const cb = this.onComplete; this.onComplete = null;
      cb({ action: 'storm', wallIntegrity: Math.max(0, Math.round(this.wallHp)), garrison: this.garrison });
    }
  }

  retreatSiege() {
    if (this.onComplete) {
      const cb = this.onComplete; this.onComplete = null;
      cb({ action: 'retreat', wallIntegrity: Math.max(0, Math.round(this.wallHp)), garrison: this.garrison });
    }
  }

  _resolveImpact(proj) {
    const W = this.canvas.width, H = this.canvas.height;
    const ix = proj.destX * W, iy = proj.destY * H;

    sound.playSiegeImpact(proj.ammo);
    this.shake = proj.hitCastle ? 1.0 : 0.45;
    this.flash = proj.ammo === 'fire' ? 0.8 : proj.hitCastle ? 0.38 : 0.14;

    for (let i = 0; i < 24; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 25 + Math.random() * 115;
      const col = proj.ammo === 'disease'
        ? [88, 168, 72]
        : proj.ammo === 'fire'
          ? (i < 10 ? [255, 140, 42] : [48, 42, 38])
          : (i < 12 ? [168, 158, 142] : [72, 66, 58]);
      this.smoke.push({
        x: ix + (Math.random() - 0.5) * 24, y: iy + (Math.random() - 0.5) * 18,
        vx: Math.cos(ang) * spd + this.wind * 4,
        vy: Math.sin(ang) * spd * 0.6 - 48 - Math.random() * 55,
        r: 14 + Math.random() * 24, grow: 26, alpha: proj.ammo === 'fire' && i < 10 ? 0.78 : 0.52,
        col, life: 1.4 + Math.random() * 1.1, maxLife: 2.5, additive: proj.ammo === 'fire' && i < 10
      });
    }
    for (let i = 0; i < 28; i++) {
      const ang = -Math.PI * (0.1 + Math.random() * 0.8);
      const spd = 90 + Math.random() * 270;
      if (proj.ammo === 'boulder' || i % 2 === 0) {
        this.rubble.push({
          x: ix, y: iy, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd - 60,
          w: 4 + Math.random() * 7, h: 3 + Math.random() * 6,
          rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 14,
          col: i % 2 ? '#6e6a62' : '#4a4640', life: 1.0 + Math.random() * 0.7
        });
      }
      if (proj.ammo === 'fire' || proj.hitCastle) {
        this.sparks.push({
          x: ix, y: iy, vx: Math.cos(ang) * spd * 1.15, vy: Math.sin(ang) * spd - 80,
          col: proj.ammo === 'disease' ? '#a6ff78' : '#ffd875',
          life: 0.6 + Math.random() * 0.65
        });
      }
    }

    if (!proj.hitCastle) {
      this.banner = proj.targetZ < 0.76
        ? 'SHOT FELL SHORT ON THE SLOPE! HOLD SLIGHTLY LONGER TO REACH THE WALLS!'
        : 'SHOT SAILED OVER THE KEEP! RELEASE EARLIER IN THE GREEN POWER BAND!';
    } else if (proj.ammo === 'boulder') {
      const bonus = 1 + Math.min(0.6, ((this.playerArmy.catapults || 1) - 1) * 0.22);
      const dmg = Math.round((28 + Math.random() * 14) * bonus);
      this.wallHp = Math.max(0, this.wallHp - dmg);
      const menLost = Math.min(this.garrison.soldiers, 2 + Math.floor(Math.random() * 4));
      this.garrison.soldiers -= menLost;
      this.scars.push({ x: proj.destX, y: proj.destY, r: 15 + Math.random() * 14, seed: Math.random() * 10 });
      this.banner = this.wallHp <= 0
        ? `MASONRY SHATTERED! WALLS BREACHED — CLICK "STORM!" TO ASSAULT THE KEEP!`
        : `CRUSHING BOULDER HIT! WALL INTEGRITY −${dmg}% (${Math.round(this.wallHp)}% LEFT)!`;
    } else if (proj.ammo === 'fire') {
      const sLost = Math.min(this.garrison.soldiers, 6 + Math.floor(Math.random() * 6));
      const kLost = Math.min(this.garrison.knights, Math.random() < 0.45 ? 1 : 0);
      this.garrison.soldiers -= sLost;
      this.garrison.knights -= kLost;
      this.wallHp = Math.max(0, this.wallHp - 10);
      this.fires.push({ x: proj.destX, y: proj.destY, phase: Math.random() * 6.28 });
      this.banner = `GREEK FIRE ENGULFS THE RAMPARTS! −${sLost} SOLDIERS${kLost ? ' & −1 KNIGHT' : ''}!`;
    } else {
      this.plagued = true;
      const sLost = Math.min(this.garrison.soldiers, 5 + Math.floor(Math.random() * 5));
      this.garrison.soldiers -= sLost;
      this.banner = `PLAGUE MIASMA BLANKETS THE KEEP! DEFENDERS WEAKEN DAILY (−${sLost} MEN)!`;
    }

    this.day++;
    if (this.plagued && this.garrison.soldiers > 2) {
      this.garrison.soldiers = Math.max(2, this.garrison.soldiers - 4);
    }
    this.wind = Math.max(-6, Math.min(6, this.wind + (Math.random() - 0.5) * 3.5));
    if (this.day > this.maxDays && this.wallHp > 0) {
      this.banner = 'FINAL DAY OF BOMBARDMENT! CLICK "STORM!" TO ASSAULT THE FORTRESS!';
    }
  }

  step(dt) {
    this.t += dt;
    this.shake = Math.max(0, this.shake - dt * 2.1);
    this.flash = Math.max(0, this.flash - dt * 2.6);
    this.armSpring = Math.max(0, this.armSpring - dt * 0.95); // Stays visibly displaced upright while shot arcs!
    this.recoil = Math.max(0, this.recoil - dt * 2.4);

    if (this.charging) {
      this.power += dt * 0.54 * this.powerDir;
      if (this.power >= 1) { this.power = 1; this.powerDir = -1; }
      else if (this.power <= 0.08) { this.power = 0.08; this.powerDir = 1; }
    }

    const W = this.canvas.width, H = this.canvas.height;
    if (Math.random() < dt * (this.fires.length * 9 + this.scars.length * 3.5)) {
      const src = this.fires.length ? this.fires[Math.floor(Math.random() * this.fires.length)] : this.scars[Math.floor(Math.random() * this.scars.length)];
      if (src) {
        this.smoke.push({
          x: src.x * W + (Math.random() - 0.5) * 14, y: src.y * H - 6,
          vx: this.wind * 5 + (Math.random() - 0.5) * 14, vy: -24 - Math.random() * 22,
          r: 10 + Math.random() * 12, grow: 16, alpha: 0.34,
          col: [44, 38, 34], life: 2.1, maxLife: 2.1
        });
      }
    }

    if (this.projectile) {
      const pr = this.projectile;
      pr.t += dt;
      pr.trailTimer += dt;
      if (pr.trailTimer > 0.028) {
        pr.trailTimer = 0;
        const u = Math.min(1, pr.t / pr.dur);
        const px = (pr.startX + (pr.destX - pr.startX) * u) * W;
        const py = (pr.startY + (pr.destY - pr.startY) * u) * H - Math.sin(u * Math.PI) * H * 0.34;
        // Billowing dark soot trail + incandescent trailing embers for Greek Fire!
        this.smoke.push({
          x: px + (Math.random() - 0.5) * 6, y: py + (Math.random() - 0.5) * 6,
          vx: this.wind * 3 + (Math.random() - 0.5) * 16, vy: -12 - Math.random() * 14,
          r: pr.ammo === 'fire' ? 12 : 7, grow: 16,
          alpha: pr.ammo === 'fire' ? 0.55 : 0.35,
          col: pr.ammo === 'fire' ? [62, 48, 40] : pr.ammo === 'disease' ? [96, 198, 72] : [188, 180, 164],
          life: 0.65, maxLife: 0.65, additive: false
        });
        if (pr.ammo === 'fire') {
          this.sparks.push({
            x: px, y: py, vx: (Math.random() - 0.5) * 60 + this.wind * 8, vy: 20 + Math.random() * 40,
            col: '#ffd468', life: 0.35 + Math.random() * 0.25
          });
        }
      }
      if (pr.t >= pr.dur) {
        this.projectile = null;
        this._resolveImpact(pr);
      }
    }

    for (const s of this.smoke) { s.x += s.vx * dt; s.y += s.vy * dt; s.r += s.grow * dt; s.life -= dt; }
    this.smoke = this.smoke.filter(s => s.life > 0).slice(-140);
    for (const p of this.sparks) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 290 * dt; p.life -= dt; }
    this.sparks = this.sparks.filter(p => p.life > 0);
    for (const r of this.rubble) { r.x += r.vx * dt; r.y += r.vy * dt; r.vy += 520 * dt; r.rot += r.vr * dt; r.life -= dt; }
    this.rubble = this.rubble.filter(r => r.life > 0);
  }

  // Luminous multi-layered blazing Greek Fireball (zero opaque black blob!)
  _drawGreekFireball(g, x, y, rad) {
    const fl = 1 + Math.sin(this.t * 28 + x * 0.1) * 0.14;
    g.save();
    g.globalCompositeOperation = 'lighter';
    // Outer deep crimson-orange heat halo
    const outer = g.createRadialGradient(x, y, rad * 0.15, x, y, rad * 2.8 * fl);
    outer.addColorStop(0, 'rgba(255, 250, 200, 0.96)');
    outer.addColorStop(0.28, 'rgba(255, 168, 42, 0.85)');
    outer.addColorStop(0.62, 'rgba(235, 62, 12, 0.42)');
    outer.addColorStop(1, 'rgba(180, 24, 0, 0)');
    g.fillStyle = outer;
    g.beginPath(); g.arc(x, y, rad * 2.8 * fl, 0, Math.PI * 2); g.fill();

    // Licking organic flame tongues curling upward
    for (let i = 0; i < 4; i++) {
      const fx = x + Math.sin(this.t * 22 + i * 1.9) * rad * 0.55;
      const fy = y - rad * (0.45 + i * 0.25);
      const fr = rad * (0.75 - i * 0.12);
      const fg = g.createRadialGradient(fx, fy, 1, fx, fy, fr);
      fg.addColorStop(0, 'rgba(255, 248, 198, 0.9)');
      fg.addColorStop(0.5, 'rgba(255, 118, 22, 0.55)');
      fg.addColorStop(1, 'rgba(220, 35, 0, 0)');
      g.fillStyle = fg;
      g.beginPath(); g.arc(fx, fy, fr, 0, Math.PI * 2); g.fill();
    }
    g.restore();
  }

  // Genuine 2026 HD weathered oak empty-cup catapult + dynamic munition + oil-painted Saxon commander!
  _drawPaintedCatapult(g, W, H) {
    if (this.artMode === 'amiga') return;

    const recY = this.recoil * 10;
    const cx = W * 0.46;
    const baseY = H * 0.955 + recY;
    const drawW = Math.round(W * 0.295);
    const drawH = Math.round(drawW * (280 / 340));

    g.save();
    // Deep grounded hillside shadow beneath heavy oak sled & wheels
    const sh = g.createRadialGradient(cx, baseY - 14, 24, cx, baseY - 12, drawW * 0.62);
    sh.addColorStop(0, 'rgba(10, 14, 7, 0.76)');
    sh.addColorStop(0.65, 'rgba(12, 16, 8, 0.38)');
    sh.addColorStop(1, 'rgba(12, 16, 8, 0)');
    g.fillStyle = sh;
    g.beginPath(); g.ellipse(cx, baseY - 12, drawW * 0.62, 30, 0, 0, Math.PI * 2); g.fill();

    // Frame 2 = vertical released arm against leather cushion; Frame 1 = mid-whip; Frame 0 = cranked/loaded!
    let frame = 0;
    if (this.armSpring > 0.35) frame = 2;
    else if (this.armSpring > 0.08 || (this.charging && this.power > 0.48)) frame = 1;

    if (this.catapultHd.complete && this.catapultHd.naturalWidth) {
      const fw = this.catapultHd.naturalWidth / 3;
      const fh = this.catapultHd.naturalHeight;
      const dx = cx - drawW * 0.5;
      const dy = baseY - drawH;
      const strainShake = this.charging ? (Math.random() - 0.5) * this.power * 3.0 : 0;
      g.imageSmoothingEnabled = true;
      g.drawImage(this.catapultHd, frame * fw, 0, fw, fh, dx + strainShake, dy, drawW, drawH);

      // Draw the EXACT SELECTED MUNITION inside the hollow spoon ONLY while loaded (!this.projectile && armSpring <= 0.1)!
      // Once released, the cup is 100% EMPTY!
      if (!this.projectile && this.armSpring <= 0.12) {
        const cupX = cx + strainShake;
        const cupY = frame === 0 ? (dy + drawH * 0.62) : (dy + drawH * 0.36);
        const rad = drawW * 0.068;
        if (this.ammo === 'boulder' && this.boulderHd.complete && this.boulderHd.naturalWidth) {
          g.drawImage(this.boulderHd, cupX - rad, cupY - rad, rad * 2, rad * 2);
        } else if (this.ammo === 'fire') {
          this._drawGreekFireball(g, cupX, cupY - 4, rad * 0.95);
        } else if (this.ammo === 'disease') {
          const dg = g.createRadialGradient(cupX, cupY - 2, 2, cupX, cupY - 2, rad * 2.2);
          dg.addColorStop(0, '#dcff9c');
          dg.addColorStop(0.42, 'rgba(84, 196, 56, 0.88)');
          dg.addColorStop(1, 'rgba(30, 110, 24, 0)');
          g.fillStyle = dg; g.beginPath(); g.arc(cupX, cupY - 2, rad * 2.2, 0, Math.PI * 2); g.fill();
        }
      }
    }

    // Genuine 2026 oil-painted Saxon Siege Commander standing grounded in the wet grass beside the engine!
    if (this.commanderHd.complete && this.commanderHd.naturalWidth) {
      const eh = Math.round(H * 0.335);
      const ew = Math.round(eh * (this.commanderHd.naturalWidth / this.commanderHd.naturalHeight));
      const ex = cx + drawW * 0.66;
      const ey = baseY + 8;
      const esh = g.createRadialGradient(ex, ey - 10, 8, ex, ey - 10, ew * 0.56);
      esh.addColorStop(0, 'rgba(10, 14, 7, 0.74)'); esh.addColorStop(1, 'rgba(10, 14, 7, 0)');
      g.fillStyle = esh; g.beginPath(); g.ellipse(ex, ey - 10, ew * 0.56, 14, 0, 0, Math.PI * 2); g.fill();
      const breathe = Math.sin(this.t * 3.4) * 1.5;
      g.drawImage(this.commanderHd, ex - ew * 0.5, ey - eh + breathe, ew, eh);
    }

    // Foreground meadow grass blades overlapping the bottom oak wheels & commander boots for real depth!
    g.strokeStyle = 'rgba(26, 36, 16, 0.65)';
    g.lineWidth = 2;
    for (let i = 0; i < 28; i++) {
      const gx = cx - drawW * 0.54 + (i / 27) * drawW * 1.48;
      const sway = Math.sin(this.t * 2.5 + i * 0.8) * 3;
      g.beginPath(); g.moveTo(gx, baseY + 6); g.quadraticCurveTo(gx + sway, baseY - 12, gx + sway * 1.4, baseY - 22 - (i % 3) * 6); g.stroke();
    }
    g.restore();
  }

  render() {
    const g = this.ctx;
    const W = this.canvas.width, H = this.canvas.height;
    const img = this.artMode === 'amiga' ? this.bgAmiga : this.bgHd;

    g.save();
    if (this.shake > 0) g.translate((Math.random() - 0.5) * 24 * this.shake, (Math.random() - 0.5) * 18 * this.shake);
    g.imageSmoothingEnabled = this.artMode !== 'amiga';
    if (img.complete && img.naturalWidth) g.drawImage(img, 0, 0, W, H);
    else { g.fillStyle = '#4a5844'; g.fillRect(0, 0, W, H); }

    if (this.artMode !== 'amiga') {
      g.fillStyle = 'rgba(255, 232, 180, 0.14)';
      for (const m of this.motes) {
        const mx = ((m.x + this.t * 0.012 * (this.wind >= 0 ? 1 : -1)) % 1 + 1) % 1 * W;
        const my = (m.y + Math.sin(this.t + m.p) * 0.02) * H;
        g.beginPath(); g.arc(mx, my, m.s, 0, Math.PI * 2); g.fill();
      }
    }

    // Feathered scorch craters & breached masonry fissures on Norman fortress walls
    for (const s of this.scars) {
      const sx = s.x * W, sy = s.y * H;
      const cg = g.createRadialGradient(sx, sy, 2, sx, sy, s.r * 1.45);
      cg.addColorStop(0, 'rgba(14, 11, 9, 0.90)');
      cg.addColorStop(0.55, 'rgba(34, 28, 24, 0.58)');
      cg.addColorStop(1, 'rgba(34, 28, 24, 0)');
      g.fillStyle = cg; g.beginPath(); g.arc(sx, sy, s.r * 1.45, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(18, 14, 10, 0.85)'; g.lineWidth = 2.2;
      g.beginPath();
      g.moveTo(sx - s.r, sy - 4); g.lineTo(sx - 2, sy + 2); g.lineTo(sx + s.r * 0.9, sy + 9);
      g.moveTo(sx + 2, sy - s.r * 0.8); g.lineTo(sx - 4, sy + s.r * 0.7);
      g.stroke();
    }

    // Blazing Greek Fire tongues + warm orange firelight across the Norman ramparts
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (const f of this.fires) {
      const fx = f.x * W, fy = f.y * H;
      const fl = 1 + Math.sin(this.t * 19 + f.phase) * 0.22;
      const fg = g.createRadialGradient(fx, fy - 8, 4, fx, fy - 12, 62 * fl);
      fg.addColorStop(0, 'rgba(255, 248, 190, 0.92)');
      fg.addColorStop(0.32, 'rgba(255, 118, 22, 0.65)');
      fg.addColorStop(1, 'rgba(220, 38, 0, 0)');
      g.fillStyle = fg; g.beginPath(); g.arc(fx, fy - 10, 62 * fl, 0, Math.PI * 2); g.fill();
    }
    g.restore();

    if (this.plagued) {
      const pg = g.createRadialGradient(W * 0.48, H * 0.40, 20, W * 0.48, H * 0.40, W * 0.28);
      pg.addColorStop(0, 'rgba(105, 215, 80, 0.26)');
      pg.addColorStop(1, 'rgba(40, 130, 35, 0)');
      g.fillStyle = pg; g.fillRect(0, 0, W, H);
    }

    // Volumetric smoke clouds
    for (const s of this.smoke) {
      const al = Math.max(0, (s.life / s.maxLife) * s.alpha);
      g.save();
      if (s.additive) g.globalCompositeOperation = 'lighter';
      const sg = g.createRadialGradient(s.x, s.y, 2, s.x, s.y, s.r);
      sg.addColorStop(0, `rgba(${s.col[0]},${s.col[1]},${s.col[2]},${al})`);
      sg.addColorStop(1, `rgba(${s.col[0]},${s.col[1]},${s.col[2]},0)`);
      g.fillStyle = sg; g.beginPath(); g.arc(s.x, s.y, s.r, 0, Math.PI * 2); g.fill();
      g.restore();
    }

    // In-flight granite boulder / luminous blazing Greek Fireball / plague cask!
    if (this.projectile) {
      const pr = this.projectile;
      const u = Math.min(1, pr.t / pr.dur);
      const px = (pr.startX + (pr.destX - pr.startX) * u) * W;
      const py = (pr.startY + (pr.destY - pr.startY) * u) * H - Math.sin(u * Math.PI) * H * 0.34;
      const rad = Math.max(6, 22 * (1 - u * 0.65));
      if (pr.ammo === 'fire') {
        this._drawGreekFireball(g, px, py, rad);
      } else if (pr.ammo === 'disease') {
        const dg = g.createRadialGradient(px, py, 2, px, py, rad * 2.2);
        dg.addColorStop(0, '#d8ff9c'); dg.addColorStop(0.45, 'rgba(72,188,52,0.88)'); dg.addColorStop(1, 'rgba(30,120,24,0)');
        g.fillStyle = dg; g.beginPath(); g.arc(px, py, rad * 2.2, 0, Math.PI * 2); g.fill();
      } else if (this.boulderHd.complete && this.boulderHd.naturalWidth) {
        g.save();
        g.translate(px, py); g.rotate(u * 9);
        g.drawImage(this.boulderHd, -rad, -rad, rad * 2, rad * 2);
        g.restore();
      }
    }

    // Flying stone rubble & incandescent sparks
    for (const r of this.rubble) {
      g.save(); g.translate(r.x, r.y); g.rotate(r.rot);
      g.globalAlpha = Math.min(1, r.life);
      g.fillStyle = r.col; g.fillRect(-r.w / 2, -r.h / 2, r.w, r.h);
      g.restore();
    }
    g.save(); g.globalCompositeOperation = 'lighter';
    for (const p of this.sparks) {
      g.globalAlpha = Math.min(1, p.life * 1.6);
      g.strokeStyle = p.col; g.lineWidth = 2.4;
      g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03); g.stroke();
    }
    g.restore();

    // Foreground high-res oak catapult + museum-grade oil-painted commander!
    this._drawPaintedCatapult(g, W, H);

    if (this.flash > 0) {
      g.fillStyle = `rgba(255, 212, 132, ${this.flash * 0.25})`;
      g.fillRect(0, 0, W, H);
    }

    const vig = g.createRadialGradient(W * 0.5, H * 0.48, W * 0.28, W * 0.5, H * 0.5, W * 0.64);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(8, 6, 4, 0.50)');
    g.fillStyle = vig; g.fillRect(0, 0, W, H);
    g.restore();

    // Top Siege HUD bar
    g.save();
    g.fillStyle = 'rgba(14, 10, 7, 0.88)';
    g.fillRect(0, 0, W, 62);
    g.strokeStyle = '#d4a64c'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(0, 62); g.lineTo(W, 62); g.stroke();

    g.fillStyle = '#fae19c'; g.font = 'bold 16px Georgia, serif'; g.textAlign = 'left';
    g.fillText(`SIEGE OF ${this.castleName.toUpperCase()} CASTLE  ·  DAY ${Math.min(this.day, this.maxDays)} OF ${this.maxDays}`, 20, 26);
    g.fillStyle = '#e5d4b3'; g.font = '600 12px system-ui, sans-serif';
    g.fillText(`WALL INTEGRITY: ${Math.round(this.wallHp)}%   ·   GARRISON: ${this.garrison.soldiers} SOLDIERS, ${this.garrison.knights} KNIGHTS   ·   WIND: ${this.wind >= 0 ? '→' : '←'} ${Math.abs(Math.round(this.wind))} KT`, 20, 47);

    const mx = W - 52, my = 96, mh = 190;
    g.fillStyle = 'rgba(14, 10, 7, 0.86)';
    g.fillRect(mx - 18, my - 24, 44, mh + 52);
    g.strokeStyle = '#d4a64c'; g.lineWidth = 1.5; g.strokeRect(mx - 18, my - 24, 44, mh + 52);
    g.fillStyle = '#fae19c'; g.font = 'bold 11px system-ui'; g.textAlign = 'center';
    g.fillText('PWR', mx + 4, my - 8);
    g.fillStyle = 'rgba(104, 228, 120, 0.34)';
    g.fillRect(mx - 8, my + mh * 0.16, 24, mh * 0.26);
    g.strokeStyle = '#8ef59d'; g.lineWidth = 1; g.strokeRect(mx - 8, my + mh * 0.16, 24, mh * 0.26);
    const fillH = mh * this.power;
    const pg = g.createLinearGradient(0, my + mh, 0, my);
    pg.addColorStop(0, '#4ea346'); pg.addColorStop(0.65, '#f2c14e'); pg.addColorStop(1, '#de3c26');
    g.fillStyle = pg; g.fillRect(mx - 7, my + mh - fillH, 22, fillH);
    g.fillStyle = '#f5e2b8'; g.font = 'bold 12px system-ui'; g.fillText(`${Math.round(this.angle)}°`, mx + 4, my + mh + 20);

    g.fillStyle = 'rgba(14, 10, 7, 0.88)';
    g.fillRect(W * 0.07, H - 46, W * 0.86, 32);
    g.strokeStyle = '#d4a64c'; g.strokeRect(W * 0.07, H - 46, W * 0.86, 32);
    g.fillStyle = '#ffebb2'; g.font = 'bold 12.5px system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText(this.banner, W / 2, H - 25);
    g.restore();
  }
}
