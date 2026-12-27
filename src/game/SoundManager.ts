/**
 * Procedural Web Audio API synthesizer for Flurry Ridge.
 * Zero external audio files — synthesizes diesel engine rumble, snow crunch,
 * metallic asphalt scrape, heavy collision thuds, gift crate chimes,
 * level completion jingles, and looping winter wind ambience on the fly.
 */

export const SOUND_MUTE_STORAGE_KEY = 'flurry_sound_muted';

export interface ContinuousAudioState {
  /** Whether active gameplay driving loop is running (engine/scrape active). */
  active: boolean;
  /** Normalized truck speed (0 = stopped, 1 = max cruising speed, >1 = boost). */
  speedNorm: number;
  /** 0..1 intensity when blade is down and actively clearing unplowed snow tiles. */
  snowClearIntensity: number;
  /** 0..1 intensity when driving fast with blade down across bare asphalt. */
  asphaltScrapeIntensity: number;
  /** 0..1 heavy snow push load affecting diesel pitch & volume under torque. */
  heavySnowLoad: number;
  /** 0..1 drift/powder slide intensity. */
  driftIntensity: number;
  /** 0..1 ambient winter wind intensity (gentle breeze even on title/pause). */
  windIntensity?: number;
}

function readStoredMute(fallback: boolean): boolean {
  try {
    const raw = window.localStorage.getItem(SOUND_MUTE_STORAGE_KEY);
    if (raw === 'true' || raw === '1') return true;
    if (raw === 'false' || raw === '0') return false;
  } catch {
    // localStorage unavailable
  }
  return fallback;
}

function writeStoredMute(muted: boolean): void {
  try {
    window.localStorage.setItem(SOUND_MUTE_STORAGE_KEY, muted ? 'true' : 'false');
  } catch {
    // localStorage unavailable
  }
}

