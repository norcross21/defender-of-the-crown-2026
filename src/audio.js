import { AMIGA } from './data/amiga.js';

// Hybrid 2026 Medieval Orchestral + 1986 Amiga Paula Web Audio Engine
// Includes genuine decoded 1986 Amiga PCM samples (KaKlop.Data & Clang.Dat)
// The original 1986 score, rendered from the note data on the game's own disks by tools/render_original_music.py.
// loop: seconds to repeat between (printed by that program), true for the whole file, false to play once.
// Music sits lower under a fight, so the hooves and blades are heard. The disks hold no tune for the map.
const RECORDED = {
  intro: { loop: true, gain: 0.6 },
  tour: { loop: [3, 39.16], gain: 0.45 },
  swords: { loop: [3, 141.24], gain: 0.4 },
  siege: { loop: [3, 49.44], gain: 0.4 },
  battle: { loop: [3, 27.78399], gain: 0.4 },
  robin: { loop: [3, 19.96], gain: 0.5 },
  love: { loop: [3, 133.36599], gain: 0.55, start: 1.9 }, // the score opens with two silent seconds
  victory: { loop: false, gain: 0.7 },
  defeat: { loop: false, gain: 0.7 }
};
const DECODED_KEPT = 3; // two minutes of music is about 50 MB once decoded, too much to keep every tune on a phone

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicBus = null;
    this.sfxBus = null;
    this.noiseBuf = null;
    this.pcm = {};
    this.muted = false;
    this.amigaMix = false; // false = 2026 Orchestral, true = 1986 Amiga Synth
    this.currentTheme = null;
    this.seqTimer = null;
    this.stepIdx = 0;
    this.files = new Map();   // url -> promise of the file's bytes
    this.decoded = new Map(); // url -> promise of playable audio (the latest few)
    this.recording = null;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); // iPhones say 'interrupted' after a call
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.72;
    this.master.connect(this.ctx.destination);

    // Subtle medieval hall warmth (short stereo slapback / tail)
    this.reverbIn = this.ctx.createGain();
    this.reverbIn.gain.value = 0.24;
    const d1 = this.ctx.createDelay(); d1.delayTime.value = 0.068;
    const d2 = this.ctx.createDelay(); d2.delayTime.value = 0.123;
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2100;
    const fb = this.ctx.createGain(); fb.gain.value = 0.32;
    this.reverbIn.connect(d1); d1.connect(lp); lp.connect(d2); d2.connect(fb); fb.connect(d1);
    lp.connect(this.master);

    this.musicBus = this.ctx.createGain();
    this.musicBus.gain.value = 0.42;
    this.musicBus.connect(this.master);
    this.musicBus.connect(this.reverbIn);

    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = 0.78;
    this.sfxBus.connect(this.master);
    this.sfxBus.connect(this.reverbIn);

    // White noise buffer for percussion, fire, crowds, wind, stone shatter
    const nLen = this.ctx.sampleRate * 2;
    this.noiseBuf = this.ctx.createBuffer(1, nLen, this.ctx.sampleRate);
    const ch = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < nLen; i++) ch[i] = Math.random() * 2 - 1;

    // Decode authentic 1986 Amiga 8-bit signed PCM samples (KaKlop.Data & Clang.Dat)
    this.pcm.hooves = this._decodeAmigaPcm(AMIGA.pcm.hooves, 11025);
    this.pcm.clang = this._decodeAmigaPcm(AMIGA.pcm.clang, 12500);

    // Browsers stay silent until the first click, so start whatever this screen asked for before then.
    if (this.currentTheme) this.playTheme(this.currentTheme, true);
  }

  _decodeAmigaPcm(b64, rate) {
    try {
      const bin = atob(b64);
      const buf = this.ctx.createBuffer(1, bin.length, rate);
      const out = buf.getChannelData(0);
      for (let i = 0; i < bin.length; i++) {
        let v = bin.charCodeAt(i);
        if (v > 127) v -= 256;
        out[i] = v / 128;
      }
      return buf;
    } catch {
      return null;
    }
  }

  // Quiet while the game is out of sight, in another tab or behind another app.
  setHidden(hidden) {
    if (this.ctx) (hidden ? this.ctx.suspend() : this.ctx.resume()).catch(() => {});
  }

  setMuted(m) {
    this.muted = m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(m ? 0 : 0.72, this.ctx.currentTime, 0.04);
    }
  }

  toggleMix() {
    this.amigaMix = !this.amigaMix;
    const rec = this.recording;
    if (rec) this._playRecording(this.currentTheme, this._position(rec));
    return this.amigaMix;
  }

  _noteFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  _playInstrument(midi, dur, vol, inst = 'lute', when = 0) {
    if (!this.ctx || !midi) return;
    const t = when || this.ctx.currentTime;
    const freq = this._noteFreq(midi);
    const g = this.ctx.createGain();
    const f = this.ctx.createBiquadFilter();

    if (this.amigaMix) {
      const o = this.ctx.createOscillator();
      o.type = inst === 'brass' || inst === 'horn' ? 'sawtooth' : inst === 'flute' ? 'triangle' : 'square';
      o.frequency.setValueAtTime(freq, t);
      f.type = 'lowpass';
      f.frequency.setValueAtTime(inst === 'brass' ? 2400 : 1800, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol * 0.45, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      o.connect(f); f.connect(g); g.connect(this.musicBus);
      o.start(t); o.stop(t + dur + 0.03);
      return;
    }

    if (inst === 'brass' || inst === 'horn') {
      // Rich medieval herald brass (dual detuned sawtooth through opening resonant filter)
      const o1 = this.ctx.createOscillator(), o2 = this.ctx.createOscillator();
      o1.type = 'sawtooth'; o2.type = 'sawtooth';
      o1.frequency.setValueAtTime(freq, t);
      o2.frequency.setValueAtTime(freq * 1.0045, t);
      f.type = 'lowpass'; f.Q.value = 1.6;
      f.frequency.setValueAtTime(freq * 1.6, t);
      f.frequency.exponentialRampToValueAtTime(min(6200, freq * 5.2), t + min(0.11, dur * 0.35));
      f.frequency.exponentialRampToValueAtTime(freq * 2.2, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol * 0.48, t + 0.045);
      g.gain.setValueAtTime(vol * 0.38, t + dur * 0.72);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur + 0.08);
      o1.connect(f); o2.connect(f); f.connect(g); g.connect(this.musicBus);
      o1.start(t); o2.start(t); o1.stop(t + dur + 0.1); o2.stop(t + dur + 0.1);
    } else if (inst === 'lute' || inst === 'harp') {
      // Plucked Renaissance lute / Celtic harp
      const o = this.ctx.createOscillator(), o2 = this.ctx.createOscillator();
      o.type = 'triangle'; o2.type = 'sawtooth';
      o.frequency.setValueAtTime(freq, t);
      o2.frequency.setValueAtTime(freq * 2, t);
      const g2 = this.ctx.createGain(); g2.gain.value = inst === 'lute' ? 0.28 : 0.16;
      f.type = 'lowpass';
      f.frequency.setValueAtTime(inst === 'lute' ? 3400 : 4200, t);
      f.frequency.exponentialRampToValueAtTime(680, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol * 0.55, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur + 0.12);
      o.connect(f); o2.connect(g2); g2.connect(f); f.connect(g); g.connect(this.musicBus);
      o.start(t); o2.start(t); o.stop(t + dur + 0.15); o2.stop(t + dur + 0.15);
    } else if (inst === 'flute') {
      // Breathy medieval recorder / Sherwood wood flute with gentle vibrato
      const o = this.ctx.createOscillator(), vib = this.ctx.createOscillator(), vg = this.ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(freq, t);
      vib.frequency.value = 5.4; vg.gain.value = freq * 0.009;
      vib.connect(vg); vg.connect(o.frequency);
      f.type = 'bandpass'; f.frequency.value = freq * 1.4; f.Q.value = 0.8;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol * 0.45, t + 0.06);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur + 0.05);
      o.connect(g); g.connect(this.musicBus);
      o.start(t); vib.start(t); o.stop(t + dur + 0.08); vib.stop(t + dur + 0.08);
    } else if (inst === 'strings') {
      const o1 = this.ctx.createOscillator(), o2 = this.ctx.createOscillator();
      o1.type = 'sawtooth'; o2.type = 'sawtooth';
      o1.frequency.setValueAtTime(freq * 0.996, t);
      o2.frequency.setValueAtTime(freq * 1.004, t);
      f.type = 'lowpass'; f.frequency.value = 1450;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol * 0.32, t + min(0.18, dur * 0.4));
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur + 0.15);
      o1.connect(f); o2.connect(f); f.connect(g); g.connect(this.musicBus);
      o1.start(t); o2.start(t); o1.stop(t + dur + 0.18); o2.stop(t + dur + 0.18);
    } else if (inst === 'drum') {
      // War timpani / tabor
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(freq * 1.45, t);
      o.frequency.exponentialRampToValueAtTime(freq * 0.68, t + 0.16);
      g.gain.setValueAtTime(vol * 0.72, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      o.connect(g); g.connect(this.musicBus);
      o.start(t); o.stop(t + 0.3);
    } else if (inst === 'snare') {
      const n = this.ctx.createBufferSource(); n.buffer = this.noiseBuf;
      f.type = 'bandpass'; f.frequency.value = 1850; f.Q.value = 1.2;
      g.gain.setValueAtTime(vol * 0.35, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      n.connect(f); f.connect(g); g.connect(this.musicBus);
      n.start(t); n.stop(t + 0.12);
    }
  }

  // Fetch a recorded theme early, so it starts the moment it is wanted.
  preload(name) {
    if (!RECORDED[name]) return;
    const url = `/audio/${name}-${this.amigaMix ? '1986' : 'hd'}.m4a`;
    if (!this.files.has(url)) {
      const bytes = fetch(url).then(r => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.arrayBuffer(); });
      bytes.catch(() => this.files.delete(url));
      this.files.set(url, bytes);
    }
    return url;
  }

  // Where in the file a recording has got to, allowing for the times it has gone round.
  _position(rec) {
    if (!rec.source) return rec.offset;
    const t = this.ctx.currentTime - rec.began, { loopStart, loopEnd, buffer } = rec.source;
    if (rec.loop === true) return t % buffer.duration;
    return rec.loop && t > loopEnd ? loopStart + (t - loopStart) % (loopEnd - loopStart) : t;
  }

  async _playRecording(name, offset = 0) {
    this._stopRecording();
    const { loop, gain } = RECORDED[name];
    const rec = this.recording = { source: null, began: 0, offset, loop };
    try {
      const url = this.preload(name);
      if (!this.decoded.has(url)) {
        const audio = this.files.get(url).then(bytes => this.ctx.decodeAudioData(bytes.slice(0))); // decoding uses its bytes up
        audio.catch(() => { this.decoded.delete(url); this.files.delete(url); });
        this.decoded.set(url, audio);
      }
      const wanted = this.decoded.get(url);
      this.decoded.delete(url); this.decoded.set(url, wanted); // latest last
      while (this.decoded.size > DECODED_KEPT) this.decoded.delete(this.decoded.keys().next().value);
      const audio = await wanted;
      if (this.recording !== rec) return; // the player has already moved on
      const src = this.ctx.createBufferSource(), g = this.ctx.createGain(), t = this.ctx.currentTime;
      src.buffer = audio;
      src.loop = !!loop;
      if (Array.isArray(loop)) [src.loopStart, src.loopEnd] = loop;
      src.onended = () => { if (this.recording === rec) this.recording = null; };
      g.gain.value = gain;
      src.connect(g); g.connect(this.master); // it has its own hall, so it skips the game's reverb
      src.start(t, offset % audio.duration);
      Object.assign(rec, { source: src, gain: g, began: t - offset });
    } catch {
      if (this.recording !== rec) return;
      this.recording = null;
      this._playSequence(name); // no file (offline, say): fall back to the built-in tune
    }
  }

  _stopRecording() {
    const rec = this.recording;
    this.recording = null;
    if (!rec?.source) return;
    const t = this.ctx.currentTime;
    rec.gain.gain.setTargetAtTime(0, t, 0.12);
    rec.source.stop(t + 0.7);
  }

  playTheme(name, restart = false) {
    if (this.currentTheme === name && !restart) return;
    this.stopMusic();
    this.currentTheme = name;
    if (!this.ctx) return;
    if (RECORDED[name]) this._playRecording(name, RECORDED[name].start);
    else this._playSequence(name);
  }

  _playSequence(name) {
    this.stepIdx = 0;

    // New tunes: the map's own, and stand-ins for the rest if a recording cannot be fetched
    const THEMES = {
      intro: {
        tempo: 225, // ms per 8th note — grand brass fanfare in D Mixolydian
        lead: ['brass', [62,0,69,69, 74,0,72,71, 69,0,67,69, 71,0,0,0, 74,0,76,74, 72,71,69,67, 69,0,62,64, 62,0,0,0]],
        harm: ['strings', [50,0,0,0, 57,0,0,0, 55,0,0,0, 59,0,0,0, 50,0,0,0, 55,0,0,0, 57,0,0,0, 50,0,0,0]],
        bass: ['drum', [38,0,0,38, 45,0,38,0, 43,0,0,43, 45,0,0,0, 38,0,0,38, 43,0,45,0, 38,0,45,0, 38,0,0,0]]
      },
      map: {
        tempo: 255, // Noble pastoral England — lute + flute
        lead: ['flute', [69,0,71,72, 74,0,72,71, 69,0,64,0, 67,0,69,0, 71,0,72,74, 76,0,74,72, 71,0,69,67, 69,0,0,0]],
        harm: ['lute', [57,64,69,64, 55,62,67,62, 53,60,65,60, 55,62,67,62, 52,59,64,59, 53,60,65,60, 55,62,67,62, 57,64,69,0]],
        bass: ['harp', [45,0,0,0, 43,0,0,0, 41,0,0,0, 43,0,0,0, 40,0,0,0, 41,0,0,0, 43,0,0,0, 45,0,0,0]]
      },
      tour: {
        tempo: 165, // Ashby-de-la-Zouche Tournament fanfare & gallop
        lead: ['brass', [67,67,71,74, 79,0,74,0, 76,74,72,71, 74,0,0,0, 79,79,78,76, 74,71,72,74, 71,69,67,69, 67,0,0,0]],
        harm: ['lute', [55,62,59,62, 55,62,59,62, 60,64,55,62, 57,62,66,62, 55,62,59,62, 55,62,60,64, 57,62,55,59, 55,0,55,0]],
        bass: ['snare', [1,0,1,1, 1,0,1,0, 1,0,1,1, 1,0,0,0, 1,0,1,1, 1,0,1,0, 1,1,1,0, 1,0,0,0]]
      },
      battle: {
        tempo: 155, // Urgent field clash — war drums & fierce horns
        lead: ['brass', [62,0,65,69, 67,0,65,64, 62,0,69,0, 70,69,67,65, 69,0,74,0, 72,70,69,67, 65,64,62,64, 62,0,0,0]],
        harm: ['strings', [50,0,50,0, 53,0,55,0, 50,0,57,0, 58,0,55,0, 50,0,57,0, 55,0,53,0, 52,0,50,0, 50,0,0,0]],
        bass: ['drum', [38,38,0,38, 41,0,43,38, 38,38,0,45, 46,0,43,0, 38,38,0,38, 43,0,41,38, 40,0,38,38, 38,0,45,0]]
      },
      siege: {
        tempo: 260, // Dark looming trebuchet war drums & heavy low brass
        lead: ['horn', [50,0,0,53, 52,0,50,0, 57,0,0,55, 53,0,52,0, 50,0,57,0, 58,0,57,55, 53,52,50,48, 50,0,0,0]],
        harm: ['strings', [38,0,0,0, 41,0,0,0, 45,0,0,0, 43,0,0,0, 38,0,0,0, 46,0,0,0, 41,0,40,0, 38,0,0,0]],
        bass: ['drum', [38,0,0,38, 38,0,0,0, 45,0,0,38, 38,0,0,0, 38,0,38,0, 46,0,38,0, 41,0,38,0, 38,0,0,0]]
      },
      swords: {
        tempo: 145, // Midnight courtyard blade duel — fast minor strings & snare
        lead: ['lute', [64,67,71,67, 64,67,72,71, 69,67,66,64, 66,69,71,0, 64,71,76,74, 72,71,69,67, 66,64,63,66, 64,0,0,0]],
        harm: ['strings', [52,0,0,52, 55,0,0,52, 57,0,54,0, 59,0,0,0, 52,0,59,0, 60,0,57,0, 54,0,59,0, 52,0,0,0]],
        bass: ['snare', [1,0,0,1, 0,1,0,1, 1,0,1,0, 1,0,1,1, 1,0,0,1, 0,1,1,0, 1,0,1,1, 1,0,0,0]]
      },
      robin: {
        tempo: 225, // Sherwood Forest ballad — Dorian flute & warm campfire lute
        lead: ['flute', [62,65,69,0, 72,71,69,67, 69,0,65,64, 62,0,0,0, 69,72,74,0, 72,69,67,65, 67,65,64,62, 62,0,0,0]],
        harm: ['lute', [50,57,62,57, 48,55,60,55, 53,57,62,57, 50,57,62,0, 53,60,65,60, 48,55,60,55, 55,58,62,57, 50,57,62,0]],
        bass: ['harp', [38,0,0,0, 36,0,0,0, 41,0,0,0, 38,0,0,0, 41,0,0,0, 36,0,0,0, 43,0,45,0, 38,0,0,0]]
      },
      love: {
        tempo: 310, // Candlelit hearth chamber — tender Renaissance harp & lute
        lead: ['harp', [72,0,71,69, 67,0,64,0, 65,67,69,72, 71,0,0,0, 76,0,74,72, 71,0,69,67, 69,67,64,62, 64,0,0,0]],
        harm: ['lute', [60,64,67,64, 57,60,64,60, 53,57,60,57, 55,59,62,59, 60,64,67,64, 55,59,62,59, 53,57,60,55, 60,64,67,0]],
        bass: ['strings', [48,0,0,0, 45,0,0,0, 41,0,0,0, 43,0,0,0, 48,0,0,0, 43,0,0,0, 41,0,43,0, 48,0,0,0]]
      },
      victory: {
        tempo: 205, // Coronation of the Defender of the Crown!
        lead: ['brass', [60,64,67,72, 76,0,74,72, 74,0,79,0, 76,0,0,0, 77,76,74,72, 74,72,71,67, 72,0,76,0, 72,0,0,0]],
        harm: ['strings', [48,0,55,0, 60,0,55,0, 55,0,59,0, 60,0,0,0, 53,0,57,0, 55,0,59,0, 60,0,55,0, 60,0,0,0]],
        bass: ['drum', [36,0,43,0, 36,0,43,36, 43,0,43,0, 36,0,0,0, 41,0,41,0, 43,0,43,43, 36,0,43,0, 36,0,0,0]]
      },
      defeat: {
        tempo: 360, // Solemn fallen kingdom dirge
        lead: ['horn', [57,0,55,0, 53,0,52,0, 50,0,0,0, 48,0,0,0, 53,0,52,0, 50,0,48,0, 45,0,0,0, 45,0,0,0]],
        harm: ['strings', [45,0,0,0, 41,0,0,0, 38,0,0,0, 36,0,0,0, 41,0,0,0, 38,0,0,0, 33,0,0,0, 33,0,0,0]],
        bass: ['drum', [33,0,0,0, 0,0,0,0, 38,0,0,0, 0,0,0,0, 41,0,0,0, 0,0,0,0, 33,0,0,0, 0,0,0,0]]
      }
    };

    const th = THEMES[name] || THEMES.map;
    const loud = name === 'map' ? 1.8 : 1; // plucked notes are thin beside the recordings
    const tick = () => {
      if (!this.ctx || this.currentTheme !== name) return;
      if (this.ctx.state === 'suspended') return;
      const i = this.stepIdx % th.lead[1].length;
      const dur = (th.tempo / 1000) * 1.65;
      const ln = th.lead[1][i];
      const hn = th.harm[1][i];
      const bn = th.bass[1][i];
      if (ln) this._playInstrument(ln, dur * 1.15, 0.25 * loud, th.lead[0]);
      if (hn) this._playInstrument(hn, dur * 1.5, 0.16 * loud, th.harm[0]);
      if (bn) {
        if (th.bass[0] === 'snare') this._playInstrument(60, 0.12, 0.14, 'snare');
        else this._playInstrument(bn, dur * 1.2, 0.22 * loud, th.bass[0]);
      }
      this.stepIdx++;
    };
    tick();
    this.seqTimer = setInterval(tick, th.tempo);
  }

  stopMusic() {
    this.currentTheme = null;
    this._stopRecording();
    if (this.seqTimer) {
      clearInterval(this.seqTimer);
      this.seqTimer = null;
    }
  }

  // --- AUTHENTIC AMIGA PCM + MODERN FOLEY SFX ---
  playHooves(intensity = 0.85, pitch = 1) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    if (this.pcm.hooves) {
      const s = this.ctx.createBufferSource();
      s.buffer = this.pcm.hooves;
      s.playbackRate.value = pitch * (0.94 + Math.random() * 0.12);
      const g = this.ctx.createGain();
      g.gain.value = 0.44 * intensity;
      s.connect(g); g.connect(this.sfxBus);
      s.start(t);
    }
    // Deep turf thud underneath authentic Amiga KaKlop
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(115 * pitch, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.08);
    g.gain.setValueAtTime(0.32 * intensity, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    o.connect(g); g.connect(this.sfxBus);
    o.start(t); o.stop(t + 0.1);
  }

  playSwordClang(parry = false) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    if (this.pcm.clang) {
      const s = this.ctx.createBufferSource();
      s.buffer = this.pcm.clang;
      s.playbackRate.value = parry ? 1.18 + Math.random() * 0.15 : 0.92 + Math.random() * 0.14;
      const g = this.ctx.createGain();
      g.gain.value = parry ? 0.56 : 0.42;
      s.connect(g); g.connect(this.sfxBus);
      s.start(t);
    }
    // Crisp high-carbon steel ring overtones
    const base = parry ? 1780 : 1240;
    [1, 1.49, 2.31].forEach((m, idx) => {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = idx === 0 ? 'triangle' : 'sine';
      o.frequency.setValueAtTime(base * m * (0.96 + Math.random() * 0.08), t);
      g.gain.setValueAtTime((parry ? 0.22 : 0.14) / (idx + 1), t);
      g.gain.exponentialRampToValueAtTime(0.0008, t + (parry ? 0.42 : 0.24));
      o.connect(g); g.connect(this.sfxBus);
      o.start(t); o.stop(t + 0.45);
    });
  }

  playSwordSwing() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const n = this.ctx.createBufferSource(); n.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    f.type = 'bandpass'; f.Q.value = 2.4;
    f.frequency.setValueAtTime(1400, t);
    f.frequency.exponentialRampToValueAtTime(340, t + 0.14);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.32, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    n.connect(f); f.connect(g); g.connect(this.sfxBus);
    n.start(t); n.stop(t + 0.18);
  }

  playHitFlesh() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(165, t);
    o.frequency.exponentialRampToValueAtTime(48, t + 0.15);
    g.gain.setValueAtTime(0.55, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    o.connect(g); g.connect(this.sfxBus);
    o.start(t); o.stop(t + 0.19);
  }

  playLanceCrash(unhorsed = true) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    // Heavy armor impact + splintering ash lance
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(36, t + 0.34);
    g.gain.setValueAtTime(unhorsed ? 0.72 : 0.45, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
    o.connect(g); g.connect(this.sfxBus);
    o.start(t); o.stop(t + 0.4);

    const n = this.ctx.createBufferSource(); n.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter(), ng = this.ctx.createGain();
    f.type = 'bandpass'; f.frequency.value = 920; f.Q.value = 0.7;
    ng.gain.setValueAtTime(unhorsed ? 0.78 : 0.48, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.44);
    n.connect(f); f.connect(ng); ng.connect(this.sfxBus);
    n.start(t); n.stop(t + 0.46);
    if (unhorsed) this.playCrowdCheer();
  }

  playCrowdCheer(gasp = false) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const n = this.ctx.createBufferSource(); n.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    f.type = 'bandpass'; f.Q.value = 1.4;
    f.frequency.setValueAtTime(gasp ? 620 : 880, t);
    f.frequency.linearRampToValueAtTime(gasp ? 420 : 1240, t + 0.45);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.32, t + 0.14);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.15);
    n.connect(f); f.connect(g); g.connect(this.sfxBus);
    n.start(t); n.stop(t + 1.2);
  }

  playCatapultLaunch() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    // Heavy torsion timber whip-snap + rope thwack
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(88, t);
    o.frequency.exponentialRampToValueAtTime(220, t + 0.12);
    o.frequency.exponentialRampToValueAtTime(52, t + 0.32);
    g.gain.setValueAtTime(0.54, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.connect(g); g.connect(this.sfxBus);
    o.start(t); o.stop(t + 0.36);

    const n = this.ctx.createBufferSource(); n.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter(), ng = this.ctx.createGain();
    f.type = 'bandpass'; f.frequency.setValueAtTime(420, t); f.frequency.exponentialRampToValueAtTime(1100, t + 0.28);
    ng.gain.setValueAtTime(0.38, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
    n.connect(f); f.connect(ng); ng.connect(this.sfxBus);
    n.start(t); n.stop(t + 0.36);
  }

  playSiegeImpact(ammo = 'boulder') {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(ammo === 'disease' ? 140 : 95, t);
    o.frequency.exponentialRampToValueAtTime(26, t + 0.55);
    g.gain.setValueAtTime(ammo === 'disease' ? 0.36 : 0.85, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.62);
    o.connect(g); g.connect(this.sfxBus);
    o.start(t); o.stop(t + 0.65);

    const n = this.ctx.createBufferSource(); n.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter(), ng = this.ctx.createGain();
    f.type = ammo === 'disease' ? 'bandpass' : 'lowpass';
    f.frequency.setValueAtTime(ammo === 'fire' ? 1600 : ammo === 'disease' ? 740 : 920, t);
    f.frequency.exponentialRampToValueAtTime(220, t + (ammo === 'fire' ? 0.95 : 0.65));
    ng.gain.setValueAtTime(ammo === 'disease' ? 0.42 : 0.72, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + (ammo === 'fire' ? 1.05 : 0.7));
    n.connect(f); f.connect(ng); ng.connect(this.sfxBus);
    n.start(t); n.stop(t + 1.1);
  }

  // Filtered noise with a swell and a tail: the raw material for roars, rubble and arrows.
  _gust({ type = 'lowpass', from, to, q = 0.7, vol, attack = 0.01, dur, when = 0 }) {
    const t = this.ctx.currentTime + when;
    const n = this.ctx.createBufferSource(); n.buffer = this.noiseBuf; n.loop = true;
    const f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.001, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    n.connect(f); f.connect(g); g.connect(this.sfxBus);
    n.start(t); n.stop(t + dur + 0.05);
  }

  _boom(from, to, vol, dur, when = 0) {
    const t = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.sfxBus);
    o.start(t); o.stop(t + dur + 0.02);
  }

  // Weight under a blow. Felt more than heard.
  playThud(power = 1) {
    if (!this.ctx || this.muted) return;
    this._boom(84, 27, 0.7 * power, 0.42);
    this._gust({ from: 420, to: 70, vol: 0.34 * power, dur: 0.26 });
  }

  // A wall coming down.
  playCollapse() {
    if (!this.ctx || this.muted) return;
    this._boom(62, 22, 0.9, 1.3);
    this._gust({ from: 900, to: 90, vol: 0.7, attack: 0.05, dur: 2.1 });
    for (let i = 0; i < 9; i++) this._gust({ type: 'bandpass', from: 700 - i * 45, to: 180, q: 1.6, vol: 0.3, dur: 0.16, when: 0.12 + i * 0.13 + Math.random() * 0.06 });
  }

  playHeartbeat() {
    if (!this.ctx || this.muted) return;
    this._boom(58, 38, 0.5, 0.14); this._boom(50, 34, 0.36, 0.16, 0.2);
  }

  // Many throats at once.
  playRoar(vol = 0.3) {
    if (!this.ctx || this.muted) return;
    this._gust({ type: 'bandpass', from: 380, to: 720, q: 1.1, vol, attack: 0.18, dur: 1.3 });
    this._gust({ type: 'bandpass', from: 900, to: 1250, q: 2.4, vol: vol * 0.5, attack: 0.25, dur: 1.1 });
  }

  playArrows() {
    if (!this.ctx || this.muted) return;
    for (let i = 0; i < 4; i++) this._gust({ type: 'bandpass', from: 2600 - i * 180, to: 1100, q: 3.2, vol: 0.09, attack: 0.05, dur: 0.34, when: i * 0.06 });
  }

  playHorn(notes = [62, 69, 74]) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    notes.forEach((m, i) => this._playInstrument(m, 0.38, 0.42, 'brass', t + i * 0.16));
  }

  playGold() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    [1318, 1760, 2093].forEach((fr, i) => {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(fr, t + i * 0.055);
      g.gain.setValueAtTime(0.18, t + i * 0.055);
      g.gain.exponentialRampToValueAtTime(0.0008, t + i * 0.055 + 0.24);
      o.connect(g); g.connect(this.sfxBus);
      o.start(t + i * 0.055); o.stop(t + i * 0.055 + 0.26);
    });
  }

  playClick() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'triangle'; o.frequency.setValueAtTime(520, t);
    o.frequency.exponentialRampToValueAtTime(260, t + 0.04);
    g.gain.setValueAtTime(0.14, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
    o.connect(g); g.connect(this.sfxBus);
    o.start(t); o.stop(t + 0.05);
  }
}

const min = Math.min;
export const sound = new SoundEngine();
