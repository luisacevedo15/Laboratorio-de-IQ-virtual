// Pure SI Hydraulic Physics Solver (no React or Three.js dependencies)
// Implements Colebrook-White, exact Venturi U-tube Hg manometry,
// minor losses, equivalent lengths, and kinetic head balance across contractions/expansions.

import {
  DI_1_5_INCH,
  DI_2_INCH,
  FEED_TANK_BASE_HEAD_M,
  GRAVITY,
  RHO_HG,
  SEGMENT_SPECS,
  SimConfig,
  VENTURI_CD,
  VENTURI_IRREV_FRACTION,
} from './config';

/** Pure water density (kg/m³) via Kell/Tanaka approximation accurate between 5 °C and 50 °C */
export function waterDensity(tempC: number): number {
  const t = Math.max(4, Math.min(60, tempC));
  return (
    999.842594 +
    6.793952e-2 * t -
    9.095290e-3 * t * t +
    1.001685e-4 * t * t * t -
    1.120083e-6 * t * t * t * t +
    6.536332e-9 * t * t * t * t * t
  );
}

/** Pure water dynamic viscosity μ (Pa·s) via Vogel equation */
export function waterDynamicViscosity(tempC: number): number {
  const t = Math.max(4, Math.min(60, tempC));
  const tk = t + 273.15;
  return 2.414e-5 * Math.pow(10, 247.8 / (tk - 140));
}

/**
 * Darcy-Weisbach friction factor f:
 * - Laminar (Re <= 2300): 64 / Re
 * - Turbulent (Re >= 4000): Colebrook-White solved iteratively to 1e-10
 * - Transition (2300 < Re < 4000): smooth cubic Hermite blend
 */
export function darcyFrictionFactor(re: number, roughnessM: number, diameterM: number): number {
  if (re <= 1e-9) return 0;
  if (re <= 2300) {
    return 64 / re;
  }

  const solveColebrook = (reVal: number): number => {
    const relEps = Math.max(0, roughnessM) / diameterM;
    // Swamee-Jain initial guess
    const term0 = relEps / 3.7 + 5.74 / Math.pow(reVal, 0.9);
    let f = 0.25 / Math.pow(Math.log10(term0), 2);
    for (let iter = 0; iter < 30; iter++) {
      const invSqrtF = -2.0 * Math.log10(relEps / 3.7 + 2.51 / (reVal * Math.sqrt(f)));
      const nextF = 1 / (invSqrtF * invSqrtF);
      if (Math.abs(nextF - f) < 1e-11) {
        return nextF;
      }
      f = nextF;
    }
    return f;
  };

  if (re >= 4000) {
    return solveColebrook(re);
  }

  const fLam = 64 / 2300;
  const fTurb = solveColebrook(4000);
  const u = (re - 2300) / (4000 - 2300);
  const s = u * u * (3 - 2 * u);
  return fLam + (fTurb - fLam) * s;
}

/**
 * Experimental equivalent length:
 * Leq_exp = hf_acc / (Δh/L)_recto = hf_acc * 2 * g * D / (f * v²)
 */
export function equivalentLengthExp(
  hfAccM: number,
  frictionFactor: number,
  diameterM: number,
  velocityMs: number,
): number {
  if (frictionFactor <= 0 || velocityMs <= 1e-9) return 0;
  return (hfAccM * 2 * GRAVITY * diameterM) / (frictionFactor * velocityMs * velocityMs);
}

/** Contraction loss coefficient K_c referenced to downstream (smaller pipe) velocity head */
export function suddenContractionK(dLargeM: number, dSmallM: number): number {
  const areaRatio = (dSmallM * dSmallM) / (dLargeM * dLargeM);
  return 0.42 * (1 - areaRatio);
}

/** Borda-Carnot expansion loss coefficient K_e referenced to upstream (smaller pipe) velocity head */
export function suddenExpansionK(dSmallM: number, dLargeM: number): number {
  const areaRatio = (dSmallM * dSmallM) / (dLargeM * dLargeM);
  return Math.pow(1 - areaRatio, 2);
}

