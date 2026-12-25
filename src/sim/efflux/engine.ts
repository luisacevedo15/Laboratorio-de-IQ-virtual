// Dynamic simulation engine for Practice 4: Tiempo de escurrimiento (IQO071 - UNMSM)
// Pure TypeScript in SI units (zero React or Three.js dependencies).
// Manages states: idle | filling | ready | draining | review,
// active tank (1..3), interchangeable exit tube (1..6), filling valve, quick-release drain valve,
// surface agitation, realistic meniscus ripple, monotonic interval drainage, and procedural audit logging.

import {
  EFFLUX_INTERVALS,
  EFFLUX_TANKS,
  EFFLUX_TUBES,
  EffluxAuditEvent,
  effluxComboKey,
  EffluxRunTruth,
  EffluxSimConfig,
  EffluxSimState,
  TankId,
  TubeId,
} from './config';
import { areaRatioTankToTube, instantaneousExitVelocityMs, tubeAreaM2 } from './physics';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface EffluxSnapshot {
  simTimeSec: number;
  timeScale: 1 | 5 | 10;
  state: EffluxSimState;
  activeTankId: TankId;
  activeTubeId: TubeId;
  /** Water level in each of the 3 circular tanks (m, scale 0.00..0.30 m, max 0.33 m) */
  tankLevelsM: Record<TankId, number>;
  /** Displayed meniscus level of active tank including subtle capillary/turbulent ripple (m) */
  activeDisplayedLevelM: number;
  /** True undisturbed level of active tank (m) */
  activeLevelM: number;
  fillValveOpen: boolean;
  /** Smooth 0..1 actuator openness for visual valve handwheel */
  fillValveVisual: number;
  drainOpen: boolean;
  /** Smooth 0..1 actuator openness for visual drain plug/lever */
  drainVisual: number;
  /** Surface agitation intensity 0..1 (elevated while filling, decays after closing fill) */
  agitation: number;
  /** Instantaneous exit velocity at tube outlet (m/s) */
  exitVelocityMs: number;
  /** Instantaneous volumetric discharge flow rate Q (m^3/s) */
  flowRateM3s: number;
  /** True when tank is nearly empty (< 0.4 cm) and discharging final droplets */
  isDrippingFinal: boolean;
  /** Whether active tank is leveled cleanly within ±3 mm of H0 = 30.0 cm and quiet */
  isReadyAt30Cm: boolean;
  /** Current 5-cm interval index being drained (0..5, or -1 if outside 0..30 cm) */
  currentIntervalIdx: number;
  waterTempC: number;
}

const FILL_FLOW_M3S = 0.00052; // fills 30 cm (~5.3 L) in ~10.2 s at 1x
const MAX_TANK_LEVEL_M = 0.328;
const TARGET_H0_M = 0.30;

export class EffluxHydraulicEngine {
  public readonly config: EffluxSimConfig;
  public simTimeSec = 0;
  public timeScale: 1 | 5 | 10 = 1;

  public activeTankId: TankId;
  public activeTubeId: TubeId;
  public tankLevelsM: Record<TankId, number> = { 1: 0, 2: 0, 3: 0 };
  public fillValveOpen = false;
  public drainOpen = false;

  private fillValveVisual = 0;
  private drainVisual = 0;
  private agitation = 0;
  private exitVelocityMs = 0;
  private flowRateM3s = 0;
  private lastDripSimSec = 0;
  private dripPulseFlag = false;

  /** Deterministic subtle per-tube hydraulic variation (≤ ±1.5%) preserving strict physical monotonicity */
  private tubeLossScale: Record<TubeId, number>;
  private rng: () => number;

  /** Active run tracking for interval crossing times and stopwatch latency auditing */
  private currentRun: {
    comboKey: string;
    tankId: TankId;
    tubeId: TubeId;
    startedAtSimSec: number;
    initialLevelM: number;
    fillWasOpenAtStart: boolean;
    agitationAtStart: number;
    stopwatchLagSec: number | null;
    crossedMarksSimSec: Partial<Record<number, number>>; // 30, 25, 20, 15, 10, 5, 0
    intervalDtSec: number[];
    cumulativeSec: number[];
  } | null = null;

  public readonly recordedRuns: Record<string, EffluxRunTruth> = {};
  public readonly auditEvents: EffluxAuditEvent[] = [];

