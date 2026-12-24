// Small procedural WebAudio sound engine: no external samples.
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.noiseBuffer = null;
    this.lastBall = 0;
    this.lastRail = 0;
    this.lastPocket = 0;
    this.volume = 0.62;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return true;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      // Gentle room glue + safety limiter
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 16;
      comp.ratio.value = 5;
      comp.attack.value = 0.002;
      comp.release.value = 0.18;
      this.master.connect(comp);
      comp.connect(this.ctx.destination);
      const len = Math.floor(this.ctx.sampleRate * 1.2);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buf;
      return true;
    } catch {
      return false;
    }
  }

  unlock() {
    return this.ensure();
  }

  setMuted(m) {
    this.muted = m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  _now() { return this.ctx.currentTime; }

  _noise(duration, filterType, freq, q, gain, when = 0, freqEnd = null) {
    if (!this.ctx) return;
    const t0 = this._now() + when;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = filterType; f.frequency.setValueAtTime(freq, t0); f.Q.value = q;
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + duration);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t0, Math.random() * 0.5);
    src.stop(t0 + duration + 0.02);
  }

  _tone(type, freq, freqEnd, duration, gain, when = 0) {
    if (!this.ctx) return;
    const t0 = this._now() + when;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + duration);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    o.connect(g); g.connect(this.master);
    o.start(t0); o.stop(t0 + duration + 0.02);
  }

  // Ball-on-ball collision. speed is normal relative speed in m/s.
  ballClick(speed) {
    if (!this.ensure() || this.muted) return;
    const now = performance.now();
    if (now - this.lastBall < 22) return;
    this.lastBall = now;
    const s = Math.max(0.15, Math.min(1, speed / 6));
    const pitch = 1350 + s * 1350 + Math.random() * 160;
    const gain = 0.035 + s * 0.34;
    this._noise(0.032 + s * 0.02, 'bandpass', pitch, 3.5, gain * 0.95);
    this._tone('triangle', pitch * 0.52, pitch * 0.34, 0.045 + s * 0.03, gain * 0.42);
    // tiny secondary click from phenolic hardness
    this._noise(0.018, 'highpass', pitch * 1.7, 1.2, gain * 0.28, 0.002);
  }

  cushion(speed, jaw = false) {
    if (!this.ensure() || this.muted) return;
    const now = performance.now();
    if (now - this.lastRail < 30) return;
    this.lastRail = now;
    const s = Math.max(0.12, Math.min(1, speed / 7));
    if (jaw) {
      this._noise(0.045, 'bandpass', 820 + s * 400, 2.2, 0.04 + s * 0.18);
      this._tone('triangle', 420, 260, 0.05, 0.025 + s * 0.08);
    } else {
      // rubber cushion thud with a short wooden body resonance
      this._noise(0.11, 'lowpass', 520 + s * 260, 1.2, 0.03 + s * 0.22);
      this._tone('sine', 118 + s * 22, 74, 0.12, 0.035 + s * 0.13);
      this._noise(0.03, 'bandpass', 1100, 2.0, 0.012 + s * 0.06);
    }
  }

  pocket() {
    if (!this.ensure() || this.muted) return;
    const now = performance.now();
    if (now - this.lastPocket < 90) return;
    this.lastPocket = now;
    // plastic drop into the pocket well, then a soft rattle at the bottom
    this._noise(0.09, 'lowpass', 700, 1.2, 0.26);
    this._tone('sine', 160, 70, 0.16, 0.2);
    this._noise(0.07, 'bandpass', 950, 2.6, 0.08, 0.12);
    this._tone('sine', 95, 58, 0.18, 0.1, 0.12);
    this._noise(0.10, 'lowpass', 420, 1.2, 0.12, 0.28);
  }

  cueStrike(power) {
    if (!this.ensure() || this.muted) return;
    const p = Math.max(0.05, Math.min(1, power));
    this._noise(0.03, 'bandpass', 1500 + p * 700, 1.8, 0.12 + p * 0.28);
    this._tone('triangle', 620 + p * 150, 260, 0.055, 0.1 + p * 0.16);
    this._noise(0.012, 'highpass', 3200, 1.0, 0.06 + p * 0.12);
  }

  uiClick() {
    if (!this.ensure() || this.muted) return;
    this._tone('sine', 760, 520, 0.06, 0.06);
    this._noise(0.02, 'bandpass', 1800, 2, 0.03);
  }

  uiHold() {
    if (!this.ensure() || this.muted) return;
    this._tone('sine', 260, 420, 0.12, 0.035);
  }

  // Little triumphant / sympathetic stingers.
  chord(notes, { type = 'triangle', step = 0.09, duration = 0.5, gain = 0.08 } = {}) {
    if (!this.ensure() || this.muted) return;
    notes.forEach((f, i) => {
      this._tone(type, f, f, duration, gain, i * step);
      this._tone('sine', f * 2, f * 2, duration * 0.6, gain * 0.25, i * step);
    });
  }

  cheer() {
    this.chord([392, 523.25, 659.25, 783.99], { step: 0.085, duration: 0.55, gain: 0.075 });
  }

  oooh() {
    this.chord([311.13, 277.18, 233.08], { type: 'sine', step: 0.11, duration: 0.45, gain: 0.085 });
  }

  fanfare(win) {
    if (win) this.chord([392, 523.25, 659.25, 783.99, 1046.5], { step: 0.11, duration: 0.7, gain: 0.09 });
    else this.chord([392, 349.23, 311.13, 261.63], { type: 'sine', step: 0.14, duration: 0.6, gain: 0.085 });
  }
}
