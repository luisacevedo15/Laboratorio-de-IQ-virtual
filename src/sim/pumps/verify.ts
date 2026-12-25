// Automated SI Physics Verification Suite for Practice 2 (Centrifugal Pumps in Series & Parallel)
// Pure TypeScript, zero React or Three.js dependencies.

import { GRAVITY } from '../config';
import { VerificationTestResult } from '../verify';
import { createDefaultPumpConfig, PumpSimConfig, PumpValveId } from './config';
import {
  combinedPumpHeadM,
  solvePumpOperatingPoint,
  waterVaporPressurePa,
} from './physics';

export function runPumpPhysicsVerification(
  config: PumpSimConfig = createDefaultPumpConfig(),
): VerificationTestResult[] {
  const results: VerificationTestResult[] = [];

  const seriesValves = (throttle: number): Record<PumpValveId, number> => ({
    V_SUC1: 1,
    V_SUC2: 0,
    V_SERIE: 1,
    V_PAR1: 0,
    V_ESTRANG: throttle,
    V_CEBADO: 0,
    V_DREN: 1,
  });

  const parallelValves = (throttle: number): Record<PumpValveId, number> => ({
    V_SUC1: 1,
    V_SUC2: 1,
    V_SERIE: 0,
    V_PAR1: 1,
    V_ESTRANG: throttle,
    V_CEBADO: 0,
    V_DREN: 1,
  });

  // Test 1: Series adds heads at identical Q; H decreases monotonically as Q increases
  const sLow = solvePumpOperatingPoint(seriesValves(0.28), true, true, true, config);
  const sMid = solvePumpOperatingPoint(seriesValves(0.58), true, true, true, config);
  const sHigh = solvePumpOperatingPoint(seriesValves(0.95), true, true, true, config);
  const seriesMonotonic =
    sLow.flowRateM3s < sMid.flowRateM3s &&
    sMid.flowRateM3s < sHigh.flowRateM3s &&
    sLow.hUsefulM > sMid.hUsefulM &&
    sMid.hUsefulM > sHigh.hUsefulM &&
    sLow.hUsefulM > config.pump1.h0M * 1.4;
  results.push({
    id: 'p2_series_hq',
    name: 'Curva H–Q en Serie (suma de alturas, tendencia decreciente)',
    passed: seriesMonotonic,
    detail: `Q = [${(sLow.flowRateM3s * 1000).toFixed(2)}, ${(sMid.flowRateM3s * 1000).toFixed(2)}, ${(sHigh.flowRateM3s * 1000).toFixed(2)}] L/s → H = [${sLow.hUsefulM.toFixed(2)}, ${sMid.hUsefulM.toFixed(2)}, ${sHigh.hUsefulM.toFixed(2)}] m`,
  });

  // Test 2: Parallel increases flow capacity vs single pump & series at open discharge
  const pLow = solvePumpOperatingPoint(parallelValves(0.28), true, true, true, config);
  const pHigh = solvePumpOperatingPoint(parallelValves(0.95), true, true, true, config);
  const singleHigh = solvePumpOperatingPoint(
    { V_SUC1: 1, V_SUC2: 0, V_SERIE: 0, V_PAR1: 1, V_ESTRANG: 0.95, V_CEBADO: 0, V_DREN: 1 },
    true,
    false,
    true,
    config,
  );
  const parallelFlowGain =
    pHigh.flowRateM3s > singleHigh.flowRateM3s * 1.15 &&
    pLow.hUsefulM > pHigh.hUsefulM &&
    pHigh.efficiencyPct > pLow.efficiencyPct;
  results.push({
    id: 'p2_parallel_hq',
    name: 'Curva H–Q en Paralelo (mayor capacidad de caudal y mejora de eficiencia)',
    passed: parallelFlowGain,
    detail: `Q_par(95%) = ${(pHigh.flowRateM3s * 1000).toFixed(2)} L/s > Q_B1 = ${(singleHigh.flowRateM3s * 1000).toFixed(2)} L/s; η sube de ${pLow.efficiencyPct.toFixed(1)}% a ${pHigh.efficiencyPct.toFixed(1)}%`,
  });

  // Test 3: Bernoulli consistency between suction (2") & discharge (1.5") gauges and H_useful
  const rho = sMid.losses.rhoWater;
  const hvSuc = (sMid.losses.vSuctionMs ** 2) / (2 * GRAVITY);
  const hvDesc = (sMid.losses.vDischargeMs ** 2) / (2 * GRAVITY);
  const hFromGauges =
    ((sMid.pDescargaKpa - sMid.pSuccionKpa) * 1000) / (rho * GRAVITY) +
    (hvDesc - hvSuc) +
    config.gaugeElevationDiffM;
  const bernoulliErr = Math.abs(hFromGauges - sMid.hUsefulM);
  results.push({
    id: 'p2_bernoulli_gauges',
    name: 'Balance de Bernoulli en manómetros (succión 2" → descarga 1½")',
    passed: bernoulliErr < 1e-4,
    detail: `H_útil = ${sMid.hUsefulM.toFixed(4)} m vs H_manómetros = ${hFromGauges.toFixed(4)} m (err = ${bernoulliErr.toExponential(2)} m)`,
  });

  // Test 4: Power & efficiency identity HPH = ρ·g·Q·H / 1000 and η = HPH / BHP
  const expectedHph = (rho * GRAVITY * sMid.flowRateM3s * sMid.hUsefulM) / 1000;
  const expectedEff = (expectedHph / sMid.bhpKw) * 100;
  const powerOk =
    Math.abs(expectedHph - sMid.hphKw) < 1e-6 &&
    Math.abs(expectedEff - sMid.efficiencyPct) < 1e-4 &&
    sHigh.hphKw > sLow.hphKw;
  results.push({
    id: 'p2_power_efficiency',
    name: 'Potencia hidráulica (HPH), potencia al freno (BHP) y eficiencia',
    passed: powerOk,
    detail: `Serie media: BHP = ${sMid.bhpKw.toFixed(3)} kW, HPH = ${sMid.hphKw.toFixed(3)} kW, η = ${sMid.efficiencyPct.toFixed(1)}%`,
  });

  // Test 5: NPSH_d vs NPSH_r cavitation threshold & vapor pressure
  const pv25 = waterVaporPressurePa(25);
  const chokedSuc = solvePumpOperatingPoint(
    { ...seriesValves(0.95), V_SUC1: 0.08 },
    true,
    true,
    true,
    config,
  );
  const npshOk =
    pv25 > 3050 &&
    pv25 < 3280 &&
    sMid.npshDispM > sMid.npshReqM &&
    !sMid.cavitating &&
    chokedSuc.npshDispM < chokedSuc.npshReqM &&
    chokedSuc.cavitating;
  results.push({
    id: 'p2_npsh_cavitation',
    name: 'Verificación de cavitación (NPSH_d vs. NPSH_r y P_v)',
    passed: npshOk,
    detail: `Normal: NPSH_d=${sMid.npshDispM.toFixed(2)} m > NPSH_r=${sMid.npshReqM.toFixed(2)} m; Succión estrangulada: NPSH_d=${chokedSuc.npshDispM.toFixed(2)} m < NPSH_r=${chokedSuc.npshReqM.toFixed(2)} m (cavitación activa)`,
  });

  // Test 6: Exact series vs parallel pump curve relation at equal flow
  const qTest = 0.0016;
  const hSer = combinedPumpHeadM(qTest, 'serie', config).headM;
  const hPar = combinedPumpHeadM(qTest * 2, 'paralelo', config).headM;
  const hSingle = combinedPumpHeadM(qTest, 'solo_b1', config).headM;
  const curveRelationOk = Math.abs(hSer / hSingle - 2.0) < 0.05 && Math.abs(hPar - hSingle) < 0.35;
  results.push({
    id: 'p2_series_parallel_identity',
    name: 'Identidad de acoplamiento (H_serie(Q) ≈ 2·H_1(Q) y H_par(2Q) ≈ H_1(Q))',
    passed: curveRelationOk,
    detail: `Q=1.6 L/s: H_1=${hSingle.toFixed(2)} m, H_serie=${hSer.toFixed(2)} m; a 2Q=3.2 L/s: H_par=${hPar.toFixed(2)} m`,
  });

  return results;
}
