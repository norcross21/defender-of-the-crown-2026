import { sound } from './audio.js';
import { W, H, clamp, lerp, SceneView, loadImage, ready, drawBackdrop, softShadow, puff, vignette, heroKey, dyeCloth } from './stage.js';
import { Cine, Debris } from './cine.js';

// How far a shot flies: 1.0 is the middle of the castle wall.
const HIT_MIN = 0.9, HIT_MAX = 1.16;
const shotRange = (deg, power, wind) => Math.sin(2 * deg * Math.PI / 180) * (0.44 + power * 0.86) + wind * 0.01;

// The engine sprite (902×705) and its throwing arm (180×623), drawn at one scale.
const ENGINE = { x: W * 0.45, base: H * 0.985, scale: 0.47, w: 902, h: 705, pivotX: 451, pivotY: 492, wheels: 694 };
const ARM = { len: 545, cupH: 123, pivotX: 90, pivotY: 613 };
// The 1986 engine is part of the plate, without its arm. In that screen's 320×200 pixels:
const PLATE = { x: 169, pivot: 168, len: 32, cup: 137 };
const LOADED = 1.42; // radians back from upright

export class SiegeGame {
  constructor(canvas, opts) {
    this.view = new SceneView(canvas, 860);
    this.canvas = canvas;
    this.playerLord = opts.playerLord;
    this.castleName = opts.castleName;
    this.defenderName = opts.defenderName;
    this.defenderColor = opts.defenderColor || '#9c2424';
    this.playerArmy = { ...opts.playerArmy };
    this.garrison = { ...opts.garrison };
    this.wallHp = opts.wallIntegrity ?? 100;
    this.artMode = opts.artMode || 'hd';
    this.onComplete = opts.onComplete;

    this.bgHd = loadImage('/art/hd/siege.jpg');
    this.bgAmiga = loadImage('/art/amiga/siege.png');
    this.engineHd = loadImage('/art/hd/sprites/siege_engine.png');
    this.armHd = loadImage('/art/hd/sprites/siege_arm.png');
    this.boulderHd = loadImage('/art/hd/sprites/siege_boulder.png');
    this.commanderHd = loadImage(`/art/hd/sprites/fig_lead_${heroKey(opts.playerLord)}.webp`);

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
    this.arm = LOADED;      // current arm angle
    this.armHold = 0;       // time left resting against the crossbar
    this.flying = false;    // arm is mid-throw
    this.recoil = 0;
    this.cine = new Cine();
    this.debris = new Debris();
    this.watch = 0;         // time left looking at where the shot fell
    this.fallen = false;    // the wall has come down
    this.flash = 0;
    this.projectile = null;
    this.scars = [];
    this.fires = [];
    this.smoke = [];
    this.sparks = [];
    this.flames = [];
    this.rubble = [];
    this.banner = 'Hold to wind the catapult. Let go while the marker is in the green to hit the wall.';

    this._onKeyDown = e => {
      if (e.code === 'Digit1') this.setAmmo('boulder');
      if (e.code === 'Digit2') this.setAmmo('fire');
      if (e.code === 'Digit3') this.setAmmo('disease');
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      if (e.code === 'ArrowUp' || e.code === 'KeyW') this.tilt(2);
      if (e.code === 'ArrowDown' || e.code === 'KeyS') this.tilt(-2);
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

  tilt(d) {
    if (!this.charging) this.angle = clamp(this.angle + d, 24, 64);
  }

  // Power settings that reach the wall at this angle and wind. Drawn as the green zone, so it is always true.
  greenZone() {
    const k = Math.sin(2 * this.angle * Math.PI / 180);
    const p = v => ((v - this.wind * 0.01) / k - 0.44) / 0.86;
    return { lo: clamp(p(HIT_MIN), 0, 1), hi: clamp(p(HIT_MAX), 0, 1) };
  }

  forfeit() { this.retreatSiege(); }

  setAmmo(kind) {
    if (this.projectile || this.charging || this.ammoStock[kind] <= 0) return;
    this.ammo = kind;
    this.banner = { boulder: 'Boulder: breaks the wall down. Aim at the stonework.', fire: 'Greek fire: burns the garrison. Any hit on the castle will do.', disease: 'Plague: sickens the garrison, and thins it as the days pass.' }[kind];
    sound.playClick();
  }

  beginCharge() {
    if (this.projectile || this.arm < LOADED - 0.2 || this.day > this.maxDays) return;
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
    this.flying = true;
    this.recoil = 1;
    const ammo = this.ammo;
    if (ammo !== 'boulder' && --this.ammoStock[ammo] <= 0) this.ammo = 'boulder';

    const range = shotRange(this.angle, pwr, this.wind);
    const hitCastle = range >= HIT_MIN && range <= HIT_MAX;
    const short = range < HIT_MIN;
    const amiga = this.artMode === 'amiga', engineX = amiga ? PLATE.x / 320 : ENGINE.x / W;
    // Walls run across x .22–.70 of the painting; short shots land on the slope, long ones in the hills beyond.
    const dest = hitCastle
      ? { x: clamp(0.3 + Math.random() * 0.34 + this.wind * 0.006, 0.25, 0.69), y: lerp(0.545, 0.445, (range - HIT_MIN) / (HIT_MAX - HIT_MIN)) }
      : short ? { x: 0.46 + this.wind * 0.008 + (Math.random() - 0.5) * 0.08, y: lerp(0.76, 0.655, clamp((range - 0.4) / 0.5, 0, 1)) }
        : { x: 0.87 + Math.random() * 0.06, y: 0.565 };
    this.projectile = {
      ammo, t: -0.13, dur: hitCastle ? 1.35 : short ? 1.05 : 1.75,
      startX: engineX, startY: amiga ? PLATE.cup / 200 : 0.6,
      destX: dest.x, destY: dest.y, arc: hitCastle ? 0.33 : short ? 0.2 : 0.46,
      range, hitCastle, short, trail: 0
    };
    sound.playCatapultLaunch(); sound.playThud(0.7);
    this.cine.jolt(0.55, 0);
    this.debris.dirt(engineX * W - 120, ENGINE.base - 6, 9, 0.6, ['#4a4a26', '#5d4a2c', '#37301c']);
    this.debris.dirt(engineX * W + 120, ENGINE.base - 6, 9, 0.6, ['#4a4a26', '#5d4a2c', '#37301c']);
    for (let i = 0; i < 12; i++) {
      this.smoke.push({
        x: engineX * W + (Math.random() - 0.5) * 380, y: ENGINE.base - 6,
        vx: (Math.random() - 0.5) * 60, vy: -12 - Math.random() * 20,
        r: 12 + Math.random() * 18, grow: 24, alpha: 0.22, col: [120, 112, 84], life: 1.1, maxLife: 1.1
      });
    }
    this.banner = { boulder: 'The boulder is away…', fire: 'Greek fire streaks towards the walls…', disease: 'The plague cask is away…' }[ammo];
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
      cb(this.ifLeft());
    }
  }

  // How the fight ends if the player walks away this instant. Changes nothing.
  ifLeft() { return { action: 'retreat', wallIntegrity: Math.max(0, Math.round(this.wallHp)), garrison: { ...this.garrison } }; }

  _resolveImpact(proj) {
    const ix = proj.destX * W, iy = proj.destY * H;

    sound.playSiegeImpact(proj.ammo);
    const far = !proj.hitCastle && !proj.short;
    if (!far) this.cine.jolt(proj.hitCastle ? 0.95 : 0.4);
    this.watch = proj.hitCastle ? 1.1 : 0.5;
    this.flash = proj.hitCastle ? (proj.ammo === 'fire' ? 0.7 : 0.3) : 0;
    if (proj.hitCastle) {
      this.cine.slow(0.4, 0.5);
      this.debris.light(ix, iy, proj.ammo === 'fire' ? 420 : 110, proj.ammo === 'fire' ? '255, 150, 50' : proj.ammo === 'disease' ? '150, 230, 90' : '255, 236, 200', proj.ammo === 'fire' ? 0.7 : 0.25);
      // Dust or flame bursts out of the wall, then hangs and drifts on the wind.
      const cols = { boulder: [[198, 186, 160], [150, 140, 120]], fire: [[74, 60, 52], [46, 40, 38]], disease: [[120, 168, 74], [84, 124, 58]] }[proj.ammo];
      for (let i = 0; i < 14; i++) this.smoke.push({ x: ix + (Math.random() - 0.5) * 40, y: iy + (Math.random() - 0.5) * 24, vx: (Math.random() - 0.5) * 110 + this.wind * 3, vy: -16 - Math.random() * 70, r: 16 + Math.random() * 18, grow: 24, alpha: 0.34, col: cols[i % 2], life: 1.8 + Math.random() * 1.6, maxLife: 3.4 });
      if (proj.ammo === 'fire') for (let i = 0; i < 26; i++) this.flames.push({ x: ix + (Math.random() - 0.5) * 60, y: iy + (Math.random() - 0.5) * 30, vx: (Math.random() - 0.5) * 170, vy: -40 - Math.random() * 130, r: 14 + Math.random() * 22, life: 0.5 + Math.random() * 0.6, max: 1.1 });
    } else if (!far) this.debris.dirt(ix, iy, 26, 0.9);
    if (far) this.smoke.push({ x: ix, y: iy, vx: 4, vy: -8, r: 7, grow: 9, alpha: 0.5, col: [150, 142, 120], life: 1.6, maxLife: 1.6 });

    for (let i = 0; i < (far ? 0 : 24); i++) {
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
    for (let i = 0; i < (far ? 0 : 28); i++) {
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
      this.banner = proj.short
        ? 'It falls short on the slope. Wind it further, into the green.'
        : 'It sails clean over the keep. Let go sooner, inside the green.';
    } else if (proj.ammo === 'boulder') {
      const bonus = 1 + Math.min(0.6, ((this.playerArmy.catapults || 1) - 1) * 0.22);
      const dmg = Math.round((28 + Math.random() * 14) * bonus);
      this.wallHp = Math.max(0, this.wallHp - dmg);
      const menLost = Math.min(this.garrison.soldiers, 2 + Math.floor(Math.random() * 4));
      this.garrison.soldiers -= menLost;
      if (this.wallHp <= 0 && !this.fallen) this._bringDown(ix);
      else this.scars.push(makeBreach(ix, iy, 24 + Math.min(20, dmg * 0.45)));
      this.banner = this.wallHp <= 0
        ? 'The wall is down! Press Storm to assault the keep.'
        : `A solid hit! The wall is down to ${Math.round(this.wallHp)}%.`;
    } else if (proj.ammo === 'fire') {
      const sLost = Math.min(this.garrison.soldiers, 6 + Math.floor(Math.random() * 6));
      const kLost = Math.min(this.garrison.knights, Math.random() < 0.45 ? 1 : 0);
      this.garrison.soldiers -= sLost;
      this.garrison.knights -= kLost;
      this.wallHp = Math.max(0, this.wallHp - 10);
      this.fires.push({ x: ix, y: iy });
      if (this.wallHp <= 0 && !this.fallen) this._bringDown(ix);
      this.banner = `Greek fire on the ramparts! They lose ${sLost} soldiers${kLost ? ' and a knight' : ''}.${this.wallHp <= 0 ? ' The wall is down: storm it!' : ''}`;
    } else {
      this.plagued = true;
      const sLost = Math.min(this.garrison.soldiers, 5 + Math.floor(Math.random() * 5));
      this.garrison.soldiers -= sLost;
      this.banner = `Plague inside the walls! ${sLost} men die, and more will follow each day.`;
    }

    this.day++;
    if (this.plagued && this.garrison.soldiers > 2) {
      this.garrison.soldiers = Math.max(2, this.garrison.soldiers - 4);
    }
    this.wind = Math.max(-6, Math.min(6, this.wind + (Math.random() - 0.5) * 3.5));
    if (this.day > this.maxDays && this.wallHp > 0) {
      this.banner = 'Your six days are up. Storm the castle or retreat.';
    }
  }

  // The last boulder: a whole length of wall goes, slowly, in its own dust.
  _bringDown(ix) {
    this.fallen = true;
    const x = clamp(ix, W * 0.29, W * 0.6), y = H * 0.525;
    this.scars.push(makeBreach(x, y, 62));
    this.watch = 2.6;
    this.cine.jolt(1.3, 0.1); this.cine.slow(0.3, 1.7, true);
    sound.playCollapse();
    for (let i = 0; i < 46; i++) this.smoke.push({ x: x + (Math.random() - 0.5) * 150, y: y + 40 - Math.random() * 90, vx: (Math.random() - 0.5) * 130, vy: -8 - Math.random() * 60, r: 18 + Math.random() * 26, grow: 26, alpha: 0.5, col: i % 3 ? [186, 174, 148] : [120, 112, 98], life: 2.2 + Math.random() * 2.4, maxLife: 4.6 });
    for (let i = 0; i < 70; i++) {
      const s = 3 + Math.random() * 11;
      this.rubble.push({ x: x + (Math.random() - 0.5) * 120, y: y - 50 + Math.random() * 70, vx: (Math.random() - 0.5) * 260, vy: -40 - Math.random() * 170, w: s, h: s * 0.7, rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 10, col: ['#8a8270', '#6e6a62', '#4a4640'][i % 3], life: 0.9 + Math.random() * 0.9 });
    }
  }

  step(dt) {
    dt = this.cine.time(dt);
    this.t += dt;
    this.debris.step(dt);
    // Ride with the shot to the wall, see what it did, then come back to the engine.
    this.watch = Math.max(0, this.watch - dt);
    const shot = this.projectile;
    if (shot && shot.t > 0.1) this.cine.look(shot.destX * W, shot.destY * H, 1.42, 1.7);
    else if (this.watch <= 0) this.cine.look(W / 2, H / 2, this.charging ? 1.03 + this.power * 0.03 : 1, 2.2);
    this.flash = Math.max(0, this.flash - dt * 2.6);
    if (this.flying) {
      this.arm = Math.max(0, this.arm - dt * 15);
      if (this.arm === 0) { this.flying = false; this.armHold = 0.7; }
    } else if (this.armHold > 0) this.armHold -= dt;
    else this.arm = Math.min(LOADED + (this.charging ? this.power * 0.12 : 0), this.arm + dt * 1.5);
    this.recoil = Math.max(0, this.recoil - dt * 2.4);

    if (this.charging) {
      this.power += dt * 0.54 * this.powerDir;
      if (this.power >= 1) { this.power = 1; this.powerDir = -1; }
      else if (this.power <= 0.08) { this.power = 0.08; this.powerDir = 1; }
    }

    // Burning ramparts: flames that rise, shrink and turn to smoke.
    for (const f of this.fires) {
      if (Math.random() < dt * 34) this.flames.push({ x: f.x + (Math.random() - 0.5) * 52, y: f.y + 6, vx: this.wind * 3, vy: -38 - Math.random() * 40, r: 8 + Math.random() * 9, life: 0.55 + Math.random() * 0.4, max: 0.95 });
      if (Math.random() < dt * 7) this.smoke.push({ x: f.x, y: f.y - 34, vx: this.wind * 5 + 6, vy: -26 - Math.random() * 20, r: 12, grow: 18, alpha: 0.36, col: [40, 36, 33], life: 2.6, maxLife: 2.6 });
    }
    for (const f of this.flames) { f.x += f.vx * dt; f.y += f.vy * dt; f.life -= dt; }
    this.flames = this.flames.filter(f => f.life > 0);
    if (this.scars.length && Math.random() < dt * 1.6) {
      const c = this.scars[Math.floor(Math.random() * this.scars.length)];
      this.smoke.push({ x: c.x, y: c.y, vx: this.wind * 4, vy: -14, r: 9, grow: 12, alpha: 0.2, col: [150, 142, 126], life: 1.8, maxLife: 1.8 });
    }

    if (this.projectile) {
      const pr = this.projectile;
      pr.t += dt;
      pr.trail += dt;
      if (pr.t > 0 && pr.trail > 0.03 && pr.ammo !== 'boulder') {
        pr.trail = 0;
        const p = this._shotAt(pr);
        this.smoke.push({
          x: p.x, y: p.y, vx: this.wind * 3, vy: -8, r: p.r * 0.7, grow: 14, alpha: 0.3,
          col: pr.ammo === 'fire' ? [70, 58, 50] : [104, 150, 72], life: 0.7, maxLife: 0.7
        });
      }
      if (pr.t >= pr.dur) { this.projectile = null; this._resolveImpact(pr); }
    }

    for (const s of this.smoke) { s.x += s.vx * dt; s.y += s.vy * dt; s.r += s.grow * dt; s.life -= dt; }
    this.smoke = this.smoke.filter(s => s.life > 0).slice(-170);
    for (const p of this.sparks) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 290 * dt; p.life -= dt; }
    this.sparks = this.sparks.filter(p => p.life > 0);
    for (const r of this.rubble) { r.x += r.vx * dt; r.y += r.vy * dt; r.vy += 520 * dt; r.rot += r.vr * dt; r.life -= dt; }
    this.rubble = this.rubble.filter(r => r.life > 0);
  }

  _shotAt(pr) {
    const u = clamp(pr.t / pr.dur, 0, 1);
    return {
      u, x: lerp(pr.startX, pr.destX, u) * W,
      y: lerp(pr.startY, pr.destY, u) * H - Math.sin(u * Math.PI) * H * pr.arc,
      r: Math.max(3.5, 27 * Math.pow(1 - u, 1.3) + (pr.hitCastle || pr.short ? 7 : 2))
    };
  }

  _drawShot(g, ammo, x, y, r, spin = 0) {
    if (ammo === 'fire') {
      puff(g, x, y, r * 1.1, '46, 34, 28', 0.95);
      g.save(); g.globalCompositeOperation = 'lighter';
      puff(g, x, y, r * 2.6, '255, 120, 30', 0.5);
      for (let i = 0; i < 5; i++) {
        const a = this.t * 17 + i * 1.7;
        puff(g, x + Math.sin(a) * r * 0.5, y - r * (0.25 + i * 0.26), r * (1 - i * 0.14), i < 2 ? '255, 214, 130' : '255, 128, 34', 0.75);
      }
      g.restore();
    } else if (ready(this.boulderHd)) {
      g.save();
      g.translate(x, y); g.rotate(spin);
      g.drawImage(this.boulderHd, -r, -r, r * 2, r * 2);
      g.restore();
      if (ammo === 'disease') {
        puff(g, x, y, r * 1.15, '70, 120, 40', 0.7);
        for (let i = 0; i < 3; i++) puff(g, x + Math.sin(this.t * 3 + i * 2) * r * 0.7, y - r * (0.5 + i * 0.45), r * 0.8, '128, 176, 84', 0.32);
      }
    }
  }

  _drawEngine(g) {
    const E = ENGINE, k = E.scale;
    const strain = this.charging ? (Math.random() - 0.5) * this.power * 3 : 0;
    const x = E.x + strain, top = E.base - E.wheels * k + Math.sin(this.recoil * 9) * this.recoil * 5;
    if (!ready(this.engineHd) || !ready(this.armHd)) return;
    softShadow(g, x, E.base - 10, E.w * k * 0.56, 34, 0.72, '10, 14, 6');
    g.drawImage(this.engineHd, x - E.w * k / 2, top, E.w * k, E.h * k);

    // Seen from behind: wound back, the arm points at us and its cup looks bigger and lower.
    const a = this.arm, near = Math.sin(a);
    const px = x + (E.pivotX - E.w / 2) * k, py = top + E.pivotY * k;
    const reach = (Math.cos(a) - near * 0.4) * ARM.len * k;
    const grow = 1 + near * 0.32, w = 180 * k;
    const cupY = py - reach;
    g.save();
    g.translate(px, py);
    g.scale(1, reach >= 0 ? 1 : -1);
    const len = Math.abs(reach);
    g.drawImage(this.armHd, 0, ARM.cupH, 180, ARM.pivotY - ARM.cupH, -w * (1 + near * 0.16) / 2, -len, w * (1 + near * 0.16), len);
    g.restore();
    const cw = w * grow, ch = ARM.cupH * k * grow * (1 + near * 0.12);
    g.drawImage(this.armHd, 0, 0, 180, ARM.cupH, px - cw / 2, cupY - ch * 0.55, cw, ch);
    if (!this.projectile || this.projectile.t < 0) this._drawShot(g, this.projectile ? this.projectile.ammo : this.ammo, px, cupY - ch * 0.12, 25 * grow);
  }

  // The same swing in 1986 pixels.
  _drawAmigaArm(g) {
    const P = PLATE, a = this.arm, near = Math.sin(a);
    const box = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x * 4, y * 3.6, w * 4, h * 3.6); };
    const cup = Math.round(P.pivot - (Math.cos(a) - near * 0.6) * P.len), x = P.x + (this.charging ? Math.round((Math.random() - 0.5) * this.power * 1.6) : 0);
    const top = Math.min(cup, P.pivot), len = Math.abs(cup - P.pivot) + 1, w = near > 0.6 ? 5 : 3, l = x - (w >> 1);
    box(l - 1, top, w + 2, len, '#221100');
    box(l, top, w, len, '#885522');
    box(l, top, 1, len, '#996644');
    box(l + w - 1, top, 1, len, '#664411');
    const cw = near > 0.6 ? 13 : 9, cl = x - (cw >> 1);
    box(cl, cup - 1, cw, 5, '#221100');
    box(cl + 1, cup - 1, cw - 2, 4, '#664411');
    box(cl + 1, cup + 2, cw - 2, 1, '#996644');
    if (!this.projectile || this.projectile.t < 0) this._drawShot(g, this.projectile ? this.projectile.ammo : this.ammo, (x + 0.5) * 4, (cup - 1) * 3.6, near > 0.6 ? 19 : 14);
  }

  // Your lord stands by the engine and points out the wall.
  _drawCommander(g) {
    const lord = dyeCloth(this.commanderHd, this.playerLord.color || '#2b5ca8');
    if (!lord) return;
    const h = H * 0.46, w = h * lord.width / lord.height, x = W * 0.69, y = H * 0.985, sway = Math.sin(this.t * 1.7);
    softShadow(g, x, y - 6, w * 0.55, 15, 0.7, '10, 14, 6');
    g.save();
    g.translate(x, y); g.transform(1, 0, sway * 0.004, 1 + sway * 0.004, 0, 0);
    g.drawImage(lord, -w * 0.5, -h, w, h);
    g.restore();
  }

  getHud() {
    const wind = Math.round(this.wind), zone = this.greenZone(), g = this.garrison;
    return {
      left: { title: `Castle wall ${Math.round(this.wallHp)}%`, sub: `Your men: ${this.playerArmy.soldiers} soldiers, ${this.playerArmy.knights} ${this.playerArmy.knights === 1 ? 'knight' : 'knights'}`, bar: { v: this.wallHp / 100, color: '#a08a5e' } },
      mid: { title: `Siege of ${this.castleName}`, sub: `Day ${Math.min(this.day, this.maxDays)} of ${this.maxDays} · ${wind ? `Wind ${Math.abs(wind)} ${Math.abs(wind) === 1 ? 'knot' : 'knots'} ${wind > 0 ? '→' : '←'}` : 'No wind'}` },
      right: { title: 'Garrison', sub: `${g.soldiers} ${g.soldiers === 1 ? 'soldier' : 'soldiers'}, ${g.knights} ${g.knights === 1 ? 'knight' : 'knights'}` },
      meter: { v: this.power, lo: zone.lo, hi: zone.hi, label: `Angle ${Math.round(this.angle)}°` },
      banner: this.banner
    };
  }

  render() {
    const amiga = this.artMode === 'amiga';
    const g = this.view.begin(amiga);
    if (amiga) drawBackdrop(g, this.bgAmiga, '#4a5844'); // under the shaken picture, so no edge shows
    g.save();
    this.cine.open(g, amiga);
    drawBackdrop(g, amiga ? this.bgAmiga : this.bgHd, '#4a5844', amiga ? 0 : 12);
    for (const s of this.scars) drawBreach(g, s);
    if (this.plagued) puff(g, W * 0.46, H * 0.46, W * 0.26, '112, 160, 70', 0.24);

    g.save(); g.globalCompositeOperation = 'lighter';
    for (const f of this.fires) puff(g, f.x, f.y, 150 + Math.sin(this.t * 13 + f.x) * 14, '255, 120, 34', 0.24 + Math.sin(this.t * 19 + f.x) * 0.05); // firelight on the stones
    for (const f of this.flames) {
      const u = f.life / f.max;
      puff(g, f.x, f.y, f.r * (0.4 + u), u > 0.6 ? '255, 206, 110' : u > 0.3 ? '255, 130, 36' : '200, 52, 12', 0.7 * Math.min(1, u * 1.6));
    }
    g.restore();

    for (const s of this.smoke) {
      if (s.additive) { g.save(); g.globalCompositeOperation = 'lighter'; }
      puff(g, s.x, s.y, s.r, s.col.join(', '), s.life / s.maxLife * s.alpha);
      if (s.additive) g.restore();
    }
    for (const r of this.rubble) {
      g.save(); g.translate(r.x, r.y); g.rotate(r.rot);
      g.globalAlpha = Math.min(1, r.life);
      // a lump of masonry, lit from above
      const a = r.w / 2, b = r.h / 2, lump = [[-a, -b * 0.3], [-a * 0.4, -b], [a * 0.7, -b * 0.8], [a, b * 0.2], [a * 0.3, b], [-a * 0.8, b * 0.7]];
      g.fillStyle = r.col; g.beginPath(); lump.forEach(([x, y]) => g.lineTo(x, y)); g.closePath(); g.fill();
      g.fillStyle = 'rgba(240, 230, 200, 0.22)'; g.beginPath(); lump.slice(0, 4).forEach(([x, y]) => g.lineTo(x, y)); g.closePath(); g.fill();
      g.restore();
    }
    g.save(); g.globalCompositeOperation = 'lighter'; g.lineWidth = amiga ? 4 : 2;
    for (const p of this.sparks) {
      g.globalAlpha = Math.min(1, p.life * 1.6);
      g.strokeStyle = p.col;
      g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 0.025, p.y - p.vy * 0.025); g.stroke();
    }
    g.restore();

    if (amiga) { this._drawAmigaArm(g); this.debris.draw(g, true); }
    if (this.projectile && this.projectile.t >= 0) {
      const p = this._shotAt(this.projectile);
      this._drawShot(g, this.projectile.ammo, p.x, p.y, p.r, p.u * 8);
    }
    g.restore();
    if (!amiga) {
      // The engine and your lord stand nearer than the castle, so they slide past as the camera moves in.
      g.save();
      this.cine.open(g, false, 2.1);
      this._drawEngine(g); this._drawCommander(g); this.debris.draw(g);
      g.restore();
    }
    if (this.flash > 0) { g.fillStyle = `rgba(255, 212, 150, ${this.flash * 0.35})`; g.fillRect(0, 0, W, H); }
    if (!amiga) vignette(g, 0.42);
    this.cine.close(g, amiga);
    this.view.end();
  }
}

