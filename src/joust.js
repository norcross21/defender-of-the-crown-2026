import { sound } from './audio.js';

// First-Person Ashby-de-la-Zouche Tournament Jousting Engine (60 FPS)
// Zero vector puppets, zero stretched pixel blobs! Composites museum-grade 2026 oil-painted
// charging warhorse & Norman knight with per-lord heraldry & gleaming embossed golden shield boss
// straight down joust.jpg's sunlit dirt lane against your oil-painted fluted ash lance & steel vamplate!
export class JoustGame {
  constructor(canvas, opts) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.playerLord = opts.playerLord;
    this.opponent = opts.opponent;
    this.stakesText = opts.stakesText;
    this.artMode = opts.artMode || 'hd';
    this.onComplete = opts.onComplete;

    this.bgHd = new Image(); this.bgHd.src = '/art/hd/joust.jpg';
    this.bgAmiga = new Image(); this.bgAmiga.src = '/art/amiga/charge.png';

    const heraldry = this._pickHeraldry(opts.opponent);
    this.knightHd = new Image(); this.knightHd.src = `/art/hd/sprites/joust_knight_${heraldry}.png`;
    this.knightAmiga = new Image(); this.knightAmiga.src = '/art/amiga/sprites/joust_knight_amiga.png';
    this.lanceHd = new Image(); this.lanceHd.src = '/art/hd/sprites/joust_lance.png';

    this.phase = 'ready';
    this.pass = 1;
    this.maxPasses = 3;
    this.playerHits = 0;
    this.enemyHits = 0;
    this.z = 1.0;
    this.t = 0;
    this.gallopPhase = 0;
    this.impactTimer = 0;
    this.hitStop = 0;
    this.hoofTimer = 0;
    this.shake = 0;
    this.flash = 0;
    this.bannerMsg = '';
    this.outcome = null;

    this.aimX = 0.08;
    this.aimY = -0.05;
    this.targetAimX = 0.08;
    this.targetAimY = -0.05;
    this.keys = {};
    this.particles = [];
    this.dust = [];
    this.unhorseVel = { x: 0, y: 0, rot: 0, ox: 0, oy: 0, angle: 0 };
    this.playerUnhorsed = false;
    this.enemyUnhorsed = false;

