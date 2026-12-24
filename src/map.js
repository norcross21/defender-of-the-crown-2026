import { AMIGA } from './data/amiga.js';
import { getPlayer, getTotalArmy } from './state.js';
import { hexRgb, clamp, softShadow, ready, loadImage } from './stage.js';

// Map of England drawn from the shire outlines in the 1986 disks (240×200 cells).
// The outlines are smoothed once into anti-aliased masks; after that each frame only stacks a few images.
const GW = AMIGA.mapCrop.w, GH = AMIGA.mapCrop.h;
const SEA = 254, EDGE = 255, SHERWOOD = 253;
const R = 5;                 // mask pixels per cell
const TALL = 1.14;           // Amiga pixels were taller than wide
const NORTH = 17;            // cells of faded Scotland above the original top edge
const FOREST = [141, 47];    // centre of Sherwood

function decodeGrid() {
  const bin = atob(AMIGA.mapRleB64), out = new Uint8Array(GW * GH);
  for (let i = 0, p = 0; i < bin.length; i += 2) {
    out.fill(bin.charCodeAt(i), p, p += bin.charCodeAt(i + 1));
  }
  return out;
}

// Replace border pixels with the nearest shire (or sea), leaving whole regions that touch.
function solidGrid(raw) {
  let g = new Uint8Array(raw);
  for (let i = 0; i < g.length; i++) if (g[i] === SHERWOOD) g[i] = 4;
  for (let pass = 0; pass < 6; pass++) {
    const src = new Uint8Array(g);
    for (let y = 0; y < GH; y++) {
      for (let x = 0; x < GW; x++) {
        const i = y * GW + x;
        if (src[i] !== EDGE) continue;
        const near = [x > 0 ? src[i - 1] : SEA, x < GW - 1 ? src[i + 1] : SEA, y > 0 ? src[i - GW] : SEA, y < GH - 1 ? src[i + GW] : SEA];
        const land = near.find(v => v < 18);
        if (land !== undefined && pass < 3) g[i] = land;
        else if (near.includes(SEA) && (pass >= 1 || land === undefined)) g[i] = SEA;
      }
    }
  }
  for (let i = 0; i < g.length; i++) if (g[i] >= 18) g[i] = SEA;
  // Drop specks: the original has scroll marks floating in the sea.
  const seen = new Uint8Array(g.length);
  for (let i = 0; i < g.length; i++) {
    if (seen[i] || g[i] === SEA) continue;
    const blob = [i]; seen[i] = 1;
    for (let q = 0; q < blob.length; q++) {
      const c = blob[q], x = c % GW;
      for (const n of [x > 0 ? c - 1 : -1, x < GW - 1 ? c + 1 : -1, c - GW, c + GW]) {
        if (n >= 0 && n < g.length && !seen[n] && g[n] !== SEA) { seen[n] = 1; blob.push(n); }
      }
    }
    if (blob.length < 60) for (const c of blob) g[c] = SEA;
  }
  return g;
}

function blur(src, w, h, sigma) {
  const rad = Math.ceil(sigma * 2.5), k = [];
  for (let i = -rad; i <= rad; i++) k.push(Math.exp(-i * i / (2 * sigma * sigma)));
  const sum = k.reduce((a, b) => a + b), tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 0;
    for (let i = -rad; i <= rad; i++) v += src[y * w + clamp(x + i, 0, w - 1)] * k[i + rad];
    tmp[y * w + x] = v / sum;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 0;
    for (let i = -rad; i <= rad; i++) v += tmp[clamp(y + i, 0, h - 1) * w + x] * k[i + rad];
    out[y * w + x] = v / sum;
  }
  return out;
}

const makeCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