  constructor(config: EffluxSimConfig) {
    this.config = { ...config };
    this.activeTankId = config.initialTankId;
    this.activeTubeId = config.initialTubeId;
    this.rng = mulberry32(config.seed ^ 0x4f071);

    const spread = config.helpLevel === 'faults' ? 0.025 : 0.012;
    this.tubeLossScale = {
      1: 1 + (this.rng() - 0.5) * spread,
      2: 1 + (this.rng() - 0.5) * spread,
      3: 1 + (this.rng() - 0.5) * spread,
      4: 1 + (this.rng() - 0.5) * spread,
      5: 1 + (this.rng() - 0.5) * spread,
      6: 1 + (this.rng() - 0.5) * spread,
    };

    // In 'faults' mode, start with a slightly overfilled agitated tank or fill valve cracked open
    if (config.helpLevel === 'faults') {
      this.tankLevelsM[this.activeTankId] = 0.245;
      this.agitation = 0.45;
    }
  }

  public setTimeScale(scale: 1 | 5 | 10): void {
    this.timeScale = scale;
  }

  public selectTank(tankId: TankId): boolean {
    if (this.activeTankId === tankId) return false;
    // Safely close valves when switching active tank
    this.fillValveOpen = false;
    this.drainOpen = false;
    this.currentRun = null;
    this.activeTankId = tankId;
    this.agitation = 0.05;
    return true;
  }

  public selectTube(tubeId: TubeId): boolean {
    if (this.activeTubeId === tubeId) return false;
    this.drainOpen = false;
    this.currentRun = null;
    this.activeTubeId = tubeId;
    return true;
  }

  public toggleFillValve(): boolean {
    this.fillValveOpen = !this.fillValveOpen;
    return this.fillValveOpen;
  }

  public toggleDrainValve(): boolean {
    const nextOpen = !this.drainOpen;
    this.drainOpen = nextOpen;

    const h = this.tankLevelsM[this.activeTankId];
    if (nextOpen && h > 0.02) {
      const comboKey = effluxComboKey(this.activeTankId, this.activeTubeId);
      const isTrimmingAbove30 = h > TARGET_H0_M + 0.004 && !this.fillValveOpen;

      // Start tracking a formal run if starting near or below 30 cm (or if user starts draining with fill open)
      if (!isTrimmingAbove30) {
        if (this.fillValveOpen) {
          this.pushAuditOnce(
            'DRAINED_WITH_FILL_OPEN',
            'error',
            `Se abrió la descarga del Tanque ${this.activeTankId} (${EFFLUX_TUBES[this.activeTubeId].name}) mientras la llave de llenado seguía abierta.`,
          );
        }
        if (Math.abs(h - TARGET_H0_M) > 0.008) {
          this.pushAuditOnce(
            'DRAINED_NOT_AT_30CM',
            'error',
            `Descarga iniciada en H = ${(h * 100).toFixed(1)} cm en lugar de enrasar exactamente en H₀ = 30.0 cm (${EFFLUX_TANKS[this.activeTankId].name}, ${EFFLUX_TUBES[this.activeTubeId].name}).`,
          );
        }
        if (this.agitation > 0.28) {
          this.pushAuditOnce(
            'DRAINED_WHILE_AGITATED',
            'warning',
            `Se abrió la descarga sin esperar a que se aquietara la superficie del agua tras el llenado (agitación ${(this.agitation * 100).toFixed(0)}%).`,
          );
        }

        const crossed: Partial<Record<number, number>> = {};
        if (h >= 0.296) {
          crossed[30] = this.simTimeSec;
        }
        this.currentRun = {
          comboKey,
          tankId: this.activeTankId,
          tubeId: this.activeTubeId,
          startedAtSimSec: this.simTimeSec,
          initialLevelM: h,
          fillWasOpenAtStart: this.fillValveOpen,
          agitationAtStart: this.agitation,
          stopwatchLagSec: null,
          crossedMarksSimSec: crossed,
          intervalDtSec: [],
          cumulativeSec: [],
        };
      }
    } else if (!nextOpen && this.currentRun) {
      this.commitCurrentRun();
      this.currentRun = null;
    }

    return this.drainOpen;
  }

  /** Called by App when the user presses Space / Start on the physical stopwatch */
  public notifyStopwatchStarted(): void {
    if (!this.currentRun) return;
    if (this.currentRun.stopwatchLagSec === null) {
      const lag = Math.max(0, this.simTimeSec - this.currentRun.startedAtSimSec);
      this.currentRun.stopwatchLagSec = lag;
      if (lag > 1.2) {
        this.pushAuditOnce(
          'STOPWATCH_LATE_START',
          'warning',
          `El cronómetro se inició con ${lag.toFixed(1)} s de retraso respecto a la apertura de descarga (${EFFLUX_TANKS[this.activeTankId].name}, ${EFFLUX_TUBES[this.activeTubeId].name}).`,
        );
      }
    }
  }

