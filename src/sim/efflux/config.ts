// Pure SI configuration, geometry specs, notebook schema, and guide steps for
// Practice 4: Tiempo de escurrimiento (IQO071 - UNMSM)
// Zero React or Three.js dependencies.

import { HelpLevel } from '../config';

export type EffluxSimState = 'idle' | 'filling' | 'ready' | 'draining' | 'review';
export type TankId = 1 | 2 | 3;
export type TubeId = 1 | 2 | 3 | 4 | 5 | 6;

export const EFFLUX_TANK_IDS: readonly TankId[] = [1, 2, 3];
export const EFFLUX_TUBE_IDS: readonly TubeId[] = [1, 2, 3, 4, 5, 6];

export interface EffluxIntervalSpec {
  id: string;
  label: string; // e.g. '30-25'
  hStartCm: number;
  hEndCm: number;
  hStartM: number;
  hEndM: number;
  deltaHM: number;
}

export const EFFLUX_INTERVALS: readonly EffluxIntervalSpec[] = [
  { id: '30-25', label: '30–25', hStartCm: 30, hEndCm: 25, hStartM: 0.30, hEndM: 0.25, deltaHM: 0.05 },
  { id: '25-20', label: '25–20', hStartCm: 25, hEndCm: 20, hStartM: 0.25, hEndM: 0.20, deltaHM: 0.05 },
  { id: '20-15', label: '20–15', hStartCm: 20, hEndCm: 15, hStartM: 0.20, hEndM: 0.15, deltaHM: 0.05 },
  { id: '15-10', label: '15–10', hStartCm: 15, hEndCm: 10, hStartM: 0.15, hEndM: 0.10, deltaHM: 0.05 },
  { id: '10-05', label: '10–05', hStartCm: 10, hEndCm: 5, hStartM: 0.10, hEndM: 0.05, deltaHM: 0.05 },
  { id: '05-00', label: '05–00', hStartCm: 5, hEndCm: 0, hStartM: 0.05, hEndM: 0.00, deltaHM: 0.05 },
];

export interface EffluxTankSpec {
  id: TankId;
  name: string;
  /** Internal diameter of circular tank (m) */
  diameterM: number;
  /** Cross-sectional area A_tanque (m^2) */
  areaM2: number;
  /** Physical cylinder usable height (m), scale spans 0..30 cm */
  usableHeightM: number;
}

export interface EffluxTubeSpec {
  id: TubeId;
  name: string;
  shortLabel: string;
  /** Internal diameter d (m) */
  diameterM: number;
  /** Tube length L (m) */
  lengthM: number;
  /** Vertical datum drop from scale 0 cm mark to exit tube entrance (valve + coupling, m) */
  fittingDropM: number;
  /** Experimental entrance + fitting loss coefficient K_e (dimensionless) */
  entryLossK: number;
  /** Visual accent color hex for physical tube collar / rack tag */
  collarColorHex: number;
  /** Brief description of role in the UNMSM series */
  note: string;
}

// Exact circular tank diameters reproducing UNMSM A_tanque / A_tubo ratios to 5 significant digits:
// Tube 1 (d = 0.00805 m): T1 = 346.73, T2 = 342.30, T3 = 342.50
// Tube 2 (d = 0.00465 m): T1 = 1039.15, T2 = 1025.87, T3 = 1026.47
// Tube 3 (d = 0.00405 m): T1 = 1369.85, T2 = 1352.35, T3 = 1353.13
// Tubes 4,5,6 (d = 0.00700 m): T1 = 458.55, T2 = 452.69, T3 = 452.95
const D_TANK_1 = 0.149900;
const D_TANK_2 = 0.148939;
const D_TANK_3 = 0.148983;

export const EFFLUX_TANKS: Record<TankId, EffluxTankSpec> = {
  1: {
    id: 1,
    name: 'Tanque 1',
    diameterM: D_TANK_1,
    areaM2: Math.PI * 0.25 * D_TANK_1 * D_TANK_1,
    usableHeightM: 0.34,
  },
  2: {
    id: 2,
    name: 'Tanque 2',
    diameterM: D_TANK_2,
    areaM2: Math.PI * 0.25 * D_TANK_2 * D_TANK_2,
    usableHeightM: 0.34,
  },
  3: {
    id: 3,
    name: 'Tanque 3',
    diameterM: D_TANK_3,
    areaM2: Math.PI * 0.25 * D_TANK_3 * D_TANK_3,
    usableHeightM: 0.34,
  },
};

