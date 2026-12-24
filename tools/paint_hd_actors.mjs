// 2026 High-Resolution 2.5D Z-Buffer + SSAO + PBR/Oil-Impasto Actor Painter
// Renders museum-grade, anatomically detailed, oil-painted medieval actors at native HD resolution
// with true 3D surface normals, screen-space ambient occlusion, woven cloth/chainmail/oak/steel textures,
// scene-matched lighting (joust.jpg sunlit golden hour, courtyard.jpg moon+torch, siege.jpg storm clouds),
// and a painterly oil-brushstroke pass. Zero vector puppets, zero stretched 48px blobs!

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const REPO_DIR = '/Users/stephennorcross/.gemini/antigravity/brain/c7cb2efc-503f-4f5a-bcf3-73c478fb4e2d/scratch/work/defender-of-the-crown';
const OUT_HD = path.join(REPO_DIR, 'art/hd/sprites');
fs.mkdirSync(OUT_HD, { recursive: true });

// ---- Fast PNG Writer ----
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
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([tb, data])), 0);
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
  fs.writeFileSync(filePath, Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0))
  ]));
}

// ---- Smooth Noise & Procedural Medieval Material Textures ----
function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}
function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return (a + (b - a) * ux) + ((c - a) + (a - b - c + d) * ux) * uy;
}
function fbm(x, y, oct = 3) {
  let v = 0, amp = 0.5, freq = 1;
  for (let i = 0; i < oct; i++) { v += vnoise(x * freq, y * freq) * amp; freq *= 2.03; amp *= 0.5; }
  return v;
}
const clamp = (v, lo = 0, hi = 255) => (v < lo ? lo : v > hi ? hi : v);

// ---- 2.5D Sculpted Oil-Painting Z-Buffer Canvas ----
class OilCanvas {
  constructor(w, h) {
    this.w = w; this.h = h;
    const n = w * h;
    this.z = new Float32Array(n).fill(-1e6);
    this.nx = new Float32Array(n);
    this.ny = new Float32Array(n);
    this.nz = new Float32Array(n);
    this.r = new Float32Array(n);
    this.g = new Float32Array(n);
    this.b = new Float32Array(n);
    this.metal = new Float32Array(n);
    this.rough = new Float32Array(n);
    this.mask = new Uint8Array(n);
  }

  plot(x, y, zv, nx, ny, nz, col, metal = 0, rough = 0.72) {
    const ix = x | 0, iy = y | 0;
    if (ix < 0 || ix >= this.w || iy < 0 || iy >= this.h) return;
    const idx = iy * this.w + ix;
    if (zv < this.z[idx]) return;
    const nl = Math.hypot(nx, ny, nz) || 1;
    this.z[idx] = zv;
    this.nx[idx] = nx / nl;
    this.ny[idx] = ny / nl;
    this.nz[idx] = nz / nl;
    this.r[idx] = col[0];
    this.g[idx] = col[1];
    this.b[idx] = col[2];
    this.metal[idx] = metal;
    this.rough[idx] = rough;
    this.mask[idx] = 1;
  }

