// Pure TypeScript configuration and physical constants in SI units (m, s, kg, Pa, m³/s)
// Zero React or Three.js dependencies.

export const GRAVITY = 9.80665; // m/s²
export const DI_2_INCH = 0.0525; // Schedule 40 2" galvanized steel internal diameter (m)
export const DI_1_5_INCH = 0.0409; // Schedule 40 1½" galvanized steel internal diameter (m)
export const RHO_HG = 13560.0; // Mercury density (kg/m³), gives (ρ_Hg - ρ_w)/ρ_w ≈ 12.60 at 25 °C
export const FEED_TANK_RADIUS_M = 0.28; // Elevated cylindrical tank radius (m) -> A ≈ 0.2463 m²
export const FEED_TANK_HEIGHT_M = 1.25; // Elevated cylindrical tank internal height (m)
export const FEED_TANK_FLOOR_WORLD_Y_M = 1.32; // Physical elevation of elevated tank bottom above lab floor z=0 (m)
export const FEED_TANK_BASE_HEAD_M = 1.50; // Static elevation difference from elevated tank bottom to discharge nozzle (m)
export const PIEZO_RULER_SPAN_M = 1.00; // True 1:1 physical graduated span per piezometer board (100 cm = 1.00 m)
export const PIEZO_DROP_HEADROOM_M = 0.82; // 82 cm below Q0 datum (+18 cm margin above Q0) on every board
export const VENTURI_CD = 0.975; // Venturi discharge coefficient
export const VENTURI_IRREV_FRACTION = 0.12; // ~12% irreversible head loss fraction of Venturi ΔH

export type HelpLevel = 'guided' | 'clipboard_only' | 'faults';
export type PresetId = 'perfil_2026' | 'perfil_2023';
export type RunKey = 'Q0' | 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'Q5';

