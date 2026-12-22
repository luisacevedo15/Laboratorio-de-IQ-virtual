// Automated numerical verification suite for the SI fluid mechanics engine.
// Pure TypeScript, zero React/Three.js dependencies.

import {
  computePiezoDatumMapping,
  DI_1_5_INCH,
  DI_2_INCH,
  GRAVITY,
  RHO_HG,
  SimConfig,
  VENTURI_CD,
} from './config';
import {
  computeSteadyNetwork,
  computeVenturi,
  darcyFrictionFactor,
  equivalentLengthExp,
  solveFlowRateForValve,
  waterDensity,
} from './physics';

export interface VerificationTestResult {
  id: string;
  name: string;
  passed: boolean;
  detail: string;
}

export function runPhysicsVerification(config: SimConfig): VerificationTestResult[] {
  const results: VerificationTestResult[] = [];
  const eps = config.roughnessCatalogM;
  const qTest = 0.00085; // 0.85 L/s
  const net = computeSteadyNetwork(qTest, config.targetLevelM, config, eps);

  // 1. Continuity check: A_2 * v_2 == A_1.5 * v_1.5 == Q
  const area2 = (Math.PI * DI_2_INCH * DI_2_INCH) / 4;
  const area15 = (Math.PI * DI_1_5_INCH * DI_1_5_INCH) / 4;
  const q2 = area2 * net.v2InchMs;
  const q15 = area15 * net.v15InchMs;
  const contErr = Math.max(Math.abs(q2 - qTest), Math.abs(q15 - qTest)) / qTest;
  results.push({
    id: 'continuity',
    name: 'Continuidad de caudal (2" y 1½")',
    passed: contErr < 1e-12,
    detail: `Q = ${(qTest * 1000).toFixed(3)} L/s | v₂" = ${net.v2InchMs.toFixed(4)} m/s, v₁½" = ${net.v15InchMs.toFixed(4)} m/s (error rel. ${contErr.toExponential(1)})`,
  });

  // 2. Monotonic piezometric drop in straight constant-diameter segments (P7–P8, P11–P12)
  const drop78 = net.segments[6].deltaPiezometricDropM;
  const drop1112 = net.segments[10].deltaPiezometricDropM;
  const monoStraight = drop78 > 0 && drop1112 > 0 && net.piezoDeltaFromQ0M[7] < net.piezoDeltaFromQ0M[6] && net.piezoDeltaFromQ0M[11] < net.piezoDeltaFromQ0M[10];
  results.push({
    id: 'monotonic_straight',
    name: 'Caída monótona en tramos rectos (P7–P8 y P11–P12)',
    passed: monoStraight,
    detail: `Δh(P7–P8) = ${(drop78 * 100).toFixed(2)} cm, Δh(P11–P12) = ${(drop1112 * 100).toFixed(2)} cm (> 0 sin fallas)`,
  });

  // 3. Colebrook-White & laminar 64/Re behavior
  const fLam = darcyFrictionFactor(1200, eps, DI_2_INCH);
  const fLamExact = 64 / 1200;
  const fRe10k = darcyFrictionFactor(10000, eps, DI_2_INCH);
  const fRe30k = darcyFrictionFactor(30000, eps, DI_2_INCH);
  const fRe100k = darcyFrictionFactor(100000, eps, DI_2_INCH);
  const frictionOk =
    Math.abs(fLam - fLamExact) < 1e-12 &&
    fRe10k > fRe30k &&
    fRe30k > fRe100k;
  results.push({
    id: 'colebrook_laminar',
    name: 'Factor de fricción f: 64/Re laminar y decreciente en Colebrook-White',
    passed: frictionOk,
    detail: `f(1200) = ${fLam.toFixed(5)} | f(10⁴) = ${fRe10k.toFixed(5)} > f(3×10⁴) = ${fRe30k.toFixed(5)} > f(10⁵) = ${fRe100k.toFixed(5)}`,
  });

  // 4. Kinetic head balance in contraction (P8–P9) and expansion (P10–P11)
  const segContr = net.segments[7];
  const segExp = net.segments[9];
  const hv2 = (net.v2InchMs ** 2) / (2 * GRAVITY);
  const hv15 = (net.v15InchMs ** 2) / (2 * GRAVITY);
  const expectedContrDrop = segContr.hfTotalIrrevM + (hv15 - hv2);
  const expectedExpDrop = segExp.hfTotalIrrevM + (hv2 - hv15);
  const contrErr = Math.abs(segContr.deltaPiezometricDropM - expectedContrDrop);
  const expErr = Math.abs(segExp.deltaPiezometricDropM - expectedExpDrop);
  results.push({
    id: 'kinetic_balance',
    name: 'Balance cinético Δ(v²/2g) en contracción (P8–P9) y expansión (P10–P11)',
    passed: contrErr < 1e-12 && expErr < 1e-12 && segContr.deltaVelocityHeadM > 0 && segExp.deltaVelocityHeadM < 0,
    detail: `P8–P9: hf=${(segContr.hfTotalIrrevM * 100).toFixed(2)} cm, Δ(v²/2g)=+${(segContr.deltaVelocityHeadM * 100).toFixed(2)} cm | P10–P11: hf=${(segExp.hfTotalIrrevM * 100).toFixed(2)} cm, Δ(v²/2g)=${(segExp.deltaVelocityHeadM * 100).toFixed(2)} cm`,
  });

  // 5. Venturi Hg-under-water equation & (1 - β⁴) check
  const rho = waterDensity(config.waterTempC);
  const vent = computeVenturi(qTest, DI_2_INCH, config.venturiThroatM, rho, VENTURI_CD);
  const areaG = (Math.PI * config.venturiThroatM ** 2) / 4;
  const qReconstructed =
    VENTURI_CD *
    areaG *
    Math.sqrt((2 * (RHO_HG - rho) * GRAVITY * vent.deltaHHgM) / (rho * (1 - vent.beta ** 4)));
  const ventErr = Math.abs(qReconstructed - qTest) / qTest;
  results.push({
    id: 'venturi_hg',
    name: 'Ecuación de Venturi con manómetro de Hg bajo agua y (1 − β⁴)',
    passed: ventErr < 1e-12,
    detail: `β = ${vent.beta.toFixed(4)}, Δh_Hg = ${(vent.deltaHHgM * 100).toFixed(2)} cmHg → Q_inv = ${(qReconstructed * 1000).toFixed(4)} L/s (error ${ventErr.toExponential(1)})`,
  });

  // 6. Equivalent length formula check: Leq_exp = hf_acc * 2gD / (f * v²) = K * D / f
  const segElbow = net.segments[3]; // Codo largo 90°, K = 0.40
  const leqFormula = equivalentLengthExp(segElbow.hfAccessoryM, net.f2Inch, DI_2_INCH, net.v2InchMs);
  const leqExpected = (0.40 * DI_2_INCH) / net.f2Inch;
  const leqErr = Math.abs(leqFormula - leqExpected);
  results.push({
    id: 'leq_formula',
    name: 'Longitud equivalente Leq = hf_acc · 2gD / (f · v²)',
    passed: leqErr < 1e-10,
    detail: `Codo largo P4–P5 (K=0.40): Leq_exp = ${leqFormula.toFixed(3)} m vs K·D/f = ${leqExpected.toFixed(3)} m`,
  });

  // 7. Operating calibration envelope check
  const qFull = solveFlowRateForValve(1.0, config.targetLevelM, config, eps);
  const ventFull = computeVenturi(qFull, DI_2_INCH, config.venturiThroatM, rho, VENTURI_CD);
  const envOk = qFull >= 0.0011 && qFull <= 0.0016 && ventFull.deltaHHgM >= 0.09 && ventFull.deltaHHgM <= 0.17;
  results.push({
    id: 'calibration_range',
    name: 'Rango operativo calibrado (Q máx y Δh_Hg)',
    passed: envOk,
    detail: `Válvula 100% a H=${(config.targetLevelM * 100).toFixed(0)} cm → Q = ${(qFull * 1000).toFixed(2)} L/s, Δh_Hg = ${(ventFull.deltaHHgM * 100).toFixed(2)} cmHg`,
  });

  // 8. Reference benchmark at Q = 0.000617 m³/s, T = 25 °C (P1–P12 without Q0 offsets)
  const qBench = 0.000617;
  const benchCfg: SimConfig = { ...config, waterTempC: 25.0 };
  const benchNet = computeSteadyNetwork(qBench, benchCfg.targetLevelM, benchCfg, benchCfg.roughnessCatalogM);
  const dhL2 = (benchNet.f2Inch / DI_2_INCH) * ((benchNet.v2InchMs ** 2) / (2 * GRAVITY));
  const dhL15 = (benchNet.f15Inch / DI_1_5_INCH) * ((benchNet.v15InchMs ** 2) / (2 * GRAVITY));
  const pList = benchNet.piezoDeltaFromQ0M.map((d, i) => `P${i + 1}:${(d * 100).toFixed(2)}`).join(' ');
  const benchOk =
    benchNet.re2Inch > 4000 &&
    benchNet.venturi.deltaHHgM > 0.02 &&
    benchNet.piezoDeltaFromQ0M[11] < benchNet.piezoDeltaFromQ0M[0];
  results.push({
    id: 'benchmark_000617',
    name: 'Caso de referencia Q = 0.000617 m³/s, T = 25 °C (sin offsets Q0)',
    passed: benchOk,
    detail:
      `2": v=${benchNet.v2InchMs.toFixed(4)} m/s, Re=${benchNet.re2Inch.toFixed(0)}, f=${benchNet.f2Inch.toFixed(5)}, (Δh/L)=${(dhL2 * 100).toFixed(4)} cm/m | ` +
      `1½": v=${benchNet.v15InchMs.toFixed(4)} m/s, Re=${benchNet.re15Inch.toFixed(0)}, f=${benchNet.f15Inch.toFixed(5)}, (Δh/L)=${(dhL15 * 100).toFixed(4)} cm/m | ` +
      `Δh_Hg=${(benchNet.venturi.deltaHHgM * 100).toFixed(3)} cmHg | Δh_piezo (cm): ${pList}`,
  });

  // 9. Communicating vessels at Q = 0 & explicit z0[i] datum consistency
  const netQ0 = computeSteadyNetwork(0, config.targetLevelM, config, eps);
  const datum = computePiezoDatumMapping(config);
  let maxElevSpreadM = 0;
  let maxReadingErrM = 0;
  for (let i = 0; i < 12; i++) {
    const worldY = datum.z0OffsetsM[i] + netQ0.piezosM[i];
    maxElevSpreadM = Math.max(maxElevSpreadM, Math.abs(worldY - datum.staticWaterWorldYM));
    maxReadingErrM = Math.max(maxReadingErrM, Math.abs(netQ0.piezosM[i] - config.q0HeightsM[i]));
  }
  results.push({
    id: 'communicating_vessels_q0',
    name: 'Vasos comunicantes en Q0 y mapeo de offsets z0[i] (P1–P12)',
    passed: maxElevSpreadM < 1e-12 && maxReadingErrM < 1e-12,
    detail: `Y_estático = ${datum.staticWaterWorldYM.toFixed(3)} m | P1=${(netQ0.piezosM[0] * 100).toFixed(1)} cm (z0=${datum.z0OffsetsM[0].toFixed(3)} m), P6=${(netQ0.piezosM[5] * 100).toFixed(1)} cm (z0=${datum.z0OffsetsM[5].toFixed(3)} m) | desv. nivel ${maxElevSpreadM.toExponential(1)} m`,
  });

  return results;
}