  // Sculpted 3D rounded capsule / limb / beam / strap with procedural material shader callback
  capsule(x0, y0, z0, r0, x1, y1, z1, r1, matFn) {
    const dx = x1 - x0, dy = y1 - y0, len2 = dx * dx + dy * dy || 1;
    const len = Math.sqrt(len2);
    const maxR = Math.max(r0, r1) + 2;
    const minX = Math.max(0, Math.floor(Math.min(x0, x1) - maxR));
    const maxX = Math.min(this.w - 1, Math.ceil(Math.max(x0, x1) + maxR));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1) - maxR));
    const maxY = Math.min(this.h - 1, Math.ceil(Math.max(y0, y1) + maxR));
    const ux = dx / len, uy = dy / len;
    const px = -uy, py = ux; // perpendicular across tube
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const vx = x - x0, vy = y - y0;
        const t = clamp((vx * dx + vy * dy) / len2, 0, 1);
        const cx = x0 + dx * t, cy = y0 + dy * t;
        const rad = r0 + (r1 - r0) * t;
        const dist = Math.hypot(x - cx, y - cy);
        if (dist > rad) continue;
        const u = dist / (rad || 1);
        const nz = Math.sqrt(Math.max(0.02, 1 - u * u));
        const nx = (x - cx) / (rad || 1);
        const ny = (y - cy) / (rad || 1);
        const side = (vx * px + vy * py) / (rad || 1);
        const zv = z0 + (z1 - z0) * t + nz * rad * 0.92;
        const m = matFn(x, y, t, side, nx, ny, nz, zv);
        if (m) this.plot(x, y, m.z ?? zv, m.nx ?? nx, m.ny ?? ny, m.nz ?? nz, m.col, m.metal ?? 0, m.rough ?? 0.72);
      }
    }
  }

  // Sculpted 3D ellipsoid (helmets, horse head, shoulders, boulders, shields, muscles)
  ellipsoid(cx, cy, cz, rx, ry, rz, matFn, rot = 0) {
    const cr = Math.cos(rot), sr = Math.sin(rot);
    const br = Math.max(rx, ry) + 2;
    const minX = Math.max(0, Math.floor(cx - br)), maxX = Math.min(this.w - 1, Math.ceil(cx + br));
    const minY = Math.max(0, Math.floor(cy - br)), maxY = Math.min(this.h - 1, Math.ceil(cy + br));
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const dx = x - cx, dy = y - cy;
        const lx = (dx * cr + dy * sr) / rx;
        const ly = (-dx * sr + dy * cr) / ry;
        const d2 = lx * lx + ly * ly;
        if (d2 > 1) continue;
        const nz = Math.sqrt(Math.max(0.01, 1 - d2));
        const nx = lx * cr - ly * sr;
        const ny = lx * sr + ly * cr;
        const zv = cz + nz * rz;
        const m = matFn(x, y, lx, ly, nx, ny, nz, zv);
        if (m) this.plot(x, y, m.z ?? zv, m.nx ?? nx, m.ny ?? ny, m.nz ?? nz, m.col, m.metal ?? 0, m.rough ?? 0.72);
      }
    }
  }

  // Sculpted polygon with bevelled / pillowed / cloth-draped 3D heightfield!
  polygon(pts, zBase, depth, matFn) {
    let minX = this.w, minY = this.h, maxX = 0, maxY = 0;
    for (const [px, py] of pts) {
      if (px < minX) minX = px; if (px > maxX) maxX = px;
      if (py < minY) minY = py; if (py > maxY) maxY = py;
    }
    minX = Math.max(0, Math.floor(minX)); maxX = Math.min(this.w - 1, Math.ceil(maxX));
    minY = Math.max(0, Math.floor(minY)); maxY = Math.min(this.h - 1, Math.ceil(maxY));
    const bw = Math.max(1, maxX - minX), bh = Math.max(1, maxY - minY);
    const n = pts.length;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        // Point-in-polygon + min edge distance for sculpted bevel normals!
        let inside = false, minEd = 1e9, enx = 0, eny = 0;
        for (let i = 0, j = n - 1; i < n; j = i++) {
          const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
          if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-6) + xi)) inside = !inside;
          // Edge distance
          const ex = xj - xi, ey = yj - yi, el2 = ex * ex + ey * ey || 1;
          const t = clamp(((x - xi) * ex + (y - yi) * ey) / el2, 0, 1);
          const cx = xi + ex * t, cy = yi + ey * t;
          const d = Math.hypot(x - cx, y - cy);
          if (d < minEd) { minEd = d; enx = (cx - x) / (d || 1); eny = (cy - y) / (d || 1); }
        }
        if (!inside) continue;
        const u = (x - minX) / bw, v = (y - minY) / bh;
        const bev = Math.min(1, minEd / Math.max(6, Math.min(bw, bh) * 0.16));
        const edgeSlope = (1 - bev) * 0.65;
        const zv = zBase + Math.sqrt(Math.max(0.04, bev)) * depth;
        const nx = enx * edgeSlope;
        const ny = eny * edgeSlope;
        const nz = Math.sqrt(Math.max(0.08, 1 - nx * nx - ny * ny));
        const m = matFn(x, y, u, v, nx, ny, nz, zv, minEd);
        if (m) this.plot(x, y, m.z ?? zv, m.nx ?? nx, m.ny ?? ny, m.nz ?? nz, m.col, m.metal ?? 0, m.rough ?? 0.72);
      }
    }
  }

  // Final PBR + SSAO + Rim + Painterly Oil-Brush Impasto render + optional 2x supersampled crisp AA downsample!
  render(lights, downsample = true) {
    const W = this.w, H = this.h;
    const lit = new Float32Array(W * H * 4);
    const { keyDir, keyCol, fillCol, bounceCol, torchDir, torchCol, rimCol, rimPow = 2.6, rimStr = 0.45, contrast = 1.08 } = lights;
    const kl = Math.hypot(...keyDir); const kx = keyDir[0] / kl, ky = keyDir[1] / kl, kz = keyDir[2] / kl;
    // Halfway vector for view=(0,0,1)
    const hl = Math.hypot(kx, ky, kz + 1); const hx = kx / hl, hy = ky / hl, hz = (kz + 1) / hl;

    // 1. Compute Screen-Space Ambient Occlusion (SSAO) from Z-buffer for rich Rembrandt crease depth!
    const ao = new Float32Array(W * H).fill(1);
    const aoRad = 7;
    const offsets = [
      [-1,0],[1,0],[0,-1],[0,1],[-0.7,-0.7],[0.7,-0.7],[-0.7,0.7],[0.7,0.7],
      [-0.4,-0.9],[0.4,0.9],[-0.9,0.4],[0.9,-0.4]
    ];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = y * W + x;
        if (!this.mask[idx]) continue;
        const z0 = this.z[idx];
        let occ = 0;
        for (const [ox, oy] of offsets) {
          const sx = Math.round(x + ox * aoRad), sy = Math.round(y + oy * aoRad);
          if (sx < 0 || sx >= W || sy < 0 || sy >= H) continue;
          const si = sy * W + sx;
          if (!this.mask[si]) continue;
          const dz = this.z[si] - z0;
          if (dz > 2.2 && dz < 46) occ += Math.min(1, (dz - 2.2) / 24);
        }
        ao[idx] = Math.max(0.32, 1 - (occ / offsets.length) * 0.92);
      }
    }

    // 2. Physically-inspired oil-painting lighting pass
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = y * W + x;
        if (!this.mask[idx]) continue;
        const nx = this.nx[idx], ny = this.ny[idx], nz = this.nz[idx];
        const ar = this.r[idx] / 255, ag = this.g[idx] / 255, ab = this.b[idx] / 255;
        const met = this.metal[idx], rgh = this.rough[idx], occ = ao[idx];

        const ndl = Math.max(0, nx * kx + ny * ky + nz * kz);
        const wrapDiff = Math.max(0, (nx * kx + ny * ky + nz * kz + 0.25) / 1.25); // soft painterly wrap light!
        const ndh = Math.max(0, nx * hx + ny * hy + nz * hz);
        const specExp = 8 + (1 - rgh) * (1 - rgh) * 96;
        const specInt = (0.12 + met * 0.95) * Math.pow(ndh, specExp) * (0.4 + 0.6 * ndl);
        const skyAmt = Math.max(0, -ny * 0.55 + 0.45) * 0.42 * occ;
        const bncAmt = Math.max(0, ny * 0.65 + 0.25) * 0.30 * occ;
        const fresnel = Math.pow(Math.max(0, 1 - nz), rimPow) * rimStr * (0.35 + 0.65 * wrapDiff);

        // Diffuse albedo dimmed slightly for pure metals (metals get color from specular reflection!)
        const diffScale = 1 - met * 0.62;
        let rr = ar * diffScale * (keyCol[0] * wrapDiff * occ + fillCol[0] * skyAmt + bounceCol[0] * bncAmt);
        let gg = ag * diffScale * (keyCol[1] * wrapDiff * occ + fillCol[1] * skyAmt + bounceCol[1] * bncAmt);
        let bb = ab * diffScale * (keyCol[2] * wrapDiff * occ + fillCol[2] * skyAmt + bounceCol[2] * bncAmt);

        // Specular reflection tinted by metal albedo or white for dielectrics
        const sr = (1 - met) + met * ar, sg = (1 - met) + met * ag, sb = (1 - met) + met * ab;
        rr += specInt * keyCol[0] * sr + fresnel * rimCol[0];
        gg += specInt * keyCol[1] * sg + fresnel * rimCol[1];
        bb += specInt * keyCol[2] * sb + fresnel * rimCol[2];

        // Optional secondary torchlight (for moonlit courtyard!)
        if (torchDir && torchCol) {
          const tl = Math.hypot(...torchDir);
          const tndl = Math.max(0, (nx * torchDir[0] + ny * torchDir[1] + nz * torchDir[2]) / tl);
          const tWrap = Math.pow(tndl, 1.35) * occ;
          rr += ar * torchCol[0] * tWrap + met * 0.35 * torchCol[0] * Math.pow(tndl, 6);
          gg += ag * torchCol[1] * tWrap + met * 0.35 * torchCol[1] * Math.pow(tndl, 6);
          bb += ab * torchCol[2] * tWrap + met * 0.35 * torchCol[2] * Math.pow(tndl, 6);
        }

        // Subtle organic directional oil-brushstroke impasto + canvas grain!
        const brush = (fbm(x * 0.09 + y * 0.04, y * 0.14 - x * 0.03, 2) - 0.5) * 0.075;
        const weave = (Math.sin(x * 1.1) * Math.sin(y * 1.1)) * 0.014;
        rr = ((rr + brush + weave) - 0.45) * contrast + 0.45;
        gg = ((gg + brush * 0.96 + weave) - 0.45) * contrast + 0.45;
        bb = ((bb + brush * 0.90 + weave) - 0.45) * contrast + 0.45;

        // Filmic soft shoulder highlight compression (prevents harsh digital clipping!)
        const tone = v => v <= 0 ? 0 : (v / (1 + v * 0.28)) * 1.18;
        const o = idx * 4;
        lit[o] = clamp(tone(rr) * 255);
        lit[o + 1] = clamp(tone(gg) * 255);
        lit[o + 2] = clamp(tone(bb) * 255);
        lit[o + 3] = 255;
      }
    }

    // 3. Subtle painterly dark ink outline grounding on outer silhouette (1px warm umber edge)
    const painted = new Uint8Array(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = y * W + x;
        const o = idx * 4;
        if (!this.mask[idx]) continue;
        // Check if on outer silhouette boundary
        let edge = 0;
        if (x > 0 && !this.mask[idx - 1]) edge++;
        if (x < W - 1 && !this.mask[idx + 1]) edge++;
        if (y > 0 && !this.mask[idx - W]) edge++;
        if (y < H - 1 && !this.mask[idx + W]) edge++;
        const darken = edge > 0 ? 0.72 : 1.0;
        painted[o] = clamp(lit[o] * darken);
        painted[o + 1] = clamp(lit[o + 1] * darken);
        painted[o + 2] = clamp(lit[o + 2] * darken);
        painted[o + 3] = 255;
      }
    }

    if (!downsample) return { w: W, h: H, rgba: painted };

    // 4. Crisp 2x2 premultiplied-alpha supersampled downsample (butter-smooth anti-aliased edges!)
    const nw = W >> 1, nh = H >> 1;
    const out = new Uint8Array(nw * nh * 4);
    for (let y = 0; y < nh; y++) {
      for (let x = 0; x < nw; x++) {
        let rS = 0, gS = 0, bS = 0, aS = 0, cnt = 0;
        for (let dy = 0; dy < 2; dy++) {
          for (let dx = 0; dx < 2; dx++) {
            const so = ((y * 2 + dy) * W + (x * 2 + dx)) * 4;
            if (painted[so + 3] > 0) {
              rS += painted[so]; gS += painted[so + 1]; bS += painted[so + 2];
              aS += painted[so + 3]; cnt++;
            }
          }
        }
        if (cnt > 0) {
          const doff = (y * nw + x) * 4;
          out[doff] = Math.round(rS / cnt);
          out[doff + 1] = Math.round(gS / cnt);
          out[doff + 2] = Math.round(bS / cnt);
          out[doff + 3] = Math.round(aS / 4);
        }
      }
    }
    return { w: nw, h: nh, rgba: out };
  }
}

