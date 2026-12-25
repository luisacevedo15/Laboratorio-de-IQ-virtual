// Dynamic transient simulation engine for Practice 2 (Centrifugal Pumps in Series & Parallel)
// Pure TypeScript SI units, zero React or Three.js dependencies.

import { createSeededRng } from '../engine';
import {
  PumpAuditEvent,
  PumpRecordedRunTruth,
  PumpSimConfig,
  PumpSimState,
  PumpValveId,
} from './config';
import { PumpSteadyOperatingPoint, solvePumpOperatingPoint } from './physics';

export interface PumpEngineSnapshot {
  simTimeSec: number;
  timeScale: 1 | 5 | 10;
  simState: PumpSimState;

  pump1On: boolean;
  pump2On: boolean;
  pump1SpeedFrac: number; // 0..1 spin-up inertia
  pump2SpeedFrac: number; // 0..1 spin-up inertia

  primed: boolean;
  primeProgress: number; // 0..1

  valves: Record<PumpValveId, number>; // 0..1 (V_DREN: 1=open, 0=closed)
  drainOpen: boolean;

  /** Live filtered + jittered values read on physical gauges/meters */
  pSuccionDisplayedKpa: number;
  pDescargaDisplayedKpa: number;
  bhpDisplayedKw: number;

  /** Clean filtered values */
  flowRateFilteredM3s: number;
  hUsefulFilteredM: number;
  pSuccionFilteredKpa: number;
  pDescargaFilteredKpa: number;
  bhpFilteredKw: number;
  hphFilteredKw: number;
  efficiencyFilteredPct: number;
  npshDispM: number;
  npshReqM: number;
  cavitating: boolean;
  cavitationSeverity: number;

  /** Volumetric aforo tank water level (m) & volume (m³) */
  aforoLevelM: number;
  aforoVolumeM3: number;
  aforoHeightM: number;

  /** Suction tank water level (m) */
  suctionTankLevelM: number;

  /** Hydraulic stabilization indicator (silent internal truth, never shown in HUD) */
  isStabilized: boolean;
  timeSinceLastDisturbanceSec: number;
  vibrationIntensity: number;

  steadyPoint: PumpSteadyOperatingPoint;
  auditEvents: PumpAuditEvent[];
}

export class PumpHydraulicEngine {
  public readonly config: PumpSimConfig;
  private rng: () => number;

  public simTimeSec = 0;
  public timeScale: 1 | 5 | 10 = 1;

  // Pump motor switches
  public pump1On = false;
  public pump2On = false;
  public pump1SpeedFrac = 0;
  public pump2SpeedFrac = 0;

  // Priming state (starts unprimed in 'faults' or 'guided' so operator checks & primes before start)
  public primed = false;
  public primeProgress = 0;

  // Physical valve openings (0..1)
  // Initial safe state: V_SUC1 open, V_ESTRANG at 45%, V_SERIE/V_PAR1/V_SUC2 closed so student configures deliberately
  public valves: Record<PumpValveId, number> = {
    V_SUC1: 1.0,
    V_SUC2: 0.0,
    V_SERIE: 0.0,
    V_PAR1: 0.0,
    V_ESTRANG: 0.45,
    V_CEBADO: 0.0,
    V_DREN: 1.0,
  };

  // Filtered dynamic states
  public flowRateFilteredM3s = 0;
  public hUsefulFilteredM = 0;
  public pSuccionFilteredKpa = 3.4;
  public pDescargaFilteredKpa = 0;
  public bhpFilteredKw = 0;

  // Gauge needle Ornstein-Uhlenbeck micro-jitter
  private sucNeedleNoiseKpa = 0;
  private descNeedleNoiseKpa = 0;
  private bhpNeedleNoiseKw = 0;

  // Volumetric aforo tank level (m)
  public aforoLevelM = 0;
  public suctionTankLevelM = 0.72;

  // Stabilization & audit tracking
  public lastDisturbanceSimSec = -30;
  public closedDischargeAccumSec = 0;
  public cavitationAccumSec = 0;
  public auditEvents: PumpAuditEvent[] = [];
  private recordedAuditKeys = new Set<string>();
  public recordedRuns: Record<string, PumpRecordedRunTruth> = {};

  private lastSteady: PumpSteadyOperatingPoint;

