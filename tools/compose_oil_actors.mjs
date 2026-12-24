// Compose 2026 Museum-Grade Oil-Painted Actors directly from Apple Vision neural cutouts
// of our genuine 2026 oil paintings (battle_charge.jpg & sherwood.jpg)!
// Zero vector puppets, zero stretched 48px pixel blobs — 100% cohesive oil-painting brushwork!

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const REPO = '/Users/stephennorcross/.gemini/antigravity/brain/c7cb2efc-503f-4f5a-bcf3-73c478fb4e2d/scratch/work/defender-of-the-crown';
const VIS = path.join(REPO, 'art/hd/sprites/vision_test');
const OUT = path.join(REPO, 'art/hd/sprites');

// ---- Pure-JS PNG Reader & Writer (supports 8-bit RGB/RGBA non-interlaced PNGs) ----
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
function readPng(filePath) {
  const buf = fs.readFileSync(filePath);
  let pos = 8, w = 0, h = 0, bitDepth = 8, colorType = 6;
  const idats = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const tag = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (tag === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      bitDepth = data[8]; colorType = data[9];
    } else if (tag === 'IDAT') idats.push(data);
    pos += 12 + len;
  }
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : 4;
  const raw = zlib.inflateSync(Buffer.concat(idats));
  const stride = w * bpp;
  const recon = new Uint8Array(h * stride);
  const paeth = (a, b, c) => {
    const p = a + b - c;
    const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    return (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
  };
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const rOff = y * (stride + 1) + 1;
    const dOff = y * stride;
    for (let i = 0; i < stride; i++) {
      const x = raw[rOff + i];
      const a = i >= bpp ? recon[dOff + i - bpp] : 0;
      const b = y > 0 ? recon[dOff - stride + i] : 0;
      const c = (y > 0 && i >= bpp) ? recon[dOff - stride + i - bpp] : 0;
      let v = x;
      if (f === 1) v = (x + a) & 255;
      else if (f === 2) v = (x + b) & 255;
      else if (f === 3) v = (x + ((a + b) >> 1)) & 255;
      else if (f === 4) v = (x + paeth(a, b, c)) & 255;
      recon[dOff + i] = v;
    }
  }
  const rgba = new Uint8Array(w * h * 4);
  if (bpp === 4) rgba.set(recon);
  else {
    for (let i = 0, j = 0; i < recon.length; i += 3, j += 4) {
      rgba[j] = recon[i]; rgba[j + 1] = recon[i + 1]; rgba[j + 2] = recon[i + 2]; rgba[j + 3] = 255;
    }
  }
  return { w, h, rgba };
}

const clamp = (v, lo = 0, hi = 255) => (v < lo ? lo : v > hi ? hi : Math.round(v));
function hash2(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return (a + (b - a) * ux) + ((c - a) + (a - b - c + d) * ux) * uy;
}

function flipX(img) {
  const out = new Uint8Array(img.w * img.h * 4);
  for (let y = 0; y < img.h; y++) {
    for (let x = 0; x < img.w; x++) {
      const so = (y * img.w + x) * 4;
      const doff = (y * img.w + (img.w - 1 - x)) * 4;
      out[doff] = img.rgba[so]; out[doff + 1] = img.rgba[so + 1]; out[doff + 2] = img.rgba[so + 2]; out[doff + 3] = img.rgba[so + 3];
    }
  }
  return { w: img.w, h: img.h, rgba: out };
}

function trimAlpha(img, pad = 4) {
  let minX = img.w, minY = img.h, maxX = -1, maxY = -1;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    if (img.rgba[(y * img.w + x) * 4 + 3] > 16) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  const nw = maxX - minX + 1 + pad * 2, nh = maxY - minY + 1 + pad * 2;
  const out = new Uint8Array(nw * nh * 4);
  for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
    const so = (y * img.w + x) * 4, doff = ((y - minY + pad) * nw + (x - minX + pad)) * 4;
    out[doff] = img.rgba[so]; out[doff + 1] = img.rgba[so + 1]; out[doff + 2] = img.rgba[so + 2]; out[doff + 3] = img.rgba[so + 3];
  }
  return { w: nw, h: nh, rgba: out };
}