// ---- Reusable Medieval Material Shaders ----
function steelMat(x, y, nx, ny, nz, tint = [178, 186, 196]) {
  const scratch = (fbm(x * 0.18, y * 0.04, 2) - 0.5) * 26 + (vnoise(x * 0.45, y * 0.45) - 0.5) * 14;
  return {
    col: [clamp(tint[0] + scratch), clamp(tint[1] + scratch), clamp(tint[2] + scratch * 1.05)],
    metal: 0.86, rough: 0.28 + vnoise(x * 0.15, y * 0.15) * 0.14
  };
}
function goldMat(x, y) {
  const n = (fbm(x * 0.2, y * 0.2, 2) - 0.5) * 24;
  return { col: [clamp(228 + n), clamp(182 + n * 0.8), clamp(72 + n * 0.5)], metal: 0.90, rough: 0.24 };
}
function chainmailMat(x, y, nx, ny, nz) {
  const row = Math.floor(y / 3.5);
  const rx = ((x + (row % 2) * 2) % 4) - 2;
  const ry = (y % 3.5) - 1.75;
  const ring = Math.hypot(rx, ry);
  const bump = ring > 0.7 && ring < 1.9 ? 1.12 : 0.62;
  const n = (fbm(x * 0.12, y * 0.12, 2) - 0.5) * 18;
  return {
    col: [clamp(142 * bump + n), clamp(148 * bump + n), clamp(158 * bump + n)],
    nx: nx + rx * 0.14, ny: ny + ry * 0.14, nz,
    metal: 0.78, rough: 0.36
  };
}
function clothMat(x, y, baseRgb, foldAmp = 0.28, nx = 0, ny = 0, nz = 1) {
  const weave = (Math.sin(x * 1.4) + Math.cos(y * 1.4)) * 4 + (fbm(x * 0.08, y * 0.08, 3) - 0.5) * 22;
  const fold = Math.sin(x * 0.095 + Math.sin(y * 0.03) * 1.6);
  return {
    col: [clamp(baseRgb[0] + weave), clamp(baseRgb[1] + weave * 0.9), clamp(baseRgb[2] + weave * 0.85)],
    nx: nx + fold * foldAmp, ny, nz,
    metal: 0.04, rough: 0.84
  };
}
function horseMat(x, y, baseRgb = [104, 58, 34]) {
  const coat = (fbm(x * 0.14, y * 0.06, 3) - 0.5) * 24;
  return {
    col: [clamp(baseRgb[0] + coat), clamp(baseRgb[1] + coat * 0.75), clamp(baseRgb[2] + coat * 0.55)],
    metal: 0.08, rough: 0.52
  };
}
function oakMat(x, y, alongX = true, dark = 1.0) {
  const gx = alongX ? x * 0.04 : y * 0.04;
  const gy = alongX ? y * 0.38 : x * 0.38;
  const grain = Math.sin(gy + fbm(gx, gy * 0.25, 2) * 5.2) * 16 + (fbm(x * 0.12, y * 0.12, 2) - 0.5) * 22;
  return {
    col: [clamp((126 + grain) * dark), clamp((94 + grain * 0.8) * dark), clamp((62 + grain * 0.62) * dark)],
    metal: 0.02, rough: 0.82
  };
}
function leatherMat(x, y, base = [74, 46, 28]) {
  const g = (fbm(x * 0.22, y * 0.22, 2) - 0.5) * 18;
  return { col: [clamp(base[0] + g), clamp(base[1] + g * 0.8), clamp(base[2] + g * 0.6)], metal: 0.06, rough: 0.64 };
}
function ropeMat(x, y) {
  const twist = Math.sin((x + y * 1.35) * 0.72);
  const v = 132 + twist * 26 + (vnoise(x * 0.4, y * 0.4) - 0.5) * 14;
  return { col: [clamp(v * 1.08), clamp(v * 0.94), clamp(v * 0.68)], metal: 0.0, rough: 0.92 };
}

function packHorizontalSheet(frames) {
  const fw = frames[0].w, fh = frames[0].h;
  const sw = fw * frames.length;
  const out = new Uint8Array(sw * fh * 4);
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i].rgba;
    for (let y = 0; y < fh; y++) {
      for (let x = 0; x < fw; x++) {
        const so = (y * fw + x) * 4;
        const doff = (y * sw + i * fw + x) * 4;
        out[doff] = f[so]; out[doff + 1] = f[so + 1]; out[doff + 2] = f[so + 2]; out[doff + 3] = f[so + 3];
      }
    }
  }
  return { w: sw, h: fh, rgba: out };
}

// =========================================================================
// 1. 2026 OIL-PAINTED CHARGING TOURNAMENT KNIGHT & BARDED WARHORSE!
//    Native 260x360 per frame (520x720 supersampled 2x!) x 6 gallop frames
//    in 5 Norman/Saxon heraldic liveries! Sculpted steel great helm, embossed
//    convex heater shield with gleaming GOLDEN SHIELD BOSS, billowing draped
//    silk caparison, riveted steel horse chanfron, gleaming dark eyes, muscular legs!
// =========================================================================
console.log('1. Painting 2026 HD Joust Charging Knight & Destrier Warhorse sheets...');
const LIGHT_JOUST = {
  keyDir: [-0.72, -0.58, 0.55], // golden afternoon sun from upper-left matching joust.jpg fence shadow!
  keyCol: [1.32, 1.22, 0.98],
  fillCol: [0.58, 0.72, 0.92],  // English summer sky fill
  bounceCol: [0.76, 0.64, 0.42], // sunlit sandy dirt track bounce!
  rimCol: [1.0, 0.92, 0.68], rimPow: 2.5, rimStr: 0.44, contrast: 1.08
};
const JOUST_HERALDRY = {
  crimson: { cloth: [148, 28, 28], trim: [224, 178, 72], charge: [236, 224, 198], horse: [94, 52, 30] },
  emerald: { cloth: [32, 102, 54], trim: [226, 182, 74], charge: [238, 226, 196], horse: [76, 46, 28] },
  gold:    { cloth: [164, 108, 26], trim: [242, 206, 102], charge: [132, 24, 24],  horse: [64, 38, 24] },
  violet:  { cloth: [96, 42, 122], trim: [228, 184, 78], charge: [238, 226, 198], horse: [84, 48, 30] },
  royal:   { cloth: [34, 78, 146], trim: [232, 188, 78], charge: [238, 226, 198], horse: [102, 58, 32] }
};