// A hole knocked in the masonry. Stones come away a course at a time, so the edge is stepped, not smooth.
function makeBreach(x, y, r) {
  const rnd = (a, b) => a + Math.random() * (b - a);
  // A ragged hole: broken stones leave short straight bites, not a smooth circle.
  const edge = [], n = 26, ch = r * 0.2;
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2 + rnd(-0.07, 0.07), k = r * (i % 2 ? rnd(0.8, 0.98) : rnd(0.96, 1.14));
    edge.push([Math.cos(a) * k * 1.06, Math.sin(a) * k * 0.86]);
  }
  const stones = Array.from({ length: 26 }, () => {
    const u = rnd(-1, 1);
    return { x: u * r * 1.25, y: r * rnd(0.78, 1.12) + Math.abs(u) * r * 0.22, w: rnd(2.5, 7), h: rnd(2, 4.5), rot: rnd(-0.5, 0.5), c: rnd(0.62, 1.05) };
  }).sort((p, q) => p.y - q.y);
  const cracks = Array.from({ length: 6 }, () => {
    let a = rnd(0, Math.PI * 2), px = Math.cos(a) * r * 0.9, py = Math.sin(a) * r * 0.75;
    const pts = [[px, py]];
    for (let i = 0; i < 3; i++) { a += rnd(-0.6, 0.6); px += Math.cos(a) * r * 0.26; py += Math.sin(a) * r * 0.24; pts.push([px, py]); }
    return pts;
  });
  return { x, y, r, edge, cracks, stones, ch };
}

