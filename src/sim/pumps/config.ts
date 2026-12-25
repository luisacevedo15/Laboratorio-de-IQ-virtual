// Pure TypeScript SI configuration and notebook types for Practice 2 (Centrifugal Pumps)
// Zero React or Three.js dependencies.

import { DI_1_5_INCH, DI_2_INCH, HelpLevel } from '../config';

export type PumpSimState = 'idle' | 'priming' | 'series' | 'parallel' | 'review';
export type PumpArrangement = 'serie' | 'paralelo';

export type PumpValveId =
  | 'V_SUC1'
  | 'V_SUC2'
  | 'V_SERIE'
  | 'V_PAR1'
  | 'V_ESTRANG'
  | 'V_CEBADO'
  | 'V_DREN';

export interface PumpUnitSpec {
  id: 'B1' | 'B2';
  name: string;
  /** Shutoff head H0 at Q = 0 (m) */
  h0M: number;
  /** Linear head coefficient a1 (s/m²) */
  a1: number;
  /** Quadratic head coefficient a2 (s²/m⁵) */
  a2: number;
  /** No-load brake power BHP0 (kW) */
  bhp0Kw: number;
  /** Linear BHP slope (kW / (m³/s)) */
  bhp1: number;
  /** Quadratic BHP curvature (kW / (m³/s)²) */
  bhp2: number;
  /** Base NPSH_r at low flow (m) */
  npsh0M: number;
  /** Quadratic NPSH_r coefficient (m / (m³/s)²) */
  npsh2: number;
  /** Rated nominal RPM */
  ratedRpm: number;
}

export interface PumpSimConfig {
  helpLevel: HelpLevel;
  waterTempC: number;
  pAtmMmHg: number;
  /** Reference volumetric gauging volume per replicate (default 0.018 m³ = 18 L) */
  referenceVolumeM3: number;
  /** Static water surface elevation in suction tank above pump centerline (m; positive = flooded suction, negative = suction lift) */
  suctionStaticHeadM: number;
  /** Vertical elevation difference between discharge gauge and suction gauge (m) */
  gaugeElevationDiffM: number;
  /** Suction piping diameter (2" Sch 40 = 0.0525 m) */
  suctionDiameterM: number;
  /** Discharge piping diameter (1½" Sch 40 = 0.0409 m) */
  dischargeDiameterM: number;
  /** Post-expansion discharge piping diameter (2" Sch 40 = 0.0525 m) */
  expansionDiameterM: number;
  /** Equivalent straight lengths for major losses (m) */
  suctionLengthM: number;
  dischargeLengthM: number;
  expansionLengthM: number;
  /** Base minor loss coefficients (excluding throttle valve and sudden expansion) */
  kSuctionFittings: number;
  kDischargeFittings: number;
  /** Pipe wall roughness (m) */
  roughnessM: number;
  /** Volumetric aforo tank cross-sectional area (m²): 0.45 m × 0.40 m = 0.18 m² -> 10 cm = 0.018 m³! */
  aforoTankAreaM2: number;
  aforoTankHeightM: number;
  /** Pump 1 & Pump 2 characteristic parameters */
  pump1: PumpUnitSpec;
  pump2: PumpUnitSpec;
  seed: number;
}

export function createDefaultPumpConfig(): PumpSimConfig {
  return {
    helpLevel: 'guided',
    waterTempC: 24.0,
    pAtmMmHg: 760,
    referenceVolumeM3: 0.018,
    suctionStaticHeadM: 0.35, // Flooded suction tank 35 cm above pump shaft centerline
    gaugeElevationDiffM: 0.48, // Discharge gauge sits 48 cm above suction gauge
    suctionDiameterM: DI_2_INCH,
    dischargeDiameterM: DI_1_5_INCH,
    expansionDiameterM: DI_2_INCH,
    suctionLengthM: 2.40,
    dischargeLengthM: 4.60,
    expansionLengthM: 1.80,
    kSuctionFittings: 3.8, // Foot valve/strainer + elbows + tee + suction gate valve
    kDischargeFittings: 7.8, // Check valve + tees + elbows + expansion manifold in 1.5" line
    roughnessM: 0.00015, // Schedule 40 galvanized steel
    aforoTankAreaM2: 0.18, // 0.45 m × 0.40 m -> each 10 cm height = exact 0.018 m³ (18 L)
    aforoTankHeightM: 0.56, // Up to 56 cm (3 × 0.018 m³ = 30 cm + freeboard)
    pump1: {
      id: 'B1',
      name: 'Bomba centrífuga 1',
      h0M: 14.2,
      a1: 340,
      a2: 3.1e5,
      bhp0Kw: 0.28,
      bhp1: 72,
      bhp2: -3200,
      npsh0M: 0.90,
      npsh2: 2.6e5,
      ratedRpm: 3450,
    },
    pump2: {
      id: 'B2',
      name: 'Bomba centrífuga 2',
      h0M: 13.9,
      a1: 350,
      a2: 3.2e5,
      bhp0Kw: 0.285,
      bhp1: 70,
      bhp2: -3100,
      npsh0M: 0.92,
      npsh2: 2.65e5,
      ratedRpm: 3450,
    },
    seed: 202602,
  };
}

