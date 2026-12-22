// Dynamic transient simulation engine in SI units (no React or Three.js dependencies)
// Manages elevated tank mass balance, discharge gauging tank accumulation/drain,
// first-order hydraulic response filters, realistic meniscus fluctuations, and localized air-bubble faults.

import {
  BubbleFault,
  FEED_TANK_HEIGHT_M,
  FEED_TANK_RADIUS_M,
  HoseId,
  RecordedRunTruth,
  RunKey,
  SimConfig,
} from './config';
import { computeSteadyNetwork, NetworkSteadyState, solveFlowRateForValve } from './physics';

/** Deterministic seeded PRNG (Mulberry32) */
export function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface StopwatchState {
  visible: boolean;
  running: boolean;
  elapsedSec: number;
  lapsSec: number[]; // Up to 3 laps: 0->5, 5->10, 10->15 cm
  lastLapSplitSec: number;
}

export interface HydraulicSnapshot {
  simTimeSec: number;
  timeScale: 1 | 5 | 10;
  dischargeValve: number; // 0..1
  feedValve: number; // 0..1
  drainValveOpen: boolean;

  feedTankLevelM: number;
  feedTankTargetM: number;
  feedTankDriftM: number;
  feedInflowM3s: number;

  dischargeTankLevelM: number;
  dischargeTankHeightM: number;

  flowRateSteadyM3s: number;
  flowRateFilteredM3s: number;

  /** Live displayed piezometer heights (m) including lag, noise, and active bubble offsets */
  piezosDisplayedM: number[];
  /** Clean filtered piezometer heights (m) without bubble offsets or noise */
  piezosCleanFilteredM: number[];

  /** Live displayed Venturi Δh_Hg (m of Hg) including lag, noise, and active bubble offsets */
  deltaHHgDisplayedM: number;
  /** Clean filtered Venturi Δh_Hg (m of Hg) */
  deltaHHgCleanFilteredM: number;

  waterTempC: number;
  effectiveRoughnessM: number;
  bubbleFaults: BubbleFault[];
  steadyNetwork: NetworkSteadyState;
}

const PIEZO_HOSES: HoseId[] = [
  'P1', 'P2', 'P3', 'P4', 'P5', 'P6',
  'P7', 'P8', 'P9', 'P10', 'P11', 'P12',
];

export class HydraulicEngine {
  public readonly config: SimConfig;
  public readonly effectiveRoughnessM: number;
  private rng: () => number;

  public simTimeSec = 0;
  public timeScale: 1 | 5 | 10 = 1;

  // The ONLY 3 real physical controls
  public dischargeValve = 0; // 0..1
  public feedValve = 0; // 0..1
  public drainValveOpen = true;

  // Dynamic tank states
  public feedTankLevelM: number;
  public dischargeTankLevelM = 0;
  public feedInflowM3s = 0;

  // Filtered hydraulic states
  public flowRateFilteredM3s = 0;
  public piezosFilteredM: number[];
  public deltaHHgFilteredM = 0;

  // Smooth meniscus noise states (Ornstein-Uhlenbeck)
  private piezoNoiseM: number[] = Array(12).fill(0);
  private hgNoiseM = 0;
  private tankNoiseM = 0;

  // Localized air-bubble faults (populated only when helpLevel === 'faults')
  public bubbleFaults: BubbleFault[] = [];

  // Truth captures for post-practice Review Mode
  public recordedRuns: Partial<Record<RunKey, RecordedRunTruth>> = {};
  public maxObservedTankDriftM = 0;

  private lastSteady: NetworkSteadyState;

