// Pure SI fluid mechanics solver for Practice 4: Tiempo de escurrimiento (IQO071 - UNMSM)
// Implements:
// - Reference water properties (rho = 998.29 kg/m^3, mu = 0.001003 Pa·s at 20.0 °C)
// - Exact tank-to-tube area ratio A_tanque / A_tubo
// - Bird–Crosby turbulent efflux model (Blasius friction factor f_F = 0.0791 * Re^-1/4, parameter C)
// - Ocón–Tojo turbulent efflux model (Darcy friction factor + entrance loss K_e in Bernoulli integral)
// - Full instantaneous mechanical energy balance V(H) for realistic experimental drainage
// Zero React or Three.js dependencies.

import {
  EFFLUX_INTERVALS,
  EFFLUX_TANKS,
  EFFLUX_TUBES,
  EffluxSimConfig,
  EffluxTubeSpec,
  TankId,
  TubeId,
} from './config';

export const GRAVITY_EFFLUX = 9.81;

/** Water density (kg/m^3): exact 998.29 kg/m^3 at 20.0 °C, smooth physical slope with T */
export function waterDensityEffluxKgM3(tempC: number): number {
  const dt = tempC - 20.0;
  return 998.29 - 0.207 * dt - 0.0046 * dt * dt;
}

/** Water dynamic viscosity (Pa·s = kg/(m·s)): exact 0.001003 at 20.0 °C, Andrade scaling with T */
export function waterViscosityEffluxPaS(tempC: number): number {
  const tK = tempC + 273.15;
  const tRefK = 293.15;
  return 0.001003 * Math.exp(1820 * (1 / tK - 1 / tRefK));
}

export function tubeAreaM2(tubeId: TubeId): number {
  const d = EFFLUX_TUBES[tubeId].diameterM;
  return Math.PI * 0.25 * d * d;
}

export function areaRatioTankToTube(tankId: TankId, tubeId: TubeId): number {
  return EFFLUX_TANKS[tankId].areaM2 / tubeAreaM2(tubeId);
}

/**
 * Bird–Crosby Blasius friction group C (SI units: m^(1/4)·s^(7/4)/m = s^(7/4)/m^(3/4)):
 *   H + z_out = C * V^(7/4)  where  C = (0.3164 / (2*g)) * (L / d) * (nu / d)^(1/4)
 * At 20 °C (rho = 998.29, mu = 0.001003), reproduces UNMSM IQO071 values:
 *   Tube 4 (L = 0.630 m, d = 7.00 mm): C = 0.1589
 *   Tube 5 (L = 0.504 m, d = 7.00 mm): C = 0.1270
 *   Tube 6 (L = 0.321 m, d = 7.00 mm): C = 0.0810
 */
export function birdCrosbyC(tube: EffluxTubeSpec, config: EffluxSimConfig): number {
  const rho = waterDensityEffluxKgM3(config.waterTempC);
  const mu = waterViscosityEffluxPaS(config.waterTempC);
  const nu = mu / rho;
  return (0.3164 / (2 * GRAVITY_EFFLUX)) * (tube.lengthM / tube.diameterM) * Math.pow(nu / tube.diameterM, 0.25);
}

/** Vertical driving-head offset z_out = L + fittingDropM below the 0 cm scale mark (m) */
export function verticalDropOffsetM(tube: EffluxTubeSpec): number {
  return tube.lengthM + tube.fittingDropM;
}

/**
 * Bird–Crosby theoretical efflux time (s) between liquid levels hStartM and hEndM (m):
 *   t_BC = (7/3) * (A_T / A_t) * C^(4/7) * [ (hStart + z_out)^(3/7) - (hEnd + z_out)^(3/7) ]
 */
