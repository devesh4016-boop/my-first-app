/**
 * Procedural playful Web Audio sound synthesizer for Flurry Ridge.
 * Zero external audio assets. All sounds synthesized cleanly on the fly.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // Continuous engine loop
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;

  // Continuous snow-scrape loop
  private scrapeSource: AudioBufferSourceNode | null = null;
  private scrapeFilter: BiquadFilterNode | null = null;
  private scrapeGain: GainNode | null = null;

  // Continuous drift whoosh loop
  private driftSource: AudioBufferSourceNode | null = null;
  private driftFilter: BiquadFilterNode | null = null;
  private driftGain: GainNode | null = null;

  private muted = false;
  private unlocked = false;
  private lastChimeTime = 0;

  // Cheerful C-major pentatonic scale frequencies spanning two octaves
  private readonly scaleNotes = [
    523.25, 587.33, 659.25, 783.99, 880.0,
    1046.5, 1174.66, 1318.51, 1567.98, 1760.0,
  ];

  constructor(initialMuted = false) {
    this.muted = initialMuted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(m ? 0 : 0.42, this.ctx.currentTime, 0.04);
    }
  }

  public unlock(): void {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.42;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Shared 2-second white noise buffer
      const bufSize = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;

      // Cozy purring diesel engine hum
      const engFilter = ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 175;
      engFilter.Q.value = 1.6;
      const engGain = ctx.createGain();
      engGain.gain.value = 0;
      engFilter.connect(engGain);
      engGain.connect(master);

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 54;
      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 108;
      const osc2Gain = ctx.createGain();
      osc2Gain.gain.value = 0.4;
      osc1.connect(engFilter);
      osc2.connect(osc2Gain);
      osc2Gain.connect(engFilter);
      osc1.start();
      osc2.start();

      this.engineOsc1 = osc1;
      this.engineOsc2 = osc2;
      this.engineFilter = engFilter;
      this.engineGain = engGain;

      // Soft snow-scrape hiss
      const scrapeSrc = ctx.createBufferSource();
      scrapeSrc.buffer = buf;
      scrapeSrc.loop = true;
      const scrapeFilter = ctx.createBiquadFilter();
      scrapeFilter.type = 'bandpass';
      scrapeFilter.frequency.value = 1400;
      scrapeFilter.Q.value = 0.8;
      const scrapeGain = ctx.createGain();
      scrapeGain.gain.value = 0;
      scrapeSrc.connect(scrapeFilter);
      scrapeFilter.connect(scrapeGain);
      scrapeGain.connect(master);
      scrapeSrc.start();

      this.scrapeSource = scrapeSrc;
      this.scrapeFilter = scrapeFilter;
      this.scrapeGain = scrapeGain;

      // Airy drift powder whoosh
      const driftSrc = ctx.createBufferSource();
      driftSrc.buffer = buf;
      driftSrc.loop = true;
      const driftFilter = ctx.createBiquadFilter();
      driftFilter.type = 'bandpass';
      driftFilter.frequency.value = 620;
      driftFilter.Q.value = 1.5;
      const driftGain = ctx.createGain();
      driftGain.gain.value = 0;
      driftSrc.connect(driftFilter);
      driftFilter.connect(driftGain);
      driftGain.connect(master);
      driftSrc.start();

      this.driftSource = driftSrc;
      this.driftFilter = driftFilter;
      this.driftGain = driftGain;

      this.unlocked = true;
    } catch {
      // Audio unavailable
    }
  }

  public updateContinuous(
    active: boolean,
    speedNorm: number,
    scrapeIntensity: number,
    driftIntensity: number
  ): void {
    if (!this.ctx || !this.unlocked) return;
    const t = this.ctx.currentTime;
    const s = Math.max(0, Math.min(1.3, speedNorm));

    if (this.engineOsc1 && this.engineOsc2 && this.engineFilter && this.engineGain) {
      const targetVol = active ? 0.055 + s * 0.055 : 0;
      this.engineGain.gain.setTargetAtTime(targetVol, t, 0.08);
      this.engineOsc1.frequency.setTargetAtTime(48 + s * 56 + driftIntensity * 14, t, 0.06);
      this.engineOsc2.frequency.setTargetAtTime(96 + s * 112 + driftIntensity * 28, t, 0.06);
      this.engineFilter.frequency.setTargetAtTime(160 + s * 220 + driftIntensity * 120, t, 0.08);
    }

    if (this.scrapeGain && this.scrapeFilter) {
      const targetScrape = active ? Math.min(0.18, scrapeIntensity * 0.16) : 0;
      this.scrapeGain.gain.setTargetAtTime(targetScrape, t, 0.05);
      this.scrapeFilter.frequency.setTargetAtTime(950 + s * 1150, t, 0.06);
    }

    if (this.driftGain && this.driftFilter) {
      const targetDrift = active ? Math.min(0.17, driftIntensity * 0.16) : 0;
      this.driftGain.gain.setTargetAtTime(targetDrift, t, 0.05);
      this.driftFilter.frequency.setTargetAtTime(520 + driftIntensity * 900, t, 0.05);
    }
  }

  public playCoinChime(comboLevel = 1): void {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    if (t - this.lastChimeTime < 0.065) return;
    this.lastChimeTime = t;

    const idx = Math.min(this.scaleNotes.length - 1, Math.max(0, comboLevel - 1));
    const freq = this.scaleNotes[idx];

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.015, t + 0.08);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.14, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.24);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    osc.start(t);
    osc.stop(t + 0.26);
  }

  public playComboUp(comboMult: number): void {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const baseIdx = Math.min(this.scaleNotes.length - 3, Math.max(0, comboMult - 1));
    [0, 2].forEach((offset, i) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = 'sine';
      const st = t + i * 0.055;
      osc.frequency.setValueAtTime(this.scaleNotes[baseIdx + offset], st);
      gain.gain.setValueAtTime(0.001, st);
      gain.gain.linearRampToValueAtTime(0.16, st + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0008, st + 0.32);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(st);
      osc.stop(st + 0.34);
    });
  }

  public playBoost(): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const t = this.ctx.currentTime;
    // Playful turbo whoosh
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(320, t);
    filter.frequency.exponentialRampToValueAtTime(1950, t + 0.24);
    filter.Q.value = 1.8;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.24, t + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain!);
    src.start(t);
    src.stop(t + 0.4);

    // Subtle rising synth sparkle
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, t);
    osc.frequency.exponentialRampToValueAtTime(523.25, t + 0.22);
    og.gain.setValueAtTime(0.08, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    osc.connect(og);
    og.connect(this.masterGain!);
    osc.start(t);
    osc.stop(t + 0.3);
  }

  public playSnowmanBonk(): void {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    // Bouncy playful boing
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, t);
    osc.frequency.exponentialRampToValueAtTime(190, t + 0.09);
    osc.frequency.exponentialRampToValueAtTime(560, t + 0.2);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.24, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    osc.start(t);
    osc.stop(t + 0.28);
  }

  public playGoldenDrift(): void {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    // Sparkling sleigh-bell chord
    const notes = [659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((n, i) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = 'sine';
      const st = t + i * 0.045;
      osc.frequency.setValueAtTime(n, st);
      gain.gain.setValueAtTime(0.001, st);
      gain.gain.linearRampToValueAtTime(0.14, st + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0008, st + 0.45);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(st);
      osc.stop(st + 0.48);
    });
  }

  public playBump(strength = 0.5): void {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(125, t);
    osc.frequency.exponentialRampToValueAtTime(48, t + 0.12);
    const amp = Math.min(0.25, 0.09 + strength * 0.14);
    gain.gain.setValueAtTime(amp, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    osc.start(t);
    osc.stop(t + 0.17);
  }

  public playPurchase(): void {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    [523.25, 659.25, 1046.5].forEach((n, i) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = 'triangle';
      const st = t + i * 0.06;
      osc.frequency.setValueAtTime(n, st);
      gain.gain.setValueAtTime(0.001, st);
      gain.gain.linearRampToValueAtTime(0.16, st + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, st + 0.34);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(st);
      osc.stop(st + 0.36);
    });
  }

  public playDayComplete(): void {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const melody = [523.25, 659.25, 783.99, 1046.5, 987.77, 1046.5];
    const times = [0, 0.09, 0.18, 0.28, 0.42, 0.54];
    melody.forEach((n, i) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = 'triangle';
      const st = t + times[i];
      osc.frequency.setValueAtTime(n, st);
      gain.gain.setValueAtTime(0.001, st);
      gain.gain.linearRampToValueAtTime(0.18, st + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0008, st + (i === melody.length - 1 ? 0.72 : 0.28));
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(st);
      osc.stop(st + 0.76);
    });
  }

  public playClick(): void {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(740, t);
    osc.frequency.exponentialRampToValueAtTime(520, t + 0.05);
    gain.gain.setValueAtTime(0.09, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    osc.start(t);
    osc.stop(t + 0.07);
  }

  public dispose(): void {
    try {
      this.engineOsc1?.stop();
      this.engineOsc2?.stop();
      this.scrapeSource?.stop();
      this.driftSource?.stop();
      void this.ctx?.close();
    } catch {
      // ignore
    }
    this.ctx = null;
    this.unlocked = false;
  }
}