export interface VenturiResult {
  beta: number;
  deltaPPa: number;
  deltaHWaterM: number;
  deltaHHgM: number;
  irreversibleLossM: number;
}

/**
 * Venturi with Hg-under-water U-tube manometer:
 * ΔP = (ρ_Hg - ρ_agua) * g * Δh_Hg
 * Q  = Cd * A_g * sqrt(2 * ΔP / (ρ_agua * (1 - β⁴)))
 */
export function computeVenturi(
  flowRateM3s: number,
  diameterPipeM: number,
  throatDiameterM: number,
  rhoWater: number,
  cd: number = VENTURI_CD,
): VenturiResult {
  const beta = throatDiameterM / diameterPipeM;
  const beta4 = Math.pow(beta, 4);
  if (flowRateM3s <= 1e-12) {
    return {
      beta,
      deltaPPa: 0,
      deltaHWaterM: 0,
      deltaHHgM: 0,
      irreversibleLossM: 0,
    };
  }
  const areaThroat = (Math.PI * throatDiameterM * throatDiameterM) / 4;
  const vThroat = flowRateM3s / areaThroat;
  const deltaPPa = 0.5 * rhoWater * (1 - beta4) * Math.pow(vThroat / cd, 2);
  const deltaHWaterM = deltaPPa / (rhoWater * GRAVITY);
  const deltaHHgM = deltaPPa / ((RHO_HG - rhoWater) * GRAVITY);
  const irreversibleLossM = VENTURI_IRREV_FRACTION * deltaHWaterM;

  return {
    beta,
    deltaPPa,
    deltaHWaterM,
    deltaHHgM,
    irreversibleLossM,
  };
}

export interface SegmentHydraulicResult {
  index: number;
  hfStraightM: number;
  hfAccessoryM: number;
  hfTotalIrrevM: number;
  /** Velocity head change Δ(v²/2g) = v_out²/2g - v_in²/2g */
  deltaVelocityHeadM: number;
  /** Piezometric head drop h_p,in - h_p,out = hfTotalIrrevM + deltaVelocityHeadM */
  deltaPiezometricDropM: number;
  kEffective: number;
  leqExpM: number;
}

export interface NetworkSteadyState {
  flowRateM3s: number;
  rhoWater: number;
  muWater: number;
  v2InchMs: number;
  v15InchMs: number;
  re2Inch: number;
  re15Inch: number;
  f2Inch: number;
  f15Inch: number;
  venturi: VenturiResult;
  segments: SegmentHydraulicResult[];
  /** Total irreversible head loss from tank entry through P12 (m of water) */
  totalNetworkLossM: number;
  /** Piezometric readings P1..P12 (m) including Q0 offsets and elevated tank drift */
  piezosM: number[];
  /** Pure piezometric drop relative to Q0 (negative means lower than Q0) for profile chart (m) */
  piezoDeltaFromQ0M: number[];
}