function paintJoustKnightFrame(her, phaseIdx) {
  const W = 520, H = 720; // Supersampled 2x -> downsamples to crisp 260x360!
  const c = new OilCanvas(W, H);
  const ph = (phaseIdx / 6) * Math.PI * 2;
  const bob = Math.sin(ph) * 8;
  const cx = 250; // horse body center slightly left-of-center so shield & helm balance majestically!

  // ---- A. Muscular Galloping Chestnut Destrier Hind & Fore Legs (full gallop stride cycle!) ----
  const lLift = Math.max(0, Math.sin(ph)) * 52;
  const rLift = Math.max(0, Math.sin(ph + Math.PI * 0.82)) * 52;
  const lBack = Math.max(0, Math.sin(ph + 1.6)) * 38;
  const rBack = Math.max(0, Math.sin(ph + 4.4)) * 38;

  // Back hind legs (deeper Z)
  const drawLeg = (hipX, hipY, kneeX, kneeY, hoofX, hoofY, zBase, radTop, radBot) => {
    c.capsule(hipX, hipY, zBase, radTop, kneeX, kneeY, zBase + 6, radTop * 0.72, (x, y) => horseMat(x, y, her.horse));
    c.capsule(kneeX, kneeY, zBase + 6, radTop * 0.68, hoofX, hoofY - 12, zBase + 10, radBot, (x, y) => horseMat(x, y, [her.horse[0] * 0.85, her.horse[1] * 0.85, her.horse[2] * 0.85]));
    // Fetlock & forged iron-shod dark hoof
    c.ellipsoid(hoofX, hoofY - 4, zBase + 14, radBot * 1.18, 13, 14, (x, y) => ({ col: [34, 28, 24], metal: 0.15, rough: 0.55 }));
    c.ellipsoid(hoofX, hoofY + 4, zBase + 16, radBot * 1.1, 6, 8, (x, y) => steelMat(x, y, 0, 0, 1, [110, 114, 120]));
  };
  drawLeg(cx - 88, 520 + bob, cx - 102, 588 - lBack * 0.6, cx - 94, 658 - lBack, 18, 22, 13);
  drawLeg(cx + 82, 520 + bob, cx + 96, 588 - rBack * 0.6, cx + 88, 658 - rBack, 18, 22, 13);
  // Powerful forelegs driving straight toward the viewer!
  drawLeg(cx - 56, 495 + bob, cx - 64, 578 - lLift * 0.75, cx - 54, 668 - lLift, 52, 26, 15);
  drawLeg(cx + 46, 495 + bob, cx + 56, 578 - rLift * 0.75, cx + 44, 668 - rLift, 52, 26, 15);

  // ---- B. Sweeping Draped Silk Heraldic Horse Caparison (sculpted billowing cloth folds + gilded trim!) ----
  const flutterL = Math.sin(ph + 0.5) * 14;
  const flutterR = Math.cos(ph) * 12;
  const capPts = [
    [cx - 96, 344 + bob], [cx + 96, 344 + bob],
    [cx + 124 + flutterR * 0.4, 445 + bob], [cx + 114 + flutterR, 582 + bob],
    [cx + 58, 594 + bob], [cx, 608 + bob], [cx - 58, 594 + bob],
    [cx - 118 + flutterL, 580 + bob], [cx - 124 + flutterL * 0.4, 445 + bob]
  ];
  c.polygon(capPts, 64, 48, (x, y, u, v, nx, ny, nz, zv, ed) => {
    // Sculpt deep vertical draped silk folds catching golden afternoon sun!
    const foldWave = Math.sin((u - 0.5) * Math.PI * 5.2 + Math.sin(v * 3.1 + ph) * 0.4);
    const foldZ = foldWave * 9 * v;
    const isTrim = ed < 11 || Math.abs(u - 0.5) < 0.045;
    if (isTrim) {
      const gm = goldMat(x, y);
      return { ...gm, z: zv + foldZ + 2, nx: nx + foldWave * 0.25, ny, nz };
    }
    const cm = clothMat(x, y, her.cloth, 0.34, nx, ny, nz);
    return { ...cm, z: zv + foldZ, nx: cm.nx + foldWave * 0.32 };
  });

  // ---- C. Arched Muscular Warhorse Neck, Armored Steel Chanfron, Gleaming Dark Eyes & Gilded Bridle ----
  const hx = cx - 44, hy = 358 + bob;
  // Arched silk-barded neck rising behind horse head
  c.capsule(cx - 14, 378 + bob, 82, 54, hx + 6, hy - 22, 92, 38, (x, y, t, side, nx, ny, nz) => clothMat(x, y, her.cloth, 0.22, nx, ny, nz));
  // Alert leather/velvet horse ears
  c.capsule(hx - 26, hy - 52, 108, 12, hx - 36, hy - 96, 110, 5, (x, y) => clothMat(x, y, her.cloth, 0.15));
  c.capsule(hx + 24, hy - 52, 108, 12, hx + 34, hy - 96, 110, 5, (x, y) => clothMat(x, y, her.cloth, 0.15));
  // Sculpted destrier head & muzzle
  c.ellipsoid(hx, hy - 8, 106, 40, 62, 46, (x, y, lx, ly, nx, ny, nz) => {
    if (ly > 0.32) return horseMat(x, y, [her.horse[0] * 0.72, her.horse[1] * 0.72, her.horse[2] * 0.72]); // velvety muzzle!
    return clothMat(x, y, her.cloth, 0.12, nx, ny, nz);
  }, -0.06);
  // Nostrils & velvet snout detail
  c.ellipsoid(hx - 14, hy + 34, 144, 7, 10, 5, () => ({ col: [22, 14, 12], metal: 0, rough: 0.9 }));
  c.ellipsoid(hx + 12, hy + 34, 144, 7, 10, 5, () => ({ col: [22, 14, 12], metal: 0, rough: 0.9 }));
  // Gleaming dark destrier eyes peering through brass-rimmed caparison eye-holes (NO ALPHA HOLES!)
  for (const ex of [hx - 24, hx + 20]) {
    c.ellipsoid(ex, hy - 14, 142, 11, 12, 8, (x, y) => goldMat(x, y)); // brass eyelet ring
    c.ellipsoid(ex, hy - 14, 148, 7.5, 8.5, 7, (x, y, lx, ly) => {
      const catchlight = Math.hypot(lx + 0.35, ly + 0.35) < 0.32;
      return { col: catchlight ? [246, 240, 224] : [24, 16, 12], metal: 0.1, rough: 0.15 };
    });
  }
  // Forged steel fluted Chanfron face armor plate down the bridge of the horse's nose!
  const chanPts = [[hx - 20, hy - 56], [hx + 20, hy - 56], [hx + 16, hy + 18], [hx, hy + 36], [hx - 16, hy + 18]];
  c.polygon(chanPts, 142, 22, (x, y, u, v, nx, ny, nz, zv) => {
    const ridge = (u - 0.5) * 1.4;
    return { ...steelMat(x, y, ridge, ny, nz, [190, 198, 208]), nx: nx + ridge * 0.55, z: zv + (1 - Math.abs(u - 0.5) * 2) * 8 };
  });
  // Gilded steel forehead spike & plume on chanfron
  c.capsule(hx, hy - 66, 152, 9, hx - 4, hy - 110, 148, 3, (x, y) => clothMat(x, y, her.trim, 0.25));
  c.ellipsoid(hx, hy - 22, 166, 9, 9, 12, (x, y) => goldMat(x, y));
  // Stitched leather reins & brass bit rings sweeping back to the knight's gauntleted hand!
  c.capsule(hx - 24, hy + 28, 148, 5, cx + 10, 326 + bob, 140, 5, (x, y) => leatherMat(x, y));
  c.capsule(hx + 22, hy + 28, 150, 5, cx + 36, 322 + bob, 152, 5, (x, y) => leatherMat(x, y));
  c.ellipsoid(hx - 25, hy + 28, 154, 7, 7, 6, (x, y) => goldMat(x, y));
  c.ellipsoid(hx + 23, hy + 28, 154, 7, 7, 6, (x, y) => goldMat(x, y));

  // ---- D. Armored Knight Torso, Riveted Steel Pauldrons, Chainmail & Flowing Plume ----
  const kx = cx + 22, ky = 248 + bob;
  // Wind-whipped golden/crimson silk crest plume streaming behind helm
  const pWave = Math.sin(ph + 1.2) * 16;
  const plumePts = [
    [kx - 8, ky - 146], [kx + 46, ky - 188 + pWave * 0.5], [kx + 112, ky - 140 + pWave],
    [kx + 92, ky - 104 + pWave * 0.8], [kx + 38, ky - 118], [kx + 6, ky - 110]
  ];
  c.polygon(plumePts, 44, 18, (x, y, u, v, nx, ny, nz) => clothMat(x, y, her.trim, 0.35, nx, ny, nz));

  // Knight armored saddle leg & steel greave hugging horse flank (right side)
  c.capsule(kx + 66, 336 + bob, 82, 26, kx + 76, 442 + bob, 88, 22, (x, y, t, s, nx, ny, nz) => steelMat(x, y, nx, ny, nz, [145, 152, 160]));
  c.capsule(kx + 76, 442 + bob, 88, 20, kx + 66, 514 + bob, 92, 16, (x, y) => leatherMat(x, y, [56, 36, 22]));

  // Broad armored chest & heraldic surcoat
  c.ellipsoid(kx, ky + 14, 96, 86, 86, 54, (x, y, lx, ly, nx, ny, nz) => clothMat(x, y, her.cloth, 0.2, nx, ny, nz));
  // Layered articulated steel shoulder pauldrons with brass trim!
  for (const sx of [-74, 74]) {
    c.ellipsoid(kx + sx, ky - 22, 114, 38, 34, 34, (x, y, lx, ly, nx, ny, nz) => {
      if (Math.abs(ly - 0.65) < 0.16) return goldMat(x, y);
      return steelMat(x, y, nx, ny, nz, [176, 184, 194]);
    }, sx < 0 ? -0.25 : 0.25);
  }

  // ---- E. Sculpted Forged Steel Great Helm (bevelled ridge, visor eye slit, brass cross reinforcement, breath holes!) ----
  const helmPts = [
    [kx - 42, ky - 134], [kx, ky - 150], [kx + 42, ky - 134],
    [kx + 46, ky - 46], [kx, ky - 34], [kx - 46, ky - 46]
  ];
  c.polygon(helmPts, 126, 48, (x, y, u, v, nx, ny, nz, zv) => {
    const cxu = (u - 0.5) * 2; // -1..+1 across helm cylinder
    const cylNx = Math.sin(cxu * 1.25);
    const cylNz = Math.cos(cxu * 1.25);
    const cylZ = zv + (1 - Math.abs(cxu)) * 22;
    // Deep recessed visor eye-slit
    if (v > 0.36 && v < 0.45 && Math.abs(cxu) < 0.78 && Math.abs(cxu) > 0.08) {
      return { col: [12, 10, 10], nx: 0, ny: 0, nz: 1, z: cylZ - 8, metal: 0, rough: 0.95 };
    }
    // Breathing holes on lower face-plate
    if (v > 0.56 && v < 0.84 && Math.abs(cxu) > 0.20 && Math.abs(cxu) < 0.74) {
      const gx = ((u * 12) % 1) - 0.5, gy = ((v * 14) % 1) - 0.5;
      if (gx * gx + gy * gy < 0.065) {
        return { col: [14, 12, 12], nx: 0, ny: 0, nz: 1, z: cylZ - 6, metal: 0, rough: 0.95 };
      }
    }
    // Embossed gilded brass vertical & brow cross reinforcement!
    if (Math.abs(cxu) < 0.10 || (v > 0.29 && v < 0.37 && Math.abs(cxu) < 0.85)) {
      return { ...goldMat(x, y), nx: cylNx, ny: ny * 0.4, nz: cylNz, z: cylZ + 4 };
    }
    const sm = steelMat(x, y, cylNx, ny * 0.4, cylNz, [186, 194, 204]);
    return { ...sm, nx: cylNx, ny: ny * 0.4, nz: cylNz, z: cylZ };
  });

  // ---- F. Rival's Couched Ash Lance extending menacingly forward from his right arm! ----
  c.capsule(kx - 76, ky + 4, 126, 18, kx - 154, ky + 66, 185, 8, (x, y) => oakMat(x, y, true, 1.0));
  c.ellipsoid(kx - 156, ky + 68, 190, 9, 9, 12, (x, y) => steelMat(x, y, 0, 0, 1, [232, 238, 246]));
  c.ellipsoid(kx - 96, ky + 20, 148, 28, 26, 22, (x, y, lx, ly, nx, ny, nz) => steelMat(x, y, nx, ny, nz, [175, 184, 194]));

  // ---- G. HERO FOCAL POINT: Sculpted Convex Heraldic Heater Shield with Gleaming GOLDEN SHIELD BOSS! ----
  const sx = kx + 42, sy = ky + 26;
  const shieldPts = [
    [sx - 76, sy - 84], [sx + 76, sy - 84],
    [sx + 72, sy + 10], [sx + 52, sy + 64], [sx, sy + 96],
    [sx - 52, sy + 64], [sx - 72, sy + 10]
  ];
  c.polygon(shieldPts, 152, 34, (x, y, u, v, nx, ny, nz, zv, ed) => {
    const lx = (u - 0.5) * 2, ly = (v - 0.5) * 2;
    const curveNx = lx * 0.55;
    const curveZ = zv + (1 - lx * lx * 0.65) * 16;
    // Forged gilded bronze shield rim & rivets
    if (ed < 11) {
      return { ...goldMat(x, y), nx: curveNx + nx * 0.5, ny: ny * 0.5, nz, z: curveZ + 4 };
    }
    // Painted diagonal St. Andrew's Saltire Cross (weathered tournament paint with wood-grain!)
    const onSaltire = Math.abs(lx - ly * 0.96) < 0.24 || Math.abs(lx + ly * 0.96) < 0.24;
    const baseRgb = onSaltire ? her.charge : her.cloth;
    const grain = (fbm(x * 0.08, y * 0.22, 3) - 0.5) * 20;
    const scuff = vnoise(x * 0.3, y * 0.3) > 0.84 ? -22 : 0; // battle-worn tournament scuffs!
    return {
      col: [clamp(baseRgb[0] + grain + scuff), clamp(baseRgb[1] + grain + scuff), clamp(baseRgb[2] + grain + scuff)],
      nx: curveNx, ny: ly * 0.15, nz: Math.sqrt(Math.max(0.1, 1 - curveNx * curveNx)),
      z: curveZ, metal: 0.06, rough: 0.68
    };
  });
  // Gleaming Embossed 3D GOLDEN SHIELD BOSS right at the center of the shield (THE SWEET-SPOT TARGET!)
  c.ellipsoid(sx, sy - 4, 198, 28, 28, 12, (x, y, lx, ly) => {
    const r = Math.hypot(lx, ly);
    if (r > 0.72) return steelMat(x, y, lx, ly, 0.5, [92, 74, 42]); // dark recessed collar ring
    return goldMat(x, y);
  });
  c.ellipsoid(sx, sy - 4, 204, 19, 19, 22, (x, y) => goldMat(x, y));

  return c.render(LIGHT_JOUST, true);
}

