import { sound } from './audio.js';
import { W, H, SceneView, loadImage, ready, drawBackdrop, softShadow, vignette, heroKey } from './stage.js';

// Night raid swordfight. Each fighter is a jointed cut-out (legs, body, forearm, sword) made from the
// game's own paintings, so blows are thrown by the arm that holds the sword.
const DEG = Math.PI / 180;
const REACH = 0.32;

// Sprites were cut on a 0.6 scale from a figure whose feet meet at (250, 1258).
const at = (x, y) => [(x - 250) * 0.6, (y - 1258) * 0.6];
const RIG = {
  height: 743,
  torso: at(40, 20), legBack: at(40, 760), legFront: at(240, 760), forearm: at(330, 455),
  hipBack: at(200, 800), hipFront: at(300, 800), waist: at(250, 830), elbow: at(455, 505),
  wrist: at(374, 590), swordGrip: [78, 102]
};
const ARM_LEN = Math.hypot(RIG.wrist[0] - RIG.elbow[0], RIG.wrist[1] - RIG.elbow[1]);
const ARM_REST = Math.atan2(RIG.wrist[1] - RIG.elbow[1], RIG.wrist[0] - RIG.elbow[0]);

// arm / blade: angles from horizontal (negative = raised). lean: body. step: how far the legs are spread.
const POSES = {
  idle: { arm: 8, blade: -48, lean: 0, step: 5, push: 0 },
  windup: { arm: -78, blade: -138, lean: -7, step: 9, push: -14 },
  strike: { arm: -4, blade: 10, lean: 11, step: 21, push: 46 },
  parry: { arm: -34, blade: -104, lean: -3, step: 9, push: -6 },
  stunned: { arm: 72, blade: 62, lean: -12, step: 13, push: -20 },
  hurt: { arm: 40, blade: -8, lean: -10, step: 12, push: -18 }
};