  constructor(config: PumpSimConfig) {
    this.config = {
      ...config,
      pump1: { ...config.pump1 },
      pump2: { ...config.pump2 },
    };
    this.rng = createSeededRng(config.seed);
    this.lastSteady = solvePumpOperatingPoint(this.valves, false, false, false, this.config);
    this.pSuccionFilteredKpa = this.lastSteady.pSuccionKpa;
    this.pDescargaFilteredKpa = this.lastSteady.pDescargaKpa;
  }

  private pushAudit(
    code: PumpAuditEvent['code'],
    severity: PumpAuditEvent['severity'],
    message: string,
    dedupeKey?: string,
  ): void {
    const key = dedupeKey ?? `${code}_${Math.floor(this.simTimeSec / 15)}`;
    if (this.recordedAuditKeys.has(key)) return;
    this.recordedAuditKeys.add(key);
    this.auditEvents.push({
      id: `${code}_${this.auditEvents.length + 1}`,
      simTimeSec: this.simTimeSec,
      severity,
      code,
      message,
    });
  }

  public getSimState(): PumpSimState {
    if (!this.pump1On && !this.pump2On) {
      if (this.valves.V_CEBADO > 0.25 && !this.primed) return 'priming';
      return 'idle';
    }
    if (this.lastSteady.topology.mode === 'serie') return 'series';
    if (this.lastSteady.topology.mode === 'paralelo') return 'parallel';
    return this.primed ? 'series' : 'priming';
  }

  public setTimeScale(scale: 1 | 5 | 10): void {
    this.timeScale = scale;
  }

  public setValve(id: PumpValveId, value: number): void {
    const clamped = Math.max(0, Math.min(1, value));
    if (Math.abs(clamped - this.valves[id]) > 0.005) {
      this.valves[id] = clamped;
      if (id !== 'V_DREN' && id !== 'V_CEBADO') {
        this.lastDisturbanceSimSec = this.simTimeSec;
      }
    }
  }

  public toggleDrain(): boolean {
    const nextOpen = this.valves.V_DREN < 0.5;
    this.valves.V_DREN = nextOpen ? 1.0 : 0.0;
    return nextOpen;
  }

  /** Tactile priming impulse when clicking or opening V_CEBADO */
  public triggerPrimePulse(): { primedNow: boolean; progress: number } {
    this.valves.V_CEBADO = 1.0;
    if (this.valves.V_SUC1 < 0.35 && this.valves.V_SUC2 < 0.35) {
      // Cannot prime if both suction valves are shut
      return { primedNow: false, progress: this.primeProgress };
    }
    this.primeProgress = Math.min(1, this.primeProgress + 0.5);
    if (this.primeProgress >= 0.99) {
      this.primed = true;
      this.primeProgress = 1;
      this.valves.V_CEBADO = 0.0; // auto-close vent plug once air is purged
      return { primedNow: true, progress: 1 };
    }
    return { primedNow: false, progress: this.primeProgress };
  }

  public togglePump(unit: 'B1' | 'B2'): boolean {
    const turningOn = unit === 'B1' ? !this.pump1On : !this.pump2On;
    if (unit === 'B1') this.pump1On = turningOn;
    else this.pump2On = turningOn;

    this.lastDisturbanceSimSec = this.simTimeSec;

    if (turningOn) {
      if (!this.primed) {
        this.pushAudit(
          'DRY_START',
          'error',
          `Arranque en seco detectado al energizar ${unit} sin completar el cebado de las bombas (V_CEBADO).`,
          `DRY_START_${unit}`,
        );
      }
      const topo = solvePumpOperatingPoint(this.valves, this.pump1On, this.pump2On, this.primed, this.config).topology;
      if (!topo.validForRunning) {
        this.pushAudit(
          'INVALID_VALVE_CONFIG',
          'error',
          `Configuración de válvulas inválida al encender ${unit}: ${topo.reason}`,
          `INVALID_VALVE_${unit}_${Math.floor(this.simTimeSec / 10)}`,
        );
      }
      if (this.valves.V_ESTRANG <= 0.02) {
        this.pushAudit(
          'CLOSED_DISCHARGE',
          'warning',
          `Bomba ${unit} energizada con la válvula de estrangulamiento de descarga (V_ESTRANG) completamente cerrada.`,
          `CLOSED_DISCH_START_${unit}`,
        );
      }
    }

    return turningOn;
  }

