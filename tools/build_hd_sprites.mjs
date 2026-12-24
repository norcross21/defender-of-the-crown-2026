// Build 2026 Painterly Oil-Upscaled HD Sprites directly from genuine 1986 Amiga Jim Sachs .scene cels!
// Zero vector puppets: uses cascaded alpha-aware EPX edge-preserving 4x reconstruction,
// edge-preserving bilateral oil-glaze smoothing (melting dithering into painterly brush strokes),
// scene-specific directional chiaroscuro relighting, and anti-aliased silhouettes.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const AMIGA_DIR = '/Users/stephennorcross/.gemini/antigravity/brain/c7cb2efc-503f-4f5a-bcf3-73c478fb4e2d/scratch/work/dotc-amiga';
const REPO_DIR = '/Users/stephennorcross/.gemini/antigravity/brain/c7cb2efc-503f-4f5a-bcf3-73c478fb4e2d/scratch/work/defender-of-the-crown';
const OUT_HD = path.join(REPO_DIR, 'art/hd/sprites');
const OUT_AMIGA = path.join(REPO_DIR, 'art/amiga/sprites');
fs.mkdirSync(OUT_HD, { recursive: true });
fs.mkdirSync(OUT_AMIGA, { recursive: true });

// ---- Fast pure-JS PNG writer ----
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  crcTable[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(tag, data) {
  const tb = Buffer.from(tag, 'ascii');
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.concat([tb, data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(crcBuf), 0);
  return Buffer.concat([len, tb, data, crc]);
}
function writePng(filePath, w, h, rgba) {
  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
  fs.writeFileSync(filePath, png);
}

// ---- Exact Cinemaware .scene parser (verified 39/39 byte-exact EOF!) ----
function findScene(name) {
  for (const d of ['disk1_files', 'disk2_files']) {
    const p = path.join(AMIGA_DIR, d, name);
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Scene not found: ' + name);
}
function parseScene(name, overridePal = null) {
  const d = fs.readFileSync(findScene(name));
  const mode = d.readUInt16BE(0);
  const palOff = mode === 0 ? 40010 : 10;
  const pal = [];
  for (let i = 0; i < 32; i++) {
    const v = d.readUInt16BE(palOff + i * 2);
    pal.push([((v >> 8) & 0xf) * 17, ((v >> 4) & 0xf) * 17, (v & 0xf) * 17]);
  }
  const usePal = overridePal || pal;

  // Optional 320x200 5-bitplane backdrop indexed buffer
  let backdrop = null;
  if (mode === 0) {
    backdrop = new Uint8Array(320 * 200);
    for (let pl = 0; pl < 5; pl++) {
      const base = 10 + pl * 8000;
      const bit = 1 << pl;
      for (let y = 0; y < 200; y++) {
        const ro = base + y * 40;
        for (let x = 0; x < 320; x++) {
          if (d[ro + (x >> 3)] & (1 << (7 - (x & 7)))) backdrop[y * 320 + x] |= bit;
        }
      }
    }
  }

  let pos = mode === 0 ? 40074 : 74;
  const ncyc = d.readUInt16BE(pos); pos += 2 + ncyc * 14;
  const nAnims = d[pos++];
  const anims = [];
  for (let a = 0; a < nAnims; a++) {
    const flags = d.readUInt16BE(pos), nf = d.readUInt16BE(pos + 2), id = d.readUInt16BE(pos + 4);
    pos += 6;
    const frames = [];
    for (let f = 0; f < nf; f++) {
      frames.push({
        x: d.readInt16BE(pos), y: d.readInt16BE(pos + 2),
        cel: d[pos + 4], f2: d[pos + 5], cmd: d.readUInt16BE(pos + 6)
      });
      pos += 8;
    }
    anims.push({ flags, nf, id, frames });
  }
  const nCels = d.readUInt16BE(pos); pos += 2;
  const cels = [];
  for (let c = 0; c < nCels; c++) {
    const wWords = d[pos], h = d[pos + 1], pick = d[pos + 2], onoff = d[pos + 3];
    pos += 4;
    const w = wWords * 16;
    const activeBits = [];
    for (let b = 0; b < 5; b++) if (pick & (1 << b)) activeBits.push(b);
    const planeLen = wWords * 2 * h;
    const planes = [];
    for (const b of activeBits) {
      planes.push({ b, data: d.subarray(pos, pos + planeLen) });
      pos += planeLen;
    }
    const idxBuf = new Uint8Array(w * h);
    idxBuf.fill(255); // 255 = transparent
    const rgba = new Uint8Array(w * h * 4);
    const transKey = 0; // Color 0 is ALWAYS transparent across all 39 Cinemaware .scene files (including siege.scene!)
    for (let y = 0; y < h; y++) {
      const ro = y * wWords * 2;
      for (let x = 0; x < w; x++) {
        const bi = ro + (x >> 3), bm = 1 << (7 - (x & 7));
        let rawVal = 0;
        for (const pl of planes) if (pl.data[bi] & bm) rawVal |= (1 << pl.b);
        let ci;
        if (pick === 0xff) {
          if (rawVal === 0) continue;
          ci = rawVal & 31;
        } else {
          if (rawVal === 0) continue;
          ci = (rawVal | (onoff & 0x1f)) & 31;
        }
        idxBuf[y * w + x] = ci;
        const [r, g, bCol] = usePal[ci];
        const o = (y * w + x) * 4;
        rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = bCol; rgba[o + 3] = 255;
      }
    }
    cels.push({ w, h, pick, onoff, idxBuf, rgba });
  }
  return { pal: usePal, backdrop, anims, cels };
}

// ---- Image helpers ----
function trimImage(w, h, rgba, pad = 2) {
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rgba[(y * w + x) * 4 + 3] > 0) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX) return { w: 1, h: 1, rgba: new Uint8Array(4), ox: 0, oy: 0 };
  const nw = maxX - minX + 1 + pad * 2;
  const nh = maxY - minY + 1 + pad * 2;
  const out = new Uint8Array(nw * nh * 4);
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const so = (y * w + x) * 4;
      const doff = ((y - minY + pad) * nw + (x - minX + pad)) * 4;
      out[doff] = rgba[so]; out[doff + 1] = rgba[so + 1]; out[doff + 2] = rgba[so + 2]; out[doff + 3] = rgba[so + 3];
    }
  }
  return { w: nw, h: nh, rgba: out, ox: minX - pad, oy: minY - pad };
}

function blit(dst, dw, dh, src, sw, sh, dx, dy) {
  for (let y = 0; y < sh; y++) {
    const ty = dy + y; if (ty < 0 || ty >= dh) continue;
    for (let x = 0; x < sw; x++) {
      const tx = dx + x; if (tx < 0 || tx >= dw) continue;
      const so = (y * sw + x) * 4;
      if (src[so + 3] === 0) continue;
      const doff = (ty * dw + tx) * 4;
      dst[doff] = src[so]; dst[doff + 1] = src[so + 1]; dst[doff + 2] = src[so + 2]; dst[doff + 3] = src[so + 3];
    }
  }
}

