import type { BigWinTier } from "@/config/bigWin";

/** Where a real asset would override the placeholder synth: public/assets/sound/<name>.mp3. */
const REAL_ASSET_URL = (name: SoundEventName): string => `${import.meta.env.BASE_URL}assets/sound/${name}.mp3`;

type SoundEventName =
  | "cascade-impact"
  | "heat-up"
  | "key-land"
  | "anticipation"
  | "free-spins-fanfare"
  | "big-win"
  | "mega-win"
  | "epic-win"
  | "ui-click"
  | "spin-start"
  | "reel-stop"
  | "win-tension"
  | "gem-shine"
  | "payout-pop"
  | "modal-open"
  | "modal-close"
  | "retrigger"
  | "free-spins-outro"
  | "big-win-tick";

const ALL_EVENT_NAMES: readonly SoundEventName[] = [
  "cascade-impact",
  "heat-up",
  "key-land",
  "anticipation",
  "free-spins-fanfare",
  "big-win",
  "mega-win",
  "epic-win",
  "ui-click",
  "spin-start",
  "reel-stop",
  "win-tension",
  "gem-shine",
  "payout-pop",
  "modal-open",
  "modal-close",
  "retrigger",
  "free-spins-outro",
  "big-win-tick",
];

/**
 * SFX follow the same placeholder-first convention as SymbolTextureFactory: each event tries to
 * load a real file from public/assets/sound/<name>.mp3 once, and falls back to a short Web Audio
 * oscillator/noise synth whenever that file is missing (which, right now, is every file). The
 * background loop (see startAmbience) has no such real-asset path yet — it's procedural-only until
 * real music is sourced separately.
 */
/** Ambience gain floor/ceiling (dry/quiet — intensity 0 — up to brighter/louder at intensity 1, see setAmbienceIntensity). Deliberately subtle: this sits under every SFX for the whole session. Only applies to the procedural drone fallback — see AMBIENCE_TRACK_GAIN for the real music track. */
const AMBIENCE_BASE_GAIN = 0.05;
const AMBIENCE_PEAK_GAIN = 0.11;
/** Lowpass cutoff (Hz) at ambience intensity 0 / 1 — brighter (less muffled) as Free Spins Heat climbs. Procedural drone fallback only. */
const AMBIENCE_BASE_CUTOFF = 420;
const AMBIENCE_PEAK_CUTOFF = 1320;
/** Looping real background track at public/assets/sound/ambience.mp3, if present — sits louder than the procedural bed since it's meant to be heard, not just felt. */
const AMBIENCE_TRACK_URL = `${import.meta.env.BASE_URL}assets/sound/ambience.mp3`;
const AMBIENCE_TRACK_GAIN = 0.35;

export class SoundManager {
  private ctx: AudioContext | null = null;
  private muted = false;
  private readonly buffers = new Map<SoundEventName, AudioBuffer>();
  private readonly loadAttempted = new Set<SoundEventName>();

