// Dynamic transient simulation engine for Practice 3 (Pitot Tube in Circular PVC Air Duct)
// Pure TypeScript SI units, zero React or Three.js dependencies.

import { createSeededRng } from '../engine';
import {
  INCH_TO_M,
  M_TO_INCH,
  PITOT_FREQUENCIES_HZ,
  PITOT_RADII_CM,
  PitotAuditCode,
  PitotAuditEvent,
  PitotFreqHz,
  PitotRecordedPointTruth,
  PitotSimConfig,
  PitotSimState,
} from './config';
import {
  airDensityKgM3,
  evaluatePitotVelocityProfileMs,
  velocityToPitotDeltaH,
} from './physics';

export interface PitotEngineSnapshot {
  simTimeSec: number;
  timeScale: 1 | 5 | 10;
  simState: PitotSimState;

  blowerOn: boolean;
  targetFreqHz: PitotFreqHz;
  actualFreqHz: number; // Smooth VFD ramp 0..38 Hz
  blowerSpeedNorm: number; // actualFreqHz / 38

  /** Current Pitot probe radial station index (0..14) and coordinates */
  radiusIndex: number;
  targetRadiusCm: number;
  actualRadiusCm: number; // Smooth mechanical traverse position (-4.2..+4.2 cm)
  probeAligned: boolean;
  probeMisalignmentDeg: number;

  /** Manometer zero-calibration state */
  zeroChecked: boolean;
  zeroOffsetIn: number; // Residual zero offset before zeroing (0 once zeroed at 0 Hz)

  /** Clean physical dynamic head (m and in) & local velocity (m/s) */
  trueVelocityMs: number;
  trueDeltaHM: number;
  trueDeltaHIn: number;

  /** Filtered + turbulent-jittered manometer column reading (m and in) including any residual zeroOffset */
  displayedDeltaHM: number;
  displayedDeltaHIn: number;
  maxManometerIn: number;

  /** Stabilization tracking (internal truth for audit, NEVER shown in HUD) */
  isStabilized: boolean;
  timeSinceLastDisturbanceSec: number;
  turbulenceIntensity: number;

  /** Air density (kg/m³) at current ambient conditions */
  rhoAirKgM3: number;
  auditEvents: PitotAuditEvent[];
}

export class PitotHydraulicEngine {
  public readonly config: PitotSimConfig;
  private rng: () => number;

  public simTimeSec = 0;
  public timeScale: 1 | 5 | 10 = 1;

  // Blower & VFD state
  public blowerOn = false;
  public targetFreqHz: PitotFreqHz = 8;
  public actualFreqHz = 0;

  // Pitot traverse & alignment state
  public radiusIndex = 7; // Start at centerline r = 0.0 cm (index 7 of 15)
  public actualRadiusCm = 0.0;
  public probeAligned = true;
  public probeMisalignmentDeg = 0;

  // Differential manometer zeroing state (starts slightly off-zero so student performs 0 Hz zero check)
  public zeroChecked = false;
  public zeroOffsetIn = 0.12;

  // Dynamic filtered column state (in) & Ornstein-Uhlenbeck turbulent fluctuation
  public filteredDeltaHIn = 0;
  private meniscusNoiseIn = 0;
  private meniscusNoiseVel = 0;

  // Stabilization & audit tracking
  public lastDisturbanceSimSec = -30;
  public auditEvents: PitotAuditEvent[] = [];
  private recordedAuditKeys = new Set<string>();
  public recordedPoints: Record<string, PitotRecordedPointTruth> = {};

  private readonly maxManometerIn = 6.0;

  constructor(config: PitotSimConfig) {
    this.config = { ...config };
    this.rng = createSeededRng(config.seed);

    // Deterministic initial zero offset (larger in 'faults' mode, subtle in 'guided'/'clipboard_only')
    const sign = this.rng() > 0.5 ? 1 : -1;
    if (config.helpLevel === 'faults') {
      this.zeroOffsetIn = sign * (0.16 + this.rng() * 0.14); // ±0.16..0.30 in
      this.probeAligned = false;
      this.probeMisalignmentDeg = 18 + Math.round(this.rng() * 10); // 18°..28° yaw misalignment
    } else {
      this.zeroOffsetIn = sign * (0.07 + this.rng() * 0.08); // ±0.07..0.15 in
      this.probeAligned = true;
      this.probeMisalignmentDeg = 0;
    }
    this.zeroChecked = false;
    this.filteredDeltaHIn = 0;
  }