export class SwordGame {
  constructor(canvas, opts) {
    this.view = new SceneView(canvas, 1060);
    this.canvas = canvas;
    this.playerLord = opts.playerLord;
    this.targetLord = opts.targetLord;
    this.castleName = opts.castleName;
    this.robinHelp = !!opts.robinHelp;
    this.hasCaptiveLady = !!opts.hasCaptiveLady;
    this.artMode = opts.artMode || 'hd';
    this.onComplete = opts.onComplete;

    const sprite = n => loadImage(`/art/hd/sprites/${n}.png`);
    this.bgHd = loadImage('/art/hd/courtyard.jpg');
    this.bgAmiga = loadImage('/art/amiga/sword2.png');
    this.bodies = { hero: sprite(`duel_${heroKey(opts.playerLord)}`), guard: sprite('duel_guard'), captain: sprite('duel_captain') };
    this.parts = { legBack: sprite('duel_leg_back'), legFront: sprite('duel_leg_front'), forearm: sprite('duel_forearm'), sword: sprite('duel_sword') };
    this.heroAmiga = loadImage('/art/amiga/sprites/sword_hero_amiga.png');
    this.guardAmiga = loadImage('/art/amiga/sprites/sword_guard_amiga.png');

    this.t = 0;
    this.shake = 0;
    this.hitStop = 0;
    this.guardsTotal = this.robinHelp ? 2 : 3;
    this.guardNum = 1;
    this.finished = false;
    this.finishTimer = 0;
    this.outcome = null;
    this.sparks = [];
    this.embers = Array.from({ length: 12 }, () => ({ u: Math.random(), ph: Math.random() * 6.28 }));
    this.banner = this.robinHelp
      ? 'Robin’s men draw off the outer watch. Cut your way through to the inner door!'
      : 'You are over the wall. Close in, parry when he raises his sword, then strike.';

    const pSkill = this.playerLord.swordplay;
    this.player = {
      x: 0.29, hp: 100 + pSkill * 4, maxHp: 100 + pSkill * 4,
      state: 'idle', timer: 0, cd: 0, hitDone: false, hurt: 0, walking: 0,
      pose: { ...POSES.idle }, fall: 0
    };
    this._spawnGuard();

    this.keys = {};
    this._onKeyDown = e => {
      this.keys[e.code] = true;
      if (e.repeat) { if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault(); return; } // no holding a key to block for ever
      if (e.code === 'Space' || e.code === 'KeyJ') { e.preventDefault(); this.doStrike(); }
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyS' || e.code === 'KeyK') { e.preventDefault(); this.doParry(); }
      if (e.code === 'Escape') this.flee();
    };
    this._onKeyUp = e => { this.keys[e.code] = false; };
    this._onContext = e => { e.preventDefault(); this.doParry(); };
    this._onDown = e => {
      if (e.button === 2) this.doParry();
      else this.doStrike();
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
      name: isCaptain ? `${this.targetLord.short}’s captain` : 'Castle guard',
      state: 'idle', timer: 0, aiTimer: 0.72, hitDone: false, hurt: 0, stunned: 0, walking: 0, deadTimer: 0,
      pose: { ...POSES.idle }, fall: 0
    };
    if (this.guardNum > 1) {
      this.banner = isCaptain
        ? 'The captain bars the inner door. Watch for his raised blade!'
        : 'Another guard runs into the courtyard!';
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
    this.player.cd = 0.66;
  }

  flee() {
    if (this.finished) return;
    this.finished = true;
    this.finishTimer = 1.6;
    this.banner = 'You slip back over the wall and away into the night.';
    this.outcome = this.ifLeft();
    sound.playHorn([57, 52, 48]);
  }

  forfeit() { this.flee(); this.finishTimer = 0; }

  // How the fight ends if the player walks away this instant. Changes nothing.
  ifLeft() { return this.outcome || { won: false, fled: true, captured: false }; }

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
    if (this.hitStop > 0) { this.hitStop -= dt; return; }

    this._animate(this.player, dt);
    this._animate(this.enemy, dt);

    if (this.finished) {
      this.finishTimer -= dt;
      if (this.finishTimer <= 0 && this.onComplete) {
        const cb = this.onComplete; this.onComplete = null;
        cb(this.outcome);
      }
      return;
    }

    const p = this.player, e = this.enemy;
    p.cd = Math.max(0, p.cd - dt);
    p.hurt = Math.max(0, p.hurt - dt);
    e.hurt = Math.max(0, e.hurt - dt);
    e.stunned = Math.max(0, e.stunned - dt);

    if (e.deadTimer > 0) {
      // Finish the swing instead of freezing mid-blow while the guard drops.
      p.timer -= dt; p.walking = 0;
      if (p.timer <= 0) p.state = 'idle';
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
            ? 'The inner door bursts open and the captive lady is free!'
            : 'You reach the inner sanctum and seize the treasury!';
          this.outcome = { won: true, fled: false, captured: false };
          sound.playHorn([60, 64, 67, 72]);
        }
      }
      return;
    }

    const moveDir = (this.keys.ArrowRight || this.keys.KeyD ? 1 : 0) - (this.keys.ArrowLeft || this.keys.KeyA ? 1 : 0);
    if (p.state === 'idle' && moveDir) {
      p.x = Math.max(0.15, Math.min(e.x - 0.23, p.x + moveDir * 0.34 * dt));
      p.walking += dt * 9;
    } else {
      p.walking = 0;
    }

    if (p.timer > 0) {
      p.timer -= dt;
      if (p.state === 'strike' && !p.hitDone && p.timer < 0.22 && p.timer > 0.08) {
        const dist = e.x - p.x;
        if (dist < REACH) {
          p.hitDone = true;
          const midX = ((p.x + e.x) * 0.5) * W, midY = H * 0.67;
          // A guard who is ready turns a plain blow aside and answers it: parry the answer, then strike him while he reels.
          const ready = e.stunned <= 0 && (e.state === 'parry' || (e.state === 'idle' && Math.random() < 0.34 + this.targetLord.swordplay * 0.03 + (e.isCaptain ? 0.12 : 0)));
          if (ready) {
            e.state = 'windup'; e.timer = e.isCaptain ? 0.44 : 0.54;
            sound.playSwordClang(true);
            this._spawnSparks(midX, midY, '#ffe896', 22);
            this.shake = 0.45;
            p.x = Math.max(0.15, p.x - 0.05);
            this.banner = 'He turned your blow aside. Parry his counter to stagger him!';
          } else {
            const crit = e.stunned > 0 ? 1.65 : 1.0;
            const dmg = Math.round((15 + this.playerLord.swordplay * 2.1) * crit);
            e.hp = Math.max(0, e.hp - dmg);
            e.hurt = 0.32;
            if (e.state !== 'windup' && e.state !== 'strike') e.x = Math.min(0.85, e.x + 0.045); // a man mid-swing stands his ground
            this.hitStop = 0.06;
            this.shake = crit > 1 ? 0.82 : 0.48;
            sound.playSwordClang(false);
            sound.playHitFlesh();
            this._spawnSparks(e.x * W - 26, H * 0.65, crit > 1 ? '#ffd859' : '#ff9454', crit > 1 ? 28 : 18);
            if (crit > 1) this.banner = `Riposte! ${dmg} damage.`;
          }
        }
      }
      if (p.timer <= 0) p.state = 'idle';
    }

    if (e.hp <= 0) {
      e.state = 'dead';
      e.deadTimer = 1.15;
      sound.playHitFlesh();
      this.banner = this.guardNum < this.guardsTotal
        ? `${e.isCaptain ? 'The captain' : 'The guard'} falls. Another is coming!`
        : 'The last man falls. The way is open!';
      return;
    }

    const dist = e.x - p.x;
    e.walking = 0;
    if (e.stunned <= 0 && e.state === 'stunned') e.state = 'idle';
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
        if (dist < REACH) {
          const midX = ((p.x + e.x) * 0.5) * W, midY = H * 0.67;
          if (p.state === 'parry') {
            sound.playSwordClang(true);
            this._spawnSparks(midX, midY, '#fff09c', 32);
            this.hitStop = 0.085;
            this.shake = 0.58;
            p.cd = 0.1;
            e.stunned = 1.25;
            e.state = 'stunned';
            e.timer = 0;
            this.banner = 'Parried! He is off balance: strike now!';
          } else {
            const open = p.state === 'strike' ? 1.4 : 1; // caught swinging
            const dmg = Math.round((11 + this.targetLord.swordplay * 1.15 + (e.isCaptain ? 4 : 0)) * open);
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
              this.banner = 'You fight to the last of your strength, but you are captured.';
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
      if (dist > 0.28) {
        e.x = Math.max(p.x + 0.23, e.x - (e.isCaptain ? 0.24 : 0.19) * dt);
        e.walking = this.t * 9;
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

  _animate(f, dt) {
    const dead = f.hp <= 0;
    if (dead) { f.fall = Math.min(1, f.fall + dt * 2.1); return; }
    const key = f.state === 'strike' || f.state === 'windup' || f.state === 'parry' || f.state === 'stunned' ? f.state : f.hurt > 0.1 ? 'hurt' : 'idle';
    const want = POSES[key];
    const rate = Math.min(1, dt * (key === 'strike' ? 26 : key === 'windup' ? 13 : 15));
    for (const k in want) f.pose[k] += (want[k] - f.pose[k]) * rate;
  }

  _drawFighter(g, body, f, x, floorY, height, isEnemy) {
    const P = this.parts;
    if (![body, P.legBack, P.legFront, P.forearm, P.sword].every(ready)) return;
    const k = height / RIG.height, dir = isEnemy ? -1 : 1, pose = f.pose;
    const fall = f.fall * f.fall * (3 - 2 * f.fall);
    const walking = f.walking > 0, stride = walking ? Math.sin(f.walking) : 0;
    const idle = Math.sin(this.t * 2.6 + (isEnemy ? 2.2 : 0));
    const cx = x + dir * pose.push * (1 - fall);

    softShadow(g, cx - dir * fall * height * 0.42, floorY - 2, height * (0.27 + fall * 0.22), height * 0.05, 0.75, '3, 3, 6');
    g.save();
    g.translate(cx, floorY);
    g.scale(dir * k, k);
    // Struck down: he topples backwards from the heels.
    if (fall) { g.globalAlpha = f === this.enemy && this.guardNum < this.guardsTotal ? Math.min(1, f.deadTimer * 3) : 1; g.translate(0, -fall * 34); g.rotate(-fall * 84 * DEG); }

    const bob = walking ? Math.abs(Math.cos(f.walking)) * 7 : 0;
    const spread = pose.step + (walking ? stride * 15 : 0);
    const part = (img, origin) => g.drawImage(img, origin[0], origin[1]);
    const turned = (pivot, angle, draw) => { g.save(); g.translate(...pivot); g.rotate(angle); g.translate(-pivot[0], -pivot[1]); draw(); g.restore(); };

    const drop = Math.abs(spread) * 0.55;
    g.translate(0, drop - bob);
    turned(RIG.hipBack, spread * 0.62 * DEG, () => part(P.legBack, RIG.legBack));
    turned(RIG.hipFront, -spread * 0.8 * DEG, () => part(P.legFront, RIG.legFront));

    turned(RIG.waist, (pose.lean + idle * 0.5) * DEG, () => {
      part(body, RIG.torso);
      const arm = (pose.arm + idle * 2) * DEG, blade = (pose.blade + idle * 1.5) * DEG;
      const hand = [RIG.elbow[0] + Math.cos(arm) * ARM_LEN, RIG.elbow[1] + Math.sin(arm) * ARM_LEN];
      g.save();
      g.translate(...hand); g.rotate(blade);
      if (f.state === 'strike' && f.timer > 0.1) {
        // Blurred steel behind the edge of a moving blade.
        g.save();
        g.globalCompositeOperation = 'lighter';
        const s = g.createLinearGradient(0, -190, 0, 10);
        s.addColorStop(0, 'rgba(210, 222, 240, 0)'); s.addColorStop(1, 'rgba(226, 232, 244, 0.30)');
        g.fillStyle = s;
        g.beginPath(); g.moveTo(90, 0); g.arc(0, 0, 410, -0.02, -0.62, true); g.closePath(); g.fill();
        g.restore();
      }
      g.drawImage(P.sword, -RIG.swordGrip[0], -RIG.swordGrip[1]);
      if (isEnemy && f.state === 'windup') {
        // The tell: torchlight catches the raised blade.
        const r = 46 + Math.sin(this.t * 34) * 8;
        g.globalCompositeOperation = 'lighter';
        const s = g.createRadialGradient(330, 0, 0, 330, 0, r);
        s.addColorStop(0, 'rgba(255, 240, 196, 0.95)'); s.addColorStop(0.3, 'rgba(255, 170, 84, 0.55)'); s.addColorStop(1, 'rgba(255, 110, 40, 0)');
        g.fillStyle = s; g.beginPath(); g.arc(330, 0, r, 0, Math.PI * 2); g.fill();
      }
      g.restore();
      turned(RIG.elbow, arm - ARM_REST, () => part(P.forearm, RIG.forearm));
    });

    if (f.state === 'stunned' && !fall) {
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 3; i++) {
        const a = this.t * 6 + i * 2.1, sx = -30 + Math.cos(a) * 62, sy = -780 + Math.sin(a) * 14;
        const s = g.createRadialGradient(sx, sy, 0, sx, sy, 15);
        s.addColorStop(0, 'rgba(255, 244, 190, 0.95)'); s.addColorStop(1, 'rgba(255, 200, 90, 0)');
        g.fillStyle = s; g.beginPath(); g.arc(sx, sy, 15, 0, Math.PI * 2); g.fill();
      }
    }
    g.restore();
  }

  _drawAmigaDuelist(g, sheet, totalFrames, frame, x, floorY, height) {
    if (!ready(sheet)) return;
    const fw = sheet.naturalWidth / totalFrames, fh = sheet.naturalHeight, w = height * fw / fh;
    g.drawImage(sheet, frame * fw, 0, fw, fh, x - w / 2, floorY - height, w, height);
  }

  getHud() {
    const p = this.player, e = this.enemy;
    return {
      left: { title: this.playerLord.short, bar: { v: p.hp / p.maxHp, color: p.hp > p.maxHp * 0.3 ? '#4c9a5c' : '#c9483a' } },
      mid: { title: `Night raid on ${this.castleName}`, sub: `Guard ${this.guardNum} of ${this.guardsTotal}${this.hasCaptiveLady ? ' · Rescue' : ''}` },
      right: { title: e.name, bar: { v: e.hp / e.maxHp, color: '#b5382c' } },
      banner: this.banner
    };
  }

  render() {
    const amiga = this.artMode === 'amiga';
    const g = this.view.begin(amiga);
    g.save();
    g.translate((Math.random() - 0.5) * 18 * this.shake, (Math.random() - 0.5) * 14 * this.shake);
    drawBackdrop(g, amiga ? this.bgAmiga : this.bgHd, '#0e1422', amiga ? 0 : 14);
    const p = this.player, e = this.enemy;

    if (amiga) {
      const pf = p.hp <= 0 ? 6 : p.state === 'strike' ? 4 : p.state === 'parry' ? 3 : p.walking > 0 ? 1 + (Math.floor(p.walking) % 2) : 0;
      const ef = e.hp <= 0 ? 7 : e.state === 'stunned' ? 6 : e.state === 'parry' ? 5 : e.state === 'strike' ? 4 : e.state === 'windup' ? 3 : e.walking > 0 ? 1 + (Math.floor(e.walking) % 2) : 0;
      this._drawAmigaDuelist(g, this.heroAmiga, 7, pf, p.x * W, H * 0.95, H * 0.36);
      this._drawAmigaDuelist(g, this.guardAmiga, 8, ef, e.x * W, H * 0.95, H * 0.36);
    } else {
      // Torch on the stair wall
      const fl = 0.84 + Math.sin(this.t * 17) * 0.09 + Math.sin(this.t * 29) * 0.07;
      const tx = W * 0.343, ty = H * 0.465;
      g.save();
      g.globalCompositeOperation = 'lighter';
      const s = g.createRadialGradient(tx, ty, 0, tx, ty, W * 0.3);
      s.addColorStop(0, `rgba(255, 190, 92, ${0.34 * fl})`); s.addColorStop(0.3, `rgba(255, 130, 44, ${0.13 * fl})`); s.addColorStop(1, 'rgba(255, 90, 15, 0)');
      g.fillStyle = s; g.fillRect(0, 0, W, H);
      for (const em of this.embers) {
        const u = (em.u + this.t * 0.11) % 1;
        g.fillStyle = `rgba(255, 176, 84, ${0.7 * (1 - u)})`;
        g.beginPath(); g.arc(tx + Math.sin(this.t * 2 + em.ph) * (4 + u * 26), ty - u * 150, 1.5, 0, Math.PI * 2); g.fill();
      }
      g.restore();
      const floor = H * 0.955, height = H * 0.6;
      const fighters = [[this.bodies.hero, p, false], [e.isCaptain ? this.bodies.captain : this.bodies.guard, e, true]];
      if (p.state === 'strike') fighters.reverse();
      for (const [body, f, enemy] of fighters) this._drawFighter(g, body, f, f.x * W, floor, height, enemy);
    }

    g.save();
    g.globalCompositeOperation = 'lighter';
    g.lineWidth = amiga ? 5 : 2.2;
    for (const s of this.sparks) {
      g.globalAlpha = Math.min(1, Math.max(0, s.life * 2.4));
      g.strokeStyle = s.col;
      g.beginPath(); g.moveTo(s.x, s.y); g.lineTo(s.x - s.vx * 0.024, s.y - s.vy * 0.024); g.stroke();
    }
    g.restore();
    if (!amiga) vignette(g, 0.5);
    g.restore();
    this.view.end();
  }
}