for (const [hName, her] of Object.entries(JOUST_HERALDRY)) {
  const frames = [];
  for (let i = 0; i < 6; i++) frames.push(paintJoustKnightFrame(her, i));
  const sheet = packHorizontalSheet(frames);
  writePng(path.join(OUT_HD, `joust_knight_${hName}.png`), sheet.w, sheet.h, sheet.rgba);
  console.log(`   wrote joust_knight_${hName}.png (${sheet.w}x${sheet.h})`);
}

// =========================================================================
// 2. 2026 OIL-PAINTED MIDNIGHT CASTLE RAID SWORDSMEN (HERO, GUARD, CAPTAIN!)
//    Native 260x260 per frame (520x520 supersampled 2x!) bathed in silver moonlight
//    & warm Rembrandt stairwell torchlight matching courtyard.jpg!
//    Sword is ALWAYS firmly gripped in the duelist's gauntleted hand!
// =========================================================================
console.log('2. Painting 2026 HD Midnight Raid Duelist sheets (Hero, Guard, Captain)...');
const LIGHT_COURTYARD = {
  keyDir: [0.42, -0.78, 0.46], // cool silver crescent moon from top-center-right
  keyCol: [0.84, 0.94, 1.18],
  fillCol: [0.32, 0.42, 0.64],
  bounceCol: [0.34, 0.30, 0.28],
  torchDir: [-0.88, -0.22, 0.44], // warm crackling wall torch on courtyard stairwell (left)!
  torchCol: [1.35, 0.78, 0.28],
  rimCol: [0.76, 0.90, 1.0], rimPow: 2.4, rimStr: 0.52, contrast: 1.12
};