  public setTimeScale(scale: 1 | 5 | 10): void {
    this.timeScale = scale;
  }

  public getSimState(): PitotSimState {
    if (this.blowerOn || this.actualFreqHz > 0.3) return 'running';
    if (!this.zeroChecked || !this.probeAligned) return 'zero_check';
    return 'idle';
  }

  public toggleBlower(): boolean {
    return this.setBlowerOn(!this.blowerOn);
  }

  public setBlowerOn(on: boolean): boolean {
    if (this.blowerOn === on) return this.blowerOn;
    if (on) {
      if (!this.zeroChecked) {
        this.recordAudit(
          'STARTED_WITHOUT_ZERO',
          'error',
          'Se encendió el soplador sin realizar previamente el ajuste/verificación de cero del manómetro diferencial a 0 Hz.',
        );
      }
      if (!this.probeAligned) {
        this.recordAudit(
          'STARTED_MISALIGNED_PROBE',
          'error',
          `Se arrancó el soplador con el tubo de Pitot desalineado (${this.probeMisalignmentDeg.toFixed(0)}° respecto al flujo).`,
        );
      }
    }
    this.blowerOn = on;
    this.lastDisturbanceSimSec = this.simTimeSec;
    return this.blowerOn;
  }

  public setFrequency(freqHz: PitotFreqHz): void {
    if (this.targetFreqHz === freqHz) return;
    this.targetFreqHz = freqHz;
    if (this.blowerOn) {
      this.lastDisturbanceSimSec = this.simTimeSec;
    }
  }

  public cycleFrequency(dir: 1 | -1 = 1): PitotFreqHz {
    const idx = PITOT_FREQUENCIES_HZ.indexOf(this.targetFreqHz);
    const nextIdx = (idx + dir + PITOT_FREQUENCIES_HZ.length) % PITOT_FREQUENCIES_HZ.length;
    const nextFreq = PITOT_FREQUENCIES_HZ[nextIdx];
    this.setFrequency(nextFreq);
    return nextFreq;
  }

  public setRadiusIndex(idx: number): number {
    const clamped = Math.max(0, Math.min(PITOT_RADII_CM.length - 1, Math.round(idx)));
    if (clamped !== this.radiusIndex) {
      this.radiusIndex = clamped;
      this.lastDisturbanceSimSec = this.simTimeSec;
    }
    return this.radiusIndex;
  }

  public stepRadius(dir: 1 | -1): number {
    return this.setRadiusIndex(this.radiusIndex + dir);
  }

  public getTargetRadiusCm(): number {
    return PITOT_RADII_CM[this.radiusIndex] ?? 0;
  }

  /** Aligns the Pitot probe nozzle directly facing the incoming airstream (0° yaw) */
  public alignProbe(): boolean {
    this.probeAligned = true;
    this.probeMisalignmentDeg = 0;
    this.lastDisturbanceSimSec = this.simTimeSec;
    return true;
  }

  /**
   * Adjusts/verifies differential manometer zero screw.
   * Only physically valid when blower is off (0 Hz).
   */
  public performZeroAdjustment(): { ok: boolean; reason: string } {
    if (this.blowerOn || this.actualFreqHz > 0.4) {
      return {
        ok: false,
        reason: 'Apaga el soplador (0 Hz) antes de ajustar el cero del manómetro.',
      };
    }
    this.zeroOffsetIn = 0;
    this.zeroChecked = true;
    this.meniscusNoiseIn = 0;
    this.meniscusNoiseVel = 0;
    return {
      ok: true,
      reason: 'Cero del manómetro diferencial nivelado en 0.00 in a 0 Hz.',
    };
  }

  private recordAudit(code: PitotAuditCode, severity: 'error' | 'warning', message: string): void {
    if (this.recordedAuditKeys.has(code)) return;
    this.recordedAuditKeys.add(code);
    this.auditEvents.push({
      code,
      simTimeSec: this.simTimeSec,
      severity,
      message,
    });
  }

  public isStabilized(): boolean {
    const dtSettle = this.simTimeSec - this.lastDisturbanceSimSec;
    const freqSettled = !this.blowerOn
      ? this.actualFreqHz < 0.25
      : Math.abs(this.actualFreqHz - this.targetFreqHz) < 0.25;
    const radiusSettled = Math.abs(this.actualRadiusCm - this.getTargetRadiusCm()) < 0.06;
    return dtSettle >= 2.2 && freqSettled && radiusSettled;
  }