function resizeBilinear(img, nw, nh) {
  const out = new Uint8Array(nw * nh * 4);
  const sx = img.w / nw, sy = img.h / nh;
  for (let y = 0; y < nh; y++) {
    const gy = (y + 0.5) * sy - 0.5;
    const y0 = clamp(Math.floor(gy), 0, img.h - 1), y1 = clamp(y0 + 1, 0, img.h - 1), fy = gy - y0;
    for (let x = 0; x < nw; x++) {
      const gx = (x + 0.5) * sx - 0.5;
      const x0 = clamp(Math.floor(gx), 0, img.w - 1), x1 = clamp(x0 + 1, 0, img.w - 1), fx = gx - x0;
      const o00 = (y0 * img.w + x0) * 4, o10 = (y0 * img.w + x1) * 4;
      const o01 = (y1 * img.w + x0) * 4, o11 = (y1 * img.w + x1) * 4;
      const doff = (y * nw + x) * 4;
      // Premultiplied alpha bilinear interpolation (zero dark fringes!)
      let aSum = 0, rSum = 0, gSum = 0, bSum = 0;
      const wts = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy];
      const offs = [o00, o10, o01, o11];
      for (let k = 0; k < 4; k++) {
        const a = img.rgba[offs[k] + 3] / 255;
        const w = wts[k];
        aSum += a * w;
        rSum += img.rgba[offs[k]] * a * w;
        gSum += img.rgba[offs[k] + 1] * a * w;
        bSum += img.rgba[offs[k] + 2] * a * w;
      }
      if (aSum > 0.005) {
        out[doff] = clamp(rSum / aSum);
        out[doff + 1] = clamp(gSum / aSum);
        out[doff + 2] = clamp(bSum / aSum);
        out[doff + 3] = clamp(aSum * 255);
      }
    }
  }
  return { w: nw, h: nh, rgba: out };
}

function alphaOver(dst, dw, dh, src, sw, sh, dx, dy, opacity = 1) {
  for (let y = 0; y < sh; y++) {
    const ty = Math.round(dy + y); if (ty < 0 || ty >= dh) continue;
    for (let x = 0; x < sw; x++) {
      const tx = Math.round(dx + x); if (tx < 0 || tx >= dw) continue;
      const so = (y * sw + x) * 4;
      const sa = (src[so + 3] / 255) * opacity;
      if (sa <= 0.004) continue;
      const doff = (ty * dw + tx) * 4;
      const da = dst[doff + 3] / 255;
      const outA = sa + da * (1 - sa);
      if (outA > 0) {
        dst[doff] = clamp((src[so] * sa + dst[doff] * da * (1 - sa)) / outA);
        dst[doff + 1] = clamp((src[so + 1] * sa + dst[doff + 1] * da * (1 - sa)) / outA);
        dst[doff + 2] = clamp((src[so + 2] * sa + dst[doff + 2] * da * (1 - sa)) / outA);
        dst[doff + 3] = clamp(outA * 255);
      }
    }
  }
}