    this._onKeyDown = e => {
      this.keys[e.code] = true;
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        if (this.phase === 'ready') this.startCharge();
      }
    };
    this._onKeyUp = e => { this.keys[e.code] = false; };
    this._onMove = e => {
      const r = this.canvas.getBoundingClientRect();
      const nx = ((e.clientX - r.left) / r.width - 0.5) * 2;
      const ny = ((e.clientY - r.top) / r.height - 0.5) * 2;
      this.targetAimX = Math.max(-0.85, Math.min(0.85, nx));
      this.targetAimY = Math.max(-0.7, Math.min(0.7, ny));
    };
    this._onDown = e => {
      this._onMove(e);
      if (this.phase === 'ready') this.startCharge();
    };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    this.canvas.addEventListener('pointermove', this._onMove);
    this.canvas.addEventListener('pointerdown', this._onDown);
  }

  _pickHeraldry(opp) {
    const col = (opp?.color || '').toLowerCase();
    const id = opp?.id ?? -1;
    if (col.includes('2d6') || col.includes('237') || col.includes('1f6') || id === 6) return 'emerald';
    if (col.includes('6b2') || col.includes('5b2') || col.includes('733') || id === 8) return 'violet';
    if (col.includes('b87') || col.includes('c48') || col.includes('a67') || id === 7) return 'gold';
    if (col.includes('1f4') || col.includes('245') || col.includes('285') || id === 0 || id === 1) return 'royal';
    return 'crimson';
  }

  destroy() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    this.canvas.removeEventListener('pointermove', this._onMove);
    this.canvas.removeEventListener('pointerdown', this._onDown);
  }

  startCharge() {
    if (this.phase !== 'ready') return;
    this.phase = 'charging';
    this.z = 1.0;
    this.hoofTimer = 0;
    this.enemyUnhorsed = false;
    this.playerUnhorsed = false;
    this.particles = [];
    this.dust = [];
    this.bannerMsg = `PASS ${this.pass} · STEADY YOUR LANCE ON THE GOLDEN SHIELD BOSS!`;
    sound.playHorn([67, 71, 74, 79]);
  }

  _spawnSplinters(x, y, count = 30, gold = false) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 140 + Math.random() * 480;
      this.particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 140,
        rot: Math.random() * 6.28,
        vr: (Math.random() - 0.5) * 20,
        len: 10 + Math.random() * 28,
        thick: 2.5 + Math.random() * 3.5,
        col: gold ? '#ffea94' : (i % 3 === 0 ? '#f0cf88' : i % 3 === 1 ? '#b8763c' : '#6e3d19'),
        life: 0.75 + Math.random() * 0.7
      });
    }
  }

  _getKnightGeometry(W, H) {
    const prog = 1 - this.z;
    const persp = Math.pow(prog, 1.65);
    // Aligns straight down joust.jpg's sunlit dirt charging track right beside the wooden tilt barrier!
    const feetX = W * (0.575 - prog * 0.025);
    const feetY = H * (0.575 + persp * 0.305);
    const drawH = H * (0.15 + persp * 0.56);
    const aspect = this.artMode === 'amiga' ? 0.56 : (494 / 528);
    const drawW = drawH * aspect;
    // Exact center of the embossed golden shield boss on joust_knight_*.png (x ~ 0.495, y ~ 0.345 from top!)
    const shieldX = this.artMode === 'amiga' ? (feetX + drawW * 0.14) : (feetX - drawW * 0.005);
    const shieldY = this.artMode === 'amiga' ? (feetY - drawH * 0.67) : (feetY - drawH * 0.655);
    const horseY = feetY - drawH * 0.36;
    return { feetX, feetY, drawW, drawH, shieldX, shieldY, horseY, prog, persp };
  }

  _evaluateImpact() {
    const W = this.canvas.width, H = this.canvas.height;
    const geo = this._getKnightGeometry(W, H);
    const tipX = W * 0.5 + this.aimX * W * 0.34;
    const tipY = H * 0.5 + this.aimY * H * 0.34;

    const distShield = Math.hypot(tipX - geo.shieldX, tipY - geo.shieldY);
    const distHorse = Math.hypot(tipX - geo.feetX, tipY - geo.horseY);

    if (distHorse < 62 && tipY > geo.feetY - geo.drawH * 0.44) {
      sound.playLanceCrash(false);
      sound.playCrowdCheer(true);
      this.shake = 1.0;
      this.flash = 0.5;
      this._spawnSplinters(tipX, tipY, 24, false);
      this.bannerMsg = 'FOUL BLOW! YOU STRUCK THE CHARGER — BANISHED IN DISGRACE!';
      this.outcome = { result: 'disgraced', won: false, message: 'Because you killed a horse you are banished from the tournament!' };
      this.phase = 'impact';
      this.impactTimer = 2.6;
      return;
    }

    const pSkill = this.playerLord.jousting;
    const eSkill = this.opponent.jousting;
    const sweetRadius = 46 + pSkill * 2.5;
    const hitRadius = 96 + pSkill * 3.4;

    if (distShield <= sweetRadius) {
      this.enemyUnhorsed = true;
      this.unhorseVel = { x: 210, y: -290, rot: 3.8, ox: 0, oy: 0, angle: 0 };
      this.hitStop = 0.09;
      this.shake = 1.15;
      this.flash = 0.85;
      sound.playLanceCrash(true);
      this._spawnSplinters(geo.shieldX, geo.shieldY, 44, false);
      this._spawnSplinters(geo.shieldX, geo.shieldY, 18, true);
      this.bannerMsg = `MAGNIFICENT STRIKE! ${this.opponent.short.toUpperCase()} IS UNHORSED!`;
      this.outcome = { result: 'win', won: true, message: `With a thunderous strike on the golden shield boss, you unhorse ${this.opponent.name}!` };
      this.phase = 'impact';
      this.impactTimer = 2.6;
      return;
    }

    const enemyChance = Math.max(0.15, Math.min(0.68, (eSkill - pSkill) * 0.07 + 0.32));
    if (distShield > hitRadius && Math.random() < enemyChance) {
      this.playerUnhorsed = true;
      this.hitStop = 0.08;
      this.shake = 1.25;
      this.flash = 0.7;
      sound.playLanceCrash(true);
      this._spawnSplinters(W * 0.5, H * 0.5, 36, false);
      this.bannerMsg = `${this.opponent.short.toUpperCase()}'S LANCE CATCHES YOUR SHIELD — UNHORSED!`;
      this.outcome = { result: 'lose', won: false, message: `${this.opponent.name} shatters his lance squarely against your breastplate and unhorses you!` };
      this.phase = 'impact';
      this.impactTimer = 2.5;
      return;
    }

    sound.playLanceCrash(false);
    this.shake = 0.65;
    this.flash = 0.4;
    this._spawnSplinters(tipX, tipY, 22, distShield <= hitRadius);
    if (distShield <= hitRadius) {
      this.playerHits++;
      this.bannerMsg = `GLANCING BLOW ON THE SHIELD! (${this.playerHits}–${this.enemyHits})`;
    } else {
      if (Math.random() < 0.55) this.enemyHits++;
      this.bannerMsg = `LANCE WIDE! REMOUNT FOR NEXT PASS (${this.playerHits}–${this.enemyHits})`;
    }
    this.phase = 'impact';
    this.impactTimer = 1.85;
  }

  step(dt) {
    this.t += dt;
    this.shake = Math.max(0, this.shake - dt * 2.4);
    this.flash = Math.max(0, this.flash - dt * 3.2);
    if (this.hitStop > 0) { this.hitStop -= dt; return; }

    const spd = 1.25;
    if (this.keys.ArrowLeft || this.keys.KeyA) this.targetAimX = Math.max(-0.85, this.targetAimX - spd * dt);
    if (this.keys.ArrowRight || this.keys.KeyD) this.targetAimX = Math.min(0.85, this.targetAimX + spd * dt);
    if (this.keys.ArrowUp || this.keys.KeyW) this.targetAimY = Math.max(-0.7, this.targetAimY - spd * dt);
    if (this.keys.ArrowDown || this.keys.KeyS) this.targetAimY = Math.min(0.7, this.targetAimY + spd * dt);

    const swayAmp = this.phase === 'charging' ? Math.max(0.025, 0.135 - this.playerLord.jousting * 0.011) : 0.014;
    const swayX = Math.sin(this.t * 6.8) * swayAmp;
    const swayY = Math.cos(this.t * 11.4) * swayAmp * 0.9;
    this.aimX += (this.targetAimX + swayX - this.aimX) * Math.min(1, dt * 11);
    this.aimY += (this.targetAimY + swayY - this.aimY) * Math.min(1, dt * 11);

    for (const p of this.particles) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 680 * dt;
      p.rot += p.vr * dt; p.life -= dt;
    }
    this.particles = this.particles.filter(p => p.life > 0);
    for (const d of this.dust) {
      d.x += d.vx * dt; d.y += d.vy * dt; d.r += d.grow * dt; d.life -= dt;
    }
    this.dust = this.dust.filter(d => d.life > 0).slice(-60);

    if (this.phase === 'charging') {
      const speed = 0.25 + (1 - this.z) * 0.27;
      this.z -= speed * dt;
      this.gallopPhase += dt * (9.5 + (1 - this.z) * 5.0);
      this.hoofTimer -= dt;
      if (this.hoofTimer <= 0) {
        this.hoofTimer = 0.24 - (1 - this.z) * 0.08;
        sound.playHooves(0.55 + (1 - this.z) * 0.45, 0.92 + (1 - this.z) * 0.22);
        const W = this.canvas.width, H = this.canvas.height;
        const geo = this._getKnightGeometry(W, H);
        for (let k = 0; k < 4; k++) {
          this.dust.push({
            x: geo.feetX + (Math.random() - 0.5) * geo.drawW * 0.52,
            y: geo.feetY - 6 + Math.random() * 12,
            vx: 28 + Math.random() * 62,
            vy: -14 - Math.random() * 26,
            r: 10 + geo.persp * 30, grow: 30,
            life: 0.78 + Math.random() * 0.42, maxLife: 1.2
          });
        }
      }
      if (this.z <= 0) {
        this.z = 0;
        this._evaluateImpact();
      }
    } else if (this.phase === 'impact') {
      if (this.enemyUnhorsed) {
        this.unhorseVel.ox += this.unhorseVel.x * dt;
        this.unhorseVel.oy += this.unhorseVel.y * dt;
        this.unhorseVel.y += 620 * dt;
        this.unhorseVel.angle += this.unhorseVel.rot * dt;
      }
      this.impactTimer -= dt;
      if (this.impactTimer <= 0) {
        if (this.outcome) {
          this.phase = 'done';
          if (this.onComplete) this.onComplete(this.outcome);
        } else if (this.pass >= this.maxPasses) {
          const won = this.playerHits >= this.enemyHits;
          this.phase = 'done';
          if (this.onComplete) {
            this.onComplete({
              result: won ? 'win' : 'lose',
              won,
              message: won
                ? `By judges' acclaim after three thrilling passes (${this.playerHits}–${this.enemyHits}), you best ${this.opponent.name}!`
                : `${this.opponent.name} takes the match on broken lances (${this.playerHits}–${this.enemyHits}).`
            });
          }
        } else {
          this.pass++;
          this.z = 1.0;
          this.phase = 'ready';
          this.bannerMsg = `PASS ${this.pass} OF ${this.maxPasses} · CLICK OR PRESS SPACE TO CHARGE!`;
        }
      }
    }
  }

  _drawPaintedOpponent(g, W, H) {
    const geo = this._getKnightGeometry(W, H);
    const gallopBob = this.phase === 'charging' ? Math.abs(Math.sin(this.gallopPhase * 1.45)) * (3.5 + geo.persp * 14) : 0;
    const gallopTilt = this.phase === 'charging' ? Math.sin(this.gallopPhase * 1.45) * 0.032 : 0;

    // 1. Rich grounded golden-hour cast shadow stretching right onto the dirt track (matches fence shadows in joust.jpg!)
    g.save();
    const shX = geo.feetX + geo.drawW * 0.16;
    const shY = geo.feetY - 6;
    const shRx = geo.drawW * 0.52;
    const shRy = Math.max(8, geo.drawH * 0.095);
    const shG = g.createRadialGradient(shX, shY, 6, shX, shY, shRx);
    shG.addColorStop(0, 'rgba(28, 19, 9, 0.74)');
    shG.addColorStop(0.58, 'rgba(34, 24, 11, 0.42)');
    shG.addColorStop(1, 'rgba(34, 24, 11, 0)');
    g.fillStyle = shG;
    g.beginPath();
    g.ellipse(shX, shY, shRx, shRy, -0.05, 0, Math.PI * 2);
    g.fill();
    g.restore();

    // 2. Volumetric sunlit dust clouds billowing behind the charger's hooves
    for (const d of this.dust) {
      const a = Math.max(0, (d.life / d.maxLife) * 0.44);
      const dg = g.createRadialGradient(d.x, d.y, 2, d.x, d.y, d.r);
      dg.addColorStop(0, `rgba(218, 190, 138, ${a})`);
      dg.addColorStop(1, 'rgba(196, 168, 118, 0)');
      g.fillStyle = dg;
      g.beginPath(); g.arc(d.x, d.y, d.r, 0, Math.PI * 2); g.fill();
    }

    // 3. Draw museum-grade 2026 oil-painted charging knight (or classic 6-frame Jim Sachs sprite in Amiga mode!)
    if (this.artMode === 'amiga') {
      if (this.knightAmiga.complete && this.knightAmiga.naturalWidth) {
        const fw = this.knightAmiga.naturalWidth / 6, fh = this.knightAmiga.naturalHeight;
        const fi = this.phase === 'charging' ? (Math.floor(this.gallopPhase) % 5) : 0;
        g.save();
        g.imageSmoothingEnabled = false;
        g.drawImage(this.knightAmiga, fi * fw, 0, fw, fh, geo.feetX - geo.drawW * 0.5, geo.feetY - geo.drawH - gallopBob, geo.drawW, geo.drawH);
        g.restore();
      }
      return;
    }

    if (this.knightHd.complete && this.knightHd.naturalWidth) {
      const img = this.knightHd;
      const dx = geo.feetX - geo.drawW * 0.5;
      const dy = geo.feetY - geo.drawH - gallopBob;

      g.save();
      g.imageSmoothingEnabled = true;
      if (this.enemyUnhorsed) {
        // Dramatic slow-mo split: unhorsed armored knight catapults backward while warhorse bolts past!
        g.save();
        g.translate(geo.feetX + this.unhorseVel.ox, geo.feetY - geo.drawH * 0.62 + this.unhorseVel.oy);
        g.rotate(this.unhorseVel.angle);
        g.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight * 0.50, -geo.drawW * 0.5, -geo.drawH * 0.35, geo.drawW, geo.drawH * 0.50);
        g.restore();
        g.globalAlpha = Math.max(0.25, this.impactTimer / 2.6);
        g.drawImage(img, 0, img.naturalHeight * 0.36, img.naturalWidth, img.naturalHeight * 0.64, dx - 38 * (2.6 - this.impactTimer), dy + geo.drawH * 0.36, geo.drawW, geo.drawH * 0.64);
      } else {
        // Dynamic galloping rocking & breathing stretch-squash so our real oil-painted destrier feels thunderously alive!
        const stretchY = this.phase === 'charging' ? (1 + Math.sin(this.gallopPhase * 1.45) * 0.028) : 1;
        g.translate(geo.feetX, geo.feetY - gallopBob);
        g.rotate(gallopTilt);
        g.scale(1 / Math.sqrt(stretchY), stretchY);
        if (this.z > 0.4) g.globalAlpha = 0.88 + (1 - this.z) * 0.12;
        g.drawImage(img, -geo.drawW * 0.5, -geo.drawH, geo.drawW, geo.drawH);
      }
      g.restore();

      // Subtle sunlit golden specular glint pulsing on the embossed golden shield boss!
      if (this.phase === 'charging' && !this.enemyUnhorsed && geo.prog > 0.25) {
        const pulse = 0.5 + 0.5 * Math.sin(this.t * 11);
        g.save();
        g.globalCompositeOperation = 'lighter';
        const sg = g.createRadialGradient(geo.shieldX, geo.shieldY - gallopBob, 2, geo.shieldX, geo.shieldY - gallopBob, 16 + geo.persp * 26);
        sg.addColorStop(0, `rgba(255, 246, 192, ${0.46 * pulse})`);
        sg.addColorStop(1, 'rgba(255, 205, 95, 0)');
        g.fillStyle = sg;
        g.beginPath(); g.arc(geo.shieldX, geo.shieldY - gallopBob, 16 + geo.persp * 26, 0, Math.PI * 2); g.fill();
        g.restore();
      }
    }
  }

  _drawPaintedLance(g, W, H) {
    const tipX = W * 0.5 + this.aimX * W * 0.34;
    const tipY = H * 0.5 + this.aimY * H * 0.34;
    const baseX = W * 0.90;
    const baseY = H * 1.04;

    g.save();
    g.strokeStyle = 'rgba(255, 236, 156, 0.84)';
    g.lineWidth = 1.8;
    g.beginPath(); g.arc(tipX, tipY, 15, 0, Math.PI * 2); g.stroke();
    g.beginPath();
    g.moveTo(tipX - 23, tipY); g.lineTo(tipX - 8, tipY);
    g.moveTo(tipX + 8, tipY); g.lineTo(tipX + 23, tipY);
    g.moveTo(tipX, tipY - 23); g.lineTo(tipX, tipY - 8);
    g.moveTo(tipX, tipY + 8); g.lineTo(tipX, tipY + 23);
    g.stroke();

    const dx = baseX - tipX;
    const dy = baseY - tipY;
    const dist = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx);

    if (this.lanceHd.complete && this.lanceHd.naturalWidth) {
      g.save();
      g.translate(tipX, tipY);
      g.rotate(ang);
      const drawLen = Math.max(360, dist * 1.08);
      const drawH = drawLen * (this.lanceHd.naturalHeight / this.lanceHd.naturalWidth);
      g.shadowColor = 'rgba(12, 8, 4, 0.45)';
      g.shadowBlur = 14;
      g.shadowOffsetY = 7;
      g.drawImage(this.lanceHd, -drawLen * 0.028, -drawH * 0.5, drawLen, drawH);
      g.restore();
    }

    const vis = g.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.36, W * 0.5, H * 0.5, Math.hypot(W, H) * 0.56);
    vis.addColorStop(0, 'rgba(0,0,0,0)');
    vis.addColorStop(0.82, 'rgba(10, 8, 6, 0.22)');
    vis.addColorStop(1, 'rgba(4, 4, 6, 0.84)');
    g.fillStyle = vis;
    g.fillRect(0, 0, W, H);
    g.restore();
  }

  render() {
    const g = this.ctx;
    const W = this.canvas.width, H = this.canvas.height;
    const img = this.artMode === 'amiga' ? this.bgAmiga : this.bgHd;

    g.save();
    const prog = 1 - this.z;
    const zoom = 1 + (this.phase === 'charging' ? prog * 0.16 : 0);
    const bobY = this.phase === 'charging' ? Math.sin(this.gallopPhase * 1.45) * 5.5 : 0;
    const shX = this.shake ? (Math.random() - 0.5) * 28 * this.shake : 0;
    const shY = this.shake ? (Math.random() - 0.5) * 28 * this.shake : 0;
    const tilt = this.playerUnhorsed ? Math.min(0.68, (2.5 - this.impactTimer) * 0.72) : 0;

    g.translate(W / 2 + shX, H / 2 + bobY + shY);
    g.rotate(tilt);
    g.scale(zoom, zoom);
    g.translate(-W / 2, -H / 2);

    g.imageSmoothingEnabled = this.artMode !== 'amiga';
    if (img.complete && img.naturalWidth) g.drawImage(img, 0, 0, W, H);
    else { g.fillStyle = '#4e7844'; g.fillRect(0, 0, W, H); }

    this._drawPaintedOpponent(g, W, H);

    for (const p of this.particles) {
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.rot);
      g.globalAlpha = Math.max(0, Math.min(1, p.life));
      g.fillStyle = p.col;
      g.fillRect(-p.len / 2, -p.thick / 2, p.len, p.thick);
      g.restore();
    }

    if (this.flash > 0) {
      g.fillStyle = `rgba(255, 240, 190, ${this.flash * 0.32})`;
      g.fillRect(0, 0, W, H);
    }
    g.restore();

    if (!this.playerUnhorsed) this._drawPaintedLance(g, W, H);

    // Top tournament header bar
    g.save();
    g.fillStyle = 'rgba(18, 12, 8, 0.86)';
    g.fillRect(0, 0, W, 56);
    g.strokeStyle = '#d4a64c';
    g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(0, 56); g.lineTo(W, 56); g.stroke();

    g.fillStyle = '#fae19c';
    g.font = 'bold 16px Georgia, serif';
    g.textAlign = 'left';
    g.fillText(`ASHBY-DE-LA-ZOUCHE  ·  ${this.playerLord.short} vs ${this.opponent.name}`, 18, 25);
    g.fillStyle = '#dfd0b0';
    g.font = '600 11.5px system-ui, sans-serif';
    g.fillText(`STAKES: ${this.stakesText}  ·  PASS ${this.pass} OF ${this.maxPasses}  ·  SCORE ${this.playerHits}–${this.enemyHits}`, 18, 44);

    const msg = this.bannerMsg || (this.phase === 'ready' ? 'CLICK OR PRESS SPACE TO LOWER LANCE & CHARGE!' : 'AIM GOLDEN CROSSHAIR AT THE GOLDEN SHIELD BOSS!');
    g.fillStyle = 'rgba(16, 10, 6, 0.88)';
    g.fillRect(W * 0.12, H - 54, W * 0.76, 38);
    g.strokeStyle = '#d9ae59';
    g.strokeRect(W * 0.12, H - 54, W * 0.76, 38);
    g.fillStyle = '#ffebb2';
    g.font = 'bold 13px system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText(msg, W / 2, H - 30);
    g.restore();
  }
}
