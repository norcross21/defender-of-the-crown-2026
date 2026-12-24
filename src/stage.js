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
    this.ctx.imageSmoothingQuality = 'high';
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
  const c = cv.getContext('2d', { willReadFrequently: true });
  c.drawImage(img, 0, 0);
  const data = c.getImageData(0, 0, cv.width, cv.height), d = data.data;
  const [tr, tg, tb] = hexRgb(hex);
  const tl = Math.max(30, tr * 0.3 + tg * 0.59 + tb * 0.11);
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const r = d[i], gr = d[i + 1], b = d[i + 2];
    const mx = Math.max(r, gr, b), mn = Math.min(r, gr, b);
    const sat = mx ? (mx - mn) / mx : 0;
    if (b < mx || b - r < 12) continue;
    const mix = clamp((sat - 0.16) / 0.16, 0, 1);
    if (!mix) continue;
    const k = Math.min(1.5, (r * 0.3 + gr * 0.59 + b * 0.11 + 14) / tl);
    d[i] = lerp(r, Math.min(255, tr * k), mix);
    d[i + 1] = lerp(gr, Math.min(255, tg * k), mix);
    d[i + 2] = lerp(b, Math.min(255, tb * k), mix);
  }
  c.putImageData(data, 0, 0);
  dyed.set(key, cv);
  return cv;
}

export const heroKey = lord => (lord?.portrait || 'hero_wilfred.jpg').replace(/^hero_|\.jpg$/g, '');
export const imgW = i => i.naturalWidth || i.width;
export const imgH = i => i.naturalHeight || i.height;
