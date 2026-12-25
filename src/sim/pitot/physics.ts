// Pure SI hydraulic/aerodynamic physics solver for Practice 3 (Pitot tube in circular PVC air duct)
// Zero React or Three.js dependencies. All internal calculations strictly in SI units (m, s, kg, Pa, m³/s).

import { GRAVITY } from '../config';
import { waterDensity } from '../physics';
import {
  INCH_TO_M,
  M_TO_INCH,
  PITOT_FREQUENCY_PROFILES,
  PITOT_POSITIVE_RADII_CM,
  PitotFreqHz,
  PitotSimConfig,
} from './config';

const R_AIR_SPECIFIC = 287.058; // J / (kg·K) for dry air

/** Atmospheric pressure mmHg -> Pa */
export function mmHgToPa(mmHg: number): number {
  return Math.max(400, mmHg) * 133.322387415;
}

/** Ideal-gas dry air density ρ_air (kg/m³) from temperature (°C) and pressure (mmHg) */
export function airDensityKgM3(tempC: number, pAtmMmHg: number): number {
  const tK = Math.max(250, tempC + 273.15);
  return mmHgToPa(pAtmMmHg) / (R_AIR_SPECIFIC * tK);
}

/** Sutherland dynamic viscosity of air μ_air (Pa·s) */
export function airDynamicViscosityPaS(tempC: number): number {
  const tK = Math.max(250, tempC + 273.15);
  const mu0 = 1.716e-5;
  const t0 = 273.15;
  const s = 110.4;
  return mu0 * Math.pow(tK / t0, 1.5) * ((t0 + s) / (tK + s));
}

/** Manometer liquid density ρ_man (kg/m³) */
export function manometerLiquidDensityKgM3(config: PitotSimConfig): number {
  return waterDensity(config.airTempC) * config.manometerFluidSG;
}

/** Convert local air velocity v (m/s) to Pitot dynamic pressure ΔP (Pa) and manometer head Δh (m & in) */
export function velocityToPitotDeltaH(
  velocityMs: number,
  config: PitotSimConfig,
  misalignmentDeg = 0,
): { deltaPPa: number; deltaHM: number; deltaHIn: number } {
  const v = Math.max(0, velocityMs);
  const rhoAir = airDensityKgM3(config.airTempC, config.pAtmMmHg);
  const rhoMan = manometerLiquidDensityKgM3(config);
  // Yaw misalignment reduces sensed stagnation pressure ~ cos²(theta)
  const cosYaw = Math.cos((misalignmentDeg * Math.PI) / 180);
  const yawFactor = Math.max(0.15, cosYaw * cosYaw);
  const cp = Math.max(0.5, config.pitotCoeff);
  const deltaPPa = (0.5 * rhoAir * v * v * yawFactor) / (cp * cp);
  const deltaHM = deltaPPa / (rhoMan * GRAVITY);
  return {
    deltaPPa,
    deltaHM,
    deltaHIn: deltaHM * M_TO_INCH,
  };
}

/** Invert Pitot differential manometer reading Δh (m) back to local air velocity v (m/s) */
export function pitotDeltaHMToVelocity(deltaHM: number, config: PitotSimConfig): number {
  if (deltaHM <= 0) return 0;
  const rhoAir = airDensityKgM3(config.airTempC, config.pAtmMmHg);
  const rhoMan = manometerLiquidDensityKgM3(config);
  const deltaPPa = rhoMan * GRAVITY * deltaHM;
  return config.pitotCoeff * Math.sqrt((2 * deltaPPa) / rhoAir);
}

/** Invert Pitot differential manometer reading Δh (in) to local air velocity v (m/s) */
export function pitotDeltaHInToVelocity(deltaHIn: number, config: PitotSimConfig): number {
  return pitotDeltaHMToVelocity(deltaHIn * INCH_TO_M, config);
}

/**
 * Evaluates true steady-state local air velocity v(r) at radial coordinate `radiusCm` (-4.2..+4.2 cm)
 * for an active VFD frequency (8, 15, 25, or 38 Hz) and smooth blower speed fraction (0..1).
 * Symmetric profile: maximum at centerline r = 0, strictly decreasing toward pipe wall |r| = R.
 */
export function evaluatePitotVelocityProfileMs(
  freqHz: PitotFreqHz,
  radiusCm: number,
  config: PitotSimConfig,
  speedFraction = 1.0,
): number {
  const spd = Math.max(0, Math.min(1.2, speedFraction));
  if (spd <= 1e-6) return 0;

  const profile = PITOT_FREQUENCY_PROFILES[freqHz];
  const rPipeCm = (config.ductDiameterM * 100) / 2;
  const rNorm = Math.min(1.0, Math.abs(radiusCm) / Math.max(0.5, rPipeCm));

  // Smooth symmetric turbulent core + boundary layer profile:
  // v(r) = v_max * [1 - alpha * (|r|/R)^p]
  const shapeFactor = Math.max(0.05, 1 - profile.wallDropAlpha * Math.pow(rNorm, profile.profileExponent));

  // Slight air-density compensation if ambient temperature/pressure deviates from nominal 22°C / 760 mmHg
  const rhoNom = airDensityKgM3(22.0, 760);
  const rhoCur = airDensityKgM3(config.airTempC, config.pAtmMmHg);
  const densityCorr = Math.sqrt(rhoNom / Math.max(0.5, rhoCur));

  return profile.vMaxMs * shapeFactor * spd * densityCorr;
}

