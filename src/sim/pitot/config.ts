// Pure TypeScript SI configuration, notebook schema, and procedural guide for Practice 3
// Medidores de flujo: Tubo de Pitot en flujo de aire por tubería de PVC (IQO071 - UNMSM)
// Zero React or Three.js dependencies.

import { HelpLevel } from '../config';

export type PitotSimState = 'idle' | 'zero_check' | 'running' | 'review';

export type PitotFreqHz = 8 | 15 | 25 | 38;

export const PITOT_FREQUENCIES_HZ: readonly PitotFreqHz[] = [8, 15, 25, 38] as const;

/** Exact 15 symmetric radial traverse stations (cm) from -4.2 to +4.2 cm */
export const PITOT_RADII_CM: readonly number[] = [
  -4.2, -3.9, -3.5, -3.1, -2.6, -2.0, -1.2, 0.0, 1.2, 2.0, 2.6, 3.1, 3.5, 3.9, 4.2,
] as const;

/** Positive half-radii (cm) used for concentric-ring area integration */
export const PITOT_POSITIVE_RADII_CM: readonly number[] = [
  0.0, 1.2, 2.0, 2.6, 3.1, 3.5, 3.9, 4.2,
] as const;

export const INCH_TO_M = 0.0254;
export const M_TO_INCH = 1 / INCH_TO_M;

export interface PitotFrequencyProfile {
  freqHz: PitotFreqHz;
  /** Reference centerline maximum velocity v_max(r = 0) in m/s */
  vMaxMs: number;
  /** Wall-edge velocity drop fraction alpha = 1 - v(|r|=R)/v_max */
  wallDropAlpha: number;
  /** Turbulent profile exponent p in v(r) = v_max * (1 - alpha * (|r|/R)^p) */
  profileExponent: number;
  /** Target mean velocity reference (m/s) for audit verification */
  refVPromMs: number;
  /** Target volumetric flow rate reference (m³/s) for audit verification */
  refFlowM3s: number;
}

/**
 * Calibrated velocity profile parameters for the 4 UNMSM IQO071 VFD frequencies.
 * Duct inner diameter D = 0.0840 m (R = 4.20 cm, A = 0.0055418 m²).
 * Each profile reproduces v_max(r=0), v_prom, Q, and Δh(r=0 -> ±4.2 cm) cleanly under concentric-ring integration.
 */
export const PITOT_FREQUENCY_PROFILES: Record<PitotFreqHz, PitotFrequencyProfile> = {
  8: {
    freqHz: 8,
    vMaxMs: 7.75,
    wallDropAlpha: 0.495,
    profileExponent: 1.32,
    refVPromMs: 5.54,
    refFlowM3s: 0.0309,
  },
  15: {
    freqHz: 15,
    vMaxMs: 15.65,
    wallDropAlpha: 0.345,
    profileExponent: 2.02,
    refVPromMs: 12.97,
    refFlowM3s: 0.0717,
  },
  25: {
    freqHz: 25,
    vMaxMs: 27.41,
    wallDropAlpha: 0.3178,
    profileExponent: 2.24,
    refVPromMs: 23.30,
    refFlowM3s: 0.1292,
  },
  38: {
    freqHz: 38,
    vMaxMs: 42.68,
    wallDropAlpha: 0.296,
    profileExponent: 2.36,
    refVPromMs: 36.89,
    refFlowM3s: 0.2044,
  },
};

export interface PitotSimConfig {
  helpLevel: HelpLevel;
  /** Ambient air temperature inside lab (°C) */
  airTempC: number;
  /** Atmospheric pressure (mmHg) */
  pAtmMmHg: number;
  /** PVC duct inner diameter D (m): 0.084 m -> R = 4.2 cm */
  ductDiameterM: number;
  /** Manometer fluid specific gravity relative to water (0.827 Dwyer red oil -> 2.17 in at 27.41 m/s; or 1.000 water) */
  manometerFluidSG: number;
  /** Pitot tube calibration coefficient Cp (default 0.998) */
  pitotCoeff: number;
  /** Random seed for reproducible replicate noise and initial zero offset */
  seed: number;
}

export function createDefaultPitotConfig(): PitotSimConfig {
  return {
    helpLevel: 'guided',
    airTempC: 23.5,
    pAtmMmHg: 760,
    ductDiameterM: 0.084, // 8.40 cm ID (R = 4.20 cm, A = 0.005542 m²)
    manometerFluidSG: 0.827, // Standard Dwyer red gauge oil -> Δh = 2.17 in at v_max = 27.41 m/s (25 Hz)
    pitotCoeff: 0.998,
    seed: 202603,
  };
}