  public step(realDt: number): void {
    const clampedRealDt = Math.min(0.05, Math.max(0, realDt));
    const dt = clampedRealDt * this.timeScale;
    if (dt <= 0) return;

    this.simTimeSec += dt;

    // 1. Continuous priming when V_CEBADO is held open and suction is open
    if (!this.primed && this.valves.V_CEBADO > 0.35 && (this.valves.V_SUC1 > 0.35 || this.valves.V_SUC2 > 0.35)) {
      this.primeProgress = Math.min(1, this.primeProgress + dt * 0.45);
      if (this.primeProgress >= 1) {
        this.primed = true;
        this.valves.V_CEBADO = 0;
      }
    }

    // 2. Motor rotational inertia (spin-up tau ≈ 1.4 s, coast-down tau ≈ 2.0 s)
    const target1 = this.pump1On ? 1 : 0;
    const target2 = this.pump2On ? 1 : 0;
    this.pump1SpeedFrac += (target1 - this.pump1SpeedFrac) * (1 - Math.exp(-dt / (target1 ? 1.4 : 2.0)));
    this.pump2SpeedFrac += (target2 - this.pump2SpeedFrac) * (1 - Math.exp(-dt / (target2 ? 1.4 : 2.0)));

    // 3. Steady operating point
    const steady = solvePumpOperatingPoint(this.valves, this.pump1On, this.pump2On, this.primed, this.config);
    this.lastSteady = steady;

    // Scale hydraulic output smoothly by active motor spin-up speed
    const activeCount = (this.pump1On ? 1 : 0) + (this.pump2On ? 1 : 0);
    const avgSpeed =
      activeCount === 2
        ? 0.5 * (this.pump1SpeedFrac + this.pump2SpeedFrac)
        : this.pump1On
        ? this.pump1SpeedFrac
        : this.pump2On
        ? this.pump2SpeedFrac
        : 0;
    const speedFactor = avgSpeed * avgSpeed;

    const targetQ = steady.flowRateM3s * avgSpeed;
    const targetH = steady.hUsefulM * speedFactor;
    const targetPSuc =
      steady.pSuccionKpa * avgSpeed +
      (1 - avgSpeed) * ((997 * 9.80665 * this.config.suctionStaticHeadM) / 1000);
    const targetPDesc = steady.pDescargaKpa * speedFactor;
    const targetBhp = steady.bhpKw * avgSpeed;

    // 4. First-order hydraulic stabilization lag (tau ≈ 3.8 s)
    const alphaFlow = 1 - Math.exp(-dt / 3.6);
    const alphaGauge = 1 - Math.exp(-dt / 3.2);
    this.flowRateFilteredM3s += (targetQ - this.flowRateFilteredM3s) * alphaFlow;
    this.hUsefulFilteredM += (targetH - this.hUsefulFilteredM) * alphaGauge;
    this.pSuccionFilteredKpa += (targetPSuc - this.pSuccionFilteredKpa) * alphaGauge;
    this.pDescargaFilteredKpa += (targetPDesc - this.pDescargaFilteredKpa) * alphaGauge;
    this.bhpFilteredKw += (targetBhp - this.bhpFilteredKw) * (1 - Math.exp(-dt / 2.2));

    // 5. Volumetric aforo tank mass balance
    const drainOpen = this.valves.V_DREN >= 0.5;
    const qDrain = drainOpen ? 0.0085 * Math.sqrt(Math.max(0, this.aforoLevelM)) : 0;
    const overflowLevel = this.config.aforoTankHeightM - 0.03;
    const qOverflow = this.aforoLevelM > overflowLevel ? 0.015 * (this.aforoLevelM - overflowLevel) : 0;
    const dHAforo = ((this.flowRateFilteredM3s - qDrain - qOverflow) / this.config.aforoTankAreaM2) * dt;
    this.aforoLevelM = Math.max(0, Math.min(this.config.aforoTankHeightM - 0.01, this.aforoLevelM + dHAforo));

    // Suction reservoir level stays replenished via recirculation
    this.suctionTankLevelM = 0.72 - 0.08 * (this.aforoLevelM / this.config.aforoTankHeightM);

    // 6. Audit monitoring for dead-head closed discharge & cavitation
    if ((this.pump1On || this.pump2On) && this.primed && this.valves.V_ESTRANG <= 0.02) {
      this.closedDischargeAccumSec += dt;
      if (this.closedDischargeAccumSec > 4.0) {
        this.pushAudit(
          'CLOSED_DISCHARGE',
          'error',
          'Operación prolongada con la válvula de descarga (V_ESTRANG) cerrada (cabeza a caudal nulo / sobrecalentamiento).',
          'CLOSED_DISCHARGE_PROLONGED',
        );
      }
    } else {
      this.closedDischargeAccumSec = Math.max(0, this.closedDischargeAccumSec - dt);
    }

    if ((this.pump1On || this.pump2On) && steady.cavitating) {
      this.cavitationAccumSec += dt;
      if (this.cavitationAccumSec > 3.0) {
        this.pushAudit(
          'CAVITATION',
          'warning',
          `Cavitación detectada (NPSH_d = ${steady.npshDispM.toFixed(2)} m < NPSH_r = ${steady.npshReqM.toFixed(2)} m).`,
          'CAVITATION_OCCURRED',
        );
      }
    }

    // 7. Gauge needle micro-oscillation (real time, amplified during cavitation or faults mode)
    const faultMult = this.config.helpLevel === 'faults' ? 1.5 : 1.0;
    const cavBoost = 1 + steady.cavitationSeverity * 3.5;
    const runningBoost = this.pump1On || this.pump2On ? 1 : 0.08;
    const decay = Math.exp(-clampedRealDt * 5.2);
    const scale = Math.sqrt(1 - decay * decay);

    const g1 = (this.rng() + this.rng() + this.rng() - 1.5) * 0.82;
    const g2 = (this.rng() + this.rng() + this.rng() - 1.5) * 0.82;
    const g3 = (this.rng() + this.rng() + this.rng() - 1.5) * 0.82;

    this.sucNeedleNoiseKpa =
      this.sucNeedleNoiseKpa * decay + g1 * 0.35 * runningBoost * faultMult * cavBoost * scale;
    this.descNeedleNoiseKpa =
      this.descNeedleNoiseKpa * decay + g2 * 1.15 * runningBoost * faultMult * cavBoost * scale;
    this.bhpNeedleNoiseKw =
      this.bhpNeedleNoiseKw * decay + g3 * 0.008 * runningBoost * faultMult * cavBoost * scale;
  }