// Keep each shire's mask only as large as the shire.
function crop(a, w, h) {
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (a[y * w + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1, cv = makeCanvas(cw, ch), c = cv.getContext('2d'), im = c.createImageData(cw, ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const o = (y * cw + x) * 4;
    im.data[o] = im.data[o + 1] = im.data[o + 2] = 255;
    im.data[o + 3] = a[(y + y0) * w + x + x0];
  }
  c.putImageData(im, 0, 0);
  return { cv, x: x0, y: y0 };
}

let baked = null;
function bake() {
  if (baked) return baked;
  const raw = decodeGrid(), solid = solidGrid(raw);
  const gh = GH + NORTH, w = GW * R, h = gh * R;
  // Region 18 is the land north of the border, grown upwards from the cut edge of the original map.
  const topRow = 13, field = [];
  for (let id = 0; id <= 18; id++) {
    const f = new Float32Array(GW * gh);
    for (let y = 0; y < gh; y++) for (let x = 0; x < GW; x++) {
      const gy = y - NORTH;
      if (id < 18) f[y * GW + x] = gy >= topRow && solid[gy * GW + x] === id ? 1 : 0;
      else if (gy < topRow) {
        const up = topRow - gy, sx = Math.round(x + Math.sin(up * 0.33) * up * 0.22 - up * 0.1);
        const v = solid[topRow * GW + clamp(sx + (x < 100 ? up * 0.35 | 0 : -(up * 0.3 | 0)), 0, GW - 1)];
        f[y * GW + x] = v < 18 ? 1 : 0;
      }
    }
    field.push(blur(f, GW, gh, 1.05));
  }

  const alpha = field.map(() => new Uint8ClampedArray(w * h));
  const ink = makeCanvas(w, h), inkCtx = ink.getContext('2d'), inkImg = inkCtx.createImageData(w, h);
  const land = makeCanvas(w, h), landCtx = land.getContext('2d'), landImg = landCtx.createImageData(w, h);

  // Bilinear lookup of the blurred regions; the strongest wins, and the margin gives a soft edge.
  const active = new Array(GW * gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < GW; x++) {
    const x1 = Math.min(GW - 1, x + 1), y1 = Math.min(gh - 1, y + 1), list = [];
    for (let id = 0; id <= 18; id++) {
      const f = field[id];
      if (f[y * GW + x] + f[y * GW + x1] + f[y1 * GW + x] + f[y1 * GW + x1] > 0.002) list.push(id);
    }
    active[y * GW + x] = list;
  }
  for (let py = 0; py < h; py++) {
    const fy = clamp((py + 0.5) / R - 0.5, 0, gh - 1), y0 = Math.floor(fy), ty = fy - y0, y1 = Math.min(gh - 1, y0 + 1);
    for (let px = 0; px < w; px++) {
      const fx = clamp((px + 0.5) / R - 0.5, 0, GW - 1), x0 = Math.floor(fx), tx = fx - x0, x1 = Math.min(GW - 1, x0 + 1);
      const list = active[y0 * GW + x0];
      if (!list.length) continue;
      let sum = 0, best = 0, second = 0, bi = -1, si = -1;
      for (const id of list) {
        const f = field[id];
        const v = (f[y0 * GW + x0] * (1 - tx) + f[y0 * GW + x1] * tx) * (1 - ty) + (f[y1 * GW + x0] * (1 - tx) + f[y1 * GW + x1] * tx) * ty;
        sum += v;
        if (v > best) { second = best; si = bi; best = v; bi = id; } else if (v > second) { second = v; si = id; }
      }
      const o = (py * w + px) * 4;
      const cover = clamp((sum - 0.5) * 7 + 0.5, 0, 1);
      if (cover <= 0) continue;
      const fade = py < NORTH * R + topRow * R ? Math.pow(clamp(py / ((NORTH + topRow) * R * 0.95), 0, 1), 1.5) : 1;
      landImg.data[o + 3] = 255 * cover * fade;
      const mine = clamp((best - second) * 7 + 0.5, 0, 1);
      // Hand-tinted look: colour is stronger near a shire's own border.
      const rim = clamp(1 - Math.min(best - second, (sum - 0.5) * 1.9) * 1.1, 0, 1);
      const paint = (id, a) => { alpha[id][o >> 2] = Math.max(alpha[id][o >> 2], a * 255); };
      paint(bi, cover * mine * (0.62 + rim * 0.38));
      if (mine < 1 && si >= 0) paint(si, cover * (1 - mine));
      const coast = clamp(1 - Math.abs(sum - 0.52) * 5.2, 0, 1);
      const line = si >= 0 && sum > 0.7 ? clamp(1 - (best - second) * 7.5, 0, 1) : 0;
      const a = Math.max(coast * 0.95, line * (bi === 18 || si === 18 ? 0.55 : 0.72)) * fade;
      if (a > 0) { inkImg.data[o] = 58; inkImg.data[o + 1] = 36; inkImg.data[o + 2] = 18; inkImg.data[o + 3] = 255 * a; }
    }
  }
  const shires = AMIGA.territories.map((_, id) => crop(alpha[id], w, h));
  inkCtx.putImageData(inkImg, 0, 0);
  landCtx.putImageData(landImg, 0, 0);
  baked = { raw, solid, w, h, gh, shires, ink, land };
  return baked;
}

function tinted(mask, rgb) {
  const cv = makeCanvas(mask.width, mask.height), c = cv.getContext('2d');
  c.drawImage(mask, 0, 0);
  c.globalCompositeOperation = 'source-in';
  c.fillStyle = `rgb(${rgb.join(',')})`;
  c.fillRect(0, 0, cv.width, cv.height);
  return cv;
}

export class EnglandMap {
  constructor(canvas, onSelect, onHover) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onSelect = onSelect;
    this.onHover = onHover;
    this.hovered = -1;
    this.highlights = new Set();
    this.t = 0;
    this.b = bake();
    this.castle = loadImage('/art/hd/sprites/map_castle.png');
    this._bindInput();
  }

  _fit() {
    const box = this.canvas.parentElement;
    if (!box || !box.clientWidth || !box.clientHeight) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const cw = box.clientWidth, ch = box.clientHeight;
    const bw = Math.round(cw * dpr), bh = Math.round(ch * dpr);
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw; this.canvas.height = bh;
      this.canvas.style.width = `${cw}px`; this.canvas.style.height = `${ch}px`;
      this.paper = null;
    }
    this.cw = cw; this.ch = ch; this.dpr = dpr;
    // Land spans about x 18–226, y −4–187 cells; keep that in view with a margin of sea.
    const pad = Math.max(10, Math.min(cw, ch) * 0.03);
    const s = Math.min((cw - pad * 2) / 212, (ch - pad * 2) / (194 * TALL));
    this.s = s;
    this.ox = (cw - 212 * s) / 2 - 16 * s;
    this.oy = (ch - 194 * s * TALL) / 2 + 5 * s * TALL;
  }

  _xy([x, y]) { return [this.ox + (x + 0.5) * this.s, this.oy + (y + 0.5) * this.s * TALL]; }

  _hit(e) {
    const r = this.canvas.getBoundingClientRect();
    const gx = (e.clientX - r.left - this.ox) / this.s, gy = (e.clientY - r.top - this.oy) / (this.s * TALL);
    const ix = Math.floor(gx), iy = Math.floor(gy);
    if (ix >= 0 && ix < GW && iy >= 0 && iy < GH && this.b.solid[iy * GW + ix] < 18) return this.b.solid[iy * GW + ix];
    let best = -1, bd = 9;
    for (const t of AMIGA.territories) {
      for (const c of [t.center, t.castlePos]) {
        const d = Math.hypot(c[0] - gx, c[1] - gy);
        if (d < bd) { bd = d; best = t.id; }
      }
    }
    return best;
  }

  _bindInput() {
    const hover = id => {
      if (id === this.hovered) return;
      this.hovered = id;
      this.canvas.style.cursor = id >= 0 ? 'pointer' : 'default';
      this.onHover?.(id);
    };
    this.canvas.addEventListener('pointermove', e => { if (e.pointerType !== 'touch') hover(this._hit(e)); });
    this.canvas.addEventListener('pointerleave', () => hover(-1));
    // The arrow keys step from shire to shire and Enter chooses one.
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('role', 'application');
    this.canvas.setAttribute('aria-label', 'Map of England. Arrow keys move between shires, Enter chooses one.');
    this.canvas.addEventListener('blur', () => hover(-1));
    this.canvas.addEventListener('keydown', e => {
      const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.code];
      if (!way && e.code !== 'Enter' && e.code !== 'Space') return;
      e.preventDefault();
      if (!way) { if (this.hovered >= 0) this.onSelect?.(this.hovered); return; }
      const from = AMIGA.territories[this.hovered >= 0 ? this.hovered : this.at ?? 0];
      let best = this.hovered >= 0 ? -1 : from.id, bd = Infinity;
      if (best < 0) for (const t of AMIGA.territories) {
        const dx = t.center[0] - from.center[0], dy = (t.center[1] - from.center[1]) * TALL;
        const along = dx * way[0] + dy * way[1], off = Math.abs(dx * way[1]) + Math.abs(dy * way[0]);
        if (along > 2 && off < along * 2.5 && along + off * 1.6 < bd) { bd = along + off * 1.6; best = t.id; }
      }
      if (best >= 0) hover(best);
    });
    this.canvas.addEventListener('click', e => { const id = this._hit(e); if (id >= 0) this.onSelect?.(id); });
  }

  setHighlights(ids = []) { this.highlights = new Set(ids); }

  // Sea, compass and frame; redrawn only when the pane changes size.
  _makePaper(state) {
    const { cw, ch, dpr } = this, amiga = state.artMode === 'amiga';
    const cv = makeCanvas(this.canvas.width, this.canvas.height), g = cv.getContext('2d');
    g.scale(dpr, dpr);
    if (amiga) {
      g.fillStyle = '#d4b37f'; g.fillRect(0, 0, cw, ch);
      return cv;
    }
    const bg = g.createRadialGradient(cw * 0.5, ch * 0.48, 0, cw * 0.5, ch * 0.5, Math.hypot(cw, ch) * 0.56);
    bg.addColorStop(0, '#d9c69a'); bg.addColorStop(0.6, '#c7ae7c'); bg.addColorStop(1, '#8d6f45');
    g.fillStyle = bg; g.fillRect(0, 0, cw, ch);
    // paper mottling
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 160; i++) {
      const x = rnd() * cw, y = rnd() * ch, r = 20 + rnd() * 110, s = g.createRadialGradient(x, y, 0, x, y, r);
      const dark = rnd() < 0.5;
      s.addColorStop(0, dark ? 'rgba(92, 62, 28, 0.05)' : 'rgba(255, 240, 204, 0.07)'); s.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = s; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    const u = this.s;
    const [rx, ry] = this._xy([33, 52]);
    g.strokeStyle = 'rgba(72, 49, 24, 0.10)'; g.lineWidth = 1;
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2;
      g.beginPath(); g.moveTo(rx, ry); g.lineTo(rx + Math.cos(a) * 3000, ry + Math.sin(a) * 3000); g.stroke();
    }
    // Shoreline rings, the way engravers drew the sea
    g.save();
    for (const [grow, a] of [[7, 0.10], [4.6, 0.13], [2.4, 0.17]]) {
      g.globalAlpha = a;
      const ring = tinted(this.b.land, [66, 84, 84]);
      for (let i = 0; i < 12; i++) {
        const an = i / 12 * Math.PI * 2;
        g.globalAlpha = a / 4;
        g.drawImage(ring, ...this._maskBox(Math.cos(an) * grow * u * 0.55, Math.sin(an) * grow * u * 0.55));
      }
    }
    g.restore();

    g.save(); // compass
    g.translate(rx, ry); g.scale(u / 3.4, u / 3.4);
    g.strokeStyle = 'rgba(78, 52, 24, 0.55)'; g.lineWidth = 1.4;
    for (const r of [34, 29]) { g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke(); }
    for (let i = 0; i < 8; i++) {
      const len = i % 2 ? 22 : 38;
      g.save(); g.rotate(i * Math.PI / 4);
      for (const [side, col] of [[-1, i === 0 ? '#8f251b' : '#5c3b1a'], [1, i === 0 ? '#c2523f' : '#b08a55']]) {
        g.fillStyle = col; g.beginPath(); g.moveTo(0, -len); g.lineTo(side * 5.5, -7); g.lineTo(0, 0); g.closePath(); g.fill();
      }
      g.restore();
    }
    g.fillStyle = '#4b2f14'; g.font = 'bold 13px Georgia, serif'; g.textAlign = 'center'; g.fillText('N', 0, -43);
    g.restore();

    g.fillStyle = 'rgba(66, 44, 20, 0.5)'; g.textAlign = 'center';
    g.font = `italic ${clamp(u * 4.6, 9, 19)}px Georgia, serif`;
    const label = (txt, cell, rot = 0) => { const [x, y] = this._xy(cell); g.save(); g.translate(x, y); g.rotate(rot); g.fillText(txt, 0, 0); g.restore(); };
    label('Irish Sea', [52, 42], -0.15);
    label('North Sea', [205, 52], 0.12);
    label('English Channel', [146, 180], -0.05);
    g.strokeStyle = 'rgba(84, 52, 22, 0.6)';
    g.lineWidth = 3; g.strokeRect(6, 6, cw - 12, ch - 12);
    g.lineWidth = 1; g.strokeRect(11.5, 11.5, cw - 23, ch - 23);
    return cv;
  }

  _maskBox(dx = 0, dy = 0) {
    return [this.ox + dx, this.oy - NORTH * this.s * TALL + dy, GW * this.s, this.b.gh * this.s * TALL];
  }

  // Everything that only changes when a shire changes hands.
  _makeLand(state) {
    const { w, h } = this.b, cv = makeCanvas(w, h), g = cv.getContext('2d');
    g.drawImage(tinted(this.b.land, [226, 206, 160]), 0, 0);
    g.globalCompositeOperation = 'source-atop';
    // gentle relief
    let seed = 11;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 240; i++) {
      const x = rnd() * w, y = rnd() * h, r = 14 + rnd() * 60, s = g.createRadialGradient(x, y, 0, x, y, r);
      s.addColorStop(0, rnd() < 0.5 ? 'rgba(96, 74, 34, 0.09)' : 'rgba(255, 246, 214, 0.12)'); s.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = s; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (const t of state.territories) {
      if (t.owner === null) continue;
      g.globalAlpha = 0.84;
      g.globalCompositeOperation = 'multiply';
      const m = this.b.shires[t.id];
      g.drawImage(tinted(m.cv, hexRgb(state.lords[t.owner].light)), m.x, m.y);
      g.globalAlpha = 0.5;
      g.globalCompositeOperation = 'source-atop';
      g.drawImage(tinted(m.cv, hexRgb(state.lords[t.owner].color)), m.x, m.y);
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    const cell = (x, y) => [(x + 0.5) * R, (y + NORTH + 0.5) * R];
    // hills: Wales, the Pennines, the south-west
    g.lineCap = 'round';
    for (const [x, y, k] of [[88, 72, 1.1], [96, 78, 0.9], [84, 84, 0.8], [82, 105, 1.1], [92, 110, 0.9], [60, 112, 0.8], [116, 24, 1.1], [122, 30, 0.9], [118, 38, 0.8], [94, 21, 0.8], [78, 160, 0.9], [70, 157, 0.7], [170, 159, 0.6]]) {
      const [cx, cy] = cell(x, y);
      g.fillStyle = 'rgba(120, 92, 50, 0.22)'; g.strokeStyle = 'rgba(70, 46, 20, 0.55)'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(cx - 17 * k, cy); g.quadraticCurveTo(cx - 5 * k, cy - 25 * k, cx + 1 * k, cy - 17 * k); g.quadraticCurveTo(cx + 9 * k, cy - 20 * k, cx + 17 * k, cy); g.fill(); g.stroke();
      g.beginPath(); g.moveTo(cx + 1 * k, cy - 17 * k); g.lineTo(cx + 4 * k, cy - 6 * k); g.moveTo(cx + 6 * k, cy - 15 * k); g.lineTo(cx + 9 * k, cy - 6 * k); g.stroke();
    }
    // Sherwood
    const trees = [];
    for (let i = 0; i < 46; i++) { const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()); trees.push([FOREST[0] + Math.cos(a) * r * 14, FOREST[1] + Math.sin(a) * r * 6.2]); }
    trees.sort((a, b) => a[1] - b[1]);
    for (const [x, y] of trees) {
      const [cx, cy] = cell(x, y), r = 7 + rnd() * 3;
      g.fillStyle = 'rgba(30, 34, 14, 0.35)'; g.beginPath(); g.ellipse(cx + 2, cy + 6, r, 3.5, 0, 0, 7); g.fill();
      g.fillStyle = '#4a3018'; g.fillRect(cx - 1, cy, 2.4, 7);
      g.fillStyle = ['#3d5a2a', '#466632', '#365226'][Math.floor(rnd() * 3)];
      g.beginPath(); g.arc(cx - r * 0.35, cy - 3, r * 0.75, 0, 7); g.arc(cx + r * 0.4, cy - 3, r * 0.7, 0, 7); g.arc(cx, cy - r * 0.75, r * 0.8, 0, 7); g.fill();
      g.fillStyle = 'rgba(176, 190, 104, 0.35)'; g.beginPath(); g.arc(cx - r * 0.3, cy - r * 0.9, r * 0.36, 0, 7); g.fill();
    }
    g.drawImage(this.b.ink, 0, 0);
    return cv;
  }

  // 1986 mode keeps the original blocky pixels.
  _makePixelLand(state) {
    const cv = makeCanvas(GW, GH), g = cv.getContext('2d'), im = g.createImageData(GW, GH);
    for (let i = 0; i < this.b.raw.length; i++) {
      let v = this.b.raw[i], c = null;
      if (this.b.solid[i] === SEA && v !== EDGE) continue;
      if (v === EDGE) { if (![i - 1, i + 1, i - GW, i + GW].some(n => this.b.solid[n] < 18)) continue; c = [24, 16, 12]; }
      else if (v === SHERWOOD) c = (i + (i / GW | 0)) % 3 ? [34, 85, 34] : [51, 119, 34];
      else if (v < 18) { const o = state.territories[v].owner; c = o === null ? [170, 136, 85] : hexRgb(state.lords[o].color); }
      if (c) im.data.set([...c, 255], i * 4);
    }
    g.putImageData(im, 0, 0);
    return cv;
  }

  _castle(g, x, y, k, flag, mine, lady) {
    g.save();
    g.translate(x, y); g.scale(k, k);
    softShadow(g, 2, 6, 21, 7, 0.55, '30, 18, 6');
    if (ready(this.castle)) g.drawImage(this.castle, -18, -28, 36, 36);
    const wave = Math.sin(this.t * 3.4 + x * 0.1) * 1.8;
    g.strokeStyle = '#3d2817'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(0, -24); g.lineTo(0, -41); g.stroke();
    g.fillStyle = flag; g.strokeStyle = mine ? '#ffe28a' : 'rgba(40, 24, 10, 0.8)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(0, -41); g.quadraticCurveTo(7, -42 + wave, 16, -38 + wave * 0.6); g.lineTo(0, -32); g.closePath(); g.fill(); g.stroke();
    if (lady) {
      g.fillStyle = '#c22f52'; g.strokeStyle = '#fff3d6'; g.lineWidth = 1.2;
      g.translate(-13, -30);
      g.beginPath(); g.moveTo(0, 6); g.bezierCurveTo(-11, -2, -5, -9, 0, -3.4); g.bezierCurveTo(5, -9, 11, -2, 0, 6); g.fill(); g.stroke();
    }
    g.restore();
  }

  render(state, dt = 0.016) {
    this.t += dt;
    this._fit();
    if (!this.cw) return;
    const g = this.ctx, amiga = state.artMode === 'amiga', pulse = 0.5 + 0.5 * Math.sin(this.t * 4);
    const art = `${amiga}`, sig = art + state.territories.map(t => t.owner).join();
    if (!this.paper || this.paperArt !== art) { this.paper = this._makePaper(state); this.paperArt = art; }
    if (this.sig !== sig) { this.land = amiga ? this._makePixelLand(state) : this._makeLand(state); this.sig = sig; }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.paper, 0, 0);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const box = this._maskBox();
    g.imageSmoothingEnabled = !amiga;
    if (amiga) g.drawImage(this.land, this.ox, this.oy, GW * this.s, GH * this.s * TALL);
    else {
      g.save();
      g.shadowColor = 'rgba(48, 30, 10, 0.5)'; g.shadowBlur = 12 * this.dpr; g.shadowOffsetX = 2 * this.dpr; g.shadowOffsetY = 4 * this.dpr;
      g.drawImage(this.land, ...box);
      g.restore();
    }
    g.imageSmoothingEnabled = true;
    const wash = (id, rgb, a) => {
      this.washes ||= new Map();
      const key = id + rgb, m = this.b.shires[id];
      if (!this.washes.has(key)) this.washes.set(key, tinted(m.cv, rgb.split(',')));
      const px = this.s / R, py = px * TALL;
      g.globalAlpha = a; g.drawImage(this.washes.get(key), box[0] + m.x * px, box[1] + m.y * py, m.cv.width * px, m.cv.height * py); g.globalAlpha = 1;
    };
    for (const id of this.highlights) wash(id, '255,226,130', 0.22 + pulse * 0.34);
    if (this.hovered >= 0) wash(this.hovered, '255,248,222', 0.34);
    else if (state.selectedTerritory >= 0 && !this.highlights.size) wash(state.selectedTerritory, '255,248,222', 0.2);

    const k = clamp(this.s / 3.2, 0.52, 1.5), font = clamp(this.s * 3.5, 9, 16);
    const items = state.territories.map(t => ({ t, p: this._xy(t.castle ? t.castlePos : t.center) })).sort((a, b) => a.p[1] - b.p[1]);
    for (const { t, p: [x, y] } of items) {
      if (!t.castle) continue;
      const lord = t.owner === null ? null : state.lords[t.owner];
      if (this.highlights.has(t.id)) {
        g.strokeStyle = `rgba(255, 236, 160, ${0.55 + pulse * 0.45})`; g.lineWidth = 2.5;
        g.beginPath(); g.ellipse(x, y - 8 * k, 27 * k + pulse * 3, 27 * k + pulse * 3, 0, 0, Math.PI * 2); g.stroke();
      }
      this._castle(g, x, y, k * (t.homeCastleOf !== null ? 1.12 : 0.94), lord ? lord.color : '#777', t.owner === state.heroId, lord && lord.captiveLady && lord.homeTerritory === t.id);
    }
    g.textAlign = 'center'; g.lineJoin = 'round';
    // On a small map neighbouring names can touch. Castles keep their place; the others step aside.
    g.font = `bold ${font}px Georgia, serif`;
    const names = [];
    for (const { t, p: [x, y] } of [...items].sort((a, b) => !!b.t.castle - !!a.t.castle)) {
      const n = { t, x, ly: t.castle ? y + 9 * k + font : y + font * 0.35, w: g.measureText(t.name)?.width || 0 };
      for (const o of names) {
        const dx = n.x - o.x, dy = n.ly - o.ly, overX = (n.w + o.w) / 2 + 5 - Math.abs(dx), overY = font * 1.05 - Math.abs(dy);
        if (overX <= 0 || overY <= 0) continue;
        if (overX < font * 1.6) n.x += overX * (dx < 0 ? -1 : 1); else n.ly += overY * (dy < 0 ? -1 : 1);
      }
      names.push(n);
    }
    for (const { t, x, ly } of names) {
      const focus = t.id === this.hovered || this.highlights.has(t.id);
      g.font = `${focus ? 'bold' : '600'} ${font}px Georgia, serif`;
      g.lineWidth = 3; g.strokeStyle = amiga ? 'rgba(16, 10, 6, 0.95)' : 'rgba(250, 236, 200, 0.82)';
      g.strokeText(t.name, x, ly);
      g.fillStyle = amiga ? '#ffeecc' : focus ? '#6d1b10' : '#2e1a0a';
      g.fillText(t.name, x, ly);
    }
    if (!amiga) {
      g.font = `italic ${font}px Georgia, serif`;
      const [sx, sy] = this._xy([FOREST[0], FOREST[1] + 10.5]);
      g.lineWidth = 3; g.strokeStyle = 'rgba(238, 232, 196, 0.8)'; g.strokeText('Sherwood', sx, sy);
      g.fillStyle = '#24401a'; g.fillText('Sherwood', sx, sy);
      g.fillStyle = 'rgba(66, 44, 20, 0.55)';
      const [nx, ny] = this._xy([126, 4]); g.fillText('Scotland', nx, ny);
    }

    const army = getPlayer(state).campaignArmy, men = getTotalArmy(army);
    if (men > 0) {
      const loc = state.territories[army.location], [x, y] = this._xy(loc.castle ? loc.castlePos : loc.center);
      this._armyToken(g, x + 30 * k, y - (loc.castle ? 6 : 20) * k, k, getPlayer(state).color, men);
    }
  }

  _armyToken(g, x, y, k, color, count) {
    g.save();
    g.translate(x, y + Math.sin(this.t * 3) * 1.5); g.scale(k, k);
    softShadow(g, 1, 15, 14, 5, 0.5, '30, 18, 6');
    g.fillStyle = color; g.strokeStyle = '#ffe285'; g.lineWidth = 2.2;
    g.beginPath(); g.moveTo(-12, -12); g.lineTo(12, -12); g.lineTo(12, 1); g.quadraticCurveTo(11, 11, 0, 16); g.quadraticCurveTo(-11, 11, -12, 1); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#fff8e3'; g.font = 'bold 12px system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText(count > 999 ? '999' : String(count), 0, 4);
    g.restore();
  }
}
