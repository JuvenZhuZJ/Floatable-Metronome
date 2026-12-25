import { clampBpm, type AccentLevel, type MetronomeState } from '../types';
import { SoundSynthesizer } from './soundSynth';

export interface BeatVisualEvent {
  beatIndex: number; // 0..beats-1
  subIndex: number; // 0..subdivision-1
  accent: AccentLevel;
  isCountIn: boolean;
  isMutedBar: boolean;
  mutedBarProgress?: string;
  barNumber: number;
  scheduledTime: number;
  beatDuration: number;
}

export interface MetronomeCallbacks {
  onBeatVisual: (event: BeatVisualEvent) => void;
  onBpmAutoChange: (newBpm: number) => void;
  onStateChange: (isPlaying: boolean) => void;
}

/**
 * Sample-accurate Web Audio lookahead metronome engine.
 * Supports 1–800 BPM, 1–18 beats, /2 /4 /8 /16 denominators,
 * subdivisions 1–7, swing, 4-level accents, count-in, speed trainer,
 * tap tempo, and audio-clock-synced pendulum phase.
 */
export class MetronomeEngine {
  private ctx: AudioContext | null = null;
  private synth = new SoundSynthesizer();
  private timerId: number | null = null;
  private isPlaying = false;

  private nextNoteTime = 0;
  private currentBeat = 0;
  private currentSub = 0;
  private barCount = 0;
  private isInCountIn = false;

  // Pendulum tracking synced to AudioContext.currentTime
  private lastBeatStartTime = 0;
  private lastBeatDuration = 0.5;
  private lastBeatAbsoluteIndex = 0;

  // Tap tempo timestamps
  private tapTimestamps: number[] = [];

  private getState: () => MetronomeState;
  private callbacks: MetronomeCallbacks;

  private readonly lookaheadMs = 20;
  private readonly scheduleAheadSec = 0.09;