  public isStabilized(): boolean {
    const dtSince = this.simTimeSec - this.lastDisturbanceSimSec;
    const flowErr = Math.abs(this.flowRateFilteredM3s - this.lastSteady.flowRateM3s);
    const descErr = Math.abs(this.pDescargaFilteredKpa - this.lastSteady.pDescargaKpa);
    return dtSince >= 7.0 && flowErr < 0.00008 && descErr < 3.0;
  }

  /** Silently captures ground truth whenever the student logs a measurement in a clipboard row */
  public captureTruthForRow(rowId: string): void {
    const snap = this.getSnapshot();
    const stabilized = snap.isStabilized;
    if (!stabilized && (this.pump1On || this.pump2On)) {
      this.pushAudit(
        'UNSTABILIZED_READING',
        'warning',
        `Lectura anotada en ${rowId} antes de alcanzar estabilización hidráulica (${snap.timeSinceLastDisturbanceSec.toFixed(1)} s tras último ajuste).`,
        `UNSTAB_${rowId}`,
      );
    }

    const topoMode = snap.steadyPoint.topology.mode;
    const arrangementActual: PumpRecordedRunTruth['arrangementActual'] =
      !this.pump1On && !this.pump2On
        ? 'detenida'
        : topoMode === 'serie'
        ? 'serie'
        : topoMode === 'paralelo'
        ? 'paralelo'
        : topoMode === 'solo_b1' || topoMode === 'solo_b2'
        ? 'individual'
        : 'invalida';

    const trueTimeForRefVolS =
      snap.flowRateFilteredM3s > 1e-6 ? this.config.referenceVolumeM3 / snap.flowRateFilteredM3s : 0;

    this.recordedRuns[rowId] = {
      rowId,
      capturedAtSimSec: snap.simTimeSec,
      simState: snap.simState,
      arrangementActual,
      pump1On: this.pump1On,
      pump2On: this.pump2On,
      primed: this.primed,
      stabilized,
      throttleOpen: this.valves.V_ESTRANG,
      flowRateM3s: snap.flowRateFilteredM3s,
      trueTimeForRefVolS,
      pSuccionKpa: snap.pSuccionFilteredKpa,
      pDescargaKpa: snap.pDescargaFilteredKpa,
      hUsefulM: snap.hUsefulFilteredM,
      bhpKw: snap.bhpFilteredKw,
      hphKw: snap.hphFilteredKw,
      efficiencyPct: snap.efficiencyFilteredPct,
      npshDispM: snap.npshDispM,
      npshReqM: snap.npshReqM,
      cavitating: snap.cavitating,
      hfSuctionMajorM: snap.steadyPoint.losses.hfSuctionMajorM,
      hfSuctionMinorM: snap.steadyPoint.losses.hfSuctionMinorM,
      hfDischargeMajorM: snap.steadyPoint.losses.hfDischargeMajorM,
      hfDischargeMinorM: snap.steadyPoint.losses.hfDischargeMinorM,
      hfExpansionM: snap.steadyPoint.losses.hfExpansionM,
    };
  }

