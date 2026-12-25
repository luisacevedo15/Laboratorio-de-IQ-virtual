import React, { useMemo, useState } from 'react';
import {
  PITOT_FREQUENCIES_HZ,
  PITOT_POSITIVE_RADII_CM,
  PITOT_RADII_CM,
  PitotAuditEvent,
  PitotFreqHz,
  PitotNotebookData,
  PitotRecordedPointTruth,
  PitotSimConfig,
} from '../sim/pitot/config';
import {
  evaluatePitotVelocityProfileMs,
  evaluateReferenceFrequencySummary,
  graphicalMethodVelocityRatio,
  integrateConcentricRings,
  pitotDeltaHInToVelocity,
} from '../sim/pitot/physics';
import { runPitotPhysicsVerification } from '../sim/pitot/verify';
import { VerificationTestResult } from '../sim/verify';
import { AlertTriangle, ArrowLeft, CheckCircle2, Play, RotateCcw, XCircle } from 'lucide-react';

interface PitotReviewModeProps {
  config: PitotSimConfig;
  notebook: PitotNotebookData;
  recordedPoints: Record<string, PitotRecordedPointTruth>;
  auditEvents: PitotAuditEvent[];
  zeroChecked: boolean;
  onReturnToLab: () => void;
  onNewSession: () => void;
}

function parseNum(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return null;
  const val = Number.parseFloat(cleaned);
  return Number.isFinite(val) ? val : null;
}

interface AuditFinding {
  id: string;
  severity: 'ok' | 'warning' | 'error';
  title: string;
  detail: string;
}

const FREQ_COLORS: Record<PitotFreqHz, string> = {
  8: '#0284c7',
  15: '#0d9488',
  25: '#d97706',
  38: '#dc2626',
};

