// Pure SI Hydraulic Physics Solver for Practice 2: Centrifugal Pumps in Series & Parallel
// Zero React or Three.js dependencies.
// Reuses Colebrook-White (darcyFrictionFactor), waterDensity, waterDynamicViscosity, and Borda-Carnot suddenExpansionK.

import { GRAVITY } from '../config';
import {
  darcyFrictionFactor,
  suddenExpansionK,
  waterDensity,
  waterDynamicViscosity,
} from '../physics';
import { PumpSimConfig, PumpUnitSpec, PumpValveId } from './config';

/** Pure water saturation vapor pressure P_v(T) in Pa (Buck/Antoine correlation, accurate 5–60 °C) */
export function waterVaporPressurePa(tempC: number): number {
  const t = Math.max(4, Math.min(60, tempC));
  // Buck equation (kPa -> Pa)
  return 611.21 * Math.exp((18.678 - t / 234.5) * (t / (257.14 + t)));
}

/** Atmospheric pressure conversion mmHg -> Pa */
export function mmHgToPa(mmHg: number): number {
  return mmHg * 133.322368;
}

/** Evaluate single centrifugal pump head H(Q) in meters */
export function singlePumpHeadM(pump: PumpUnitSpec, qM3s: number): number {
  const q = Math.max(0, qM3s);
  return Math.max(0, pump.h0M - pump.a1 * q - pump.a2 * q * q);
}

/** Evaluate single centrifugal pump brake power BHP(Q) in kW */
export function singlePumpBhpKw(pump: PumpUnitSpec, qM3s: number): number {
  const q = Math.max(0, qM3s);
  return Math.max(0.15, pump.bhp0Kw + pump.bhp1 * q + pump.bhp2 * q * q);
}

/** Evaluate single centrifugal pump required NPSH_r(Q) in meters */
export function singlePumpNpshReqM(pump: PumpUnitSpec, qM3s: number): number {
  const q = Math.max(0, qM3s);
  return pump.npsh0M + pump.npsh2 * q * q;
}

/**
 * Invert singlePumpHeadM(pump, Q) = H for Q >= 0 using exact quadratic formula.
 * Returns 0 if H >= pump.h0M.
 */
export function invertSinglePumpQ(pump: PumpUnitSpec, headM: number): number {
  if (headM >= pump.h0M) return 0;
  const h = Math.max(0, headM);
  // a2 * Q^2 + a1 * Q + (h - h0) = 0
  const disc = pump.a1 * pump.a1 - 4 * pump.a2 * (h - pump.h0M);
  if (disc <= 0) return 0;
  return Math.max(0, (-pump.a1 + Math.sqrt(disc)) / (2 * pump.a2));
}

/** Equal-percentage throttle valve minor loss K_throttle(openFraction) */
export function pumpThrottleValveK(openFraction: number): number {
  const x = Math.max(0, Math.min(1, openFraction));
  if (x <= 0.015) return Number.POSITIVE_INFINITY;
  // Calibrated so open = 0.20..1.00 sweeps smoothly across both series and parallel H-Q curves
  const kMin = 2.4;
  const kRange = 62.0;
  return kMin + kRange * Math.pow((1 - x) / Math.max(0.04, x), 1.95);
}

/** Suction valve additional K if partially closed */
export function suctionValveK(openFraction: number): number {
  const x = Math.max(0, Math.min(1, openFraction));
  if (x <= 0.02) return Number.POSITIVE_INFINITY;
  if (x >= 0.95) return 0.18;
  return 0.18 + 26.0 * Math.pow((1 - x) / x, 1.8);
}

export type ValveTopologyMode =
  | 'serie'
  | 'paralelo'
  | 'solo_b1'
  | 'solo_b2'
  | 'invalida'
  | 'cerrada';

export interface ValveTopologyDiagnosis {
  mode: ValveTopologyMode;
  validForRunning: boolean;
  reason: string;
}