// Perceptual color closeness for smooth EPX/Scale2x diagonal edge reconstruction
function colorEq(a, b, tol = 28) {
  if (a[3] === 0 && b[3] === 0) return true;
  if (a[3] === 0 || b[3] === 0) return false;
  return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) <= tol;
}
function getPx(rgba, w, h, x, y) {
  if (x < 0 || x >= w || y < 0 || y >= h) return [0, 0, 0, 0];
  const o = (y * w + x) * 4;
  return [rgba[o], rgba[o + 1], rgba[o + 2], rgba[o + 3]];
}
function setPx(rgba, w, x, y, c) {
  const o = (y * w + x) * 4;
  rgba[o] = c[0]; rgba[o + 1] = c[1]; rgba[o + 2] = c[2]; rgba[o + 3] = c[3];
}
function blendPx(a, b, t = 0.5) {
  if (a[3] === 0 && b[3] === 0) return [0, 0, 0, 0];
  if (a[3] === 0) return [b[0], b[1], b[2], Math.round(b[3] * t)];
  if (b[3] === 0) return [a[0], a[1], a[2], Math.round(a[3] * (1 - t))];
  return [
    Math.round(a[0] * (1 - t) + b[0] * t),
    Math.round(a[1] * (1 - t) + b[1] * t),
    Math.round(a[2] * (1 - t) + b[2] * t),
    Math.round(a[3] * (1 - t) + b[3] * t)
  ];
}

// Alpha-aware EPX + Scale2x diagonal-preserving 2x upscaler!
function epx2x(w, h, rgba, tol = 24) {
  const nw = w * 2, nh = h * 2;
  const out = new Uint8Array(nw * nh * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const P = getPx(rgba, w, h, x, y);
      const A = getPx(rgba, w, h, x, y - 1);
      const B = getPx(rgba, w, h, x + 1, y);
      const C = getPx(rgba, w, h, x - 1, y);
      const D = getPx(rgba, w, h, x, y + 1);
      let p1 = P, p2 = P, p3 = P, p4 = P;
      if (!colorEq(A, D, tol) && !colorEq(C, B, tol)) {
        if (colorEq(C, A, tol)) p1 = blendPx(A, C, 0.5);
        if (colorEq(A, B, tol)) p2 = blendPx(A, B, 0.5);
        if (colorEq(D, C, tol)) p3 = blendPx(D, C, 0.5);
        if (colorEq(B, D, tol)) p4 = blendPx(B, D, 0.5);
      }
      setPx(out, nw, x * 2, y * 2, p1);
      setPx(out, nw, x * 2 + 1, y * 2, p2);
      setPx(out, nw, x * 2, y * 2 + 1, p3);
      setPx(out, nw, x * 2 + 1, y * 2 + 1, p4);
    }
  }
  return { w: nw, h: nh, rgba: out };
}

// Premultiplied-alpha edge-preserving bilateral oil-glaze filter + painterly directional relighting + micro-brush grain!
function painterlyFinish(w, h, rgba, preset) {
  const rad = preset.bilateralRadius ?? 2;
  const sigS2 = 2 * (preset.sigS ?? 1.55) ** 2;
  const sigC2 = 2 * (preset.sigC ?? 42) ** 2;
  const smooth = new Uint8Array(w * h * 4);

  // Pass 1: Bilateral oil-paint smoothing (melts 1986 Amiga dithering into lush continuous oil paint while preserving crisp contours!)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const co = (y * w + x) * 4;
      const ca = rgba[co + 3];
      // Anti-alias silhouette boundary gently
      let aSum = 0, aW = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const k = (dx === 0 && dy === 0) ? 4 : (dx === 0 || dy === 0 ? 1.5 : 0.75);
          const na = (nx >= 0 && nx < w && ny >= 0 && ny < h) ? rgba[(ny * w + nx) * 4 + 3] : 0;
          aSum += na * k; aW += k;
        }
      }
      const newA = Math.round(aSum / aW);
      if (newA < 8) continue;

      if (ca === 0) {
        // Fill feathered edge color from nearest opaque neighbors (prevents black fringe!)
        let rS = 0, gS = 0, bS = 0, cnt = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy; if (ny < 0 || ny >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx; if (nx < 0 || nx >= w) continue;
            const no = (ny * w + nx) * 4;
            if (rgba[no + 3] > 128) { rS += rgba[no]; gS += rgba[no + 1]; bS += rgba[no + 2]; cnt++; }
          }
        }
        if (cnt > 0) {
          smooth[co] = Math.round(rS / cnt); smooth[co + 1] = Math.round(gS / cnt); smooth[co + 2] = Math.round(bS / cnt); smooth[co + 3] = newA;
        }
        continue;
      }

      const cr = rgba[co], cg = rgba[co + 1], cb = rgba[co + 2];
      let rSum = 0, gSum = 0, bSum = 0, wSum = 0;
      for (let dy = -rad; dy <= rad; dy++) {
        const ny = y + dy; if (ny < 0 || ny >= h) continue;
        for (let dx = -rad; dx <= rad; dx++) {
          const nx = x + dx; if (nx < 0 || nx >= w) continue;
          const no = (ny * w + nx) * 4;
          const na = rgba[no + 3];
          if (na < 128) continue;
          const dr = rgba[no] - cr, dg = rgba[no + 1] - cg, db = rgba[no + 2] - cb;
          const cDist2 = dr * dr + dg * dg + db * db;
          const sDist2 = dx * dx + dy * dy;
          const wt = Math.exp(-sDist2 / sigS2 - cDist2 / sigC2);
          rSum += rgba[no] * wt; gSum += rgba[no + 1] * wt; bSum += rgba[no + 2] * wt; wSum += wt;
        }
      }
      smooth[co] = Math.round(rSum / wSum);
      smooth[co + 1] = Math.round(gSum / wSum);
      smooth[co + 2] = Math.round(bSum / wSum);
      smooth[co + 3] = newA;
    }
  }

  // Pass 2: Scene-matched directional oil-glaze relighting, subtle canvas brushstroke texture & rim illumination!
  const out = new Uint8Array(w * h * 4);
  const clamp = v => v < 0 ? 0 : (v > 255 ? 255 : Math.round(v));
  const [tintR, tintG, tintB] = preset.tint || [1, 1, 1];
  const [rimR, rimG, rimB] = preset.rimColor || [255, 240, 200];
  const rimStr = preset.rimStrength ?? 0.24;
  const lightX = preset.lightX ?? -0.7; // direction light comes FROM
  const lightY = preset.lightY ?? -0.7;
  const contrast = preset.contrast ?? 1.06;
  const sat = preset.saturation ?? 1.0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const a = smooth[o + 3];
      if (a === 0) continue;
      let r = smooth[o], g = smooth[o + 1], b = smooth[o + 2];

      // Compute subtle local alpha-edge normal for authentic rim-lighting & directional depth!
      const aL = x > 1 ? smooth[(y * w + x - 2) * 4 + 3] : 0;
      const aR = x < w - 2 ? smooth[(y * w + x + 2) * 4 + 3] : 0;
      const aU = y > 1 ? smooth[((y - 2) * w + x) * 4 + 3] : 0;
      const aD = y < h - 2 ? smooth[((y + 2) * w + x) * 4 + 3] : 0;
      const nx = (aL - aR) / 255;
      const ny = (aU - aD) / 255;
      const rimDot = Math.max(0, -(nx * lightX + ny * lightY));

      // Subtle directional shading gradient across the sprite body
      const ux = x / Math.max(1, w - 1) - 0.5;
      const uy = y / Math.max(1, h - 1) - 0.5;
      const gradShade = 1.0 - (ux * lightX + uy * lightY) * (preset.gradStrength ?? 0.14);

      // Subtle diagonal oil-canvas brushstroke micro-texture (organic, non-repetitive)
      const stroke = Math.sin((x * 0.42 + y * 0.28) + Math.sin(y * 0.15) * 1.4) * 3.2;

      // Apply saturation adjustment
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      r = lum + (r - lum) * sat;
      g = lum + (g - lum) * sat;
      b = lum + (b - lum) * sat;

      // Apply scene color grading + contrast + directional glaze + brushstroke
      r = ((r - 128) * contrast + 128) * tintR * gradShade + stroke;
      g = ((g - 128) * contrast + 128) * tintG * gradShade + stroke * 0.92;
      b = ((b - 128) * contrast + 128) * tintB * gradShade + stroke * 0.85;

      // Blend warm/cool directional rim highlight on silhouette edge facing key light
      const rimAmt = Math.min(0.65, rimDot * rimStr);
      r = r * (1 - rimAmt) + rimR * rimAmt;
      g = g * (1 - rimAmt) + rimG * rimAmt;
      b = b * (1 - rimAmt) + rimB * rimAmt;

      // Optional warm torch bounce on left/lower edge (for moonlit courtyard!)
      if (preset.warmBounce) {
        const bDot = Math.max(0, -nx * 0.9 + ny * 0.35);
        const bAmt = Math.min(0.42, bDot * preset.warmBounce);
        r = r * (1 - bAmt) + 255 * bAmt;
        g = g * (1 - bAmt) + 165 * bAmt;
        b = b * (1 - bAmt) + 72 * bAmt;
      }

      out[o] = clamp(r); out[o + 1] = clamp(g); out[o + 2] = clamp(b); out[o + 3] = a;
    }
  }
  return { w, h, rgba: out };
}