export interface ConcentricRingSlice {
  rInnerCm: number;
  rOuterCm: number;
  areaM2: number;
  vInnerMs: number;
  vOuterMs: number;
  vRingMeanMs: number;
  qRingM3s: number;
}

export interface ConcentricRingIntegration {
  rings: ConcentricRingSlice[];
  totalAreaM2: number;
  totalFlowM3s: number;
  vPromMs: number;
  vMaxMs: number;
  ratioVPromOverVMax: number;
  reynoldsMean: number;
  reynoldsMax: number;
}

/**
 * Integrates volumetric airflow Q = Σ(v_i · A_i) via the course's Concentric Rings Method
 * given a symmetric velocity lookup `vAtRadiusCm(rCm)` across positive radii 0 -> R.
 */
export function integrateConcentricRings(
  vAtRadiusCm: (rCm: number) => number,
  config: PitotSimConfig,
  radiiCm: readonly number[] = PITOT_POSITIVE_RADII_CM,
): ConcentricRingIntegration {
  const sorted = [...radiiCm].sort((a, b) => a - b);
  const rings: ConcentricRingSlice[] = [];
  let totalAreaM2 = 0;
  let totalFlowM3s = 0;

  for (let i = 1; i < sorted.length; i++) {
    const rInnerCm = sorted[i - 1];
    const rOuterCm = sorted[i];
    const rInM = rInnerCm / 100;
    const rOutM = rOuterCm / 100;
    const areaM2 = Math.PI * (rOutM * rOutM - rInM * rInM);
    const vInnerMs = Math.max(0, vAtRadiusCm(rInnerCm));
    const vOuterMs = Math.max(0, vAtRadiusCm(rOuterCm));
    const vRingMeanMs = 0.5 * (vInnerMs + vOuterMs);
    const qRingM3s = vRingMeanMs * areaM2;

    rings.push({
      rInnerCm,
      rOuterCm,
      areaM2,
      vInnerMs,
      vOuterMs,
      vRingMeanMs,
      qRingM3s,
    });
    totalAreaM2 += areaM2;
    totalFlowM3s += qRingM3s;
  }

  const rPipeM = config.ductDiameterM / 2;
  const pipeAreaM2 = Math.PI * rPipeM * rPipeM;
  const vPromMs = pipeAreaM2 > 0 ? totalFlowM3s / pipeAreaM2 : 0;
  const vMaxMs = Math.max(0, vAtRadiusCm(0));
  const ratioVPromOverVMax = vMaxMs > 1e-6 ? vPromMs / vMaxMs : 0;

  const rhoAir = airDensityKgM3(config.airTempC, config.pAtmMmHg);
  const muAir = airDynamicViscosityPaS(config.airTempC);
  const reynoldsMean = (rhoAir * vPromMs * config.ductDiameterM) / muAir;
  const reynoldsMax = (rhoAir * vMaxMs * config.ductDiameterM) / muAir;

  return {
    rings,
    totalAreaM2: pipeAreaM2,
    totalFlowM3s,
    vPromMs,
    vMaxMs,
    ratioVPromOverVMax,
    reynoldsMean,
    reynoldsMax,
  };
}

/**
 * Computes the complete theoretical reference summary for a given frequency (8, 15, 25, or 38 Hz).
 */
export function evaluateReferenceFrequencySummary(
  freqHz: PitotFreqHz,
  config: PitotSimConfig,
): {
  freqHz: PitotFreqHz;
  vMaxMs: number;
  deltaHMaxIn: number;
  deltaHWallIn: number;
  integration: ConcentricRingIntegration;
} {
  const vMaxMs = evaluatePitotVelocityProfileMs(freqHz, 0, config, 1);
  const vWallMs = evaluatePitotVelocityProfileMs(freqHz, 4.2, config, 1);
  const deltaHMaxIn = velocityToPitotDeltaH(vMaxMs, config).deltaHIn;
  const deltaHWallIn = velocityToPitotDeltaH(vWallMs, config).deltaHIn;
  const integration = integrateConcentricRings(
    (rCm) => evaluatePitotVelocityProfileMs(freqHz, rCm, config, 1),
    config,
  );
  return { freqHz, vMaxMs, deltaHMaxIn, deltaHWallIn, integration };
}

/**
 * Empirical Prandtl/Nikuradse graphical correlation v_prom / v_max = f(Re_max)
 * for smooth circular PVC pipes (turbulent regime Re_max > 4000).
 */
export function graphicalMethodVelocityRatio(reMax: number): number {
  if (reMax <= 2300) return 0.5;
  if (reMax < 4000) {
    const t = (reMax - 2300) / 1700;
    return 0.5 + t * 0.24;
  }
  // Smooth empirical fit to McCabe-Smith / Nikuradse chart (v_avg / v_max vs Re_max)
  const logRe = Math.log10(Math.max(4000, reMax));
  return Math.max(0.72, Math.min(0.88, 0.72 + 0.088 * (logRe - 3.6)));
}
