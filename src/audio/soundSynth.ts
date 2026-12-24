import type { AccentLevel, SoundId } from '../types';

/**
 * Procedural synthesizer for all 21 Soundbrenner click/percussion sounds,
 * plus custom AudioBuffer playback for user-uploaded WAV/OGG/MP3 samples.
 */
export class SoundSynthesizer {
  private noiseBuffer: AudioBuffer | null = null;
  private customBuffers: Map<number, AudioBuffer> = new Map();
  private walkingBassStep = 0;

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const length = Math.floor(ctx.sampleRate * 0.5);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  async loadCustomBuffer(ctx: AudioContext, channelIndex: number, dataUrl: string): Promise<void> {
    const response = await fetch(dataUrl);
    const arrayBuffer = await response.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    this.customBuffers.set(channelIndex, audioBuffer);
  }

  clearCustomBuffer(channelIndex: number): void {
    this.customBuffers.delete(channelIndex);
  }

  /**
   * Accent pitch multiplier so Accent 1 (Low), Accent 2 (Med), Accent 3 (High)
   * remain tonally distinct even when using the same sound pack.
   */
  private getPitchRatio(accent: AccentLevel, isSubdivision: boolean): number {
    if (isSubdivision) return 0.78;
    switch (accent) {
      case 3:
        return 1.32;
      case 2:
        return 1.08;
      case 1:
      default:
        return 0.88;
    }
  }

  playSound(
    ctx: AudioContext,
    sound: SoundId,
    time: number,
    volume: number, // 0..1
    accent: AccentLevel,
    beatNumber: number,
    isSubdivision: boolean,
    channelIndex: number
  ): void {
    if (volume <= 0.001 || accent === 0) return;

    const gainScale = isSubdivision ? volume * 0.45 : volume;
    const pitch = this.getPitchRatio(accent, isSubdivision);

    if (sound === 'custom') {
      const buf = this.customBuffers.get(channelIndex);
      if (buf) {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.setValueAtTime(isSubdivision ? 0.9 : 1.0, time);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(gainScale, time);
        src.connect(gain);
        gain.connect(ctx.destination);
        src.start(time);
        return;
      }
      // Fallback to woodblock if custom buffer not yet loaded
      sound = 'woodblock';
    }

    switch (sound) {
      case 'woodblock':
        this.synthWoodblock(ctx, time, gainScale, 820 * pitch);
        break;
      case 'shaker_tambourine':
        this.synthShakerTambourine(ctx, time, gainScale, pitch);
        break;
      case 'digital':
        this.synthDigital(ctx, time, gainScale, 1100 * pitch);
        break;
      case 'cowbell':
        this.synthCowbell(ctx, time, gainScale, 540 * pitch, 800 * pitch, 0.14);
        break;
      case 'voice_count':
        this.synthVoiceCount(ctx, time, gainScale, beatNumber, isSubdivision, pitch);
        break;
      case 'small_toad':
        this.synthSmallToad(ctx, time, gainScale, 420 * pitch);
        break;
      case 'scandal':
        this.synthScandal(ctx, time, gainScale, 1450 * pitch);
        break;
      case 'knight':
        this.synthKnight(ctx, time, gainScale, 580 * pitch);
        break;
      case 'klopfgeist':
        this.synthKlopfgeist(ctx, time, gainScale, 1000 * pitch);
        break;
      case 'kick':
        this.synthKick(ctx, time, gainScale, 140 * Math.sqrt(pitch));
        break;
      case 'snare':
        this.synthSnare(ctx, time, gainScale, 200 * pitch);
        break;
      case 'hi_hat':
        this.synthHiHat(ctx, time, gainScale, accent === 3 ? 0.08 : 0.045, pitch);
        break;
      case 'tom':
        this.synthTom(ctx, time, gainScale, 190 * pitch);
        break;
      case 'cymbal':
        this.synthCymbal(ctx, time, gainScale, pitch);
        break;
      case 'grave':
        this.synthGrave(ctx, time, gainScale, 115 * pitch);
        break;
      case 'relleno':
        this.synthRelleno(ctx, time, gainScale, 680 * pitch);
        break;
      case 'slap_1':
        this.synthSlap(ctx, time, gainScale, 980 * pitch, 0.06);
        break;
      case 'slap_2':
        this.synthSlap(ctx, time, gainScale, 620 * pitch, 0.075);
        break;
      case 'escobilla':
        this.synthEscobilla(ctx, time, gainScale, pitch);
        break;
      case 'jr_cowbell':
        this.synthCowbell(ctx, time, gainScale, 610 * pitch, 915 * pitch, 0.085);
        break;
      case 'jr_tick':
        this.synthJrTick(ctx, time, gainScale, 2200 * pitch);
        break;
      case 'jazz_walking_bass':
        this.synthJazzWalkingBass(ctx, time, gainScale, accent, isSubdivision);
        break;
    }
  }

