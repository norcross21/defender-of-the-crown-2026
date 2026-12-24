import { sound } from './audio.js';

// 2026 Cinematic Catapult / Mangonel Fortress Siege Engine (60 FPS)
// Painterly storm-lit 3/4 perspective weathered oak siege engine, torchlit Saxon crew,
// volumetric smoke & firelight illumination across the Norman fortress walls, and dynamic debris physics!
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

    // Pre-seed atmospheric drifting storm dust motes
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
    this.armSpring = 1.0;
    this.recoil = 1.0;
    if (this.ammo !== 'boulder') this.ammoStock[this.ammo]--;

    const rad = (this.angle * Math.PI) / 180;
    const rangeScore = Math.sin(2 * rad) * (0.44 + pwr * 0.86) + this.wind * 0.01;
    // Launch from the 3/4 foreground catapult position (0.29, 0.72) up toward the Norman fortress keep (0.50, 0.42)!
    const targetZ = Math.max(0.35, Math.min(1.42, rangeScore));
    const hitCastle = targetZ >= 0.76 && targetZ <= 1.20;
    const destX = hitCastle ? (0.44 + Math.random() * 0.16 + this.wind * 0.008) : (targetZ < 0.76 ? 0.44 : 0.56);
    const destY = hitCastle ? (0.37 + (1.0 - targetZ) * 0.14) : (targetZ < 0.76 ? 0.62 : 0.22);

    this.projectile = {
      ammo: this.ammo,
      t: 0, dur: 1.42,
      startX: 0.28, startY: 0.72,
      destX, destY, targetZ, hitCastle,
      trailTimer: 0
    };
    sound.playCatapultLaunch();
    // Dust burst under catapult wheels on launch recoil
    const W = this.canvas.width, H = this.canvas.height;
    for (let i = 0; i < 14; i++) {
      this.smoke.push({
        x: W * (0.20 + Math.random() * 0.16), y: H * 0.87,
        vx: (Math.random() - 0.5) * 45, vy: -12 - Math.random() * 28,
        r: 14 + Math.random() * 18, grow: 18, alpha: 0.32,
        col: [135, 122, 98], life: 1.1, maxLife: 1.1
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
    this.flash = proj.ammo === 'fire' ? 0.75 : proj.hitCastle ? 0.35 : 0.12;

    // Volumetric multi-layer impact smoke plume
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
    // Flying stone rubble chunks & incandescent ember sparks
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
    this.armSpring = Math.max(0, this.armSpring - dt * 3.0);
    this.recoil = Math.max(0, this.recoil - dt * 2.4);

    if (this.charging) {
      this.power += dt * 0.54 * this.powerDir;
      if (this.power >= 1) { this.power = 1; this.powerDir = -1; }
      else if (this.power <= 0.08) { this.power = 0.08; this.powerDir = 1; }
    }

    const W = this.canvas.width, H = this.canvas.height;
    // Ambient drifting smoke from active wall fires & breaches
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
      if (pr.trailTimer > 0.032) {
        pr.trailTimer = 0;
        const u = Math.min(1, pr.t / pr.dur);
        const px = (pr.startX + (pr.destX - pr.startX) * u) * W;
        const py = (pr.startY + (pr.destY - pr.startY) * u) * H - Math.sin(u * Math.PI) * H * 0.34;
        this.smoke.push({
          x: px, y: py, vx: this.wind * 2, vy: -8,
          r: pr.ammo === 'fire' ? 11 : 7, grow: 14,
          alpha: pr.ammo === 'fire' ? 0.65 : 0.35,
          col: pr.ammo === 'fire' ? [255, 130, 38] : pr.ammo === 'disease' ? [98, 198, 72] : [188, 180, 164],
          life: 0.55, maxLife: 0.55, additive: pr.ammo === 'fire'
        });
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

  // Painterly weathered oak 3/4-perspective mangonel & silhouetted torchlit Saxon siege crew
  _drawCinematicCatapult(g, W, H) {
    const rec = this.recoil * 12;
    const bx = W * 0.24 - rec, by = H * 0.865 + rec * 0.22;
    const sc = Math.min(W / 1280, H / 720) * 0.96;

    g.save();
    g.translate(bx, by);
    g.scale(sc, sc);

    // Deep grounded hillside shadow beneath timber sled & crew
    const sh = g.createRadialGradient(20, 10, 18, 20, 12, 165);
    sh.addColorStop(0, 'rgba(8, 10, 6, 0.72)');
    sh.addColorStop(0.7, 'rgba(10, 12, 7, 0.35)');
    sh.addColorStop(1, 'rgba(10, 12, 7, 0)');
    g.fillStyle = sh;
    g.beginPath(); g.ellipse(24, 10, 165, 34, -0.05, 0, Math.PI * 2); g.fill();

    // Helper for painterly storm-weathered oak timber beam with specular storm-sky rim + dark underside
    const timber = (x1, y1, x2, y2, thick) => {
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const len = Math.hypot(x2 - x1, y2 - y1);
      g.save();
      g.translate(x1, y1); g.rotate(ang);
      const wg = g.createLinearGradient(0, -thick / 2, 0, thick / 2);
      wg.addColorStop(0, '#6b533b'); // cool overcast top edge
      wg.addColorStop(0.28, '#4a3624');
      wg.addColorStop(0.78, '#2b1e13');
      wg.addColorStop(1, '#17100a');
      g.fillStyle = wg;
      g.strokeStyle = '#120b06'; g.lineWidth = 1.6;
      g.beginPath(); g.roundRect(0, -thick / 2, len, thick, 2); g.fill(); g.stroke();
      // Iron rivets/brackets at ends
      g.fillStyle = '#383e45';
      g.fillRect(4, -thick * 0.48, 7, thick * 0.96);
      g.fillRect(len - 11, -thick * 0.48, 7, thick * 0.96);
      g.restore();
    };

    // Far-side iron-rimmed spoked oak wheels (darker in shadow)
    const wheel = (wx, wy, rad, front) => {
      g.save();
      g.translate(wx, wy);
      g.fillStyle = front ? '#2b2016' : '#1b140e';
      g.strokeStyle = front ? '#4d545c' : '#292e33';
      g.lineWidth = front ? 5 : 4;
      g.beginPath(); g.ellipse(0, 0, rad * 0.72, rad, -0.1, 0, Math.PI * 2); g.fill(); g.stroke();
      g.strokeStyle = front ? '#4f3a26' : '#2e2217'; g.lineWidth = 3.5;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + this.recoil * 0.4;
        g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * rad * 0.66, Math.sin(a) * rad * 0.92); g.stroke();
      }
      g.fillStyle = '#5f6770';
      g.beginPath(); g.arc(0, 0, 7, 0, Math.PI * 2); g.fill();
      g.restore();
    };

    wheel(86, -34, 30, false);
    wheel(-54, -22, 32, false);

    // Heavy diagonal A-frame siege chassis (3/4 angled toward the fortress!)
    timber(-88, -22, 112, -52, 22); // far runner
    timber(-48, -32, 36, -158, 17); // back upright strut
    timber(94, -50, 36, -158, 16); // front angled brace

    // Swinging oak throwing arm (cranks back dramatically as player holds Power, whips forward on release!)
    const pullRad = this.charging ? this.power * 1.15 : 0;
    const armAng = -1.18 - pullRad + this.armSpring * 0.95; // points toward castle when released!
    g.save();
    g.translate(18, -38);
    g.rotate(armAng);
    timber(0, 0, 162, 0, 16);
    // Iron-banded launch cup & loaded munition!
    if (!this.projectile) {
      g.fillStyle = '#241910'; g.strokeStyle = '#535b63'; g.lineWidth = 2;
      g.beginPath(); g.arc(158, -6, 22, 0, Math.PI * 2); g.fill(); g.stroke();
      if (this.ammo === 'boulder') {
        const bg = g.createRadialGradient(153, -11, 3, 158, -6, 17);
        bg.addColorStop(0, '#aeb4ba'); bg.addColorStop(0.55, '#6a6f75'); bg.addColorStop(1, '#2b2e33');
        g.fillStyle = bg; g.beginPath(); g.arc(158, -6, 16, 0, Math.PI * 2); g.fill();
      } else if (this.ammo === 'fire') {
        const fg = g.createRadialGradient(158, -8, 3, 158, -6, 36);
        fg.addColorStop(0, '#fff9c4'); fg.addColorStop(0.35, 'rgba(255,126,28,0.92)'); fg.addColorStop(1, 'rgba(255,40,0,0)');
        g.fillStyle = fg; g.beginPath(); g.arc(158, -6, 36, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#ff8824'; g.beginPath(); g.arc(158, -6, 15, 0, Math.PI * 2); g.fill();
      } else {
        const dg = g.createRadialGradient(158, -8, 3, 158, -6, 28);
        dg.addColorStop(0, '#baff8a'); dg.addColorStop(0.45, 'rgba(72,168,54,0.85)'); dg.addColorStop(1, 'rgba(40,120,30,0)');
        g.fillStyle = dg; g.beginPath(); g.arc(158, -6, 28, 0, Math.PI * 2); g.fill();
      }
    }
    g.restore();

    // Braided hemp torsion rope skein coil
    g.strokeStyle = '#8f7854'; g.lineWidth = 5;
    for (let k = -16; k <= 16; k += 6) {
      g.beginPath(); g.moveTo(4 + k, -26); g.lineTo(28 + k, -42); g.stroke();
    }

    // Near-side foreground timber beams & leather-padded stop crossbar
    timber(-116, -6, 98, -36, 24);
    timber(-58, -14, 12, -152, 20);
    timber(74, -34, 12, -152, 18);
    timber(-4, -152, 54, -162, 22); // padded crossbar

    wheel(66, -18, 36, true);
    wheel(-88, 2, 38, true);

    // Silhouetted Cloaked Saxon Siege Engineer holding blazing torch beside the winch
    const ex = -142, ey = -12;
    const flick = 0.85 + Math.sin(this.t * 21) * 0.15;
    const torchX = ex + 30, torchY = ey - 84;
    const tGlow = g.createRadialGradient(torchX, torchY, 4, torchX, torchY, 130);
    tGlow.addColorStop(0, `rgba(255, 226, 132, ${0.75 * flick})`);
    tGlow.addColorStop(0.28, `rgba(255, 118, 28, ${0.32 * flick})`);
    tGlow.addColorStop(1, 'rgba(255, 80, 10, 0)');
    g.fillStyle = tGlow;
    g.beginPath(); g.arc(torchX, torchY, 130, 0, Math.PI * 2); g.fill();

    // Cloaked figure with billowing shoulder mantle catching warm torch rim
    const cWave = Math.sin(this.t * 5.2) * 5;
    g.fillStyle = 'rgba(10, 10, 7, 0.65)';
    g.beginPath(); g.ellipse(ex, ey + 14, 28, 7, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#181a22';
    g.beginPath(); g.moveTo(ex - 16, ey - 58); g.quadraticCurveTo(ex - 36 + cWave, ey - 16, ex - 32 + cWave, ey + 12); g.lineTo(ex + 22, ey + 10); g.lineTo(ex + 17, ey - 54); g.closePath(); g.fill();
    g.strokeStyle = `rgba(245, 168, 76, ${0.42 * flick})`; g.lineWidth = 2;
    g.beginPath(); g.moveTo(ex + 12, ey - 60); g.lineTo(ex + 19, ey - 8); g.stroke();
    // Conical helm & shoulders
    g.fillStyle = '#4a525c';
    g.beginPath(); g.moveTo(ex - 11, ey - 66); g.quadraticCurveTo(ex, ey - 90, ex + 11, ey - 66); g.closePath(); g.fill();
    g.strokeStyle = '#332418'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(ex + 12, ey - 48); g.lineTo(torchX, torchY + 12); g.stroke();
    g.fillStyle = '#fff5b8';
    g.beginPath(); g.arc(torchX, torchY, 6 * flick, 0, Math.PI * 2); g.fill();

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

    // Subtle atmospheric sunbeam haze & drifting storm dust motes
    if (this.artMode !== 'amiga') {
      g.fillStyle = 'rgba(255, 232, 180, 0.14)';
      for (const m of this.motes) {
        const mx = ((m.x + this.t * 0.012 * (this.wind >= 0 ? 1 : -1)) % 1 + 1) % 1 * W;
        const my = (m.y + Math.sin(this.t + m.p) * 0.02) * H;
        g.beginPath(); g.arc(mx, my, m.s, 0, Math.PI * 2); g.fill();
      }
    }

    // Feathered scorch craters & jagged breached masonry fissures on Norman fortress walls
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

    // Blazing Greek Fire tongues + warm orange glow reflected onto the Norman towers!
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

    // Swirling Plague Miasma
    if (this.plagued) {
      const pg = g.createRadialGradient(W * 0.48, H * 0.40, 20, W * 0.48, H * 0.40, W * 0.28);
      pg.addColorStop(0, 'rgba(105, 215, 80, 0.26)');
      pg.addColorStop(1, 'rgba(40, 130, 35, 0)');
      g.fillStyle = pg; g.fillRect(0, 0, W, H);
    }

    // Volumetric smoke clouds (depth-sorted beneath additive fire!)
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

    // In-flight textured boulder / blazing fireball arcing to fortress!
    if (this.projectile) {
      const pr = this.projectile;
      const u = Math.min(1, pr.t / pr.dur);
      const px = (pr.startX + (pr.destX - pr.startX) * u) * W;
      const py = (pr.startY + (pr.destY - pr.startY) * u) * H - Math.sin(u * Math.PI) * H * 0.34;
      const rad = Math.max(5.5, 19 * (1 - u * 0.68));
      if (pr.ammo === 'fire') {
        g.save(); g.globalCompositeOperation = 'lighter';
        const fg = g.createRadialGradient(px, py, 2, px, py, rad * 2.8);
        fg.addColorStop(0, '#fff9c4'); fg.addColorStop(0.4, 'rgba(255,120,24,0.9)'); fg.addColorStop(1, 'rgba(255,40,0,0)');
        g.fillStyle = fg; g.beginPath(); g.arc(px, py, rad * 2.8, 0, Math.PI * 2); g.fill();
        g.restore();
      } else if (pr.ammo === 'disease') {
        const dg = g.createRadialGradient(px, py, 2, px, py, rad * 2.2);
        dg.addColorStop(0, '#c2ff88'); dg.addColorStop(0.5, 'rgba(72,178,52,0.85)'); dg.addColorStop(1, 'rgba(40,120,30,0)');
        g.fillStyle = dg; g.beginPath(); g.arc(px, py, rad * 2.2, 0, Math.PI * 2); g.fill();
      } else {
        const bg = g.createRadialGradient(px - rad * 0.3, py - rad * 0.3, 1, px, py, rad);
        bg.addColorStop(0, '#c5c9ce'); bg.addColorStop(0.55, '#686d73'); bg.addColorStop(1, '#26292e');
        g.fillStyle = bg; g.beginPath(); g.arc(px, py, rad, 0, Math.PI * 2); g.fill();
      }
    }

    // Flying stone rubble chunks & sparks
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

    // Foreground cinematic 3/4 weathered oak catapult & torchlit engineer
    this._drawCinematicCatapult(g, W, H);

    // Impact bloom flash
    if (this.flash > 0) {
      g.fillStyle = `rgba(255, 212, 132, ${this.flash * 0.25})`;
      g.fillRect(0, 0, W, H);
    }

    // Subtle filmic vignette unifying foreground & background lighting
    const vig = g.createRadialGradient(W * 0.5, H * 0.48, W * 0.28, W * 0.5, H * 0.5, W * 0.64);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(8, 6, 4, 0.52)');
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

    // Sleek brass-framed Torsion Power Meter (right margin)
    const mx = W - 52, my = 96, mh = 190;
    g.fillStyle = 'rgba(14, 10, 7, 0.86)';
    g.fillRect(mx - 18, my - 24, 44, mh + 52);
    g.strokeStyle = '#d4a64c'; g.lineWidth = 1.5; g.strokeRect(mx - 18, my - 24, 44, mh + 52);
    g.fillStyle = '#fae19c'; g.font = 'bold 11px system-ui'; g.textAlign = 'center';
    g.fillText('PWR', mx + 4, my - 8);
    // Highlighted green sweet-spot bracket
    g.fillStyle = 'rgba(104, 228, 120, 0.34)';
    g.fillRect(mx - 8, my + mh * 0.16, 24, mh * 0.26);
    g.strokeStyle = '#8ef59d'; g.lineWidth = 1; g.strokeRect(mx - 8, my + mh * 0.16, 24, mh * 0.26);
    const fillH = mh * this.power;
    const pg = g.createLinearGradient(0, my + mh, 0, my);
    pg.addColorStop(0, '#4ea346'); pg.addColorStop(0.65, '#f2c14e'); pg.addColorStop(1, '#de3c26');
    g.fillStyle = pg; g.fillRect(mx - 7, my + mh - fillH, 22, fillH);
    g.fillStyle = '#f5e2b8'; g.font = 'bold 12px system-ui'; g.fillText(`${Math.round(this.angle)}°`, mx + 4, my + mh + 20);

    // Bottom status bar
    g.fillStyle = 'rgba(14, 10, 7, 0.88)';
    g.fillRect(W * 0.07, H - 46, W * 0.86, 32);
    g.strokeStyle = '#d4a64c'; g.strokeRect(W * 0.07, H - 46, W * 0.86, 32);
    g.fillStyle = '#ffebb2'; g.font = 'bold 12.5px system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText(this.banner, W / 2, H - 25);
    g.restore();
  }
}
