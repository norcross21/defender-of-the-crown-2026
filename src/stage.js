// Shared plumbing for the four action scenes.
// Every scene is drawn in a fixed 1280×720 space; SceneView maps that onto the real screen.
export const W = 1280;
export const H = 720;

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const ready = img => !!(img && (img.getContext || (img.complete && img.naturalWidth)));

export function loadImage(src) {
  const img = new Image();
  img.src = src;
  return img;
}

export class SceneView {
  // safeW: how much of the 1280 width must stay visible on a tall, narrow screen.
  constructor(canvas, safeW = W) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.safeW = safeW;
    this.scale = 1;
    this.offX = 0;
    this.pixel = false;
  }

  _fit() {
    const box = this.canvas.parentElement;
    if (!box || !box.clientWidth || !box.clientHeight) return;
    const s = Math.min(box.clientHeight / H, box.clientWidth / this.safeW);
    const cssW = Math.round(Math.min(box.clientWidth, W * s));
    const cssH = Math.round(H * s);
    // Capped so a 4K or 3x phone screen does not have to fill more pixels than the art has detail for.
    const dpr = Math.min(window.devicePixelRatio || 1, Math.max(1, 2560 / (W * s)), 2.5);
    const bw = Math.round(cssW * dpr), bh = Math.round(cssH * dpr);
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw; this.canvas.height = bh;
      this.canvas.style.width = `${cssW}px`; this.canvas.style.height = `${cssH}px`;
    }
    this.scale = s;
    this.dpr = dpr;
    this.offX = (W - cssW / s) / 2;
  }

  // Start a frame. In 1986 mode everything is drawn into a 320×200 buffer, like the original screen.
  begin(pixel = false) {
    this._fit();
    this.pixel = pixel;
    if (pixel) {
      if (!this.low) {
        this.low = document.createElement('canvas');
        this.low.width = 320; this.low.height = 200;
        this.lowCtx = this.low.getContext('2d');
      }
      this.lowCtx.setTransform(320 / W, 0, 0, 200 / H, 0, 0);
      this.lowCtx.imageSmoothingEnabled = false;
      return this.lowCtx;
    }
    const k = this.canvas.width / (W - this.offX * 2);
    this.ctx.setTransform(k, 0, 0, k, -this.offX * k, 0);
    this.ctx.imageSmoothingEnabled = true;
    this.ctx.imageSmoothingQuality = 'medium'; // 'high' looks the same and is four times slower to draw
    return this.ctx;
  }

  end() {
    if (!this.pixel) return;
    const k = this.canvas.width / (W - this.offX * 2);
    this.ctx.setTransform(k, 0, 0, k, -this.offX * k, 0);
    this.ctx.imageSmoothingEnabled = false;
    this.ctx.drawImage(this.low, 0, 0, W, H);
  }

  toScene(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: this.offX + (e.clientX - r.left) / this.scale, y: (e.clientY - r.top) / this.scale };
  }
}

// bleed: overdraw past the frame so camera shake never shows a black edge.
export function drawBackdrop(g, img, fallback, bleed = 0) {
  if (ready(img)) g.drawImage(img, -bleed, -bleed * H / W, W + bleed * 2, H + bleed * 2 * H / W);
  else { g.fillStyle = fallback; g.fillRect(0, 0, W, H); }
}