export function computeSteadyNetwork(
  flowRateM3s: number,
  feedTankLevelM: number,
  config: SimConfig,
  effectiveRoughnessM: number,
): NetworkSteadyState {
  const q = Math.max(0, flowRateM3s);
  const rho = waterDensity(config.waterTempC);
  const mu = waterDynamicViscosity(config.waterTempC);

  const area2 = (Math.PI * DI_2_INCH * DI_2_INCH) / 4;
  const area15 = (Math.PI * DI_1_5_INCH * DI_1_5_INCH) / 4;

  const v2 = q / area2;
  const v15 = q / area15;

  const hv2 = (v2 * v2) / (2 * GRAVITY);
  const hv15 = (v15 * v15) / (2 * GRAVITY);

  const re2 = (rho * v2 * DI_2_INCH) / mu;
  const re15 = (rho * v15 * DI_1_5_INCH) / mu;

  const f2 = darcyFrictionFactor(re2, effectiveRoughnessM, DI_2_INCH);
  const f15 = darcyFrictionFactor(re15, effectiveRoughnessM, DI_1_5_INCH);

  const venturi = computeVenturi(q, DI_2_INCH, config.venturiThroatM, rho);

  // Entry loss from elevated tank + short inlet pipe to P1 (K_entry = 0.5 + elbow 0.4 + 0.8m pipe)
  const entryStraightM = f2 * (0.8 / DI_2_INCH) * hv2;
  const entryMinorM = 0.9 * hv2;
  const tankDriftM = feedTankLevelM - config.targetLevelM;

  // At P1: hydrostatic change from tank level drift, minus inlet irreversible losses and velocity head
  const p1DeltaFromQ0 = tankDriftM - (entryStraightM + entryMinorM + hv2);

  const segments: SegmentHydraulicResult[] = [];
  const piezoDeltaFromQ0M: number[] = [p1DeltaFromQ0];
  let cumulativeNetworkLossM = entryStraightM + entryMinorM;

  for (let i = 0; i < SEGMENT_SPECS.length; i++) {
    const spec = SEGMENT_SPECS[i];
    const totalLen = Math.max(0.05, config.segmentLengthsM[i] ?? 1.5);
    const straightLen = Math.max(0, totalLen - spec.lengthAccM);

    let hfStraightM = 0;
    let hfAccessoryM = 0;
    let deltaVelocityHeadM = 0;
    let kEffective = spec.kLoss;
    let refD = spec.diameterInM;
    let refF = spec.diameterInM === DI_1_5_INCH ? f15 : f2;
    let refV = spec.diameterInM === DI_1_5_INCH ? v15 : v2;

    if (spec.kind === 'straight' || spec.kind === 'fitting') {
      const is15 = spec.diameterInM === DI_1_5_INCH;
      const f = is15 ? f15 : f2;
      const d = is15 ? DI_1_5_INCH : DI_2_INCH;
      const hv = is15 ? hv15 : hv2;
      hfStraightM = f * (straightLen / d) * hv;
      hfAccessoryM = spec.kLoss * hv;
      deltaVelocityHeadM = 0;
    } else if (spec.kind === 'venturi') {
      hfStraightM = f2 * (straightLen / DI_2_INCH) * hv2;
      hfAccessoryM = venturi.irreversibleLossM;
      kEffective = hv2 > 1e-12 ? hfAccessoryM / hv2 : 0;
      deltaVelocityHeadM = 0;
    } else if (spec.kind === 'contraction') {
      // Half of straight length in 2", half in 1½"
      const halfL = straightLen * 0.5;
      hfStraightM =
        f2 * (halfL / DI_2_INCH) * hv2 +
        f15 * (halfL / DI_1_5_INCH) * hv15;
      kEffective = suddenContractionK(DI_2_INCH, DI_1_5_INCH);
      hfAccessoryM = kEffective * hv15;
      // Explicit velocity head increase (v_1.5² - v_2²) / 2g reduces piezometric head
      deltaVelocityHeadM = hv15 - hv2;
      refD = DI_1_5_INCH;
      refF = f15;
      refV = v15;
    } else if (spec.kind === 'expansion') {
      // Half of straight length in 1½", half in 2"
      const halfL = straightLen * 0.5;
      hfStraightM =
        f15 * (halfL / DI_1_5_INCH) * hv15 +
        f2 * (halfL / DI_2_INCH) * hv2;
      kEffective = suddenExpansionK(DI_1_5_INCH, DI_2_INCH);
      hfAccessoryM = kEffective * hv15;
      // Explicit velocity head recovery (v_2² - v_1.5²) / 2g is negative -> raises piezometric head!
      deltaVelocityHeadM = hv2 - hv15;
      refD = DI_1_5_INCH;
      refF = f15;
      refV = v15;
    }

    const hfTotalIrrevM = hfStraightM + hfAccessoryM;
    const deltaPiezometricDropM = hfTotalIrrevM + deltaVelocityHeadM;
    const leqExpM = equivalentLengthExp(hfAccessoryM, refF, refD, refV);

    segments.push({
      index: i,
      hfStraightM,
      hfAccessoryM,
      hfTotalIrrevM,
      deltaVelocityHeadM,
      deltaPiezometricDropM,
      kEffective,
      leqExpM,
    });

    cumulativeNetworkLossM += hfTotalIrrevM;
    piezoDeltaFromQ0M.push(piezoDeltaFromQ0M[i] - deltaPiezometricDropM);
  }

  // Exit pipe segment after P12 (0.6 m + discharge nozzle velocity head)
  const exitLossM = f2 * (0.6 / DI_2_INCH) * hv2 + hv2;
  const totalNetworkLossM = cumulativeNetworkLossM + exitLossM;

  const piezosM = config.q0HeightsM.map((q0, idx) => q0 + piezoDeltaFromQ0M[idx]);

  return {
    flowRateM3s: q,
    rhoWater: rho,
    muWater: mu,
    v2InchMs: v2,
    v15InchMs: v15,
    re2Inch: re2,
    re15Inch: re15,
    f2Inch: f2,
    f15Inch: f15,
    venturi,
    segments,
    totalNetworkLossM,
    piezosM,
    piezoDeltaFromQ0M,
  };
}