export const EFFLUX_TUBES: Record<TubeId, EffluxTubeSpec> = {
  1: {
    id: 1,
    name: 'Tubo 1',
    shortLabel: 'T1 (Ø 8.05 mm)',
    diameterM: 0.008050,
    lengthM: 0.455,
    fittingDropM: 0.120,
    entryLossK: 0.62,
    collarColorHex: 0x0284c7,
    note: 'Mayor diámetro · drenaje rápido (~33 s teórico / ~49 s exp.)',
  },
  2: {
    id: 2,
    name: 'Tubo 2',
    shortLabel: 'T2 (Ø 4.65 mm)',
    diameterM: 0.004650,
    lengthM: 0.355,
    fittingDropM: 0.250,
    entryLossK: 0.46,
    collarColorHex: 0x0d9488,
    note: 'Diámetro intermedio-estrecho · ~122 s teórico (~2.5 min exp.)',
  },
  3: {
    id: 3,
    name: 'Tubo 3',
    shortLabel: 'T3 (Ø 4.05 mm)',
    diameterM: 0.004050,
    lengthM: 0.576,
    fittingDropM: 0.150,
    entryLossK: 0.36,
    collarColorHex: 0xd97706,
    note: 'Menor diámetro · drenaje lento (~222 s teórico / ~4 min exp.)',
  },
  4: {
    id: 4,
    name: 'Tubo 4',
    shortLabel: 'T4 (Ø 7.00 mm · Largo)',
    diameterM: 0.007000,
    lengthM: 0.630,
    fittingDropM: 0.100,
    entryLossK: 0.55,
    collarColorHex: 0xdc2626,
    note: 'Serie igual diámetro (7.0 mm) · mayor longitud (C = 0.1589)',
  },
  5: {
    id: 5,
    name: 'Tubo 5',
    shortLabel: 'T5 (Ø 7.00 mm · Medio)',
    diameterM: 0.007000,
    lengthM: 0.504,
    fittingDropM: 0.130,
    entryLossK: 0.55,
    collarColorHex: 0x7c3aed,
    note: 'Serie igual diámetro (7.0 mm) · longitud media (C = 0.1270)',
  },
  6: {
    id: 6,
    name: 'Tubo 6',
    shortLabel: 'T6 (Ø 7.00 mm · Corto)',
    diameterM: 0.007000,
    lengthM: 0.321,
    fittingDropM: 0.210,
    entryLossK: 0.55,
    collarColorHex: 0x16a34a,
    note: 'Serie igual diámetro (7.0 mm) · menor longitud (C = 0.0810)',
  },
};

export interface EffluxSimConfig {
  helpLevel: HelpLevel;
  waterTempC: number;
  seed: number;
  initialTankId: TankId;
  initialTubeId: TubeId;
}

export function createDefaultEffluxConfig(): EffluxSimConfig {
  return {
    helpLevel: 'guided',
    waterTempC: 20.0,
    seed: 4071,
    initialTankId: 1,
    initialTubeId: 1,
  };
}

export interface EffluxNotebookRow {
  id: string; // e.g. 'T1-U1-30-25'
  tanque: TankId;
  tubo: TubeId;
  intervaloCm: string; // '30-25'
  dtS: string;
  tAcumS: string;
  observaciones: string;
}

export interface EffluxNotebookData {
  waterTempC: string;
  rows: EffluxNotebookRow[];
  checkedSteps: Record<string, boolean>;
}

export function effluxComboKey(tankId: TankId, tubeId: TubeId): string {
  return `T${tankId}-U${tubeId}`;
}

export function effluxRowId(tankId: TankId, tubeId: TubeId, intervalId: string): string {
  return `T${tankId}-U${tubeId}-${intervalId}`;
}