/**
 * Classifies the physical manifold valve combination into an unambiguous operating mode.
 * - SERIE: V_SUC1 open, V_SERIE open, V_SUC2 closed, V_PAR1 closed
 * - PARALELO: V_SUC1 open, V_SUC2 open, V_PAR1 open, V_SERIE closed
 * - SOLO_B1: V_SUC1 open, V_PAR1 open, V_SERIE closed (when only B1 is on)
 * - SOLO_B2: V_SUC2 open, V_SERIE closed (when only B2 is on)
 */
export function classifyValveTopology(
  valves: Record<PumpValveId, number>,
  pump1On: boolean,
  pump2On: boolean,
): ValveTopologyDiagnosis {
  const suc1 = valves.V_SUC1 > 0.04;
  const suc2 = valves.V_SUC2 > 0.04;
  const serie = valves.V_SERIE > 0.35;
  const par1 = valves.V_PAR1 > 0.35;

  if (!pump1On && !pump2On) {
    if (suc1 && serie && !suc2 && !par1) {
      return { mode: 'serie', validForRunning: true, reason: 'Válvulas alineadas en configuración SERIE.' };
    }
    if (suc1 && suc2 && par1 && !serie) {
      return { mode: 'paralelo', validForRunning: true, reason: 'Válvulas alineadas en configuración PARALELO.' };
    }
    return { mode: 'cerrada', validForRunning: false, reason: 'Bombas detenidas.' };
  }

  // Conflict: both series interstage and parallel bypass open creates internal recirculation loop
  if (serie && par1) {
    return {
      mode: 'invalida',
      validForRunning: false,
      reason: 'Conflicto de colector: V_SERIE y V_PAR1 abiertas simultáneamente (recirculación interna).',
    };
  }

  if (pump1On && pump2On) {
    if (suc1 && serie && !suc2 && !par1) {
      return { mode: 'serie', validForRunning: true, reason: 'Operación en SERIE (B1 → B2).' };
    }
    if (suc1 && suc2 && par1 && !serie) {
      return { mode: 'paralelo', validForRunning: true, reason: 'Operación en PARALELO (B1 || B2).' };
    }
    if (serie && suc2) {
      return {
        mode: 'invalida',
        validForRunning: false,
        reason: 'En SERIE debe cerrarse V_SUC2 para evitar cortocircuito hacia el tanque de succión.',
      };
    }
    return {
      mode: 'invalida',
      validForRunning: false,
      reason: 'Configuración de válvulas inválida para operar ambas bombas.',
    };
  }

  if (pump1On && !pump2On) {
    if (suc1 && par1 && !serie) {
      return { mode: 'solo_b1', validForRunning: true, reason: 'Operación individual Bomba 1.' };
    }
    return {
      mode: 'invalida',
      validForRunning: false,
      reason: 'Para operar solo B1 abre V_SUC1 y V_PAR1 y cierra V_SERIE.',
    };
  }

  // !pump1On && pump2On
  if (suc2 && !serie) {
    return { mode: 'solo_b2', validForRunning: true, reason: 'Operación individual Bomba 2.' };
  }
  return {
    mode: 'invalida',
    validForRunning: false,
    reason: 'Para operar solo B2 abre V_SUC2 y cierra V_SERIE.',
  };
}

export interface SystemLossBreakdown {
  rhoWater: number;
  muWater: number;
  vSuctionMs: number;
  vDischargeMs: number;
  vExpansionMs: number;
  reSuction: number;
  reDischarge: number;
  fSuction: number;
  fDischarge: number;
  hfSuctionMajorM: number;
  hfSuctionMinorM: number;
  hfDischargeMajorM: number;
  hfDischargeMinorM: number;
  hfExpansionM: number;
  hfThrottleM: number;
  staticElevationM: number;
  totalSystemHeadM: number;
}