function paintDuelistFrame(role, poseName) {
  const W = 520, H = 520; // -> crisp 260x260 per frame!
  const c = new OilCanvas(W, H);
  const isEnemy = role !== 'hero';
  const dir = isEnemy ? -1 : 1; // hero faces RIGHT (+1), Norman guard faces LEFT (-1)

  const tunicRgb = role === 'hero' ? [38, 72, 128] : role === 'captain' ? [104, 38, 124] : [142, 30, 32];
  const cloakRgb = role === 'hero' ? [28, 42, 68] : role === 'captain' ? [52, 20, 62] : [64, 18, 22];

  // Pose joint kinematics (grounded natural fencing stances — boots anchored at floorY = 486!)
  const P = {
    idle:    { lean: 0.08, stride: 46, lunge: 0,   drop: 0,  armAng: -0.35, swAng: -0.52, offAng: 0.45, dead: false },
    walk1:   { lean: 0.12, stride: 68, lunge: 10,  drop: 6,  armAng: -0.30, swAng: -0.46, offAng: 0.62, dead: false },
    walk2:   { lean: 0.15, stride: 26, lunge: -6,  drop: 2,  armAng: -0.38, swAng: -0.58, offAng: 0.30, dead: false },
    windup:  { lean: -0.14, stride: 54, lunge: -20, drop: 4, armAng: -1.62, swAng: -2.10, offAng: 0.85, dead: false },
    parry:   { lean: -0.06, stride: 58, lunge: -8,  drop: 8, armAng: -0.92, swAng: -1.42, offAng: 0.55, dead: false },
    strike:  { lean: 0.28, stride: 96, lunge: 48,  drop: 24, armAng: 0.04,  swAng: 0.02,  offAng: -0.55, dead: false },
    hurt:    { lean: -0.34, stride: 62, lunge: -30, drop: 18, armAng: 0.55, swAng: 0.95,  offAng: -0.85, dead: false },
    stunned: { lean: -0.30, stride: 56, lunge: -26, drop: 16, armAng: 0.72, swAng: 1.15,  offAng: -0.75, dead: false },
    dead:    { lean: -1.48, stride: 30, lunge: -10, drop: 180, armAng: 0.25, swAng: 0.12, offAng: -0.3, dead: true }
  }[poseName] || { lean: 0.08, stride: 46, lunge: 0, drop: 0, armAng: -0.35, swAng: -0.52, offAng: 0.45, dead: false };

  const floorY = 486;
  const cx = 256 + dir * P.lunge;
  const hipX = cx, hipY = (P.dead ? floorY - 38 : floorY - 196 + P.drop);

  // Helper to transform local torso-relative coords with dir + lean
  const L = (lx, ly) => {
    const a = P.lean * dir;
    const ca = Math.cos(a), sa = Math.sin(a);
    const rx = lx * dir;
    return [hipX + rx * ca - ly * sa, hipY + rx * sa + ly * ca];
  };

  if (P.dead) {
    // Collapsed prone knight on the cobblestones (with sword lying beside his gauntleted hand!)
    c.capsule(cx - dir * 130, floorY - 26, 42, 28, cx + dir * 95, floorY - 22, 46, 26, (x, y) => clothMat(x, y, tunicRgb, 0.25));
    c.capsule(cx - dir * 135, floorY - 24, 52, 22, cx - dir * 60, floorY - 24, 54, 24, (x, y) => leatherMat(x, y, [48, 32, 22]));
    c.ellipsoid(cx + dir * 108, floorY - 28, 56, 28, 24, 24, (x, y, lx, ly, nx, ny, nz) => steelMat(x, y, nx, ny, nz));
    c.capsule(cx + dir * 30, floorY - 16, 62, 7, cx + dir * 175, floorY - 14, 62, 4, (x, y) => steelMat(x, y, 0, -0.5, 0.85, [215, 224, 234]));
    return c.render(LIGHT_COURTYARD, true);
  }

  // ---- A. Billowing Heavy Wool Cloak behind the duelist ----
  const [shX, shY] = L(-16, -124);
  const cloakPts = [
    [shX, shY], [shX - dir * 82, shY + 110], [shX - dir * 104, floorY - 34],
    [shX - dir * 24, floorY - 46], [hipX - dir * 10, hipY + 26]
  ];
  c.polygon(cloakPts, 24, 22, (x, y, u, v, nx, ny, nz) => clothMat(x, y, cloakRgb, 0.35, nx, ny, nz));

  // ---- B. Articulated Armored Legs & Leather Riding Boots firmly planted on stones ----
  const backFootX = hipX - dir * P.stride * 0.95;
  const frontFootX = hipX + dir * P.stride * 1.05;
  const backKneeX = (hipX + backFootX) * 0.5 - dir * 6, backKneeY = (hipY + floorY) * 0.52;
  const frontKneeX = (hipX + frontFootX) * 0.5 + dir * 24, frontKneeY = (hipY + floorY) * 0.48;

  // Back leg
  c.capsule(hipX - dir * 12, hipY + 8, 42, 22, backKneeX, backKneeY, 46, 17, (x, y) => chainmailMat(x, y, 0, 0, 1));
  c.capsule(backKneeX, backKneeY, 46, 16, backFootX, floorY - 14, 48, 13, (x, y) => leatherMat(x, y, [46, 30, 20]));
  c.capsule(backFootX - dir * 8, floorY - 10, 50, 11, backFootX + dir * 24, floorY - 8, 52, 9, (x, y) => leatherMat(x, y, [38, 24, 16]));
  // Front leg with riveted steel knee cop & greave!
  c.capsule(hipX + dir * 12, hipY + 8, 66, 24, frontKneeX, frontKneeY, 72, 19, (x, y) => chainmailMat(x, y, 0, 0, 1));
  c.ellipsoid(frontKneeX + dir * 4, frontKneeY, 88, 16, 15, 14, (x, y, lx, ly, nx, ny, nz) => steelMat(x, y, nx, ny, nz));
  c.capsule(frontKneeX, frontKneeY, 72, 17, frontFootX, floorY - 14, 74, 14, (x, y) => leatherMat(x, y, [54, 34, 22]));
  c.capsule(frontFootX - dir * 8, floorY - 10, 76, 12, frontFootX + dir * 26, floorY - 8, 78, 9, (x, y) => leatherMat(x, y, [44, 28, 18]));

  // ---- C. Back Off-Hand Arm & Buckler Shield ----
  const [backShX, backShY] = L(-18, -112);
  const offElbX = backShX - dir * Math.cos(P.offAng) * 52, offElbY = backShY + Math.sin(P.offAng) * 52 + 28;
  c.capsule(backShX, backShY, 44, 16, offElbX, offElbY, 48, 13, (x, y) => chainmailMat(x, y, 0, 0, 1));
  c.ellipsoid(offElbX - dir * 10, offElbY + 12, 54, 22, 34, 14, (x, y, lx, ly, nx, ny, nz) => {
    return Math.hypot(lx, ly) > 0.82 ? goldMat(x, y) : steelMat(x, y, nx, ny, nz, [95, 102, 112]);
  });

  // ---- D. Surcoat Torso, Leather Sword Belt & Steel Pauldron ----
  const [chestX, chestY] = L(2, -74);
  const [neckX, neckY] = L(4, -134);
  c.capsule(hipX, hipY + 18, 68, 42, chestX, chestY - 38, 74, 44, (x, y, t, side, nx, ny, nz) => {
    if (Math.abs(t - 0.16) < 0.09) return Math.abs(side) < 0.25 ? goldMat(x, y) : leatherMat(x, y, [54, 30, 16]); // sword belt + brass buckle!
    if (Math.abs(side) < 0.12 && t > 0.25) return goldMat(x, y); // embroidered vertical gold trim
    return clothMat(x, y, tunicRgb, 0.26, nx, ny, nz);
  });
  // Draped surcoat skirt over hips
  const skirtPts = [[hipX - 42, hipY + 2], [hipX + 42, hipY + 2], [hipX + 48, hipY + 62], [hipX - 48, hipY + 62]];
  c.polygon(skirtPts, 76, 24, (x, y, u, v, nx, ny, nz, zv, ed) => (ed < 6 ? goldMat(x, y) : clothMat(x, y, tunicRgb, 0.30, nx, ny, nz)));
  // Chainmail coif mantle over shoulders
  c.ellipsoid(neckX, neckY + 14, 92, 42, 24, 26, (x, y, lx, ly, nx, ny, nz) => chainmailMat(x, y, nx, ny, nz));

  // ---- E. Sculpted Chiaroscuro Head & Medieval Helmet / Hood ----
  const [headX, headY] = L(8, -166);
  if (role === 'hero') {
    // Noble Saxon Knight (Wilfred): chainmail coif + warm torchlit chiseled face profile + dark Saxon hair & trim beard!
    c.ellipsoid(headX - dir * 4, headY, 96, 30, 34, 32, (x, y, lx, ly, nx, ny, nz) => chainmailMat(x, y, nx, ny, nz));
    c.ellipsoid(headX + dir * 10, headY + 2, 114, 20, 25, 22, (x, y, lx, ly) => {
      const f = (fbm(x * 0.14, y * 0.14, 2) - 0.5) * 16;
      if (ly > 0.35) return { col: [64 + f * 0.5, 42 + f * 0.4, 28], metal: 0.02, rough: 0.85 }; // trim beard
      return { col: [clamp(206 + f), clamp(156 + f * 0.8), clamp(122 + f * 0.6)], metal: 0.02, rough: 0.70 };
    });
    // Feathered crimson-gold Saxon cap / steel brow circlet
    c.ellipsoid(headX - dir * 2, headY - 22, 118, 32, 16, 24, (x, y, lx, ly, nx, ny, nz) => clothMat(x, y, [138, 34, 30], 0.2, nx, ny, nz), -0.18 * dir);
    c.capsule(headX - dir * 12, headY - 34, 122, 7, headX - dir * 56, headY - 58, 116, 3, (x, y) => goldMat(x, y));
  } else {
    // Norman Guard / Captain: forged conical steel Spangenhelm with gleaming brow band, nasal guard & riveted mail aventail!
    c.ellipsoid(headX, headY + 4, 98, 28, 32, 30, (x, y, lx, ly, nx, ny, nz) => chainmailMat(x, y, nx, ny, nz));
    // Face slit in shadow beneath helm
    c.ellipsoid(headX + dir * 12, headY + 4, 114, 15, 16, 16, (x, y) => ({ col: [176, 134, 108], metal: 0.02, rough: 0.72 }));
    // Conical steel dome
    const helmPts = [
      [headX - 32, headY - 6], [headX - 24, headY - 38], [headX, headY - 64],
      [headX + 24, headY - 38], [headX + 32, headY - 6]
    ];
    c.polygon(helmPts, 118, 32, (x, y, u, v, nx, ny, nz) => {
      if (v > 0.78) return role === 'captain' ? goldMat(x, y) : steelMat(x, y, nx, ny, nz, [146, 154, 164]);
      return steelMat(x, y, (u - 0.5) * 1.4, ny, nz, role === 'captain' ? [196, 192, 178] : [172, 182, 194]);
    });
    // Steel nasal guard
    c.capsule(headX + dir * 22, headY - 12, 146, 4.5, headX + dir * 24, headY + 14, 146, 3.5, (x, y) => steelMat(x, y, 0, 0, 1, [204, 212, 222]));
    if (role === 'captain') {
      c.capsule(headX - dir * 4, headY - 62, 130, 9, headX - dir * 48, headY - 82, 120, 4, (x, y) => goldMat(x, y));
    }
  }

  // ---- F. Foreground Armored Sword Arm + Firmly-Gripped Forged Medieval Broadsword! ----
  const [fShX, fShY] = L(14, -108);
  // Steel shoulder pauldron
  c.ellipsoid(fShX, fShY, 112, 24, 22, 22, (x, y, lx, ly, nx, ny, nz) => (role === 'captain' && ly > 0.5 ? goldMat(x, y) : steelMat(x, y, nx, ny, nz)));
  const elbX = fShX + dir * Math.cos(P.armAng) * 56, elbY = fShY + Math.sin(P.armAng) * 56 + 18;
  const handX = elbX + dir * Math.cos(P.armAng * 0.65) * 58, handY = elbY + Math.sin(P.armAng * 0.65) * 58;

  c.capsule(fShX, fShY, 102, 16, elbX, elbY, 108, 14, (x, y) => chainmailMat(x, y, 0, 0, 1));
  c.capsule(elbX, elbY, 108, 14, handX, handY, 118, 11, (x, y, t, s, nx, ny, nz) => steelMat(x, y, nx, ny, nz, [162, 170, 180]));
  // Gauntleted fist gripping sword hilt (ALWAYS ATTACHED!)
  c.ellipsoid(handX, handY, 126, 13, 12, 13, (x, y, lx, ly, nx, ny, nz) => steelMat(x, y, nx, ny, nz, [154, 162, 172]));

  // Medieval Broadsword: brass pommel, leather grip, curved gilded quillons, fuller gleaming steel blade!
  const swCos = Math.cos(P.swAng) * dir, swSin = Math.sin(P.swAng);
  const pxS = -swSin, pyS = swCos;
  const pomX = handX - swCos * 26, pomY = handY - swSin * 26;
  const grdX = handX + swCos * 18, grdY = handY + swSin * 18;
  const tipX = handX + swCos * 176, tipY = handY + swSin * 176;

  c.ellipsoid(pomX, pomY, 124, 9, 9, 9, (x, y) => goldMat(x, y));
  c.capsule(pomX, pomY, 122, 5.5, grdX, grdY, 124, 5.5, (x, y) => leatherMat(x, y, [62, 34, 18]));
  // Curved brass crossguard
  c.capsule(grdX - pxS * 26, grdY - pyS * 26, 128, 4.5, grdX + pxS * 26, grdY + pyS * 26, 128, 4.5, (x, y) => goldMat(x, y));
  // Tapered mirror-honed steel broadsword blade with central fuller groove!
  c.capsule(grdX, grdY, 126, 8.5, tipX, tipY, 128, 2.2, (x, y, t, side, nx, ny, nz) => {
    const fuller = Math.abs(side) < 0.26 && t < 0.75 ? -36 : 0;
    const edgeBevel = Math.abs(side) > 0.65 ? 34 : 0;
    return steelMat(x, y, nx, ny, nz, [clamp(210 + fuller + edgeBevel), clamp(218 + fuller + edgeBevel), clamp(232 + fuller + edgeBevel)]);
  });

  return c.render(LIGHT_COURTYARD, true);
}

