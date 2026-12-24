// The camera for the action scenes: weight, slow motion and framing.
// None of it decides anything. A scene plays by the same rules with it or without it.
import { W, H, clamp, lerp } from './stage.js';

// People who ask their device for less motion get steady pictures at normal speed.
const calm = () => !!globalThis.window?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export class Cine {
  constructor() {
    this.calm = calm();
    this.t = 0;
    this.trauma = 0;
    this.x = W / 2; this.y = H / 2; this.zoom = 1;
    this.to = { x: W / 2, y: H / 2, zoom: 1, ease: 3 };
    this.punch = 0;
    this.slowLeft = 0; this.rate = 1;
    this.bars = 0; this.barsLeft = 0;
    this.pain = 0;
  }

  // power: 0.3 a knock, 0.6 a blow, 1 and over a disaster. The picture jumps in as well as shaking.
  jolt(power, punch = power * 0.05) {
    if (this.calm) return;
    this.trauma = Math.min(1.3, Math.max(this.trauma, power));
    this.punch = Math.max(this.punch, punch);
    if (power >= 0.55) try { globalThis.navigator?.vibrate?.(Math.round(power * 60)); } catch {}
  }

  // rate: how fast the scene runs. secs: for how long on the clock on your wall.
  slow(rate, secs, bars = false) {
    if (this.calm) return;
    this.rate = rate; this.slowLeft = secs;
    if (bars) this.barsLeft = Math.max(this.barsLeft, secs + 0.5);
  }

  look(x, y, zoom, ease = 3) { Object.assign(this.to, { x, y, zoom: this.calm ? 1 : zoom, ease }); }

  // Real seconds in, scene seconds out.
  time(dt) {
    this.t += dt;
    this.trauma = Math.max(0, this.trauma - dt * 1.7);
    this.punch *= Math.exp(-dt * 7);
    this.pain = Math.max(0, this.pain - dt * 1.6);
    this.barsLeft = Math.max(0, this.barsLeft - dt);
    this.bars += ((this.barsLeft > 0 ? 1 : 0) - this.bars) * Math.min(1, dt * 7);
    const k = Math.min(1, dt * this.to.ease);
    this.x += (this.to.x - this.x) * k; this.y += (this.to.y - this.y) * k; this.zoom += (this.to.zoom - this.zoom) * k;
    if (this.slowLeft <= 0) return dt;
    this.slowLeft -= dt;
    return dt * lerp(1, this.rate, clamp(this.slowLeft * 5, 0, 1)); // comes back up to speed, not with a jerk
  }

  shift(amount = 24) {
    const s = this.trauma * this.trauma * amount, t = this.t * 31;
    return { x: s * (Math.sin(t) + Math.sin(t * 1.73 + 1)) * 0.6, y: s * (Math.sin(t * 1.31 + 2) + Math.sin(t * 2.17)) * 0.5, tilt: s * Math.sin(t * 0.83) * 0.0006 };
  }

  // Aim the picture. depth above 1 is nearer than the painting, so it moves more. Never shows past the edge.
  open(g, pixel = false, depth = 1) {
    const s = this.shift(pixel ? 16 : 24), z = pixel ? 1 : 1 + (this.zoom + this.punch - 1) * depth;
    const hw = W / 2 / z, hh = H / 2 / z;
    const x = clamp(this.x, hw, W - hw), y = clamp(this.y, hh, H - hh);
    g.translate(W / 2 + s.x * depth, H / 2 + s.y * depth);
    if (!pixel) g.rotate(s.tilt);
    g.scale(z, z);
    g.translate(-x, -y);
  }

  // Where a point on the screen lies in the painting, shaking aside.
  at(p, pixel = false) {
    const z = pixel ? 1 : this.zoom + this.punch, hw = W / 2 / z, hh = H / 2 / z;
    return { x: clamp(this.x, hw, W - hw) + (p.x - W / 2) / z, y: clamp(this.y, hh, H - hh) + (p.y - H / 2) / z };
  }

  // Drawn last, over the whole frame.
  close(g, pixel = false) {
    if (this.pain > 0.01) redEdge(g, this.pain * 0.75);
    if (this.bars > 0.01 && !pixel) {
      const h = H * 0.085 * this.bars;
      g.fillStyle = '#050403';
      g.fillRect(0, -2, W, h + 2); g.fillRect(0, H - h, W, h + 2);
    }
  }
}

export function redEdge(g, a) {
  const v = g.createRadialGradient(W / 2, H / 2, H * 0.36, W / 2, H / 2, W * 0.6);
  v.addColorStop(0, 'rgba(120, 8, 4, 0)'); v.addColorStop(1, `rgba(130, 10, 5, ${clamp(a, 0, 0.9)})`);
  g.fillStyle = v; g.fillRect(0, 0, W, H);
}

// Bits that fly: sparks burn along their path, blood and dirt fall and stay on the ground.
export class Debris {
  // k: how big a man is here. A battle seen from the hill throws small sparks.
  constructor(k = 1) { this.k = k; this.bits = []; this.marks = []; this.lights = []; }

