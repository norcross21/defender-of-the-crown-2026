import { sound } from './audio.js';

// Midnight Castle Raid & Real-Time Swordfight Engine (60 FPS)
// Zero vector puppets, zero muddy low-res blobs, zero detached weapons!
// Composites museum-grade 2026 oil-painted Saxon Hero & Norman Castle Guard / Captain
// wielding gleaming forged broadswords with dynamic fencing lunges, sweeping steel slash arcs,
// Rembrandt torchlight + silver moonlight shading, molten parry sparks, and Amiga Clang.Dat PCM!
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

    // Museum-grade 2026 oil-painted duelist figures + gleaming forged medieval broadsword!
    this.heroBody = new Image(); this.heroBody.src = '/art/hd/sprites/sword_hero_body.png';
    this.guardBody = new Image(); this.guardBody.src = '/art/hd/sprites/sword_guard_body.png';
    this.captainBody = new Image(); this.captainBody.src = '/art/hd/sprites/sword_captain_body.png';
    this.bladeImg = new Image(); this.bladeImg.src = '/art/hd/sprites/sword_blade.png';

    // Authentic 1986 Amiga Jim Sachs sprite sheets for 1986 Amiga mode!
    this.heroAmiga = new Image(); this.heroAmiga.src = '/art/amiga/sprites/sword_hero_amiga.png';
    this.guardAmiga = new Image(); this.guardAmiga.src = '/art/amiga/sprites/sword_guard_amiga.png';

    this.t = 0;
    this.shake = 0;
    this.hitStop = 0;
    this.guardsTotal = this.robinHelp ? 2 : 3;
    this.guardNum = 1;
    this.finished = false;
    this.finishTimer = 0;
    this.outcome = null;
    this.sparks = [];
    this.embers = Array.from({ length: 18 }, () => ({
      x: 0.30 + Math.random() * 0.14, y: 0.34 + Math.random() * 0.25,
      vy: 0.03 + Math.random() * 0.05, ph: Math.random() * 6.28
    }));
    this.banner = this.robinHelp
      ? 'ROBIN’S MEN DISTRACT THE OUTER WATCH! CUT THROUGH TO THE SANCTUM!'
      : 'IN THE DEAD OF NIGHT YOU SCALE THE WALLS! DEFEAT THE GUARDS!';

    const pSkill = this.playerLord.swordplay;
    this.player = {
      x: 0.31, hp: 100 + pSkill * 4, maxHp: 100 + pSkill * 4,
      state: 'idle', timer: 0, cd: 0, hitDone: false, hurt: 0, walking: 0,
      bladeAng: -0.42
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
      x: 0.74, hp: baseHp, maxHp: baseHp,
      isCaptain,
      name: isCaptain ? `${this.targetLord.short}'s Captain` : `Norman Guard #${this.guardNum}`,
      state: 'idle', timer: 0, aiTimer: 0.72, hitDone: false, hurt: 0, stunned: 0, walking: 0, deadTimer: 0,
      bladeAng: -0.42
    };
    if (this.guardNum > 1) {
      this.banner = isCaptain
        ? 'THE CASTLE CAPTAIN BARS THE INNER SANCTUM DOOR! WATCH HIS RAISED BLADE!'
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

  _spawnSparks(x, y, col = '#ffdf78', n = 22) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 95 + Math.random() * 320;
      this.sparks.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 110, col, life: 0.32 + Math.random() * 0.28 });
    }
  }

  step(dt) {
    this.t += dt;
    this.shake = Math.max(0, this.shake - dt * 3.5);
    for (const s of this.sparks) {
      s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 640 * dt; s.life -= dt;
    }
    this.sparks = this.sparks.filter(s => s.life > 0);
    for (const em of this.embers) {
      em.y -= em.vy * dt;
      if (em.y < 0.12) { em.y = 0.47; em.x = 0.32 + Math.random() * 0.08; }
    }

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

    // Smoothly interpolate forged broadsword stance angles so every swing feels fluid and grounded!
    const targetAng = f => {
      if (f.state === 'strike') return 0.16;
      if (f.state === 'windup') return -1.55;
      if (f.state === 'parry') return -1.12;
      if (f.state === 'stunned' || f.hurt > 0.1) return 0.72;
      return -0.38 + Math.sin(this.t * 3.8) * 0.05;
    };
    p.bladeAng += (targetAng(p) - p.bladeAng) * Math.min(1, dt * 18);
    e.bladeAng += (targetAng(e) - e.bladeAng) * Math.min(1, dt * 18);

    if (e.deadTimer > 0) {
      e.deadTimer -= dt;
      if (e.deadTimer <= 0) {
        if (this.guardNum < this.guardsTotal) {
          this.guardNum++;
          p.hp = Math.min(p.maxHp, p.hp + 14);
          this._spawnGuard();
        } else {
          this.finished = true;
          this.finishTimer = 1.6;
          this.banner = this.hasCaptiveLady
            ? 'THE SANCTUM DOOR BURSTS OPEN! YOU FREE THE CAPTIVE SAXON LADY!'
            : 'YOU MAKE IT TO THE CASTLE’S INNER SANCTUM AND SEIZE THE TREASURY!';
          this.outcome = { won: true, fled: false, captured: false };
          sound.playHorn([60, 64, 67, 72]);
        }
      }
      return;
    }

    const moveDir = (this.keys.ArrowRight || this.keys.KeyD ? 1 : 0) - (this.keys.ArrowLeft || this.keys.KeyA ? 1 : 0);
    if (p.state === 'idle' && moveDir) {
      p.x = Math.max(0.15, Math.min(e.x - 0.16, p.x + moveDir * 0.34 * dt));
      p.walking += dt * 9;
    } else {
      p.walking = 0;
    }

    if (p.timer > 0) {
      p.timer -= dt;
      if (p.state === 'strike' && !p.hitDone && p.timer < 0.22 && p.timer > 0.08) {
        const dist = e.x - p.x;
        if (dist < 0.28) {
          p.hitDone = true;
          const midX = ((p.x + e.x) * 0.5) * W, midY = H * 0.67;
          if (e.state === 'parry' && e.stunned <= 0) {
            sound.playSwordClang(true);
            this._spawnSparks(midX, midY, '#ffe896', 22);
            this.shake = 0.45;
            p.x = Math.max(0.15, p.x - 0.05);
            this.banner = 'GUARD PARRIED YOUR BLOW! PARRY HIS COUNTER TO STAGGER HIM!';
          } else {
            const crit = e.stunned > 0 ? 1.65 : 1.0;
            const dmg = Math.round((15 + this.playerLord.swordplay * 2.1) * crit);
            e.hp = Math.max(0, e.hp - dmg);
            e.hurt = 0.32;
            e.x = Math.min(0.85, e.x + 0.045);
            this.hitStop = 0.06;
            this.shake = crit > 1 ? 0.82 : 0.48;
            sound.playSwordClang(false);
            sound.playHitFlesh();
            this._spawnSparks(e.x * W - 26, H * 0.65, crit > 1 ? '#ffd859' : '#ff9454', crit > 1 ? 28 : 18);
            if (crit > 1) this.banner = `RIPOSTE STRIKE! −${dmg} HP!`;
          }
        }
      }
      if (p.timer <= 0) p.state = 'idle';
    }

    if (e.hp <= 0) {
      e.state = 'dead';
      e.deadTimer = 0.85;
      sound.playHitFlesh();
      this.banner = this.guardNum < this.guardsTotal
        ? `${e.name.toUpperCase()} FALLS! STEEL YOURSELF FOR THE NEXT WATCHMAN!`
        : 'THE FINAL GUARD COLLAPSES BEFORE THE SANCTUM DOORS!';
      return;
    }

    const dist = e.x - p.x;
    e.walking = 0;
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
        if (dist < 0.28) {
          const midX = ((p.x + e.x) * 0.5) * W, midY = H * 0.67;
          if (p.state === 'parry') {
            sound.playSwordClang(true);
            this._spawnSparks(midX, midY, '#fff09c', 32);
            this.hitStop = 0.085;
            this.shake = 0.58;
            e.stunned = 1.25;
            e.state = 'stunned';
            e.timer = 0;
            this.banner = 'STEEL PARRY! GUARD STAGGERED — STRIKE NOW FOR CRITICAL RIPOSTE!';
          } else {
            const dmg = Math.round(11 + this.targetLord.swordplay * 1.15 + (e.isCaptain ? 4 : 0));
            p.hp = Math.max(0, p.hp - dmg);
            p.hurt = 0.34;
            p.x = Math.max(0.15, p.x - 0.04);
            this.shake = 0.72;
            sound.playHitFlesh();
            this._spawnSparks(p.x * W + 26, H * 0.66, '#ff684b', 18);
            if (p.hp <= 0) {
              p.state = 'dead';
              this.finished = true;
              this.finishTimer = 2.1;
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
      e.aiTimer -= dt;
      if (dist > 0.24) {
        e.x = Math.max(p.x + 0.18, e.x - (e.isCaptain ? 0.24 : 0.19) * dt);
        e.walking = this.t * 8.5;
      } else if (e.aiTimer <= 0) {
        if (Math.random() < 0.24) {
          e.state = 'parry';
          e.timer = 0.62;
          e.aiTimer = 0.55;
        } else {
          e.state = 'windup';
          e.timer = e.isCaptain ? 0.44 : 0.54;
          e.aiTimer = 0.85 + Math.random() * 0.45;
        }
      }
    }
  }

  // Render museum-grade 2026 oil-painted warrior + firmly gripped gleaming forged steel broadsword!
  _drawOilWarrior(g, bodyImg, f, cx, floorY, drawH, isEnemy) {
    if (!bodyImg.complete || !bodyImg.naturalWidth) return;
    const dir = isEnemy ? -1 : 1;
    const drawW = drawH * (bodyImg.naturalWidth / bodyImg.naturalHeight);
    const dead = f.state === 'dead' || f.hp <= 0;

    // Grounded cobblestone contact shadow beneath boots
    g.save();
    const shW = dead ? drawH * 0.45 : drawW * 0.58;
    const sh = g.createRadialGradient(cx, floorY - 4, 6, cx, floorY - 4, shW);
    sh.addColorStop(0, 'rgba(4, 3, 6, 0.78)');
    sh.addColorStop(0.62, 'rgba(5, 4, 8, 0.38)');
    sh.addColorStop(1, 'rgba(5, 4, 8, 0)');
    g.fillStyle = sh;
    g.beginPath(); g.ellipse(cx, floorY - 4, shW, 16, 0, 0, Math.PI * 2); g.fill();

    // Dynamic fencing posture: lunge forward on strike, brace back on windup/recoil, stride bob when advancing!
    const lunge = f.state === 'strike' ? dir * 32 : f.state === 'windup' ? -dir * 14 : f.hurt > 0 ? -dir * 18 : 0;
    const walkBob = f.walking > 0 ? Math.abs(Math.sin(f.walking)) * 6 : Math.sin(this.t * 3.8 + (isEnemy ? 2.2 : 0)) * 2.0;
    const lean = dead
      ? -dir * 1.42
      : f.state === 'strike' ? dir * 0.14
      : f.state === 'windup' ? -dir * 0.09
      : (f.state === 'stunned' || f.hurt > 0) ? -dir * 0.16
      : f.walking > 0 ? Math.sin(f.walking) * 0.05 : 0;

    g.translate(cx + lunge, floorY - walkBob);
    g.rotate(lean);

    // Draw the museum-grade oil-painted Saxon Hero / Norman Guard body!
    g.imageSmoothingEnabled = true;
    g.drawImage(bodyImg, -drawW * 0.5, -drawH, drawW, drawH);

    // Subtle crisp white-gold impact highlight flash on damage (zero ugly red neon aura!)
    if (f.hurt > 0.12 && !dead) {
      g.globalCompositeOperation = 'lighter';
      const hg = g.createRadialGradient(0, -drawH * 0.58, 4, 0, -drawH * 0.58, drawW * 0.42);
      hg.addColorStop(0, `rgba(255, 224, 152, ${f.hurt * 0.75})`);
      hg.addColorStop(1, 'rgba(255, 160, 70, 0)');
      g.fillStyle = hg;
      g.beginPath(); g.arc(0, -drawH * 0.58, drawW * 0.42, 0, Math.PI * 2); g.fill();
      g.globalCompositeOperation = 'source-over';
    }

    // Draw gleaming forged broadsword firmly anchored in the warrior's gauntleted hand!
    if (!dead && this.bladeImg.complete && this.bladeImg.naturalWidth) {
      const handX = dir * drawW * 0.10;
      const handY = -drawH * 0.54;
      const bLen = drawH * 0.62;
      const bH = bLen * (this.bladeImg.naturalHeight / this.bladeImg.naturalWidth);

      g.save();
      g.translate(handX, handY);
      if (isEnemy) g.scale(-1, 1);
      g.rotate(f.bladeAng);
      // Anchor grip cleanly right at hand (x ~ 16% along sword_blade.png)
      g.shadowColor = 'rgba(0, 0, 0, 0.55)';
      g.shadowBlur = 8;
      g.drawImage(this.bladeImg, -bLen * 0.16, -bH * 0.5, bLen, bH);

      // Subtle painterly silver-gold steel glint motion trail during active Strike!
      if (f.state === 'strike') {
        g.globalCompositeOperation = 'lighter';
        const sg = g.createLinearGradient(0, -bLen * 0.72, bLen * 0.72, 0);
        sg.addColorStop(0, 'rgba(255, 240, 190, 0)');
        sg.addColorStop(0.65, isEnemy ? 'rgba(255, 168, 112, 0.36)' : 'rgba(255, 244, 196, 0.44)');
        sg.addColorStop(1, 'rgba(255, 250, 224, 0.65)');
        g.strokeStyle = sg;
        g.lineWidth = 5;
        g.beginPath(); g.arc(0, 0, bLen * 0.70, -1.05, 0.08); g.stroke();
      }

      // Incandescent telegraph steel glint right at tip of raised blade during Enemy Windup!
      if (isEnemy && f.state === 'windup') {
        const pulse = 1 + Math.sin(this.t * 34) * 0.24;
        g.globalCompositeOperation = 'lighter';
        const wg = g.createRadialGradient(bLen * 0.78, 0, 2, bLen * 0.78, 0, 30 * pulse);
        wg.addColorStop(0, '#fff7c2');
        wg.addColorStop(0.35, 'rgba(255, 102, 42, 0.88)');
        wg.addColorStop(1, 'rgba(255, 45, 18, 0)');
        g.fillStyle = wg;
        g.beginPath(); g.arc(bLen * 0.78, 0, 30 * pulse, 0, Math.PI * 2); g.fill();
      }

      // Cool icy steel deflect glint along blade during Parry!
      if (f.state === 'parry') {
        g.globalCompositeOperation = 'lighter';
        const pg = g.createRadialGradient(bLen * 0.45, 0, 3, bLen * 0.45, 0, 38);
        pg.addColorStop(0, 'rgba(196, 236, 255, 0.52)');
        pg.addColorStop(1, 'rgba(120, 190, 255, 0)');
        g.fillStyle = pg;
        g.beginPath(); g.arc(bLen * 0.45, 0, 38, 0, Math.PI * 2); g.fill();
      }
      g.restore();
    }

    // Golden daze stars above staggered guard after a successful Steel Parry!
    if (isEnemy && f.state === 'stunned' && !dead) {
      g.save();
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 3; i++) {
        const a = this.t * 7.5 + i * 2.1;
        const sx = Math.cos(a) * 28, sy = -drawH * 1.03 + Math.sin(a) * 6;
        const sg = g.createRadialGradient(sx, sy, 1, sx, sy, 8);
        sg.addColorStop(0, '#fff7b0'); sg.addColorStop(1, 'rgba(255, 200, 70, 0)');
        g.fillStyle = sg; g.beginPath(); g.arc(sx, sy, 8, 0, Math.PI * 2); g.fill();
      }
      g.restore();
    }
    g.restore();
  }

  _drawAmigaDuelist(g, sheet, totalFrames, frameIdx, cx, floorY, drawH) {
    if (!sheet.complete || !sheet.naturalWidth) return;
    const fw = sheet.naturalWidth / totalFrames, fh = sheet.naturalHeight;
    const drawW = drawH * (fw / fh);
    g.save();
    g.imageSmoothingEnabled = false;
    g.drawImage(sheet, frameIdx * fw, 0, fw, fh, cx - drawW * 0.5, floorY - drawH, drawW, drawH);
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

    // Live flickering warm Rembrandt stairwell torchlight + rising night embers!
    const flick = 0.84 + Math.sin(this.t * 17) * 0.09 + Math.sin(this.t * 29) * 0.07;
    g.save();
    g.globalCompositeOperation = 'lighter';
    const tg = g.createRadialGradient(W * 0.345, H * 0.455, 6, W * 0.345, H * 0.49, W * 0.36);
    tg.addColorStop(0, `rgba(255, 198, 92, ${0.32 * flick})`);
    tg.addColorStop(0.35, `rgba(255, 132, 38, ${0.15 * flick})`);
    tg.addColorStop(1, 'rgba(255, 90, 15, 0)');
    g.fillStyle = tg;
    g.fillRect(0, 0, W, H);
    for (const em of this.embers) {
      g.fillStyle = 'rgba(255, 196, 98, 0.55)';
      g.beginPath();
      g.arc((em.x + Math.sin(this.t * 3 + em.ph) * 0.012) * W, em.y * H, 1.8, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();

    const p = this.player, e = this.enemy;
    const floorY = H * 0.88;

    if (this.artMode === 'amiga') {
      const pf = p.hp <= 0 ? 6 : p.state === 'strike' ? 4 : p.state === 'parry' ? 3 : p.walking > 0 ? 1 + (Math.floor(p.walking) % 2) : 0;
      const ef = e.hp <= 0 ? 7 : e.state === 'stunned' ? 6 : e.state === 'parry' ? 5 : e.state === 'strike' ? 4 : e.state === 'windup' ? 3 : e.walking > 0 ? 1 + (Math.floor(e.walking) % 2) : 0;
      this._drawAmigaDuelist(g, this.heroAmiga, 7, pf, p.x * W, floorY, Math.round(H * 0.30));
      this._drawAmigaDuelist(g, this.guardAmiga, 8, ef, e.x * W, floorY, Math.round(H * 0.30));
    } else {
      const drawH = Math.round(H * 0.44);
      this._drawOilWarrior(g, this.heroBody, p, p.x * W, floorY, drawH, false);
      this._drawOilWarrior(g, e.isCaptain ? this.captainBody : this.guardBody, e, e.x * W, floorY, drawH, true);
    }

    // Molten steel clash sparks bouncing across wet cobblestones
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (const s of this.sparks) {
      g.globalAlpha = Math.max(0, s.life * 2);
      g.strokeStyle = s.col;
      g.lineWidth = 2.6;
      g.beginPath(); g.moveTo(s.x, s.y); g.lineTo(s.x - s.vx * 0.028, s.y - s.vy * 0.028); g.stroke();
    }
    g.restore();

    const vig = g.createRadialGradient(W * 0.5, H * 0.5, W * 0.30, W * 0.5, H * 0.5, W * 0.65);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(4, 6, 12, 0.54)');
    g.fillStyle = vig; g.fillRect(0, 0, W, H);
    g.restore();

    // Top health & raid HUD
    g.save();
    g.fillStyle = 'rgba(14, 10, 8, 0.88)';
    g.fillRect(0, 0, W, 68);
    g.strokeStyle = '#d4a64c'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(0, 68); g.lineTo(W, 68); g.stroke();

    g.fillStyle = '#fae19c'; g.font = 'bold 13px Georgia, serif'; g.textAlign = 'left';
    g.fillText(`${this.playerLord.name}`, 18, 22);
    g.fillStyle = '#2e221b'; g.fillRect(18, 30, 220, 16);
    g.fillStyle = this.player.hp > 35 ? '#3ea868' : '#d9483b';
    g.fillRect(18, 30, 220 * Math.max(0, this.player.hp / this.player.maxHp), 16);
    g.strokeStyle = '#e6c57a'; g.strokeRect(18, 30, 220, 16);

    g.fillStyle = '#e7d5b1'; g.font = 'bold 12px system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText(`NIGHT RAID · ${this.castleName.toUpperCase()} CASTLE`, W / 2, 24);
    g.fillStyle = '#f5cb66';
    g.fillText(`GUARD ${this.guardNum} OF ${this.guardsTotal}${this.hasCaptiveLady ? '  ·  ♥ RESCUE MISSION' : ''}`, W / 2, 46);

    g.fillStyle = '#ff9d8f'; g.font = 'bold 13px Georgia, serif'; g.textAlign = 'right';
    g.fillText(this.enemy.name, W - 18, 22);
    g.fillStyle = '#2e221b'; g.fillRect(W - 238, 30, 220, 16);
    g.fillStyle = '#c43129';
    g.fillRect(W - 238, 30, 220 * Math.max(0, this.enemy.hp / this.enemy.maxHp), 16);
    g.strokeStyle = '#e6c57a'; g.strokeRect(W - 238, 30, 220, 16);

    g.fillStyle = 'rgba(14, 10, 8, 0.88)';
    g.fillRect(W * 0.08, H - 50, W * 0.84, 34);
    g.strokeStyle = '#d4a64c';
    g.strokeRect(W * 0.08, H - 50, W * 0.84, 34);
    g.fillStyle = '#ffebb2'; g.font = 'bold 12px system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText(this.banner, W / 2, H - 29);
    g.restore();
  }
}