const HERO_NAMES = ['idle', 'walk1', 'walk2', 'parry', 'strike', 'hurt', 'dead'];
const GUARD_NAMES = ['idle', 'walk1', 'walk2', 'windup', 'strike', 'parry', 'stunned', 'dead'];

writePng(path.join(OUT_HD, 'sword_hero.png'), ...Object.values(packHorizontalSheet(HERO_NAMES.map(p => paintDuelistFrame('hero', p)))));
writePng(path.join(OUT_HD, 'sword_guard.png'), ...Object.values(packHorizontalSheet(GUARD_NAMES.map(p => paintDuelistFrame('guard', p)))));
writePng(path.join(OUT_HD, 'sword_captain.png'), ...Object.values(packHorizontalSheet(GUARD_NAMES.map(p => paintDuelistFrame('captain', p)))));
console.log('   wrote sword_hero.png, sword_guard.png, sword_captain.png');

// =========================================================================
// 3. 2026 OIL-PAINTED WEATHERED OAK CATAPULT (SEPARATE CHASSIS + EMPTY THROWING ARM
//    SO BOULDER / GREEK FIRE / PLAGUE ACTUALLY LEAVES THE CUP ON RELEASE!)
//    + HIGH-RES STORMY GRANITE BOULDER & CLOAKED SAXON SIEGE MASTER!
// =========================================================================
console.log('3. Painting 2026 HD Storm-Lit Oak Catapult, Throwing Arm, Boulder & Siege Master...');
const LIGHT_SIEGE = {
  keyDir: [0.42, -0.82, 0.44], // storm cloud break sunlight from upper-right matching siege.jpg sunbeams!
  keyCol: [1.18, 1.15, 1.02],
  fillCol: [0.54, 0.62, 0.66], // overcast slate-grey sky
  bounceCol: [0.44, 0.50, 0.30], // wet green hillside bounce!
  rimCol: [0.95, 0.94, 0.82], rimPow: 2.5, rimStr: 0.42, contrast: 1.10
};