export function createDefaultEffluxNotebook(): EffluxNotebookData {
  const rows: EffluxNotebookRow[] = [];
  for (const tanque of EFFLUX_TANK_IDS) {
    for (const tubo of EFFLUX_TUBE_IDS) {
      for (const iv of EFFLUX_INTERVALS) {
        rows.push({
          id: effluxRowId(tanque, tubo, iv.id),
          tanque,
          tubo,
          intervaloCm: iv.id,
          dtS: '',
          tAcumS: '',
          observaciones: '',
        });
      }
    }
  }
  return {
    waterTempC: '',
    rows,
    checkedSteps: {},
  };
}

export interface EffluxGuideStep {
  id: string;
  title: string;
  detail: string;
}

export const EFFLUX_GUIDE_STEPS: EffluxGuideStep[] = [
  {
    id: 'e1_inspect',
    title: '1. Inspeccionar geometría y temperatura del agua',
    detail:
      'Haz clic en el termómetro / placa del banco para anotar T_agua (°C) y revisar los diámetros de los 3 tanques y los 6 tubos de salida.',
  },
  {
    id: 'e2_select',
    title: '2. Seleccionar tanque (1–3) y acoplar tubo de salida (1–6)',
    detail:
      'Haz clic sobre el Tanque 1, 2 o 3 para activarlo y selecciona en el portatubos el Tubo 1 a 6 a ensayar. Verifica que el tapón/válvula de descarga esté cerrado.',
  },
  {
    id: 'e3_fill',
    title: '3. Llenar el tanque hasta H₀ = 30 cm',
    detail:
      'Abre la válvula de llenado superior (clic) y acércate a la regleta graduada (0–30 cm). Cierra el llenado al alcanzar o superar ligeramente los 30 cm.',
  },
  {
    id: 'e4_settle',
    title: '4. Enrasar exactamente en 30 cm y aquietar la superficie',
    detail:
      'Si el nivel pasó de 30 cm, purga brevemente por descarga hasta enrasar el menisco en 30.0 cm. Espera ~2–3 s con la llave de llenado cerrada hasta que cesen las ondas.',
  },
  {
    id: 'e5_drain',
    title: '5. Abrir descarga y cronometrar cada intervalo de 5 cm',
    detail:
      'Despliega el cronómetro (T), abre el tapón/válvula de descarga e inicia (Espacio) al instante. Marca Lap en 25, 20, 15, 10, 5 y 0 cm. Usa 5× o 10× en los tubos delgados (T2, T3).',
  },
  {
    id: 'e6_record',
    title: '6. Anotar Δt y t_acum manualmente en la tablilla',
    detail:
      'Transcribe los tiempos parciales Δt (s) y acumulados t_acum (s) en la hoja Datos. Verifica que Δt aumente progresivamente al disminuir H.',
  },
  {
    id: 'e7_compare',
    title: '7. Repetir con otros tubos (diámetro y longitud) y revisar',
    detail:
      'Ensaya al menos un cambio de diámetro (Tubos 1–3) o la serie de longitud a igual diámetro (Tubos 4–6), exporta el CSV y abre el Modo Revisión (Bird–Crosby y Ocón–Tojo).',
  },
];

export type EffluxAuditCode =
  | 'DRAINED_WITH_FILL_OPEN'
  | 'DRAINED_NOT_AT_30CM'
  | 'DRAINED_WHILE_AGITATED'
  | 'STOPWATCH_LATE_START'
  | 'RECORDED_WITHOUT_RUN';

export interface EffluxAuditEvent {
  code: EffluxAuditCode;
  severity: 'warning' | 'error';
  simTimeSec: number;
  tankId: TankId;
  tubeId: TubeId;
  message: string;
}

export interface EffluxRunTruth {
  comboKey: string;
  tankId: TankId;
  tubeId: TubeId;
  startedAtSimSec: number;
  initialLevelM: number;
  fillWasOpenAtStart: boolean;
  agitationAtStart: number;
  stopwatchLagSec: number | null;
  /** True simulated interval durations dt_s for the 6 intervals (30-25 .. 05-00) */
  trueIntervalDtSec: number[];
  /** True simulated cumulative times t_acum_s for the 6 intervals */
  trueCumulativeSec: number[];
  completedIntervals: number;
}