  constructor(config: SimConfig) {
    this.config = {
      ...config,
      segmentLengthsM: [...config.segmentLengthsM],
      q0HeightsM: [...config.q0HeightsM],
    };
    this.rng = createSeededRng(config.seed);

    // In 'faults' mode, hidden real roughness is aged above catalog value
    if (config.helpLevel === 'faults') {
      const agingFactor = 1.65 + this.rng() * 0.75; // 1.65x to 2.40x
      this.effectiveRoughnessM = config.roughnessCatalogM * agingFactor;
    } else {
      this.effectiveRoughnessM = config.roughnessCatalogM;
    }

    this.feedTankLevelM = config.targetLevelM;
    this.piezosFilteredM = [...config.q0HeightsM];
    this.lastSteady = computeSteadyNetwork(0, this.feedTankLevelM, this.config, this.effectiveRoughnessM);

    if (config.helpLevel === 'faults') {
      this.initBubbleFaults();
    }
  }

  private initBubbleFaults(): void {
    const candidates: HoseId[] = [...PIEZO_HOSES, 'V_IN', 'V_THROAT'];
    const count = 1 + Math.floor(this.rng() * 3); // 1 to 3 faulty hoses
    const picked = new Set<HoseId>();
    while (picked.size < count) {
      const idx = Math.floor(this.rng() * candidates.length);
      picked.add(candidates[idx]);
    }
    picked.forEach((hoseId) => {
      const isVenturi = hoseId === 'V_IN' || hoseId === 'V_THROAT';
      const sign = this.rng() < 0.5 ? -1 : 1;
      // Spurious offset: ±2.5 to ±6.0 cm in piezometers, ±0.6 to ±1.3 cmHg in Venturi
      const magnitude = isVenturi
        ? 0.006 + this.rng() * 0.007
        : 0.025 + this.rng() * 0.035;
      this.bubbleFaults.push({
        hoseId,
        offsetM: sign * magnitude,
        severity: 1.0,
        purgeProgress: 0,
        wasInitiallyPresent: true,
      });
    });
  }

  public getFaultForHose(hoseId: HoseId): BubbleFault | undefined {
    return this.bubbleFaults.find((f) => f.hoseId === hoseId && f.severity > 0.02);
  }

  /**
   * Localized manual purge on a specific hose (tap or hold).
   * Returns true if bubbles were moved/purged on this hose.
   */
  public purgeHose(hoseId: HoseId, amount: number = 0.34): { moved: boolean; cleared: boolean } {
    const fault = this.bubbleFaults.find((f) => f.hoseId === hoseId);
    if (!fault || fault.severity <= 0.01) {
      return { moved: false, cleared: false };
    }
    fault.purgeProgress = Math.min(1, fault.purgeProgress + amount);
    fault.severity = Math.max(0, 1 - fault.purgeProgress);
    const cleared = fault.severity <= 0.01;
    if (cleared) {
      fault.severity = 0;
      fault.purgeProgress = 1;
    }
    return { moved: true, cleared };
  }

  public setDischargeValve(value: number): void {
    this.dischargeValve = Math.max(0, Math.min(1, value));
  }

  public setFeedValve(value: number): void {
    this.feedValve = Math.max(0, Math.min(1, value));
  }

  public toggleDrainValve(): boolean {
    this.drainValveOpen = !this.drainValveOpen;
    return this.drainValveOpen;
  }

  public setTimeScale(scale: 1 | 5 | 10): void {
    this.timeScale = scale;
  }