/**
 * Evaluates the system head curve H_sys(Q) = Δz_static + hf_suction + hf_discharge + hf_expansion + hf_throttle + v_out²/2g
 */
export function evaluateSystemCurve(
  qM3s: number,
  valves: Record<PumpValveId, number>,
  config: PumpSimConfig,
  topologyMode: ValveTopologyMode,
): SystemLossBreakdown {
  const q = Math.max(0, qM3s);
  const rho = waterDensity(config.waterTempC);
  const mu = waterDynamicViscosity(config.waterTempC);

  const dSuc = config.suctionDiameterM;
  const dDesc = config.dischargeDiameterM;
  const dExp = config.expansionDiameterM;

  const aSuc = (Math.PI * dSuc * dSuc) / 4;
  const aDesc = (Math.PI * dDesc * dDesc) / 4;
  const aExp = (Math.PI * dExp * dExp) / 4;

  const vSuc = q / aSuc;
  const vDesc = q / aDesc;
  const vExp = q / aExp;

  const hvSuc = (vSuc * vSuc) / (2 * GRAVITY);
  const hvDesc = (vDesc * vDesc) / (2 * GRAVITY);
  const hvExp = (vExp * vExp) / (2 * GRAVITY);

  const reSuc = (rho * vSuc * dSuc) / mu;
  const reDesc = (rho * vDesc * dDesc) / mu;
  const reExp = (rho * vExp * dExp) / mu;

  const fSuc = darcyFrictionFactor(reSuc, config.roughnessM, dSuc);
  const fDesc = darcyFrictionFactor(reDesc, config.roughnessM, dDesc);
  const fExp = darcyFrictionFactor(reExp, config.roughnessM, dExp);

  // Effective suction valve K (depends on active suction branch)
  let kSucValve = suctionValveK(valves.V_SUC1);
  if (topologyMode === 'paralelo') {
    // Two parallel suction valves reduce effective resistance
    const k1 = suctionValveK(valves.V_SUC1);
    const k2 = suctionValveK(valves.V_SUC2);
    kSucValve =
      Number.isFinite(k1) && Number.isFinite(k2)
        ? 1 / Math.pow(1 / Math.sqrt(k1) + 1 / Math.sqrt(k2), 2)
        : Math.min(k1, k2);
  } else if (topologyMode === 'solo_b2') {
    kSucValve = suctionValveK(valves.V_SUC2);
  }

  const hfSuctionMajorM = fSuc * (config.suctionLengthM / dSuc) * hvSuc;
  const hfSuctionMinorM = (config.kSuctionFittings + (Number.isFinite(kSucValve) ? kSucValve : 1e6)) * hvSuc;

  const hfDischargeMajorM =
    fDesc * (config.dischargeLengthM / dDesc) * hvDesc +
    fExp * (config.expansionLengthM / dExp) * hvExp;
  const extraManifoldK = topologyMode === 'serie' ? 1.8 : 0.9;
  const hfDischargeMinorM = (config.kDischargeFittings + extraManifoldK) * hvDesc;

  // Borda-Carnot sudden expansion 1.5" -> 2" referenced to upstream 1.5" velocity head
  const kExp = suddenExpansionK(dDesc, dExp);
  const hfExpansionM = kExp * hvDesc;

  const kThrottle = pumpThrottleValveK(valves.V_ESTRANG);
  const hfThrottleM = Number.isFinite(kThrottle) ? kThrottle * hvDesc : (q > 0 ? 1e9 : 0);

  // Static elevation lift from suction tank free surface to aforo tank discharge spout (~1.35 m)
  const staticElevationM = Math.max(0.4, 1.55 - config.suctionStaticHeadM);

  const totalSystemHeadM =
    staticElevationM +
    hfSuctionMajorM +
    hfSuctionMinorM +
    hfDischargeMajorM +
    hfDischargeMinorM +
    hfExpansionM +
    hfThrottleM +
    hvExp;

  return {
    rhoWater: rho,
    muWater: mu,
    vSuctionMs: vSuc,
    vDischargeMs: vDesc,
    vExpansionMs: vExp,
    reSuction: reSuc,
    reDischarge: reDesc,
    fSuction: fSuc,
    fDischarge: fDesc,
    hfSuctionMajorM,
    hfSuctionMinorM,
    hfDischargeMajorM,
    hfDischargeMinorM,
    hfExpansionM,
    hfThrottleM,
    staticElevationM,
    totalSystemHeadM,
  };
}

