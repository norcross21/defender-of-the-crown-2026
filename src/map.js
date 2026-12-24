import { AMIGA } from './data/amiga.js';
import { getGarrisonForTerritory, getPlayer, getTotalArmy } from './state.js';

// Illuminated 2026 High-Res Cartographic Map of Medieval England
// Powered by the exact 18 shire territory masks extracted from the 1986 Amiga map.scene,
// cleaned of stray scroll ticks and smoothly supersampled with hand-inked cartographic borders!
export class EnglandMap {
  constructor(canvas, onSelect, onHover) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onSelect = onSelect;
    this.onHover = onHover;
    this.w = AMIGA.mapCrop.w; // 240
    this.h = AMIGA.mapCrop.h; // 200
    this.grid = this._cleanGrid(this._decodeRle(AMIGA.mapRleB64, this.w * this.h));
    this.hovered = -1;
    this.highlights = new Set();
    this.modePrompt = '';
    this.t = 0;

    // 2x supersampled offscreen canvas (480x400) for silky smooth 2026 HD coastlines & borders
    this.hiW = this.w * 2;
    this.hiH = this.h * 2;
    this.maskCv = document.createElement('canvas');
    this.maskCv.width = this.hiW;
    this.maskCv.height = this.hiH;
    this.maskCtx = this.maskCv.getContext('2d');
    this.maskImg = this.maskCtx.createImageData(this.hiW, this.hiH);

    // Precompute smoothed 2x territory ownership grid via majority/land-aware interpolation
    this.hiGrid = this._buildSmoothHiGrid();

    // Pre-bake lush parchment & topographic texture once
    this.parchment = this._makeParchment(960, 760);