export class SoundManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // 1. Continuous diesel engine rumble (sawtooth + triangle + filtered noise)
  private engineOscSaw: OscillatorNode | null = null;
  private engineOscTri: OscillatorNode | null = null;
  private engineNoiseSource: AudioBufferSourceNode | null = null;
  private engineNoiseGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  // 2. Continuous snow plowing crunch/whoosh (soft bandpass white noise)
  private snowSource: AudioBufferSourceNode | null = null;
  private snowFilter: BiquadFilterNode | null = null;
  private snowGain: GainNode | null = null;

  // 3. Continuous bare asphalt metallic scrape (high-pass + resonant metallic ring)
  private asphaltSource: AudioBufferSourceNode | null = null;
  private asphaltHighpass: BiquadFilterNode | null = null;
  private asphaltRing: BiquadFilterNode | null = null;
  private asphaltGain: GainNode | null = null;

  // 4. Continuous drift powder whoosh
  private driftSource: AudioBufferSourceNode | null = null;
  private driftFilter: BiquadFilterNode | null = null;
  private driftGain: GainNode | null = null;

  // 5. Looping winter wind ambience (bandpass white noise modulated by slow LFOs)
  private windSource: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private windFreqLfo: OscillatorNode | null = null;
  private windFreqLfoGain: GainNode | null = null;
  private windAmpLfo: OscillatorNode | null = null;
  private windAmpLfoGain: GainNode | null = null;

  private muted = false;
  private unlocked = false;
  private lastChimeTime = 0;

  // Cheerful C-major pentatonic scale frequencies spanning two octaves
  private readonly scaleNotes = [
    523.25, 587.33, 659.25, 783.99, 880.0,
    1046.5, 1174.66, 1318.51, 1567.98, 1760.0,
  ];

  constructor(initialMuted = false) {
    this.muted = readStoredMute(initialMuted);
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(m: boolean, persist = true): void {
    this.muted = m;
    if (persist) {
      writeStoredMute(m);
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(m ? 0 : 0.45, this.ctx.currentTime, 0.04);
    }
  }

  public toggleMute(): boolean {
    const next = !this.muted;
    this.setMuted(next, true);
    return next;
  }

  /**
   * Initializes or resumes the Web Audio graph. Safe to call on every keypress/click.
   */
  public unlock(): void {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.45;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Shared 2.5-second white noise buffer for wind, snow crunch, exhaust, and scrapes
      const bufSize = Math.floor(ctx.sampleRate * 2.5);
      const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;

      // --- 1. Diesel Engine Rumble (filtered sawtooth + triangle + subtle exhaust noise) ---
      const engFilter = ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 170;
      engFilter.Q.value = 1.7;

      const engGain = ctx.createGain();
      engGain.gain.value = 0;
      engFilter.connect(engGain);
      engGain.connect(master);

      const oscSaw = ctx.createOscillator();
      oscSaw.type = 'sawtooth';
      oscSaw.frequency.value = 48;

      const oscTri = ctx.createOscillator();
      oscTri.type = 'triangle';
      oscTri.frequency.value = 96;
      const triGain = ctx.createGain();
      triGain.gain.value = 0.44;

      const engNoiseSrc = ctx.createBufferSource();
      engNoiseSrc.buffer = buf;
      engNoiseSrc.loop = true;
      const engNoiseFilter = ctx.createBiquadFilter();
      engNoiseFilter.type = 'bandpass';
      engNoiseFilter.frequency.value = 135;
      engNoiseFilter.Q.value = 1.1;
      const engNoiseGain = ctx.createGain();
      engNoiseGain.gain.value = 0.2;

      oscSaw.connect(engFilter);
      oscTri.connect(triGain);
      triGain.connect(engFilter);
      engNoiseSrc.connect(engNoiseFilter);
      engNoiseFilter.connect(engNoiseGain);
      engNoiseGain.connect(engFilter);

      oscSaw.start();
      oscTri.start();
      engNoiseSrc.start();

      this.engineOscSaw = oscSaw;
      this.engineOscTri = oscTri;
      this.engineNoiseSource = engNoiseSrc;
      this.engineNoiseGain = engNoiseGain;
      this.engineFilter = engFilter;
      this.engineGain = engGain;

      // --- 2. Snow Plowing Crunch / Whoosh (soft filtered white noise) ---
      const snowSrc = ctx.createBufferSource();
      snowSrc.buffer = buf;
      snowSrc.loop = true;
      const snowFilter = ctx.createBiquadFilter();
      snowFilter.type = 'bandpass';
      snowFilter.frequency.value = 1150;
      snowFilter.Q.value = 0.7;
      const snowGain = ctx.createGain();
      snowGain.gain.value = 0;
      snowSrc.connect(snowFilter);
      snowFilter.connect(snowGain);
      snowGain.connect(master);
      snowSrc.start();

      this.snowSource = snowSrc;
      this.snowFilter = snowFilter;
      this.snowGain = snowGain;

      // --- 3. Metallic Asphalt Scrape (high-pass + resonant metal ring) ---
      const asphaltSrc = ctx.createBufferSource();
      asphaltSrc.buffer = buf;
      asphaltSrc.loop = true;
      const asphaltHp = ctx.createBiquadFilter();
      asphaltHp.type = 'highpass';
      asphaltHp.frequency.value = 2600;
      asphaltHp.Q.value = 0.9;
      const asphaltRing = ctx.createBiquadFilter();
      asphaltRing.type = 'peaking';
      asphaltRing.frequency.value = 3650;
      asphaltRing.Q.value = 4.2;
      asphaltRing.gain.value = 9;
      const asphaltGain = ctx.createGain();
      asphaltGain.gain.value = 0;
      asphaltSrc.connect(asphaltHp);
      asphaltHp.connect(asphaltRing);
      asphaltRing.connect(asphaltGain);
      asphaltGain.connect(master);
      asphaltSrc.start();

      this.asphaltSource = asphaltSrc;
      this.asphaltHighpass = asphaltHp;
      this.asphaltRing = asphaltRing;
      this.asphaltGain = asphaltGain;

      // --- 4. Drift Powder Whoosh ---
      const driftSrc = ctx.createBufferSource();
      driftSrc.buffer = buf;
      driftSrc.loop = true;
      const driftFilter = ctx.createBiquadFilter();
      driftFilter.type = 'bandpass';
      driftFilter.frequency.value = 620;
      driftFilter.Q.value = 1.45;
      const driftGain = ctx.createGain();
      driftGain.gain.value = 0;
      driftSrc.connect(driftFilter);
      driftFilter.connect(driftGain);
      driftGain.connect(master);
      driftSrc.start();

      this.driftSource = driftSrc;
      this.driftFilter = driftFilter;
      this.driftGain = driftGain;

      // --- 5. Winter Wind Ambience (looping bandpass white noise + gentle LFO sweep) ---
      const windSrc = ctx.createBufferSource();
      windSrc.buffer = buf;
      windSrc.loop = true;
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 390;
      windFilter.Q.value = 1.9;
      const windGain = ctx.createGain();
      windGain.gain.value = 0.032;

      const windFreqLfo = ctx.createOscillator();
      windFreqLfo.type = 'sine';
      windFreqLfo.frequency.value = 0.11;
      const windFreqLfoGain = ctx.createGain();
      windFreqLfoGain.gain.value = 165;
      windFreqLfo.connect(windFreqLfoGain);
      windFreqLfoGain.connect(windFilter.frequency);

      const windAmpLfo = ctx.createOscillator();
      windAmpLfo.type = 'sine';
      windAmpLfo.frequency.value = 0.07;
      const windAmpLfoGain = ctx.createGain();
      windAmpLfoGain.gain.value = 0.014;
      windAmpLfo.connect(windAmpLfoGain);
      windAmpLfoGain.connect(windGain.gain);

      windSrc.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(master);

      windSrc.start();
      windFreqLfo.start();
      windAmpLfo.start();

      this.windSource = windSrc;
      this.windFilter = windFilter;
      this.windGain = windGain;
      this.windFreqLfo = windFreqLfo;
      this.windFreqLfoGain = windFreqLfoGain;
      this.windAmpLfo = windAmpLfo;
      this.windAmpLfoGain = windAmpLfoGain;

      this.unlocked = true;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
    } catch {
      // Web Audio unavailable in this environment
    }
  }

  /**
   * Updates all continuous synthesized layers (diesel rumble, snow crunch,
   * metallic asphalt scrape, drift whoosh, and winter wind ambience).
   */
  public updateState(state: ContinuousAudioState): void {
    if (!this.ctx || !this.unlocked) return;
    const t = this.ctx.currentTime;
    const s = Math.max(0, Math.min(1.4, state.speedNorm));
    const heavy = Math.max(0, Math.min(1, state.heavySnowLoad));
    const snow = Math.max(0, Math.min(1, state.snowClearIntensity));
    const asphalt = Math.max(0, Math.min(1, state.asphaltScrapeIntensity));
    const drift = Math.max(0, Math.min(1, state.driftIntensity));
    const wind = Math.max(0, Math.min(1, state.windIntensity ?? (state.active ? 0.55 : 0.42)));

    // Diesel engine rumble scaled by speed & heavy snow load
    if (
      this.engineOscSaw &&
      this.engineOscTri &&
      this.engineFilter &&
      this.engineGain &&
      this.engineNoiseGain
    ) {
      const targetVol = state.active ? 0.055 + s * 0.055 + heavy * 0.032 : 0;
      // Pitch rises with speed and grunts slightly deeper/louder under heavy snow torque
      const baseHz = 46 + s * 58 + drift * 12 + heavy * 11;
      this.engineGain.gain.setTargetAtTime(targetVol, t, 0.08);
      this.engineOscSaw.frequency.setTargetAtTime(baseHz, t, 0.06);
      this.engineOscTri.frequency.setTargetAtTime(baseHz * 2.0, t, 0.06);
      this.engineFilter.frequency.setTargetAtTime(155 + s * 240 + heavy * 150 + drift * 100, t, 0.08);
      this.engineNoiseGain.gain.setTargetAtTime(0.16 + s * 0.14 + heavy * 0.16, t, 0.08);
    }

    // Soft filtered white-noise snow plowing crunch/whoosh
    if (this.snowGain && this.snowFilter) {
      const targetSnow = state.active ? Math.min(0.22, snow * 0.19) : 0;
      this.snowGain.gain.setTargetAtTime(targetSnow, t, 0.05);
      this.snowFilter.frequency.setTargetAtTime(860 + s * 980 + heavy * 260, t, 0.06);
    }

    // Metallic high-pass bare asphalt scrape
    if (this.asphaltGain && this.asphaltHighpass && this.asphaltRing) {
      const targetAsphalt = state.active ? Math.min(0.14, asphalt * 0.12) : 0;
      this.asphaltGain.gain.setTargetAtTime(targetAsphalt, t, 0.045);
      this.asphaltHighpass.frequency.setTargetAtTime(2200 + s * 1350, t, 0.05);
      this.asphaltRing.frequency.setTargetAtTime(3200 + s * 1500, t, 0.05);
    }

    // Powder drift whoosh
    if (this.driftGain && this.driftFilter) {
      const targetDrift = state.active ? Math.min(0.17, drift * 0.16) : 0;
      this.driftGain.gain.setTargetAtTime(targetDrift, t, 0.05);
      this.driftFilter.frequency.setTargetAtTime(520 + drift * 880, t, 0.05);
    }

    // Subtle looping winter wind breeze
    if (this.windGain) {
      this.windGain.gain.setTargetAtTime(0.018 + wind * 0.032, t, 0.35);
    }
  }

  /**
   * Backwards-compatible wrapper matching the legacy SoundEngine signature.
   */
  public updateContinuous(
    active: boolean,
    speedNorm: number,
    scrapeIntensity: number,
    driftIntensity: number
  ): void {
    this.updateState({
      active,
      speedNorm,
      snowClearIntensity: scrapeIntensity,
      asphaltScrapeIntensity: 0,
      heavySnowLoad: scrapeIntensity > 0.15 ? Math.min(1, scrapeIntensity * 0.85) : 0,
      driftIntensity,
    });
  }

  public playCoinChime(comboLevel = 1): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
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
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.26);
  }

  /**
   * Bright sparkling chime for collecting Gift Crates (+250 cash).
   */
  public playGiftCrateChime(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const notes = [880, 1174.66, 1318.51, 1760];
    notes.forEach((n, i) => {
      const st = t + i * 0.048;
      const osc = this.ctx!.createOscillator();
      const shimmer = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(n, st);
      shimmer.type = 'sine';
      shimmer.frequency.setValueAtTime(n * 2, st);

      const shimmerGain = this.ctx!.createGain();
      shimmerGain.gain.value = 0.24;

      gain.gain.setValueAtTime(0.001, st);
      gain.gain.linearRampToValueAtTime(0.16, st + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0008, st + 0.42);

      osc.connect(gain);
      shimmer.connect(shimmerGain);
      shimmerGain.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(st);
      shimmer.start(st);
      osc.stop(st + 0.45);
      shimmer.stop(st + 0.45);
    });
  }

  public playComboUp(comboMult: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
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
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const t = this.ctx.currentTime;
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
    gain.connect(this.masterGain);
    src.start(t);
    src.stop(t + 0.4);

    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, t);
    osc.frequency.exponentialRampToValueAtTime(523.25, t + 0.22);
    og.gain.setValueAtTime(0.08, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    osc.connect(og);
    og.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.3);
  }

  public playSnowmanBonk(): void {
    this.playHeavyThud(0.85);
  }

  public playGoldenDrift(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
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

  /**
   * Heavy low-end thud for building and snowman impacts (-10 HP).
   */
  public playHeavyThud(strength = 0.75): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const s = Math.max(0.25, Math.min(1.2, strength));

    // Sub-bass body thump
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(132 + s * 22, t);
    osc.frequency.exponentialRampToValueAtTime(34, t + 0.16);
    gain.gain.setValueAtTime(Math.min(0.38, 0.18 + s * 0.18), t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.24);

    // Punchy lowpass crunch burst
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(460, t);
      filter.frequency.exponentialRampToValueAtTime(120, t + 0.14);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(Math.min(0.26, 0.11 + s * 0.12), t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      src.connect(filter);
      filter.connect(ng);
      ng.connect(this.masterGain);
      src.start(t);
      src.stop(t + 0.18);
    }
  }

  public playBump(strength = 0.5): void {
    this.playHeavyThud(strength);
  }

  public playPurchase(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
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

  /**
   * Celebratory alpine jingle played on level or contract completion.
   */
  public playLevelComplete(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const melody = [523.25, 659.25, 783.99, 1046.5, 987.77, 1046.5, 1318.51];
    const times = [0, 0.09, 0.18, 0.28, 0.42, 0.53, 0.66];
    melody.forEach((n, i) => {
      const isFinal = i === melody.length - 1;
      const st = t + times[i];
      const osc = this.ctx!.createOscillator();
      const overtone = this.ctx!.createOscillator();
      const og = this.ctx!.createGain();
      const gain = this.ctx!.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(n, st);
      overtone.type = 'sine';
      overtone.frequency.setValueAtTime(n * 1.5, st);
      og.gain.value = isFinal ? 0.25 : 0.12;

      gain.gain.setValueAtTime(0.001, st);
      gain.gain.linearRampToValueAtTime(isFinal ? 0.21 : 0.17, st + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0008, st + (isFinal ? 0.92 : 0.3));

      osc.connect(gain);
      overtone.connect(og);
      og.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(st);
      overtone.start(st);
      osc.stop(st + (isFinal ? 0.96 : 0.32));
      overtone.stop(st + (isFinal ? 0.96 : 0.32));
    });
  }

  public playDayComplete(): void {
    this.playLevelComplete();
  }

  public playClick(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(740, t);
    osc.frequency.exponentialRampToValueAtTime(520, t + 0.05);
    gain.gain.setValueAtTime(0.09, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.07);
  }

  public dispose(): void {
    try {
      this.engineOscSaw?.stop();
      this.engineOscTri?.stop();
      this.engineNoiseSource?.stop();
      this.snowSource?.stop();
      this.asphaltSource?.stop();
      this.driftSource?.stop();
      this.windSource?.stop();
      this.windFreqLfo?.stop();
      this.windAmpLfo?.stop();
      void this.ctx?.close();
    } catch {
      // ignore teardown errors
    }
    this.ctx = null;
    this.unlocked = false;
  }
}
