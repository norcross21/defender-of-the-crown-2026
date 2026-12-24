import { sound } from './audio.js';
import { W, H, clamp, SceneView, loadImage, drawBackdrop, softShadow, vignette, heroKey, puff, dyeCloth, AmigaInks, COURT_INKS } from './stage.js';
import { Cine, Debris, redEdge } from './cine.js';
import { DUEL, drawFrame } from './figures.js';

// Night raid swordfight. Two men, side on, each painted in twelve fighting positions.
// Cuts come high or low. A man can only guard one side at a time, and you can see which:
// blade up guards high, blade down guards low. Cut where his sword is not.
const REACH = 0.37;       // how far a lunge carries, as a share of the picture
const NEAR = 0.28;        // closer than this they would be standing on each other
const STAND = 0.33;       // where a guard likes to fight from
const FLOOR = H * 0.955;
const BODY = 491;         // a man's height on the painted sheets
const other = line => (line === 'high' ? 'low' : 'high');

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

    this.bgHd = loadImage('/art/hd/courtyard.jpg');
    this.bgAmiga = loadImage('/art/amiga/sword2.png');
    const sheet = n => loadImage(`/art/hd/sprites/fig_${n}.webp`);
    this.heroKey = heroKey(opts.playerLord);
    this.sheets = { hero: sheet(this.heroKey), guard: sheet('guard'), captain: sheet('captain') };
    this.inks = new AmigaInks(COURT_INKS, [this.playerLord.color || '#2b5ca8', this.targetLord.color || '#9c2424'], 1.25);

    this.t = 0;
    this.cine = new Cine();
    this.debris = new Debris();
    this.want = null;       // an order given a moment too soon, kept until he can obey it
    this.beat = 0;
    this.hitStop = 0;
    this.guardsTotal = this.robinHelp ? 2 : 3;
    this.guardNum = 1;
    this.finished = false;
    this.finishTimer = 0;
    this.outcome = null;
    this.embers = Array.from({ length: 12 }, () => ({ u: Math.random(), ph: Math.random() * 6.28 }));
    this.banner = this.robinHelp
      ? 'Robin’s men draw off the outer watch. Cut where the guard’s sword is not!'
      : 'You are over the wall. Cut where his sword is not, and parry when he draws back!';

    const pSkill = this.playerLord.swordplay;
    this.player = {
      ...this._man(0.25), hp: 100 + pSkill * 4, maxHp: 100 + pSkill * 4, cd: 0, line: 'low'
    };
    this._spawnGuard();

    this.keys = {};
    this._onKeyDown = e => {
      this.keys[e.code] = true;
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      if (e.repeat) return; // no holding a key to block for ever
      if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'KeyJ') this.doStrike('high');
      if (e.code === 'ArrowDown' || e.code === 'KeyS' || e.code === 'KeyK') this.doStrike('low');
      if (e.code === 'Space' || e.code.startsWith('Shift')) this.doParry();
      if (e.code === 'Escape') this.flee();
    };
    this._onKeyUp = e => { this.keys[e.code] = false; };
    this._onContext = e => { e.preventDefault(); };
    // Touch or click him high to cut high, low to cut low. The right button parries.
    this._onDown = e => {
      if (e.button === 2) return this.doParry();
      this.doStrike(this.cine.at(this.view.toScene(e), this.artMode === 'amiga').y < this._height('high') + this._tall() * 0.17 ? 'high' : 'low');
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

  _man(x) {
    return {
      x, state: 'idle', timer: 0, hitDone: false, hurt: 0, walking: 0, blocked: 0, line: 'high', fall: 0,
      frame: 'guard', was: null, since: 1, push: 0, lean: 0, dip: 0, slash: null // how he is drawn; none of it decides anything
    };
  }

  _spawnGuard() {
    const isCaptain = this.guardNum === this.guardsTotal;
    const baseHp = isCaptain ? 112 + this.targetLord.swordplay * 5 : 76 + this.targetLord.swordplay * 4;
    this.enemy = {
      ...this._man(this.guardNum > 1 ? 0.92 : 0.76), hp: baseHp, maxHp: baseHp,
      isCaptain,
      name: isCaptain ? `${this.targetLord.short}’s captain` : 'Castle guard',
      aiTimer: 0.9, stunned: 0, deadTimer: 0, lineTimer: 1.4, line: 'high', attack: 'high'
    };
    if (this.guardNum > 1) {
      this.banner = isCaptain
        ? 'The captain bars the inner door. He shifts his guard faster!'
        : 'Another guard runs into the courtyard!';
      sound.playSwordClang(false);
    }
  }

  // Left to himself he follows a high cut with a low one.
  doStrike(line) {
    if (this.finished) return;
    if (this.player.state === 'strike' || this.player.cd > 0) { this.want = { act: 'doStrike', line, left: 0.16 }; return; }
    this.want = null;
    this.player.last = this.player.line;
    this.player.line = line || other(this.player.line);
    this.player.state = 'strike';
    this.player.timer = 0.34;
    this.player.cd = 0.42;
    this.player.hitDone = false;
    sound.playSwordSwing();
  }

  // One parry stops either cut: he follows the other man's blade.
  doParry() {
    if (this.finished || this.player.state === 'parry') return;
    if (this.player.cd > 0.18) { this.want = { act: 'doParry', left: 0.12 }; return; }
    this.want = null;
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

  // What the moment asks of you. The matching button lights up.
  cue() {
    const p = this.player, e = this.enemy;
    if (this.finished || e.deadTimer > 0) return null;
    if (e.state === 'windup' || (e.state === 'strike' && !e.hitDone)) return e.x - p.x < REACH + 0.03 ? 'parry' : null;
    if (e.x - p.x > REACH + 0.1) return 'close';
    return e.stunned > 0 ? 'strike' : other(e.line);
  }

  _tall() { return H * (this.artMode === 'amiga' ? 0.56 : 0.6); }
  _height(line) { return FLOOR - this._tall() * (line === 'high' ? 0.72 : 0.42); }

  _clash(x, y, n, bright = 1) {
    this.debris.sparks(x, y, n, bright > 1 ? '#fff3b8' : '#ffdf90', bright);
    this.debris.light(x, y, 260 * bright, '255, 224, 160', 0.16 + bright * 0.08);
  }

  _frame() {
    const p = this.player, e = this.enemy, gap = (e.x - p.x) * W;
    this.cine.look((p.x + e.x) / 2 * W + (e.fall ? 50 : 0), H * 0.64, clamp(900 / (gap + 380), 1.02, 1.24) + (this.finished ? 0.08 : 0), 2.6);
  }

  step(dt) {
    dt = this.cine.time(dt);
    this.t += dt;
    this._frame();
    this.debris.step(dt);
    if (this.hitStop > 0) { this.hitStop -= dt; return; }

    this._animate(this.player, dt, 1);
    this._animate(this.enemy, dt, -1);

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
    e.blocked = Math.max(0, e.blocked - dt);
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
          this.cine.slow(0.6, 0.6, true);
          sound.playHorn([60, 64, 67, 72]);
        }
      }
      return;
    }

    if (this.want && (this.want.left -= dt) <= 0) this.want = null;
    if (this.want && (this.want.act === 'doParry' ? p.cd <= 0.18 : p.cd <= 0 && p.state !== 'strike')) this[this.want.act](this.want.line);
    if (p.hp < p.maxHp * 0.3 && (this.beat -= dt) <= 0) { this.beat = 0.95; this.cine.pain = Math.max(this.cine.pain, 0.4); sound.playHeartbeat(); }

    const moveDir = (this.keys.ArrowRight || this.keys.KeyD ? 1 : 0) - (this.keys.ArrowLeft || this.keys.KeyA ? 1 : 0);
    if (p.state === 'idle' && moveDir) {
      p.x = Math.max(0.13, Math.min(e.x - NEAR, p.x + moveDir * 0.34 * dt));
      p.walking += dt * 9 * moveDir;
    } else {
      p.walking = 0;
    }

    if (p.timer > 0) {
      p.timer -= dt;
      // He steps into the blow, so a swing from just out of reach still lands.
      if (p.state === 'strike' && p.timer > 0.18 && e.x - p.x > STAND - 0.01 && e.x - p.x < REACH + 0.1) p.x += 0.52 * dt;
      if (p.state === 'strike' && !p.hitDone && p.timer < 0.22 && p.timer > 0.08 && e.x - p.x < REACH) this._landCut();
      if (p.timer <= 0) p.state = 'idle';
    }

    if (e.hp <= 0) {
      e.state = 'dead';
      e.deadTimer = this.guardNum < this.guardsTotal ? 1.3 : 1.7;
      sound.playHitFlesh();
      this.banner = this.guardNum < this.guardsTotal
        ? `${e.isCaptain ? 'The captain' : 'The guard'} falls. Another is coming!`
        : 'The last man falls. The way is open!';
      return;
    }
    this._guardActs(dt);
  }

  // Your blade arrives.
  _landCut() {
    const p = this.player, e = this.enemy, y = this._height(p.line);
    p.hitDone = true;
    // His sword is there already: he turns the cut aside and answers it. Parry the answer, then strike him while he reels.
    if (e.stunned <= 0 && e.state === 'idle' && e.line === p.line) {
      e.state = 'windup'; e.blocked = 0.16; e.attack = Math.random() < 0.5 ? 'high' : 'low';
      e.timer = e.blocked + (e.isCaptain ? 0.44 : 0.54);
      sound.playSwordClang(true);
      this._clash(e.x * W - this._tall() * 0.2, y, 26);
      this.cine.jolt(0.5);
      p.x = Math.max(0.13, p.x - 0.04);
      p.state = 'idle'; p.timer = 0; p.cd = 0.6; this.want = null; // his arm is jarred: time to parry, not to swing again
      this.banner = `His sword was ${p.line === 'high' ? 'up' : 'down'}. Parry his answer, then cut ${other(p.line)}!`;
      return;
    }
    const crit = e.stunned > 0 ? 1.65 : 1.0;
    const dmg = Math.round((15 + this.playerLord.swordplay * 2.1) * crit);
    e.hp = Math.max(0, e.hp - dmg);
    e.hurt = 0.34;
    e.aiTimer = Math.min(e.aiTimer, 0.42); // stung, he comes back at you
    if (e.state === 'idle') { e.x = Math.min(0.86, e.x + 0.05); if (Math.random() < 0.8) this._setGuard(this._expected(p)); } // a man mid-swing stands his ground
    const last = e.hp <= 0 && this.guardNum === this.guardsTotal;
    this.hitStop = crit > 1 ? 0.1 : 0.06;
    this.cine.jolt(crit > 1 || last ? 0.95 : 0.55);
    if (last) this.cine.slow(0.25, 1.5, true);
    else if (e.hp <= 0) this.cine.slow(0.4, 0.55);
    sound.playSwordClang(false);
    sound.playHitFlesh();
    if (crit > 1 || e.hp <= 0) sound.playThud(0.9);
    this.debris.sparks(e.x * W - 26, y, crit > 1 ? 16 : 8, '#ffb46a', 0.8);
    this.debris.blood(e.x * W - 18, y, 1, crit > 1 || e.hp <= 0 ? 30 : 14, FLOOR);
    if (crit > 1) this.banner = `Riposte! ${dmg} damage.`;
    else if (e.hp > 0) this.banner = p.line === 'high' ? 'A high cut gets over his guard!' : 'A low cut gets under his guard!';
  }

  // He learns your habit: repeat yourself, or swing high and low by turns, and his sword is waiting.
  _expected(p) { return p.last === p.line ? p.line : other(p.line); }

  _setGuard(line) { this.enemy.line = line; this.enemy.lineTimer = (this.enemy.isCaptain ? 0.8 : 1.15) + Math.random() * 0.9; }

  _guardActs(dt) {
    const p = this.player, e = this.enemy, dist = e.x - p.x;
    e.walking = 0;
    if (e.stunned <= 0 && e.state === 'stunned') e.state = 'idle';
    if (e.stunned > 0) { e.state = 'stunned'; return; }
    if (e.timer > 0) {
      e.timer -= dt;
      if (e.state === 'windup' && e.timer <= 0) {
        e.state = 'strike';
        e.timer = 0.28;
        e.hitDone = false;
        sound.playSwordSwing();
      } else if (e.state === 'strike' && !e.hitDone && e.timer < 0.19) {
        e.hitDone = true;
        if (dist < REACH) this._takeCut();
      } else if (e.timer <= 0) {
        e.state = 'idle';
        this._setGuard(Math.random() < 0.7 ? this._expected(p) : other(this._expected(p)));
      }
      return;
    }
    if ((e.lineTimer -= dt) <= 0) this._setGuard(other(e.line));
    e.aiTimer -= dt;
    if (dist > STAND) {
      e.x = Math.max(p.x + NEAR, e.x - (e.isCaptain ? 0.27 : dist > 0.5 ? 0.32 : 0.21) * dt);
      e.walking = this.t * 9;
    } else if (e.aiTimer <= 0) {
      e.state = 'windup';
      e.attack = Math.random() < 0.5 ? 'high' : 'low';
      e.timer = e.isCaptain ? 0.44 : 0.54;
      e.aiTimer = 0.95 + Math.random() * 0.65;
    }
  }

  // His blade arrives.
  _takeCut() {
    const p = this.player, e = this.enemy, y = this._height(e.attack);
    if (p.state === 'parry') {
      sound.playSwordClang(true);
      this._clash(p.x * W + this._tall() * 0.2, y, 46, 1.6);
      this.hitStop = 0.085;
      this.cine.jolt(0.7);
      this.cine.slow(0.45, 0.4); // the opening you made, long enough to see
      p.cd = 0.1;
      e.stunned = 1.25;
      e.state = 'stunned';
      e.timer = 0;
      this.banner = 'Parried! He is off balance: strike now!';
      return;
    }
    const open = p.state === 'strike' ? 1.4 : 1; // caught swinging
    const dmg = Math.round((11 + this.targetLord.swordplay * 1.15 + (e.isCaptain ? 4 : 0)) * open);
    p.hp = Math.max(0, p.hp - dmg);
    p.hurt = 0.34;
    p.x = Math.max(0.13, p.x - 0.04);
    this.cine.jolt(0.85); this.cine.pain = 0.5;
    sound.playHitFlesh(); sound.playThud(0.8);
    this.debris.blood(p.x * W + 18, y, -1, 16, FLOOR);
    this.banner = open > 1 ? 'He caught you mid-swing. Parry when he draws back his sword!' : 'You are cut! Parry when he draws back his sword.';
    if (p.hp <= 0) {
      this.cine.slow(0.3, 1.2, true); this.cine.pain = 0.9;
      p.state = 'dead';
      this.finished = true;
      this.finishTimer = 2.4;
      this.banner = 'You fight to the last of your strength, but you are captured.';
      this.outcome = { won: false, fled: false, captured: true };
      sound.playHorn([57, 53, 50]);
    }
  }

  // ---- How they move

  // Which painting shows him now.
  _poseOf(f) {
    const foe = f === this.player ? this.enemy : this.player, Line = l => (l === 'high' ? 'High' : 'Low');
    if (f.hp <= 0) return f.fall < 0.3 ? 'hurt' : f.fall < 0.72 ? 'kneel' : 'dead';
    if (f.state === 'stunned') return f.hurt > 0.12 ? 'hurt' : 'stagger';
    if (f.blocked > 0) return `parry${Line(f.line)}`;
    if (f.state === 'windup') return `wind${Line(f.attack)}`;
    if (f.state === 'strike') {
      const line = Line(f === this.player ? f.line : f.attack), swing = f === this.player ? 0.235 : 1;
      return f.timer > swing ? `wind${line}` : `cut${line}`;
    }
    if (f.state === 'parry') return `parry${Line(foe.state === 'windup' || foe.state === 'strike' ? foe.attack : 'high')}`;
    if (f.hurt > 0.1) return 'hurt';
    if (f.walking) return Math.sin(f.walking) > 0 ? 'step' : 'guard';
    return f !== this.player && f.line === 'low' ? 'parryLow' : 'guard';
  }

  _animate(f, dt) {
    if (f.hp <= 0) f.fall = Math.min(1, f.fall + dt * 1.25);
    const pose = this._poseOf(f);
    f.since += dt;
    if (pose !== f.frame) {
      f.was = f.frame; f.frame = pose; f.since = 0;
      if (pose.startsWith('cut')) f.slash = { t: 0, line: pose === 'cutHigh' ? 'high' : 'low' };
      if (pose === 'kneel') { f.dip = 14; sound.playThud(0.5); }
      if (pose === 'dead') { f.dip = 10; sound.playThud(0.7); if (this.artMode !== 'amiga') this.debris.dirt(f.x * W, FLOOR, 8, 0.4, ['#6d7178', '#50545c', '#3c4048']); }
      if (pose.startsWith('cut') || pose.startsWith('parry')) f.dip = 9; // weight comes down on the front foot
    }
    if (f.slash && (f.slash.t += dt) > 0.2) f.slash = null;
    const [push, lean] = pose.startsWith('wind') ? [-20, -3.5] : pose.startsWith('cut') ? [30, 3] : pose.startsWith('parry') ? [-7, -1.5] : pose === 'stagger' ? [-34, -4] : pose === 'hurt' ? [-24, -3] : [0, 0];
    const k = Math.min(1, dt * (pose.startsWith('cut') ? 30 : 14));
    f.push += (push - f.push) * k; f.lean += (lean - f.lean) * k;
    f.dip *= Math.exp(-dt * 12);
  }

  _drawMan(g, f, amiga) {
    const enemy = f === this.enemy, dir = enemy ? -1 : 1, kind = enemy ? (f.isCaptain ? 'captain' : 'guard') : 'hero';
    const img = dyeCloth(this.sheets[kind], (enemy ? this.targetLord : this.playerLord).color || '#2b5ca8');
    if (!img) return;
    const set = DUEL[enemy ? kind : this.heroKey] || DUEL.wilfred;
    const s = this._tall() / BODY, down = f.frame === 'kneel' || f.frame === 'dead';
    const breath = Math.sin(this.t * 2.7 + (enemy ? 2.2 : 0)), still = f.frame === 'guard' || f.frame === 'parryLow';
    const reel = f.frame === 'stagger' ? Math.sin(this.t * 9) * 2.4 : 0;
    const x = f.x * W + dir * (f.push * (down ? 0 : 1) + (still ? breath * 3 : 0));
    const fade = enemy && f.hp <= 0 && this.guardNum < this.guardsTotal ? clamp(f.deadTimer * 3.4, 0, 1) : 1;

    softShadow(g, x + (f.frame === 'dead' ? 0 : dir * 6), FLOOR - 3, this._tall() * (f.frame === 'dead' ? 0.62 : 0.46), this._tall() * 0.055, 0.8 * fade, '3, 3, 6');
    const put = (pose, dx, alpha) => {
      g.save();
      g.globalAlpha = alpha * fade;
      g.translate(x + dx, FLOOR + (pose === 'dead' ? 8 : 0));
      g.rotate((f.lean + reel) * dir * (down ? 0 : 1) * Math.PI / 180);
      g.scale(dir * s, s * (1 - f.dip * 0.0045 + (still ? breath * 0.006 : 0)));
      drawFrame(g, img, set[pose]);
      g.restore();
    };
    // For a blink the last position trails behind the new one, so a blow reads as one movement.
    const blur = 0.09;
    if (!amiga && f.was && f.since < blur && set[f.was]) put(f.was, -dir * (f.since / blur) * 16, 0.42 * (1 - f.since / blur));
    put(f.frame, 0, 1);

    if (enemy && f.state === 'windup' && f.blocked <= 0) this._glint(g, x, f, amiga);
  }

  // The tell: torchlight catches the blade as he draws it back.
  _glint(g, x, f, amiga) {
    const T = this._tall(), [tx, ty] = f.attack === 'high' ? [x + T * 0.42, FLOOR - T * 1.0] : [x + T * 0.45, FLOOR - T * 0.3];
    const r = (amiga ? 26 : 58) + Math.sin(this.t * 34) * 9;
    if (amiga) { g.fillStyle = '#ffffbb'; g.fillRect(tx - r, ty - 4, r * 2, 8); g.fillRect(tx - 4, ty - r, 8, r * 2); return; }
    g.save();
    g.globalCompositeOperation = 'lighter';
    const s = g.createRadialGradient(tx, ty, 0, tx, ty, r);
    s.addColorStop(0, 'rgba(255, 240, 196, 0.95)'); s.addColorStop(0.3, 'rgba(255, 170, 84, 0.5)'); s.addColorStop(1, 'rgba(255, 110, 40, 0)');
    g.fillStyle = s; g.beginPath(); g.arc(tx, ty, r, 0, Math.PI * 2); g.fill();
    g.restore();
  }

  // The path the edge has just cut through the air.
  _drawSlash(g, f, amiga) {
    if (!f.slash) return;
    const dir = f === this.enemy ? -1 : 1, T = this._tall(), u = f.slash.t / 0.2, high = f.slash.line === 'high';
    const cx = f.x * W + dir * (f.push + T * 0.1), cy = FLOOR - T * (high ? 0.72 : 0.44), rx = T * (high ? 0.88 : 0.86), ry = T * (high ? 0.5 : 0.3);
    const a0 = high ? -2.75 : 2.5, a1 = high ? 0.04 : 0.12, head = Math.min(1, u * 2.4), tail = clamp(u * 1.7 - 0.5, 0, 1);
    const from = a0 + (a1 - a0) * tail, to = a0 + (a1 - a0) * head;
    if (Math.abs(to - from) < 0.5) return;
    g.save();
    g.translate(cx, cy); g.scale(dir, 1);
    if (!amiga) g.globalCompositeOperation = 'lighter';
    // A crescent, widest at the blade, built up in layers so its tail melts away.
    const layers = amiga ? 1 : 7;
    for (let j = 0; j < layers; j++) {
      const b0 = from + (to - from) * (j / layers) * 0.8, n = 20;
      g.fillStyle = amiga ? '#cccccc' : `rgba(214, 228, 252, ${0.1 * (1 - u)})`;
      g.beginPath();
      for (let i = 0; i <= n; i++) { const a = b0 + (to - b0) * i / n; g.lineTo(Math.cos(a) * rx, Math.sin(a) * ry); }
      for (let i = n; i >= 0; i--) { const v = i / n, a = b0 + (to - b0) * v, k = 1 - (amiga ? 0.13 : 0.3) * v * v; g.lineTo(Math.cos(a) * rx * k, Math.sin(a) * ry * k); }
      g.closePath(); g.fill();
    }
    g.restore();
  }

  // On your first guard, a mark on the side he has left open.
  _drawOpening(g, amiga) {
    const cue = this.guardNum === 1 && this.enemy.state === 'idle' && this.enemy.hurt <= 0 && !this.enemy.blocked ? this.cue() : null;
    if (cue !== 'high' && cue !== 'low') return;
    const e = this.enemy, x = e.x * W - this._tall() * 0.02, y = this._height(cue) + (cue === 'low' ? this._tall() * 0.06 : 0), r = this._tall() * (0.085 + 0.012 * Math.sin(this.t * 7));
    g.save();
    if (!amiga) { g.shadowColor = 'rgba(20, 8, 0, 0.9)'; g.shadowBlur = 6; }
    g.strokeStyle = amiga ? '#ffdd44' : `rgba(255, 214, 120, ${0.8 + 0.2 * Math.sin(this.t * 7)})`; g.lineWidth = amiga ? 5 : 4;
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.35; g.beginPath(); g.arc(x, y, r, a, a + 0.87); g.stroke(); }
    g.restore();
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
    if (amiga) drawBackdrop(g, this.bgAmiga, '#0e1422'); // under the shaken picture, so no edge shows
    g.save();
    this.cine.open(g, amiga);
    drawBackdrop(g, amiga ? this.bgAmiga : this.bgHd, '#0e1422', amiga ? 0 : 14);
    const p = this.player, e = this.enemy;

    if (!amiga) {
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
    }
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'medium';
    this.debris.drawMarks(g);
    // Whoever is striking is in front, so his blade is never hidden behind the man it hits.
    const men = p.state === 'strike' || e.hp <= 0 ? [e, p] : [p, e];
    for (const f of men) { this._drawMan(g, f, amiga); this._drawSlash(g, f, amiga); }
    this._drawOpening(g, amiga);
    // Night mist along the flagstones, in front of their feet.
    if (!amiga) for (let i = 0; i < 6; i++) puff(g, ((i * 0.23 + this.t * 0.012 * (i % 2 ? 1 : -0.7)) % 1.3 + 1.3) % 1.3 * W - W * 0.15, H * (0.985 + 0.02 * Math.sin(this.t * 0.4 + i)), 200, '128, 146, 178', 0.11);

    this.debris.draw(g, amiga);
    g.restore();
    if (!amiga) vignette(g, 0.55);
    if (p.hp <= 0) redEdge(g, Math.min(0.7, p.fall));
    this.cine.close(g, amiga);
    if (amiga) this.inks.apply(g);
    this.view.end();
  }
}
