import { sound } from './audio.js';

// Midnight Castle Raid & Real-Time Swordfight Engine (60 FPS)
// Features animated articulated knights, telegraphed strikes, timed steel parry + riposte stun, Amiga Clang.Dat PCM, and flickering torchlight!
export class SwordGame {
  constructor(canvas, opts) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.playerLord = opts.playerLord;
    this.targetLord = opts.targetLord;
    this.castleName = opts.castleName;
    this.robinHelp = !!opts.robinHelp;
    this.hasCaptiveLady = !!opts.hasCaptiveLady;
    this.artMode = opts.artMode || 'hd';
    this.onComplete = opts.onComplete;

    this.bgHd = new Image(); this.bgHd.src = '/art/hd/courtyard.jpg';
    this.bgAmiga = new Image(); this.bgAmiga.src = '/art/amiga/sword2.png';

    this.t = 0;
    this.shake = 0;
    this.hitStop = 0;
    this.guardsTotal = this.robinHelp ? 2 : 3;
    this.guardNum = 1;
    this.finished = false;
    this.finishTimer = 0;
    this.outcome = null;
    this.sparks = [];
    this.banner = this.robinHelp
      ? 'ROBIN’S MEN DISTRACT THE OUTER WATCH! CUT THROUGH TO THE SANCTUM!'
      : 'IN THE DEAD OF NIGHT YOU SCALE THE WALLS! DEFEAT THE GUARDS!';

    const pSkill = this.playerLord.swordplay;
    this.player = {
      x: 0.27, hp: 100 + pSkill * 4, maxHp: 100 + pSkill * 4,
      state: 'idle', timer: 0, cd: 0, hitDone: false, hurt: 0
    };
    this._spawnGuard();