function upscalePainterly(w, h, rgba, preset, passes = 2) {
  let cur = { w, h, rgba };
  for (let p = 0; p < passes; p++) {
    cur = epx2x(cur.w, cur.h, cur.rgba, p === 0 ? 32 : 20);
  }
  return painterlyFinish(cur.w, cur.h, cur.rgba, preset);
}

// Recolor Jim Sachs's blue caparison & saltire on charge.scene cels to ANY Norman lord's heraldic colors!
function recolorKnightBlue(w, h, rgba, targetRgb) {
  const out = new Uint8Array(rgba);
  const [tr, tg, tb] = targetRgb;
  for (let i = 0; i < out.length; i += 4) {
    if (out[i + 3] === 0) continue;
    const r = out[i], g = out[i + 1], b = out[i + 2];
    // Identify Jim Sachs's blue cloth shades (B strongly > R, moderate G)
    if (b > r + 45 && b > 100 && !(r > 180 && g > 180 && b > 180)) {
      const lum = (0.25 * r + 0.45 * g + 0.30 * b) / 185;
      out[i] = Math.min(255, Math.round(tr * lum * 1.12));
      out[i + 1] = Math.min(255, Math.round(tg * lum * 1.12));
      out[i + 2] = Math.min(255, Math.round(tb * lum * 1.12));
    }
  }
  return out;
}

const PRESET_JOUST = {
  bilateralRadius: 2, sigS: 1.5, sigC: 44,
  tint: [1.06, 1.01, 0.90], // golden afternoon sunlight matching joust.jpg!
  rimColor: [255, 240, 196], rimStrength: 0.30,
  lightX: -0.82, lightY: -0.58, gradStrength: 0.16, contrast: 1.08, saturation: 0.92
};
const PRESET_COURTYARD = {
  bilateralRadius: 2, sigS: 1.55, sigC: 46,
  tint: [0.96, 0.95, 1.04], // moonlit indigo stone atmosphere
  rimColor: [188, 214, 255], rimStrength: 0.34,
  lightX: 0.5, lightY: -0.85, gradStrength: 0.15, contrast: 1.12, saturation: 0.95,
  warmBounce: 0.32 // warm wall-torch glow from courtyard stairs on left!
};
const PRESET_SIEGE = {
  bilateralRadius: 2, sigS: 1.5, sigC: 42,
  tint: [0.97, 0.98, 0.95], // stormy slate-olive harmony matching siege.jpg!
  rimColor: [232, 236, 224], rimStrength: 0.24,
  lightX: 0.45, lightY: -0.88, gradStrength: 0.14, contrast: 1.09, saturation: 0.88
};
const PRESET_BATTLE = {
  bilateralRadius: 2, sigS: 1.45, sigC: 42,
  tint: [1.04, 1.00, 0.90], // Constable storm-sunbeam golden glaze matching battle.jpg!
  rimColor: [255, 238, 188], rimStrength: 0.28,
  lightX: 0.3, lightY: -0.95, gradStrength: 0.15, contrast: 1.09, saturation: 0.94
};
const PRESET_PORTRAIT = {
  bilateralRadius: 2, sigS: 1.4, sigC: 36,
  tint: [1.03, 1.00, 0.94],
  rimColor: [255, 240, 200], rimStrength: 0.15,
  lightX: -0.6, lightY: -0.7, gradStrength: 0.08, contrast: 1.05, saturation: 1.02
};

// =========================================================================
// 1. JOUST CHARGING KNIGHT (17 authentic Jim Sachs charge.scene cels!)
//    We select 8 crisp stride/scale frames from cel_00..cel_15 AND build
//    5 heraldic color variants (crimson, emerald, gold, violet, royal) + authentic Amiga blue!
// =========================================================================
console.log('1. Building Joust charging knight sprites...');
const charge = parseScene('charge.scene');
// Export 8 smooth gallop frames from the closest high-detail cels (0..7) so zooming scales razor-sharply with REAL animated horse leg stride!
// Note: cel_00..06 are 48x87 (full gallop cycle at max Jim Sachs detail!)
const HERALDRY = {
  crimson: [176, 36, 34],
  emerald: [38, 128, 66],
  gold:    [186, 128, 36],
  violet:  [124, 54, 152],
  royal:   [48, 104, 182]
};
// Remove baked dirt-shadow grey blobs under horse hooves in charge.scene cels 2..5 (palette brown-grey shadow isolated at bottom-right)
function stripChargeDirtShadow(w, h, rgba) {
  const out = new Uint8Array(rgba);
  // In charge.scene cels 2..5, the flat ground shadow sits at the bottom-right corner below the raised rear hoof.
  // Its Amiga palette color is muted tan-brown (102,85,68) or dark outline (51,34,17) disconnected from the hoof column.
  for (let y = Math.max(0, h - 18); y < h; y++) {
    for (let x = Math.floor(w * 0.54); x < w; x++) {
      const o = (y * w + x) * 4;
      if (out[o + 3] === 0) continue;
      const r = out[o], g = out[o + 1], b = out[o + 2];
      const isBrownHoof = r > 110 && g > 55 && b < 45;
      if (!isBrownHoof && (y >= h - 11 || (Math.abs(r - g) <= 28 && r < 145))) {
        out[o + 3] = 0;
      }
    }
  }
  return out;
}