export const PitotReviewMode: React.FC<PitotReviewModeProps> = ({
  config,
  notebook,
  recordedPoints,
  auditEvents,
  zeroChecked,
  onReturnToLab,
  onNewSession,
}) => {
  const [verificationResults, setVerificationResults] = useState<VerificationTestResult[] | null>(null);

  // Build reference theoretical curves & user experimental evaluations per frequency
  const freqAnalysis = useMemo(() => {
    return PITOT_FREQUENCIES_HZ.map((freqHz) => {
      const ref = evaluateReferenceFrequencySummary(freqHz, config);
      const rows = notebook.rows.filter((r) => r.frecuenciaHz === freqHz);

      // Parse user replicate series per radial coordinate
      const userPoints: Array<{
        radioCm: number;
        valuesIn: number[];
        meanIn: number;
        velocityMs: number;
        trueVelMs: number;
        rowId: string;
      }> = [];

      let incompleteSeriesCount = 0;
      for (const row of rows) {
        const vals = [parseNum(row.serie1In), parseNum(row.serie2In), parseNum(row.serie3In)].filter(
          (v): v is number => v !== null && v >= 0,
        );
        if (vals.length > 0) {
          if (vals.length < 3) incompleteSeriesCount++;
          const meanIn = vals.reduce((a, b) => a + b, 0) / vals.length;
          const velocityMs = pitotDeltaHInToVelocity(meanIn, config);
          const trueVelMs = evaluatePitotVelocityProfileMs(freqHz, row.radioCm, config, 1);
          userPoints.push({
            radioCm: row.radioCm,
            valuesIn: vals,
            meanIn,
            velocityMs,
            trueVelMs,
            rowId: row.id,
          });
        }
      }

      const centerPt = userPoints.find((p) => Math.abs(p.radioCm) < 0.01) ?? null;

      // Check physical profile coherence: wall Δh > center Δh
      let invertedProfile = false;
      if (centerPt) {
        const wallPts = userPoints.filter((p) => Math.abs(p.radioCm) >= 3.5);
        for (const wp of wallPts) {
          if (wp.meanIn > centerPt.meanIn * 1.03) {
            invertedProfile = true;
            break;
          }
        }
      }

      // Compute user concentric-ring integration if at least 4 distinct |r| stations + center are present
      const symMap = new Map<number, number[]>();
      for (const pt of userPoints) {
        const rAbs = Math.round(Math.abs(pt.radioCm) * 10) / 10;
        const arr = symMap.get(rAbs) ?? [];
        arr.push(pt.velocityMs);
        symMap.set(rAbs, arr);
      }

      let userRings: ReturnType<typeof integrateConcentricRings> | null = null;
      if (centerPt && symMap.size >= 4) {
        const availableAbs = [...symMap.keys()].sort((a, b) => a - b);
        const vLookup = (rCm: number): number => {
          const exact = symMap.get(rCm);
          if (exact && exact.length > 0) {
            return exact.reduce((a, b) => a + b, 0) / exact.length;
          }
          // Linear interpolation across recorded radial stations
          let lo = availableAbs[0];
          let hi = availableAbs[availableAbs.length - 1];
          for (let i = 0; i < availableAbs.length - 1; i++) {
            if (rCm >= availableAbs[i] && rCm <= availableAbs[i + 1]) {
              lo = availableAbs[i];
              hi = availableAbs[i + 1];
              break;
            }
          }
          const vLo = (symMap.get(lo) ?? [0]).reduce((a, b) => a + b, 0) / Math.max(1, symMap.get(lo)?.length ?? 1);
          const vHi = (symMap.get(hi) ?? [0]).reduce((a, b) => a + b, 0) / Math.max(1, symMap.get(hi)?.length ?? 1);
          if (Math.abs(hi - lo) < 1e-6) return vLo;
          const t = Math.max(0, Math.min(1, (rCm - lo) / (hi - lo)));
          return vLo + t * (vHi - vLo);
        };
        userRings = integrateConcentricRings(vLookup, config, PITOT_POSITIVE_RADII_CM);
      }

      // Graphical method using user v_max at r = 0
      let graphicalUser: {
        vMaxMs: number;
        reMax: number;
        ratio: number;
        vPromMs: number;
        qM3s: number;
      } | null = null;
      if (centerPt && centerPt.velocityMs > 0.1) {
        const refReScale = ref.integration.reynoldsMax / Math.max(0.1, ref.vMaxMs);
        const reMax = centerPt.velocityMs * refReScale;
        const ratio = graphicalMethodVelocityRatio(reMax);
        const vPromMs = centerPt.velocityMs * ratio;
        const areaM2 = Math.PI * Math.pow(config.ductDiameterM / 2, 2);
        graphicalUser = {
          vMaxMs: centerPt.velocityMs,
          reMax,
          ratio,
          vPromMs,
          qM3s: vPromMs * areaM2,
        };
      }

      return {
        freqHz,
        ref,
        userPoints,
        centerPt,
        incompleteSeriesCount,
        invertedProfile,
        userRings,
        graphicalUser,
      };
    });
  }, [config, notebook.rows]);

  // Procedural + data coherence audit findings
  const findings = useMemo<AuditFinding[]>(() => {
    const list: AuditFinding[] = [];

    // 1. Zero-check audit at 0 Hz
    const startedNoZero = auditEvents.some((e) => e.code === 'STARTED_WITHOUT_ZERO');
    if (startedNoZero || !zeroChecked) {
      list.push({
        id: 'audit_zero',
        severity: 'error',
        title: 'Cero manométrico inicial (0 Hz) omitido o fuera de secuencia',
        detail: startedNoZero
          ? 'El soplador fue energizado antes de ajustar el cero del manómetro diferencial a 0 Hz.'
          : 'No se accionó el tornillo de ajuste de cero del manómetro a 0 Hz durante la sesión.',
      });
    } else {
      list.push({
        id: 'audit_zero_ok',
        severity: 'ok',
        title: 'Cero del manómetro diferencial verificado a 0 Hz',
        detail: 'Se ajustó el cero con el soplador detenido antes de iniciar las corridas.',
      });
    }

    // 2. Engine runtime audit events (misalignment, unstabilized readings, wrong freq/radius)
    for (const ev of auditEvents) {
      if (ev.code === 'STARTED_WITHOUT_ZERO') continue;
      list.push({
        id: `ev_${ev.code}_${ev.simTimeSec.toFixed(1)}`,
        severity: ev.severity,
        title:
          ev.code === 'STARTED_MISALIGNED_PROBE'
            ? 'Tubo de Pitot desalineado al arrancar'
            : ev.code === 'UNSTABILIZED_READING'
            ? 'Lectura registrada sin estabilizar el menisco'
            : ev.code === 'RECORDED_WITH_BLOWER_OFF'
            ? 'Registro realizado con el soplador apagado'
            : 'Desfase entre instrumento y fila anotada',
        detail: ev.message,
      });
    }

    // 3. Data completeness, 3 replicates, centerline r=0, and physical profile coherence
    const activeFreqs = freqAnalysis.filter((fa) => fa.userPoints.length > 0);
    if (activeFreqs.length === 0) {
      list.push({
        id: 'audit_no_data',
        severity: 'warning',
        title: 'No se registraron lecturas en la hoja de datos',
        detail: 'Registra al menos un barrido radial con 3 series por punto (incluyendo r = 0 cm) para evaluar los métodos.',
      });
    } else {
      const missingCenter = activeFreqs.filter((fa) => !fa.centerPt).map((fa) => `${fa.freqHz} Hz`);
      if (missingCenter.length > 0) {
        list.push({
          id: 'audit_missing_center',
          severity: 'error',
          title: 'Punto central r = 0 cm omitido (requerido para método gráfico y anillos)',
          detail: `Falta registrar Δh en el eje central (r = 0.0 cm) para: ${missingCenter.join(', ')}.`,
        });
      } else {
        list.push({
          id: 'audit_center_ok',
          severity: 'ok',
          title: 'Velocidad máxima en el centro (r = 0 cm) registrada',
          detail: `Se registró el punto central en ${activeFreqs.map((f) => `${f.freqHz} Hz`).join(', ')}.`,
        });
      }

      const incompleteFreqs = activeFreqs
        .filter((fa) => fa.incompleteSeriesCount > 0)
        .map((fa) => `${fa.freqHz} Hz (${fa.incompleteSeriesCount} pts)`);
      if (incompleteFreqs.length > 0) {
        list.push({
          id: 'audit_incomplete_series',
          severity: 'warning',
          title: 'Réplicas incompletas (menos de 3 series por punto)',
          detail: `Completa Serie 1, Serie 2 y Serie 3 en todos los radios medidos: ${incompleteFreqs.join(', ')}.`,
        });
      } else {
        list.push({
          id: 'audit_series_ok',
          severity: 'ok',
          title: '3 series completas por cada radio registrado',
          detail: 'Todas las posiciones radiales anotadas cuentan con sus 3 réplicas de Δh.',
        });
      }

      const invertedFreqs = activeFreqs.filter((fa) => fa.invertedProfile).map((fa) => `${fa.freqHz} Hz`);
      if (invertedFreqs.length > 0) {
        list.push({
          id: 'audit_inverted',
          severity: 'error',
          title: 'Perfil radial físicamente incoherente (Δh pared > Δh centro)',
          detail: `Se detectó mayor presión dinámica cerca de la pared que en r = 0 cm en: ${invertedFreqs.join(', ')}.`,
        });
      }
    }

    return list;
  }, [auditEvents, freqAnalysis, zeroChecked]);

  // SVG chart dimensions for v(r) vs r (-4.2..+4.2 cm)
  const chartW = 580;
  const chartH = 260;
  const padL = 52;
  const padR = 24;
  const padT = 18;
  const padB = 38;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;
  const maxVChart = 48;
  const xForR = (rCm: number) => padL + ((rCm + 4.4) / 8.8) * plotW;
  const yForV = (vMs: number) => padT + (1 - Math.min(maxVChart, Math.max(0, vMs)) / maxVChart) * plotH;

  const totalRecordedRows = Object.keys(recordedPoints).length;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div>
            <div className="font-mono text-xs font-semibold text-sky-700 uppercase">
              IQO071 · Práctica 3 · Modo Revisión y Auditoría
            </div>
            <h1 className="font-display text-xl font-bold text-slate-900">
              Tubo de Pitot en tubería de PVC — Análisis y coherencia experimental
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onReturnToLab}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Volver al laboratorio
            </button>
            <button
              type="button"
              onClick={onNewSession}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Nueva sesión
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-6 py-8">
        {/* 1. Procedural Audit */}
        <section className="rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">1. Auditoría procedimental y coherencia</h2>
              <p className="text-xs text-slate-500">
                Verificación de cero a 0 Hz, estabilización de menisco, 3 réplicas, eje r = 0 cm y perfil simétrico ({totalRecordedRows} capturas en sala).
              </p>
            </div>
          </div>
          <div className="mt-4 space-y-2.5">
            {findings.map((f) => (
              <div
                key={f.id}
                className={`flex items-start gap-3 rounded-md border p-3.5 text-xs ${
                  f.severity === 'error'
                    ? 'border-red-200 bg-red-50/70'
                    : f.severity === 'warning'
                    ? 'border-amber-200 bg-amber-50/70'
                    : 'border-emerald-200 bg-emerald-50/60'
                }`}
              >
                {f.severity === 'error' ? (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                ) : f.severity === 'warning' ? (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                ) : (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                )}
                <div>
                  <div className="font-semibold text-slate-900">{f.title}</div>
                  <p className="mt-0.5 text-slate-700">{f.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 2. Velocity Profile Chart v(r) vs r */}
        <section className="rounded-lg border border-slate-200 bg-white p-6">
          <h2 className="font-display text-base font-bold text-slate-900">
            2. Perfil radial de velocidad v(r) — Referencia teórica vs. puntos anotados
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Líneas continuas: perfil calibrado de referencia para 8, 15, 25 y 38 Hz. Círculos: velocidades invertidas desde tus lecturas Δh (in).
          </p>

          <div className="mt-4 overflow-x-auto">
            <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full max-w-3xl">
              {/* Grid lines */}
              {[0, 10, 20, 30, 40].map((v) => (
                <g key={v}>
                  <line x1={padL} y1={yForV(v)} x2={chartW - padR} y2={yForV(v)} stroke="#e2e8f0" strokeWidth={1} />
                  <text x={padL - 8} y={yForV(v) + 4} textAnchor="end" fontSize={10} fill="#64748b" fontFamily="monospace">
                    {v}
                  </text>
                </g>
              ))}
              {[-4.2, -2.0, 0, 2.0, 4.2].map((r) => (
                <g key={r}>
                  <line
                    x1={xForR(r)}
                    y1={padT}
                    x2={xForR(r)}
                    y2={chartH - padB}
                    stroke={r === 0 ? '#94a3b8' : '#e2e8f0'}
                    strokeDasharray={r === 0 ? '4 3' : undefined}
                    strokeWidth={1}
                  />
                  <text x={xForR(r)} y={chartH - padB + 15} textAnchor="middle" fontSize={10} fill="#64748b" fontFamily="monospace">
                    {r > 0 ? `+${r}` : r}
                  </text>
                </g>
              ))}

              {/* Reference curves */}
              {PITOT_FREQUENCIES_HZ.map((fHz) => {
                const pts = PITOT_RADII_CM.map((r) => {
                  const v = evaluatePitotVelocityProfileMs(fHz, r, config, 1);
                  return `${xForR(r).toFixed(1)},${yForV(v).toFixed(1)}`;
                }).join(' ');
                return (
                  <polyline
                    key={`curve_${fHz}`}
                    fill="none"
                    stroke={FREQ_COLORS[fHz]}
                    strokeWidth={2}
                    strokeOpacity={0.75}
                    points={pts}
                  />
                );
              })}

              {/* User logged points */}
              {freqAnalysis.map((fa) =>
                fa.userPoints.map((pt) => (
                  <circle
                    key={`pt_${fa.freqHz}_${pt.radioCm}`}
                    cx={xForR(pt.radioCm)}
                    cy={yForV(pt.velocityMs)}
                    r={4}
                    fill={FREQ_COLORS[fa.freqHz]}
                    stroke="#ffffff"
                    strokeWidth={1.5}
                  />
                )),
              )}

              {/* Axis labels */}
              <text x={padL + plotW / 2} y={chartH - 6} textAnchor="middle" fontSize={11} fill="#334155" fontWeight={600}>
                Posición radial r (cm) · Di = {(config.ductDiameterM * 100).toFixed(1)} cm
              </text>
              <text
                x={14}
                y={padT + plotH / 2}
                textAnchor="middle"
                fontSize={11}
                fill="#334155"
                fontWeight={600}
                transform={`rotate(-90 14 ${padT + plotH / 2})`}
              >
                Velocidad v (m/s)
              </text>
            </svg>
          </div>

          <div className="mt-3 flex flex-wrap gap-4 text-xs">
            {PITOT_FREQUENCIES_HZ.map((fHz) => (
              <span key={fHz} className="inline-flex items-center gap-1.5 font-mono text-slate-700">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: FREQ_COLORS[fHz] }} />
                {fHz} Hz
              </span>
            ))}
          </div>
        </section>

        {/* 3. Concentric Rings vs. Graphical Method Comparison Table */}
        <section className="rounded-lg border border-slate-200 bg-white p-6">
          <h2 className="font-display text-base font-bold text-slate-900">
            3. Comparación de métodos del curso: Anillos concéntricos vs. Método gráfico
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Contraste entre las curvas de referencia (8, 15, 25 y 38 Hz) y los cálculos derivados de tus lecturas manuales.
          </p>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-300 bg-slate-50 text-left text-[11px] font-semibold text-slate-700">
                  <th className="px-3 py-2">Frecuencia</th>
                  <th className="px-3 py-2 font-mono">v_max ref (m/s)</th>
                  <th className="px-3 py-2 font-mono">Δh(0) ref (in)</th>
                  <th className="px-3 py-2 font-mono">v_prom ref (m/s)</th>
                  <th className="px-3 py-2 font-mono">Q ref (m³/s)</th>
                  <th className="px-3 py-2 font-mono">Anillos alumno Q (m³/s)</th>
                  <th className="px-3 py-2 font-mono">Gráfico alumno (r=0) Q</th>
                </tr>
              </thead>
              <tbody>
                {freqAnalysis.map((fa) => (
                  <tr key={fa.freqHz} className="border-b border-slate-200">
                    <td className="px-3 py-2 font-mono font-bold text-slate-900">{fa.freqHz} Hz</td>
                    <td className="px-3 py-2 font-mono">{fa.ref.vMaxMs.toFixed(2)}</td>
                    <td className="px-3 py-2 font-mono">{fa.ref.deltaHMaxIn.toFixed(2)}</td>
                    <td className="px-3 py-2 font-mono">{fa.ref.integration.vPromMs.toFixed(2)}</td>
                    <td className="px-3 py-2 font-mono">{fa.ref.integration.totalFlowM3s.toFixed(4)}</td>
                    <td className="px-3 py-2 font-mono">
                      {fa.userRings ? (
                        <span className="font-semibold text-sky-800">
                          {fa.userRings.totalFlowM3s.toFixed(4)} ({fa.userRings.vPromMs.toFixed(2)} m/s)
                        </span>
                      ) : (
                        <span className="text-slate-400">Sin barrido suficiente</span>
                      )}
                    </td>
                    <td className="px-3 py-2 font-mono">
                      {fa.graphicalUser ? (
                        <span className="font-semibold text-emerald-800">
                          {fa.graphicalUser.qM3s.toFixed(4)} (v_max={fa.graphicalUser.vMaxMs.toFixed(2)})
                        </span>
                      ) : (
                        <span className="text-slate-400">Sin r = 0 cm</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* 4. Automated SI Physics Verification */}
        <section className="rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                4. Verificación numérica del motor físico (SI)
              </h2>
              <p className="text-xs text-slate-500">
                Comprueba simetría del perfil, inversión de Pitot, calibración en las 4 frecuencias y conservación de área en anillos.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setVerificationResults(runPitotPhysicsVerification(config))}
              className="inline-flex items-center gap-1.5 rounded-md bg-sky-700 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-800 cursor-pointer"
            >
              <Play className="h-3.5 w-3.5" />
              Ejecutar verificación SI
            </button>
          </div>

          {verificationResults && (
            <div className="mt-4 space-y-2">
              {verificationResults.map((res) => (
                <div
                  key={res.id}
                  className={`flex items-start gap-2.5 rounded border p-3 text-xs ${
                    res.passed ? 'border-emerald-200 bg-emerald-50/60' : 'border-red-200 bg-red-50/70'
                  }`}
                >
                  {res.passed ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  )}
                  <div>
                    <div className="font-semibold text-slate-900">{res.name}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-600">{res.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