/** Combined pump head H_pump(Q) for active topology */
export function combinedPumpHeadM(
  qTotalM3s: number,
  mode: ValveTopologyMode,
  config: PumpSimConfig,
): { headM: number; q1M3s: number; q2M3s: number } {
  const q = Math.max(0, qTotalM3s);
  if (mode === 'serie') {
    const h1 = singlePumpHeadM(config.pump1, q);
    const h2 = singlePumpHeadM(config.pump2, q);
    return { headM: h1 + h2, q1M3s: q, q2M3s: q };
  }
  if (mode === 'paralelo') {
    // Solve H such that Q1(H) + Q2(H) = qTotal
    const hMax = Math.max(config.pump1.h0M, config.pump2.h0M);
    if (q <= 1e-9) return { headM: hMax, q1M3s: 0, q2M3s: 0 };
    const qMax0 = invertSinglePumpQ(config.pump1, 0) + invertSinglePumpQ(config.pump2, 0);
    if (q >= qMax0) return { headM: 0, q1M3s: invertSinglePumpQ(config.pump1, 0), q2M3s: invertSinglePumpQ(config.pump2, 0) };
    let lo = 0;
    let hi = hMax;
    for (let i = 0; i < 40; i++) {
      const mid = 0.5 * (lo + hi);
      const qSum = invertSinglePumpQ(config.pump1, mid) + invertSinglePumpQ(config.pump2, mid);
      if (qSum > q) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    const h = 0.5 * (lo + hi);
    return {
      headM: h,
      q1M3s: invertSinglePumpQ(config.pump1, h),
      q2M3s: invertSinglePumpQ(config.pump2, h),
    };
  }
  if (mode === 'solo_b1') {
    return { headM: singlePumpHeadM(config.pump1, q), q1M3s: q, q2M3s: 0 };
  }
  if (mode === 'solo_b2') {
    return { headM: singlePumpHeadM(config.pump2, q), q1M3s: 0, q2M3s: q };
  }
  return { headM: 0, q1M3s: 0, q2M3s: 0 };
}

export interface PumpSteadyOperatingPoint {
  topology: ValveTopologyDiagnosis;
  flowRateM3s: number;
  q1M3s: number;
  q2M3s: number;
  /** Useful pump total head H (m of water) */
  hUsefulM: number;
  /** Suction gauge pressure (kPa gauge) */
  pSuccionKpa: number;
  /** Discharge gauge pressure (kPa gauge) */
  pDescargaKpa: number;
  /** Total Brake Horsepower BHP (kW) */
  bhpKw: number;
  /** Hydraulic / useful power HPH = ρ·g·Q·H / 1000 (kW) */
  hphKw: number;
  /** Overall hydraulic efficiency η = (HPH / BHP) * 100 (%) */
  efficiencyPct: number;
  /** Available NPSH at suction flange (m) */
  npshDispM: number;
  /** Required NPSH at current flow (m) */
  npshReqM: number;
  /** True when NPSH_d < NPSH_r (cavitation regime) */
  cavitating: boolean;
  /** Cavitation intensity 0..1 */
  cavitationSeverity: number;
  losses: SystemLossBreakdown;
}

/**
 * Solves steady-state operating point (Q, H, P_suc, P_desc, BHP, HPH, η, NPSH_d, NPSH_r)
 * for current pump switches, priming status, and valve openings.
 */
export function solvePumpOperatingPoint(
  valves: Record<PumpValveId, number>,
  pump1On: boolean,
  pump2On: boolean,
  primed: boolean,
  config: PumpSimConfig,
): PumpSteadyOperatingPoint {
  const topology = classifyValveTopology(valves, pump1On, pump2On);
  const rho = waterDensity(config.waterTempC);
  const pAtmPa = mmHgToPa(config.pAtmMmHg);
  const pVaporPa = waterVaporPressurePa(config.waterTempC);

  const zeroLosses = evaluateSystemCurve(0, valves, config, topology.mode);
  const staticSucKpa = (rho * GRAVITY * config.suctionStaticHeadM) / 1000;
  const staticNpshD = (pAtmPa - pVaporPa) / (rho * GRAVITY) + config.suctionStaticHeadM;

  // Case 1: Both pumps off
  if (!pump1On && !pump2On) {
    return {
      topology,
      flowRateM3s: 0,
      q1M3s: 0,
      q2M3s: 0,
      hUsefulM: 0,
      pSuccionKpa: staticSucKpa,
      pDescargaKpa: Math.max(0, staticSucKpa - (rho * GRAVITY * config.gaugeElevationDiffM) / 1000),
      bhpKw: 0,
      hphKw: 0,
      efficiencyPct: 0,
      npshDispM: staticNpshD,
      npshReqM: config.pump1.npsh0M,
      cavitating: false,
      cavitationSeverity: 0,
      losses: zeroLosses,
    };
  }

  // Case 2: Running dry (unprimed) -> spinning in air, negligible head & flow, low dry motor load
  if (!primed) {
    const dryBhp = (pump1On ? 0.14 : 0) + (pump2On ? 0.14 : 0);
    return {
      topology,
      flowRateM3s: 0,
      q1M3s: 0,
      q2M3s: 0,
      hUsefulM: 0,
      pSuccionKpa: 0,
      pDescargaKpa: 0,
      bhpKw: dryBhp,
      hphKw: 0,
      efficiencyPct: 0,
      npshDispM: 0,
      npshReqM: config.pump1.npsh0M,
      cavitating: true,
      cavitationSeverity: 0.85,
      losses: zeroLosses,
    };
  }

  // Case 3: Invalid manifold valve config while energized (internal recirculation or blocked suction)
  if (!topology.validForRunning) {
    const idleBhp = (pump1On ? config.pump1.bhp0Kw : 0) + (pump2On ? config.pump2.bhp0Kw : 0);
    const deadHead =
      valves.V_SERIE > 0.35 && valves.V_PAR1 > 0.35
        ? 3.2 // recirculating low pressure
        : (pump1On ? config.pump1.h0M * 0.5 : 0);
    return {
      topology,
      flowRateM3s: 0,
      q1M3s: 0,
      q2M3s: 0,
      hUsefulM: deadHead,
      pSuccionKpa: staticSucKpa - 1.5,
      pDescargaKpa: staticSucKpa + (rho * GRAVITY * Math.max(0, deadHead - config.gaugeElevationDiffM)) / 1000,
      bhpKw: idleBhp,
      hphKw: 0,
      efficiencyPct: 0,
      npshDispM: Math.max(0, staticNpshD - 0.5),
      npshReqM: config.pump1.npsh0M,
      cavitating: false,
      cavitationSeverity: 0,
      losses: zeroLosses,
    };
  }

  // Case 4: Valid running topology -> solve H_pump(Q) = H_sys(Q)
  const throttleOpen = valves.V_ESTRANG;
  let qOp = 0;

  if (throttleOpen > 0.015) {
    const qMaxBracket =
      topology.mode === 'paralelo'
        ? invertSinglePumpQ(config.pump1, 0) + invertSinglePumpQ(config.pump2, 0)
        : Math.max(invertSinglePumpQ(config.pump1, 0), invertSinglePumpQ(config.pump2, 0)) * 1.05;

    const residual = (q: number): number => {
      const pumpRes = combinedPumpHeadM(q, topology.mode, config);
      const sysRes = evaluateSystemCurve(q, valves, config, topology.mode);
      return pumpRes.headM - sysRes.totalSystemHeadM;
    };

    if (residual(0) > 0) {
      let lo = 0;
      let hi = qMaxBracket;
      for (let i = 0; i < 46; i++) {
        const mid = 0.5 * (lo + hi);
        if (residual(mid) > 0) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      qOp = 0.5 * (lo + hi);
    }
  }

  const pumpEval = combinedPumpHeadM(qOp, topology.mode, config);
  const losses = evaluateSystemCurve(qOp, valves, config, topology.mode);

  // NPSH available at suction flange: P_atm/γ + z_s - hf_suc - P_v/γ (clamped >= 0 since absolute pressure cannot drop below P_v)
  const hfSucTotal = losses.hfSuctionMajorM + losses.hfSuctionMinorM;
  const rawNpshDispM = (pAtmPa - pVaporPa) / (rho * GRAVITY) + config.suctionStaticHeadM - hfSucTotal;
  const npshDispM = Math.max(0, rawNpshDispM);

  // NPSH required: first stage in series, or max branch in parallel
  const npshReqM =
    topology.mode === 'serie'
      ? singlePumpNpshReqM(config.pump1, qOp)
      : topology.mode === 'paralelo'
      ? Math.max(singlePumpNpshReqM(config.pump1, pumpEval.q1M3s), singlePumpNpshReqM(config.pump2, pumpEval.q2M3s))
      : topology.mode === 'solo_b1'
      ? singlePumpNpshReqM(config.pump1, qOp)
      : singlePumpNpshReqM(config.pump2, qOp);

  const cavitationMargin = rawNpshDispM - npshReqM;
  const cavitating = cavitationMargin < 0;
  const cavitationSeverity = cavitating ? Math.min(1, Math.abs(cavitationMargin) / 2.2) : 0;

  // Cavitation degrades effective pump head slightly
  const hUsefulM = pumpEval.headM * (1 - 0.28 * cavitationSeverity);

  // Gauge pressures consistent with Bernoulli across pump block:
  // H_useful = (P_desc - P_suc)/(ρg) + (v_desc² - v_suc²)/(2g) + Δz_gauges
  const hvSuc = (losses.vSuctionMs * losses.vSuctionMs) / (2 * GRAVITY);
  const hvDesc = (losses.vDischargeMs * losses.vDischargeMs) / (2 * GRAVITY);

  const pSuccionPa = rho * GRAVITY * (config.suctionStaticHeadM - hfSucTotal - hvSuc);
  const pSuccionKpa = Math.max(-92, pSuccionPa / 1000);

  const deltaPPa = rho * GRAVITY * (hUsefulM - config.gaugeElevationDiffM - (hvDesc - hvSuc));
  const pDescargaKpa = Math.max(0, (pSuccionPa + deltaPPa) / 1000);

  // Brake power & Hydraulic power (kW)
  const bhpKw =
    (pump1On ? singlePumpBhpKw(config.pump1, pumpEval.q1M3s) : 0) +
    (pump2On ? singlePumpBhpKw(config.pump2, pumpEval.q2M3s) : 0);

  const hphKw = (rho * GRAVITY * qOp * hUsefulM) / 1000;
  const efficiencyPct = bhpKw > 1e-6 ? Math.min(99, (hphKw / bhpKw) * 100) : 0;

  return {
    topology,
    flowRateM3s: qOp,
    q1M3s: pumpEval.q1M3s,
    q2M3s: pumpEval.q2M3s,
    hUsefulM,
    pSuccionKpa,
    pDescargaKpa,
    bhpKw,
    hphKw,
    efficiencyPct,
    npshDispM,
    npshReqM,
    cavitating,
    cavitationSeverity,
    losses,
  };
}