function drawBreach(g, b) {
  const path = (pts, dx = 0, dy = 0) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x + dx, y + dy) : g.moveTo(x + dx, y + dy))); };
  const r = b.r;
  g.save();
  g.translate(b.x, b.y);
  // soot and dust around the wound
  const soot = g.createRadialGradient(0, 0, r * 0.5, 0, 0, r * 1.7);
  soot.addColorStop(0, 'rgba(26, 22, 17, 0.5)'); soot.addColorStop(1, 'rgba(26, 22, 17, 0)');
  g.fillStyle = soot; g.fillRect(-r * 1.7, -r * 1.7, r * 3.4, r * 3.4);
  g.strokeStyle = 'rgba(24, 21, 17, 0.7)'; g.lineWidth = 1.1; g.lineJoin = 'round';
  for (const c of b.cracks) { path(c); g.stroke(); }
  // thickness of the wall, catching light on the lower right
  path(b.edge); g.closePath(); g.fillStyle = '#716956'; g.fill();
  g.save();
  g.clip();
  path(b.edge, -r * 0.13, -r * 0.1); g.closePath();
  const s = g.createLinearGradient(0, -r, 0, r);
  s.addColorStop(0, '#0b0a08'); s.addColorStop(0.65, '#1b1713'); s.addColorStop(1, '#3b352b');
  g.fillStyle = s; g.fill();
  g.strokeStyle = 'rgba(20, 17, 13, 0.55)'; g.lineWidth = 1;
  for (let y = -r * 0.875; y < r; y += b.ch) { g.beginPath(); g.moveTo(-r * 1.3, y); g.lineTo(r * 1.3, y); g.stroke(); }
  g.restore();
  path(b.edge); g.closePath(); g.strokeStyle = 'rgba(16, 13, 10, 0.75)'; g.lineWidth = 1.2; g.stroke();
  for (const q of b.stones) {
    g.save(); g.translate(q.x, q.y); g.rotate(q.rot);
    g.fillStyle = 'rgba(14, 12, 8, 0.55)'; g.fillRect(-q.w / 2 + 0.8, -q.h / 2 + 1.4, q.w, q.h);
    g.fillStyle = `rgb(${128 * q.c | 0}, ${120 * q.c | 0}, ${101 * q.c | 0})`; g.fillRect(-q.w / 2, -q.h / 2, q.w, q.h);
    g.fillStyle = 'rgba(232, 222, 192, 0.28)'; g.fillRect(-q.w / 2, -q.h / 2, q.w, 1);
    g.restore();
  }
  g.restore();
}