  /** Advances the hydraulic engine by realDt seconds (multiplied internally by timeScale) */
  public step(realDt: number): void {
    const clampedRealDt = Math.min(0.05, Math.max(0, realDt));
    const dt = clampedRealDt * this.timeScale;
    if (dt <= 0) return;

    this.simTimeSec += dt;

    // 1. Steady-state discharge flow at current elevated tank head & valve opening
    const qSteady = solveFlowRateForValve(
      this.dischargeValve,
      this.feedTankLevelM,
      this.config,
      this.effectiveRoughnessM,
    );

    // 2. First-order lag for main pipe flow Q (tau ≈ 6.5 s)
    const tauQ = 6.5;
    const alphaQ = 1 - Math.exp(-dt / tauQ);
    this.flowRateFilteredM3s += (qSteady - this.flowRateFilteredM3s) * alphaQ;

    // 3. Feed valve inflow (smooth curve up to 1.65 L/s so user can match any Q1..Q5 and recover level)
    const qFeedMax = 0.00165;
    this.feedInflowM3s = qFeedMax * Math.pow(this.feedValve, 1.35);

    // 4. Dynamic mass balance in elevated cylindrical tank: dH/dt = (Q_feed - Q_out) / A_feed
    const aFeed = Math.PI * FEED_TANK_RADIUS_M * FEED_TANK_RADIUS_M;
    let qOverflow = 0;
    const overflowWeirM = FEED_TANK_HEIGHT_M - 0.04;
    if (this.feedTankLevelM > overflowWeirM) {
      qOverflow = 0.008 * (this.feedTankLevelM - overflowWeirM);
    }
    const dHFeed = ((this.feedInflowM3s - this.flowRateFilteredM3s - qOverflow) / aFeed) * dt;
    this.feedTankLevelM = Math.max(0.08, Math.min(FEED_TANK_HEIGHT_M - 0.01, this.feedTankLevelM + dHFeed));

    const drift = Math.abs(this.feedTankLevelM - this.config.targetLevelM);
    if (this.flowRateFilteredM3s > 0.00005 && drift > this.maxObservedTankDriftM) {
      this.maxObservedTankDriftM = drift;
    }

    // 5. Discharge gauging tank mass balance: dH/dt = (Q_out - Q_drain) / A_discharge
    const aDischarge = this.config.dischargeTankWidthM * this.config.dischargeTankLengthM;
    const qDrain = this.drainValveOpen
      ? 0.0038 * Math.sqrt(Math.max(0, this.dischargeTankLevelM))
      : 0;
    const dHDisch = ((this.flowRateFilteredM3s - qDrain) / aDischarge) * dt;
    this.dischargeTankLevelM = Math.max(
      0,
      Math.min(this.config.dischargeTankHeightM - 0.02, this.dischargeTankLevelM + dHDisch),
    );

    // 6. Compute instantaneous hydraulic profile for current filtered Q and tank level
    const targetNet = computeSteadyNetwork(
      this.flowRateFilteredM3s,
      this.feedTankLevelM,
      this.config,
      this.effectiveRoughnessM,
    );
    this.lastSteady = targetNet;

    // 7. First-order damping for piezometers (tau ≈ 8–14 s) and Venturi Hg U-tube (tau ≈ 7.5 s)
    const alphaHg = 1 - Math.exp(-dt / 7.5);
    this.deltaHHgFilteredM += (targetNet.venturi.deltaHHgM - this.deltaHHgFilteredM) * alphaHg;

    for (let i = 0; i < 12; i++) {
      // Slightly slower downstream hydraulic lag (8.5s to 13.5s)
      const tauP = 8.5 + i * 0.45;
      const alphaP = 1 - Math.exp(-dt / tauP);
      this.piezosFilteredM[i] += (targetNet.piezosM[i] - this.piezosFilteredM[i]) * alphaP;
    }

    // 8. Meniscus noise (scales with Q; amplified in faults mode)
    // Driven in real time so meniscus feels gently alive regardless of 5x/10x
    const qNorm = Math.min(1, this.flowRateFilteredM3s / 0.0012);
    const faultMult = this.config.helpLevel === 'faults' ? 1.55 : 1.0;
    const piezoAmpM = (0.0003 + 0.0032 * qNorm) * faultMult; // ±0.2 to ±0.5 cm at high Q
    const hgAmpM = (0.0001 + 0.0013 * qNorm) * faultMult; // ±0.1 to ±0.2 cmHg at high Q

    const noiseDecay = Math.exp(-clampedRealDt * 2.8);
    const noiseScale = Math.sqrt(1 - noiseDecay * noiseDecay);

    for (let i = 0; i < 12; i++) {
      const hoseFault = this.getFaultForHose(PIEZO_HOSES[i]);
      const extraJitter = hoseFault ? 1 + hoseFault.severity * 0.9 : 1;
      const gRand = (this.rng() + this.rng() + this.rng() - 1.5) * 0.82;
      this.piezoNoiseM[i] = this.piezoNoiseM[i] * noiseDecay + gRand * piezoAmpM * extraJitter * noiseScale;
    }

    const vInFault = this.getFaultForHose('V_IN');
    const vThFault = this.getFaultForHose('V_THROAT');
    const vJitter = 1 + ((vInFault?.severity ?? 0) + (vThFault?.severity ?? 0)) * 0.6;
    const hgRand = (this.rng() + this.rng() + this.rng() - 1.5) * 0.82;
    this.hgNoiseM = this.hgNoiseM * noiseDecay + hgRand * hgAmpM * vJitter * noiseScale;

    const tankRand = (this.rng() + this.rng() - 1.0) * 0.0012 * (0.2 + qNorm);
    this.tankNoiseM = this.tankNoiseM * noiseDecay + tankRand * noiseScale;
  }