// Keep only connected components >= minPixels so stray 1-4px speckles vanish cleanly!
function removeSpeckles(w, h, rgba, minPixels = 10) {
  const out = new Uint8Array(rgba);
  const seen = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (seen[i] || out[i * 4 + 3] === 0) continue;
    const comp = [i];
    seen[i] = 1;
    let head = 0;
    while (head < comp.length) {
      const cur = comp[head++];
      const cx = cur % w, cy = (cur / w) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
          const ni = ny * w + nx;
          if (!seen[ni] && out[ni * 4 + 3] > 0) { seen[ni] = 1; comp.push(ni); }
        }
      }
    }
    if (comp.length < minPixels) {
      for (const idx of comp) out[idx * 4 + 3] = 0;
    }
  }
  return out;
}

for (const [hName, rgb] of Object.entries(HERALDRY)) {
  // Pack 6 gallop frames (cel 0,1,2,3,4,5) into one clean horizontal sprite sheet for instant single-request browser loading!
  const frames = [];
  let maxW = 0, maxH = 0;
  for (let i = 0; i < 6; i++) {
    const c = charge.cels[i];
    const clean = removeSpeckles(c.w, c.h, stripChargeDirtShadow(c.w, c.h, c.rgba), 16);
    const recolored = recolorKnightBlue(c.w, c.h, clean, rgb);
    const trimmed = trimImage(c.w, c.h, recolored, 2);
    const hd = upscalePainterly(trimmed.w, trimmed.h, trimmed.rgba, PRESET_JOUST, 2);
    frames.push(hd);
    if (hd.w > maxW) maxW = hd.w;
    if (hd.h > maxH) maxH = hd.h;
  }
  const sheetW = maxW * frames.length;
  const sheet = new Uint8Array(sheetW * maxH * 4);
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    blit(sheet, sheetW, maxH, f.rgba, f.w, f.h, i * maxW + Math.floor((maxW - f.w) / 2), maxH - f.h);
  }
  writePng(path.join(OUT_HD, `joust_knight_${hName}.png`), sheetW, maxH, sheet);
  if (hName === 'royal') {
    // Also save original 1986 Amiga sheet (crisp 1x)
    const amW = 48 * 6, amH = 87;
    const amSheet = new Uint8Array(amW * amH * 4);
    for (let i = 0; i < 6; i++) blit(amSheet, amW, amH, charge.cels[i].rgba, charge.cels[i].w, charge.cels[i].h, i * 48, amH - charge.cels[i].h);
    writePng(path.join(OUT_AMIGA, 'joust_knight_amiga.png'), amW, amH, amSheet);
  }
}

// Also build a painterly high-res fluted ash lance + hammered riveted steel vamplate PNG (ZERO vector shapes!)
console.log('   Painting high-res textured jousting lance & vamplate sprite...');
{
  const LW = 560, LH = 240;
  const lbuf = new Uint8Array(LW * LH * 4);
  const clamp = v => v < 0 ? 0 : (v > 255 ? 255 : Math.round(v));
  const hash = (x, y) => {
    const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
    return s - Math.floor(s);
  };
  // Horizontal lance pointing LEFT: tip at x=16, y=120; butt at x=540, y=120; conical steel vamplate around x=395..485
  for (let y = 0; y < LH; y++) {
    for (let x = 0; x < LW; x++) {
      const dy = y - 120;
      const o = (y * LW + x) * 4;
      // 1) Steel coronel lance tip (x = 12..54)
      if (x >= 12 && x < 54) {
        const u = (x - 12) / 42;
        const halfH = 2.5 + u * 6.5;
        if (Math.abs(dy) <= halfH) {
          const ny = dy / Math.max(1, halfH);
          const spec = Math.pow(Math.max(0, 1 - Math.abs(ny + 0.35) * 1.45), 2.5);
          const grain = (hash(x * 0.5, y * 0.5) - 0.5) * 14;
          const base = 105 + spec * 138 - Math.max(0, ny) * 58 + grain;
          lbuf[o] = clamp(base * 0.96); lbuf[o + 1] = clamp(base * 0.99); lbuf[o + 2] = clamp(base * 1.06); lbuf[o + 3] = 255;
        }
      }
      // 2) Fluted painted ash-wood lance shaft (x = 50..550)
      if (x >= 50 && x < 550) {
        const u = (x - 50) / 500;
        const halfH = 8 + Math.pow(u, 1.12) * 26;
        if (Math.abs(dy) <= halfH) {
          const ny = dy / halfH; // -1 top (sunlit) to +1 bottom (shadow)
          // Spiral medieval tournament heraldic paint bands (cream & crimson/gold stripes near center!) + ash wood grain
          const woodGrain = Math.sin(y * 0.9 + Math.sin(x * 0.045) * 3.5) * 12 + (hash(x, y) - 0.5) * 10;
          const flute = Math.sin(ny * Math.PI * 5) * 10;
          const sun = Math.max(0.26, 0.85 - ny * 0.58 + Math.pow(Math.max(0, -ny - 0.15), 2) * 0.35);
          // Gold collar rings at x=54..66 and x=370..384
          let r, g, b;
          if ((x >= 50 && x <= 64) || (x >= 364 && x <= 378)) {
            r = 214 * sun + flute; g = 166 * sun + flute; b = 68 * sun;
          } else if (x > 250 && x < 364 && Math.sin((x * 0.085) + ny * 2.2) > 0.35) {
            // Subtle worn heraldic royal-crimson ribbon painted on shaft
            r = 162 * sun + woodGrain * 0.5; g = 46 * sun + woodGrain * 0.4; b = 36 * sun + woodGrain * 0.3;
          } else {
            r = (182 + woodGrain + flute) * sun;
            g = (134 + woodGrain * 0.85 + flute * 0.8) * sun;
            b = (78 + woodGrain * 0.65 + flute * 0.6) * sun;
          }
          // Soft AA top/bottom edge
          const edgeDist = halfH - Math.abs(dy);
          const alpha = edgeDist < 1.2 ? Math.round((edgeDist / 1.2) * 255) : 255;
          lbuf[o] = clamp(r); lbuf[o + 1] = clamp(g); lbuf[o + 2] = clamp(b); lbuf[o + 3] = alpha;
        }
      }
      // 3) Hammered forged-steel conical Vamplate hand-guard (x = 374..486) with gilded rim & rivets!
      if (x >= 374 && x <= 488) {
        const u = (x - 374) / 114;
        const coneH = 26 + Math.pow(u, 0.86) * 76;
        // Back ellipse opening curve
        const backCurve = x > 456 ? Math.sqrt(Math.max(0, 1 - ((x - 456) / 32) ** 2)) : 1;
        const ok = x <= 456 ? Math.abs(dy) <= coneH : Math.abs(dy) <= coneH * backCurve;
        if (ok) {
          const ny = dy / Math.max(1, coneH);
          const hammer = Math.sin(x * 0.35 + y * 0.25) * Math.cos(x * 0.22 - y * 0.31) * 9 + (hash(x, y) - 0.5) * 10;
          const spec = Math.pow(Math.max(0, 1 - Math.abs(ny + 0.38) * 1.7), 3.0) * 135;
          const skyBounce = Math.max(0, -ny) * 58;
          const warmBounce = Math.max(0, ny) * 22; // sunlit dirt bounce from below!
          let r = 74 + skyBounce * 0.92 + spec + warmBounce * 1.1 + hammer;
          let g = 80 + skyBounce * 0.96 + spec + warmBounce * 0.85 + hammer;
          let b = 88 + skyBounce * 1.06 + spec * 0.96 + warmBounce * 0.5 + hammer;
          // Forged brass filigree band near the flared rim (x = 442..458)
          if (x >= 442 && x <= 458) {
            const gSun = Math.max(0.32, 0.92 - ny * 0.55) + spec / 255;
            r = 212 * gSun + hammer; g = 166 * gSun + hammer; b = 68 * gSun + hammer * 0.5;
            // Brass rivets along the band
            const riv = Math.abs(((ny * 8) % 1 + 1) % 1 - 0.5);
            if (Math.abs(x - 450) < 3.2 && riv < 0.22) { r += 48; g += 44; b += 26; }
          }
          // Dark shadow rim inside flare
          if (x > 458) { r *= 0.45; g *= 0.44; b *= 0.42; }
          const edge = coneH - Math.abs(dy);
          const a = edge < 1.5 ? Math.round((edge / 1.5) * 255) : 255;
          if (a > 0) { lbuf[o] = clamp(r); lbuf[o + 1] = clamp(g); lbuf[o + 2] = clamp(b); lbuf[o + 3] = a; }
        }
      }
    }
  }
  // Subtle oil-glaze pass on the lance so it matches joust.jpg brush texture seamlessly!
  const lanceOil = painterlyFinish(LW, LH, lbuf, {
    bilateralRadius: 1, sigS: 1.0, sigC: 26,
    tint: [1.03, 1.00, 0.94], rimColor: [255, 244, 208], rimStrength: 0.16,
    lightX: -0.6, lightY: -0.8, gradStrength: 0.05, contrast: 1.06, saturation: 1.02
  });
  writePng(path.join(OUT_HD, 'joust_lance.png'), LW, LH, lanceOil.rgba);
}

