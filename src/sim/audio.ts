// Procedural Web Audio API sound synthesizer (zero external MP3 files, zero React/Three.js deps)
// Synthesizes pipe flow rush, discharge tank pouring stream, valve mechanical clicks,
// stopwatch lap beeps, localized hydro-bubble gurgling, tactile hose-purge bubble cascades,
// and discreet elevated-tank drift alerts.

export class LabAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // Continuous pipe flow noise
  private pipeGain: GainNode | null = null;
  private pipeFilter: BiquadFilterNode | null = null;

  // Continuous pouring water jet into cubic tank
  private streamGain: GainNode | null = null;
  private streamFilter: BiquadFilterNode | null = null;

  // Subtle proximity bubble gurgle layer
  private bubbleGain: GainNode | null = null;
  private bubbleFilter: BiquadFilterNode | null = null;

  private muted = false;
  private initialized = false;
  private lastDriftAlertTime = 0;
  private lastValveClickTime = 0;
  private lastValveStopTime = 0;
  private lastAmbientBubbleBloopTime = 0;

  public unlock(): void {
    if (this.initialized) {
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
      master.gain.value = this.muted ? 0 : 0.72;
      master.connect(ctx.destination);
      this.masterGain = master;

      // 2-second looping pinkish noise buffer
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        data[i] = (b0 + b1 + b2 + white * 0.12) * 0.45;
      }
      this.noiseBuffer = noiseBuffer;

      // 1. Pipe water flow layer
      const pipeSrc = ctx.createBufferSource();
      pipeSrc.buffer = noiseBuffer;
      pipeSrc.loop = true;
      const pipeFilter = ctx.createBiquadFilter();
      pipeFilter.type = 'bandpass';
      pipeFilter.frequency.value = 340;
      pipeFilter.Q.value = 1.1;
      const pipeGain = ctx.createGain();
      pipeGain.gain.value = 0;
      pipeSrc.connect(pipeFilter);
      pipeFilter.connect(pipeGain);
      pipeGain.connect(master);
      pipeSrc.start();
      this.pipeFilter = pipeFilter;
      this.pipeGain = pipeGain;

      // 2. Discharge tank water stream layer
      const streamSrc = ctx.createBufferSource();
      streamSrc.buffer = noiseBuffer;
      streamSrc.loop = true;
      const streamFilter = ctx.createBiquadFilter();
      streamFilter.type = 'bandpass';
      streamFilter.frequency.value = 1100;
      streamFilter.Q.value = 1.8;
      const streamGain = ctx.createGain();
      streamGain.gain.value = 0;
      streamSrc.connect(streamFilter);
      streamFilter.connect(streamGain);
      streamGain.connect(master);
      streamSrc.start();
      this.streamFilter = streamFilter;
      this.streamGain = streamGain;

      // 3. Localized trapped-air bubble rattle layer
      const bubbleSrc = ctx.createBufferSource();
      bubbleSrc.buffer = noiseBuffer;
      bubbleSrc.loop = true;
      const bubbleFilter = ctx.createBiquadFilter();
      bubbleFilter.type = 'bandpass';
      bubbleFilter.frequency.value = 650;
      bubbleFilter.Q.value = 8.0;
      const bubbleGain = ctx.createGain();
      bubbleGain.gain.value = 0;
      bubbleSrc.connect(bubbleFilter);
      bubbleFilter.connect(bubbleGain);
      bubbleGain.connect(master);
      bubbleSrc.start();
      this.bubbleFilter = bubbleFilter;
      this.bubbleGain = bubbleGain;

      this.initialized = true;
    } catch {
      // AudioContext unavailable or blocked
    }
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.72, this.ctx.currentTime, 0.04);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private scheduleBubbleBloop(delaySec: number, startHz: number, endHz: number, peakGain: number, durSec = 0.055): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t0 = this.ctx.currentTime + delaySec;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startHz, t0);
    osc.frequency.exponentialRampToValueAtTime(endHz, t0 + durSec);

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(peakGain, t0 + 0.009);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durSec + 0.012);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t0);
    osc.stop(t0 + durSec + 0.02);
  }

  public update(params: {
    flowRateM3s: number;
    dischargeFillRatio: number;
    distToTankM: number;
    nearestFaultDistM: number;
    tankDriftM: number;
  }): void {
    if (!this.initialized || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const qNorm = Math.min(1, params.flowRateM3s / 0.0013);

    // Pipe rush scales smoothly with Q
    if (this.pipeGain && this.pipeFilter) {
      const targetGain = qNorm > 0.01 ? 0.02 + 0.14 * Math.pow(qNorm, 1.2) : 0;
      this.pipeGain.gain.setTargetAtTime(targetGain, now, 0.08);
      this.pipeFilter.frequency.setTargetAtTime(220 + 620 * qNorm, now, 0.08);
    }

    // Water stream pouring into cubic tank scales with Q, fill pitch, and distance
    if (this.streamGain && this.streamFilter) {
      const distAtten = 1 / (1 + 0.35 * params.distToTankM * params.distToTankM);
      const targetGain = qNorm > 0.01 ? (0.04 + 0.24 * qNorm) * distAtten : 0;
      this.streamGain.gain.setTargetAtTime(targetGain, now, 0.08);
      const pitchHz = 780 + 750 * params.dischargeFillRatio + 280 * qNorm;
      this.streamFilter.frequency.setTargetAtTime(pitchHz, now, 0.08);
    }

    // Localized trapped-air hydro-gurgle when standing near an unpurged faulty hose
    const bubbleRadius = 2.1;
    if (this.bubbleGain && this.bubbleFilter) {
      if (params.nearestFaultDistM < bubbleRadius) {
        const prox = Math.pow(1 - params.nearestFaultDistM / bubbleRadius, 1.35);
        const flowBoost = 0.25 + 0.75 * Math.min(1, qNorm * 2.2);
        const warble = 500 + 280 * Math.sin(now * 13.5) * Math.sin(now * 4.7);
        this.bubbleFilter.frequency.setTargetAtTime(warble, now, 0.03);
        this.bubbleGain.gain.setTargetAtTime(0.05 * prox * flowBoost, now, 0.06);

        // Occasional discrete soft bubble bloop clue so you can pinpoint the faulty hose by ear
        const minInterval = 0.42 + (1 - prox) * 0.75;
        if (now - this.lastAmbientBubbleBloopTime > minInterval) {
          this.lastAmbientBubbleBloopTime = now + Math.random() * 0.25;
          const baseHz = 360 + Math.random() * 240;
          this.scheduleBubbleBloop(0, baseHz, baseHz * 1.48, 0.038 * prox * flowBoost, 0.048);
        }
      } else {
        this.bubbleGain.gain.setTargetAtTime(0, now, 0.08);
      }
    }

    // Discreet low-frequency drip/alert if elevated tank drifts more than ±0.5 cm while flowing
    if (Math.abs(params.tankDriftM) > 0.005 && qNorm > 0.03) {
      const interval = Math.abs(params.tankDriftM) > 0.02 ? 1.4 : 2.6;
      if (now - this.lastDriftAlertTime > interval) {
        this.lastDriftAlertTime = now;
        this.playDriftDrip(params.tankDriftM > 0);
      }
    }
  }

  private playDriftDrip(tooHigh: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    const baseFreq = tooHigh ? 240 : 175;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(tooHigh ? 310 : 120, now + 0.11);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.055, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  public playValveTurn(direction: 'open' | 'close' = 'open', openness = 0.5): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastValveClickTime < 0.055) return;
    this.lastValveClickTime = now;

    // 1. Metallic threaded-stem click differentiated between opening (brighter rising) and closing (heavier descending)
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    if (direction === 'open') {
      const f0 = 175 + openness * 45 + Math.random() * 25;
      osc.frequency.setValueAtTime(f0, now);
      osc.frequency.exponentialRampToValueAtTime(f0 * 1.24, now + 0.036);
    } else {
      const f0 = 155 + Math.random() * 22;
      osc.frequency.setValueAtTime(f0, now);
      osc.frequency.exponentialRampToValueAtTime(74, now + 0.038);
    }

    gain.gain.setValueAtTime(0.068, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.044);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.05);

    // 2. Subtle high-frequency thread friction whisper + light water murmur proportional to openness
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(direction === 'open' ? 1450 + openness * 650 : 980, now);
      filt.Q.setValueAtTime(2.6, now);

      const nGain = this.ctx.createGain();
      const peak = direction === 'open' ? 0.018 + 0.028 * openness : 0.016;
      nGain.gain.setValueAtTime(0.0001, now);
      nGain.gain.linearRampToValueAtTime(peak, now + 0.012);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);

      src.connect(filt);
      filt.connect(nGain);
      nGain.connect(this.masterGain);
      src.start(now);
      src.stop(now + 0.075);
    }
  }

  /** Dry metallic clack when a valve reaches its physical open (A) or closed (C) hard stop */
  public playValveStopClack(limit: 'open' | 'closed'): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastValveStopTime < 0.24) return;
    this.lastValveStopTime = now;

    // Low cast-bronze body impact thud
    const bodyOsc = this.ctx.createOscillator();
    const bodyGain = this.ctx.createGain();
    bodyOsc.type = 'triangle';
    bodyOsc.frequency.setValueAtTime(limit === 'closed' ? 165 : 210, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(limit === 'closed' ? 58 : 82, now + 0.065);
    bodyGain.gain.setValueAtTime(0.14, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    bodyOsc.connect(bodyGain);
    bodyGain.connect(this.masterGain);
    bodyOsc.start(now);
    bodyOsc.stop(now + 0.085);

    // Crisp high metallic stop ring
    const pingOsc = this.ctx.createOscillator();
    const pingGain = this.ctx.createGain();
    pingOsc.type = 'square';
    pingOsc.frequency.setValueAtTime(limit === 'closed' ? 540 : 720, now);
    pingOsc.frequency.exponentialRampToValueAtTime(limit === 'closed' ? 320 : 460, now + 0.032);
    const pingFilter = this.ctx.createBiquadFilter();
    pingFilter.type = 'bandpass';
    pingFilter.frequency.setValueAtTime(limit === 'closed' ? 950 : 1280, now);
    pingFilter.Q.setValueAtTime(4.0, now);
    pingGain.gain.setValueAtTime(0.095, now);
    pingGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.042);

    pingOsc.connect(pingFilter);
    pingFilter.connect(pingGain);
    pingGain.connect(this.masterGain);
    pingOsc.start(now);
    pingOsc.stop(now + 0.048);
  }

  public playDrainToggle(opening: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(opening ? 190 : 260, now);
    osc.frequency.exponentialRampToValueAtTime(opening ? 110 : 160, now + 0.07);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  /**
   * Tactile PVC hose tap + rising hydro-bubble cascade when purging trapped air from an individual hose.
   */
  public playPurgeTap(moved: boolean, cleared: boolean, progress: number = 0.5): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    // 1. Physical finger-flick / PVC hose thump (always heard when tapping a hose)
    const thumpOsc = this.ctx.createOscillator();
    const thumpGain = this.ctx.createGain();
    thumpOsc.type = 'triangle';
    thumpOsc.frequency.setValueAtTime(moved ? 195 : 155, now);
    thumpOsc.frequency.exponentialRampToValueAtTime(72, now + 0.045);
    thumpGain.gain.setValueAtTime(0.11, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    thumpOsc.connect(thumpGain);
    thumpGain.connect(this.masterGain);
    thumpOsc.start(now);
    thumpOsc.stop(now + 0.06);

    if (!moved) {
      // Solid dull water-filled hose tap (no bubbles moving)
      return;
    }

    // 2. Cascading rising water-bubble bloops as air slugs travel up the PVC tube
    const pitchBase = 310 + progress * 240;
    const count = cleared ? 5 : 3;
    for (let i = 0; i < count; i++) {
      const delay = 0.025 + i * 0.048 + Math.random() * 0.012;
      const f0 = pitchBase + i * (cleared ? 115 : 85) + (Math.random() - 0.5) * 35;
      const f1 = f0 * (1.42 + i * 0.06);
      this.scheduleBubbleBloop(delay, f0, f1, cleared ? 0.095 : 0.08, 0.052);
    }

    // 3. Final air-venting micro-hiss when the hose is completely cleared
    if (cleared && this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'highpass';
      filt.frequency.setValueAtTime(1900, now + 0.14);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now + 0.14);
      g.gain.linearRampToValueAtTime(0.065, now + 0.17);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
      src.connect(filt);
      filt.connect(g);
      g.connect(this.masterGain);
      src.start(now + 0.14);
      src.stop(now + 0.36);
    }
  }

  public playStopwatchBeep(kind: 'start' | 'lap' | 'reset'): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    const freq = kind === 'start' ? 1480 : kind === 'lap' ? 1860 : 980;
    const dur = kind === 'reset' ? 0.09 : 0.065;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.085, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.01);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.initialized = false;
    }
  }
}