export interface PumpNotebookRow {
  id: string;
  configuracion: PumpArrangement;
  corrida: number;
  volumenM3: string;
  t1s: string;
  t2s: string;
  t3s: string;
  pSuccionKpa: string;
  pDescargaKpa: string;
  hUsefulM: string;
  bhpKw: string;
  hphKw: string;
  npshDispM: string;
  npshReqM: string;
  observaciones: string;
}

export interface PumpNotebookData {
  waterTempC: string;
  pAtmMmHg: string;
  rows: PumpNotebookRow[];
  checkedSteps: Record<string, boolean>;
}

export function createDefaultPumpNotebook(refVolM3 = 0.018): PumpNotebookData {
  const makeRow = (configuracion: PumpArrangement, corrida: number): PumpNotebookRow => ({
    id: `${configuracion}_${corrida}`,
    configuracion,
    corrida,
    volumenM3: refVolM3.toFixed(3),
    t1s: '',
    t2s: '',
    t3s: '',
    pSuccionKpa: '',
    pDescargaKpa: '',
    hUsefulM: '',
    bhpKw: '',
    hphKw: '',
    npshDispM: '',
    npshReqM: '',
    observaciones: '',
  });

  return {
    waterTempC: '',
    pAtmMmHg: '',
    rows: [
      makeRow('serie', 1),
      makeRow('serie', 2),
      makeRow('serie', 3),
      makeRow('serie', 4),
      makeRow('paralelo', 1),
      makeRow('paralelo', 2),
      makeRow('paralelo', 3),
      makeRow('paralelo', 4),
    ],
    checkedSteps: {},
  };
}

export interface PumpRecordedRunTruth {
  rowId: string;
  capturedAtSimSec: number;
  simState: PumpSimState;
  arrangementActual: 'serie' | 'paralelo' | 'individual' | 'invalida' | 'detenida';
  pump1On: boolean;
  pump2On: boolean;
  primed: boolean;
  stabilized: boolean;
  throttleOpen: number;
  flowRateM3s: number;
  trueTimeForRefVolS: number;
  pSuccionKpa: number;
  pDescargaKpa: number;
  hUsefulM: number;
  bhpKw: number;
  hphKw: number;
  efficiencyPct: number;
  npshDispM: number;
  npshReqM: number;
  cavitating: boolean;
  hfSuctionMajorM: number;
  hfSuctionMinorM: number;
  hfDischargeMajorM: number;
  hfDischargeMinorM: number;
  hfExpansionM: number;
}

export interface PumpAuditEvent {
  id: string;
  simTimeSec: number;
  severity: 'error' | 'warning';
  code:
    | 'DRY_START'
    | 'INVALID_VALVE_CONFIG'
    | 'CLOSED_DISCHARGE'
    | 'UNSTABILIZED_READING'
    | 'CAVITATION';
  message: string;
}

export const PUMP_GUIDE_STEPS: Array<{ id: string; phase: 'prep' | 'serie' | 'paralelo' | 'cierre'; text: string }> = [
  {
    id: 'p2_inspect_temp',
    phase: 'prep',
    text: 'Inspecciona el tablero, nivel del tanque de succión y anota T_agua (°C) y P_atm (mmHg) en la hoja de Datos.',
  },
  {
    id: 'p2_prime',
    phase: 'prep',
    text: 'Abre la succión (V_SUC1) y acciona la válvula de cebado (V_CEBADO) hasta purgar el aire de las carcasas antes de energizar las bombas.',
  },
  {
    id: 'p2_config_serie',
    phase: 'serie',
    text: 'Configura válvulas en SERIE: V_SUC1 abierta, V_SERIE abierta, V_SUC2 cerrada y V_PAR1 cerrada; deja V_ESTRANG parcialmente abierta (no cerrada al 0 %).',
  },
  {
    id: 'p2_run_serie',
    phase: 'serie',
    text: 'Enciende Bomba 1 y Bomba 2 en el tablero eléctrico, espera la estabilización y registra 4 corridas variando V_ESTRANG (anotando P_suc, P_desc, BHP y 3 réplicas t1, t2, t3 para 0.018 m³).',
  },
  {
    id: 'p2_switch_parallel',
    phase: 'paralelo',
    text: 'Apaga las bombas o reconfigura con seguridad a PARALELO: V_SUC1 abierta, V_SUC2 abierta, V_PAR1 abierta y V_SERIE cerrada.',
  },
  {
    id: 'p2_run_parallel',
    phase: 'paralelo',
    text: 'Energiza Bomba 1 y Bomba 2 en paralelo y registra 4 corridas variando V_ESTRANG (anotando P_suc, P_desc, BHP y t1, t2, t3 para 0.018 m³).',
  },
  {
    id: 'p2_npsh_calc',
    phase: 'cierre',
    text: 'Calcula y registra H útil (m), HPH (kW), NPSH disponible y NPSH requerido para verificar ausencia de cavitación (NPSH_d > NPSH_r) antes de terminar.',
  },
];
