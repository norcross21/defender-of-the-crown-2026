import { sound } from './audio.js';

// 2026 Cinematic Tactical Field Battle Panorama (60 FPS)
// Zero cartoon box-men! Integrates sweeping distant battle silhouettes, rippling heraldic war standards,
// bristling sunlit spear hedges, soaring arrow volleys, catapult impacts, drifting valley battle smoke,
// dynamic Ken Burns camera motion, and painted commander portrait banners over our 2026 Constable oil valley!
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
    this.pStart = Math.max(1, this._power(opts.playerArmy, opts.playerLord.leadership, 0));
    this.eStart = Math.max(1, this._power(opts.enemyArmy, this.enemyLeadership, opts.wallBonus || 0));
    this.wallBonus = opts.wallBonus || 0;
    this.robinBoost = !!opts.robinBoost;
    this.artMode = opts.artMode || 'hd';
    this.onComplete = opts.onComplete;

    this.bgHd = new Image(); this.bgHd.src = '/art/hd/battle.jpg';
    this.bgCharge = new Image(); this.bgCharge.src = '/art/hd/battle_charge.jpg';
    this.bgFallback = new Image(); this.bgFallback.src = '/art/hd/siege.jpg';
    this.bgAmiga = new Image(); this.bgAmiga.src = '/art/amiga/surprise.png';
    this.heroPortrait = new Image(); this.heroPortrait.src = `/art/hd/${opts.playerLord.portrait || 'hero_wilfred.jpg'}`;
    this.chargeBlend = 0;

    this.tactic = 'stand';
    this.t = 0;
    this.roundTimer = 0;
    this.clashOffset = 0; // dynamic front-line push (-1..+1)
    this.finished = false;
    this.finishTimer = 0;
    this.outcome = null;
    this.arrows = [];
    this.smoke = [];
    this.flashes = [];
    this.boulders = [];
    this.shake = 0;
    this.banner = this.robinBoost
      ? 'ROBIN OF LOCKSLEY’S ARCHERS DARKEN THE SKY FROM THE WOODS! COMMAND YOUR HOST!'
      : `BATTLE FOR ${this.territoryName.toUpperCase()}! CHOOSE YOUR TACTICS AS THE HOSTS COLLIDE!`;

    // Pre-seed atmospheric valley dust
    for (let i = 0; i < 16; i++) {
      this.smoke.push({
        x: 340 + Math.random() * 600, y: 420 + Math.random() * 140,
        vx: (Math.random() - 0.5) * 26, vy: -8 - Math.random() * 14,
        r: 28 + Math.random() * 44, grow: 14, alpha: 0.24,
        col: [194, 178, 146], life: 2.5 + Math.random() * 2, maxLife: 4.5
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
      this.banner = 'FEROCIOUS ATTACK! SAXON BANNERS SURGE FORWARD INTO THE BREACH!';
      sound.playHorn([69, 74]);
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

    this.shake = this.tactic === 'ferocious' ? 0.65 : 0.4;
    sound.playSwordClang(Math.random() < 0.35);

    const W = this.canvas.width, H = this.canvas.height;
    const cx = W * (0.5 + this.clashOffset * 0.14);

    // Steel clash glints & rising battlefield dust along the valley melee line!
    for (let i = 0; i < 14; i++) {
      this.flashes.push({
        x: cx + (Math.random() - 0.5) * 180,
        y: H * (0.58 + Math.random() * 0.18),
        r: 8 + Math.random() * 14,
        life: 0.18 + Math.random() * 0.18
      });
    }
    for (let i = 0; i < 8; i++) {
      this.smoke.push({
        x: cx + (Math.random() - 0.5) * 260,
        y: H * (0.64 + Math.random() * 0.14),
        vx: (Math.random() - 0.5) * 35, vy: -18 - Math.random() * 22,
        r: 22 + Math.random() * 34, grow: 22, alpha: 0.32,
        col: i % 3 === 0 ? [112, 98, 78] : [206, 188, 152],
        life: 1.8 + Math.random() * 1.4, maxLife: 3.2
      });
    }
    // Sweeping arched arrow volleys darkening the valley sky
    const allyCount = this.robinBoost ? 18 : 10;
    for (let i = 0; i < allyCount; i++) {
      this.arrows.push({
        x: W * (0.14 + Math.random() * 0.22), y: H * (0.58 + Math.random() * 0.16),
        vx: 380 + Math.random() * 180, vy: -170 - Math.random() * 90,
        life: 0.95, ally: true
      });
    }
    for (let i = 0; i < 9; i++) {
      this.arrows.push({
        x: W * (0.64 + Math.random() * 0.22), y: H * (0.58 + Math.random() * 0.16),
        vx: -380 - Math.random() * 160, vy: -170 - Math.random() * 90,
        life: 0.95, ally: false
      });
    }
    // Catapult flaming boulder volley if either host brought siege engines!
    if (this.pArmy.catapults > 0 && Math.random() < 0.65) {
      this.boulders.push({ x: W * 0.14, y: H * 0.66, vx: 380, vy: -290, life: 1.15, ally: true });
    }
    if (this.eArmy.catapults > 0 && Math.random() < 0.55) {
      this.boulders.push({ x: W * 0.86, y: H * 0.66, vx: -380, vy: -290, life: 1.15, ally: false });
    }

    if (this._total(this.eArmy) <= 0) {
      this.finished = true;
      this.finishTimer = 2.0;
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

    const targetBlend = (this.tactic === 'ferocious' || this.tactic === 'outflank') ? 1 : 0;
    this.chargeBlend += (targetBlend - this.chargeBlend) * Math.min(1, dt * 2.8);
    const pPow = this._power(this.pArmy, this.playerLord.leadership, 0);
    const ePow = this._power(this.eArmy, this.enemyLeadership, this.wallBonus);
    const targetPush = ((pPow - ePow) / Math.max(10, pPow + ePow)) * 0.9;
    this.clashOffset += (targetPush - this.clashOffset) * Math.min(1, dt * 2.5);

    for (const a of this.arrows) { a.x += a.vx * dt; a.y += a.vy * dt; a.vy += 380 * dt; a.life -= dt; }
    this.arrows = this.arrows.filter(a => a.life > 0);
    for (const f of this.flashes) { f.life -= dt; }
    this.flashes = this.flashes.filter(f => f.life > 0);
    for (const s of this.smoke) { s.x += s.vx * dt; s.y += s.vy * dt; s.r += s.grow * dt; s.life -= dt; }
    this.smoke = this.smoke.filter(s => s.life > 0).slice(-120);
    for (const b of this.boulders) {
      b.x += b.vx * dt; b.y += b.vy * dt; b.vy += 480 * dt; b.life -= dt;
      if (b.life <= 0) {
        sound.playSiegeImpact('fire');
        this.shake = 0.7;
        for (let k = 0; k < 10; k++) {
          this.smoke.push({
            x: b.x, y: b.y, vx: (Math.random() - 0.5) * 90, vy: -40 - Math.random() * 75,
            r: 16 + Math.random() * 20, grow: 22, alpha: 0.65,
            col: k < 4 ? [255, 138, 42] : [64, 56, 48], life: 1.2, maxLife: 1.2, additive: k < 4
          });
        }
      }
    }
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

  // Sweeping atmospheric silhouette army mass + rippling medieval war standards + sunlit lance forest!
  _drawHostPanorama(g, W, H, army, isPlayer, col, trim) {
    const count = this._total(army);
    if (count <= 0) return;
    const dir = isPlayer ? 1 : -1;
    const surge = isPlayer && this.tactic === 'ferocious' ? 42 : isPlayer && this.tactic === 'outflank' ? 24 : 0;
    const frontX = W * (0.5 + this.clashOffset * 0.14) - dir * (44 - surge);
    const span = Math.min(W * 0.42, 110 + Math.sqrt(count) * 44);
    const startX = frontX - dir * span;

    // 1. Atmospheric silhouette host ridge (organic dark crowd silhouette blended into valley mist — ZERO blocky cartoon dolls!)
    g.save();
    for (let layer = 0; layer < 2; layer++) {
      const baseY = H * (layer === 0 ? 0.64 : 0.72);
      const density = Math.min(48, Math.max(8, Math.round(count * (layer === 0 ? 0.6 : 0.85))));
      const hg = g.createLinearGradient(0, baseY - 30, 0, baseY + 34);
      hg.addColorStop(0, layer === 0 ? 'rgba(26, 22, 18, 0.74)' : 'rgba(18, 14, 11, 0.88)');
      hg.addColorStop(0.68, layer === 0 ? 'rgba(30, 25, 19, 0.42)' : 'rgba(20, 16, 12, 0.52)');
      hg.addColorStop(1, 'rgba(26, 22, 16, 0)');
      g.fillStyle = hg;
      g.beginPath();
      g.moveTo(startX, baseY + 34);
      for (let i = 0; i <= density; i++) {
        const u = i / density;
        const x = startX + (frontX - startX) * u;
        const bob = Math.sin(this.t * (layer ? 7.5 : 5.5) + i * 2.1 + (isPlayer ? 0 : 4)) * (layer ? 3.5 : 2);
        const h = (layer ? 24 : 16) + ((i * 17) % 11) + (army.knights > 0 && i % 5 === 0 ? 12 : 0);
        g.lineTo(x, baseY - h + bob);
      }
      g.lineTo(frontX + dir * 18, baseY + 38);
      g.closePath();
      g.fill();

      // Bristling forest of angled lances & spears catching golden storm-shaft sunlight!
      const spears = Math.min(38, Math.max(7, Math.round(count * 0.75)));
      g.strokeStyle = layer === 0 ? 'rgba(180, 166, 134, 0.42)' : 'rgba(232, 214, 172, 0.62)';
      g.lineWidth = layer === 0 ? 1.1 : 1.5;
      for (let i = 0; i < spears; i++) {
        const u = (i + 0.5) / spears;
        const sx = startX + (frontX - startX) * u + Math.sin(i * 4.3) * 8;
        const sy = baseY - (layer ? 16 : 10);
        const tilt = dir * (this.tactic === 'ferocious' && isPlayer ? 28 : 14) + Math.sin(this.t * 4 + i) * 3;
        const slen = (layer ? 54 : 38) + (i % 3) * 8;
        g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + tilt, sy - slen); g.stroke();
        // Tiny steel glint at spear point
        if (i % 2 === 0) {
          g.fillStyle = 'rgba(255, 246, 214, 0.8)';
          g.beginPath(); g.arc(sx + tilt, sy - slen, 1.4, 0, Math.PI * 2); g.fill();
        }
      }
    }

    // 2. Tall rippling silk heraldic War Standards & Swallowtail Pennants!
    const banners = Math.min(6, Math.max(2, 1 + Math.ceil(count / 12) + Math.min(2, army.knights)));
    for (let b = 0; b < banners; b++) {
      const u = 0.14 + (b / Math.max(1, banners - 1)) * 0.78;
      const bx = startX + (frontX - startX) * u;
      const by = H * (0.65 + (b % 2) * 0.06);
      const poleH = 82 + (b % 2) * 26;
      const sway = Math.sin(this.t * 4.2 + b * 1.7) * 4;
      const wave = Math.sin(this.t * 9.5 + b * 2.1) * 7;

      // Ash banner pole
      g.strokeStyle = '#3b2716'; g.lineWidth = 2.6;
      g.beginPath(); g.moveTo(bx, by + 16); g.lineTo(bx + sway, by - poleH); g.stroke();
      // Gilded finial spearhead
      g.fillStyle = trim;
      g.beginPath(); g.arc(bx + sway, by - poleH - 3, 3.2, 0, Math.PI * 2); g.fill();
      // Rippling heraldic war flag
      const bw = 44 + (b % 2) * 14, bh = 22 + (b % 2) * 6;
      const bg = g.createLinearGradient(bx, by - poleH, bx - dir * bw, by - poleH + bh);
      bg.addColorStop(0, col); bg.addColorStop(0.65, col); bg.addColorStop(1, '#1a0f0a');
      g.fillStyle = bg;
      g.strokeStyle = trim; g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(bx + sway, by - poleH + 3);
      g.quadraticCurveTo(bx - dir * bw * 0.5, by - poleH + 3 + wave, bx - dir * bw, by - poleH + 6 + wave * 0.7);
      g.lineTo(bx - dir * bw * 0.82, by - poleH + bh * 0.5 + wave * 0.5);
      g.lineTo(bx - dir * bw, by - poleH + bh + wave * 0.6);
      g.quadraticCurveTo(bx - dir * bw * 0.5, by - poleH + bh + wave * 0.8, bx + sway, by - poleH + bh + 3);
      g.closePath();
      g.fill(); g.stroke();
      // Gold heraldic cross stripe
      g.strokeStyle = trim; g.lineWidth = 2.2;
      g.beginPath(); g.moveTo(bx + sway, by - poleH + bh * 0.5 + 3); g.lineTo(bx - dir * bw * 0.72, by - poleH + bh * 0.5 + wave * 0.5); g.stroke();
    }
    g.restore();
  }

  render() {
    const g = this.ctx;
    const W = this.canvas.width, H = this.canvas.height;
    const img = this.artMode === 'amiga' ? this.bgAmiga : (this.bgHd.complete && this.bgHd.naturalWidth ? this.bgHd : this.bgFallback);

    g.save();
    // Subtle cinematic Ken Burns drift + war-drum clash trauma shake
    const zoom = 1.03 + Math.sin(this.t * 0.35) * 0.02;
    const panX = this.clashOffset * -18 + (this.shake ? (Math.random() - 0.5) * 14 * this.shake : 0);
    const panY = this.shake ? (Math.random() - 0.5) * 10 * this.shake : 0;
    g.translate(W / 2 + panX, H / 2 + panY);
    g.scale(zoom, zoom);
    g.translate(-W / 2, -H / 2);

    g.imageSmoothingEnabled = this.artMode !== 'amiga';
    if (img.complete && img.naturalWidth) g.drawImage(img, 0, 0, W, H);
    else { g.fillStyle = '#47593d'; g.fillRect(0, 0, W, H); }
    // Smooth cinematic crossfade into our oil-painted Saxon heavy cavalry charge on Ferocious / Outflank tactics!
    if (this.artMode !== 'amiga' && this.chargeBlend > 0.01 && this.bgCharge.complete && this.bgCharge.naturalWidth) {
      g.save();
      g.globalAlpha = this.chargeBlend;
      g.drawImage(this.bgCharge, 0, 0, W, H);
      g.restore();
    }

    // Atmospheric valley haze grounding the clash
    const mist = g.createLinearGradient(0, H * 0.52, 0, H);
    mist.addColorStop(0, 'rgba(30, 24, 16, 0)');
    mist.addColorStop(0.6, 'rgba(22, 16, 10, 0.25)');
    mist.addColorStop(1, 'rgba(12, 8, 5, 0.76)');
    g.fillStyle = mist; g.fillRect(0, H * 0.52, W, H * 0.48);

    // Sweeping silhouetted Saxon & Norman battle hosts + rippling war banners (subtle when cavalry close-up takes center stage!)
    if (this.chargeBlend < 0.75) {
      g.save();
      g.globalAlpha = 1 - this.chargeBlend * 0.85;
      this._drawHostPanorama(g, W, H, this.pArmy, true, this.playerLord.color, this.playerLord.border);
      this._drawHostPanorama(g, W, H, this.eArmy, false, this.enemyColor, '#f4c76b');
      g.restore();
    }

    // Two-pass volumetric battle smoke (dark dust underneath, warm additive fire on top — zero dark cores!)
    for (const pass of [false, true]) {
      for (const s of this.smoke) {
        if (!!s.additive !== pass) continue;
        const al = Math.max(0, (s.life / s.maxLife) * s.alpha);
        g.save();
        if (pass) g.globalCompositeOperation = 'lighter';
        const sg = g.createRadialGradient(s.x, s.y, 2, s.x, s.y, s.r);
        sg.addColorStop(0, `rgba(${s.col[0]},${s.col[1]},${s.col[2]},${al})`);
        sg.addColorStop(1, `rgba(${s.col[0]},${s.col[1]},${s.col[2]},0)`);
        g.fillStyle = sg; g.beginPath(); g.arc(s.x, s.y, s.r, 0, Math.PI * 2); g.fill();
        g.restore();
      }
    }

    // Steel clash flashes sparkling inside the valley dust
    g.save(); g.globalCompositeOperation = 'lighter';
    for (const f of this.flashes) {
      const fg = g.createRadialGradient(f.x, f.y, 1, f.x, f.y, f.r);
      fg.addColorStop(0, 'rgba(255, 250, 215, 0.92)');
      fg.addColorStop(0.4, 'rgba(255, 185, 82, 0.55)');
      fg.addColorStop(1, 'rgba(255, 140, 40, 0)');
      g.fillStyle = fg; g.beginPath(); g.arc(f.x, f.y, f.r, 0, Math.PI * 2); g.fill();
    }
    g.restore();

    // Arching medieval arrow volleys
    g.strokeStyle = 'rgba(248, 232, 192, 0.78)'; g.lineWidth = 1.6;
    for (const a of this.arrows) {
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(a.x - a.vx * 0.042, a.y - a.vy * 0.042); g.stroke();
    }
    // Flaming catapult stones streaking across the battlefield
    for (const b of this.boulders) {
      const bg = g.createRadialGradient(b.x, b.y, 2, b.x, b.y, 18);
      bg.addColorStop(0, '#fff7c2'); bg.addColorStop(0.4, 'rgba(255,118,22,0.9)'); bg.addColorStop(1, 'rgba(255,40,0,0)');
      g.fillStyle = bg; g.beginPath(); g.arc(b.x, b.y, 18, 0, Math.PI * 2); g.fill();
    }

    // Dramatic dark foreground silhouette spear framing on far bottom corners for genuine movie depth!
    g.strokeStyle = 'rgba(12, 9, 6, 0.85)'; g.lineWidth = 5;
    for (let k = 0; k < 4; k++) {
      g.beginPath(); g.moveTo(-20 + k * 24, H + 10); g.lineTo(65 + k * 28, H - 150 + k * 16); g.stroke();
      g.beginPath(); g.moveTo(W + 20 - k * 24, H + 10); g.lineTo(W - 65 - k * 28, H - 150 + k * 16); g.stroke();
    }
    g.restore();

    // Top Sculpted Cinematic Battle Header with Hero Portrait & Tug-of-War Momentum Bar
    g.save();
    g.fillStyle = 'rgba(14, 10, 7, 0.90)';
    g.fillRect(0, 0, W, 84);
    g.strokeStyle = '#d4a64c'; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(0, 84); g.lineTo(W, 84); g.stroke();

    // Player painted hero portrait badge (left)
    if (this.heroPortrait.complete && this.heroPortrait.naturalWidth) {
      g.drawImage(this.heroPortrait, 14, 11, 62, 62);
      g.strokeStyle = '#e5bd5c'; g.lineWidth = 2; g.strokeRect(14, 11, 62, 62);
    }

    const fmt = a => `${a.soldiers} Soldier${a.soldiers === 1 ? '' : 's'} · ${a.knights} Knight${a.knights === 1 ? '' : 's'} · ${a.catapults} Catapult${a.catapults === 1 ? '' : 's'}`;
    g.fillStyle = '#fae19c'; g.font = 'bold 15px Georgia, serif'; g.textAlign = 'left';
    g.fillText(`YOUR HOST (${this.playerLord.short})`, 88, 30);
    g.fillStyle = '#e7f2ff'; g.font = 'bold 13px system-ui';
    g.fillText(fmt(this.pArmy), 88, 56);

    // Center Battle Momentum Tug-of-War Gauge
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

    // Enemy Commander Crest & Strength (right)
    g.fillStyle = '#ff9d8f'; g.font = 'bold 15px Georgia, serif'; g.textAlign = 'right';
    g.fillText(this.enemyName.toUpperCase(), W - 20, 30);
    g.fillStyle = '#ffe5de'; g.font = 'bold 13px system-ui';
    g.fillText(fmt(this.eArmy), W - 20, 56);

    // Bottom status bar
    g.fillStyle = 'rgba(14, 10, 7, 0.88)';
    g.fillRect(W * 0.07, H - 48, W * 0.86, 34);
    g.strokeStyle = '#d4a64c'; g.strokeRect(W * 0.07, H - 48, W * 0.86, 34);
    g.fillStyle = '#ffebb2'; g.font = 'bold 12.5px system-ui'; g.textAlign = 'center';
    g.fillText(this.banner, W / 2, H - 26);
    g.restore();
  }
}