export function birdCrosbyIntervalTimeSec(
  tankId: TankId,
  tubeId: TubeId,
  hStartM: number,
  hEndM: number,
  config: EffluxSimConfig,
): number {
  const tube = EFFLUX_TUBES[tubeId];
  const ratio = areaRatioTankToTube(tankId, tubeId);
  const cVal = birdCrosbyC(tube, config);
  const zOut = verticalDropOffsetM(tube);
  const h1 = Math.max(0, hStartM) + zOut;
  const h2 = Math.max(0, hEndM) + zOut;
  if (h1 <= h2) return 0;
  return (7 / 3) * ratio * Math.pow(cVal, 4 / 7) * (Math.pow(h1, 3 / 7) - Math.pow(h2, 3 / 7));
}

/**
 * Instantaneous tube exit velocity V(H) (m/s) solving the macroscopic mechanical energy balance:
 *   H + z_out = (1 + K_e) * V^2 / (2g) + C * V^(7/4)
 * (includes kinetic energy exit head, entrance/valve loss K_e, and Blasius wall friction).
 * Always strictly increasing with H.
 */
export function instantaneousExitVelocityMs(
  hM: number,
  tubeId: TubeId,
  config: EffluxSimConfig,
  extraLossScale = 1.0,
): number {
  const tube = EFFLUX_TUBES[tubeId];
  const zOut = verticalDropOffsetM(tube);
  const hTot = Math.max(0.001, hM + zOut);
  const cVal = birdCrosbyC(tube, config) * Math.max(0.7, extraLossScale);
  const kTerm = (1 + tube.entryLossK * Math.max(0.5, extraLossScale)) / (2 * GRAVITY_EFFLUX);

  // Newton-Raphson solver for kTerm * V^2 + cVal * V^(7/4) = hTot
  let v = Math.sqrt(Math.max(0.05, hTot / (kTerm + cVal)));
  for (let i = 0; i < 24; i++) {
    const v075 = Math.pow(v, 0.75);
    const v175 = v * v075;
    const f = kTerm * v * v + cVal * v175 - hTot;
    const df = 2 * kTerm * v + 1.75 * cVal * v075;
    const step = f / Math.max(1e-9, df);
    v = Math.max(0.02, v - step);
    if (Math.abs(step) < 1e-7) break;
  }
  return v;
}

/**
 * Ocón–Tojo theoretical efflux time (s) between hStartM and hEndM (m):
 * Uses mean Darcy friction factor f_bar (Blasius at mean velocity V_bar) + entrance loss K_e = 0.5
 * in the closed-form Bernoulli-Torricelli drainage integral:
 *   t_OT = (A_T / A_t) * sqrt(2 * (1 + K_e + f_bar * L / d) / g) * (sqrt(hStart + z_out) - sqrt(hEnd + z_out))
 */
export function oconTojoIntervalTimeSec(
  tankId: TankId,
  tubeId: TubeId,
  hStartM: number,
  hEndM: number,
  config: EffluxSimConfig,
): number {
  const tube = EFFLUX_TUBES[tubeId];
  const ratio = areaRatioTankToTube(tankId, tubeId);
  const zOut = verticalDropOffsetM(tube);
  const h1 = Math.max(0, hStartM) + zOut;
  const h2 = Math.max(0, hEndM) + zOut;
  if (h1 <= h2) return 0;

  const rho = waterDensityEffluxKgM3(config.waterTempC);
  const mu = waterViscosityEffluxPaS(config.waterTempC);
  const hMid = 0.5 * (hStartM + hEndM);
  const vEst = instantaneousExitVelocityMs(hMid, tubeId, config, 1.0);
  const re = Math.max(2500, (rho * vEst * tube.diameterM) / mu);
  const fDarcy = 0.3164 * Math.pow(re, -0.25);
  const kEntrance = 0.5;
  const totalResist = 1 + kEntrance + fDarcy * (tube.lengthM / tube.diameterM);
  return ratio * Math.sqrt((2 * totalResist) / GRAVITY_EFFLUX) * (Math.sqrt(h1) - Math.sqrt(h2));
}

