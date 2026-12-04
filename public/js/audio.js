// Procedural Synth-Western & Cyber-Kinetic Web Audio Engine

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.masterGain = null;
    this.noiseBuffer = null;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.48;
    this.masterGain.connect(this.ctx.destination);

    // Pre-generate 1 second white/pink noise buffer for crisp percussion & gun blasts
    const length = this.ctx.sampleRate * 1.0;
    this.noiseBuffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.48, this.ctx.currentTime, 0.02);
    }
    return this.muted;
  }

  // Punchy Cyber-Western Kinetic Revolver Shot
  playShot(slotIndex = 0) {
    this.init();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const pitchShift = 1 + ((slotIndex % 5) - 2) * 0.045;

    // 1. Sub-kinetic thump (body of revolver blast)
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(210 * pitchShift, t);
    sub.frequency.exponentialRampToValueAtTime(38, t + 0.16);
    subGain.gain.setValueAtTime(0.65, t);
    subGain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    sub.connect(subGain);
    subGain.connect(this.masterGain);
    sub.start(t);
    sub.stop(t + 0.19);

    // 2. Cyber-laser plasma pew/snap
    const zap = this.ctx.createOscillator();
    const zapGain = this.ctx.createGain();
    zap.type = 'sawtooth';
    zap.frequency.setValueAtTime(1180 * pitchShift, t);
    zap.frequency.exponentialRampToValueAtTime(145 * pitchShift, t + 0.11);
    zapGain.gain.setValueAtTime(0.28, t);
    zapGain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    zap.connect(zapGain);
    zapGain.connect(this.masterGain);
    zap.start(t);
    zap.stop(t + 0.13);

    // 3. Gunpowder / kinetic crack (bandpass noise burst)
    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1850 * pitchShift, t);
      filter.Q.value = 1.1;

      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.52, t);
      nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.13);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.masterGain);
      noise.start(t);
      noise.stop(t + 0.14);
    }
  }

  // Empty chamber dry metallic click
  playDryClick() {
    this.init();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(920, t);
    osc.frequency.exponentialRampToValueAtTime(320, t + 0.035);
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.045);
  }

  // Shield break crackle
  playShieldHit() {
    this.init();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(680, t);
    osc.frequency.linearRampToValueAtTime(1420, t + 0.06);
    osc.frequency.exponentialRampToValueAtTime(220, t + 0.22);
    g.gain.setValueAtTime(0.35, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.23);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.24);
  }

  // Mid-air bullet-vs-bullet western ricochet clang!
  playClash() {
    this.init();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    [1640, 2480].forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.55, t + 0.24);
      g.gain.setValueAtTime(0.24 / (idx + 1), t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.26);
    });
  }

  // Energy barrier / repulsor pad bounce
  playBounce(intensity = 0.6) {
    this.init();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(290, t + 0.08);
    g.gain.setValueAtTime(Math.min(0.22, 0.14 * intensity), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  // Pistol Elimination Explosion + Dramatic Cyber Drop
  playElimination() {
    this.init();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;

    // Deep bass drop
    const bass = this.ctx.createOscillator();
    const bGain = this.ctx.createGain();
    bass.type = 'sawtooth';
    bass.frequency.setValueAtTime(165, t);
    bass.frequency.exponentialRampToValueAtTime(28, t + 0.52);
    bGain.gain.setValueAtTime(0.6, t);
    bGain.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    bass.connect(bGain);
    bGain.connect(this.masterGain);
    bass.start(t);
    bass.stop(t + 0.56);

    // Filtered explosion roar
    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2400, t);
      filter.frequency.exponentialRampToValueAtTime(180, t + 0.45);
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.65, t);
      nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.46);
      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.masterGain);
      noise.start(t);
      noise.stop(t + 0.48);
    }
  }

  // 3 - 2 - 1 - DRAW! Countdown tones
  playCountdown(isDraw = false) {
    this.init();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    if (!isDraw) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(440, t);
      g.gain.setValueAtTime(0.24, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.15);
    } else {
      // Cyber-Western "DRAW!" chord bell
      [587.33, 880, 1174.66].forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = i === 0 ? 'sawtooth' : 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.22, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
        osc.connect(g);
        g.connect(this.masterGain);
        osc.start(t);
        osc.stop(t + 0.38);
      });
    }
  }

  // Ennio-Morricone-meets-Synthwave Outlaw Sting on Round Win
  playRoundWin() {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    // Classic Spaghetti-Western minor-fourth interval motif in synthwave form: E5 -> A5 -> E5 -> D5 -> B4
    const notes = [
      { f: 659.25, d: 0.0, len: 0.16 },
      { f: 880.00, d: 0.14, len: 0.24 },
      { f: 659.25, d: 0.34, len: 0.16 },
      { f: 587.33, d: 0.50, len: 0.18 },
      { f: 493.88, d: 0.68, len: 0.42 }
    ];
    notes.forEach((n) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 2100;

      osc.frequency.setValueAtTime(n.f, now + n.d);
      g.gain.setValueAtTime(0.001, now + n.d);
      g.gain.linearRampToValueAtTime(0.2, now + n.d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + n.d + n.len);

      osc.connect(filter);
      filter.connect(g);
      g.connect(this.masterGain);
      osc.start(now + n.d);
      osc.stop(now + n.d + n.len + 0.02);
    });
  }
}

export const sound = new SoundEngine();