  _throw(b) {
    const k = this.k;
    b.vx *= k; b.vy *= k; b.g *= k; b.size *= Math.max(0.45, k);
    this.bits.push(b);
  }

  sparks(x, y, n = 20, col = '#ffdf78', speed = 1) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, v = (90 + Math.random() * 380) * speed;
      this._throw({ kind: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 120, g: 640, col, size: 1.4 + Math.random() * 1.6, life: 0.3 + Math.random() * 0.35, max: 0.6 });
    }
  }

  blood(x, y, dir, n, floor) {
    for (let i = 0; i < n; i++) {
      this._throw({ kind: 'blood', x, y: y + (Math.random() - 0.5) * 26 * this.k, vx: dir * (60 + Math.random() * 330) + (Math.random() - 0.5) * 90, vy: -60 - Math.random() * 230, g: 900, floor: floor + Math.random() * 26 * this.k, size: 1.5 + Math.random() * 3, life: 1.4, max: 1.4, col: ['#7d0f0a', '#96150d', '#5c0906'][i % 3] });
    }
  }

  dirt(x, y, n = 14, power = 1, cols = ['#4a3a22', '#5d4a2c', '#37301c']) {
    for (let i = 0; i < n; i++) {
      this._throw({ kind: 'dirt', x: x + (Math.random() - 0.5) * 34 * this.k, y, vx: (Math.random() - 0.5) * 360 * power, vy: -(120 + Math.random() * 360) * power, g: 900, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 16, size: 2.5 + Math.random() * 6 * power, life: 0.6 + Math.random() * 0.6, max: 1, col: cols[i % cols.length] });
    }
  }

  light(x, y, r, rgb = '255, 214, 140', life = 0.22) { this.lights.push({ x, y, r, rgb, life, max: life }); }

  step(dt) {
    for (const b of this.bits) {
      b.x += b.vx * dt; b.y += b.vy * dt; b.vy += b.g * dt; b.life -= dt; if (b.vr) b.rot += b.vr * dt;
      if (b.kind === 'blood' && b.vy > 0 && b.y >= b.floor) { b.life = 0; this.marks.push({ x: b.x, y: b.floor, r: b.size * (1.3 + Math.random() * 1.6), col: b.col }); }
    }
    this.bits = this.bits.filter(b => b.life > 0).slice(-260);
    this.marks = this.marks.slice(-70);
    for (const l of this.lights) l.life -= dt;
    this.lights = this.lights.filter(l => l.life > 0);
  }

  drawMarks(g) {
    for (const m of this.marks) { g.globalAlpha = 0.62; g.fillStyle = m.col; g.beginPath(); g.ellipse(m.x, m.y, m.r * 1.7, m.r * 0.55, 0, 0, 6.283); g.fill(); }
    g.globalAlpha = 1;
  }

  draw(g, pixel = false) {
    g.save();
    for (const b of this.bits) {
      if (b.kind === 'spark') continue;
      g.globalAlpha = Math.min(1, b.life * 3); g.fillStyle = b.col;
      if (b.kind === 'dirt') { g.save(); g.translate(b.x, b.y); g.rotate(b.rot); const s = pixel ? Math.max(4, b.size) : b.size; g.fillRect(-s / 2, -s / 2, s, s * 0.7); g.restore(); }
      else { g.strokeStyle = b.col; g.lineCap = 'round'; g.lineWidth = pixel ? 4 : b.size; g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(b.x - b.vx * 0.018, b.y - b.vy * 0.018); g.stroke(); }
    }
    g.globalCompositeOperation = 'lighter';
    for (const b of this.bits) {
      if (b.kind !== 'spark') continue;
      g.globalAlpha = clamp(b.life * 2.6, 0, 1); g.strokeStyle = b.col; g.lineWidth = pixel ? 5 : b.size;
      g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(b.x - b.vx * 0.03, b.y - b.vy * 0.03); g.stroke();
    }
    g.globalAlpha = 1;
    for (const l of this.lights) {
      const u = l.life / l.max;
      if (pixel) {
        // An Amiga had no soft light: a hard star that shrinks.
        const r = l.r * 0.16 * u;
        g.fillStyle = `rgb(${l.rgb})`;
        for (const [w, h] of [[r * 2, 8], [8, r * 2], [r, r * 0.5], [r * 0.5, r]]) g.fillRect(l.x - w / 2, l.y - h / 2, w, h);
        continue;
      }
      const s = g.createRadialGradient(l.x, l.y, 0, l.x, l.y, l.r);
      s.addColorStop(0, `rgba(${l.rgb}, ${0.85 * u})`); s.addColorStop(0.18, `rgba(${l.rgb}, ${0.34 * u})`); s.addColorStop(1, `rgba(${l.rgb}, 0)`);
      g.fillStyle = s; g.fillRect(l.x - l.r, l.y - l.r, l.r * 2, l.r * 2);
    }
    g.restore();
  }
}
