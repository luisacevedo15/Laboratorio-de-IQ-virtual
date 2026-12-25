import React, { useMemo, useState } from 'react';
import {
  PumpAuditEvent,
  PumpNotebookData,
  PumpRecordedRunTruth,
  PumpSimConfig,
  PumpValveId,
} from '../sim/pumps/config';
import { solvePumpOperatingPoint } from '../sim/pumps/physics';
import { runPumpPhysicsVerification } from '../sim/pumps/verify';
import { VerificationTestResult } from '../sim/verify';
import { AlertTriangle, ArrowLeft, CheckCircle2, Play, RotateCcw, XCircle } from 'lucide-react';

interface PumpReviewModeProps {
  config: PumpSimConfig;
  notebook: PumpNotebookData;
  recordedRuns: Record<string, PumpRecordedRunTruth>;
  auditEvents: PumpAuditEvent[];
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

export const PumpReviewMode: React.FC<PumpReviewModeProps> = ({
  config,
  notebook,
  recordedRuns,
  auditEvents,
  onReturnToLab,
  onNewSession,
}) => {
  const [verificationResults, setVerificationResults] = useState<VerificationTestResult[] | null>(null);

  // Theoretical reference H-Q and Efficiency-Q curves for Series and Parallel
  const referenceCurves = useMemo(() => {
    const throttles = [0.05, 0.18, 0.28, 0.4, 0.55, 0.72, 0.88, 1.0];
    const mk = (isSeries: boolean) =>
      throttles.map((th) => {
        const valves: Record<PumpValveId, number> = isSeries
          ? { V_SUC1: 1, V_SUC2: 0, V_SERIE: 1, V_PAR1: 0, V_ESTRANG: th, V_CEBADO: 0, V_DREN: 1 }
          : { V_SUC1: 1, V_SUC2: 1, V_SERIE: 0, V_PAR1: 1, V_ESTRANG: th, V_CEBADO: 0, V_DREN: 1 };
        const op = solvePumpOperatingPoint(valves, true, true, true, config);
        return { qLs: op.flowRateM3s * 1000, hM: op.hUsefulM, eff: op.efficiencyPct };
      });
    return { serie: mk(true), paralelo: mk(false) };
  }, [config]);

  // Analyze logged rows for measurement coherence & procedural completeness
  const rowAnalyses = useMemo(() => {
    return notebook.rows.map((row) => {
      const truth = recordedRuns[row.id];
      const vM3 = parseNum(row.volumenM3) ?? config.referenceVolumeM3;
      const t1 = parseNum(row.t1s);
      const t2 = parseNum(row.t2s);
      const t3 = parseNum(row.t3s);
      const times = [t1, t2, t3].filter((t): t is number => t !== null && t > 0);
      const tMean = times.length > 0 ? times.reduce((a, b) => a + b, 0) / times.length : null;
      const userQLs = tMean !== null && tMean > 0 ? (vM3 / tMean) * 1000 : null;
      const userH = parseNum(row.hUsefulM);
      const userBhp = parseNum(row.bhpKw);
      const userHph = parseNum(row.hphKw);
      const userNpshD = parseNum(row.npshDispM);
      const userNpshR = parseNum(row.npshReqM);
      const userPSuc = parseNum(row.pSuccionKpa);
      const userPDesc = parseNum(row.pDescargaKpa);
      const hasAnyData =
        times.length > 0 ||
        userPSuc !== null ||
        userPDesc !== null ||
        userH !== null ||
        userBhp !== null;

      return {
        row,
        truth,
        timesCount: times.length,
        tMean,
        userQLs,
        userH,
        userBhp,
        userHph,
        userNpshD,
        userNpshR,
        userPSuc,
        userPDesc,
        hasAnyData,
      };
    });
  }, [notebook.rows, recordedRuns, config.referenceVolumeM3]);

  // Procedural & coherence audit checklist
  const auditFindings = useMemo<AuditFinding[]>(() => {
    const out: AuditFinding[] = [];

    // 1. Runtime engine violations (dry start, invalid valve config, closed discharge, unstabilized, cavitation)
    for (const ev of auditEvents) {
      out.push({
        id: ev.id,
        severity: ev.severity,
        title:
          ev.code === 'DRY_START'
            ? 'Arranque en seco (sin cebado)'
            : ev.code === 'INVALID_VALVE_CONFIG'
            ? 'Configuración de válvulas inválida'
            : ev.code === 'CLOSED_DISCHARGE'
            ? 'Válvula de descarga cerrada'
            : ev.code === 'UNSTABILIZED_READING'
            ? 'Lectura tomada sin estabilizar'
            : 'Régimen de cavitación detectado',
        detail: `${ev.message} (t_sim = ${ev.simTimeSec.toFixed(1)} s)`,
      });
    }

    // 2. Check series & parallel coverage
    const activeRows = rowAnalyses.filter((r) => r.hasAnyData);
    const serieRows = activeRows.filter((r) => r.row.configuracion === 'serie');
    const parRows = activeRows.filter((r) => r.row.configuracion === 'paralelo');

    if (serieRows.length < 2) {
      out.push({
        id: 'audit_missing_serie',
        severity: 'error',
        title: 'Corridas insuficientes en SERIE',
        detail: `Solo se registraron ${serieRows.length} corrida(s) en serie. Se requieren al menos 2–4 puntos de estrangulamiento.`,
      });
    }
    if (parRows.length < 2) {
      out.push({
        id: 'audit_missing_par',
        severity: 'error',
        title: 'Corridas insuficientes en PARALELO',
        detail: `Solo se registraron ${parRows.length} corrida(s) en paralelo. Reconfigura válvulas y registra al menos 2–4 puntos.`,
      });
    }

    // 3. Check 3 time replicates (t1, t2, t3) per logged run
    const missingReps = activeRows.filter((r) => r.timesCount < 3);
    if (missingReps.length > 0) {
      out.push({
        id: 'audit_replicates',
        severity: 'error',
        title: 'Réplicas de tiempo incompletas (t1, t2, t3)',
        detail: `Faltan réplicas de aforo en: ${missingReps.map((r) => `${r.row.configuracion.toUpperCase()} #${r.row.corrida}`).join(', ')}.`,
      });
    }

    // 4. Check NPSH_d vs NPSH_r contrast
    const missingNpsh = activeRows.filter((r) => r.userNpshD === null || r.userNpshR === null);
    if (activeRows.length === 0 || missingNpsh.length > 0) {
      out.push({
        id: 'audit_npsh_missing',
        severity: 'error',
        title: 'Sin contraste de cavitación (NPSH_d vs. NPSH_r)',
        detail:
          activeRows.length === 0
            ? 'No se han registrado valores de NPSH_d ni NPSH_r en la hoja de Datos.'
            : `Falta registrar NPSH_d y/o NPSH_r en: ${missingNpsh.map((r) => `${r.row.configuracion.toUpperCase()} #${r.row.corrida}`).join(', ')}.`,
      });
    }

    // 5. Check arrangement mismatch (logged as serie while manifold was parallel or vice versa)
    const wrongTopo = activeRows.filter(
      (r) =>
        r.truth &&
        r.truth.arrangementActual !== r.row.configuracion &&
        r.truth.arrangementActual !== 'detenida',
    );
    if (wrongTopo.length > 0) {
      out.push({
        id: 'audit_topo_mismatch',
        severity: 'error',
        title: 'Inconsistencia entre configuración anotada y válvulas reales',
        detail: wrongTopo
          .map(
            (r) =>
              `${r.row.configuracion.toUpperCase()} #${r.row.corrida} fue tomada en estado "${r.truth?.arrangementActual}"`,
          )
          .join('; '),
      });
    }

    if (out.length === 0) {
      out.push({
        id: 'audit_clean',
        severity: 'ok',
        title: 'Procedimiento experimental conforme',
        detail:
          'Cebado correcto, operación válida en serie y paralelo, lecturas estabilizadas, 3 réplicas de aforo y verificación de NPSH completada.',
      });
    }

    return out;
  }, [auditEvents, rowAnalyses]);

  // SVG H-Q Chart scaling
  const svgW = 760;
  const svgH = 290;
  const padL = 58;
  const padR = 26;
  const padT = 22;
  const padB = 42;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const maxQ = Math.max(
    4.5,
    ...referenceCurves.paralelo.map((p) => p.qLs),
    ...rowAnalyses.map((r) => r.userQLs ?? 0),
  );
  const maxH = Math.max(
    30,
    ...referenceCurves.serie.map((p) => p.hM),
    ...rowAnalyses.map((r) => r.userH ?? 0),
  );
  const mapX = (qLs: number) => padL + (qLs / maxQ) * plotW;
  const mapY = (hM: number) => padT + ((maxH - hM) / maxH) * plotH;

  const serieLine = referenceCurves.serie.map((p) => `${mapX(p.qLs).toFixed(1)},${mapY(p.hM).toFixed(1)}`).join(' ');
  const parLine = referenceCurves.paralelo.map((p) => `${mapX(p.qLs).toFixed(1)},${mapY(p.hM).toFixed(1)}`).join(' ');

  const errorCount = auditFindings.filter((f) => f.severity === 'error').length;
  const warnCount = auditFindings.filter((f) => f.severity === 'warning').length;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-6 px-6 py-4">
          <div className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Revisión de Práctica 2 · Bombas Centrífugas (IQO071)
          </div>
          <div className="hidden md:flex items-center gap-3 text-xs text-slate-500">
            <span>T_agua {config.waterTempC.toFixed(1)} °C</span>
            <span aria-hidden="true">·</span>
            <span>P_atm {config.pAtmMmHg} mmHg</span>
            <span aria-hidden="true">·</span>
            <span>V_ref {config.referenceVolumeM3.toFixed(3)} m³</span>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onReturnToLab}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Volver a la sala
            </button>
            <button
              type="button"
              onClick={onNewSession}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Nueva configuración
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-6 py-8">
        {/* Section 1: Procedural & Safety Audit */}
        <section className="rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Auditoría procedimental y seguridad hidráulica
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Evalúa cebado previo, alineación de válvulas serie/paralelo, estabilización, réplicas t1–t3 y verificación de NPSH.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs font-mono font-semibold">
              <span className="rounded bg-rose-50 px-2.5 py-1 text-rose-700">{errorCount} errores</span>
              <span className="rounded bg-amber-50 px-2.5 py-1 text-amber-800">{warnCount} alertas</span>
            </div>
          </div>