  private synthWoodblock(ctx: AudioContext, time: number, vol: number, freq: number): void {
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq * 1.15, time);
    osc.frequency.exponentialRampToValueAtTime(freq, time + 0.015);

    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 1.48, time);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq * 1.1, time);
    filter.Q.setValueAtTime(4.5, time);

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(vol * 1.1, time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.055);

    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(time);
    osc2.start(time);
    osc.stop(time + 0.065);
    osc2.stop(time + 0.065);
  }

  private synthShakerTambourine(ctx: AudioContext, time: number, vol: number, pitch: number): void {
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(6200 * pitch, time);
    bp.Q.setValueAtTime(1.8, time);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(vol * 0.85, time + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.065);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(ctx.destination);
    src.start(time);
    src.stop(time + 0.075);

    // Metallic jingle shimmer
    const ring = ctx.createOscillator();
    const ringGain = ctx.createGain();
    ring.type = 'sine';
    ring.frequency.setValueAtTime(5100 * pitch, time);
    ringGain.gain.setValueAtTime(vol * 0.14, time);
    ringGain.gain.exponentialRampToValueAtTime(0.001, time + 0.05);
    ring.connect(ringGain);
    ringGain.connect(ctx.destination);
    ring.start(time);
    ring.stop(time + 0.055);
  }

  private synthDigital(ctx: AudioContext, time: number, vol: number, freq: number): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, time);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(freq * 2.5, time);

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(vol * 0.55, time + 0.0015);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.032);

    osc.connect(lp);
    lp.connect(gain);
    gain.connect(ctx.destination);
    osc.start(time);
    osc.stop(time + 0.04);
  }

  private synthCowbell(
    ctx: AudioContext,
    time: number,
    vol: number,
    f1: number,
    f2: number,
    decay: number
  ): void {
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = 'square';
    osc2.type = 'square';
    osc1.frequency.setValueAtTime(f1, time);
    osc2.frequency.setValueAtTime(f2, time);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime((f1 + f2) * 0.65, time);
    bp.Q.setValueAtTime(2.6, time);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(vol * 0.7, time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.001, time + decay);

    osc1.connect(bp);
    osc2.connect(bp);
    bp.connect(gain);
    gain.connect(ctx.destination);
    osc1.start(time);
    osc2.start(time);
    osc1.stop(time + decay + 0.02);
    osc2.stop(time + decay + 0.02);
  }

  private synthVoiceCount(
    ctx: AudioContext,
    time: number,
    vol: number,
    beatNumber: number,
    isSubdivision: boolean,
    pitch: number
  ): void {
    if (isSubdivision) {
      this.synthJrTick(ctx, time, vol * 0.7, 1800);
      return;
    }
    // Use Web Speech API when available for low-to-moderate tempos,
    // plus a tight formant transient so timing stays razor-sharp at high BPMs.
    this.synthFormantPip(ctx, time, vol * 0.35, 340 * pitch);

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const delayMs = Math.max(0, (time - ctx.currentTime) * 1000);
      window.setTimeout(() => {
        try {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(String(beatNumber));
          utter.volume = Math.min(1, Math.max(0, vol));
          utter.rate = 1.65;
          utter.pitch = beatNumber === 1 ? 1.2 : 1.0;
          window.speechSynthesis.speak(utter);
        } catch {
          // Ignore speech synthesis errors in restricted environments
        }
      }, delayMs);
    }
  }

  private synthFormantPip(ctx: AudioContext, time: number, vol: number, freq: number): void {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq * 2.8, time);
    filter.Q.setValueAtTime(5, time);
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(vol, time + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.055);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(time);
    osc.stop(time + 0.065);
  }

  private synthSmallToad(ctx: AudioContext, time: number, vol: number, freq: number): void {
    const osc = ctx.createOscillator();
    const bp = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq * 0.7, time);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.45, time + 0.045);

    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(freq * 2.1, time);
    bp.Q.setValueAtTime(6.0, time);

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(vol * 0.9, time + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.06);

    osc.connect(bp);
    bp.connect(gain);
    gain.connect(ctx.destination);
    osc.start(time);
    osc.stop(time + 0.07);
  }

  private synthScandal(ctx: AudioContext, time: number, vol: number, freq: number): void {
    // Sharp rim-like metallic snap
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.45, time + 0.025);

    gain.gain.setValueAtTime(vol * 0.85, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.035);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(time);
    osc.stop(time + 0.045);

    // Crisp noise crack
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2400, time);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(vol * 0.45, time);
    nGain.gain.exponentialRampToValueAtTime(0.001, time + 0.025);
    noise.connect(hp);
    hp.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(time);
    noise.stop(time + 0.03);
  }

  private synthKnight(ctx: AudioContext, time: number, vol: number, freq: number): void {
    // Deep wooden clave + resonant overtone
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 1.25, time);
    osc.frequency.exponentialRampToValueAtTime(freq, time + 0.01);

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(vol * 0.95, time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.075);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(time);
    osc.stop(time + 0.085);
  }

  private synthKlopfgeist(ctx: AudioContext, time: number, vol: number, freq: number): void {
    // Classic DAW Klopfgeist: pure pitched sine body + crisp triangle attack transient
    const body = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    body.type = 'sine';
    body.frequency.setValueAtTime(freq, time);
    body.frequency.exponentialRampToValueAtTime(freq * 0.92, time + 0.035);
    bodyGain.gain.setValueAtTime(0.001, time);
    bodyGain.gain.linearRampToValueAtTime(vol * 0.9, time + 0.0015);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, time + 0.048);
    body.connect(bodyGain);
    bodyGain.connect(ctx.destination);
    body.start(time);
    body.stop(time + 0.055);

    const click = ctx.createOscillator();
    const clickGain = ctx.createGain();
    click.type = 'triangle';
    click.frequency.setValueAtTime(freq * 2.5, time);
    clickGain.gain.setValueAtTime(vol * 0.4, time);
    clickGain.gain.exponentialRampToValueAtTime(0.001, time + 0.009);
    click.connect(clickGain);
    clickGain.connect(ctx.destination);
    click.start(time);
    click.stop(time + 0.012);
  }

  private synthKick(ctx: AudioContext, time: number, vol: number, startFreq: number): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startFreq, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.11);

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(vol * 1.15, time + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.18);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(time);
    osc.stop(time + 0.2);
  }

  private synthSnare(ctx: AudioContext, time: number, vol: number, toneFreq: number): void {
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(1400, time);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(vol * 0.75, time);
    nGain.gain.exponentialRampToValueAtTime(0.001, time + 0.11);
    noise.connect(hp);
    hp.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(time);
    noise.stop(time + 0.12);

    const body = ctx.createOscillator();
    const bGain = ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(toneFreq, time);
    body.frequency.exponentialRampToValueAtTime(toneFreq * 0.55, time + 0.06);
    bGain.gain.setValueAtTime(vol * 0.65, time);
    bGain.gain.exponentialRampToValueAtTime(0.001, time + 0.07);
    body.connect(bGain);
    bGain.connect(ctx.destination);
    body.start(time);
    body.stop(time + 0.08);
  }

  private synthHiHat(
    ctx: AudioContext,
    time: number,
    vol: number,
    decay: number,
    pitch: number
  ): void {
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(7500 * Math.sqrt(pitch), time);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(vol * 0.65, time + 0.0015);
    gain.gain.exponentialRampToValueAtTime(0.001, time + decay);
    noise.connect(hp);
    hp.connect(gain);
    gain.connect(ctx.destination);
    noise.start(time);
    noise.stop(time + decay + 0.015);
  }

  private synthTom(ctx: AudioContext, time: number, vol: number, freq: number): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 1.3, time);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.65, time + 0.13);
    gain.gain.setValueAtTime(vol * 0.95, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(time);
    osc.stop(time + 0.18);
  }

  private synthCymbal(ctx: AudioContext, time: number, vol: number, pitch: number): void {
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(8400 * Math.sqrt(pitch), time);
    bp.Q.setValueAtTime(0.9, time);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(vol * 0.6, time + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.24);

    noise.connect(bp);
    bp.connect(gain);
    gain.connect(ctx.destination);
    noise.start(time);
    noise.stop(time + 0.26);
  }

  private synthGrave(ctx: AudioContext, time: number, vol: number, freq: number): void {
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq * 1.2, time);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.65, time + 0.09);

    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(380, time);

    gain.gain.setValueAtTime(vol * 1.1, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.14);

    osc.connect(lp);
    lp.connect(gain);
    gain.connect(ctx.destination);
    osc.start(time);
    osc.stop(time + 0.15);
  }

  private synthRelleno(ctx: AudioContext, time: number, vol: number, freq: number): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq * 1.4, time);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.8, time + 0.03);
    gain.gain.setValueAtTime(vol * 0.85, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.045);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(time);
    osc.stop(time + 0.055);
  }

  private synthSlap(
    ctx: AudioContext,
    time: number,
    vol: number,
    freq: number,
    decay: number
  ): void {
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(freq * 2.2, time);
    bp.Q.setValueAtTime(2.0, time);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(vol * 0.75, time);
    nGain.gain.exponentialRampToValueAtTime(0.001, time + decay);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(time);
    noise.stop(time + decay + 0.015);

    const body = ctx.createOscillator();
    const bGain = ctx.createGain();
    body.type = 'sine';
    body.frequency.setValueAtTime(freq * 0.55, time);
    body.frequency.exponentialRampToValueAtTime(freq * 0.3, time + decay);
    bGain.gain.setValueAtTime(vol * 0.7, time);
    bGain.gain.exponentialRampToValueAtTime(0.001, time + decay);
    body.connect(bGain);
    bGain.connect(ctx.destination);
    body.start(time);
    body.stop(time + decay + 0.015);
  }

  private synthEscobilla(ctx: AudioContext, time: number, vol: number, pitch: number): void {
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(3400 * pitch, time);
    bp.Q.setValueAtTime(1.1, time);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(vol * 0.65, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.095);

    noise.connect(bp);
    bp.connect(gain);
    gain.connect(ctx.destination);
    noise.start(time);
    noise.stop(time + 0.11);
  }

  private synthJrTick(ctx: AudioContext, time: number, vol: number, freq: number): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, time);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.55, time + 0.012);
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(vol * 0.9, time + 0.001);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.018);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(time);
    osc.stop(time + 0.022);
  }

  /**
   * Finger-plucked (pizzicato) upright double bass playing a classic 4-bar jazz walking line.
   * Uses a warm fundamental + resonant woody harmonics, fingerboard pluck transient,
   * subtle pitch settle, and muted ghost-note rakes on subdivisions.
   */
  private synthJazzWalkingBass(
    ctx: AudioContext,
    time: number,
    vol: number,
    accent: AccentLevel,
    isSubdivision: boolean
  ): void {
    // Classic 16-beat jazz ii-V-I / I-vi-ii-V walking bass line in C (Hz)
    const walkingLineHz = [
      65.41,  // C2
      82.41,  // E2
      98.00,  // G2
      103.83, // G#2 (chromatic approach)
      110.00, // A2
      98.00,  // G2
      87.31,  // F2
      82.41,  // E2
      73.42,  // D2
      87.31,  // F2
      110.00, // A2
      103.83, // Ab2 (chromatic approach)
      98.00,  // G2
      82.41,  // E2
      73.42,  // D2
      61.74,  // B1 (leading tone back to C2)
    ];

    const stepIdx = this.walkingBassStep % walkingLineHz.length;
    if (!isSubdivision) {
      this.walkingBassStep = (this.walkingBassStep + 1) % walkingLineHz.length;
    }

    const baseFreq = walkingLineHz[stepIdx];
    const dur = isSubdivision ? 0.085 : accent === 3 ? 0.34 : accent === 2 ? 0.29 : 0.25;
    const gainBoost = isSubdivision ? vol * 0.65 : accent === 3 ? vol * 1.25 : accent === 2 ? vol * 1.05 : vol * 0.9;

    // 1. Warm acoustic fundamental (triangle) + woody sawtooth overtones
    const fund = ctx.createOscillator();
    const overtone = ctx.createOscillator();
    fund.type = 'triangle';
    overtone.type = 'sawtooth';

    // Natural upright string pluck pitch settle (+1.6% -> exact pitch over 18ms)
    fund.frequency.setValueAtTime(baseFreq * 1.016, time);
    fund.frequency.exponentialRampToValueAtTime(baseFreq, time + 0.018);

    overtone.frequency.setValueAtTime(baseFreq * 1.016, time);
    overtone.frequency.exponentialRampToValueAtTime(baseFreq, time + 0.018);

    // Mix fundamental louder than sawtooth harmonics
    const fundGain = ctx.createGain();
    const overtoneGain = ctx.createGain();
    fundGain.gain.setValueAtTime(0.85, time);
    overtoneGain.gain.setValueAtTime(isSubdivision ? 0.14 : 0.26, time);

    // Woody double-bass low-pass filter envelope (bright finger pluck -> warm wood body)
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.setValueAtTime(1.4, time);
    lp.frequency.setValueAtTime(isSubdivision ? 420 : accent === 3 ? 880 : 680, time);
    lp.frequency.exponentialRampToValueAtTime(isSubdivision ? 160 : 210, time + Math.min(0.14, dur * 0.6));

    // Acoustic upright body resonance bump around 135 Hz
    const bodyPeak = ctx.createBiquadFilter();
    bodyPeak.type = 'peaking';
    bodyPeak.frequency.setValueAtTime(135, time);
    bodyPeak.Q.setValueAtTime(1.2, time);
    bodyPeak.gain.setValueAtTime(4.5, time);

    // Smooth pizzicato amplitude envelope
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, time);
    env.gain.linearRampToValueAtTime(Math.min(1.3, gainBoost), time + 0.005);
    env.gain.exponentialRampToValueAtTime(Math.max(0.001, gainBoost * 0.42), time + dur * 0.45);
    env.gain.exponentialRampToValueAtTime(0.001, time + dur);

    fund.connect(fundGain);
    overtone.connect(overtoneGain);
    fundGain.connect(lp);
    overtoneGain.connect(lp);
    lp.connect(bodyPeak);
    bodyPeak.connect(env);
    env.connect(ctx.destination);

    fund.start(time);
    overtone.start(time);
    fund.stop(time + dur + 0.02);
    overtone.stop(time + dur + 0.02);

    // 2. Finger-on-string / ebony fingerboard attack transient
    const pluckNoise = ctx.createBufferSource();
    pluckNoise.buffer = this.getNoiseBuffer(ctx);
    const pluckFilter = ctx.createBiquadFilter();
    pluckFilter.type = 'bandpass';
    pluckFilter.frequency.setValueAtTime(isSubdivision ? 850 : 1150, time);
    pluckFilter.Q.setValueAtTime(1.8, time);

    const pluckGain = ctx.createGain();
    pluckGain.gain.setValueAtTime(0.001, time);
    pluckGain.gain.linearRampToValueAtTime(vol * (isSubdivision ? 0.22 : 0.16), time + 0.002);
    pluckGain.gain.exponentialRampToValueAtTime(0.001, time + 0.018);

    pluckNoise.connect(pluckFilter);
    pluckFilter.connect(pluckGain);
    pluckGain.connect(ctx.destination);

    pluckNoise.start(time);
    pluckNoise.stop(time + 0.025);
  }
}