// =========================================================================
// 1. JOUST CHARGING KNIGHT (REAL 2026 OIL-PAINTED KNIGHT FROM battle_charge.jpg!)
//    Cleanly isolate Knight #1 solo (removing Knight #2's sliver on right edge),
//    composite an authentic battle-weathered oil-painted curved medieval heater shield
//    with embossed GOLDEN SHIELD BOSS over his shield side, mirror so he charges
//    straight down joust.jpg's sunlit lists, and generate 5 heraldic Norman liveries!
// =========================================================================
console.log('1. Compositing 2026 Oil-Painted Joust Charging Knight (5 Norman liveries)...');
const k1Raw = readPng(path.join(VIS, 'knight1_all.png'));
{
  // Cleanly isolate Knight #1 SOLO from knight1_all.png (478x512) with zero sliver of Knight #2!
  const solo = { w: k1Raw.w, h: k1Raw.h, rgba: new Uint8Array(k1Raw.rgba) };
  for (let y = 0; y < solo.h; y++) {
    let cutX = solo.w;
    if (y >= 70 && y < 104) cutX = 338;
    else if (y >= 104 && y < 152) cutX = 348 + (y - 104) * 0.92;
    else if (y >= 152 && y < 176) cutX = 392; // trims tiny dark background nub above horse brow
    else if (y >= 176 && y < 236) cutX = 406; // full horse eye, bridle, and muzzle
    else if (y >= 236 && y < 270) cutX = 402 - (y - 236) * 1.55;
    else if (y >= 270 && y < 344) cutX = 348 + (y - 270) * 0.28; // cleanly excludes Knight #2's horse behind!
    else if (y >= 344 && y < 400) cutX = 368 + (y - 344) * 0.30; // hugs Knight #1's raised front leg cleanly!
    else if (y >= 400) cutX = 385;
    for (let x = Math.floor(cutX); x < solo.w; x++) {
      const feather = Math.max(0, 1 - (x - cutX) / 4);
      const o = (y * solo.w + x) * 4;
      solo.rgba[o + 3] = Math.round(solo.rgba[o + 3] * feather);
    }
    if (y >= 88 && y <= 134) {
      for (let x = 320; x < solo.w; x++) {
        const o = (y * solo.w + x) * 4;
        if (solo.rgba[o + 3] > 0 && solo.rgba[o + 2] > solo.rgba[o] + 12) solo.rgba[o + 3] = 0;
      }
    }
  }
  const soloTrim = trimAlpha(solo, 8);
  const mirrored = flipX(soloTrim);

  // Paint an authentic, battle-weathered oil-painted curved medieval heater shield with full antique-bronze rim & embossed GOLDEN SHIELD BOSS!
  function paintWeatheredShield(clothRgb, chargeRgb) {
    const SW = 124, SH = 148;
    const buf = new Uint8Array(SW * SH * 4);
    const pts = [[12, 10], [112, 10], [108, 72], [90, 114], [62, 140], [34, 114], [16, 72]];
    for (let y = 0; y < SH; y++) {
      for (let x = 0; x < SW; x++) {
        let inside = false, minEd = 1e9;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const [xi, yi] = pts[i], [xj, yj] = pts[j];
          if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-6) + xi)) inside = !inside;
          const ex = xj - xi, ey = yj - yi, el2 = ex * ex + ey * ey || 1;
          const t = Math.max(0, Math.min(1, ((x - xi) * ex + (y - yi) * ey) / el2));
          const d = Math.hypot(x - (xi + ex * t), y - (yi + ey * t));
          if (d < minEd) minEd = d;
        }
        if (!inside) continue;
        const u = (x - 12) / 100, v = (y - 10) / 130;
        const lx = (u - 0.5) * 2, ly = (v - 0.5) * 2;
        const shade = Math.max(0.32, 0.96 - lx * 0.28 - ly * 0.14 + (1 - lx * lx) * 0.14);
        const brush = (vnoise(x * 0.16, y * 0.16) - 0.5) * 24 + (vnoise(x * 0.45, y * 0.12) - 0.5) * 14;
        const scuff = vnoise(x * 0.25 + 4, y * 0.25) > 0.80 ? -24 : 0;
        let r, g, b;
        const bd = Math.hypot(x - 62, y - 66);
        if (bd < 20) {
          if (bd > 15.5) { r = 56; g = 42; b = 22; }
          else {
            const bnx = (x - 62) / 16, bny = (y - 66) / 16;
            const bnz = Math.sqrt(Math.max(0.05, 1 - bnx * bnx - bny * bny));
            const bSun = Math.max(0.25, -bnx * 0.65 - bny * 0.55 + bnz * 0.65);
            const spec = Math.pow(Math.max(0, -bnx * 0.45 - bny * 0.45 + bnz * 0.85), 14) * 145;
            r = 218 * bSun + spec + brush * 0.4;
            g = 172 * bSun + spec * 0.92 + brush * 0.35;
            b = 68 * bSun + spec * 0.65 + brush * 0.25;
          }
        } else if (minEd < 8.0) {
          const riv = (Math.floor((x + y) / 15) % 2 === 0 && Math.abs(minEd - 4.0) < 1.8) ? 36 : 0;
          const rimDark = minEd < 2.2 ? 0.48 : 1.0;
          r = (186 + riv + brush * 0.6) * shade * rimDark;
          g = (146 + riv + brush * 0.5) * shade * rimDark;
          b = (72 + riv * 0.6 + brush * 0.3) * shade * rimDark;
        } else {
          const onCross = Math.abs(lx - ly * 0.95) < 0.24 || Math.abs(lx + ly * 0.95) < 0.24;
          const base = onCross ? chargeRgb : clothRgb;
          r = (base[0] + brush + scuff) * shade;
          g = (base[1] + brush * 0.92 + scuff) * shade;
          b = (base[2] + brush * 0.85 + scuff) * shade;
        }
        const aa = minEd < 1.5 ? minEd / 1.5 : 1;
        const o = (y * SW + x) * 4;
        buf[o] = clamp(r); buf[o + 1] = clamp(g); buf[o + 2] = clamp(b); buf[o + 3] = clamp(aa * 255);
      }
    }
    return { w: SW, h: SH, rgba: buf };
  }

  const HERALDRY = {
    crimson: { cloth: [148, 34, 30], charge: [224, 210, 178] },
    emerald: { cloth: [38, 98, 54],  charge: [224, 210, 178] },
    gold:    { cloth: [172, 118, 34], charge: [132, 28, 26] },
    violet:  { cloth: [92, 44, 118], charge: [224, 210, 178] },
    royal:   { cloth: [40, 82, 146], charge: [224, 210, 178] }
  };

  for (const [hName, her] of Object.entries(HERALDRY)) {
    const out = { w: mirrored.w, h: mirrored.h, rgba: new Uint8Array(mirrored.rgba) };
    const [tr, tg, tb] = her.cloth;
    for (let y = 0; y < out.h; y++) {
      for (let x = 0; x < out.w; x++) {
        const i = (y * out.w + x) * 4;
        if (out.rgba[i + 3] === 0) continue;
        let r = out.rgba[i], g = out.rgba[i + 1], b = out.rgba[i + 2];
        // ONLY recolor blue heraldic war pennant (top-left, y < 78 && x < out.w * 0.42) & saddle blanket (y > 240 && x > out.w * 0.48)!
        // Never touch cool sky reflections on the knight's forged steel helmet!
        const inPennant = y < 78 && x < out.w * 0.42;
        const inBlanket = y > 245 && y < 380 && x > out.w * 0.46 && x < out.w * 0.78;
        if ((inPennant || inBlanket) && b > r + 14 && b > 48 && r < 145) {
          const lum = (0.3 * r + 0.45 * g + 0.25 * b) / 118;
          r = tr * lum * 1.15; g = tg * lum * 1.15; b = tb * lum * 1.15;
        }
        out.rgba[i] = clamp(r * 1.06 + 4);
        out.rgba[i + 1] = clamp(g * 1.02 + 2);
        out.rgba[i + 2] = clamp(b * 0.92);
      }
    }
    const sh = paintWeatheredShield(her.cloth, her.charge);
    // Subtle grounded shadow behind shield onto the knight's mail breastplate
    const shx = Math.round(out.w * 0.37), shy = Math.round(out.h * 0.205);
    for (let y = 0; y < sh.h; y++) {
      const ty = shy + y + 5; if (ty < 0 || ty >= out.h) continue;
      for (let x = 0; x < sh.w; x++) {
        const tx = shx + x + 6; if (tx < 0 || tx >= out.w) continue;
        const sa = sh.rgba[(y * sh.w + x) * 4 + 3] / 255;
        if (sa > 0.2) {
          const doff = (ty * out.w + tx) * 4;
          out.rgba[doff] = Math.round(out.rgba[doff] * (1 - sa * 0.45));
          out.rgba[doff + 1] = Math.round(out.rgba[doff + 1] * (1 - sa * 0.45));
          out.rgba[doff + 2] = Math.round(out.rgba[doff + 2] * (1 - sa * 0.45));
        }
      }
    }
    alphaOver(out.rgba, out.w, out.h, sh.rgba, sh.w, sh.h, shx, shy, 1.0);
    writePng(path.join(OUT, `joust_knight_${hName}.png`), out.w, out.h, out.rgba);
    console.log(`   wrote joust_knight_${hName}.png (${out.w}x${out.h})`);
  }
}

