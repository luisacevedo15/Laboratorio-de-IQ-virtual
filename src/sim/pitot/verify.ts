// Automated SI Physics Verification Suite for Practice 3 (Pitot Tube in Circular PVC Air Duct)
// Pure TypeScript, zero React or Three.js dependencies.

import { VerificationTestResult } from '../verify';
import {
  createDefaultPitotConfig,
  PITOT_FREQUENCIES_HZ,
  PITOT_FREQUENCY_PROFILES,
  PitotSimConfig,
} from './config';
import {
  airDensityKgM3,
  evaluatePitotVelocityProfileMs,
  evaluateReferenceFrequencySummary,
  pitotDeltaHInToVelocity,
  velocityToPitotDeltaH,
} from './physics';

export function runPitotPhysicsVerification(
  config: PitotSimConfig = createDefaultPitotConfig(),
): VerificationTestResult[] {
  const results: VerificationTestResult[] = [];

  // Test 1: Symmetry & strictly decreasing velocity from centerline r=0 to wall |r|=4.2 cm
  const vNeg = evaluatePitotVelocityProfileMs(25, -3.1, config, 1);
  const vPos = evaluatePitotVelocityProfileMs(25, +3.1, config, 1);
  const v0 = evaluatePitotVelocityProfileMs(25, 0.0, config, 1);
  const v2 = evaluatePitotVelocityProfileMs(25, 2.0, config, 1);
  const vWall = evaluatePitotVelocityProfileMs(25, 4.2, config, 1);
  const symOk =
    Math.abs(vNeg - vPos) < 1e-12 &&
    v0 > v2 &&
    v2 > vPos &&
    vPos > vWall &&
    vWall > 0;
  results.push({
    id: 'p3_symmetry_monotonic',
    name: 'Perfil de velocidad simétrico y máximo en el centro (r = 0)',
    passed: symOk,
    detail: `25 Hz: v(0)=${v0.toFixed(2)} > v(2.0)=${v2.toFixed(2)} > v(±3.1)=${vPos.toFixed(2)} > v(4.2)=${vWall.toFixed(2)} m/s`,
  });

  // Test 2: Pitot equation round-trip inversion v -> Δh -> v
  const pitot25 = velocityToPitotDeltaH(v0, config);
  const vInv = pitotDeltaHInToVelocity(pitot25.deltaHIn, config);
  const roundTripErr = Math.abs(vInv - v0);
  results.push({
    id: 'p3_pitot_roundtrip',
    name: 'Ecuación de Pitot (ΔP = ½ ρ_aire v² ↔ Δh en in y m)',
    passed: roundTripErr < 1e-10 && Math.abs(pitot25.deltaHIn - 2.17) < 0.06,
    detail: `25 Hz r=0: Δh = ${pitot25.deltaHIn.toFixed(3)} in (${pitot25.deltaHM.toFixed(4)} m), ρ_aire = ${airDensityKgM3(config.airTempC, config.pAtmMmHg).toFixed(3)} kg/m³, err_inv = ${roundTripErr.toExponential(1)}`,
  });

  // Test 3: Calibration at 25 Hz (Δh centerline ≈ 2.17 in, wall ≈ 1.01 in)
  const s25 = evaluateReferenceFrequencySummary(25, config);
  const cal25Ok =
    Math.abs(s25.vMaxMs - 27.41) < 0.15 &&
    Math.abs(s25.deltaHMaxIn - 2.17) < 0.06 &&
    Math.abs(s25.deltaHWallIn - 1.01) < 0.05 &&
    Math.abs(s25.integration.vPromMs - 23.30) < 0.35 &&
    Math.abs(s25.integration.totalFlowM3s - 0.1292) < 0.0025;
  results.push({
    id: 'p3_calibration_25hz',
    name: 'Calibración 25 Hz (Δh centro ≈ 2.17 in, pared ≈ 1.01 in, Q ≈ 0.1292 m³/s)',
    passed: cal25Ok,
    detail: `Δh(0)=${s25.deltaHMaxIn.toFixed(2)} in, Δh(4.2)=${s25.deltaHWallIn.toFixed(2)} in, v_prom=${s25.integration.vPromMs.toFixed(2)} m/s, Q=${s25.integration.totalFlowM3s.toFixed(4)} m³/s`,
  });

  // Test 4: All 4 frequency curves (8, 15, 25, 38 Hz) match reference v_max, v_prom & Q
  let allFreqOk = true;
  const freqSummaries: string[] = [];
  for (const f of PITOT_FREQUENCIES_HZ) {
    const ref = PITOT_FREQUENCY_PROFILES[f];
    const sum = evaluateReferenceFrequencySummary(f, config);
    const vPromErrRel = Math.abs(sum.integration.vPromMs - ref.refVPromMs) / ref.refVPromMs;
    const qErrRel = Math.abs(sum.integration.totalFlowM3s - ref.refFlowM3s) / ref.refFlowM3s;
    if (vPromErrRel > 0.025 || qErrRel > 0.025) {
      allFreqOk = false;
    }
    freqSummaries.push(`${f}Hz:Q=${sum.integration.totalFlowM3s.toFixed(4)}`);
  }
  results.push({
    id: 'p3_four_frequencies',
    name: 'Integración por anillos concéntricos en las 4 frecuencias (8, 15, 25, 38 Hz)',
    passed: allFreqOk,
    detail: freqSummaries.join(' | ') + ' m³/s',
  });

  // Test 5: Concentric ring areas sum exactly to circular duct area πR²
  const ductArea = Math.PI * Math.pow(config.ductDiameterM / 2, 2);
  const ringSumArea = s25.integration.rings.reduce((acc, r) => acc + r.areaM2, 0);
  const areaErr = Math.abs(ringSumArea - ductArea);
  results.push({
    id: 'p3_ring_area_conservation',
    name: 'Conservación del área transversal ΣA_anillos = πR² (D = 8.40 cm)',
    passed: areaErr < 1e-12,
    detail: `ΣA = ${(ringSumArea * 1e4).toFixed(3)} cm² vs πR² = ${(ductArea * 1e4).toFixed(3)} cm² (err = ${areaErr.toExponential(1)})`,
  });

  return results;
}
