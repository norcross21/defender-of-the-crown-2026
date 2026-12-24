import { sound } from './audio.js';

// 2026 Pure Museum-Grade Cinematic War-Film Battle Engine (60 FPS)
// ZERO vector puppets, ZERO yellow floating orb blobs, ZERO empty hillside flashes!
// Always centers on our breathtaking 2026 oil-painted Saxon heavy cavalry charge (battle_charge.jpg)
// with dynamic cinema camera choreography, high-sky feathered arrow volleys, muddy hoof-dust plumes,
// distant flaming catapult meteors, and glowing victory dawn crossfade!
export class BattleGame {
  constructor(canvas, opts) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.territoryName = opts.territoryName;
    this.playerLord = opts.playerLord;
    this.enemyName = opts.enemyName;
    this.enemyColor = opts.enemyColor || '#9c2424';
    this.enemyLeadership = opts.enemyLeadership ?? 6;
    this.pArmy = { ...opts.playerArmy };
    this.eArmy = { ...opts.enemyArmy };
    this.wallBonus = opts.wallBonus || 0;
    this.robinBoost = !!opts.robinBoost;
    this.artMode = opts.artMode || 'hd';
    this.onComplete = opts.onComplete;

    this.bgCharge = new Image(); this.bgCharge.src = '/art/hd/battle_charge.jpg';
    this.bgDawn = new Image(); this.bgDawn.src = '/art/hd/coronation.jpg';
    this.bgAmiga = new Image(); this.bgAmiga.src = '/art/amiga/surprise.png';
    this.heroPortrait = new Image(); this.heroPortrait.src = `/art/hd/${opts.playerLord.portrait || 'hero_wilfred.jpg'}`;

    this.tactic = 'stand';
    this.t = 0;
    this.roundTimer = 0;
    this.clashOffset = 0;
    this.victoryFade = 0;
    this.finished = false;
    this.finishTimer = 0;
    this.outcome = null;
    this.arrows = [];
    this.smoke = [];
    this.embers = [];
    this.boulders = [];
    this.shake = 0;
    this.banner = this.robinBoost
      ? 'ROBIN OF LOCKSLEY’S ARCHERS DARKEN THE SKY FROM THE WOODS! COMMAND YOUR HOST!'
      : this.wallBonus > 0
        ? `STORMING ${this.territoryName.toUpperCase()} CASTLE! COMMAND YOUR ASSAULT HOST!`
        : `BATTLE FOR ${this.territoryName.toUpperCase()}! CHOOSE YOUR TACTICS AS THE HOSTS COLLIDE!`;

    // Pre-seed subtle sunlit hoof-dust clouds along the lower mud road
    for (let i = 0; i < 12; i++) {
      this.smoke.push({
        x: 140 + Math.random() * 1000, y: 560 + Math.random() * 120,
        vx: -28 - Math.random() * 35, vy: -8 - Math.random() * 14,
        r: 36 + Math.random() * 48, grow: 14, alpha: 0.22,
        col: [188, 170, 138], life: 2.2 + Math.random() * 2, maxLife: 4.2
      });
    }