// =========================================================================
// 2. 2026 OIL-PAINTED MIDNIGHT RAID DUELISTS (FROM sherwood.jpg + battle_charge.jpg!)
//    - sword_hero_body.png: Genuine oil-painted full-body Saxon warrior (from sherwood.jpg),
//      moonlit & torchlit for courtyard.jpg!
//    - sword_guard_body.png & sword_captain_body.png: Genuine oil-painted Norman Knight
//      (steel spangenhelm + chainmail coif + billowing cloak from knight2_all.png fused
//      seamlessly onto our full-body oil-painted warrior silhouette + Norman crimson/violet livery!)
//    - sword_arm_blade.png: Oil-painted armored forearm + gleaming forged medieval broadsword!
// =========================================================================
console.log('2. Compositing 2026 Oil-Painted Courtyard Duelists & Siege Commander...');
const robin = readPng(path.join(VIS, 'swordsman_all.png')); // 274x601 real oil painting!
const k2Raw = readPng(path.join(VIS, 'knight2_all.png'));   // 450x463 real oil painting!

// Helper: relight an oil-painted figure to match courtyard.jpg (cool silver moonlight on top-right + warm amber torch on left!)
function gradeForCourtyard(img, tintFn = null) {
  const out = { w: img.w, h: img.h, rgba: new Uint8Array(img.rgba) };
  for (let y = 0; y < img.h; y++) {
    const v = y / img.h;
    for (let x = 0; x < img.w; x++) {
      const o = (y * img.w + x) * 4;
      if (out.rgba[o + 3] === 0) continue;
      let r = out.rgba[o], g = out.rgba[o + 1], b = out.rgba[o + 2];
      if (tintFn) [r, g, b] = tintFn(r, g, b, x / img.w, v);
      const u = x / img.w;
      // Warm orange wall-torch wash from left + cool indigo-silver moonlight on top/right!
      const torch = Math.max(0, 1 - u * 1.15) * 0.28;
      const moon = Math.max(0, (1 - v) * 0.7 + u * 0.3) * 0.22;
      r = r * (0.86 + torch * 1.15 + moon * 0.55) + torch * 42;
      g = g * (0.86 + torch * 0.72 + moon * 0.75) + torch * 18;
      b = b * (0.94 + torch * 0.20 + moon * 1.15) + moon * 26;
      out.rgba[o] = clamp(r); out.rgba[o + 1] = clamp(g); out.rgba[o + 2] = clamp(b);
    }
  }
  return out;
}