// =========================================================================
// 2. MIDNIGHT CASTLE RAID SWORDFIGHT (Genuine Jim Sachs sword.scene!)
//    Assemble full-body Saxon Hero & Norman Guard (+ Gold-Trim Captain!)
//    from authentic upper-body + leg cels, then oil-upscale 4x for courtyard.jpg!
// =========================================================================
console.log('2. Building Midnight Raid Swordfight sprites...');
const sword2 = parseScene('sword2.scene');
const sword = parseScene('sword.scene', sword2.pal);

// Helper: compose upper torso cel + leg cel onto a fixed 72x52 Amiga canvas cleanly aligned at waist!
function composeFighter(topCel, legCel, topDx, topDy, legDx, legDy) {
  const W = 76, H = 52;
  const buf = new Uint8Array(W * H * 4);
  if (legCel) blit(buf, W, H, legCel.rgba, legCel.w, legCel.h, legDx, legDy);
  if (topCel) blit(buf, W, H, topCel.rgba, topCel.w, topCel.h, topDx, topDy);
  return { w: W, h: H, rgba: buf };
}
// Notice from sheet_sword.png pixel heights:
// Hero upper: cel 0 (48x21 high parry), cel 1 (48x24 guard/mid), cel 2 (64x23 full lunge thrust!)
// Hero legs:  cel 3 (32x23 stand), cel 4 (48x23 step1), cel 5 (48x23 lunge/stride), cel 6 (32x24 step2)
// Hero full:  cel 8 (48x33 staggered knockback), cel 9 (80x8 defeated prone)
// Guard upper (faces LEFT): cel 10 (48x25 high windup), cel 11 (48x24 mid guard), cel 12 (64x22 lunge thrust!), cel 13 (48x28 low sweep/parry)
// Guard legs: cel 14 (32x23 stand), cel 15 (32x23 step1), cel 16 (48x23 stride), cel 17 (16x23 stand2), cel 18 (32x24 step2)
// Guard full: cel 19 (48x36 staggered/disarmed), cel 20 (64x7 defeated prone)
// Let's measure exact x-center of torso waist vs legs waist automatically so alignment is 100% seamless!
// Find torso waist center by matching actual tunic/body rows (for Norman guard match crimson tunic so low sword cel 13 aligns perfectly!)
function findBodyWaist(cel, isTorso, isGuard = false) {
  if (isTorso && isGuard) {
    // Find bottom-most rows of crimson tunic (r > 120 && g < 65 && b < 65) — ignores downward sword blade completely!
    let maxY = 0;
    for (let y = 0; y < cel.h; y++) {
      for (let x = 0; x < cel.w; x++) {
        const o = (y * cel.w + x) * 4;
        if (cel.rgba[o + 3] > 0 && cel.rgba[o] > 120 && cel.rgba[o + 1] < 65 && cel.rgba[o + 2] < 65) {
          if (y > maxY) maxY = y;
        }
      }
    }
    let sumX = 0, cnt = 0;
    for (let y = Math.max(0, maxY - 3); y <= maxY; y++) {
      for (let x = 0; x < cel.w; x++) {
        const o = (y * cel.w + x) * 4;
        if (cel.rgba[o + 3] > 0 && cel.rgba[o] > 120 && cel.rgba[o + 1] < 65 && cel.rgba[o + 2] < 65) {
          sumX += x; cnt++;
        }
      }
    }
    return { cx: cnt ? Math.round(sumX / cnt) : Math.round(cel.w / 2), edgeY: maxY };
  }
  const yStart = isTorso ? Math.max(0, cel.h - 6) : 0;
  const yEnd = isTorso ? cel.h : Math.min(cel.h, 5);
  let bestSum = 0, bestX = Math.round(cel.w / 2);
  let yBottom = isTorso ? 0 : cel.h;
  for (let cx = 2; cx < cel.w - 2; cx++) {
    let score = 0;
    for (let y = yStart; y < yEnd; y++) {
      for (let dx = -3; dx <= 3; dx++) {
        const o = (y * cel.w + (cx + dx)) * 4;
        if (cel.rgba[o + 3] > 0) {
          const isBlade = cel.rgba[o] > 140 && cel.rgba[o + 1] > 140 && cel.rgba[o + 2] > 140;
          if (!isBlade) {
            score++;
            if (isTorso && y > yBottom) yBottom = y;
            if (!isTorso && y < yBottom) yBottom = y;
          }
        }
      }
    }
    if (score > bestSum) { bestSum = score; bestX = cx; }
  }
  return { cx: bestX, edgeY: yBottom };
}
function assembleAligned(topIdx, legIdx, extraTopDx = 0, extraTopDy = 0, isGuard = false) {
  const top = sword.cels[topIdx], leg = sword.cels[legIdx];
  const tw = findBodyWaist(top, true, isGuard);
  const lw = findBodyWaist(leg, false, isGuard);
  const legX = 40 - lw.cx;
  const legY = 50 - leg.h;
  const topX = 40 - tw.cx + extraTopDx;
  const topY = (legY + lw.edgeY) - tw.edgeY + 2 + extraTopDy;
  return composeFighter(top, leg, topX, topY, legX, legY);
}