/**
 * Calibrated discharge valve minor loss K_valve(openFraction):
 * Maps valve opening [0..1] smoothly so that with target level 0.86–1.00 m:
 * - open = 0    -> Q = 0
 * - open ~ 0.15 -> Q ~ 0.25 L/s, Δh_Hg ~ 0.5 cmHg
 * - open ~ 0.40 -> Q ~ 0.56 L/s, Δh_Hg ~ 2.2 cmHg
 * - open ~ 0.65 -> Q ~ 0.88 L/s, Δh_Hg ~ 5.5 cmHg
 * - open = 1.00 -> Q ~ 1.32 L/s, Δh_Hg ~ 12.6–13.8 cmHg
 */
export function dischargeValveK(openFraction: number): number {
  const x = Math.max(0, Math.min(1, openFraction));
  if (x <= 0.002) return Number.POSITIVE_INFINITY;
  // Calibrated equal-percentage curve so Q1–Q5 (Δh_Hg ≈ 2–13.5 cmHg) spread smoothly across 35%–100% opening
  const kMin = 82.0;
  const kRange = 390.0;
  return kMin + kRange * Math.pow((1 - x) / Math.max(0.035, x), 1.9);
}

/**
 * Solves steady-state flow rate Q (m³/s) for a given discharge valve opening and elevated tank level.
 */
export function solveFlowRateForValve(
  dischargeValveOpen: number,
  feedTankLevelM: number,
  config: SimConfig,
  effectiveRoughnessM: number,
): number {
  const open = Math.max(0, Math.min(1, dischargeValveOpen));
  if (open <= 0.002 || feedTankLevelM <= 0.02) return 0;

  const availableHeadM = FEED_TANK_BASE_HEAD_M + feedTankLevelM;
  const kValve = dischargeValveK(open);
  const area2 = (Math.PI * DI_2_INCH * DI_2_INCH) / 4;

  const residual = (q: number): number => {
    const net = computeSteadyNetwork(q, feedTankLevelM, config, effectiveRoughnessM);
    const v2 = q / area2;
    const hv2 = (v2 * v2) / (2 * GRAVITY);
    const totalLoss = net.totalNetworkLossM + kValve * hv2;
    return totalLoss - availableHeadM;
  };

  let lo = 0;
  let hi = 0.003; // 3.0 L/s upper bracket
  for (let i = 0; i < 45; i++) {
    const mid = 0.5 * (lo + hi);
    if (residual(mid) < 0) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return 0.5 * (lo + hi);
}