    this._bindInput();
  }

  _decodeRle(b64, total) {
    const bin = atob(b64);
    const out = new Uint8Array(total);
    let p = 0;
    for (let i = 0; i < bin.length; i += 2) {
      const val = bin.charCodeAt(i);
      const cnt = bin.charCodeAt(i + 1);
      for (let k = 0; k < cnt && p < total; k++) out[p++] = val;
    }
    return out;
  }

  // Strip stray Amiga scroll-edge margin dashes (255 pixels floating in the sea with no adjacent land)
  _cleanGrid(g) {
    const W = this.w, H = this.h;
    const isLand = v => v < 18 || v === 253;
    const out = new Uint8Array(g);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = y * W + x;
        if (g[idx] === 255) {
          let touchesLand = false;
          for (let dy = -2; dy <= 2 && !touchesLand; dy++) {
            for (let dx = -2; dx <= 2; dx++) {
              const nx = x + dx, ny = y + dy;
              if (nx >= 0 && nx < W && ny >= 0 && ny < H && isLand(g[ny * W + nx])) {
                touchesLand = true;
                break;
              }
            }
          }
          if (!touchesLand) out[idx] = 254; // dissolve floating sea dash back into parchment ocean!
        }
      }
    }
    return out;
  }

  // Build clean 2x smoothed territory map (480x400) by dilating territory fills into border gaps then re-inking crisp 1.5px borders!
  _buildSmoothHiGrid() {
    const W = this.w, H = this.h;
    const g = this.grid;
    // First expand territory IDs cleanly across the 1-2px Amiga black border pixels so 2x upsampling has clean region joins
    const filled = new Uint8Array(g);
    for (let pass = 0; pass < 2; pass++) {
      const src = new Uint8Array(filled);
      for (let y = 1; y < H - 1; y++) {
        for (let x = 1; x < W - 1; x++) {
          const i = y * W + x;
          if (src[i] === 255) {
            for (const d of [-1, 1, -W, W]) {
              const nv = src[i + d];
              if (nv < 18 || nv === 253) { filled[i] = nv; break; }
            }
          }
        }
      }
    }

    // 2x Scale with EPX / 2xSaI-style corner smoothing so diagonal coastlines are silky smooth!
    const hw = this.hiW, hh = this.hiH;
    const hi = new Uint8Array(hw * hh);
    const at = (x, y) => filled[Math.max(0, Math.min(H - 1, y)) * W + Math.max(0, Math.min(W - 1, x))];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const P = at(x, y);
        const A = at(x, y - 1), B = at(x + 1, y), C = at(x - 1, y), D = at(x, y + 1);
        let p1 = P, p2 = P, p3 = P, p4 = P;
        if (C === A && C !== D && A !== B) p1 = A;
        if (A === B && A !== C && B !== D) p2 = B;
        if (D === C && D !== B && C !== A) p3 = C;
        if (B === D && B !== A && D !== C) p4 = D;
        const y2 = y * 2, x2 = x * 2;
        hi[y2 * hw + x2] = p1;
        hi[y2 * hw + x2 + 1] = p2;
        hi[(y2 + 1) * hw + x2] = p3;
        hi[(y2 + 1) * hw + x2 + 1] = p4;
      }
    }

    // Re-ink razor-crisp coastlines & shire borders on the 2x smoothed grid!
    const inked = new Uint8Array(hi);
    for (let y = 1; y < hh - 1; y++) {
      for (let x = 1; x < hw - 1; x++) {
        const i = y * hw + x;
        const v = hi[i];
        if (v < 18 || v === 253) {
          const r = hi[i + 1], d = hi[i + hw], l = hi[i - 1], u = hi[i - hw];
          if (r === 254 || d === 254 || l === 254 || u === 254) {
            inked[i] = 255; // Outer coastline (2px smooth ink)
          } else if (v < 18 && ((r < 18 && r !== v) || (d < 18 && d !== v))) {
            inked[i] = 252; // Delicate interior shire border
          }
        }
      }
    }
    return inked;
  }

  _makeParchment(w, h) {
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const g = cv.getContext('2d');
    const bg = g.createRadialGradient(w * 0.52, h * 0.48, w * 0.1, w * 0.5, h * 0.5, w * 0.74);
    bg.addColorStop(0, '#e8d5a8');
    bg.addColorStop(0.58, '#d4b882');
    bg.addColorStop(1, '#9d7c4d');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);

    // Subtle rhumb lines radiating from compass rose
    const rx = w * 0.13, ry = h * 0.62;
    g.save();
    g.strokeStyle = 'rgba(72, 49, 24, 0.10)';
    g.lineWidth = 1;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      g.beginPath(); g.moveTo(rx, ry); g.lineTo(rx + Math.cos(a) * w, ry + Math.sin(a) * w); g.stroke();
    }
    g.translate(rx, ry);
    g.strokeStyle = 'rgba(78, 52, 24, 0.48)';
    g.lineWidth = 1.6;
    g.beginPath(); g.arc(0, 0, 34, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(0, 0, 28, 0, Math.PI * 2); g.stroke();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const len = i % 2 === 0 ? 36 : 22;
      g.fillStyle = i === 6 ? '#8f251b' : (i % 2 === 0 ? '#5c3b1a' : '#8a6434');
      g.beginPath();
      g.moveTo(Math.cos(a) * len, Math.sin(a) * len);
      g.lineTo(Math.cos(a + 0.25) * 8, Math.sin(a + 0.25) * 8);
      g.lineTo(0, 0);
      g.closePath();
      g.fill();
    }
    g.fillStyle = '#4b2f14';
    g.font = 'bold 12px Georgia, serif';
    g.textAlign = 'center';
    g.fillText('N', 0, -40);
    g.restore();

    // Subtle sea ripples
    g.strokeStyle = 'rgba(65, 92, 98, 0.08)';
    g.lineWidth = 1.2;
    for (let y = 26; y < h; y += 22) {
      for (let x = 18; x < w - 18; x += 74) {
        const ox = ((y * 13) % 41) + x;
        g.beginPath(); g.moveTo(ox, y); g.quadraticCurveTo(ox + 12, y - 4, ox + 24, y); g.stroke();
      }
    }
    // Ornate double cartographer frame border
    g.strokeStyle = 'rgba(84, 52, 22, 0.58)';
    g.lineWidth = 4; g.strokeRect(10, 10, w - 20, h - 20);
    g.lineWidth = 1.2; g.strokeRect(17, 17, w - 34, h - 34);

    g.fillStyle = 'rgba(72, 49, 24, 0.36)';
    g.font = 'italic 16px Georgia, serif';
    g.textAlign = 'center';
    g.fillText('IRISH SEA', w * 0.14, h * 0.31);
    g.fillText('NORTH SEA', w * 0.87, h * 0.22);
    g.fillText('ENGLISH CHANNEL', w * 0.64, h * 0.94);

    return cv;
  }

  _hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  _rebuildMask(state, pulse) {
    const d = this.maskImg.data;
    const isAmiga = state.artMode === 'amiga';
    const colors = [];
    for (let i = 0; i < 18; i++) {
      const t = state.territories[i];
      let base = isAmiga ? [153, 122, 86] : [192, 173, 130];
      if (t.owner !== null && state.lords[t.owner]) {
        base = this._hexToRgb(state.lords[t.owner].color);
      }
      const isHov = i === this.hovered;
      const isSel = i === state.selectedTerritory;
      const isHi = this.highlights.has(i);
      let r = base[0], g = base[1], b = base[2];
      if (t.owner !== null && !isAmiga) {
        r = Math.round(r * 0.78 + 225 * 0.22);
        g = Math.round(g * 0.78 + 205 * 0.22);
        b = Math.round(b * 0.78 + 158 * 0.22);
      }
      if (isHi) {
        const k = 0.22 + 0.18 * pulse;
        r = Math.min(255, Math.round(r * (1 - k) + 255 * k));
        g = Math.min(255, Math.round(g * (1 - k) + 224 * k));
        b = Math.min(255, Math.round(b * (1 - k) + 115 * k));
      }
      if (isHov || isSel) {
        const k = isHov ? 0.28 : 0.15;
        r = Math.min(255, Math.round(r + (255 - r) * k));
        g = Math.min(255, Math.round(g + (246 - g) * k));
        b = Math.min(255, Math.round(b + (210 - b) * k));
      }
      colors.push([r, g, b]);
    }

    const hw = this.hiW, hh = this.hiH;
    const src = isAmiga ? null : this.hiGrid;
    for (let y = 0; y < hh; y++) {
      for (let x = 0; x < hw; x++) {
        const idx = y * hw + x;
        const v = isAmiga ? this.grid[(y >> 1) * this.w + (x >> 1)] : src[idx];
        const o = idx * 4;
        if (v === 254) {
          d[o] = 0; d[o + 1] = 0; d[o + 2] = 0; d[o + 3] = 0;
        } else if (v === 255) {
          d[o] = isAmiga ? 18 : 48;
          d[o + 1] = isAmiga ? 14 : 33;
          d[o + 2] = isAmiga ? 12 : 20;
          d[o + 3] = isAmiga ? 255 : 235;
        } else if (v === 252) {
          d[o] = 68; d[o + 1] = 48; d[o + 2] = 28; d[o + 3] = 205;
        } else if (v === 253) {
          const canopy = ((x * 5 + y * 9) % 19) - 9;
          d[o] = Math.max(0, 28 + canopy);
          d[o + 1] = Math.max(0, 92 + canopy * 2);
          d[o + 2] = Math.max(0, 34 + canopy);
          d[o + 3] = 255;
        } else if (v < 18) {
          const c = colors[v];
          let shade = 0;
          if (!isAmiga) {
            const n = Math.sin(x * 0.11 + y * 0.06) * Math.cos(y * 0.1 - x * 0.04) * 10;
            shade = n;
          }
          d[o] = Math.max(0, Math.min(255, c[0] + shade));
          d[o + 1] = Math.max(0, Math.min(255, c[1] + shade));
          d[o + 2] = Math.max(0, Math.min(255, c[2] + shade));
          d[o + 3] = 255;
        }
      }
    }
    this.maskCtx.putImageData(this.maskImg, 0, 0);
  }

  _getLayout() {
    const cw = this.canvas.width, ch = this.canvas.height;
    const padX = cw * 0.04, padY = ch * 0.035;
    const scale = Math.min((cw - padX * 2) / this.w, (ch - padY * 2) / this.h);
    const mw = this.w * scale, mh = this.h * scale;
    const ox = (cw - mw) * 0.5, oy = (ch - mh) * 0.5;
    return { ox, oy, mw, mh, scale };
  }

  _hitTest(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const px = ((clientX - rect.left) / rect.width) * this.canvas.width;
    const py = ((clientY - rect.top) / rect.height) * this.canvas.height;
    const { ox, oy, scale } = this._getLayout();
    const gx = Math.floor((px - ox) / scale);
    const gy = Math.floor((py - oy) / scale);
    if (gx < 0 || gx >= this.w || gy < 0 || gy >= this.h) return -1;
    const v = this.grid[gy * this.w + gx];
    if (v < 18) return v;
    if (v === 253) return 4;
    let best = -1, bestD = 16;
    for (const t of AMIGA.territories) {
      const d = Math.hypot(t.center[0] - gx, t.center[1] - gy);
      if (d < bestD) { bestD = d; best = t.id; }
    }
    return best;
  }

  _bindInput() {
    this.canvas.addEventListener('pointermove', e => {
      const hit = this._hitTest(e.clientX, e.clientY);
      if (hit !== this.hovered) {
        this.hovered = hit;
        this.canvas.style.cursor = hit >= 0 ? 'pointer' : 'default';
        if (this.onHover) this.onHover(hit);
      }
    });
    this.canvas.addEventListener('pointerleave', () => {
      if (this.hovered !== -1) {
        this.hovered = -1;
        if (this.onHover) this.onHover(-1);
      }
    });
    this.canvas.addEventListener('click', e => {
      const hit = this._hitTest(e.clientX, e.clientY);
      if (hit >= 0 && this.onSelect) this.onSelect(hit);
    });
  }

  setHighlights(ids = [], prompt = '') {
    this.highlights = new Set(ids);
    this.modePrompt = prompt;
  }

  _drawCastle(g, x, y, color, isHome, isCapital, hasLady, t) {
    g.save();
    g.translate(x, y);
    const s = isHome ? 1.05 : 0.85;
    g.scale(s, s);
    g.fillStyle = 'rgba(15, 10, 5, 0.45)';
    g.beginPath(); g.ellipse(2, 6, 13, 5, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#cbc4b6';
    g.strokeStyle = '#2b2016';
    g.lineWidth = 1.4;
    g.fillRect(-10, -10, 6, 15); g.strokeRect(-10, -10, 6, 15);
    g.fillRect(4, -10, 6, 15); g.strokeRect(4, -10, 6, 15);
    g.fillStyle = isHome ? '#dfd7c8' : '#c0b8a8';
    g.fillRect(-5, -14, 10, 19); g.strokeRect(-5, -14, 10, 19);
    for (const cx of [-10, -7, -5, -1, 3, 4, 7]) {
      g.fillStyle = '#e7e0d2';
      g.fillRect(cx, cx >= -5 && cx <= 3 ? -17 : -13, 2.5, 3);
    }
    g.fillStyle = '#3a2214';
    g.beginPath(); g.arc(0, 2, 3.2, Math.PI, 0); g.lineTo(3.2, 5); g.lineTo(-3.2, 5); g.closePath(); g.fill();
    const wave = Math.sin(t * 5.2 + x * 0.1) * 2.4;
    g.strokeStyle = '#3d2817'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(0, -17); g.lineTo(0, -29); g.stroke();
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(0, -29);
    g.quadraticCurveTo(6, -29 + wave, 12, -26 + wave * 0.6);
    g.lineTo(0, -22);
    g.closePath();
    g.fill();
    g.strokeStyle = '#f5d47a'; g.lineWidth = 0.8; g.stroke();

    if (isCapital) {
      g.strokeStyle = 'rgba(249, 212, 102, 0.85)';
      g.lineWidth = 1.6;
      g.beginPath(); g.arc(0, -4, 15 + Math.sin(t * 3.5) * 1.4, 0, Math.PI * 2); g.stroke();
    }
    if (hasLady) {
      const py = -35 + Math.sin(t * 4.5) * 2.2;
      g.fillStyle = '#e84374';
      g.strokeStyle = '#fff3d6';
      g.lineWidth = 1.2;
      g.beginPath(); g.arc(0, py, 5.8, 0, Math.PI * 2); g.fill(); g.stroke();
      g.fillStyle = '#fff'; g.font = 'bold 8px Georgia'; g.textAlign = 'center'; g.fillText('♥', 0, py + 2.8);
    }
    g.restore();
  }

  _drawCampaignToken(g, x, y, color, count, isPlayer, t) {
    g.save();
    g.translate(x, y + Math.sin(t * 4.2) * 1.8);
    g.fillStyle = 'rgba(10, 8, 5, 0.45)';
    g.beginPath(); g.ellipse(1, 10, 11, 4, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = color;
    g.strokeStyle = isPlayer ? '#ffe285' : '#e8d9b8';
    g.lineWidth = isPlayer ? 2.2 : 1.5;
    g.beginPath();
    g.moveTo(-9, -8); g.lineTo(9, -8); g.lineTo(9, 1); g.quadraticCurveTo(9, 9, 0, 12); g.quadraticCurveTo(-9, 9, -9, 1); g.closePath();
    g.fill(); g.stroke();
    g.fillStyle = '#fff8e3';
    g.font = 'bold 10px system-ui';
    g.textAlign = 'center';
    g.fillText(count > 99 ? '99+' : String(count), 0, 4);
    g.restore();
  }

  render(state, dt = 0.016) {
    this.t += dt;
    const g = this.ctx;
    const cw = this.canvas.width, ch = this.canvas.height;
    const isAmiga = state.artMode === 'amiga';
    const pulse = 0.5 + 0.5 * Math.sin(this.t * 4.8);

    if (isAmiga) {
      g.fillStyle = '#3c2516'; g.fillRect(0, 0, cw, ch);
      g.fillStyle = '#d4b37f'; g.fillRect(cw * 0.06, ch * 0.03, cw * 0.88, ch * 0.94);
    } else {
      g.drawImage(this.parchment, 0, 0, cw, ch);
    }

    this._rebuildMask(state, pulse);
    const { ox, oy, mw, mh, scale } = this._getLayout();

    g.save();
    if (!isAmiga) {
      g.shadowColor = 'rgba(35, 22, 10, 0.42)';
      g.shadowBlur = 14;
      g.shadowOffsetX = 3;
      g.shadowOffsetY = 5;
    }
    g.imageSmoothingEnabled = !isAmiga;
    g.drawImage(this.maskCv, ox, oy, mw, mh);
    g.restore();

    // Sherwood Forest oak canopy cluster
    if (!isAmiga) {
      const sx = ox + (205 - 64) * scale;
      const sy = oy + 46 * scale;
      g.save();
      g.fillStyle = 'rgba(18, 56, 20, 0.55)';
      for (let i = 0; i < 9; i++) {
        const tx = sx + (i - 4) * 5.2;
        const ty = sy + Math.sin(i * 2.1) * 4.2;
        g.beginPath(); g.arc(tx, ty, 5.2, 0, Math.PI * 2); g.fill();
      }
      g.fillStyle = '#f2e4ba';
      g.strokeStyle = 'rgba(20, 32, 16, 0.9)';
      g.lineWidth = 3;
      g.font = 'italic bold 11.5px Georgia, serif';
      g.textAlign = 'center';
      g.strokeText('Sherwood', sx, sy - 7);
      g.fillText('Sherwood', sx, sy - 7);
      g.restore();
    }

    // Draw castles & pulsing target rings FIRST, then labels cleanly BELOW castles so text is NEVER covered!
    const player = getPlayer(state);
    for (const t of state.territories) {
      const cx = ox + t.center[0] * scale;
      const cy = oy + t.center[1] * scale;
      const csx = ox + t.castlePos[0] * scale;
      const csy = oy + t.castlePos[1] * scale - 10;

      if (this.highlights.has(t.id)) {
        g.save();
        g.strokeStyle = `rgba(255, 224, 118, ${0.55 + 0.4 * pulse})`;
        g.lineWidth = 2.6;
        g.setLineDash([5, 4]);
        g.beginPath(); g.arc(cx, cy, 18 + pulse * 4, 0, Math.PI * 2); g.stroke();
        g.restore();
      }

      if (t.castle) {
        const owner = t.owner !== null ? state.lords[t.owner] : null;
        const flagCol = owner ? owner.color : '#888';
        const hasLady = owner && owner.captiveLady && owner.homeTerritory === t.id;
        this._drawCastle(g, csx, csy, flagCol, t.homeCastleOf !== null, t.homeCastleOf === state.heroId, hasLady, this.t);
      }
    }

    // Draw crisp shire labels cleanly offset away from castle towers
    for (const t of state.territories) {
      const cx = ox + t.center[0] * scale;
      const cy = oy + t.center[1] * scale;
      const csx = ox + t.castlePos[0] * scale;
      const csy = oy + t.castlePos[1] * scale - 10;
      const isFocus = t.id === this.hovered || t.id === state.selectedTerritory || this.highlights.has(t.id);
      const lx = t.castle ? csx : cx;
      const ly = t.castle ? csy + 20 : cy + 4;
      g.save();
      g.font = (isFocus ? 'bold 12px ' : '600 10.5px ') + 'Georgia, serif';
      g.textAlign = 'center';
      g.strokeStyle = 'rgba(20, 12, 6, 0.92)';
      g.lineWidth = 3.5;
      g.strokeText(t.name, lx, ly);
      g.fillStyle = isFocus ? '#fff3c4' : '#f7e9ca';
      g.fillText(t.name, lx, ly);
      g.restore();
    }

    // Active Campaign Army shield token
    if (getTotalArmy(player.campaignArmy) > 0) {
      const loc = state.territories[player.campaignArmy.location];
      const ax = ox + loc.armyPos[0] * scale + (loc.castle ? 22 : 0);
      const ay = oy + loc.armyPos[1] * scale - 8;
      this._drawCampaignToken(g, ax, ay, player.color, getTotalArmy(player.campaignArmy), true, this.t);
    }

    // Top action target banner
    if (this.modePrompt) {
      g.save();
      const bw = Math.min(cw - 40, 520);
      g.fillStyle = 'rgba(22, 14, 9, 0.92)';
      g.strokeStyle = '#e0b458';
      g.lineWidth = 1.8;
      g.fillRect((cw - bw) / 2, 14, bw, 36);
      g.strokeRect((cw - bw) / 2, 14, bw, 36);
      g.fillStyle = '#fde6a4';
      g.font = 'bold 12.5px system-ui, sans-serif';
      g.textAlign = 'center';
      g.fillText(this.modePrompt.toUpperCase(), cw / 2, 36);
      g.restore();
    }

    // Hover/selected shire tooltip card
    const inspectId = this.hovered >= 0 ? this.hovered : state.selectedTerritory;
    if (inspectId >= 0 && inspectId < 18) {
      const t = state.territories[inspectId];
      const owner = t.owner !== null ? state.lords[t.owner] : null;
      const gar = getGarrisonForTerritory(state, inspectId);
      const boxW = Math.min(cw - 32, 330), boxH = 74;
      const bx = 20, by = ch - boxH - 20;
      g.save();
      g.fillStyle = 'rgba(18, 12, 8, 0.90)';
      g.strokeStyle = owner ? owner.border : '#c9a66b';
      g.lineWidth = 1.6;
      g.fillRect(bx, by, boxW, boxH);
      g.strokeRect(bx, by, boxW, boxH);
      g.fillStyle = '#fae19c';
      g.font = 'bold 15px Georgia, serif';
      g.textAlign = 'left';
      g.fillText(`${t.name}${t.castle ? '  [Castle]' : ''}`, bx + 13, by + 23);
      g.fillStyle = owner ? owner.light : '#d6c5a3';
      g.font = '600 12px system-ui, sans-serif';
      g.fillText(owner ? (owner.id === state.heroId ? 'Owned by You' : `Held by ${owner.name}`) : 'Unclaimed Shire', bx + 13, by + 42);
      g.fillStyle = '#e7d7b8';
      g.font = '11.5px system-ui, sans-serif';
      g.fillText(`Tax ${t.income}g/mo · Vassals ${t.vassals} · Garrison ${gar.soldiers}S ${gar.knights}K ${gar.catapults}C`, bx + 13, by + 61);
      g.restore();
    }
  }
}
