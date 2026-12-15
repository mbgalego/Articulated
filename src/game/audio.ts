import { WeatherState } from './types';

export class TruckAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private turboOsc: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;

  // Weather & Trailer Ambient Loops
  private rainSource: AudioBufferSourceNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;

  private windSource: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  private wetTireSource: AudioBufferSourceNode | null = null;
  private wetTireFilter: BiquadFilterNode | null = null;
  private wetTireGain: GainNode | null = null;

  private reeferOsc: OscillatorNode | null = null;
  private reeferGain: GainNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private thunderTimer = 4.5;
  private enabled = false;
  private reverseBeepTimer = 0;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(on: boolean): void {
    this.enabled = on;
    if (on) {
      this.ensureInit();
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(0.32, this.ctx.currentTime, 0.08);
      }
    } else if (this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain?.gain.setTargetAtTime(0, now, 0.08);
      this.rainGain?.gain.setTargetAtTime(0, now, 0.08);
      this.windGain?.gain.setTargetAtTime(0, now, 0.08);
      this.wetTireGain?.gain.setTargetAtTime(0, now, 0.08);
      this.reeferGain?.gain.setTargetAtTime(0, now, 0.08);
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.08 * white) / 1.08;
      data[i] = white * 0.6 + lastOut * 1.4;
    }
    return buffer;
  }

  private ensureInit(): void {
    if (this.ctx) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0;
    this.masterGain.connect(this.ctx.destination);

    // Diesel rumble synthesizer
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 160;
    this.engineFilter.Q.value = 2.2;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.22;

    this.engineOsc1 = this.ctx.createOscillator();
    this.engineOsc1.type = 'sawtooth';
    this.engineOsc1.frequency.value = 34;

    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOsc2.type = 'triangle';
    this.engineOsc2.frequency.value = 68;

    this.engineOsc1.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    // Turbocharger whistle
    this.turboOsc = this.ctx.createOscillator();
    this.turboOsc.type = 'sine';
    this.turboOsc.frequency.value = 950;
    this.turboGain = this.ctx.createGain();
    this.turboGain.gain.value = 0;
    this.turboOsc.connect(this.turboGain);
    this.turboGain.connect(this.masterGain);

    this.engineOsc1.start();
    this.engineOsc2.start();
    this.turboOsc.start();

    // Shared looped noise buffer for rain, wind, and wet tire hiss
    this.noiseBuffer = this.createNoiseBuffer(this.ctx);

    this.rainFilter = this.ctx.createBiquadFilter();
    this.rainFilter.type = 'bandpass';
    this.rainFilter.frequency.value = 1400;
    this.rainFilter.Q.value = 0.7;
    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0;
    this.rainSource = this.ctx.createBufferSource();
    this.rainSource.buffer = this.noiseBuffer;
    this.rainSource.loop = true;
    this.rainSource.connect(this.rainFilter);
    this.rainFilter.connect(this.rainGain);
    this.rainGain.connect(this.masterGain);
    this.rainSource.start();

    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 340;
    this.windFilter.Q.value = 1.6;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;
    this.windSource = this.ctx.createBufferSource();
    this.windSource.buffer = this.noiseBuffer;
    this.windSource.loop = true;
    this.windSource.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.masterGain);
    this.windSource.start();

    this.wetTireFilter = this.ctx.createBiquadFilter();
    this.wetTireFilter.type = 'highpass';
    this.wetTireFilter.frequency.value = 900;
    this.wetTireGain = this.ctx.createGain();
    this.wetTireGain.gain.value = 0;
    this.wetTireSource = this.ctx.createBufferSource();
    this.wetTireSource.buffer = this.noiseBuffer;
    this.wetTireSource.loop = true;
    this.wetTireSource.connect(this.wetTireFilter);
    this.wetTireFilter.connect(this.wetTireGain);
    this.wetTireGain.connect(this.masterGain);
    this.wetTireSource.start();

    // Thermo Reefer diesel refrigeration unit compressor hum
    this.reeferOsc = this.ctx.createOscillator();
    this.reeferOsc.type = 'triangle';
    this.reeferOsc.frequency.value = 108;
    this.reeferGain = this.ctx.createGain();
    this.reeferGain.gain.value = 0;
    this.reeferOsc.connect(this.reeferGain);
    this.reeferGain.connect(this.masterGain);
    this.reeferOsc.start();
  }

  public update(
    speedAbs: number,
    engineLoad: number,
    isReverse: boolean,
    dt: number,
    weather?: WeatherState,
    hasReefer = false,
  ): void {
    if (
      !this.enabled ||
      !this.ctx ||
      !this.engineOsc1 ||
      !this.engineOsc2 ||
      !this.engineFilter ||
      !this.engineGain ||
      !this.turboOsc ||
      !this.turboGain
    ) {
      return;
    }

    const now = this.ctx.currentTime;
    const rpmNorm = Math.min(1, (speedAbs / 13.5) * 0.65 + engineLoad * 0.55);
    const baseFreq = 32 + rpmNorm * 46;
    this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.06);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * 2.02, now, 0.06);
    this.engineFilter.frequency.setTargetAtTime(140 + rpmNorm * 320, now, 0.08);
    this.engineGain.gain.setTargetAtTime(0.18 + engineLoad * 0.16, now, 0.08);

    this.turboOsc.frequency.setTargetAtTime(880 + rpmNorm * 780, now, 0.1);
    this.turboGain.gain.setTargetAtTime(engineLoad * 0.025, now, 0.12);

    // Reverse safety beeper
    if (isReverse && speedAbs > 0.12) {
      this.reverseBeepTimer += dt;
      if (this.reverseBeepTimer >= 0.72) {
        this.reverseBeepTimer = 0;
        this.playBeep(1120, 0.16, 0.09);
      }
    } else {
      this.reverseBeepTimer = 0.6;
    }

    // Ambient weather loops
    if (weather && this.rainGain && this.windGain && this.windFilter && this.wetTireGain) {
      const isRain = weather.type === 'rain' || weather.type === 'storm';
      const rainTarget = isRain ? Math.min(0.16, weather.precipitationRate * 0.015) : 0;
      this.rainGain.gain.setTargetAtTime(rainTarget, now, 0.25);

      const windNorm = Math.max(0, Math.min(1, (weather.windSpeedMs - 3) / 18));
      this.windFilter.frequency.setTargetAtTime(280 + windNorm * 460, now, 0.25);
      this.windGain.gain.setTargetAtTime(windNorm * 0.14, now, 0.25);

      const wetSpray =
        Math.min(1, speedAbs / 14) * Math.min(1, weather.wetness + weather.snowCover * 0.65);
      this.wetTireGain.gain.setTargetAtTime(wetSpray * 0.12, now, 0.12);

      if (weather.type === 'storm' && weather.intensity > 0.25) {
        this.thunderTimer -= dt;
        if (this.thunderTimer <= 0) {
          this.thunderTimer = 9 + Math.random() * 11;
          this.playThunder(weather.intensity);
        }
      } else {
        this.thunderTimer = 4.5;
      }
    } else {
      this.rainGain?.gain.setTargetAtTime(0, now, 0.2);
      this.windGain?.gain.setTargetAtTime(0, now, 0.2);
      this.wetTireGain?.gain.setTargetAtTime(0, now, 0.15);
    }

    if (this.reeferGain) {
      this.reeferGain.gain.setTargetAtTime(hasReefer ? 0.032 : 0, now, 0.15);
    }
  }

  private playThunder(intensity: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || !this.enabled) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(160, now);
    filter.frequency.exponentialRampToValueAtTime(48, now + 1.8);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.22 * intensity, now + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, now + 2.0);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 2.05);
  }

  private playBeep(freq: number, dur: number, vol: number): void {
    if (!this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  public playImpact(force: number): void {
    if (!this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.22);
    g.gain.setValueAtTime(Math.min(0.45, 0.16 + force * 0.28), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  public playVictory(): void {
    if (!this.ctx || !this.masterGain || !this.enabled) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      setTimeout(() => this.playBeep(freq, 0.28, 0.14), idx * 95);
    });
  }

  public dispose(): void {
    try {
      this.rainSource?.stop();
      this.windSource?.stop();
      this.wetTireSource?.stop();
      this.reeferOsc?.stop();
      this.engineOsc1?.stop();
      this.engineOsc2?.stop();
      this.turboOsc?.stop();
    } catch {
      // Ignore already-stopped nodes
    }
    this.noiseBuffer = null;
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