  /** Capture a ground-truth snapshot whenever the student logs data for a given run (Q0..Q5) */
  public captureTruthForRun(runKey: RunKey): void {
    const snap = this.getSnapshot();
    const areaDischarge = this.config.dischargeTankWidthM * this.config.dischargeTankLengthM;
    const vol5cm = areaDischarge * 0.05;
    const trueTime5cmS = snap.flowRateFilteredM3s > 1e-6 ? vol5cm / snap.flowRateFilteredM3s : 0;

    this.recordedRuns[runKey] = {
      runKey,
      capturedAtSimSec: snap.simTimeSec,
      flowRateM3s: snap.flowRateFilteredM3s,
      truePiezosM: [...snap.piezosCleanFilteredM],
      displayedPiezosM: [...snap.piezosDisplayedM],
      trueDeltaHHgM: snap.deltaHHgCleanFilteredM,
      displayedDeltaHHgM: snap.deltaHHgDisplayedM,
      trueTime5cmS,
      tankDriftM: snap.feedTankDriftM,
      activeFaultHoses: this.bubbleFaults
        .filter((f) => f.severity > 0.02)
        .map((f) => f.hoseId),
    };
  }

  public getSnapshot(): HydraulicSnapshot {
    const piezosDisplayedM = this.piezosFilteredM.map((val, i) => {
      const fault = this.getFaultForHose(PIEZO_HOSES[i]);
      const bubbleOffset = fault ? fault.offsetM * fault.severity : 0;
      return val + bubbleOffset + this.piezoNoiseM[i];
    });

    const vInFault = this.getFaultForHose('V_IN');
    const vThFault = this.getFaultForHose('V_THROAT');
    const venturiBubbleOffset =
      (vInFault ? vInFault.offsetM * vInFault.severity : 0) -
      (vThFault ? vThFault.offsetM * vThFault.severity : 0);

    const deltaHHgDisplayedM = Math.max(
      0,
      this.deltaHHgFilteredM + venturiBubbleOffset + this.hgNoiseM,
    );

    return {
      simTimeSec: this.simTimeSec,
      timeScale: this.timeScale,
      dischargeValve: this.dischargeValve,
      feedValve: this.feedValve,
      drainValveOpen: this.drainValveOpen,

      feedTankLevelM: this.feedTankLevelM + this.tankNoiseM,
      feedTankTargetM: this.config.targetLevelM,
      feedTankDriftM: this.feedTankLevelM - this.config.targetLevelM,
      feedInflowM3s: this.feedInflowM3s,

      dischargeTankLevelM: this.dischargeTankLevelM,
      dischargeTankHeightM: this.config.dischargeTankHeightM,

      flowRateSteadyM3s: this.lastSteady.flowRateM3s,
      flowRateFilteredM3s: this.flowRateFilteredM3s,

      piezosDisplayedM,
      piezosCleanFilteredM: [...this.piezosFilteredM],

      deltaHHgDisplayedM,
      deltaHHgCleanFilteredM: this.deltaHHgFilteredM,

      waterTempC: this.config.waterTempC,
      effectiveRoughnessM: this.effectiveRoughnessM,
      bubbleFaults: this.bubbleFaults,
      steadyNetwork: this.lastSteady,
    };
  }
}