  /** Advances transient VFD ramp, traverse slide, manometer column inertia, and turbulent fluctuations */
  public step(realDtSec: number): void {
    const dt = Math.min(0.05, Math.max(0.0001, realDtSec)) * this.timeScale;
    this.simTimeSec += dt;

    // 1. VFD frequency ramp (realistic blower inertia ~1.6 s to settle)
    const desiredFreq = this.blowerOn ? this.targetFreqHz : 0;
    const rampAlpha = 1 - Math.exp(-dt / 0.65);
    this.actualFreqHz += (desiredFreq - this.actualFreqHz) * rampAlpha;
    if (!this.blowerOn && this.actualFreqHz < 0.03) {
      this.actualFreqHz = 0;
    }

    // 2. Smooth Pitot probe mechanical traverse slide
    const targetR = this.getTargetRadiusCm();
    const slideAlpha = 1 - Math.exp(-dt / 0.16);
    this.actualRadiusCm += (targetR - this.actualRadiusCm) * slideAlpha;

    // 3. Evaluate instantaneous physical dynamic head at current frequency & radius
    const speedFrac = this.actualFreqHz / Math.max(1, this.targetFreqHz);
    const vLocal = evaluatePitotVelocityProfileMs(
      this.targetFreqHz,
      this.actualRadiusCm,
      this.config,
      this.actualFreqHz > 0.05 ? speedFrac : 0,
    );
    const yawDeg = this.probeAligned ? 0 : this.probeMisalignmentDeg;
    const targetDeltaHIn = velocityToPitotDeltaH(vLocal, this.config, yawDeg).deltaHIn;

    // 4. Liquid manometer damping lag (~0.55 s hydraulic inertia in U-tube + vinyl hoses)
    const manoAlpha = 1 - Math.exp(-dt / 0.52);
    this.filteredDeltaHIn += (targetDeltaHIn - this.filteredDeltaHIn) * manoAlpha;

    // 5. Realistic turbulent pressure fluctuation (strictly zero at rest / 0 Hz)
    const turbScale = this.config.helpLevel === 'faults' ? 0.024 : 0.013;
    const flowEnergy = this.actualFreqHz > 0.2 ? Math.min(1, this.actualFreqHz / 38) : 0;
    if (flowEnergy > 0.01 && targetDeltaHIn > 0.005) {
      // Damped harmonic stochastic oscillator for natural manometer meniscus bobbing
      const sigma = Math.max(0.004, targetDeltaHIn * turbScale);
      const kick = (this.rng() * 2 - 1) * sigma * 14.0;
      const springK = 24.0;
      const dampC = 6.2;
      const accel = -springK * this.meniscusNoiseIn - dampC * this.meniscusNoiseVel + kick;
      this.meniscusNoiseVel += accel * Math.min(0.04, realDtSec);
      this.meniscusNoiseIn += this.meniscusNoiseVel * Math.min(0.04, realDtSec);
      const maxDev = Math.max(0.015, targetDeltaHIn * turbScale * 2.2);
      this.meniscusNoiseIn = Math.max(-maxDev, Math.min(maxDev, this.meniscusNoiseIn));
    } else {
      this.meniscusNoiseIn *= Math.exp(-dt * 8);
      this.meniscusNoiseVel *= Math.exp(-dt * 8);
      if (Math.abs(this.meniscusNoiseIn) < 1e-5) this.meniscusNoiseIn = 0;
    }
  }