    sound.playHorn([62, 65, 69, 74]);
  }

  destroy() {}

  setTactic(tac) {
    if (this.finished) return;
    this.tactic = tac;
    sound.playClick();
    if (tac === 'ferocious') {
      this.banner = 'FEROCIOUS ATTACK! SAXON HEAVY CAVALRY SURGES INTO THE BREACH!';
      sound.playHorn([69, 74]);
      sound.playHooves(0.85, 1.08);
    } else if (tac === 'stand') {
      this.banner = 'STAND AND FIGHT! SHIELDS LOCKED IN AN UNBROKEN SAXON WALL!';
    } else if (tac === 'outflank') {
      this.banner = 'OUTFLANKING CHARGE! HEAVY KNIGHTS SWEEP AROUND THE NORMAN FLANK!';
      sound.playHooves(0.75, 1.05);
    } else if (tac === 'retreat') {
      this.banner = 'WILD RETREAT! SOUND THE HORNS AND PRESERVE YOUR SURVIVING HOST!';
      sound.playHorn([62, 57, 53]);
      this.pArmy.soldiers = Math.max(0, Math.floor(this.pArmy.soldiers * 0.85));
      this.finished = true;
      this.finishTimer = 1.6;
      this.outcome = { won: false, retreated: true, playerArmy: this.pArmy, enemyArmy: this.eArmy };
    }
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
    const pPow = this._power(this.pArmy, pLead, 0);
    const ePow = this._power(this.eArmy, this.enemyLeadership, this.wallBonus);

    let pOff = 1.0, pDef = 1.0;
    if (this.tactic === 'ferocious') { pOff = 1.38; pDef = 1.32; }
    else if (this.tactic === 'outflank') { pOff = this.pArmy.knights > 0 ? 1.24 : 0.95; pDef = 0.92; }
    else { pOff = 1.0; pDef = 0.86; }

    const ratio = (pPow + 6) / (ePow + 6);
    const eLoss = Math.max(1, Math.round((2.2 + Math.random() * 2.4) * pOff * Math.pow(ratio, 0.58) * (this.robinBoost ? 1.25 : 1)));
    const pLoss = Math.max(0, Math.round((1.8 + Math.random() * 2.1) * pDef * Math.pow(1 / ratio, 0.58)));

    this._applyLoss(this.eArmy, eLoss);
    if (this._total(this.eArmy) > 0 && pLoss > 0) this._applyLoss(this.pArmy, pLoss);

    this.shake = this.tactic === 'ferocious' ? 0.65 : 0.36;
    sound.playSwordClang(Math.random() < 0.38);

    const W = this.canvas.width, H = this.canvas.height;

    // Warm sunlit turf dust & war smoke rising naturally from the lower mud road & distant horizon!
    for (let i = 0; i < 6; i++) {
      this.smoke.push({
        x: W * (0.12 + Math.random() * 0.76),
        y: H * (0.78 + Math.random() * 0.14),
        vx: -42 - Math.random() * 38, vy: -16 - Math.random() * 22,
        r: 28 + Math.random() * 44, grow: 22, alpha: 0.28,
        col: i % 3 === 0 ? [98, 86, 68] : [196, 178, 144],
        life: 1.8 + Math.random() * 1.4, maxLife: 3.2
      });
    }
    // Floating hot battlefield embers drifting diagonally across the wind
    for (let i = 0; i < 10; i++) {
      this.embers.push({
        x: W * (0.15 + Math.random() * 0.75), y: H * (0.55 + Math.random() * 0.35),
        vx: -55 - Math.random() * 85, vy: -35 - Math.random() * 65,
        r: 1.4 + Math.random() * 2.0, life: 0.9 + Math.random() * 0.9
      });
    }
    // High-sky parabolic arrow volleys arcing strictly through the stormy clouds above the horsemen!
    const allyCount = this.robinBoost ? 14 : 7;
    for (let i = 0; i < allyCount; i++) {
      this.arrows.push({
        x: W * (0.04 + Math.random() * 0.18), y: H * (0.28 + Math.random() * 0.10),
        vx: 460 + Math.random() * 160, vy: -145 - Math.random() * 55,
        life: 1.05
      });
    }
    for (let i = 0; i < 6; i++) {
      this.arrows.push({
        x: W * (0.78 + Math.random() * 0.18), y: H * (0.28 + Math.random() * 0.10),
        vx: -460 - Math.random() * 160, vy: -145 - Math.random() * 55,
        life: 1.05
      });
    }
    // High-arcing blazing catapult meteor across the stormy sky if catapults are engaged
    if (this.pArmy.catapults > 0 && Math.random() < 0.55) {
      this.boulders.push({ x: W * 0.08, y: H * 0.36, vx: 420, vy: -220, life: 1.25 });
    }

    if (this._total(this.eArmy) <= 0) {
      this.finished = true;
      this.finishTimer = 2.1;
      this.banner = this._total(this.pArmy) <= 0
        ? 'VICTORY — THOUGH YOUR ARMY IS LAID WASTE!'
        : `GLORIOUS VICTORY! ${this.territoryName.toUpperCase()} FALLS TO YOUR BANNER!`;
      this.outcome = { won: true, retreated: false, playerArmy: this.pArmy, enemyArmy: this.eArmy };
      sound.playHorn([60, 64, 67, 72]);
    } else if (this._total(this.pArmy) <= 0) {
      this.finished = true;
      this.finishTimer = 2.2;
      this.banner = 'YOUR HOST IS SHATTERED! SURVIVORS FLEE BACK TO THE NORTH!';
      this.outcome = { won: false, retreated: false, playerArmy: this.pArmy, enemyArmy: this.eArmy };
      sound.playHorn([57, 53, 50]);
    }
  }

  step(dt) {
    this.t += dt;
    this.shake = Math.max(0, this.shake - dt * 2.2);

    const pPow = this._power(this.pArmy, this.playerLord.leadership, 0);
    const ePow = this._power(this.eArmy, this.enemyLeadership, this.wallBonus);
    const targetPush = ((pPow - ePow) / Math.max(10, pPow + ePow)) * 0.9;
    this.clashOffset += (targetPush - this.clashOffset) * Math.min(1, dt * 2.5);

    if (this.finished && this.outcome?.won) {
      this.victoryFade = Math.min(0.65, this.victoryFade + dt * 0.45);
    }

    for (const a of this.arrows) { a.x += a.vx * dt; a.y += a.vy * dt; a.vy += 280 * dt; a.life -= dt; }
    this.arrows = this.arrows.filter(a => a.life > 0 && a.y < this.canvas.height * 0.48);
    for (const s of this.smoke) { s.x += s.vx * dt; s.y += s.vy * dt; s.r += s.grow * dt; s.life -= dt; }
    this.smoke = this.smoke.filter(s => s.life > 0).slice(-80);
    for (const em of this.embers) { em.x += em.vx * dt; em.y += em.vy * dt; em.life -= dt; }
    this.embers = this.embers.filter(em => em.life > 0);
    for (const b of this.boulders) { b.x += b.vx * dt; b.y += b.vy * dt; b.vy += 320 * dt; b.life -= dt; }
    this.boulders = this.boulders.filter(b => b.life > 0);

    if (this.finished) {
      this.finishTimer -= dt;
      if (this.finishTimer <= 0 && this.onComplete) {
        const cb = this.onComplete; this.onComplete = null;
        cb(this.outcome);
      }
      return;
    }

    this.roundTimer += dt;
    if (this.roundTimer >= 0.72) {
      this.roundTimer = 0;
      this._clashRound();
    }
  }

  render() {
    const g = this.ctx;
    const W = this.canvas.width, H = this.canvas.height;
    const img = this.artMode === 'amiga' ? this.bgAmiga : this.bgCharge;

    g.save();
    // Dynamic cinema camera choreography across the oil-painted heavy cavalry charge!
    const rush = this.tactic === 'ferocious' ? 0.055 : this.tactic === 'outflank' ? 0.038 : 0.018;
    const zoom = 1.04 + rush + Math.sin(this.t * 0.48) * 0.025;
    const panX = this.clashOffset * -24 + Math.sin(this.t * 0.36) * 14 + (this.shake ? (Math.random() - 0.5) * 14 * this.shake : 0);
    const panY = (this.tactic === 'ferocious' ? Math.sin(this.t * 15) * 3.5 : Math.sin(this.t * 8) * 1.4) + (this.shake ? (Math.random() - 0.5) * 10 * this.shake : 0);
    g.translate(W / 2 + panX, H / 2 + panY);
    g.scale(zoom, zoom);
    g.translate(-W / 2, -H / 2);

    g.imageSmoothingEnabled = this.artMode !== 'amiga';
    if (img.complete && img.naturalWidth) g.drawImage(img, 0, 0, W, H);
    else { g.fillStyle = '#3d4d35'; g.fillRect(0, 0, W, H); }

    // Golden dawn victory glow crossfade on triumph!
    if (this.artMode !== 'amiga' && this.victoryFade > 0.01 && this.bgDawn.complete && this.bgDawn.naturalWidth) {
      g.save();
      g.globalAlpha = this.victoryFade;
      g.drawImage(this.bgDawn, 0, 0, W, H);
      g.restore();
    }

    // Subtle high-sky dark-wood feathered arrow arcs strictly across the stormy clouds!
    g.strokeStyle = 'rgba(42, 34, 24, 0.72)';
    g.lineWidth = 1.8;
    for (const a of this.arrows) {
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(a.x - a.vx * 0.036, a.y - a.vy * 0.036); g.stroke();
    }

    // Distant soaring blazing catapult meteor across the storm clouds
    for (const b of this.boulders) {
      g.save(); g.globalCompositeOperation = 'lighter';
      const bg = g.createRadialGradient(b.x, b.y, 1, b.x, b.y, 18);
      bg.addColorStop(0, '#fff7c2'); bg.addColorStop(0.35, 'rgba(255,118,22,0.85)'); bg.addColorStop(1, 'rgba(255,40,0,0)');
      g.fillStyle = bg; g.beginPath(); g.arc(b.x, b.y, 18, 0, Math.PI * 2); g.fill();
      g.restore();
    }

    // Soft sunlit mud-dust clouds rising organically from beneath the thundering hooves
    for (const s of this.smoke) {
      const al = Math.max(0, (s.life / s.maxLife) * s.alpha);
      const sg = g.createRadialGradient(s.x, s.y, 2, s.x, s.y, s.r);
      sg.addColorStop(0, `rgba(${s.col[0]},${s.col[1]},${s.col[2]},${al})`);
      sg.addColorStop(1, `rgba(${s.col[0]},${s.col[1]},${s.col[2]},0)`);
      g.fillStyle = sg; g.beginPath(); g.arc(s.x, s.y, s.r, 0, Math.PI * 2); g.fill();
    }

    // Fine drifting glowing battlefield sparks & embers
    g.save(); g.globalCompositeOperation = 'lighter';
    for (const em of this.embers) {
      g.globalAlpha = Math.min(1, em.life);
      g.fillStyle = '#ffcf72';
      g.beginPath(); g.arc(em.x, em.y, em.r, 0, Math.PI * 2); g.fill();
    }
    g.restore();

    // Subtle filmic vignette
    const vig = g.createRadialGradient(W * 0.5, H * 0.5, W * 0.30, W * 0.5, H * 0.5, W * 0.66);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(8, 6, 4, 0.52)');
    g.fillStyle = vig; g.fillRect(0, 0, W, H);
    g.restore();

    // Top Sculpted Cinematic Battle Header with Hero Portrait & Tug-of-War Momentum Bar
    g.save();
    g.fillStyle = 'rgba(14, 10, 7, 0.90)';
    g.fillRect(0, 0, W, 84);
    g.strokeStyle = '#d4a64c'; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(0, 84); g.lineTo(W, 84); g.stroke();

    if (this.heroPortrait.complete && this.heroPortrait.naturalWidth) {
      g.drawImage(this.heroPortrait, 14, 11, 62, 62);
      g.strokeStyle = '#e5bd5c'; g.lineWidth = 2; g.strokeRect(14, 11, 62, 62);
    }

    const fmt = a => `${a.soldiers} Soldier${a.soldiers === 1 ? '' : 's'} · ${a.knights} Knight${a.knights === 1 ? '' : 's'} · ${a.catapults} Catapult${a.catapults === 1 ? '' : 's'}`;
    g.fillStyle = '#fae19c'; g.font = 'bold 15px Georgia, serif'; g.textAlign = 'left';
    g.fillText(`YOUR HOST (${this.playerLord.short})`, 88, 30);
    g.fillStyle = '#e7f2ff'; g.font = 'bold 13px system-ui';
    g.fillText(fmt(this.pArmy), 88, 56);

    const pNow = this._power(this.pArmy, this.playerLord.leadership, 0);
    const eNow = this._power(this.eArmy, this.enemyLeadership, this.wallBonus);
    const share = pNow / Math.max(1, pNow + eNow);
    const bx = W * 0.37, bw = W * 0.26;
    g.fillStyle = '#f5cb66'; g.font = 'bold 12px system-ui'; g.textAlign = 'center';
    g.fillText(`BATTLE FOR ${this.territoryName.toUpperCase()}  ·  ${this.tactic.toUpperCase()}`, W / 2, 24);
    g.fillStyle = this.enemyColor; g.fillRect(bx, 34, bw, 14);
    g.fillStyle = this.playerLord.color; g.fillRect(bx, 34, bw * share, 14);
    g.strokeStyle = '#f2d388'; g.lineWidth = 1.4; g.strokeRect(bx, 34, bw, 14);
    g.fillStyle = '#fff5d1'; g.fillRect(bx + bw * share - 2, 31, 4, 20);
    g.fillStyle = '#d9c59a'; g.font = '600 11px system-ui';
    g.fillText(this.wallBonus ? `CASTLE WALL BONUS +${Math.round(this.wallBonus * 0.5)}%` : (this.robinBoost ? '★ SHERWOOD ARCHERS SUPPORTING' : 'BATTLE MOMENTUM'), W / 2, 68);

    g.fillStyle = '#ff9d8f'; g.font = 'bold 15px Georgia, serif'; g.textAlign = 'right';
    g.fillText(this.enemyName.toUpperCase(), W - 20, 30);
    g.fillStyle = '#ffe5de'; g.font = 'bold 13px system-ui';
    g.fillText(fmt(this.eArmy), W - 20, 56);

    g.fillStyle = 'rgba(14, 10, 7, 0.88)';
    g.fillRect(W * 0.07, H - 48, W * 0.86, 34);
    g.strokeStyle = '#d4a64c'; g.strokeRect(W * 0.07, H - 48, W * 0.86, 34);
    g.fillStyle = '#ffebb2'; g.font = 'bold 12.5px system-ui'; g.textAlign = 'center';
    g.fillText(this.banner, W / 2, H - 26);
    g.restore();
  }
}