    this.keys = {};
    this._onKeyDown = e => {
      this.keys[e.code] = true;
      if (e.code === 'Space' || e.code === 'KeyJ') { e.preventDefault(); this.doStrike(); }
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyS' || e.code === 'KeyK') { e.preventDefault(); this.doParry(); }
      if (e.code === 'Escape') this.flee();
    };
    this._onKeyUp = e => { this.keys[e.code] = false; };
    this._onContext = e => { e.preventDefault(); this.doParry(); };
    this._onDown = e => {
      if (e.button === 2) { this.doParry(); return; }
      this.doStrike();
    };
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    this.canvas.addEventListener('contextmenu', this._onContext);
    this.canvas.addEventListener('pointerdown', this._onDown);
  }

  destroy() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    this.canvas.removeEventListener('contextmenu', this._onContext);
    this.canvas.removeEventListener('pointerdown', this._onDown);
  }

  _spawnGuard() {
    const isCaptain = this.guardNum === this.guardsTotal;
    const baseHp = isCaptain ? 78 + this.targetLord.swordplay * 4 : 52 + this.targetLord.swordplay * 3;
    this.enemy = {
      x: 0.78, hp: baseHp, maxHp: baseHp,
      isCaptain,
      name: isCaptain ? `${this.targetLord.short}'s Captain` : `Norman Guard #${this.guardNum}`,
      state: 'idle', timer: 0, aiTimer: 0.75, hitDone: false, hurt: 0, stunned: 0
    };
    if (this.guardNum > 1) {
      this.banner = isCaptain
        ? 'THE CASTLE CAPTAIN BARS THE INNER SANCTUM DOOR! WATCH HIS TELEGRAPH!'
        : `ANOTHER GUARD RUSHES INTO THE COURTYARD! (${this.guardNum}/${this.guardsTotal})`;
      sound.playSwordClang(false);
    }
  }

  doStrike() {
    if (this.finished || this.player.state === 'strike' || this.player.cd > 0) return;
    this.player.state = 'strike';
    this.player.timer = 0.34;
    this.player.cd = 0.42;
    this.player.hitDone = false;
    sound.playSwordSwing();
  }

  doParry() {
    if (this.finished || this.player.state === 'parry' || this.player.cd > 0.18) return;
    this.player.state = 'parry';
    this.player.timer = 0.44;
    this.player.cd = 0.35;
  }

  flee() {
    if (this.finished) return;
    this.finished = true;
    this.finishTimer = 1.6;
    this.banner = 'YOU FLEE LIKE SOME COWARDLY CUR INTO THE NIGHT!';
    this.outcome = { won: false, fled: true, captured: false };
    sound.playHorn([57, 52, 48]);
  }

  _spawnSparks(x, y, col = '#ffdf78', n = 18) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 90 + Math.random() * 290;
      this.sparks.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 90, col, life: 0.32 + Math.random() * 0.25 });
    }
  }

  step(dt) {
    this.t += dt;
    this.shake = Math.max(0, this.shake - dt * 3.5);
    for (const s of this.sparks) {
      s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 640 * dt; s.life -= dt;
    }
    this.sparks = this.sparks.filter(s => s.life > 0);

    if (this.hitStop > 0) { this.hitStop -= dt; return; }

    if (this.finished) {
      this.finishTimer -= dt;
      if (this.finishTimer <= 0 && this.onComplete) {
        const cb = this.onComplete; this.onComplete = null;
        cb(this.outcome);
      }
      return;
    }

    const W = this.canvas.width, H = this.canvas.height;
    const p = this.player, e = this.enemy;
    p.cd = Math.max(0, p.cd - dt);
    p.hurt = Math.max(0, p.hurt - dt);
    e.hurt = Math.max(0, e.hurt - dt);
    e.stunned = Math.max(0, e.stunned - dt);

    // Movement (Keyboard or external mobile hold buttons)
    const moveDir = (this.keys.ArrowRight || this.keys.KeyD ? 1 : 0) - (this.keys.ArrowLeft || this.keys.KeyA ? 1 : 0);
    if (p.state === 'idle' && moveDir) {
      p.x = Math.max(0.14, Math.min(e.x - 0.14, p.x + moveDir * 0.34 * dt));
    }

    // Player action timer
    if (p.timer > 0) {
      p.timer -= dt;
      // Strike active hit window
      if (p.state === 'strike' && !p.hitDone && p.timer < 0.22 && p.timer > 0.08) {
        const dist = e.x - p.x;
        if (dist < 0.25) {
          p.hitDone = true;
          const midX = ((p.x + e.x) * 0.5) * W, midY = H * 0.67;
          if (e.state === 'parry' && e.stunned <= 0) {
            sound.playSwordClang(true);
            this._spawnSparks(midX, midY, '#ffe896', 18);
            this.shake = 0.45;
            p.x = Math.max(0.14, p.x - 0.05);
            this.banner = 'GUARD PARRIED YOUR BLOW! PARRY HIS COUNTER TO STAGGER HIM!';
          } else {
            const crit = e.stunned > 0 ? 1.65 : 1.0;
            const dmg = Math.round((15 + this.playerLord.swordplay * 2.1) * crit);
            e.hp = Math.max(0, e.hp - dmg);
            e.hurt = 0.28;
            e.x = Math.min(0.86, e.x + 0.045);
            this.hitStop = 0.055;
            this.shake = crit > 1 ? 0.8 : 0.48;
            sound.playSwordClang(false);
            sound.playHitFlesh();
            this._spawnSparks(e.x * W - 12, H * 0.65, crit > 1 ? '#ffd859' : '#ff7b54', crit > 1 ? 26 : 16);
            if (crit > 1) this.banner = `RIPOSTE STRIKE! −${dmg} HP!`;
          }
        }
      }
      if (p.timer <= 0) p.state = 'idle';
    }

    // Check enemy defeated!
    if (e.hp <= 0) {
      if (this.guardNum < this.guardsTotal) {
        this.guardNum++;
        // Small breather heal between guards
        p.hp = Math.min(p.maxHp, p.hp + 14);
        this._spawnGuard();
      } else {
        this.finished = true;
        this.finishTimer = 2.0;
        this.banner = this.hasCaptiveLady
          ? 'THE SANCTUM DOOR BURSTS OPEN! YOU FREE THE CAPTIVE SAXON LADY!'
          : 'YOU MAKE IT TO THE CASTLE’S INNER SANCTUM AND SEIZE THE TREASURY!';
        this.outcome = { won: true, fled: false, captured: false };
        sound.playHorn([60, 64, 67, 72]);
      }
      return;
    }

    // Enemy Guard AI (with clear windup telegraph so player can Parry!)
    const dist = e.x - p.x;
    if (e.stunned > 0) {
      e.state = 'stunned';
    } else if (e.timer > 0) {
      e.timer -= dt;
      if (e.state === 'windup' && e.timer <= 0) {
        e.state = 'strike';
        e.timer = 0.28;
        e.hitDone = false;
        sound.playSwordSwing();
      } else if (e.state === 'strike' && !e.hitDone && e.timer < 0.19) {
        e.hitDone = true;
        if (dist < 0.26) {
          const midX = ((p.x + e.x) * 0.5) * W, midY = H * 0.67;
          if (p.state === 'parry') {
            // PERFECT STEEL PARRY -> STUN ENEMY FOR RIPOSTE!
            sound.playSwordClang(true);
            this._spawnSparks(midX, midY, '#fff09c', 28);
            this.hitStop = 0.08;
            this.shake = 0.55;
            e.stunned = 1.25;
            e.state = 'stunned';
            e.timer = 0;
            this.banner = 'STEEL PARRY! GUARD STAGGERED — STRIKE NOW FOR CRITICAL RIPOSTE!';
          } else {
            const dmg = Math.round(11 + this.targetLord.swordplay * 1.15 + (e.isCaptain ? 4 : 0));
            p.hp = Math.max(0, p.hp - dmg);
            p.hurt = 0.32;
            p.x = Math.max(0.14, p.x - 0.04);
            this.shake = 0.72;
            sound.playHitFlesh();
            this._spawnSparks(p.x * W + 12, H * 0.66, '#ff4d3b', 16);
            if (p.hp <= 0) {
              this.finished = true;
              this.finishTimer = 2.2;
              this.banner = 'YOU FIGHT TO THE BEST OF YOUR ABILITY, BUT YOU ARE CAPTURED!';
              this.outcome = { won: false, fled: false, captured: true };
              sound.playHorn([57, 53, 50]);
            }
          }
        }
      } else if (e.timer <= 0) {
        e.state = 'idle';
      }
    } else {
      // Idle AI: close distance, occasionally guard or wind up an attack
      e.aiTimer -= dt;
      if (dist > 0.22) {
        e.x = Math.max(p.x + 0.16, e.x - (e.isCaptain ? 0.24 : 0.19) * dt);
      } else if (e.aiTimer <= 0) {
        if (Math.random() < 0.24) {
          e.state = 'parry';
          e.timer = 0.62;
          e.aiTimer = 0.55;
        } else {
          // Clear 0.48s raised-blade windup telegraph!
          e.state = 'windup';
          e.timer = e.isCaptain ? 0.42 : 0.52;
          e.aiTimer = 0.85 + Math.random() * 0.45;
        }
      }
    }
  }

  _drawFighter(g, f, x, y, facing, color, trim, isEnemy) {
    g.save();
    g.translate(x, y);
    g.scale(facing, 1);

    const bob = f.state === 'stunned' ? Math.sin(this.t * 28) * 3 : Math.sin(this.t * 4.5 + (isEnemy ? 2 : 0)) * 2;
    const lunge = f.state === 'strike' ? 32 : f.state === 'windup' ? -12 : f.state === 'parry' ? -6 : 0;
    const lean = f.state === 'strike' ? 0.14 : f.state === 'windup' ? -0.1 : f.state === 'stunned' ? -0.18 : 0.03;
    g.translate(lunge, bob);

    // Rich grounded contact shadow with warm torch falloff
    const sh = g.createRadialGradient(0, 88, 6, 0, 88, 56);
    sh.addColorStop(0, 'rgba(5, 3, 2, 0.72)'); sh.addColorStop(1, 'rgba(5, 3, 2, 0)');
    g.fillStyle = sh; g.beginPath(); g.ellipse(0, 88, 56, 14, 0, 0, Math.PI * 2); g.fill();

    // Articulated fighting stance legs (back leg braced, front knee bent)
    g.strokeStyle = '#18110c'; g.lineWidth = 2;
    // Back leg
    g.fillStyle = '#332419';
    g.beginPath(); g.moveTo(-18, 12); g.lineTo(-32, 48); g.lineTo(-22, 84); g.lineTo(-8, 84); g.lineTo(-14, 48); g.lineTo(-4, 14); g.closePath(); g.fill(); g.stroke();
    // Front leg with steel shin greave & leather riding boot
    g.fillStyle = '#4e565e';
    g.beginPath(); g.moveTo(4, 12); g.lineTo(24, 44); g.lineTo(14, 48); g.lineTo(-4, 16); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#291c12';
    g.beginPath(); g.moveTo(24, 44); g.lineTo(30, 84); g.lineTo(12, 84); g.lineTo(14, 48); g.closePath(); g.fill(); g.stroke();

    g.save();
    g.rotate(lean);

    // Billowing heavy wool cloak with rim-lit folds
    const cw = Math.sin(this.t * 5.2 + (isEnemy ? 1.5 : 0)) * 7;
    const cg = g.createLinearGradient(-46, -45, -8, 55);
    cg.addColorStop(0, isEnemy ? '#3d1519' : '#1b2d4a');
    cg.addColorStop(1, '#120b09');
    g.fillStyle = cg;
    g.beginPath();
    g.moveTo(-18, -50);
    g.quadraticCurveTo(-48 + cw * 0.4, -4, -56 + cw, 56);
    g.lineTo(-16 + cw * 0.3, 52);
    g.closePath();
    g.fill();

    // Painterly draped surcoat over riveted hauberk torso
    const tg = g.createLinearGradient(-22, -52, 24, 24);
    tg.addColorStop(0, f.hurt > 0 ? '#ff6a55' : color);
    tg.addColorStop(0.62, f.hurt > 0 ? '#c43222' : color);
    tg.addColorStop(1, '#1c120d');
    g.fillStyle = tg;
    g.strokeStyle = '#1b120b';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(-22, -52); g.lineTo(20, -50); g.lineTo(24, 20); g.lineTo(14, 34); g.lineTo(-22, 30); g.closePath();
    g.fill(); g.stroke();
    // Gold heraldic border trim & warm torch rim highlight on chest
    g.strokeStyle = trim; g.lineWidth = 2;
    g.beginPath(); g.moveTo(-16, -48); g.lineTo(-16, 26); g.moveTo(16, -48); g.lineTo(16, 24); g.stroke();
    // Steel shoulder pauldron with specular sheen
    const pg = g.createRadialGradient(8, -48, 2, 6, -44, 18);
    pg.addColorStop(0, '#eef5fc'); pg.addColorStop(0.45, '#7e8994'); pg.addColorStop(1, '#262b30');
    g.fillStyle = pg; g.beginPath(); g.ellipse(6, -44, 17, 12, 0.25, 0, Math.PI * 2); g.fill();
    // Leather sword belt & brass buckle
    g.fillStyle = '#382110'; g.fillRect(-23, 2, 47, 9);
    g.fillStyle = '#e5bd5c'; g.fillRect(2, 1, 10, 11);

    // Off-hand buckler / kite shield edge for natural medieval duelist silhouette
    g.fillStyle = '#3a2212'; g.strokeStyle = trim; g.lineWidth = 2;
    g.beginPath(); g.ellipse(-18, -14, 11, 24, -0.18, 0, Math.PI * 2); g.fill(); g.stroke();

    // Sculpted Head & Helmet with chiaroscuro lighting
    if (isEnemy) {
      // Conical Norman spangenhelm with steel highlight & mail aventail
      const hg = g.createLinearGradient(-18, -98, 20, -64);
      hg.addColorStop(0, '#495159'); hg.addColorStop(0.55, '#dce5ee'); hg.addColorStop(1, '#2c3238');
      g.fillStyle = '#535c66'; // chainmail coif
      g.beginPath(); g.ellipse(-1, -66, 17, 18, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#cfa785'; g.fillRect(-5, -73, 17, 12);
      g.fillStyle = hg; g.strokeStyle = '#1b1f24'; g.lineWidth = 1.8;
      g.beginPath(); g.moveTo(-20, -73); g.quadraticCurveTo(0, -108, 21, -73); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = '#9aa6b2'; g.fillRect(6, -74, 4, 15); // nasal guard
    } else {
      // Noble Saxon hero in mail coif with warm torchlit face profile
      g.fillStyle = '#5c6670';
      g.beginPath(); g.arc(-2, -73, 19, 0, Math.PI * 2); g.fill();
      const fg = g.createRadialGradient(8, -76, 2, 4, -72, 16);
      fg.addColorStop(0, '#f4cba3'); fg.addColorStop(1, '#9c6844');
      g.fillStyle = fg;
      g.beginPath(); g.arc(5, -72, 13.5, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#3a2212';
      g.fillRect(4, -77, 10, 3); // brow
      g.beginPath(); g.arc(8, -64, 7, 0, Math.PI); g.fill(); // trimmed Saxon beard
    }

    if (f.state === 'stunned') {
      for (let i = 0; i < 3; i++) {
        const a = this.t * 8 + i * 2.1;
        g.fillStyle = '#ffe878';
        g.beginPath(); g.arc(Math.cos(a) * 24, -106 + Math.sin(a) * 6, 4.5, 0, Math.PI * 2); g.fill();
      }
    }

    // Articulated Sword Arm & Tapered Medieval Broadsword
    let armAng = -0.32;
    if (f.state === 'windup') armAng = -1.68;
    else if (f.state === 'strike') armAng = 0.14;
    else if (f.state === 'parry') armAng = -0.96;
    else if (f.state === 'stunned') armAng = 0.92;

    g.save();
    g.translate(12, -34);
    g.rotate(armAng);
    g.fillStyle = '#6a747e'; g.strokeStyle = '#1d2228'; g.lineWidth = 1.6;
    g.beginPath(); g.roundRect(0, -7, 36, 13, 5); g.fill(); g.stroke();
    // Brass pommel, leather grip & curved quillon crossguard
    g.fillStyle = '#e5bd5c'; g.beginPath(); g.arc(18, 0, 5.5, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#472712'; g.fillRect(22, -4, 13, 8);
    g.fillStyle = '#e6bf5e'; g.strokeStyle = '#4f350d'; g.lineWidth = 1.2;
    g.beginPath(); g.roundRect(33, -22, 6.5, 44, 3); g.fill(); g.stroke();
    // Forged fuller steel blade with gleaming bevel
    const bg = g.createLinearGradient(39, -6, 134, 6);
    bg.addColorStop(0, '#c8d4df'); bg.addColorStop(0.5, '#ffffff'); bg.addColorStop(1, '#98a6b3');
    g.fillStyle = bg; g.strokeStyle = '#29323b'; g.lineWidth = 1.3;
    g.beginPath(); g.moveTo(39, -5.5); g.lineTo(118, -3.2); g.lineTo(136, 0); g.lineTo(118, 3.2); g.lineTo(39, 5.5); g.closePath();
    g.fill(); g.stroke();
    g.strokeStyle = 'rgba(65,78,92,0.55)'; g.beginPath(); g.moveTo(42, 0); g.lineTo(112, 0); g.stroke();

    if (isEnemy && f.state === 'windup') {
      const wg = g.createRadialGradient(118, 0, 2, 118, 0, 18);
      wg.addColorStop(0, '#fff5b8'); wg.addColorStop(0.4, 'rgba(255,90,48,0.85)'); wg.addColorStop(1, 'rgba(255,60,20,0)');
      g.fillStyle = wg; g.beginPath(); g.arc(118, 0, 18 + Math.sin(this.t * 36) * 4, 0, Math.PI * 2); g.fill();
    }
    if (f.state === 'strike') {
      g.strokeStyle = isEnemy ? 'rgba(255, 128, 84, 0.72)' : 'rgba(255, 240, 170, 0.84)';
      g.lineWidth = 11;
      g.beginPath(); g.arc(14, 0, 120, -1.25, 0.16); g.stroke();
    }
    if (f.state === 'parry') {
      g.strokeStyle = 'rgba(148, 222, 255, 0.78)';
      g.lineWidth = 5;
      g.beginPath(); g.arc(46, 0, 48, -0.85, 0.85); g.stroke();
    }
    g.restore();

    g.restore(); // end lean
    g.restore();
  }

  render() {
    const g = this.ctx;
    const W = this.canvas.width, H = this.canvas.height;
    const img = this.artMode === 'amiga' ? this.bgAmiga : this.bgHd;

    g.save();
    if (this.shake > 0) g.translate((Math.random() - 0.5) * 20 * this.shake, (Math.random() - 0.5) * 16 * this.shake);
    g.imageSmoothingEnabled = this.artMode !== 'amiga';
    if (img.complete && img.naturalWidth) g.drawImage(img, 0, 0, W, H);
    else { g.fillStyle = '#0e1422'; g.fillRect(0, 0, W, H); }

    // Live warm torchlight flicker on the stone courtyard!
    const flick = 0.82 + Math.sin(this.t * 17) * 0.1 + Math.sin(this.t * 29) * 0.08;
    const tg = g.createRadialGradient(W * 0.35, H * 0.44, 10, W * 0.35, H * 0.48, W * 0.34);
    tg.addColorStop(0, `rgba(255, 175, 64, ${0.24 * flick})`);
    tg.addColorStop(1, 'rgba(255, 110, 20, 0)');
    g.fillStyle = tg;
    g.fillRect(0, 0, W, H);

    // Draw Saxon Hero (left) & Norman Guard (right)
    const floorY = H * 0.77;
    this._drawFighter(g, this.player, this.player.x * W, floorY, 1, this.playerLord.color, this.playerLord.border, false);
    if (this.enemy.hp > 0) {
      this._drawFighter(g, this.enemy, this.enemy.x * W, floorY, -1, this.targetLord.color, this.targetLord.border, true);
    }

    // Steel clash sparks
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (const s of this.sparks) {
      g.globalAlpha = Math.max(0, s.life * 2);
      g.fillStyle = s.col;
      g.beginPath(); g.arc(s.x, s.y, 3.2, 0, Math.PI * 2); g.fill();
    }
    g.restore();
    g.restore();

    // Top health & raid HUD
    g.save();
    g.fillStyle = 'rgba(14, 10, 8, 0.86)';
    g.fillRect(0, 0, W, 68);
    g.strokeStyle = '#d4a64c'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(0, 68); g.lineTo(W, 68); g.stroke();

    // Player health bar
    g.fillStyle = '#fae19c'; g.font = 'bold 13px Georgia, serif'; g.textAlign = 'left';
    g.fillText(`${this.playerLord.name}`, 18, 22);
    g.fillStyle = '#2e221b'; g.fillRect(18, 30, 220, 16);
    g.fillStyle = this.player.hp > 35 ? '#3ea868' : '#d9483b';
    g.fillRect(18, 30, 220 * Math.max(0, this.player.hp / this.player.maxHp), 16);
    g.strokeStyle = '#e6c57a'; g.strokeRect(18, 30, 220, 16);

    // Center raid progress
    g.fillStyle = '#e7d5b1'; g.font = 'bold 12px system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText(`NIGHT RAID · ${this.castleName.toUpperCase()} CASTLE`, W / 2, 24);
    g.fillStyle = '#f5cb66';
    g.fillText(`GUARD ${this.guardNum} OF ${this.guardsTotal}${this.hasCaptiveLady ? '  ·  ♥ RESCUE MISSION' : ''}`, W / 2, 46);

    // Enemy health bar
    g.fillStyle = '#ff9d8f'; g.font = 'bold 13px Georgia, serif'; g.textAlign = 'right';
    g.fillText(this.enemy.name, W - 18, 22);
    g.fillStyle = '#2e221b'; g.fillRect(W - 238, 30, 220, 16);
    g.fillStyle = '#c43129';
    g.fillRect(W - 238, 30, 220 * Math.max(0, this.enemy.hp / this.enemy.maxHp), 16);
    g.strokeStyle = '#e6c57a'; g.strokeRect(W - 238, 30, 220, 16);

    // Bottom prompt
    g.fillStyle = 'rgba(14, 10, 8, 0.86)';
    g.fillRect(W * 0.08, H - 50, W * 0.84, 34);
    g.strokeStyle = '#d4a64c';
    g.strokeRect(W * 0.08, H - 50, W * 0.84, 34);
    g.fillStyle = '#ffebb2'; g.font = 'bold 12px system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText(this.banner, W / 2, H - 29);
    g.restore();
  }
}
