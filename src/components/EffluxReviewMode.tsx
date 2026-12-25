import React, { useMemo, useState } from 'react';
import {
  EFFLUX_INTERVALS,
  EFFLUX_TANK_IDS,
  EFFLUX_TANKS,
  EFFLUX_TUBE_IDS,
  EFFLUX_TUBES,
  EffluxAuditEvent,
  effluxComboKey,
  EffluxNotebookData,
  EffluxRunTruth,
  EffluxSimConfig,
  TankId,
  TubeId,
} from '../sim/efflux/config';
import {
  continuityVelocityMs,
  effluxReynoldsNumber,
  evaluateEffluxReferenceSummary,
} from '../sim/efflux/physics';
import { runEffluxPhysicsVerification } from '../sim/efflux/verify';
import { VerificationTestResult } from '../sim/verify';
import { AlertTriangle, ArrowLeft, CheckCircle2, Play, RotateCcw, XCircle } from 'lucide-react';

interface EffluxReviewModeProps {
  config: EffluxSimConfig;
  notebook: EffluxNotebookData;
  recordedRuns: Record<string, EffluxRunTruth>;
  auditEvents: EffluxAuditEvent[];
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

export const EffluxReviewMode: React.FC<EffluxReviewModeProps> = ({
  config,
  notebook,
  recordedRuns,
  auditEvents,
  onReturnToLab,
  onNewSession,
}) => {
  const [verificationResults, setVerificationResults] = useState<VerificationTestResult[] | null>(null);

  // Determine combos where the student wrote at least one number
  const comboStats = useMemo(() => {
    const combos: Array<{
      tankId: TankId;
      tubeId: TubeId;
      key: string;
      filledCount: number;
      dtByIdx: Array<number | null>;
      tAcumByIdx: Array<number | null>;
      nonMonotonic: boolean;
      totalUserSec: number | null;
      ref: ReturnType<typeof evaluateEffluxReferenceSummary>;
    }> = [];

    for (const tankId of EFFLUX_TANK_IDS) {
      for (const tubeId of EFFLUX_TUBE_IDS) {
        const key = effluxComboKey(tankId, tubeId);
        const rows = notebook.rows.filter((r) => r.tanque === tankId && r.tubo === tubeId);
        const dtByIdx: Array<number | null> = [];
        const tAcumByIdx: Array<number | null> = [];
        let filledCount = 0;

        EFFLUX_INTERVALS.forEach((iv, idx) => {
          const row = rows.find((r) => r.intervaloCm === iv.id);
          const rawDt = row ? parseNum(row.dtS) : null;
          const rawAcum = row ? parseNum(row.tAcumS) : null;
          let dt = rawDt;
          // If student only entered t_acum, derive partial Δt cleanly for analysis
          if (dt === null && rawAcum !== null) {
            const prevAcum = idx === 0 ? 0 : tAcumByIdx[idx - 1];
            if (prevAcum !== null && rawAcum > prevAcum) {
              dt = rawAcum - prevAcum;
            }
          }
          let tAcum = rawAcum;
          if (tAcum === null && dt !== null) {
            const prevAcum = idx === 0 ? 0 : tAcumByIdx[idx - 1];
            if (prevAcum !== null) {
              tAcum = prevAcum + dt;
            }
          }
          if (rawDt !== null || rawAcum !== null) filledCount++;
          dtByIdx.push(dt !== null && dt > 0 ? dt : null);
          tAcumByIdx.push(tAcum !== null && tAcum > 0 ? tAcum : null);
        });

        // Check monotonicity: Δt must NOT decrease as H falls (allow tiny 2% human stopwatch jitter)
        let nonMonotonic = false;
        let lastValidDt: number | null = null;
        for (const dt of dtByIdx) {
          if (dt !== null) {
            if (lastValidDt !== null && dt < lastValidDt * 0.96) {
              nonMonotonic = true;
            }
            lastValidDt = dt;
          }
        }

        const allSixDt = dtByIdx.every((v) => v !== null);
        const totalUserSec =
          tAcumByIdx[5] ??
          (allSixDt ? dtByIdx.reduce<number>((acc, v) => acc + (v ?? 0), 0) : null);

        combos.push({
          tankId,
          tubeId,
          key,
          filledCount,
          dtByIdx,
          tAcumByIdx,
          nonMonotonic,
          totalUserSec,
          ref: evaluateEffluxReferenceSummary(tankId, tubeId, config),
        });
      }
    }
    return combos;
  }, [config, notebook.rows]);

  const activeUserCombos = useMemo(
    () => comboStats.filter((c) => c.filledCount > 0),
    [comboStats],
  );

  const defaultSelected = activeUserCombos[0] ?? comboStats[0];
  const [selectedTankId, setSelectedTankId] = useState<TankId>(defaultSelected.tankId);
  const [selectedTubeId, setSelectedTubeId] = useState<TubeId>(defaultSelected.tubeId);

  const selectedCombo = useMemo(
    () =>
      comboStats.find((c) => c.tankId === selectedTankId && c.tubeId === selectedTubeId) ??
      comboStats[0],
    [comboStats, selectedTankId, selectedTubeId],
  );

  // Procedural & data coherence audit
  const findings = useMemo<AuditFinding[]>(() => {
    const list: AuditFinding[] = [];

    // 1. Runtime procedural errors from engine
    const fillOpenErr = auditEvents.filter((e) => e.code === 'DRAINED_WITH_FILL_OPEN');
    const not30Err = auditEvents.filter((e) => e.code === 'DRAINED_NOT_AT_30CM');
    const agitatedWarn = auditEvents.filter((e) => e.code === 'DRAINED_WHILE_AGITATED');
    const lateStopWarn = auditEvents.filter((e) => e.code === 'STOPWATCH_LATE_START');

    if (fillOpenErr.length > 0) {
      list.push({
        id: 'audit_fill_open',
        severity: 'error',
        title: 'Vaciado iniciado con la llave de llenado abierta',
        detail: fillOpenErr.map((e) => e.message).join(' '),
      });
    } else {
      list.push({
        id: 'audit_fill_ok',
        severity: 'ok',
        title: 'Llave de llenado cerrada durante el drenaje',
        detail: 'No se detectaron descargas con aporte simultáneo de agua.',
      });
    }

    if (not30Err.length > 0) {
      list.push({
        id: 'audit_not_30',
        severity: 'error',
        title: 'Nivel inicial distinto de H₀ = 30.0 cm',
        detail: not30Err.map((e) => e.message).join(' '),
      });
    } else if (Object.keys(recordedRuns).length > 0) {
      list.push({
        id: 'audit_30_ok',
        severity: 'ok',
        title: 'Enrase correcto en H₀ = 30.0 cm',
        detail: 'Las corridas ejecutadas partieron correctamente desde H₀ ≈ 30 cm.',
      });
    }

    if (agitatedWarn.length > 0) {
      list.push({
        id: 'audit_agitated',
        severity: 'warning',
        title: 'Descarga abierta con la superficie aún agitada',
        detail: agitatedWarn.map((e) => e.message).join(' '),
      });
    }

    if (lateStopWarn.length > 0) {
      list.push({
        id: 'audit_late_sw',
        severity: 'warning',
        title: 'Cronómetro iniciado tarde respecto a la descarga',
        detail: lateStopWarn.map((e) => e.message).join(' '),
      });
    }

    // 2. Data completeness & physical monotonicity checks
    if (activeUserCombos.length === 0) {
      list.push({
        id: 'audit_no_data',
        severity: 'warning',
        title: 'No se registraron tiempos en la tablilla de Datos',
        detail:
          'Anota al menos una corrida completa de 6 tramos (30–25 hasta 05–00 cm) para contrastar V_exp, Re, Bird–Crosby y Ocón–Tojo.',
      });
    } else {
      const incomplete = activeUserCombos.filter((c) => c.filledCount < 6);
      if (incomplete.length > 0) {
        list.push({
          id: 'audit_incomplete',
          severity: 'warning',
          title: 'Intervalos de 5 cm omitidos en corridas registradas',
          detail: `Completa los 6 tramos (30–25 a 05–00 cm) en: ${incomplete
            .map((c) => `T${c.tankId}·Tubo ${c.tubeId} (${c.filledCount}/6)`)
            .join(', ')}.`,
        });
      } else {
        list.push({
          id: 'audit_complete_ok',
          severity: 'ok',
          title: 'Corridas completas de 6 intervalos de 5 cm',
          detail: `Todas las combinaciones anotadas (${activeUserCombos
            .map((c) => `T${c.tankId}·Tubo ${c.tubeId}`)
            .join(', ')}) cubren de 30 a 0 cm.`,
        });
      }

      const nonMono = activeUserCombos.filter((c) => c.nonMonotonic);
      if (nonMono.length > 0) {
        list.push({
          id: 'audit_non_mono',
          severity: 'error',
          title: 'Tiempos decrecientes al bajar H (físicamente incoherente)',
          detail: `En ${nonMono
            .map((c) => `Tanque ${c.tankId} · Tubo ${c.tubeId}`)
            .join(', ')} se anotó un Δt menor a menor altura H. Al reducirse la carga hidrostática, la velocidad baja y Δt debe aumentar.`,
        });
      } else {
        list.push({
          id: 'audit_mono_ok',
          severity: 'ok',
          title: 'Monotonía física coherente (Δt creciente al descender H)',
          detail: 'Los tiempos parciales aumentan progresivamente conforme cae la carga hidrostática.',
        });
      }
    }

    return list;
  }, [auditEvents, activeUserCombos, recordedRuns]);

  // SVG chart: H(t) from 30 cm down to 0 cm for selected (Tank, Tube)
  const chartW = 600;
  const chartH = 260;
  const padL = 52;
  const padR = 24;
  const padT = 18;
  const padB = 38;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const maxTChart = useMemo(() => {
    const refMax = Math.max(
      selectedCombo.ref.totalExpSec,
      selectedCombo.ref.totalOconTojoSec,
      selectedCombo.ref.totalBirdCrosbySec,
      selectedCombo.totalUserSec ?? 0,
    );
    return Math.max(10, Math.ceil((refMax * 1.1) / 10) * 10);
  }, [selectedCombo]);

  const xForT = (tSec: number) => padL + (Math.min(maxTChart, Math.max(0, tSec)) / maxTChart) * plotW;
  const yForH = (hCm: number) => padT + (1 - Math.min(30, Math.max(0, hCm)) / 30) * plotH;

  const buildPolyline = (points: Array<[number, number]>) =>
    points.map(([t, h]) => `${xForT(t).toFixed(1)},${yForH(h).toFixed(1)}`).join(' ');

  const refExpLine = buildPolyline([
    [0, 30],
    ...selectedCombo.ref.intervals.map((iv): [number, number] => [iv.tAcumExpSec, iv.hEndCm]),
  ]);
  const refBcLine = buildPolyline([
    [0, 30],
    ...selectedCombo.ref.intervals.map((iv): [number, number] => [iv.tAcumBirdCrosbySec, iv.hEndCm]),
  ]);
  const refOtLine = buildPolyline([
    [0, 30],
    ...selectedCombo.ref.intervals.map((iv): [number, number] => [iv.tAcumOconTojoSec, iv.hEndCm]),
  ]);

  const userChartPts = EFFLUX_INTERVALS.map((iv, idx) => ({
    hCm: iv.hEndCm,
    tSec: selectedCombo.tAcumByIdx[idx],
  })).filter((p): p is { hCm: number; tSec: number } => p.tSec !== null);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div>
            <div className="font-mono text-xs font-semibold text-sky-700 uppercase">
              IQO071 · Práctica 4 · Modo Revisión y Auditoría
            </div>
            <h1 className="font-display text-xl font-bold text-slate-900">
              Tiempo de escurrimiento — Contrastación experimental, Bird–Crosby y Ocón–Tojo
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
          <h2 className="font-display text-base font-bold text-slate-900">
            1. Auditoría procedimental y coherencia experimental
          </h2>
          <p className="text-xs text-slate-500">
            Control de llave de llenado, enrase en H₀ = 30.0 cm, reposo superficial, inicio de cronómetro y monotonía de Δt ({Object.keys(recordedRuns).length} corridas ejecutadas en sala).
          </p>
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

        {/* 2. H(t) Curve Chart & Tank/Tube Inspector */}
        <section className="rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                2. Curva de vaciado H(t) — Experimental vs. Bird–Crosby y Ocón–Tojo
              </h2>
              <p className="text-xs text-slate-500">
                Selecciona tanque y tubo para contrastar el perfil no lineal de vaciado y los tiempos por tramo de 5 cm.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded bg-slate-100 p-0.5 text-xs">
                {EFFLUX_TANK_IDS.map((tId) => (
                  <button
                    key={tId}
                    type="button"
                    onClick={() => setSelectedTankId(tId)}
                    className={`rounded px-2.5 py-1 font-semibold cursor-pointer ${
                      selectedTankId === tId ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    T{tId}
                  </button>
                ))}
              </div>
              <div className="flex rounded bg-slate-100 p-0.5 text-xs">
                {EFFLUX_TUBE_IDS.map((uId) => (
                  <button
                    key={uId}
                    type="button"
                    onClick={() => setSelectedTubeId(uId)}
                    className={`rounded px-2 py-1 font-mono font-semibold cursor-pointer ${
                      selectedTubeId === uId ? 'bg-sky-700 text-white' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Tubo {uId}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-7 overflow-x-auto">
              <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full max-w-2xl">
                {[0, 5, 10, 15, 20, 25, 30].map((hCm) => (
                  <g key={hCm}>
                    <line x1={padL} y1={yForH(hCm)} x2={chartW - padR} y2={yForH(hCm)} stroke="#e2e8f0" strokeWidth={1} />
                    <text x={padL - 8} y={yForH(hCm) + 4} textAnchor="end" fontSize={10} fill="#64748b" fontFamily="monospace">
                      {hCm}
                    </text>
                  </g>
                ))}
                {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                  const tVal = frac * maxTChart;
                  return (
                    <g key={frac}>
                      <line x1={xForT(tVal)} y1={padT} x2={xForT(tVal)} y2={chartH - padB} stroke="#e2e8f0" strokeWidth={1} />
                      <text x={xForT(tVal)} y={chartH - padB + 15} textAnchor="middle" fontSize={10} fill="#64748b" fontFamily="monospace">
                        {tVal.toFixed(0)}s
                      </text>
                    </g>
                  );
                })}

                {/* Bird-Crosby dashed theoretical curve */}
                <polyline fill="none" stroke="#0d9488" strokeWidth={2} strokeDasharray="6 4" points={refBcLine} />
                {/* Ocón-Tojo curve */}
                <polyline fill="none" stroke="#d97706" strokeWidth={1.8} strokeDasharray="3 3" points={refOtLine} />
                {/* Experimental reference curve */}
                <polyline fill="none" stroke="#0284c7" strokeWidth={2.4} points={refExpLine} />

                {/* Student logged points */}
                {userChartPts.map((pt) => (
                  <circle
                    key={`u_${pt.hCm}`}
                    cx={xForT(pt.tSec)}
                    cy={yForH(pt.hCm)}
                    r={4.5}
                    fill="#dc2626"
                    stroke="#ffffff"
                    strokeWidth={1.5}
                  />
                ))}

                <text x={padL + plotW / 2} y={chartH - 6} textAnchor="middle" fontSize={11} fill="#334155" fontWeight={600}>
                  Tiempo acumulado t (s) · {EFFLUX_TANKS[selectedTankId].name} · {EFFLUX_TUBES[selectedTubeId].name}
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
                  Nivel H (cm)
                </text>
              </svg>

              <div className="mt-2 flex flex-wrap gap-4 text-xs text-slate-700">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-0.5 w-4 bg-sky-600" /> Experimental ref. ({selectedCombo.ref.totalExpSec.toFixed(1)} s)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-0.5 w-4 border-t-2 border-dashed border-teal-600" /> Bird–Crosby ({selectedCombo.ref.totalBirdCrosbySec.toFixed(1)} s)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-0.5 w-4 border-t-2 border-dotted border-amber-600" /> Ocón–Tojo ({selectedCombo.ref.totalOconTojoSec.toFixed(1)} s)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-red-600" /> Puntos anotados
                </span>
              </div>
            </div>

            {/* Interval-by-interval analysis table */}
            <div className="lg:col-span-5 overflow-x-auto">
              <table className="w-full border-collapse text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-slate-300 bg-slate-50 text-left text-[11px] font-semibold text-slate-700">
                    <th className="px-2 py-1.5 font-mono">Tramo</th>
                    <th className="px-2 py-1.5 font-mono">Δt ref</th>
                    <th className="px-2 py-1.5 font-mono">Δt alumno</th>
                    <th className="px-2 py-1.5 font-mono">V_exp (m/s)</th>
                    <th className="px-2 py-1.5 font-mono">Re</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedCombo.ref.intervals.map((iv, idx) => {
                    const userDt = selectedCombo.dtByIdx[idx];
                    const vDisplay =
                      userDt !== null
                        ? continuityVelocityMs(selectedTankId, selectedTubeId, 0.05, userDt)
                        : iv.vExpMs;
                    const reDisplay = effluxReynoldsNumber(vDisplay, selectedTubeId, config);
                    return (
                      <tr key={iv.intervalId} className="border-b border-slate-200">
                        <td className="px-2 py-1.5 font-mono font-semibold text-slate-800">{iv.label}</td>
                        <td className="px-2 py-1.5 font-mono text-slate-600">{iv.dtExpSec.toFixed(2)} s</td>
                        <td className="px-2 py-1.5 font-mono">
                          {userDt !== null ? (
                            <span className="font-semibold text-sky-800">{userDt.toFixed(2)} s</span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-2 py-1.5 font-mono text-slate-800">{vDisplay.toFixed(2)}</td>
                        <td className="px-2 py-1.5 font-mono text-slate-600">{Math.round(reDisplay)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="mt-2 text-[11px] text-slate-500">
                A_tanque/A_tubo = <span className="font-mono font-semibold">{selectedCombo.ref.areaRatio.toFixed(2)}</span> · C (Bird–Crosby) ={' '}
                <span className="font-mono font-semibold">{selectedCombo.ref.birdCrosbyC.toFixed(4)}</span>
              </p>
            </div>
          </div>
        </section>

        {/* 3. Summary across all 6 exit tubes for active Tank */}
        <section className="rounded-lg border border-slate-200 bg-white p-6">
          <h2 className="font-display text-base font-bold text-slate-900">
            3. Comparación de los 6 tubos de salida ({EFFLUX_TANKS[selectedTankId].name})
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Efecto del diámetro (Tubos 1–3) y efecto de la longitud a igual diámetro Ø 7.00 mm (Tubos 4–6, parámetro C de Bird–Crosby).
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-xs tabular-nums">
              <thead>
                <tr className="border-b border-slate-300 bg-slate-50 text-left text-[11px] font-semibold text-slate-700">
                  <th className="px-2.5 py-2">Tubo</th>
                  <th className="px-2.5 py-2 font-mono">d (mm)</th>
                  <th className="px-2.5 py-2 font-mono">L (cm)</th>
                  <th className="px-2.5 py-2 font-mono">A_T / A_t</th>
                  <th className="px-2.5 py-2 font-mono">C (B–C)</th>
                  <th className="px-2.5 py-2 font-mono">t Bird–Crosby</th>
                  <th className="px-2.5 py-2 font-mono">t Ocón–Tojo</th>
                  <th className="px-2.5 py-2 font-mono">t Exp. ref.</th>
                  <th className="px-2.5 py-2 font-mono">t Alumno</th>
                </tr>
              </thead>
              <tbody>
                {EFFLUX_TUBE_IDS.map((uId) => {
                  const tb = EFFLUX_TUBES[uId];
                  const combo = comboStats.find((c) => c.tankId === selectedTankId && c.tubeId === uId)!;
                  return (
                    <tr
                      key={uId}
                      onClick={() => setSelectedTubeId(uId)}
                      className={`border-b border-slate-200 cursor-pointer ${
                        uId === selectedTubeId ? 'bg-sky-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="px-2.5 py-2 font-semibold text-slate-900">{tb.name}</td>
                      <td className="px-2.5 py-2 font-mono">{(tb.diameterM * 1000).toFixed(2)}</td>
                      <td className="px-2.5 py-2 font-mono">{(tb.lengthM * 100).toFixed(1)}</td>
                      <td className="px-2.5 py-2 font-mono">{combo.ref.areaRatio.toFixed(2)}</td>
                      <td className="px-2.5 py-2 font-mono">{combo.ref.birdCrosbyC.toFixed(4)}</td>
                      <td className="px-2.5 py-2 font-mono text-teal-800">{combo.ref.totalBirdCrosbySec.toFixed(1)} s</td>
                      <td className="px-2.5 py-2 font-mono text-amber-800">{combo.ref.totalOconTojoSec.toFixed(1)} s</td>
                      <td className="px-2.5 py-2 font-mono text-sky-800">{combo.ref.totalExpSec.toFixed(1)} s</td>
                      <td className="px-2.5 py-2 font-mono">
                        {combo.totalUserSec !== null ? (
                          <span className="font-bold text-slate-900">{combo.totalUserSec.toFixed(1)} s</span>
                        ) : (
                          <span className="text-slate-400">Sin datos</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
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
                Valida relaciones A_T/A_t, propiedades del agua a 20 °C, parámetro C de Bird–Crosby, tiempos teóricos/experimentales y monotonía física.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setVerificationResults(runEffluxPhysicsVerification(config))}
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