          <div className="mt-4 divide-y divide-slate-100">
            {auditFindings.map((f) => (
              <div key={f.id} className="flex items-start gap-3 py-3">
                {f.severity === 'ok' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                ) : f.severity === 'warning' ? (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                ) : (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                )}
                <div>
                  <p className="text-sm font-semibold text-slate-900">{f.title}</p>
                  <p className="mt-0.5 text-xs text-slate-600">{f.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Section 2: Characteristic Curves H vs Q (Series & Parallel) */}
        <section className="rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Curvas características H vs. Q (Serie y Paralelo)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Curvas simuladas del banco (líneas continuas) frente a puntos anotados en tu tablilla.
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-0.5 w-5 bg-amber-600" /> Serie (real)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-0.5 w-5 bg-emerald-600" /> Paralelo (real)
              </span>
            </div>
          </div>

          <div className="mt-4 overflow-x-auto">
            <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full min-w-[600px] max-h-[310px]" role="img" aria-label="Curvas H vs Q">
              {[0, 0.25, 0.5, 0.75, 1].map((f) => {
                const yVal = maxH * f;
                const yPx = mapY(yVal);
                return (
                  <g key={f}>
                    <line x1={padL} y1={yPx} x2={svgW - padR} y2={yPx} stroke="#e2e8f0" strokeWidth="1" />
                    <text x={padL - 8} y={yPx + 4} textAnchor="end" fontSize="10" fill="#64748b" fontFamily="IBM Plex Mono, monospace">
                      {yVal.toFixed(0)}
                    </text>
                  </g>
                );
              })}
              {[0, 0.25, 0.5, 0.75, 1].map((f) => {
                const qVal = maxQ * f;
                const xPx = mapX(qVal);
                return (
                  <g key={f}>
                    <line x1={xPx} y1={padT} x2={xPx} y2={svgH - padB} stroke="#f1f5f9" strokeWidth="1" />
                    <text x={xPx} y={svgH - padB + 15} textAnchor="middle" fontSize="10" fill="#64748b" fontFamily="IBM Plex Mono, monospace">
                      {qVal.toFixed(1)}
                    </text>
                  </g>
                );
              })}
              <line x1={padL} y1={padT} x2={padL} y2={svgH - padB} stroke="#475569" strokeWidth="1.2" />
              <line x1={padL} y1={svgH - padB} x2={svgW - padR} y2={svgH - padB} stroke="#475569" strokeWidth="1.2" />

              <polyline fill="none" stroke="#d97706" strokeWidth="2.4" points={serieLine} />
              <polyline fill="none" stroke="#059669" strokeWidth="2.4" points={parLine} />

              {rowAnalyses.map((r) => {
                if (r.userQLs === null || r.userH === null) return null;
                const col = r.row.configuracion === 'serie' ? '#b45309' : '#047857';
                return (
                  <circle
                    key={r.row.id}
                    cx={mapX(r.userQLs)}
                    cy={mapY(r.userH)}
                    r={5}
                    fill={col}
                    stroke="#ffffff"
                    strokeWidth="1.5"
                  />
                );
              })}

              <text x={svgW / 2} y={svgH - 6} textAnchor="middle" fontSize="11" fill="#475569">
                Caudal Q (L/s)
              </text>
              <text
                x={16}
                y={svgH / 2}
                textAnchor="middle"
                fontSize="11"
                fill="#475569"
                transform={`rotate(-90 16 ${svgH / 2})`}
              >
                Altura útil H (m)
              </text>
            </svg>
          </div>
        </section>

        {/* Section 3: Measurement Coherence Table */}
        <section className="rounded-lg border border-slate-200 bg-white p-6">
          <h2 className="font-display text-base font-bold text-slate-900">
            Coherencia de mediciones registradas vs. referencia simulada
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Compara cada corrida anotada con la instantánea real capturada al momento de escribir en la tablilla.
          </p>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs font-mono tabular-nums">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-2.5 py-2">Corrida</th>
                  <th className="px-2.5 py-2">Estado real</th>
                  <th className="px-2.5 py-2">Q real / tuyo (L/s)</th>
                  <th className="px-2.5 py-2">H real / tuyo (m)</th>
                  <th className="px-2.5 py-2">BHP real / tuyo (kW)</th>
                  <th className="px-2.5 py-2">HPH real (kW)</th>
                  <th className="px-2.5 py-2">η real (%)</th>
                  <th className="px-2.5 py-2">NPSH_d / NPSH_r (m)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rowAnalyses.map((r) => {
                  const t = r.truth;
                  return (
                    <tr key={r.row.id} className="hover:bg-slate-50">
                      <td className="px-2.5 py-2 font-semibold text-slate-900">
                        {r.row.configuracion.toUpperCase()} #{r.row.corrida}
                      </td>
                      <td className="px-2.5 py-2 text-slate-600">
                        {t ? `${t.arrangementActual}${t.stabilized ? '' : ' (inest.)'}` : 'sin captura'}
                      </td>
                      <td className="px-2.5 py-2">
                        {t ? (t.flowRateM3s * 1000).toFixed(2) : '—'} / {r.userQLs !== null ? r.userQLs.toFixed(2) : '—'}
                      </td>
                      <td className="px-2.5 py-2">
                        {t ? t.hUsefulM.toFixed(2) : '—'} / {r.userH !== null ? r.userH.toFixed(2) : '—'}
                      </td>
                      <td className="px-2.5 py-2">
                        {t ? t.bhpKw.toFixed(3) : '—'} / {r.userBhp !== null ? r.userBhp.toFixed(3) : '—'}
                      </td>
                      <td className="px-2.5 py-2">{t ? t.hphKw.toFixed(3) : '—'}</td>
                      <td className="px-2.5 py-2">{t ? `${t.efficiencyPct.toFixed(1)}%` : '—'}</td>
                      <td className="px-2.5 py-2">
                        {t ? `${t.npshDispM.toFixed(2)} / ${t.npshReqM.toFixed(2)}` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Section 4: Automated Numerical Verification Suite */}
        <section className="rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Verificación numérica del motor de bombas (SI)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Verifica curvas serie/paralelo, balance de Bernoulli en manómetros, potencias BHP/HPH, eficiencia y umbral NPSH.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setVerificationResults(runPumpPhysicsVerification(config))}
              className="inline-flex items-center gap-2 rounded-md bg-sky-700 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-800 whitespace-nowrap cursor-pointer"
            >
              <Play className="h-3.5 w-3.5" />
              Ejecutar verificación de bombas
            </button>
          </div>

          {verificationResults && (
            <div className="mt-5 divide-y divide-slate-100 border-t border-slate-200">
              {verificationResults.map((res) => (
                <div key={res.id} className="flex items-start justify-between gap-4 py-3">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      {res.passed ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                      ) : (
                        <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
                      )}
                      <span>{res.name}</span>
                    </div>
                    <p className="mt-1 pl-6 font-mono text-xs text-slate-600">{res.detail}</p>
                  </div>
                  <span
                    className={`shrink-0 font-mono text-xs font-semibold ${
                      res.passed ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {res.passed ? 'OK' : 'FALLO'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