// Paint Catapult in 4 states:
//   frame 0: loaded/cranked arm (empty wooden spoon cup ready for dynamic ammo!)
//   frame 1: mid-whip arm rising
//   frame 2: vertical upright RELEASED arm against padded crossbar!
function paintCatapultFrame(armState) {
  const W = 680, H = 560; // -> crisp 340x280 per frame!
  const c = new OilCanvas(W, H);
  const cx = 340, by = 508;

  // Helper for iron-banded weathered English oak beam
  const beam = (x0, y0, z0, x1, y1, z1, r, dark = 1.0) => {
    const alongX = Math.abs(x1 - x0) >= Math.abs(y1 - y0);
    c.capsule(x0, y0, z0, r, x1, y1, z1, r, (x, y, t, s, nx, ny, nz) => {
      if (t < 0.08 || t > 0.92) return steelMat(x, y, nx, ny, nz, [84, 88, 92]); // forged iron corner brackets!
      return oakMat(x, y, alongX, dark);
    });
  };
  // Heavy iron-rimmed spoked medieval cartwheel (3/4 perspective foreshortened from behind!)
  const wheel = (wx, wy, wz, rx, ry, dark = 1.0) => {
    c.ellipsoid(wx, wy, wz, rx, ry, 18, (x, y, lx, ly, nx, ny, nz) => {
      const r = Math.hypot(lx, ly);
      if (r > 0.78) return steelMat(x, y, nx, ny, nz, [76, 80, 84]); // forged iron tire rim!
      if (r < 0.28) return steelMat(x, y, nx, ny, nz, [96, 100, 106]); // iron axle hub
      const ang = Math.atan2(ly, lx);
      const spoke = Math.abs(Math.sin(ang * 4)) < 0.24;
      if (spoke || r > 0.62) return oakMat(x, y, false, dark * 0.9);
      return null; // hollow gaps between spokes!
    });
  };

  // Far front wheels (deeper toward fortress!)
  wheel(cx - 166, by - 96, 36, 22, 54, 0.72);
  wheel(cx + 166, by - 96, 36, 22, 54, 0.72);

  // Perspective trapezoidal oak sled rails converging slightly toward the castle!
  beam(cx - 196, by - 24, 118, cx - 142, by - 116, 48, 22, 0.95);
  beam(cx + 196, by - 24, 118, cx + 142, by - 116, 48, 22, 0.95);
  // Heavy cross sleepers & wooden deck planks
  beam(cx - 154, by - 110, 52, cx + 154, by - 110, 52, 18, 0.85);
  beam(cx - 178, by - 66, 86, cx + 178, by - 66, 86, 20, 0.92);
  beam(cx - 210, by - 22, 126, cx + 210, by - 22, 126, 24, 1.0);

  // Massive twisted hemp torsion rope skein stretched tightly between the oak side rails!
  for (let row = -14; row <= 14; row += 10) {
    c.capsule(cx - 152, by - 88 + row, 76, 11, cx + 152, by - 88 + row, 76, 11, (x, y) => ropeMat(x, y));
  }
  // Iron ratchet winch wheels on sides of torsion skein
  for (const sx of [-160, 160]) {
    c.ellipsoid(cx + sx, by - 88, 88, 16, 24, 14, (x, y, lx, ly, nx, ny, nz) => steelMat(x, y, nx, ny, nz, [82, 86, 92]));
  }

  // Tall upright timber gallows A-frame + riveted leather-padded stop cushion crossbar!
  beam(cx - 144, by - 114, 62, cx - 134, by - 268, 66, 20, 0.96);
  beam(cx + 144, by - 114, 62, cx + 134, by - 268, 66, 20, 0.96);
  // Diagonal buttress struts supporting the uprights
  beam(cx - 186, by - 36, 108, cx - 136, by - 240, 68, 15, 0.92);
  beam(cx + 186, by - 36, 108, cx + 136, by - 240, 68, 15, 0.92);
  // Top stop crossbar
  beam(cx - 156, by - 258, 72, cx + 156, by - 258, 72, 22, 1.0);
  // Stitched heavy ox-hide leather shock cushion lashed around center of stop crossbar!
  c.capsule(cx - 72, by - 258, 86, 28, cx + 72, by - 258, 86, 28, (x, y, t) => {
    const lash = Math.abs(((t * 6) % 1) - 0.5) < 0.08;
    return lash ? ropeMat(x, y) : leatherMat(x, y, [88, 68, 52]);
  });

  // ---- SWINGING OAK THROWING ARM + HOLLOW IRON-BANDED LAUNCH SPOON (EMPTY CUP!) ----
  if (armState === 0) {
    // Cranked back toward viewer, cup resting low & ready at (cx, by - 112)
    c.capsule(cx, by - 88, 92, 16, cx, by - 148, 168, 15, (x, y) => oakMat(x, y, false, 1.05));
    // Hollow iron-banded wooden launch cup!
    c.ellipsoid(cx, by - 156, 174, 46, 28, 22, (x, y, lx, ly, nx, ny, nz) => {
      const r = Math.hypot(lx, ly);
      if (r > 0.78) return steelMat(x, y, nx, ny, nz, [82, 86, 92]);
      return oakMat(x, y, true, 0.65 + r * 0.35);
    });
    // Tension winch rope pulling cup back to rear windlass
    c.capsule(cx, by - 134, 154, 5, cx, by - 24, 146, 5, (x, y) => ropeMat(x, y));
  } else if (armState === 1) {
    // Mid-whip surging upward!
    c.capsule(cx, by - 88, 92, 16, cx, by - 294, 126, 14, (x, y) => oakMat(x, y, false, 1.06));
    c.ellipsoid(cx, by - 306, 134, 40, 26, 20, (x, y, lx, ly, nx, ny, nz) => (Math.hypot(lx, ly) > 0.78 ? steelMat(x, y, nx, ny, nz, [82, 86, 92]) : oakMat(x, y, true, 0.75)));
  } else {
    // FULL VERTICAL RELEASE slamming hard against the padded stop crossbar!
    c.capsule(cx, by - 88, 92, 16, cx, by - 434, 102, 13, (x, y) => oakMat(x, y, false, 1.08));
    c.ellipsoid(cx, by - 452, 110, 38, 30, 18, (x, y, lx, ly, nx, ny, nz) => (Math.hypot(lx, ly) > 0.76 ? steelMat(x, y, nx, ny, nz, [86, 90, 96]) : oakMat(x, y, true, 0.72)));
  }

  // Heavy foreground rear cartwheels (closer to camera!)
  wheel(cx - 218, by - 36, 148, 28, 68, 1.0);
  wheel(cx + 218, by - 36, 148, 28, 68, 1.0);

  return c.render(LIGHT_SIEGE, true);
}

writePng(path.join(OUT_HD, 'siege_catapult.png'), ...Object.values(packHorizontalSheet([0, 1, 2].map(s => paintCatapultFrame(s)))));

// Paint a razor-crisp, storm-lit, rain-cloaked Saxon Siege Commander standing beside the catapult (3/4 rear view watching the fortress!)
{
  const W = 280, H = 440; // -> crisp 140x220!
  const c = new OilCanvas(W, H);
  const cx = 140, fy = 412;
  // Boots & leather greaves
  c.capsule(cx - 24, fy - 110, 48, 19, cx - 30, fy - 12, 52, 15, (x, y) => leatherMat(x, y, [46, 32, 22]));
  c.capsule(cx + 24, fy - 110, 48, 19, cx + 30, fy - 12, 52, 15, (x, y) => leatherMat(x, y, [46, 32, 22]));
  // Royal-blue Saxon surcoat over chainmail hauberk (rear 3/4 view matching siege.png heritage!)
  const tunicPts = [[cx - 46, fy - 270], [cx + 46, fy - 270], [cx + 58, fy - 114], [cx - 58, fy - 114]];
  c.polygon(tunicPts, 54, 34, (x, y, u, v, nx, ny, nz, zv, ed) => {
    if (v > 0.44 && v < 0.54) return leatherMat(x, y, [52, 30, 18]); // leather belt
    if (ed < 7 && v > 0.72) return goldMat(x, y); // gold bottom hem
    return clothMat(x, y, [38, 72, 118], 0.30, nx, ny, nz);
  });
  // Draped weathered wool rain-cape over shoulders catching storm sunbeams!
  const capePts = [[cx - 58, fy - 272], [cx + 56, fy - 272], [cx + 70, fy - 166], [cx - 78, fy - 150]];
  c.polygon(capePts, 76, 26, (x, y, u, v, nx, ny, nz) => clothMat(x, y, [42, 48, 56], 0.34, nx, ny, nz));
  // Armored left hand resting on winch rope / right hand holding oak torch staff
  c.capsule(cx - 52, fy - 252, 68, 17, cx - 84, fy - 188, 76, 13, (x, y) => chainmailMat(x, y, 0, 0, 1));
  c.capsule(cx + 52, fy - 252, 68, 17, cx + 82, fy - 208, 76, 13, (x, y) => chainmailMat(x, y, 0, 0, 1));
  // Steel Norman/Saxon conical helmet & chainmail coif (rear 3/4 view!)
  c.ellipsoid(cx, fy - 294, 78, 30, 32, 30, (x, y, lx, ly, nx, ny, nz) => chainmailMat(x, y, nx, ny, nz));
  const helmPts = [[cx - 32, fy - 296], [cx - 24, fy - 332], [cx, fy - 360], [cx + 24, fy - 332], [cx + 32, fy - 296]];
  c.polygon(helmPts, 96, 32, (x, y, u, v, nx, ny, nz) => steelMat(x, y, (u - 0.5) * 1.4, ny, nz, [170, 178, 186]));
  const eng = c.render(LIGHT_SIEGE, true);
  writePng(path.join(OUT_HD, 'siege_engineer.png'), eng.w, eng.h, eng.rgba);
}

// Paint high-res mossy granite siege boulder (128x128 -> crisp 64x64)
{
  const W = 128, H = 128;
  const c = new OilCanvas(W, H);
  c.ellipsoid(64, 64, 40, 52, 50, 52, (x, y, lx, ly, nx, ny, nz) => {
    const crag = fbm(x * 0.09, y * 0.09, 3);
    const r = Math.hypot(lx, ly);
    if (r > 0.88 + (crag - 0.5) * 0.22) return null; // organic jagged granite rock contour!
    const v = 96 + crag * 78;
    const moss = crag > 0.68 && ly < 0.2 ? 18 : 0;
    return {
      col: [clamp(v - moss * 0.6), clamp(v + moss * 0.4), clamp(v * 0.92 - moss)],
      nx: nx + (crag - 0.5) * 0.6, ny: ny + (fbm(x * 0.12 + 7, y * 0.12, 2) - 0.5) * 0.6, nz,
      metal: 0.02, rough: 0.88
    };
  });
  const bld = c.render(LIGHT_SIEGE, true);
  writePng(path.join(OUT_HD, 'siege_boulder.png'), bld.w, bld.h, bld.rgba);
}

console.log('ALL 2026 NATIVE HD OIL-PAINTED ACTORS COMPLETE!');