export interface PitotNotebookRow {
  id: string;
  frecuenciaHz: PitotFreqHz;
  radioCm: number;
  serie1In: string;
  serie2In: string;
  serie3In: string;
  observaciones: string;
}

export interface PitotNotebookData {
  airTempC: string;
  pAtmMmHg: string;
  zeroVerifiedNote: string;
  rows: PitotNotebookRow[];
  checkedSteps: Record<string, boolean>;
}

export function makePitotRowId(freqHz: PitotFreqHz, radioCm: number): string {
  const rTag = radioCm === 0 ? '0.0' : radioCm.toFixed(1);
  return `f${freqHz}_r${rTag}`;
}

export function createDefaultPitotNotebook(): PitotNotebookData {
  const rows: PitotNotebookRow[] = [];
  for (const freqHz of PITOT_FREQUENCIES_HZ) {
    for (const radioCm of PITOT_RADII_CM) {
      rows.push({
        id: makePitotRowId(freqHz, radioCm),
        frecuenciaHz: freqHz,
        radioCm,
        serie1In: '',
        serie2In: '',
        serie3In: '',
        observaciones: '',
      });
    }
  }
  return {
    airTempC: '',
    pAtmMmHg: '',
    zeroVerifiedNote: '',
    rows,
    checkedSteps: {},
  };
}

export interface PitotRecordedPointTruth {
  rowId: string;
  capturedAtSimSec: number;
  freqHz: PitotFreqHz;
  blowerOn: boolean;
  probeRadiusCm: number;
  probeAligned: boolean;
  zeroChecked: boolean;
  zeroOffsetIn: number;
  stabilized: boolean;
  trueDeltaHIn: number;
  displayedDeltaHIn: number;
  trueVelocityMs: number;
}

export type PitotAuditCode =
  | 'STARTED_WITHOUT_ZERO'
  | 'STARTED_MISALIGNED_PROBE'
  | 'UNSTABILIZED_READING'
  | 'RECORDED_WITH_BLOWER_OFF'
  | 'RECORDED_WRONG_FREQUENCY'
  | 'RECORDED_WRONG_RADIUS';

export interface PitotAuditEvent {
  code: PitotAuditCode;
  simTimeSec: number;
  severity: 'error' | 'warning';
  message: string;
}

export interface PitotGuideStep {
  id: string;
  title: string;
  detail: string;
}

export const PITOT_GUIDE_STEPS: PitotGuideStep[] = [
  {
    id: 'p3_env',
    title: '1. Leer temperatura ambiente y presión atmosférica',
    detail: 'Consulta el termómetro y barómetro del tablero y anota T_aire (°C) y P_atm (mmHg) en la hoja de datos.',
  },
  {
    id: 'p3_align',
    title: '2. Verificar alineación del tubo de Pitot (soplador apagado)',
    detail: 'Comprueba que la boquilla del tubo de Pitot apunte exactamente en contra del flujo de aire (0°) antes de arrancar.',
  },
  {
    id: 'p3_zero',
    title: '3. Ajustar el cero del manómetro diferencial a 0 Hz',
    detail: 'Con el soplador apagado (0 Hz), acciona el tornillo de cero del manómetro hasta nivelar la columna en 0.00 in.',
  },
  {
    id: 'p3_f8',
    title: '4. Barrido diametral a 8 Hz (3 series por radio)',
    detail: 'Enciende el soplador, fija 8 Hz, espera la estabilización del menisco y recorre de -4.2 a +4.2 cm registrando Serie 1, 2 y 3 (incluye r = 0 cm).',
  },
  {
    id: 'p3_f15',
    title: '5. Barrido diametral a 15 Hz (3 series por radio)',
    detail: 'Sube el variador a 15 Hz, espera estabilización y repite las 3 series en los radios clave y en el centro r = 0 cm.',
  },
  {
    id: 'p3_f25',
    title: '6. Barrido diametral a 25 Hz (3 series por radio)',
    detail: 'Fija 25 Hz y registra el perfil completo (-4.2 a +4.2 cm); verifica que el máximo Δh ocurra en r = 0 cm.',
  },
  {
    id: 'p3_f38',
    title: '7. Barrido diametral a 38 Hz y cierre de práctica',
    detail: 'Fija 38 Hz, completa las 3 series (incluyendo r = 0 cm), apaga el soplador y exporta el CSV o pasa a Revisión.',
  },
];