  /**
   * Silently snapshots ground truth when the student manually records a series value for (freqHz, radiusCm).
   * Also logs procedural audit errors if the student records without stabilizing or under mismatched state.
   */
  public captureTruthForRow(rowId: string, expectedFreqHz: PitotFreqHz, expectedRadiusCm: number): void {
    const snap = this.getSnapshot();
    if (!snap.blowerOn || snap.actualFreqHz < 1.0) {
      this.recordAudit(
        'RECORDED_WITH_BLOWER_OFF',
        'error',
        `Se registró una lectura en ${expectedFreqHz} Hz (r = ${expectedRadiusCm.toFixed(1)} cm) con el soplador apagado.`,
      );
    } else {
      if (!snap.isStabilized) {
        this.recordAudit(
          'UNSTABILIZED_READING',
          'warning',
          `Lectura tomada antes de estabilizar el menisco tras cambiar frecuencia o radio (${expectedFreqHz} Hz, r = ${expectedRadiusCm.toFixed(1)} cm).`,
        );
      }
      if (snap.targetFreqHz !== expectedFreqHz) {
        this.recordAudit(
          'RECORDED_WRONG_FREQUENCY',
          'warning',
          `Se anotó en la tabla de ${expectedFreqHz} Hz mientras el variador operaba en ${snap.targetFreqHz} Hz.`,
        );
      }
      if (Math.abs(snap.targetRadiusCm - expectedRadiusCm) > 0.15) {
        this.recordAudit(
          'RECORDED_WRONG_RADIUS',
          'warning',
          `Se anotó en r = ${expectedRadiusCm.toFixed(1)} cm mientras la sonda Pitot estaba en r = ${snap.targetRadiusCm.toFixed(1)} cm.`,
        );
      }
    }

    // Store true ideal reading for this (freq, radius) alongside actual live displayed reading
    const trueVel = evaluatePitotVelocityProfileMs(expectedFreqHz, expectedRadiusCm, this.config, 1);
    const trueDhIn = velocityToPitotDeltaH(trueVel, this.config, 0).deltaHIn;

    this.recordedPoints[rowId] = {
      rowId,
      capturedAtSimSec: snap.simTimeSec,
      freqHz: snap.targetFreqHz,
      blowerOn: snap.blowerOn,
      probeRadiusCm: snap.targetRadiusCm,
      probeAligned: snap.probeAligned,
      zeroChecked: snap.zeroChecked,
      zeroOffsetIn: snap.zeroOffsetIn,
      stabilized: snap.isStabilized,
      trueDeltaHIn: trueDhIn,
      displayedDeltaHIn: snap.displayedDeltaHIn,
      trueVelocityMs: trueVel,
    };
  }

  public getSnapshot(): PitotEngineSnapshot {
    const speedFrac = this.actualFreqHz / Math.max(1, this.targetFreqHz);
    const trueVelocityMs = evaluatePitotVelocityProfileMs(
      this.targetFreqHz,
      this.actualRadiusCm,
      this.config,
      this.actualFreqHz > 0.05 ? speedFrac : 0,
    );
    const yawDeg = this.probeAligned ? 0 : this.probeMisalignmentDeg;
    const truePitot = velocityToPitotDeltaH(trueVelocityMs, this.config, yawDeg);

    const displayedDeltaHIn = Math.max(
      -0.35,
      Math.min(this.maxManometerIn, this.filteredDeltaHIn + this.zeroOffsetIn + this.meniscusNoiseIn),
    );
    const displayedDeltaHM = displayedDeltaHIn * INCH_TO_M;

    return {
      simTimeSec: this.simTimeSec,
      timeScale: this.timeScale,
      simState: this.getSimState(),
      blowerOn: this.blowerOn,
      targetFreqHz: this.targetFreqHz,
      actualFreqHz: this.actualFreqHz,
      blowerSpeedNorm: Math.max(0, Math.min(1, this.actualFreqHz / 38)),
      radiusIndex: this.radiusIndex,
      targetRadiusCm: this.getTargetRadiusCm(),
      actualRadiusCm: this.actualRadiusCm,
      probeAligned: this.probeAligned,
      probeMisalignmentDeg: this.probeMisalignmentDeg,
      zeroChecked: this.zeroChecked,
      zeroOffsetIn: this.zeroOffsetIn,
      trueVelocityMs,
      trueDeltaHM: truePitot.deltaHM,
      trueDeltaHIn: truePitot.deltaHIn,
      displayedDeltaHM,
      displayedDeltaHIn,
      maxManometerIn: this.maxManometerIn,
      isStabilized: this.isStabilized(),
      timeSinceLastDisturbanceSec: Math.max(0, this.simTimeSec - this.lastDisturbanceSimSec),
      turbulenceIntensity: Math.max(0, Math.min(1, (this.actualFreqHz / 38) * (this.blowerOn ? 1 : 0))),
      rhoAirKgM3: airDensityKgM3(this.config.airTempC, this.config.pAtmMmHg),
      auditEvents: this.auditEvents,
    };
  }
}

export { M_TO_INCH };