  constructor(getState: () => MetronomeState, callbacks: MetronomeCallbacks) {
    this.getState = getState;
    this.callbacks = callbacks;
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  async loadCustomSound(channelIndex: number, dataUrl: string): Promise<void> {
    const ctx = this.ensureContext();
    await this.synth.loadCustomBuffer(ctx, channelIndex, dataUrl);
  }

  clearCustomSound(channelIndex: number): void {
    this.synth.clearCustomBuffer(channelIndex);
  }

  previewChannel(channelIndex: 0 | 1 | 2): void {
    const ctx = this.ensureContext();
    const state = this.getState();
    const cfg = state.accentChannels[channelIndex];
    const accent = (channelIndex + 1) as AccentLevel;
    this.synth.playSound(
      ctx,
      cfg.sound,
      ctx.currentTime + 0.01,
      cfg.volume / 100,
      accent,
      1,
      false,
      channelIndex
    );
  }

  get running(): boolean {
    return this.isPlaying;
  }

  start(): void {
    if (this.isPlaying) return;
    const ctx = this.ensureContext();
    const state = this.getState();

    // If Speed Trainer is enabled, snap to startBpm at launch
    if (state.speedTrainer.enabled) {
      this.callbacks.onBpmAutoChange(clampBpm(state.speedTrainer.startBpm));
    }

    this.isPlaying = true;
    this.currentBeat = 0;
    this.currentSub = 0;
    this.barCount = 0;
    this.isInCountIn = state.startCountIn;
    this.nextNoteTime = ctx.currentTime + 0.03;
    this.lastBeatStartTime = this.nextNoteTime;
    this.lastBeatDuration = this.getBeatDurationSec(this.getState());
    this.lastBeatAbsoluteIndex = 0;

    this.callbacks.onStateChange(true);
    this.scheduler();
    this.timerId = window.setInterval(() => this.scheduler(), this.lookaheadMs);
  }

  stop(): void {
    if (!this.isPlaying) return;
    this.isPlaying = false;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    this.callbacks.onStateChange(false);
  }

  toggle(): void {
    if (this.isPlaying) {
      this.stop();
    } else {
      this.start();
    }
  }

  tap(): number | null {
    const now = performance.now();
    if (
      this.tapTimestamps.length > 0 &&
      now - this.tapTimestamps[this.tapTimestamps.length - 1] > 2500
    ) {
      this.tapTimestamps = [];
    }
    this.tapTimestamps.push(now);
    if (this.tapTimestamps.length > 8) {
      this.tapTimestamps.shift();
    }
    if (this.tapTimestamps.length < 2) {
      return null;
    }
    let total = 0;
    for (let i = 1; i < this.tapTimestamps.length; i++) {
      total += this.tapTimestamps[i] - this.tapTimestamps[i - 1];
    }
    const avgMs = total / (this.tapTimestamps.length - 1);
    if (avgMs <= 0) return null;
    return clampBpm(60000 / avgMs);
  }

  /**
   * Returns normalized pendulum position in [0, 1] smoothly sweeping back and forth
   * on each beat, locked to AudioContext.currentTime.
   */
  getPendulumPosition(): number {
    if (!this.isPlaying || !this.ctx) return 0.5;
    const elapsed = this.ctx.currentTime - this.lastBeatStartTime;
    const dur = Math.max(0.05, this.lastBeatDuration);
    const frac = Math.min(1, Math.max(0, elapsed / dur));
    // Smooth sinusoidal easing for natural pendulum physics
    const eased = 0.5 - 0.5 * Math.cos(Math.PI * frac);
    const goingRight = this.lastBeatAbsoluteIndex % 2 === 0;
    return goingRight ? eased : 1 - eased;
  }

  private getBeatDurationSec(state: MetronomeState): number {
    // Scale beat duration by denominator relative to quarter note (/4)
    const denomFactor = 4 / state.denominator;
    return (60 / clampBpm(state.bpm)) * denomFactor;
  }

  private getEffectiveSubdivision(state: MetronomeState): number {
    const pattern = state.rhythmPattern ?? (state.jazzRide ? 'jazz_ride' : 'even');
    switch (pattern) {
      case 'jazz_ride':
      case 'upbeats':
      case 'rock_8ths':
        return 2;
      case 'triplet_shuffle':
        return 3;
      case 'dotted_8th':
      case 'bossa_nova':
      case 'son_clave':
      case 'rumba_clave':
      case 'funk_sync':
        return 4;
      case 'even':
      default:
        return Math.max(1, Math.min(8, state.subdivision));
    }
  }

  private getSubdivisionStepDuration(state: MetronomeState, subIndex: number): number {
    const beatDur = this.getBeatDurationSec(state);
    const sub = this.getEffectiveSubdivision(state);
    if (sub === 1) return beatDur;

    const pattern = state.rhythmPattern ?? (state.jazzRide ? 'jazz_ride' : 'even');
    const straightOnly =
      pattern === 'dotted_8th' ||
      pattern === 'bossa_nova' ||
      pattern === 'son_clave' ||
      pattern === 'rumba_clave' ||
      pattern === 'rock_8ths';

    // Apply swing ratio (50%..75%) for even ÷2/÷4, Jazz Ride, Upbeats, and Funk
    if ((sub === 2 || sub === 4) && !straightOnly && state.swing > 50) {
      const pairDur = beatDur / (sub / 2);
      const swingFrac = Math.min(0.75, Math.max(0.5, state.swing / 100));
      return subIndex % 2 === 0 ? pairDur * swingFrac : pairDur * (1 - swingFrac);
    }

    return beatDur / sub;
  }

  private scheduler(): void {
    if (!this.isPlaying || !this.ctx) return;
    while (this.nextNoteTime < this.ctx.currentTime + this.scheduleAheadSec) {
      this.scheduleCurrentStep(this.nextNoteTime);
      this.advanceStep();
    }
  }

  private scheduleCurrentStep(time: number): void {
    if (!this.ctx) return;
    const state = this.getState();
    const beatIdx = this.currentBeat % state.beats;
    const subIdx = this.currentSub;
    const isMainBeat = subIdx === 0;
    const beatDur = this.getBeatDurationSec(state);
    const pattern = state.rhythmPattern ?? (state.jazzRide ? 'jazz_ride' : 'even');

    // Muted-Bars Pocket Trainer check
    let isMutedBar = false;
    let mutedBarProgress: string | undefined;
    if (!this.isInCountIn && state.mutedBars.enabled) {
      const playBars = Math.max(1, state.mutedBars.playBars);
      const muteBars = Math.max(1, state.mutedBars.muteBars);
      const cyclePos = this.barCount % (playBars + muteBars);
      if (cyclePos >= playBars) {
        isMutedBar = true;
        mutedBarProgress = `MUTE ${cyclePos - playBars + 1}/${muteBars}`;
      } else {
        mutedBarProgress = `PLAY ${cyclePos + 1}/${playBars}`;
      }
    }

    // Determine accent level
    let accent: AccentLevel;
    if (this.isInCountIn) {
      accent = beatIdx === 0 ? 3 : 2;
    } else {
      accent = state.accents[beatIdx] ?? 1;
    }

    if (isMainBeat) {
      this.lastBeatStartTime = time;
      this.lastBeatDuration = beatDur;
      this.lastBeatAbsoluteIndex += 1;
    }

    // Play audio (suppressed during Muted-Bars silent bars)
    if (!isMutedBar) {
      const isBarGridPattern =
        pattern === 'bossa_nova' ||
        pattern === 'son_clave' ||
        pattern === 'rumba_clave' ||
        pattern === 'funk_sync';

      if (isBarGridPattern && !this.isInCountIn) {
        // 16-step bar-level groove patterns (step 0..15 across 4 beats)
        const step16 = (beatIdx * 4 + subIdx) % 16;
        const hitSteps: Record<string, number[]> = {
          bossa_nova: [0, 3, 6, 10, 13],  // Classic Bossa Nova clave
          son_clave: [0, 3, 6, 10, 12],   // Classic Salsa 3-2 Son clave
          rumba_clave: [0, 3, 7, 10, 12], // Classic Salsa 3-2 Rumba clave
          funk_sync: [0, 2, 3, 6, 8, 10, 11, 14], // Syncopated Funk 16ths
        };
        const hits = hitSteps[pattern] ?? [];
        if (hits.includes(step16)) {
          const isStrong = step16 === 0 || (pattern === 'funk_sync' && step16 === 8);
          const chIdx: 0 | 1 | 2 = isStrong ? 2 : isMainBeat ? 1 : 0;
          const ch = state.accentChannels[chIdx];
          const vol = isMainBeat
            ? ch.volume / 100
            : (ch.volume / 100) * Math.max(0.35, state.offbeatVolume / 100);
          this.synth.playSound(
            this.ctx,
            ch.sound,
            time,
            vol,
            isStrong ? 3 : isMainBeat ? 2 : 1,
            beatIdx + 1,
            !isMainBeat && pattern === 'funk_sync',
            chIdx
          );
        }
      } else if (isMainBeat) {
        // In "upbeats" mode (outside count-in), skip downbeat click so only off-beats sound
        const playDownbeat = this.isInCountIn || pattern !== 'upbeats';
        if (playDownbeat && accent > 0) {
          const chIdx = (accent - 1) as 0 | 1 | 2;
          const ch = state.accentChannels[chIdx];
          this.synth.playSound(
            this.ctx,
            ch.sound,
            time,
            ch.volume / 100,
            accent,
            beatIdx + 1,
            false,
            chIdx
          );
        }
      } else if (!this.isInCountIn) {
        let shouldPlaySub = false;
        if (pattern === 'jazz_ride') {
          shouldPlaySub = beatIdx % 2 === 1 && subIdx === 1;
        } else if (pattern === 'triplet_shuffle') {
          shouldPlaySub = accent > 0 && subIdx === 2;
        } else if (pattern === 'dotted_8th') {
          shouldPlaySub = accent > 0 && subIdx === 3;
        } else if (pattern === 'upbeats' || pattern === 'rock_8ths') {
          shouldPlaySub = accent > 0 && subIdx === 1;
        } else {
          shouldPlaySub = accent > 0;
        }

        if (shouldPlaySub && state.offbeatVolume > 0) {
          const chIdx = pattern === 'upbeats' && accent > 0 ? ((accent - 1) as 0 | 1 | 2) : 0;
          const ch = state.accentChannels[chIdx];
          const offbeatGain =
            pattern === 'upbeats'
              ? (ch.volume / 100) * Math.max(0.25, state.offbeatVolume / 100)
              : (ch.volume / 100) * (state.offbeatVolume / 100);
          this.synth.playSound(
            this.ctx,
            ch.sound,
            time,
            offbeatGain,
            pattern === 'upbeats' ? accent : 1,
            beatIdx + 1,
            pattern !== 'upbeats',
            chIdx
          );
        }
      }
    }

    // Schedule visual callback closely aligned to audio time
    const delayMs = Math.max(0, (time - this.ctx.currentTime) * 1000);
    const event: BeatVisualEvent = {
      beatIndex: beatIdx,
      subIndex: subIdx,
      accent,
      isCountIn: this.isInCountIn,
      isMutedBar,
      mutedBarProgress,
      barNumber: this.barCount + 1,
      scheduledTime: time,
      beatDuration: beatDur,
    };

    window.setTimeout(() => {
      if (this.isPlaying) {
        this.callbacks.onBeatVisual(event);
      }
    }, delayMs);
  }

  private advanceStep(): void {
    const state = this.getState();
    const sub = this.isInCountIn ? 1 : this.getEffectiveSubdivision(state);
    const stepDur = this.isInCountIn
      ? this.getBeatDurationSec(state)
      : this.getSubdivisionStepDuration(state, this.currentSub);

    this.nextNoteTime += stepDur;
    this.currentSub += 1;

    if (this.currentSub >= sub) {
      this.currentSub = 0;
      this.currentBeat += 1;

      if (this.currentBeat >= state.beats) {
        this.currentBeat = 0;
        if (this.isInCountIn) {
          this.isInCountIn = false;
        } else {
          this.barCount += 1;
          // Speed Trainer incremental tempo check
          const trainer = state.speedTrainer;
          if (
            trainer.enabled &&
            trainer.everyBars > 0 &&
            this.barCount % trainer.everyBars === 0 &&
            state.bpm < trainer.targetBpm
          ) {
            const nextBpm = Math.min(trainer.targetBpm, state.bpm + Math.max(1, trainer.stepBpm));
            this.callbacks.onBpmAutoChange(clampBpm(nextBpm));
          }
        }
      }
    }
  }
}