  public getSnapshot(): PumpEngineSnapshot {
    const rho = this.lastSteady.losses.rhoWater;
    const hphFilteredKw = (rho * 9.80665 * this.flowRateFilteredM3s * this.hUsefulFilteredM) / 1000;
    const efficiencyFilteredPct =
      this.bhpFilteredKw > 1e-6 ? Math.min(99, (hphFilteredKw / this.bhpFilteredKw) * 100) : 0;

    const motorLevel = 0.5 * (this.pump1SpeedFrac + this.pump2SpeedFrac);
    const deadHeadExtra =
      (this.pump1On || this.pump2On) && this.valves.V_ESTRANG <= 0.03 ? 0.35 : 0;
    const dryExtra = (this.pump1On || this.pump2On) && !this.primed ? 0.5 : 0;
    const vibrationIntensity = Math.min(
      1,
      motorLevel * (0.25 + 0.55 * this.lastSteady.cavitationSeverity + deadHeadExtra + dryExtra),
    );

    return {
      simTimeSec: this.simTimeSec,
      timeScale: this.timeScale,
      simState: this.getSimState(),

      pump1On: this.pump1On,
      pump2On: this.pump2On,
      pump1SpeedFrac: this.pump1SpeedFrac,
      pump2SpeedFrac: this.pump2SpeedFrac,

      primed: this.primed,
      primeProgress: this.primeProgress,

      valves: { ...this.valves },
      drainOpen: this.valves.V_DREN >= 0.5,

      pSuccionDisplayedKpa: this.pSuccionFilteredKpa + this.sucNeedleNoiseKpa,
      pDescargaDisplayedKpa: Math.max(0, this.pDescargaFilteredKpa + this.descNeedleNoiseKpa),
      bhpDisplayedKw: Math.max(0, this.bhpFilteredKw + this.bhpNeedleNoiseKw),

      flowRateFilteredM3s: this.flowRateFilteredM3s,
      hUsefulFilteredM: this.hUsefulFilteredM,
      pSuccionFilteredKpa: this.pSuccionFilteredKpa,
      pDescargaFilteredKpa: this.pDescargaFilteredKpa,
      bhpFilteredKw: this.bhpFilteredKw,
      hphFilteredKw,
      efficiencyFilteredPct,
      npshDispM: this.lastSteady.npshDispM,
      npshReqM: this.lastSteady.npshReqM,
      cavitating: this.lastSteady.cavitating,
      cavitationSeverity: this.lastSteady.cavitationSeverity,

      aforoLevelM: this.aforoLevelM,
      aforoVolumeM3: this.aforoLevelM * this.config.aforoTankAreaM2,
      aforoHeightM: this.config.aforoTankHeightM,
      suctionTankLevelM: this.suctionTankLevelM,

      isStabilized: this.isStabilized(),
      timeSinceLastDisturbanceSec: this.simTimeSec - this.lastDisturbanceSimSec,
      vibrationIntensity,

      steadyPoint: this.lastSteady,
      auditEvents: [...this.auditEvents],
    };
  }
}