/** Continuity equation: experimental exit velocity from interval ΔH (m) and measured Δt (s) */
export function continuityVelocityMs(
  tankId: TankId,
  tubeId: TubeId,
  deltaHM: number,
  dtSec: number,
): number {
  if (dtSec <= 1e-6 || deltaHM <= 0) return 0;
  return areaRatioTankToTube(tankId, tubeId) * (deltaHM / dtSec);
}

/** Tube Reynolds number Re = rho * V * d / mu */
export function effluxReynoldsNumber(
  velocityMs: number,
  tubeId: TubeId,
  config: EffluxSimConfig,
): number {
  const rho = waterDensityEffluxKgM3(config.waterTempC);
  const mu = waterViscosityEffluxPaS(config.waterTempC);
  return (rho * Math.max(0, velocityMs) * EFFLUX_TUBES[tubeId].diameterM) / mu;
}

export interface EffluxIntervalReference {
  intervalId: string;
  label: string;
  hStartCm: number;
  hEndCm: number;
  dtExpSec: number;
  tAcumExpSec: number;
  vExpMs: number;
  reynoldsExp: number;
  dtBirdCrosbySec: number;
  tAcumBirdCrosbySec: number;
  dtOconTojoSec: number;
  tAcumOconTojoSec: number;
}

export interface EffluxComboReferenceSummary {
  tankId: TankId;
  tubeId: TubeId;
  areaRatio: number;
  birdCrosbyC: number;
  totalExpSec: number;
  totalBirdCrosbySec: number;
  totalOconTojoSec: number;
  intervals: EffluxIntervalReference[];
}

/** Numerically integrates the exact SI experimental ODE across all 6 intervals of 5 cm */
export function evaluateEffluxReferenceSummary(
  tankId: TankId,
  tubeId: TubeId,
  config: EffluxSimConfig,
  extraLossScale = 1.0,
): EffluxComboReferenceSummary {
  const tube = EFFLUX_TUBES[tubeId];
  const ratio = areaRatioTankToTube(tankId, tubeId);
  const cVal = birdCrosbyC(tube, config);
  const intervals: EffluxIntervalReference[] = [];

  let tAcumExp = 0;
  let tAcumBC = 0;
  let tAcumOT = 0;

  const subSteps = 120;
  for (const iv of EFFLUX_INTERVALS) {
    const dH = iv.deltaHM / subSteps;
    let dtExp = 0;
    for (let i = 0; i < subSteps; i++) {
      const hMid = iv.hStartM - (i + 0.5) * dH;
      const v = instantaneousExitVelocityMs(hMid, tubeId, config, extraLossScale);
      dtExp += (ratio * dH) / v;
    }
    const dtBC = birdCrosbyIntervalTimeSec(tankId, tubeId, iv.hStartM, iv.hEndM, config);
    const dtOT = oconTojoIntervalTimeSec(tankId, tubeId, iv.hStartM, iv.hEndM, config);

    tAcumExp += dtExp;
    tAcumBC += dtBC;
    tAcumOT += dtOT;

    const vExp = continuityVelocityMs(tankId, tubeId, iv.deltaHM, dtExp);
    const reExp = effluxReynoldsNumber(vExp, tubeId, config);

    intervals.push({
      intervalId: iv.id,
      label: iv.label,
      hStartCm: iv.hStartCm,
      hEndCm: iv.hEndCm,
      dtExpSec: dtExp,
      tAcumExpSec: tAcumExp,
      vExpMs: vExp,
      reynoldsExp: reExp,
      dtBirdCrosbySec: dtBC,
      tAcumBirdCrosbySec: tAcumBC,
      dtOconTojoSec: dtOT,
      tAcumOconTojoSec: tAcumOT,
    });
  }

  return {
    tankId,
    tubeId,
    areaRatio: ratio,
    birdCrosbyC: cVal,
    totalExpSec: tAcumExp,
    totalBirdCrosbySec: tAcumBC,
    totalOconTojoSec: tAcumOT,
    intervals,
  };
}