  /** Records a snapshot when the user manually enters a value in the clipboard (never auto-fills UI) */
  public captureManualEntry(tankId: TankId, tubeId: TubeId): void {
    const key = effluxComboKey(tankId, tubeId);
    if (this.currentRun && this.currentRun.comboKey === key) {
      this.commitCurrentRun();
      return;
    }
    if (!this.recordedRuns[key]) {
      this.pushAuditOnce(
        'RECORDED_WITHOUT_RUN',
        'warning',
        `Se anotaron tiempos para Tanque ${tankId} · Tubo ${tubeId} sin haber ejecutado previamente una corrida de vaciado con esa combinación.`,
      );
    }
  }

  private commitCurrentRun(): void {
    const r = this.currentRun;
    if (!r) return;
    const prev = this.recordedRuns[r.comboKey];
    if (!prev || r.intervalDtSec.length >= prev.completedIntervals) {
      this.recordedRuns[r.comboKey] = {
        comboKey: r.comboKey,
        tankId: r.tankId,
        tubeId: r.tubeId,
        startedAtSimSec: r.startedAtSimSec,
        initialLevelM: r.initialLevelM,
        fillWasOpenAtStart: r.fillWasOpenAtStart,
        agitationAtStart: r.agitationAtStart,
        stopwatchLagSec: r.stopwatchLagSec,
        trueIntervalDtSec: [...r.intervalDtSec],
        trueCumulativeSec: [...r.cumulativeSec],
        completedIntervals: r.intervalDtSec.length,
      };
    }
  }

  private pushAuditOnce(code: EffluxAuditEvent['code'], severity: 'warning' | 'error', message: string): void {
    const exists = this.auditEvents.some(
      (e) => e.code === code && e.tankId === this.activeTankId && e.tubeId === this.activeTubeId,
    );
    if (exists) return;
    this.auditEvents.push({
      code,
      severity,
      simTimeSec: this.simTimeSec,
      tankId: this.activeTankId,
      tubeId: this.activeTubeId,
      message,
    });
  }

  /** Consumes one-shot final drip pulse for Web Audio */
  public consumeDripPulse(): boolean {
    if (!this.dripPulseFlag) return false;
    this.dripPulseFlag = false;
    return true;
  }

  public getState(): EffluxSimState {
    const h = this.tankLevelsM[this.activeTankId];
    if (this.drainOpen && h > 0.0005) return 'draining';
    if (this.fillValveOpen) return 'filling';
    if (Math.abs(h - TARGET_H0_M) <= 0.005 && this.agitation <= 0.22) return 'ready';
    return 'idle';
  }

