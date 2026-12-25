// Automated SI physics verification suite for Practice 4: Tiempo de escurrimiento (IQO071 - UNMSM)
// Pure TypeScript, zero React/Three.js dependencies.

import { VerificationTestResult } from '../verify';
import { createDefaultEffluxConfig, EFFLUX_TUBES, EffluxSimConfig, TubeId } from './config';
import {
  areaRatioTankToTube,
  birdCrosbyC,
  evaluateEffluxReferenceSummary,
  waterDensityEffluxKgM3,
  waterViscosityEffluxPaS,
} from './physics';

export function runEffluxPhysicsVerification(
  config: EffluxSimConfig = createDefaultEffluxConfig(),
): VerificationTestResult[] {
  const results: VerificationTestResult[] = [];
  const refCfg: EffluxSimConfig = { ...config, waterTempC: 20.0 };

  // Test 1: Exact area ratios A_tanque / A_tubo across Tanks 1-3 & Tubes 1-6
  {
    const expected: Array<[1 | 2 | 3, TubeId, number]> = [
      [1, 1, 346.73],
      [2, 1, 342.30],
      [3, 1, 342.50],
      [1, 2, 1039.15],
      [2, 2, 1025.87],
      [3, 2, 1026.47],
      [1, 3, 1369.85],
      [2, 3, 1352.35],
      [3, 3, 1353.13],
      [1, 4, 458.55],
      [2, 4, 452.69],
      [3, 4, 452.95],
    ];
    let maxErrPct = 0;
    for (const [tId, uId, target] of expected) {
      const got = areaRatioTankToTube(tId, uId);
      const errPct = (Math.abs(got - target) / target) * 100;
      if (errPct > maxErrPct) maxErrPct = errPct;
    }
    const rho = waterDensityEffluxKgM3(20.0);
    const mu = waterViscosityEffluxPaS(20.0);
    const passed = maxErrPct < 0.05 && Math.abs(rho - 998.29) < 0.01 && Math.abs(mu - 0.001003) < 1e-6;
    results.push({
      id: 'p4_geometry_props',
      name: 'Relaciones de área A_tanque/A_tubo y propiedades del agua (20 °C)',
      passed,
      detail: `Error máx. A_T/A_t = ${maxErrPct.toFixed(3)}% · ρ = ${rho.toFixed(2)} kg/m³ · μ = ${mu.toFixed(6)} Pa·s`,
    });
  }

  // Test 2: Bird-Crosby parameter C & theoretical total times for Tubes 4, 5, 6 (same d, varying L)
  {
    const c4 = birdCrosbyC(EFFLUX_TUBES[4], refCfg);
    const c5 = birdCrosbyC(EFFLUX_TUBES[5], refCfg);
    const c6 = birdCrosbyC(EFFLUX_TUBES[6], refCfg);
    const s4 = evaluateEffluxReferenceSummary(1, 4, refCfg);
    const s5 = evaluateEffluxReferenceSummary(1, 5, refCfg);
    const s6 = evaluateEffluxReferenceSummary(1, 6, refCfg);

    const cOk =
      Math.abs(c4 - 0.1589) < 0.001 &&
      Math.abs(c5 - 0.1270) < 0.001 &&
      Math.abs(c6 - 0.0810) < 0.001;
    const tOk =
      s4.totalBirdCrosbySec >= 50.0 &&
      s4.totalBirdCrosbySec <= 53.0 &&
      s5.totalBirdCrosbySec >= 47.0 &&
      s5.totalBirdCrosbySec <= 49.8 &&
      s6.totalBirdCrosbySec >= 39.2 &&
      s6.totalBirdCrosbySec <= 41.8 &&
      s4.totalBirdCrosbySec > s5.totalBirdCrosbySec &&
      s5.totalBirdCrosbySec > s6.totalBirdCrosbySec;

    results.push({
      id: 'p4_bird_crosby_length',
      name: 'Efecto de longitud en Tubos 4–6 (Bird–Crosby C y t_teórico)',
      passed: cOk && tOk,
      detail: `C: T4=${c4.toFixed(4)} (${s4.totalBirdCrosbySec.toFixed(1)}s), T5=${c5.toFixed(4)} (${s5.totalBirdCrosbySec.toFixed(1)}s), T6=${c6.toFixed(4)} (${s6.totalBirdCrosbySec.toFixed(1)}s)`,
    });
  }

  // Test 3: Diameter series Tubes 1, 2, 3 theoretical bands (32.5-34.6 s, 118.3-126.0 s, 218.4-226.2 s)
  {
    const s1 = evaluateEffluxReferenceSummary(1, 1, refCfg);
    const s2 = evaluateEffluxReferenceSummary(1, 2, refCfg);
    const s3 = evaluateEffluxReferenceSummary(1, 3, refCfg);
    const ok1 = s1.totalBirdCrosbySec >= 32.0 && s1.totalBirdCrosbySec <= 35.0;
    const ok2 = s2.totalBirdCrosbySec >= 117.5 && s2.totalBirdCrosbySec <= 127.0;
    const ok3 = s3.totalBirdCrosbySec >= 216.0 && s3.totalBirdCrosbySec <= 228.0;
    results.push({
      id: 'p4_diameter_series',
      name: 'Calibración teórica Bird–Crosby en Tubos 1, 2 y 3 (T1)',
      passed: ok1 && ok2 && ok3,
      detail: `T1=${s1.totalBirdCrosbySec.toFixed(1)} s | T2=${s2.totalBirdCrosbySec.toFixed(1)} s | T3=${s3.totalBirdCrosbySec.toFixed(1)} s`,
    });
  }

  // Test 4: Tube 1 experimental calibration (30-25 cm ≈ 7.50 s, V_exp ≈ 2.31 → 1.86 m/s)
  {
    const s1 = evaluateEffluxReferenceSummary(1, 1, refCfg);
    const ivFirst = s1.intervals[0];
    const ivLast = s1.intervals[5];
    const ok =
      Math.abs(ivFirst.dtExpSec - 7.5) < 0.35 &&
      Math.abs(ivFirst.vExpMs - 2.31) < 0.12 &&
      Math.abs(ivLast.vExpMs - 1.86) < 0.12 &&
      s1.totalExpSec > s1.totalBirdCrosbySec;
    results.push({
      id: 'p4_tube1_exp',
      name: 'Calibración experimental Tubo 1 (T1: Δt 30–25 cm y caída de V_exp)',
      passed: ok,
      detail: `Δt(30–25)=${ivFirst.dtExpSec.toFixed(2)} s · V_exp: ${ivFirst.vExpMs.toFixed(2)} → ${ivLast.vExpMs.toFixed(2)} m/s · t_exp=${s1.totalExpSec.toFixed(1)} s > t_BC=${s1.totalBirdCrosbySec.toFixed(1)} s`,
    });
  }

  // Test 5: Strict physical monotonicity across all 6 intervals for every tube (Δt_i < Δt_{i+1}, V_i > V_{i+1})
  {
    let allMonotonic = true;
    for (const uId of [1, 2, 3, 4, 5, 6] as TubeId[]) {
      const sum = evaluateEffluxReferenceSummary(1, uId, config);
      for (let i = 0; i < sum.intervals.length - 1; i++) {
        if (sum.intervals[i].dtExpSec >= sum.intervals[i + 1].dtExpSec) allMonotonic = false;
        if (sum.intervals[i].vExpMs <= sum.intervals[i + 1].vExpMs) allMonotonic = false;
      }
      if (sum.totalExpSec <= sum.totalBirdCrosbySec) allMonotonic = false;
    }
    results.push({
      id: 'p4_monotonicity',
      name: 'Monotonía física (Δt creciente y V decreciente al bajar H en los 6 tubos)',
      passed: allMonotonic,
      detail: allMonotonic
        ? 'Los 6 tubos cumplen Δt(30–25) < … < Δt(05–00), V(H) decreciente y t_exp > t_Bird–Crosby.'
        : 'Se detectó una inversión no física en alguno de los 6 tubos.',
    });
  }

  return results;
}