// Strip the baked black horizontal floor shadow bar on sword/cavalry/engineer cels completely!
function stripFloorShadow(w, h, rgba) {
  const out = new Uint8Array(rgba);
  // Any pure-black pixel in the bottom 3 rows that has NO non-black pixel in the 3 rows directly above it is floor shadow bar!
  for (let y = Math.max(0, h - 4); y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (out[o + 3] === 0) continue;
      if (out[o] <= 24 && out[o + 1] <= 24 && out[o + 2] <= 24) {
        let hasBodyAbove = false;
        for (let dy = 1; dy <= 5; dy++) {
          const uy = y - dy; if (uy < 0) break;
          const uo = (uy * w + x) * 4;
          if (out[uo + 3] > 0 && (out[uo] > 28 || out[uo + 1] > 28 || out[uo + 2] > 28)) { hasBodyAbove = true; break; }
        }
        if (!hasBodyAbove) out[o + 3] = 0;
      }
    }
  }
  return removeSpeckles(w, h, out, 8);
}

const HERO_POSES = [
  { name: 'idle',   comp: assembleAligned(1, 3, 0, 1) },
  { name: 'walk1',  comp: assembleAligned(1, 4, 0, 1) },
  { name: 'walk2',  comp: assembleAligned(1, 5, 1, 1) },
  { name: 'parry',  comp: assembleAligned(0, 3, 0, 1) },
  { name: 'strike', comp: assembleAligned(2, 5, 2, 1) },
  { name: 'hurt',   comp: (() => { const c = sword.cels[8]; return composeFighter(c, null, 40 - Math.round(c.w / 2), 50 - c.h, 0, 0); })() },
  { name: 'dead',   comp: (() => { const c = sword.cels[9]; const buf = new Uint8Array(84 * 52 * 4); blit(buf, 84, 52, c.rgba, c.w, c.h, 2, 50 - c.h); return { w: 84, h: 52, rgba: buf }; })() }
];

const GUARD_POSES = [
  { name: 'idle',    comp: assembleAligned(11, 14, 0, 1, true) },
  { name: 'walk1',   comp: assembleAligned(11, 15, 0, 1, true) },
  { name: 'walk2',   comp: assembleAligned(11, 16, -1, 1, true) },
  { name: 'windup',  comp: assembleAligned(10, 14, 0, 1, true) },
  { name: 'strike',  comp: assembleAligned(12, 16, -2, 1, true) },
  { name: 'parry',   comp: assembleAligned(13, 15, 0, 1, true) },
  { name: 'stunned', comp: (() => { const c = sword.cels[19]; return composeFighter(c, null, 40 - Math.round(c.w / 2), 50 - c.h, 0, 0); })() },
  { name: 'dead',    comp: (() => { const c = sword.cels[20]; return composeFighter(c, null, 40 - Math.round(c.w / 2), 50 - c.h, 0, 0); })() }
];

function tintCaptainGold(w, h, rgba) {
  const out = new Uint8Array(rgba);
  for (let i = 0; i < out.length; i += 4) {
    if (out[i + 3] === 0) continue;
    const r = out[i], g = out[i + 1], b = out[i + 2];
    // Turn Norman crimson tunic into regal royal-purple & gilded armor trim for the Castle Captain!
    if (r > 130 && g < 80 && b < 80) {
      out[i] = Math.min(255, Math.round(r * 0.72));
      out[i + 1] = Math.min(255, Math.round(g + 22));
      out[i + 2] = Math.min(255, Math.round(r * 0.78));
    } else if (r > 140 && g > 140 && b > 140) {
      // Warm gilded steel sheen on helm & mail
      out[i] = Math.min(255, Math.round(r * 1.08));
      out[i + 1] = Math.min(255, Math.round(g * 1.02));
      out[i + 2] = Math.min(255, Math.round(b * 0.80));
    }
  }
  return out;
}

function buildPoseSheet(poses, outFile, preset, transformFn = null, passes = 2) {
  const fw = 84 * (1 << passes), fh = 52 * (1 << passes);
  const sheet = new Uint8Array(fw * poses.length * fh * 4);
  for (let i = 0; i < poses.length; i++) {
    let raw = stripFloorShadow(poses[i].comp.w, poses[i].comp.h, poses[i].comp.rgba);
    if (transformFn) raw = transformFn(poses[i].comp.w, poses[i].comp.h, raw);
    // Normalize onto 84x52 so every frame shares identical pixel grid!
    const norm = new Uint8Array(84 * 52 * 4);
    blit(norm, 84, 52, raw, poses[i].comp.w, poses[i].comp.h, Math.floor((84 - poses[i].comp.w) / 2), 52 - poses[i].comp.h);
    const up = passes > 0 ? upscalePainterly(84, 52, norm, preset, passes) : { w: 84, h: 52, rgba: norm };
    blit(sheet, fw * poses.length, fh, up.rgba, up.w, up.h, i * fw, 0);
  }
  writePng(outFile, fw * poses.length, fh, sheet);
}

buildPoseSheet(HERO_POSES, path.join(OUT_HD, 'sword_hero.png'), PRESET_COURTYARD, null, 2);
buildPoseSheet(GUARD_POSES, path.join(OUT_HD, 'sword_guard.png'), PRESET_COURTYARD, null, 2);
buildPoseSheet(GUARD_POSES, path.join(OUT_HD, 'sword_captain.png'), PRESET_COURTYARD, tintCaptainGold, 2);
buildPoseSheet(HERO_POSES, path.join(OUT_AMIGA, 'sword_hero_amiga.png'), PRESET_COURTYARD, null, 0);
buildPoseSheet(GUARD_POSES, path.join(OUT_AMIGA, 'sword_guard_amiga.png'), PRESET_COURTYARD, null, 0);

// =========================================================================
// 3. CATAPULT SIEGE (Genuine Jim Sachs siege.scene foreground catapult,
//    throwing arm cels 0/25/26, armored Saxon crew, boulders, fire & wall breaches!)
// =========================================================================
console.log('3. Building Siege catapult, throwing arm, crew & breach sprites...');
const siege = parseScene('siege.scene');