  private ambienceStarted = false;
  private ambienceGain: GainNode | null = null;
  private ambienceFilter: BiquadFilterNode | null = null;
  private ambienceIntensity = 0;
  private usingRealAmbienceTrack = false;

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ambienceGain) this.ambienceGain.gain.value = muted ? 0 : this.ambienceGainTarget();
  }

  /** Call once from a user-gesture handler (first Spin tap) — unlocks the AudioContext, kicks off best-effort real-asset loads, and starts the ambient background loop. */
  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    for (const name of ALL_EVENT_NAMES) void this.tryLoadReal(ctx, name);
    this.startAmbience(ctx);
  }

  private ambienceGainTarget(): number {
    if (this.usingRealAmbienceTrack) return AMBIENCE_TRACK_GAIN;
    return AMBIENCE_BASE_GAIN + (AMBIENCE_PEAK_GAIN - AMBIENCE_BASE_GAIN) * this.ambienceIntensity;
  }

  /**
   * How "hot" the ambience should sit, 0..1 — Game calls this alongside its own Free Spins
   * ambience/Heat sync (see Game.syncHud): 0 in the base game, climbing with Heat during Free
   * Spins. Brightens the drone's filter cutoff and nudges its gain up, mirroring the visual
   * warm-tint ramp instead of just looping one static texture all game long.
   */
  setAmbienceIntensity(fraction: number): void {
    this.ambienceIntensity = Math.max(0, Math.min(1, fraction));
    if (this.ambienceGain && !this.muted) this.ambienceGain.gain.value = this.ambienceGainTarget();
    if (this.ambienceFilter) {
      this.ambienceFilter.frequency.value = AMBIENCE_BASE_CUTOFF + (AMBIENCE_PEAK_CUTOFF - AMBIENCE_BASE_CUTOFF) * this.ambienceIntensity;
    }
  }

  /**
   * Background loop, started once per session: tries the real track at AMBIENCE_TRACK_URL first
   * and loops it; only falls back to the procedural drone (see startProceduralAmbience) if that
   * file is missing. Muting/unmuting and setAmbienceIntensity only ever move the shared gain node,
   * never stop/restart the graph.
   */
  private startAmbience(ctx: AudioContext): void {
    if (this.ambienceStarted) return;
    this.ambienceStarted = true;

    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(ctx.destination);
    this.ambienceGain = gain;

    void this.tryLoadAmbienceTrack(ctx).then((buffer) => {
      if (!buffer) {
        this.startProceduralAmbience(ctx, gain);
        return;
      }
      this.usingRealAmbienceTrack = true;
      gain.gain.value = this.muted ? 0 : this.ambienceGainTarget();
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(gain);
      source.start();
    });
  }

  private async tryLoadAmbienceTrack(ctx: AudioContext): Promise<AudioBuffer | null> {
    try {
      const res = await fetch(AMBIENCE_TRACK_URL);
      if (!res.ok) return null;
      const data = await res.arrayBuffer();
      return await ctx.decodeAudioData(data);
    } catch {
      return null;
    }
  }

  /**
   * Placeholder ambient bed used only when no real track is present at AMBIENCE_TRACK_URL: a low
   * three-voice drone (root/fifth/detuned unison, for a slow beating warmth) through a lowpass
   * filter whose cutoff drifts on its own slow LFO, plus sparse random "ember crackle" noise bursts.
   */
  private startProceduralAmbience(ctx: AudioContext, gain: GainNode): void {
    gain.gain.value = this.muted ? 0 : this.ambienceGainTarget();

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = AMBIENCE_BASE_CUTOFF;
    filter.Q.value = 0.7;
    filter.connect(gain);
    this.ambienceFilter = filter;

    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.06;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 140;
    lfo.connect(lfoGain).connect(filter.frequency);
    lfo.start();

    for (const freq of [55, 55.6, 82.4]) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      const voiceGain = ctx.createGain();
      voiceGain.gain.value = 0.33;
      osc.connect(voiceGain).connect(filter);
      osc.start();
    }

    this.scheduleEmberCrackle(ctx);
  }

  /** Quiet, randomly-timed noise bursts layered into the ambience — a slow ember-crackle texture rather than a dead loop. */
  private scheduleEmberCrackle(ctx: AudioContext): void {
    const fire = (): void => {
      const gain = this.ambienceGain;
      if (gain) {
        const duration = 0.12;
        const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * duration), ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);

        const source = ctx.createBufferSource();
        source.buffer = buffer;
        const burstGain = ctx.createGain();
        burstGain.gain.value = 0.16 + Math.random() * 0.1;
        source.connect(burstGain).connect(gain);
        source.start();
      }
      setTimeout(fire, 2200 + Math.random() * 3600);
    };
    setTimeout(fire, 1500 + Math.random() * 2000);
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  private async tryLoadReal(ctx: AudioContext, name: SoundEventName): Promise<void> {
    if (this.loadAttempted.has(name)) return;
    this.loadAttempted.add(name);
    try {
      const res = await fetch(REAL_ASSET_URL(name));
      if (!res.ok) return;
      const data = await res.arrayBuffer();
      this.buffers.set(name, await ctx.decodeAudioData(data));
    } catch {
      // No real asset yet — the synthesized placeholder covers it.
    }
  }

  private playBuffer(name: SoundEventName, gain: number): boolean {
    const ctx = this.ctx;
    const buffer = ctx && this.buffers.get(name);
    if (!ctx || !buffer) return false;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gainNode = ctx.createGain();
    gainNode.gain.value = gain;
    source.connect(gainNode).connect(ctx.destination);
    source.start();
    return true;
  }

  private playTone(freq: number, duration: number, type: OscillatorType, gain: number, sweepTo?: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    if (sweepTo !== undefined) osc.frequency.linearRampToValueAtTime(sweepTo, ctx.currentTime + duration);
    const gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime(gain, ctx.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.connect(gainNode).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration);
  }

  private playNoiseBurst(duration: number, gain: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gainNode = ctx.createGain();
    gainNode.gain.value = gain;
    source.connect(gainNode).connect(ctx.destination);
    source.start();
  }

  private trigger(name: SoundEventName, gain: number, synth: () => void): void {
    if (this.muted) return;
    this.ensureContext();
    if (this.playBuffer(name, gain)) return;
    synth();
  }

  /** Hammer strike — pitch rises with Heat level, per the spec's "anvil strike sound gets higher pitched". */
  playCascadeImpact(heatLevel: number): void {
    const freq = 110 * (1 + (heatLevel - 1) * 0.12);
    this.trigger("cascade-impact", 0.6, () => {
      this.playNoiseBurst(0.08, 0.18);
      this.playTone(freq, 0.18, "triangle", 0.3);
    });
  }

  /** Rising flame rumble when Heat ticks up a level. */
  playHeatLevelUp(): void {
    this.trigger("heat-up", 0.48, () => this.playTone(220, 0.35, "sawtooth", 0.18, 440));
  }

  /** Metal clink when a scatter key lands. */
  playKeyLand(): void {
    this.trigger("key-land", 0.48, () => this.playTone(1200, 0.2, "triangle", 0.24, 1800));
  }

  /** Sustained low rising drone — plays once enough scatter keys have landed to make the bonus feel within reach, while the remaining reels crawl to a stop. */
  playAnticipation(): void {
    this.trigger("anticipation", 0.48, () => this.playTone(130, 1.1, "sawtooth", 0.17, 185));
  }

  /** Fanfare when entering Free Spins. */
  playFreeSpinsFanfare(): void {
    this.trigger("free-spins-fanfare", 0.6, () => {
      const notes = [523, 659, 784, 1047];
      notes.forEach((freq, i) => setTimeout(() => this.playTone(freq, 0.25, "square", 0.24), i * 110));
    });
  }

  playBigWin(tier: BigWinTier): void {
    const name: SoundEventName = tier === "big" ? "big-win" : tier === "mega" ? "mega-win" : "epic-win";
    const duration = tier === "big" ? 0.6 : tier === "mega" ? 0.9 : 1.3;
    const base = tier === "big" ? 440 : tier === "mega" ? 523 : 659;
    this.trigger(name, 0.72, () => {
      this.playTone(base, duration, "sawtooth", 0.3, base * 2);
      this.playNoiseBurst(duration * 0.5, 0.12);
    });
  }

  /** Short tactile click — any Button press (Spin, Turbo, Bet±, Info, Sound, modals). */
  playUiClick(): void {
    this.trigger("ui-click", 0.3, () => this.playTone(950, 0.05, "square", 0.14, 650));
  }

  /** Sharp upward whoosh — the reels lurch into motion at spin start. */
  playSpinStart(): void {
    this.trigger("spin-start", 0.36, () => {
      this.playNoiseBurst(0.15, 0.1);
      this.playTone(260, 0.22, "sawtooth", 0.18, 520);
    });
  }

  /** Short mechanical thud — a reel column locks into place (first spin and drop after a cascade). */
  playReelStop(): void {
    this.trigger("reel-stop", 0.36, () => {
      this.playNoiseBurst(0.04, 0.12);
      this.playTone(180, 0.08, "triangle", 0.22);
    });
  }

  /** Rising "wind-up" rumble for highlightDuration — plays before winning symbols pop. */
  playWinTension(durationMs: number): void {
    this.trigger("win-tension", 0.36, () => this.playTone(260, Math.max(0.05, durationMs / 1000), "sawtooth", 0.14, 520));
  }

  /** Crystal glint — a shine pass over the gems before they crack. */
  playGemShine(): void {
    this.trigger("gem-shine", 0.42, () => {
      this.playTone(1400, 0.2, "sine", 0.14, 2100);
      this.playTone(1800, 0.25, "sine", 0.1, 2600);
    });
  }

  /** Short chime — the floating payout number appears above a cluster. */
  playPayoutPop(): void {
    this.trigger("payout-pop", 0.24, () => this.playTone(1500, 0.12, "triangle", 0.18, 1900));
  }

  /** Soft whoosh when a modal/overlay opens (Paytable). */
  playModalOpen(): void {
    this.trigger("modal-open", 0.36, () => this.playTone(320, 0.18, "sine", 0.18, 560));
  }

  /** Soft whoosh when a modal/overlay closes (Paytable). */
  playModalClose(): void {
    this.trigger("modal-close", 0.36, () => this.playTone(560, 0.16, "sine", 0.14, 320));
  }

  /** Bright double chime — enough keys landed during the bonus to retrigger it. */
  playRetrigger(): void {
    this.trigger("retrigger", 0.54, () => {
      [784, 988].forEach((freq, i) => setTimeout(() => this.playTone(freq, 0.2, "square", 0.22), i * 90));
    });
  }

  /** Fading fanfare (mirrors playFreeSpinsFanfare) — the Free Spins bonus ends. */
  playFreeSpinsOutro(): void {
    this.trigger("free-spins-outro", 0.54, () => {
      const notes = [1047, 784, 659, 523];
      notes.forEach((freq, i) => setTimeout(() => this.playTone(freq, 0.22, "square", 0.22), i * 100));
    });
  }

  /** Short counter tick in BigWinOverlay — pitch rises with progress 0..1. */
  playBigWinTick(progress: number): void {
    this.trigger("big-win-tick", 0.18, () => this.playTone(600 + progress * 700, 0.05, "square", 0.12));
  }
}

/** The single shared instance — used from Game, Button, and BoardView so mute/AudioContext stay unified across the game. */
export const sound = new SoundManager();