export const RUN_KEYS: RunKey[] = ['Q0', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5'];

export type HoseId =
  | 'P1' | 'P2' | 'P3' | 'P4' | 'P5' | 'P6'
  | 'P7' | 'P8' | 'P9' | 'P10' | 'P11' | 'P12'
  | 'V_IN' | 'V_THROAT';

export interface SegmentSpec {
  index: number; // 0..10 corresponding to P(i+1)-P(i+2)
  fromTap: string;
  toTap: string;
  label: string;
  accessoryName: string;
  diameterInM: number;
  diameterOutM: number;
  lengthAccM: number; // Physical length occupied by the accessory itself
  kLoss: number; // Minor loss K (0 for straight, or computed dynamically for Venturi/contraction/expansion)
  kind: 'straight' | 'fitting' | 'venturi' | 'contraction' | 'expansion';
}

export const SEGMENT_SPECS: SegmentSpec[] = [
  {
    index: 0,
    fromTap: 'P1',
    toTap: 'P2',
    label: 'P1–P2',
    accessoryName: 'Válvula de compuerta 2" (abierta)',
    diameterInM: DI_2_INCH,
    diameterOutM: DI_2_INCH,
    lengthAccM: 0.18,
    kLoss: 0.17,
    kind: 'fitting',
  },
  {
    index: 1,
    fromTap: 'P2',
    toTap: 'P3',
    label: 'P2–P3',
    accessoryName: 'Unión universal 2"',
    diameterInM: DI_2_INCH,
    diameterOutM: DI_2_INCH,
    lengthAccM: 0.08,
    kLoss: 0.04,
    kind: 'fitting',
  },
  {
    index: 2,
    fromTap: 'P3',
    toTap: 'P4',
    label: 'P3–P4',
    accessoryName: 'Medidor Venturi',
    diameterInM: DI_2_INCH,
    diameterOutM: DI_2_INCH,
    lengthAccM: 0.42,
    kLoss: 0, // Calculated from 12% of Venturi ΔH
    kind: 'venturi',
  },
  {
    index: 3,
    fromTap: 'P4',
    toTap: 'P5',
    label: 'P4–P5',
    accessoryName: 'Codo largo 90° (2")',
    diameterInM: DI_2_INCH,
    diameterOutM: DI_2_INCH,
    lengthAccM: 0.22,
    kLoss: 0.40,
    kind: 'fitting',
  },
  {
    index: 4,
    fromTap: 'P5',
    toTap: 'P6',
    label: 'P5–P6',
    accessoryName: 'Dos codos cortos 90° (2")',
    diameterInM: DI_2_INCH,
    diameterOutM: DI_2_INCH,
    lengthAccM: 0.32,
    kLoss: 1.80, // 2 × 0.90
    kind: 'fitting',
  },
  {
    index: 5,
    fromTap: 'P6',
    toTap: 'P7',
    label: 'P6–P7',
    accessoryName: 'Codo corto 90° + unión 2"',
    diameterInM: DI_2_INCH,
    diameterOutM: DI_2_INCH,
    lengthAccM: 0.24,
    kLoss: 0.94, // 0.90 + 0.04
    kind: 'fitting',
  },
  {
    index: 6,
    fromTap: 'P7',
    toTap: 'P8',
    label: 'P7–P8',
    accessoryName: 'Tramo recto libre 2"',
    diameterInM: DI_2_INCH,
    diameterOutM: DI_2_INCH,
    lengthAccM: 0,
    kLoss: 0,
    kind: 'straight',
  },
  {
    index: 7,
    fromTap: 'P8',
    toTap: 'P9',
    label: 'P8–P9',
    accessoryName: 'Contracción brusca 2" → 1½"',
    diameterInM: DI_2_INCH,
    diameterOutM: DI_1_5_INCH,
    lengthAccM: 0.12,
    kLoss: 0, // Computed from 0.42 * (1 - (D2/D1)^2) referenced to v_1.5
    kind: 'contraction',
  },
  {
    index: 8,
    fromTap: 'P9',
    toTap: 'P10',
    label: 'P9–P10',
    accessoryName: 'Unión universal 1½"',
    diameterInM: DI_1_5_INCH,
    diameterOutM: DI_1_5_INCH,
    lengthAccM: 0.08,
    kLoss: 0.04,
    kind: 'fitting',
  },
  {
    index: 9,
    fromTap: 'P10',
    toTap: 'P11',
    label: 'P10–P11',
    accessoryName: 'Expansión brusca 1½" → 2"',
    diameterInM: DI_1_5_INCH,
    diameterOutM: DI_2_INCH,
    lengthAccM: 0.12,
    kLoss: 0, // Borda-Carnot (1 - (D1/D2)^2)^2 referenced to v_1.5
    kind: 'expansion',
  },
  {
    index: 10,
    fromTap: 'P11',
    toTap: 'P12',
    label: 'P11–P12',
    accessoryName: 'Tramo recto libre 2"',
    diameterInM: DI_2_INCH,
    diameterOutM: DI_2_INCH,
    lengthAccM: 0,
    kLoss: 0,
    kind: 'straight',
  },
];

export interface SimConfig {
  presetId: PresetId;
  helpLevel: HelpLevel;
  dischargeTankWidthM: number;
  dischargeTankLengthM: number;
  dischargeTankHeightM: number;
  targetLevelM: number; // Elevated tank target level (m)
  waterTempC: number; // °C
  pAtmMmHg: number; // mmHg
  venturiThroatM: number; // d_g (m)
  roughnessCatalogM: number; // ε catalog (m)
  segmentLengthsM: number[]; // 11 lengths (m)
  q0HeightsM: number[]; // 12 reference piezometric heights at Q=0 (m)
  seed: number;
}

export const PRESETS: Record<PresetId, Omit<SimConfig, 'helpLevel' | 'seed'>> = {
  perfil_2026: {
    presetId: 'perfil_2026',
    dischargeTankWidthM: 0.452,
    dischargeTankLengthM: 0.452,
    dischargeTankHeightM: 0.702,
    targetLevelM: 0.86,
    waterTempC: 25.0,
    pAtmMmHg: 760,
    venturiThroatM: 0.0175,
    roughnessCatalogM: 0.00015,
    segmentLengthsM: [3.13, 1.65, 7.38, 2.55, 2.18, 2.17, 1.53, 1.66, 4.59, 1.67, 3.08],
    q0HeightsM: [
      1.730, 1.745, 1.743, 1.723, 1.702,
      2.465, 2.462,
      1.970, 1.990, 1.975, 1.965, 1.975,
    ],
  },
  perfil_2023: {
    presetId: 'perfil_2023',
    dischargeTankWidthM: 0.43,
    dischargeTankLengthM: 0.43,
    dischargeTankHeightM: 0.70,
    targetLevelM: 1.00,
    waterTempC: 25.5,
    pAtmMmHg: 755,
    venturiThroatM: 0.0175,
    roughnessCatalogM: 0.00015,
    segmentLengthsM: [3.195, 1.720, 7.435, 2.620, 2.105, 2.188, 1.490, 0.815, 4.556, 0.820, 3.048],
    q0HeightsM: [
      1.608, 1.625, 1.624, 1.602, 1.600,
      1.845, 1.842,
      1.850, 1.8645, 1.859, 1.818, 1.849,
    ],
  },
};

export function createDefaultConfig(presetId: PresetId = 'perfil_2026'): SimConfig {
  const base = PRESETS[presetId];
  return {
    ...base,
    segmentLengthsM: [...base.segmentLengthsM],
    q0HeightsM: [...base.q0HeightsM],
    helpLevel: 'guided',
    seed: 202601,
  };
}

export interface PiezoDatumMapping {
  /** Shared horizontal free-surface elevation (m above lab floor z=0) at Q=0 (communicating vessels) */
  staticWaterWorldYM: number;
  /** Uniform bottom elevation (m) of the 1.00 m graduated zone on all 12 piezometer boards */
  scaleBottomWorldYM: number;
  /** Uniform top elevation (m) of the 1.00 m graduated zone on all 12 piezometer boards */
  scaleTopWorldYM: number;
  /**
   * Mounting zero-datum offset z0[i] (m above lab floor z=0) for each piezometer ruler P1–P12.
   * Each ruler prints R_i = Y_water - z0[i].
   * Setting z0[i] = staticWaterWorldYM - q0HeightsM[i] guarantees:
   *  1) At Q=0, all 12 columns sit at the exact same physical world elevation Y_i = staticWaterWorldYM.
   *  2) Each graduated ruler reads its exact profile reference Q0[i] (e.g. P6 = 246.5 cm in Perfil 2026, 184.5 cm in Perfil 2023).
   */
  z0OffsetsM: number[];
  /** Exact [minCm, maxCm] scale bounds printed on each 1.00 m (1:1) board texture */
  rulerRangesCm: Array<{ minCm: number; maxCm: number }>;
}

/**
 * Computes the explicit communicating-vessels datum and per-ruler mounting offsets z0[i]
 * linking world physical elevation Y (m above floor z=0) to each piezometer's graduated scale.
 */
export function computePiezoDatumMapping(config: SimConfig): PiezoDatumMapping {
  const staticWaterWorldYM = FEED_TANK_FLOOR_WORLD_Y_M + config.targetLevelM;
  const scaleBottomWorldYM = staticWaterWorldYM - PIEZO_DROP_HEADROOM_M;
  const scaleTopWorldYM = scaleBottomWorldYM + PIEZO_RULER_SPAN_M;

  const z0OffsetsM = config.q0HeightsM.map((q0M) => staticWaterWorldYM - q0M);
  const rulerRangesCm = z0OffsetsM.map((z0M) => ({
    minCm: (scaleBottomWorldYM - z0M) * 100,
    maxCm: (scaleTopWorldYM - z0M) * 100,
  }));

  return {
    staticWaterWorldYM,
    scaleBottomWorldYM,
    scaleTopWorldYM,
    z0OffsetsM,
    rulerRangesCm,
  };
}

export interface BubbleFault {
  hoseId: HoseId;
  /** Signed spurious head offset (m of water for P1-P12, m of Hg for Venturi taps) */
  offsetM: number;
  /** 1 = fully trapped air, 0 = completely purged */
  severity: number;
  /** Accumulated purge progress 0..1 */
  purgeProgress: number;
  /** Initial severity record for review mode */
  wasInitiallyPresent: boolean;
}

export interface NotebookRow {
  piezosCm: string[]; // 12 manual entries (cm)
  tankLevelCm: string; // manual elevated tank level entry h_tanque (cm)
  deltaHHgCm: string; // manual entry (cmHg)
  t1s: string; // L1 0-5 cm time (s)
  t2s: string; // L2 5-10 cm time (s)
  t3s: string; // L3 10-15 cm time (s)
}

export interface NotebookData {
  waterTempC: string;
  rows: Record<RunKey, NotebookRow>;
  checkedSteps: Record<string, boolean>;
}

export function createEmptyNotebook(): NotebookData {
  const makeRow = (): NotebookRow => ({
    piezosCm: Array(12).fill(''),
    tankLevelCm: '',
    deltaHHgCm: '',
    t1s: '',
    t2s: '',
    t3s: '',
  });
  return {
    waterTempC: '',
    rows: {
      Q0: makeRow(),
      Q1: makeRow(),
      Q2: makeRow(),
      Q3: makeRow(),
      Q4: makeRow(),
      Q5: makeRow(),
    },
    checkedSteps: {},
  };
}

export interface RecordedRunTruth {
  runKey: RunKey;
  capturedAtSimSec: number;
  flowRateM3s: number;
  /** True clean piezometric heights (m) without bubble offset */
  truePiezosM: number[];
  /** Displayed (bubble-affected) filtered piezometric heights (m) at capture */
  displayedPiezosM: number[];
  /** True clean Venturi Δh_Hg (m) */
  trueDeltaHHgM: number;
  /** Displayed (bubble-affected) Venturi Δh_Hg (m) */
  displayedDeltaHHgM: number;
  /** Ideal 5 cm gauging time (s) at current flow */
  trueTime5cmS: number;
  /** Elevated tank level drift relative to target (m) */
  tankDriftM: number;
  /** Unpurged bubble hose IDs active at capture time */
  activeFaultHoses: HoseId[];
}