  public step(realDtSec: number): void {
    const dtClamped = Math.min(0.05, Math.max(0.0005, realDtSec));
    const simDt = dtClamped * this.timeScale;

    // Smooth visual actuators in real time
    const actRate = 1 - Math.exp(-12 * dtClamped);
    this.fillValveVisual += ((this.fillValveOpen ? 1 : 0) - this.fillValveVisual) * actRate;
    this.drainVisual += ((this.drainOpen ? 1 : 0) - this.drainVisual) * actRate;

    // Sub-step integration so 10x timeScale preserves exact interval crossing precision (< 0.01 s)
    const subSteps = this.timeScale === 10 ? 10 : this.timeScale === 5 ? 5 : 2;
    const hStepDt = simDt / subSteps;

    const tank = EFFLUX_TANKS[this.activeTankId];
    const ratio = areaRatioTankToTube(this.activeTankId, this.activeTubeId);
    const tubeA = tubeAreaM2(this.activeTubeId);
    const lossScale = this.tubeLossScale[this.activeTubeId];

    for (let s = 0; s < subSteps; s++) {
      this.simTimeSec += hStepDt;
      const prevH = this.tankLevelsM[this.activeTankId];
      let nextH = prevH;

      // 1. Inflow from overhead fill valve
      if (this.fillValveOpen) {
        const dHIn = (FILL_FLOW_M3S / tank.areaM2) * hStepDt;
        nextH = Math.min(MAX_TANK_LEVEL_M, nextH + dHIn);
        // Filling creates surface ripples / agitation
        this.agitation = Math.min(1, this.agitation + 0.55 * hStepDt);
      } else {
        // Quiet exponential decay of surface waves (~2.2 s settling time)
        this.agitation *= Math.exp(-0.85 * hStepDt);
        if (this.agitation < 0.002) this.agitation = 0;
      }

      // 2. Outflow through active exit tube (1..6)
      if (this.drainOpen && nextH > 0.0002) {
        const vExit = instantaneousExitVelocityMs(nextH, this.activeTubeId, this.config, lossScale);
        // Subtle zero-mean discharge turbulence (±0.4%) that never breaks monotonic Δt across 5 cm intervals
        const microNoise = 1 + 0.0035 * Math.sin(this.simTimeSec * 3.7 + this.activeTubeId * 1.9);
        const vActual = vExit * microNoise;
        const dHOut = (vActual / ratio) * hStepDt;
        nextH = Math.max(0, nextH - dHOut);
        this.exitVelocityMs = nextH > 0.0004 ? vActual : 0;
        this.flowRateM3s = nextH > 0.0004 ? vActual * tubeA : 0;

        // Detect exact 5 cm mark crossings (30, 25, 20, 15, 10, 5, 0 cm)
        if (this.currentRun) {
          const marksCm = [30, 25, 20, 15, 10, 5, 0];
          for (const cm of marksCm) {
            const markM = cm / 100;
            if (this.currentRun.crossedMarksSimSec[cm] === undefined) {
              if ((prevH >= markM && nextH <= markM) || (cm === 0 && nextH <= 0.0004 && prevH > 0.0004)) {
                const denom = Math.max(1e-9, prevH - nextH);
                const frac = Math.max(0, Math.min(1, (prevH - markM) / denom));
                const tCross = this.simTimeSec - hStepDt * (1 - frac);
                this.currentRun.crossedMarksSimSec[cm] = tCross;

                // If previous mark was crossed, record interval duration
                const prevMarkCm = cm + 5;
                const tPrev = this.currentRun.crossedMarksSimSec[prevMarkCm];
                const tZero = this.currentRun.crossedMarksSimSec[30] ?? this.currentRun.startedAtSimSec;
                if (cm < 30 && tPrev !== undefined) {
                  const ivIdx = (25 - cm) / 5; // 25->0, 20->1, ..., 0->5
                  const dtIv = Math.max(0.1, tCross - tPrev);
                  this.currentRun.intervalDtSec[ivIdx] = dtIv;
                  this.currentRun.cumulativeSec[ivIdx] = Math.max(dtIv, tCross - tZero);
                  this.commitCurrentRun();
                }
              }
            }
          }
        }
      } else {
        this.exitVelocityMs = 0;
        this.flowRateM3s = 0;
      }

      this.tankLevelsM[this.activeTankId] = nextH;

      // Final slow dripping pulses when drain is open and tank is almost empty
      if (this.drainOpen && nextH <= 0.004 && nextH > 0.0001) {
        if (this.simTimeSec - this.lastDripSimSec > 0.55) {
          this.lastDripSimSec = this.simTimeSec;
          this.dripPulseFlag = true;
        }
      }
    }
  }

  public getSnapshot(): EffluxSnapshot {
    const h = this.tankLevelsM[this.activeTankId];
    // Subtle visual meniscus wobble proportional to surface agitation + very gentle draining tremor
    const waveAmpM = this.agitation * 0.0028 + (this.drainOpen && h > 0.002 ? 0.00035 : 0);
    const waveOffset =
      waveAmpM *
      (0.65 * Math.sin(this.simTimeSec * 9.5) + 0.35 * Math.sin(this.simTimeSec * 15.2 + 1.1));
    const displayedH = Math.max(0, Math.min(MAX_TANK_LEVEL_M, h + waveOffset));

    let currentIntervalIdx = -1;
    if (h > 0.0005 && h <= 0.3005) {
      for (let i = 0; i < EFFLUX_INTERVALS.length; i++) {
        if (h <= EFFLUX_INTERVALS[i].hStartM + 0.0005 && h >= EFFLUX_INTERVALS[i].hEndM - 0.0005) {
          currentIntervalIdx = i;
          break;
        }
      }
    }

    return {
      simTimeSec: this.simTimeSec,
      timeScale: this.timeScale,
      state: this.getState(),
      activeTankId: this.activeTankId,
      activeTubeId: this.activeTubeId,
      tankLevelsM: { ...this.tankLevelsM },
      activeDisplayedLevelM: displayedH,
      activeLevelM: h,
      fillValveOpen: this.fillValveOpen,
      fillValveVisual: this.fillValveVisual,
      drainOpen: this.drainOpen,
      drainVisual: this.drainVisual,
      agitation: this.agitation,
      exitVelocityMs: this.exitVelocityMs,
      flowRateM3s: this.flowRateM3s,
      isDrippingFinal: this.drainOpen && h <= 0.004 && h > 0.00005,
      isReadyAt30Cm: !this.fillValveOpen && !this.drainOpen && Math.abs(h - TARGET_H0_M) <= 0.005 && this.agitation <= 0.22,
      currentIntervalIdx,
      waterTempC: this.config.waterTempC,
    };
  }
}
