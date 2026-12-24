import { sound } from './audio.js';

// First-Person Ashby-de-la-Zouche Tournament Jousting Engine (60 FPS)
// Features galloping camera bob, synced Amiga KaKlop hoofbeats, lance sway, shield sweet-spot, and slow-mo unhorsing!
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

    this.phase = 'ready'; // ready | charging | impact | done
    this.pass = 1;
    this.maxPasses = 3;
    this.playerHits = 0;
    this.enemyHits = 0;
    this.z = 1.0; // opponent distance: 1.0 (far lists) -> 0.0 (clash!)
    this.t = 0;
    this.impactTimer = 0;
    this.hoofTimer = 0;
    this.shake = 0;
    this.bannerMsg = '';
    this.outcome = null;

    // Player lance aim (normalized -1..1 in screen center zone)
    this.aimX = 0.05;
    this.aimY = -0.04;
    this.targetAimX = 0.05;
    this.targetAimY = -0.04;
    this.keys = {};
    this.particles = [];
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
    this.bannerMsg = `PASS ${this.pass} · STEADY YOUR LANCE ON THE SHIELD BOSS!`;
    sound.playHorn([67, 71, 74, 79]);
  }

  _spawnSplinters(x, y, count = 26, gold = false) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 140 + Math.random() * 440;
      this.particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 120,
        rot: Math.random() * 6.28,
        vr: (Math.random() - 0.5) * 18,
        len: 10 + Math.random() * 24,
        col: gold ? '#ffe385' : (i % 3 === 0 ? '#f0cf88' : i % 3 === 1 ? '#b8763c' : '#6e3d19'),
        life: 0.7 + Math.random() * 0.65
      });
    }
  }

  _evaluateImpact() {
    const W = this.canvas.width, H = this.canvas.height;
    // Where the opponent shield center sits at z=0
    const shieldX = W * 0.505;
    const shieldY = H * 0.455;
    const horseY = H * 0.67;

    const tipX = W * 0.5 + this.aimX * W * 0.34;
    const tipY = H * 0.5 + this.aimY * H * 0.34;

    const distShield = Math.hypot(tipX - shieldX, tipY - shieldY);
    const distHorse = Math.hypot(tipX - shieldX, tipY - horseY);

    // Authentic 1986 horse-strike disgrace rule!
    if (distHorse < 58 && tipY > H * 0.585) {
      sound.playLanceCrash(false);
      sound.playCrowdCheer(true);
      this.shake = 1.0;
      this._spawnSplinters(tipX, tipY, 22, false);
      this.bannerMsg = 'FOUL BLOW! YOU STRUCK THE CHARGER — BANISHED IN DISGRACE!';
      this.outcome = { result: 'disgraced', won: false, message: 'Because you killed a horse you are banished from the tournament!' };
      this.phase = 'impact';
      this.impactTimer = 2.6;
      return;
    }

    const pSkill = this.playerLord.jousting;
    const eSkill = this.opponent.jousting;
    const sweetRadius = 38 + pSkill * 2.4;
    const hitRadius = 84 + pSkill * 3.2;

    if (distShield <= sweetRadius) {
      // DIRECT DEAD-CENTER SHIELD SHATTER -> UNHORSED!
      this.enemyUnhorsed = true;
      this.unhorseVel = { x: 185, y: -260, rot: 4.2, ox: 0, oy: 0, angle: 0 };
      this.shake = 1.0;
      sound.playLanceCrash(true);
      this._spawnSplinters(shieldX, shieldY, 38, false);
      this._spawnSplinters(shieldX, shieldY, 16, true);
      this.bannerMsg = `MAGNIFICENT STRIKE! ${this.opponent.short.toUpperCase()} IS UNHORSED!`;
      this.outcome = { result: 'win', won: true, message: `With a thunderous strike on the shield boss, you unhorse ${this.opponent.name}!` };
      this.phase = 'impact';
      this.impactTimer = 2.6;
      return;
    }

    // Check if enemy unhorses player (scales with opponent Jousting skill)
    const enemyChance = Math.max(0.15, Math.min(0.68, (eSkill - pSkill) * 0.07 + 0.32));
    if (distShield > hitRadius && Math.random() < enemyChance) {
      this.playerUnhorsed = true;
      this.shake = 1.2;
      sound.playLanceCrash(true);
      this._spawnSplinters(W * 0.5, H * 0.5, 32, false);
      this.bannerMsg = `${this.opponent.short.toUpperCase()}'S LANCE CATCHES YOUR SHIELD — UNHORSED!`;
      this.outcome = { result: 'lose', won: false, message: `${this.opponent.name} shatters his lance squarely against your breastplate and unhorses you!` };
      this.phase = 'impact';
      this.impactTimer = 2.5;
      return;
    }

    // Glancing blow / broken lances -> next pass or judges' decision
    sound.playLanceCrash(false);
    this.shake = 0.65;
    this._spawnSplinters(tipX, tipY, 20, distShield <= hitRadius);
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

    // Keyboard lance steering
    const spd = 1.25;
    if (this.keys.ArrowLeft || this.keys.KeyA) this.targetAimX = Math.max(-0.85, this.targetAimX - spd * dt);
    if (this.keys.ArrowRight || this.keys.KeyD) this.targetAimX = Math.min(0.85, this.targetAimX + spd * dt);
    if (this.keys.ArrowUp || this.keys.KeyW) this.targetAimY = Math.max(-0.7, this.targetAimY - spd * dt);
    if (this.keys.ArrowDown || this.keys.KeyS) this.targetAimY = Math.min(0.7, this.targetAimY + spd * dt);

    // Gallop sway reduced by player's Jousting rating (Wilfred=8, Wolfric=10 rock-steady!)
    const swayAmp = this.phase === 'charging' ? Math.max(0.025, 0.145 - this.playerLord.jousting * 0.011) : 0.015;
    const swayX = Math.sin(this.t * 6.8) * swayAmp;
    const swayY = Math.cos(this.t * 11.4) * swayAmp * 0.9;
    this.aimX += (this.targetAimX + swayX - this.aimX) * Math.min(1, dt * 11);
    this.aimY += (this.targetAimY + swayY - this.aimY) * Math.min(1, dt * 11);

    // Update splinters
    for (const p of this.particles) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 680 * dt;
      p.rot += p.vr * dt; p.life -= dt;
    }
    this.particles = this.particles.filter(p => p.life > 0);

    if (this.phase === 'charging') {
      // Accelerate dramatically down the lists (~3.1 seconds per full gallop pass)
      const speed = 0.25 + (1 - this.z) * 0.26;
      this.z -= speed * dt;
      this.hoofTimer -= dt;
      if (this.hoofTimer <= 0) {
        this.hoofTimer = 0.26 - (1 - this.z) * 0.08;
        sound.playHooves(0.55 + (1 - this.z) * 0.45, 0.92 + (1 - this.z) * 0.22);
      }
      if (this.z <= 0) {
        this.z = 0;
        this._evaluateImpact();
      }
    } else if (this.phase === 'impact') {
      if (this.enemyUnhorsed) {
        this.unhorseVel.ox += this.unhorseVel.x * dt;
        this.unhorseVel.oy += this.unhorseVel.y * dt;
        this.unhorseVel.y += 580 * dt;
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

  _drawOpponentKnight(g, W, H) {
    const prog = 1 - this.z;
    const scale = 0.14 + Math.pow(prog, 1.85) * 1.18;
    const gallopBob = this.phase === 'charging' ? Math.abs(Math.sin(this.t * 14)) * 11 * scale : 0;
    const cx = W * 0.505 + (this.enemyUnhorsed ? this.unhorseVel.ox * 0.2 : 0);
    const cy = H * (0.53 + prog * 0.14) - gallopBob;

    g.save();
    g.translate(cx, cy);
    g.scale(scale, scale);

    // Rich sunlit dust plume & grounded turf shadow beneath hooves
    const gSh = g.createRadialGradient(0, 128, 12, 0, 128, 92);
    gSh.addColorStop(0, 'rgba(32, 22, 12, 0.62)'); gSh.addColorStop(1, 'rgba(32, 22, 12, 0)');
    g.fillStyle = gSh; g.beginPath(); g.ellipse(0, 128, 92, 24, 0, 0, Math.PI * 2); g.fill();
    if (this.phase === 'charging') {
      const dg = g.createRadialGradient(0, 122, 14, 0, 122, 112);
      dg.addColorStop(0, 'rgba(228, 206, 158, 0.44)'); dg.addColorStop(1, 'rgba(228, 206, 158, 0)');
      g.fillStyle = dg; g.beginPath(); g.ellipse(0, 122, 112 + Math.sin(this.t * 16) * 12, 28, 0, 0, Math.PI * 2); g.fill();
    }

    const capCol = this.opponent.color || '#8c1e1e';
    const trimCol = this.opponent.border || '#e6bd64';

    // Muscular sculpted destrier warhorse legs & hooves in full gallop stride
    const stride = Math.sin(this.t * 14) * 20;
    for (const [lx, dy] of [[-29, stride * 0.45], [29, -stride * 0.45]]) {
      g.fillStyle = '#241a13';
      g.beginPath();
      g.moveTo(lx - 8, 62); g.quadraticCurveTo(lx - 11, 92 + dy * 0.5, lx - 6, 122 + dy * 0.4);
      g.lineTo(lx + 7, 122 + dy * 0.4); g.quadraticCurveTo(lx + 10, 92 + dy * 0.5, lx + 8, 62);
      g.closePath(); g.fill();
      g.fillStyle = '#140e0a';
      g.beginPath(); g.roundRect(lx - 8, 118 + dy * 0.4, 16, 10, 3); g.fill();
    }

    // Painterly draped silk heraldic caparison (folds shaded in warm sunlight from left & shadow on right!)
    const cg = g.createLinearGradient(-56, 8, 56, 108);
    cg.addColorStop(0, capCol); cg.addColorStop(0.55, capCol); cg.addColorStop(1, '#260a0a');
    g.fillStyle = cg;
    g.strokeStyle = trimCol; g.lineWidth = 3.2;
    g.beginPath();
    g.moveTo(-46, 6); g.quadraticCurveTo(0, -2, 46, 6);
    g.quadraticCurveTo(58, 52, 54, 96); g.quadraticCurveTo(26, 104, 0, 110); g.quadraticCurveTo(-26, 104, -54, 96);
    g.quadraticCurveTo(-58, 52, -46, 6); g.closePath();
    g.fill(); g.stroke();
    // Subtle cloth fold shadows
    g.strokeStyle = 'rgba(0,0,0,0.28)'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(-24, 18); g.quadraticCurveTo(-28, 60, -24, 98); g.moveTo(24, 18); g.quadraticCurveTo(28, 60, 24, 98); g.stroke();
    g.fillStyle = trimCol; g.fillRect(-4, 10, 8, 96);

    // Sculpted warhorse head, arched brow, riveted steel chanfron armor & feathered crest
    const hhg = g.createLinearGradient(-22, -6, 22, 54);
    hhg.addColorStop(0, '#5c4330'); hhg.addColorStop(1, '#24180f');
    g.fillStyle = hhg; g.beginPath(); g.ellipse(0, 24, 21, 34, 0, 0, Math.PI * 2); g.fill();
    const chg = g.createLinearGradient(-15, -4, 15, 48);
    chg.addColorStop(0, '#5a636c'); chg.addColorStop(0.4, '#e3ebf2'); chg.addColorStop(1, '#2b3138');
    g.fillStyle = chg; g.strokeStyle = '#1c2026'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(-13, -5); g.lineTo(13, -5); g.lineTo(11, 38); g.lineTo(0, 52); g.lineTo(-11, 38); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = trimCol; g.beginPath(); g.ellipse(0, -16, 8, 17, 0.1, 0, Math.PI * 2); g.fill();

    // --- RIDER (launches backward out of saddle in slow-mo when unhorsed!) ---
    g.save();
    if (this.enemyUnhorsed) {
      g.translate(this.unhorseVel.ox, this.unhorseVel.oy);
      g.rotate(this.unhorseVel.angle);
    }

    // Layered steel pauldrons & breastplate beneath heraldic surcoat
    const armorG = g.createLinearGradient(-46, -98, 46, -12);
    armorG.addColorStop(0, '#a6b1bc'); armorG.addColorStop(0.45, '#59636e'); armorG.addColorStop(1, '#23282e');
    g.fillStyle = armorG; g.strokeStyle = '#161a1f'; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(-44, -84); g.quadraticCurveTo(0, -104, 44, -84); g.lineTo(40, -6); g.lineTo(-40, -6); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = cg; g.fillRect(-26, -86, 52, 74);

    // Flowing wind-whipped ostrich plume crest
    const plumeWave = Math.sin(this.t * 17) * 11;
    const plG = g.createLinearGradient(0, -168, 52, -124);
    plG.addColorStop(0, trimCol); plG.addColorStop(1, capCol);
    g.fillStyle = plG;
    g.beginPath();
    g.moveTo(-4, -142); g.quadraticCurveTo(18 + plumeWave, -182, 54 + plumeWave, -138);
    g.quadraticCurveTo(22, -130, 2, -124); g.closePath(); g.fill();

    // Forged steel Great Helm with angled bevel, visor slits, and gold cross reinforcement
    const hg = g.createLinearGradient(-24, -146, 24, -92);
    hg.addColorStop(0, '#444c54'); hg.addColorStop(0.36, '#edf3f8'); hg.addColorStop(0.65, '#6a7480'); hg.addColorStop(1, '#242930');
    g.fillStyle = hg; g.strokeStyle = '#15181c'; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(-22, -140); g.quadraticCurveTo(0, -150, 22, -140); g.lineTo(24, -96); g.quadraticCurveTo(0, -88, -24, -96); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#0c0e12'; g.fillRect(-18, -124, 36, 5.5);
    g.fillStyle = '#e5bd5c'; g.fillRect(-3, -143, 6, 48); g.fillRect(-18, -128, 36, 3.5);

    // Rival's couched lance & steel tip glint
    g.fillStyle = '#75461e'; g.strokeStyle = '#291508'; g.lineWidth = 2;
    g.beginPath();
    g.moveTo(-46, -54); g.lineTo(-70 - prog * 36, -34 + prog * 18); g.lineTo(-54 - prog * 30, -24 + prog * 18); g.lineTo(-34, -46);
    g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#ffffff';
    g.beginPath(); g.arc(-62 - prog * 34, -29 + prog * 18, 4.5 + prog * 5, 0, Math.PI * 2); g.fill();

    // SCULPTED HERALDIC HEATER SHIELD (YOUR TARGET!)
    g.save();
    g.translate(4, -56);
    const sg = g.createLinearGradient(-44, -46, 44, 62);
    sg.addColorStop(0, this.opponent.light || capCol); sg.addColorStop(0.35, capCol); sg.addColorStop(1, '#240909');
    g.fillStyle = sg; g.strokeStyle = trimCol; g.lineWidth = 5;
    g.beginPath();
    g.moveTo(-44, -46); g.lineTo(44, -46); g.lineTo(42, 10);
    g.quadraticCurveTo(36, 48, 0, 62); g.quadraticCurveTo(-36, 48, -42, 10); g.closePath();
    g.fill(); g.stroke();
    g.fillStyle = trimCol; g.fillRect(-7, -44, 14, 100); g.fillRect(-40, -10, 80, 14);
    // Embossed gold boss sweet-spot
    const bossGlow = this.phase === 'charging' ? 0.5 + 0.5 * Math.sin(this.t * 10) : 0.4;
    const bgg = g.createRadialGradient(-3, -6, 2, 0, -3, 14);
    bgg.addColorStop(0, '#fffce0'); bgg.addColorStop(0.6, '#e8b948'); bgg.addColorStop(1, '#6e450e');
    g.fillStyle = bgg; g.strokeStyle = '#5c380a'; g.lineWidth = 2;
    g.beginPath(); g.arc(0, -3, 13.5, 0, Math.PI * 2); g.fill(); g.stroke();
    if (this.phase === 'charging' && prog > 0.35) {
      g.strokeStyle = `rgba(255, 240, 150, ${bossGlow * 0.85})`; g.lineWidth = 2.6;
      g.beginPath(); g.arc(0, -3, 22 + bossGlow * 5, 0, Math.PI * 2); g.stroke();
    }
    g.restore();

    g.restore();
    g.restore();
  }

  _drawPlayerLance(g, W, H) {
    const tipX = W * 0.5 + this.aimX * W * 0.34;
    const tipY = H * 0.5 + this.aimY * H * 0.34;
    const baseX = W * 0.86;
    const baseY = H * 1.06;

    // Aiming sight ring at lance tip
    g.save();
    g.strokeStyle = 'rgba(255, 232, 142, 0.78)';
    g.lineWidth = 2;
    g.beginPath(); g.arc(tipX, tipY, 16, 0, Math.PI * 2); g.stroke();
    g.beginPath();
    g.moveTo(tipX - 24, tipY); g.lineTo(tipX - 8, tipY);
    g.moveTo(tipX + 8, tipY); g.lineTo(tipX + 24, tipY);
    g.moveTo(tipX, tipY - 24); g.lineTo(tipX, tipY - 8);
    g.moveTo(tipX, tipY + 8); g.lineTo(tipX, tipY + 24);
    g.stroke();

    // Fluted ash-wood jousting lance tapering cleanly from foreground into perspective
    const ang = Math.atan2(tipY - baseY, tipX - baseX);
    const nx = -Math.sin(ang), ny = Math.cos(ang);
    const lg = g.createLinearGradient(baseX, baseY, tipX, tipY);
    lg.addColorStop(0, '#593317'); lg.addColorStop(0.5, '#c48947'); lg.addColorStop(0.92, '#e2be84'); lg.addColorStop(1, '#dce6ef');
    g.fillStyle = lg;
    g.strokeStyle = '#291508';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(baseX + nx * 38, baseY + ny * 38);
    g.lineTo(tipX + nx * 3.5, tipY + ny * 3.5);
    g.lineTo(tipX - nx * 3.5, tipY - ny * 3.5);
    g.lineTo(baseX - nx * 38, baseY - ny * 38);
    g.closePath();
    g.fill(); g.stroke();

    // Steel vamplate (conical hand-shield guard near bottom right)
    const vx = baseX + (tipX - baseX) * 0.22;
    const vy = baseY + (tipY - baseY) * 0.22;
    const vg = g.createRadialGradient(vx - 10, vy - 10, 6, vx, vy, 58);
    vg.addColorStop(0, '#eff5fa'); vg.addColorStop(0.55, '#7e8994'); vg.addColorStop(1, '#262b30');
    g.fillStyle = vg;
    g.beginPath(); g.ellipse(vx, vy, 54, 48, ang, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#d4aa52'; g.lineWidth = 3; g.stroke();

    // Subtle steel helmet visor silhouette frame at very top/bottom corners for visceral immersion!
    const vis = g.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.38, W * 0.5, H * 0.5, Math.hypot(W, H) * 0.56);
    vis.addColorStop(0, 'rgba(0,0,0,0)');
    vis.addColorStop(0.84, 'rgba(8,10,14,0.22)');
    vis.addColorStop(1, 'rgba(4,6,10,0.82)');
    g.fillStyle = vis;
    g.fillRect(0, 0, W, H);
    g.restore();
  }

  render() {
    const g = this.ctx;
    const W = this.canvas.width, H = this.canvas.height;
    const img = this.artMode === 'amiga' ? this.bgAmiga : this.bgHd;

    g.save();
    // Galloping camera bob + zoom-in rush + impact trauma shake!
    const prog = 1 - this.z;
    const zoom = 1 + (this.phase === 'charging' ? prog * 0.14 : 0);
    const bobY = this.phase === 'charging' ? Math.sin(this.t * 14) * 6 : 0;
    const shX = this.shake ? (Math.random() - 0.5) * 26 * this.shake : 0;
    const shY = this.shake ? (Math.random() - 0.5) * 26 * this.shake : 0;
    const tilt = this.playerUnhorsed ? Math.min(0.65, (2.5 - this.impactTimer) * 0.65) : 0;

    g.translate(W / 2 + shX, H / 2 + bobY + shY);
    g.rotate(tilt);
    g.scale(zoom, zoom);
    g.translate(-W / 2, -H / 2);

    g.imageSmoothingEnabled = this.artMode !== 'amiga';
    if (img.complete && img.naturalWidth) {
      g.drawImage(img, 0, 0, W, H);
    } else {
      g.fillStyle = '#4e7844'; g.fillRect(0, 0, W, H);
    }

    // Draw approaching rival knight in the central lane
    this._drawOpponentKnight(g, W, H);

    // Draw splinter particles
    for (const p of this.particles) {
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.rot);
      g.globalAlpha = Math.max(0, Math.min(1, p.life));
      g.fillStyle = p.col;
      g.fillRect(-p.len / 2, -2.5, p.len, 5);
      g.restore();
    }

    g.restore();

    // First-person lance & visor HUD
    if (!this.playerUnhorsed) this._drawPlayerLance(g, W, H);

    // Top tournament header bar
    g.save();
    g.fillStyle = 'rgba(18, 12, 8, 0.84)';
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

    // Bottom guidance banner
    const msg = this.bannerMsg || (this.phase === 'ready' ? 'CLICK OR PRESS SPACE TO LOWER LANCE & CHARGE!' : 'AIM GOLDEN CROSSHAIR AT THE CENTER OF HIS SHIELD!');
    g.fillStyle = 'rgba(16, 10, 6, 0.86)';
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