// ---- 1986 colours: 32 at a time, each channel in 16 steps, blended by dithering.
const amigaStep = v => Math.round(clamp(v, 0, 255) / 17) * 17;
// The colours of the original siege plate, and a set of the same kind for open country.
export const SIEGE_INKS = [[102, 119, 68], [119, 102, 85], [68, 51, 34], [153, 136, 119], [102, 85, 68], [68, 153, 187], [238, 221, 204], [68, 85, 34], [170, 153, 136], [51, 34, 17], [204, 187, 170], [68, 68, 68], [136, 153, 102], [204, 136, 102], [153, 102, 68], [0, 0, 0], [34, 17, 0], [102, 68, 17], [68, 102, 136], [136, 85, 34], [34, 68, 102], [34, 51, 68], [68, 85, 85], [68, 85, 102], [68, 68, 85], [221, 204, 0]];
export const FIELD_INKS = [[0, 0, 0], [34, 17, 0], [51, 34, 17], [68, 51, 34], [102, 85, 68], [153, 136, 119], [204, 187, 170], [238, 221, 204], [34, 51, 68], [68, 85, 102], [102, 119, 136], [136, 153, 170], [187, 204, 221], [255, 238, 187], [238, 204, 119], [34, 51, 17], [68, 85, 34], [102, 119, 68], [136, 153, 68], [170, 170, 102], [102, 68, 17], [136, 85, 34], [153, 102, 68], [204, 136, 102], [119, 119, 119], [68, 68, 68]];
// The night courtyard: stone greys, torch flame, leather and skin.
export const COURT_INKS = [[0, 0, 0], [17, 17, 17], [34, 34, 34], [51, 51, 51], [68, 68, 68], [85, 85, 85], [102, 102, 102], [153, 153, 153], [204, 204, 204], [0, 34, 85], [0, 34, 102], [51, 17, 0], [85, 34, 17], [102, 51, 34], [136, 68, 51], [153, 85, 68], [153, 102, 85], [204, 119, 85], [238, 187, 153], [238, 17, 0], [136, 17, 0], [238, 85, 0], [238, 153, 51], [255, 221, 68], [255, 255, 187], [68, 68, 34]];
// The tournament field at Ashby.
export const LISTS_INKS = [[68, 187, 255], [136, 170, 102], [102, 119, 68], [136, 221, 255], [255, 255, 255], [170, 153, 136], [204, 187, 170], [68, 85, 0], [221, 204, 187], [51, 34, 17], [153, 102, 68], [221, 153, 102], [102, 85, 68], [136, 187, 204], [255, 187, 136], [136, 119, 102], [0, 136, 221], [187, 119, 0], [255, 255, 0], [51, 85, 153], [238, 68, 34], [221, 204, 0], [187, 34, 34], [17, 0, 0], [255, 102, 51], [255, 153, 102], [0, 0, 0], [68, 68, 68], [119, 119, 119]];
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

export class AmigaInks {
  // cloth: the two lords' colours, each kept in a light, a middle and a dark shade.
  constructor(inks, cloth, vivid = 1) {
    const shades = cloth.flatMap(hex => [1.45, 1, 0.55].map(k => hexRgb(hex).map(v => amigaStep(v * k))));
    this.inks = [...inks, ...shades];
    this.vivid = vivid;
    this.exact = new Set(this.inks.map(([r, g, b]) => r << 16 | g << 8 | b));
    this.nearest = new Uint8Array(32768).fill(255);
  }

  _find(key) {
    const r = (key >> 10) * 8.226, g = (key >> 5 & 31) * 8.226, b = (key & 31) * 8.226;
    let best = 0, near = Infinity;
    this.inks.forEach(([ir, ig, ib], i) => {
      const d = (r - ir) ** 2 * 0.3 + (g - ig) ** 2 * 0.59 + (b - ib) ** 2 * 0.22;
      if (d < near) { near = d; best = i; }
    });
    return this.nearest[key] = best;
  }

  // Repaint a 320×200 frame in these colours. Pixels already in one of them are left alone.
  apply(ctx) {
    const data = ctx.getImageData(0, 0, 320, 200), d = data.data, v = this.vivid;
    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      let r = d[i], g = d[i + 1], b = d[i + 2];
      if (this.exact.has(r << 16 | g << 8 | b)) continue;
      r *= 1.18; g *= 1.18; b *= 1.18; // the oils are darker than an Amiga palette ever was
      const l = r * 0.3 + g * 0.59 + b * 0.11, dot = (BAYER[(p / 320 & 3) * 4 + (p % 320 & 3)] - 7.5) * 2.4 + (l - 110) * (v - 1) * 0.5;
      r = clamp(l + (r - l) * v + dot, 0, 255); g = clamp(l + (g - l) * v + dot, 0, 255); b = clamp(l + (b - l) * v + dot, 0, 255);
      const key = (r >> 3) << 10 | (g >> 3) << 5 | b >> 3;
      const n = this.nearest[key] === 255 ? this._find(key) : this.nearest[key], ink = this.inks[n];
      d[i] = ink[0]; d[i + 1] = ink[1]; d[i + 2] = ink[2];
    }
    ctx.putImageData(data, 0, 0);
  }
}