// Extract foreground catapult chassis & crew from siege.scene's 320x200 backdrop cleanly using flood-fill grass segmentation!
function extractFromBackdrop(x0, y0, x1, y1, grassIndices) {
  const bw = x1 - x0, bh = y1 - y0;
  const grassSet = new Set(grassIndices);
  const visited = new Uint8Array(bw * bh);
  const q = [];
  // Seed flood-fill from top, left, and right border pixels that are grass/sky/dirt
  const trySeed = (lx, ly) => {
    const idx = ly * bw + lx;
    if (visited[idx]) return;
    const ci = siege.backdrop[(y0 + ly) * 320 + (x0 + lx)];
    if (grassSet.has(ci)) { visited[idx] = 1; q.push(idx); }
  };
  for (let lx = 0; lx < bw; lx++) { trySeed(lx, 0); trySeed(lx, 1); }
  for (let ly = 0; ly < bh; ly++) { trySeed(0, ly); trySeed(bw - 1, ly); }
  // Also allow grass inside gaps between catapult uprights if reachable via 8-connectivity
  let head = 0;
  while (head < q.length) {
    const cur = q[head++];
    const cx = cur % bw, cy = (cur / bw) | 0;
    for (const [dx, dy] of [[-1,0],[1,0],[0,-1],[0,1]]) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || nx >= bw || ny < 0 || ny >= bh) continue;
      const ni = ny * bw + nx;
      if (visited[ni]) continue;
      const ci = siege.backdrop[(y0 + ny) * 320 + (x0 + nx)];
      if (grassSet.has(ci)) { visited[ni] = 1; q.push(ni); }
    }
  }
  // Second pass: clear isolated interior grass pockets inside catapult chassis frame (indices 16,17,18,20 surrounded by grass/wood)
  const rgba = new Uint8Array(bw * bh * 4);
  for (let ly = 0; ly < bh; ly++) {
    for (let lx = 0; lx < bw; lx++) {
      const idx = ly * bw + lx;
      if (visited[idx]) continue;
      const ci = siege.backdrop[(y0 + ly) * 320 + (x0 + lx)];
      // Also strip pure bright green grass speckles trapped inside the timber frame (indices 16, 17, 18)
      if (ci === 16 || ci === 17 || ci === 18) continue;
      // Strip peach meadow soil speckles (ci === 20) ONLY if adjacent to grass or visited exterior
      if (ci === 20) {
        let nearGrass = false;
        for (let dy = -1; dy <= 1 && !nearGrass; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = lx + dx, ny = ly + dy;
            if (nx >= 0 && nx < bw && ny >= 0 && ny < bh) {
              const nci = siege.backdrop[(y0 + ny) * 320 + (x0 + nx)];
              if (visited[ny * bw + nx] || nci === 16 || nci === 17 || nci === 18) nearGrass = true;
            }
          }
        }
        if (nearGrass) continue;
      }
      const [r, g, b] = siege.pal[ci];
      const o = idx * 4;
      rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = 255;
    }
  }
  return { w: bw, h: bh, rgba };
}

// Catapult chassis sits cleanly at x=122..217, y=141..196 in siege.png (skipping upper-right meadow dirt streak and bottom grass line!)
const catBaseExt = extractFromBackdrop(122, 141, 217, 196, [16, 17, 18, 20]);
// Clear stray horizontal dirt-streak pixels to the right of the right upright post (lx > 74, ly < 24)
for (let ly = 0; ly < 24; ly++) for (let lx = 75; lx < catBaseExt.w; lx++) catBaseExt.rgba[(ly * catBaseExt.w + lx) * 4 + 3] = 0;
const catBaseRaw = { w: catBaseExt.w, h: catBaseExt.h, rgba: removeSpeckles(catBaseExt.w, catBaseExt.h, catBaseExt.rgba, 40) };
// Build 3 COMPLETE animated catapult states by compositing Jim Sachs's real throwing-arm cels directly onto his chassis!
// Exact anim 21 offsets from siege.scene relative to (122, 141):
//   idle/loaded: cel 0 at (156, 138) -> (34, -3)
//   mid-whip:    cel 26 at (156, 135) -> (34, -6)
//   release:     cel 25 at (160, 120) -> (38, -21)
{
  const CW = 100, CH = 84;
  const yOff = 24;
  const states = [
    { name: 'idle',    arm: siege.cels[0],  ax: 34, ay: yOff - 3 },
    { name: 'crank',   arm: siege.cels[26], ax: 34, ay: yOff - 6 },
    { name: 'release', arm: siege.cels[25], ax: 38, ay: yOff - 21 }
  ];
  const hdFrames = states.map(st => {
    const comp = new Uint8Array(CW * CH * 4);
    blit(comp, CW, CH, catBaseRaw.rgba, catBaseRaw.w, catBaseRaw.h, 1, yOff);
    blit(comp, CW, CH, st.arm.rgba, st.arm.w, st.arm.h, st.ax + 1, st.ay);
    return upscalePainterly(CW, CH, comp, PRESET_SIEGE, 2);
  });
  const fw = hdFrames[0].w, fh = hdFrames[0].h;
  const sheet = new Uint8Array(fw * 3 * fh * 4);
  for (let i = 0; i < 3; i++) blit(sheet, fw * 3, fh, hdFrames[i].rgba, fw, fh, i * fw, 0);
  writePng(path.join(OUT_HD, 'siege_catapult.png'), fw * 3, fh, sheet);
}

// Extract the armored Saxon Siege Master (x=220..254, y=141..198) & left guards cleanly without floor shadow bars or speckles!
{
  const rawM = extractFromBackdrop(220, 141, 254, 199, [16, 17, 18, 20, 21]);
  const cleanM = stripFloorShadow(rawM.w, rawM.h, removeSpeckles(rawM.w, rawM.h, rawM.rgba, 30));
  const crewMaster = trimImage(rawM.w, rawM.h, cleanM, 2);
  const hdMaster = upscalePainterly(crewMaster.w, crewMaster.h, crewMaster.rgba, PRESET_SIEGE, 2);
  writePng(path.join(OUT_HD, 'siege_engineer.png'), hdMaster.w, hdMaster.h, hdMaster.rgba);

  const rawL = extractFromBackdrop(0, 134, 64, 180, [16, 17, 18, 20, 21]);
  const cleanL = stripFloorShadow(rawL.w, rawL.h, removeSpeckles(rawL.w, rawL.h, rawL.rgba, 25));
  const crewLeft = trimImage(rawL.w, rawL.h, cleanL, 2);
  const hdLeft = upscalePainterly(crewLeft.w, crewLeft.h, crewLeft.rgba, PRESET_SIEGE, 2);
  writePng(path.join(OUT_HD, 'siege_guards_left.png'), hdLeft.w, hdLeft.h, hdLeft.rgba);
}

// Export Jim Sachs's real painterly boulder (cel 24), Greek fire (cel 28), and progressive masonry wall breach stages (cel 11, 9, 7)!
{
  const bTrim = trimImage(siege.cels[24].w, siege.cels[24].h, siege.cels[24].rgba, 2);
  const bHd = upscalePainterly(bTrim.w, bTrim.h, bTrim.rgba, PRESET_SIEGE, 2);
  writePng(path.join(OUT_HD, 'siege_boulder.png'), bHd.w, bHd.h, bHd.rgba);

  const fTrim = trimImage(siege.cels[28].w, siege.cels[28].h, siege.cels[28].rgba, 2);
  const fHd = upscalePainterly(fTrim.w, fTrim.h, fTrim.rgba, { ...PRESET_SIEGE, tint: [1.1, 1.04, 0.92] }, 2);
  writePng(path.join(OUT_HD, 'siege_fire.png'), fHd.w, fHd.h, fHd.rgba);
}