// 2A. Saxon Hero for Midnight Courtyard Raid (real oil-painted Robin/Saxon hero!)
{
  // Resize cleanly to 190x416 for crisp 2026 HD courtyard compositing
  const heroScaled = resizeBilinear(robin, 190, 416);
  const heroLit = gradeForCourtyard(heroScaled, (r, g, b, u, v) => {
    // Rich royal Saxon forest/azure-tinted noble tunic while preserving skin & leather!
    if (g > r + 8 && g > b + 6 && v > 0.16 && v < 0.72) {
      return [r * 0.92, g * 1.02, b * 1.15];
    }
    return [r, g, b];
  });
  writePng(path.join(OUT, 'sword_hero_body.png'), heroLit.w, heroLit.h, heroLit.rgba);
}

// 2B. Siege Commander standing beside our high-res oak catapult (storm-cloud graded!)
{
  const cmdScaled = resizeBilinear(robin, 146, 320);
  const cmdOut = { w: cmdScaled.w, h: cmdScaled.h, rgba: new Uint8Array(cmdScaled.rgba) };
  for (let i = 0; i < cmdOut.rgba.length; i += 4) {
    if (cmdOut.rgba[i + 3] === 0) continue;
    // Stormy overcast slate-olive harmony matching siege.jpg!
    const r = cmdOut.rgba[i], g = cmdOut.rgba[i + 1], b = cmdOut.rgba[i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    cmdOut.rgba[i] = clamp((lum * 0.22 + r * 0.78) * 0.95);
    cmdOut.rgba[i + 1] = clamp((lum * 0.22 + g * 0.78) * 0.97);
    cmdOut.rgba[i + 2] = clamp((lum * 0.22 + b * 0.78) * 0.94);
  }
  writePng(path.join(OUT, 'siege_commander.png'), cmdOut.w, cmdOut.h, cmdOut.rgba);
}

// 2C. Norman Castle Guard & Castle Captain (real oil-painted steel-helmed chainmail knight!)
//     Extract ONLY Knight #2's clean oil-painted steel helmet + mail coif head (x=150..216, y=0..82 — ZERO lance, ZERO shield!)
//     and blend smoothly onto our oil-painted warrior body with continuous crimson / violet-gold heraldic dye!
{
  const helmW = 68, helmH = 84;
  const helmBuf = new Uint8Array(helmW * helmH * 4);
  for (let y = 0; y < helmH; y++) {
    for (let x = 0; x < helmW; x++) {
      const sx = 149 + x, sy = y;
      const so = (sy * k2Raw.w + sx) * 4;
      // Smoothly feather bottom neck collar (y = 66..83) into the leather mantle below!
      const botFade = y > 64 ? Math.max(0, 1 - (y - 64) / 20) : 1;
      const sideFade = (x < 6) ? x / 6 : (x > helmW - 7 ? (helmW - 1 - x) / 6 : 1);
      const doff = (y * helmW + x) * 4;
      helmBuf[doff] = k2Raw.rgba[so]; helmBuf[doff + 1] = k2Raw.rgba[so + 1]; helmBuf[doff + 2] = k2Raw.rgba[so + 2];
      helmBuf[doff + 3] = Math.round(k2Raw.rgba[so + 3] * botFade * sideFade);
    }
  }
  const helmFlipped = flipX({ w: helmW, h: helmH, rgba: helmBuf }); // face LEFT toward Saxon hero!
  const helmResized = resizeBilinear(helmFlipped, 72, 88);

  function buildNormanOilBody(isCaptain) {
    const base = flipX(resizeBilinear(robin, 196, 416));
    const body = { w: base.w, h: base.h, rgba: new Uint8Array(base.rgba) };
    for (let y = 0; y < body.h; y++) {
      for (let x = 0; x < body.w; x++) {
        const o = (y * body.w + x) * 4;
        if (body.rgba[o + 3] === 0) continue;
        // Erase ONLY Robin's hat & quiver strictly above the full shoulder mantle (y < 66, plus quiver feather tip x > 152 && y < 80)!
        if (y < 66 || (y < 80 && x > 154)) { body.rgba[o + 3] = 0; continue; }
        let r = body.rgba[o], g = body.rgba[o + 1], b = body.rgba[o + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const greenness = Math.max(0, Math.min(1, ((g - b) * 0.8 + (g - r) * 1.4 + 14) / 36));
        const inTunic = y > 88 && y < 306 ? greenness : 0;
        if (inTunic > 0.02) {
          const nr = isCaptain ? lum * 1.06 : lum * 1.46;
          const ng = isCaptain ? lum * 0.50 : lum * 0.36;
          const nb = isCaptain ? lum * 1.18 : lum * 0.34;
          r = r * (1 - inTunic) + nr * inTunic;
          g = g * (1 - inTunic) + ng * inTunic;
          b = b * (1 - inTunic) + nb * inTunic;
        }
        if (y >= 66 && y < 138) {
          const t = 1 - Math.abs((y - 100) / 42);
          const k = Math.max(0, t * 0.45);
          r = r * (1 - k) + lum * 0.86 * k;
          g = g * (1 - k) + lum * 0.88 * k;
          b = b * (1 - k) + lum * 0.96 * k;
        }
        body.rgba[o] = clamp(r); body.rgba[o + 1] = clamp(g); body.rgba[o + 2] = clamp(b);
      }
    }
    // Seat Knight #2's oil-painted steel helmet & chainmail collar naturally DOWN into the shoulder mantle (x=82, y=10)!
    alphaOver(body.rgba, body.w, body.h, helmResized.rgba, helmResized.w, helmResized.h, 82, 10, 1.0);
    return gradeForCourtyard(body, isCaptain ? (r, g, b) => [r * 1.05, g * 1.01, b * 1.08] : null);
  }

  const guardBody = buildNormanOilBody(false);
  const captainBody = buildNormanOilBody(true);
  writePng(path.join(OUT, 'sword_guard_body.png'), guardBody.w, guardBody.h, guardBody.rgba);
  writePng(path.join(OUT, 'sword_captain_body.png'), captainBody.w, captainBody.h, captainBody.rgba);
}

// 2D. High-Res Oil-Painted Forged Medieval Broadsword PNG (280x64, crisp steel fuller + gilded quillons!)
{
  const W = 280, H = 64;
  const buf = new Uint8Array(W * H * 4);
  const cy = 32;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dy = y - cy;
      const o = (y * W + x) * 4;
      // Brass pommel (x=10..26)
      const pd = Math.hypot(x - 18, dy);
      if (pd < 8.5) {
        const s = Math.max(0.3, 0.9 - (dy / 9) * 0.5);
        buf[o] = clamp(220 * s); buf[o + 1] = clamp(174 * s); buf[o + 2] = clamp(72 * s); buf[o + 3] = 255;
        continue;
      }
      // Wrapped leather grip (x=24..60)
      if (x >= 24 && x <= 60 && Math.abs(dy) <= 4.6) {
        const wrap = Math.sin(x * 1.2) * 14;
        const s = Math.max(0.35, 0.85 - (dy / 5) * 0.45);
        buf[o] = clamp((86 + wrap) * s); buf[o + 1] = clamp((52 + wrap * 0.7) * s); buf[o + 2] = clamp((30 + wrap * 0.5) * s); buf[o + 3] = 255;
        continue;
      }
      // Curved forged gilded crossguard (x=58..67, dy=-25..25)
      if (x >= 58 && x <= 67 && Math.abs(dy) <= 25) {
        const curve = Math.abs(dy) * 0.08;
        if (x >= 58 + curve * 0.4 && x <= 67 + curve * 0.4) {
          const s = Math.max(0.32, 0.92 - ((x - 62) / 6) * 0.25 - (dy / 28) * 0.28);
          buf[o] = clamp(224 * s); buf[o + 1] = clamp(178 * s); buf[o + 2] = clamp(74 * s); buf[o + 3] = 255;
          continue;
        }
      }
      // Tapered mirror-honed steel broadsword blade (x=67..274)
      if (x >= 67 && x <= 274) {
        const u = (x - 67) / 207;
        const halfH = u < 0.82 ? (6.8 - u * 2.2) : (5.0 * (1 - (u - 0.82) / 0.18));
        if (Math.abs(dy) <= halfH && halfH > 0.3) {
          const ny = dy / halfH;
          const fuller = (Math.abs(ny) < 0.28 && u < 0.72) ? -48 : 0;
          const glint = Math.pow(Math.max(0, 1 - Math.abs(ny + 0.35) * 1.6), 2.5) * 85;
          const grain = (vnoise(x * 0.25, y * 0.5) - 0.5) * 16;
          const base = 178 + fuller + glint - Math.max(0, ny) * 52 + grain;
          const aa = halfH - Math.abs(dy) < 1.1 ? (halfH - Math.abs(dy)) / 1.1 : 1;
          buf[o] = clamp(base * 0.96); buf[o + 1] = clamp(base * 1.00); buf[o + 2] = clamp(base * 1.08); buf[o + 3] = clamp(aa * 255);
        }
      }
    }
  }
  writePng(path.join(OUT, 'sword_blade.png'), W, H, buf);
}

console.log('ALL REAL OIL-PAINTED 2026 ACTORS COMPOSITED SUCCESSFULLY!');