// A round gradient squashed flat, so the edge fades out in every direction.
export function softShadow(g, x, y, rx, ry, alpha = 0.6, rgb = '10, 9, 6') {
  g.save();
  g.translate(x, y);
  g.scale(1, ry / rx);
  const s = g.createRadialGradient(0, 0, 0, 0, 0, rx);
  s.addColorStop(0, `rgba(${rgb}, ${alpha})`);
  s.addColorStop(0.45, `rgba(${rgb}, ${alpha * 0.66})`);
  s.addColorStop(1, `rgba(${rgb}, 0)`);
  g.fillStyle = s;
  g.beginPath(); g.arc(0, 0, rx, 0, Math.PI * 2); g.fill();
  g.restore();
}

export function puff(g, x, y, r, rgb, alpha) {
  if (alpha <= 0 || r <= 0) return;
  const s = g.createRadialGradient(x, y, 0, x, y, r);
  s.addColorStop(0, `rgba(${rgb}, ${alpha})`);
  s.addColorStop(0.5, `rgba(${rgb}, ${alpha * 0.55})`);
  s.addColorStop(1, `rgba(${rgb}, 0)`);
  g.fillStyle = s;
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
}

export function vignette(g, strength = 0.5) {
  const v = g.createRadialGradient(W / 2, H / 2, W * 0.3, W / 2, H / 2, W * 0.66);
  v.addColorStop(0, 'rgba(6, 5, 4, 0)');
  v.addColorStop(1, `rgba(6, 5, 4, ${strength})`);
  g.fillStyle = v;
  g.fillRect(0, 0, W, H);
}

export const hexRgb = hex => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

// The painted cavalry and foot wear blue. Re-dye that cloth in a lord's own colour, keeping the brushwork.
const dyed = new Map();
export function dyeCloth(img, hex) {
  if (!img.complete || !img.naturalWidth) return null;
  const key = `${img.src}|${hex}`;
  if (dyed.has(key)) return dyed.get(key);
  const cv = document.createElement('canvas');
  cv.width = img.naturalWidth; cv.height = img.naturalHeight;
  const c = cv.getContext('2d');
  c.drawImage(img, 0, 0);
  const data = c.getImageData(0, 0, cv.width, cv.height), d = data.data;
  const [tr, tg, tb] = hexRgb(hex);
  const tl = Math.max(30, tr * 0.3 + tg * 0.59 + tb * 0.11);
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const r = d[i], gr = d[i + 1], b = d[i + 2];
    const mx = Math.max(r, gr, b), mn = Math.min(r, gr, b);
    const sat = mx ? (mx - mn) / mx : 0;
    if (b < mx || b - r < 18) continue;
    const mix = clamp((sat - 0.2) / 0.16, 0, 1);
    if (!mix) continue;
    const l = r * 0.3 + gr * 0.59 + b * 0.11, k = Math.min(1.35, (l + 10) / tl * 0.84), grey = l * 0.1; // a little grey keeps it wool, not paint
    d[i] = lerp(r, Math.min(255, tr * k * 0.9 + grey), mix);
    d[i + 1] = lerp(gr, Math.min(255, tg * k * 0.9 + grey), mix);
    d[i + 2] = lerp(b, Math.min(255, tb * k * 0.9 + grey), mix);
  }
  c.putImageData(data, 0, 0);
  dyed.set(key, cv);
  return cv;
}

export const heroKey = lord => (lord?.portrait || 'hero_wilfred.jpg').replace(/^hero_|\.jpg$/g, '');
export const imgW = i => i.naturalWidth || i.width;
export const imgH = i => i.naturalHeight || i.height;