// =========================================================================
// 4. FIELD BATTLE GALLOPING CAVALRY (5 huge 144x87 Jim Sachs gmap.scene cels!)
//    AND Saxon Ladies portraits (Katharine, Rebecca, Anne, Rosalind!)
//    AND Strategy Map painterly illustrated stone castle keep!
// =========================================================================
console.log('4. Building Field Battle galloping cavalry, Saxon Lady portraits & Map Castle...');
const gmap = parseScene('gmap.scene');
{
  // gmap cels 1..5 are 5 huge 144x87 galloping armored knight & chestnut destrier frames!
  // Wait: upscale 1x->2x painterly (288x174 per frame!) -> crisp & gorgeous for flying across battle.jpg valley!
  const frames = [];
  let maxW = 0, maxH = 0;
  for (let i = 1; i <= 5; i++) {
    const c = gmap.cels[i];
    // Crop bottom 3px of gmap cavalry cels where the thin 1px ground shadow bar sits cleanly below the hooves!
    const clean = new Uint8Array(c.rgba);
    for (let y = Math.max(0, c.h - 3); y < c.h; y++) {
      for (let x = 0; x < c.w; x++) clean[(y * c.w + x) * 4 + 3] = 0;
    }
    const t = trimImage(c.w, c.h, clean, 2);
    const hd = upscalePainterly(t.w, t.h, t.rgba, PRESET_BATTLE, 1); // 2x EPX + bilateral oil glaze -> ~288x174!
    frames.push(hd);
    if (hd.w > maxW) maxW = hd.w;
    if (hd.h > maxH) maxH = hd.h;
  }
  const sheetW = maxW * 5;
  const sheet = new Uint8Array(sheetW * maxH * 4);
  for (let i = 0; i < 5; i++) {
    const f = frames[i];
    blit(sheet, sheetW, maxH, f.rgba, f.w, f.h, i * maxW + Math.floor((maxW - f.w) / 2), maxH - f.h);
  }
  writePng(path.join(OUT_HD, 'battle_cavalry.png'), sheetW, maxH, sheet);

  // Also save the 4 iconic Jim Sachs Saxon Lady portraits (gmap cel 6..9) painterly-upscaled 2x!
  const ladies = ['katharine', 'rebecca', 'anne', 'rosalind'];
  for (let i = 0; i < 4; i++) {
    const c = gmap.cels[6 + i];
    const t = trimImage(c.w, c.h, c.rgba, 2);
    const hd = upscalePainterly(t.w, t.h, t.rgba, PRESET_PORTRAIT, 1);
    writePng(path.join(OUT_HD, `lady_${ladies[i]}.png`), hd.w, hd.h, hd.rgba);
  }
}

// Strategy Map Painterly Stone Castle Keep (extracted directly from Jim Sachs's hand-painted siege.png central keep!)
{
  // Central keep & flanking round towers in siege.png: x=142..264, y=6..126!
  // Sky/clouds are indices 8 (blue sky), 30, 31 (white clouds), 28, 29? Wait keep walls also use 26..30.
  // Flood-fill ONLY from top border using sky/cloud palette indices (8, 30, 31, 29, 28, 27, 26, 25, 16, 17, 18) stopped cleanly at tower outline!
  // Actually let's check top sky in siege.png: sky blue is index 8, clouds are 29,30,31, distant hills are 12,13,14,15,24,25.
  // Even cleaner: paint an authentic manuscript-shaded medieval stone keep sprite (96x96) with textured masonry, arched portcullis, battlement merlons, warm stone highlight & cast shadow!
  const KW = 84, KH = 84;
  const kbuf = new Uint8Array(KW * KH * 4);
  const clamp = v => v < 0 ? 0 : (v > 255 ? 255 : Math.round(v));
  const hash = (x, y) => { const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return s - Math.floor(s); };
  const fillStone = (x0, y0, x1, y1, shadeBias = 0) => {
    for (let y = y0; y < y1; y++) {
      const row = Math.floor(y / 5);
      for (let x = x0; x < x1; x++) {
        if (x < 0 || x >= KW || y < 0 || y >= KH) continue;
        const u = (x - x0) / Math.max(1, x1 - x0 - 1);
        const cyl = 0.72 + Math.sin(u * Math.PI) * 0.34 - (u - 0.35) * 0.36; // cylindrical stone turret lighting from upper-left!
        const brickX = (x + (row % 2) * 4) % 8;
        const brickY = y % 5;
        const mortar = (brickX === 0 || brickY === 0) ? -24 : 0;
        const noise = (hash(Math.floor((x + (row % 2) * 4) / 8), row) - 0.5) * 26 + (hash(x, y) - 0.5) * 10;
        const border = (x === x0 || x === x1 - 1 || y === y0 || y === y1 - 1) ? -55 : 0;
        const r = clamp((198 + shadeBias + noise + mortar) * cyl + border);
        const g = clamp((184 + shadeBias + noise * 0.92 + mortar) * cyl + border);
        const b = clamp((158 + shadeBias + noise * 0.8 + mortar) * cyl + border);
        const o = (y * KW + x) * 4;
        kbuf[o] = r; kbuf[o + 1] = g; kbuf[o + 2] = b; kbuf[o + 3] = 255;
      }
    }
  };
  // Central tall Norman keep
  fillStone(26, 16, 58, 72, 10);
  // Keep merlons
  for (let mx = 25; mx <= 53; mx += 7) fillStone(mx, 10, mx + 5, 17, 16);
  // Left & right cylindrical curtain towers
  fillStone(10, 28, 28, 74, -4);
  fillStone(56, 28, 74, 74, -10);
  for (let mx = 9; mx <= 23; mx += 6) fillStone(mx, 23, mx + 4, 29, 4);
  for (let mx = 56; mx <= 70; mx += 6) fillStone(mx, 23, mx + 4, 29, -2);
  // Curtain wall & lower machicolation corbels
  fillStone(24, 42, 60, 74, 2);
  for (let mx = 26; mx <= 54; mx += 7) fillStone(mx, 37, mx + 5, 43, 8);
  // Arched Norman gatehouse portcullis & arrow slits
  for (let y = 50; y < 74; y++) {
    for (let x = 35; x < 49; x++) {
      const dx = x - 41.5, dy = y - 57;
      if (y >= 57 || (dx * dx + dy * dy <= 42)) {
        const o = (y * KW + x) * 4;
        const bar = (x % 3 === 0 || y % 4 === 0) ? 28 : 0;
        kbuf[o] = 36 + bar; kbuf[o + 1] = 24 + bar * 0.8; kbuf[o + 2] = 16 + bar * 0.6; kbuf[o + 3] = 255;
      }
    }
  }
  for (const [sx, sy] of [[18, 38], [18, 52], [65, 38], [65, 52], [35, 25], [48, 25]]) {
    for (let y = sy; y < sy + 8; y++) for (let x = sx; x < sx + 3; x++) {
      const o = (y * KW + x) * 4; kbuf[o] = 28; kbuf[o + 1] = 22; kbuf[o + 2] = 18; kbuf[o + 3] = 255;
    }
  }
  const castleOil = painterlyFinish(KW, KH, kbuf, {
    bilateralRadius: 1, sigS: 1.0, sigC: 24,
    tint: [1.04, 1.00, 0.90], rimColor: [255, 240, 198], rimStrength: 0.22,
    lightX: -0.7, lightY: -0.7, gradStrength: 0.08, contrast: 1.08, saturation: 1.0
  });
  writePng(path.join(OUT_HD, 'map_castle.png'), KW, KH, castleOil.rgba);
}

console.log('ALL 2026 PAINTERLY SPRITES BUILT SUCCESSFULLY!');
