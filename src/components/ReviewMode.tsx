import React, { useMemo, useState } from 'react';
import {
  BubbleFault,
  NotebookData,
  RecordedRunTruth,
  RUN_KEYS,
  RunKey,
  SEGMENT_SPECS,
  SimConfig,
} from '../sim/config';
import { runPhysicsVerification, VerificationTestResult } from '../sim/verify';
import { ArrowLeft, CheckCircle2, Play, RotateCcw, XCircle } from 'lucide-react';

interface ReviewModeProps {
  config: SimConfig;
  notebook: NotebookData;
  recordedRuns: Partial<Record<RunKey, RecordedRunTruth>>;
  bubbleFaults: BubbleFault[];
  effectiveRoughnessM: number;
  maxObservedTankDriftM: number;
  currentSnapshotTruth: RecordedRunTruth;
  onReturnToLab: () => void;
  onNewSession: () => void;
}

function parseUserNum(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return null;
  const val = Number.parseFloat(cleaned);
  return Number.isFinite(val) ? val : null;
}

export const ReviewMode: React.FC<ReviewModeProps> = ({
  config,
  notebook,
  recordedRuns,
  bubbleFaults,
  effectiveRoughnessM,
  maxObservedTankDriftM,
  currentSnapshotTruth,
  onReturnToLab,
  onNewSession,
}) => {
  // Default to the first captured non-Q0 run if available, otherwise Q1
  const firstCaptured =
    RUN_KEYS.slice(1).find((rk) => recordedRuns[rk] !== undefined) ??
    (recordedRuns.Q0 ? 'Q0' : 'Q1');
  const [selectedRun, setSelectedRun] = useState<RunKey>(firstCaptured);
  const [hoveredStation, setHoveredStation] = useState<number | null>(null);
  const [verificationResults, setVerificationResults] = useState<VerificationTestResult[] | null>(null);

  const runRow = notebook.rows[selectedRun];
  const capturedTruth = recordedRuns[selectedRun];
  const refTruth: RecordedRunTruth = capturedTruth ?? (
    selectedRun === 'Q0'
      ? {
          runKey: 'Q0',
          capturedAtSimSec: 0,
          flowRateM3s: 0,
          truePiezosM: [...config.q0HeightsM],
          displayedPiezosM: [...config.q0HeightsM],
          trueDeltaHHgM: 0,
          displayedDeltaHHgM: 0,
          trueTime5cmS: 0,
          tankDriftM: 0,
          activeFaultHoses: [],
        }
      : currentSnapshotTruth
  );

  // Cumulative length along pipe network (m) at P1..P12
  const cumulativeLengthsM = useMemo(() => {
    const arr = [0];
    for (let i = 0; i < config.segmentLengthsM.length; i++) {
      arr.push(arr[i] + config.segmentLengthsM[i]);
    }
    return arr;
  }, [config.segmentLengthsM]);

  // Piezometric profile chart points: P_i - P_{i,Q0} (cm) vs L_acumulada (m)
  const profilePoints = useMemo(() => {
    const q0Manual = notebook.rows.Q0.piezosCm.map(parseUserNum);
    return Array.from({ length: 12 }, (_, i) => {
      const q0TrueCm = config.q0HeightsM[i] * 100;
      const trueCm = refTruth.truePiezosM[i] * 100;
      const trueDeltaCm = trueCm - q0TrueCm;

      const userCm = parseUserNum(runRow.piezosCm[i]);
      const userQ0Base = q0Manual[i] ?? q0TrueCm;
      const userDeltaCm = userCm !== null ? userCm - userQ0Base : null;

      return {
        idx: i,
        label: `P${i + 1}`,
        xM: cumulativeLengthsM[i],
        trueCm,
        userCm,
        trueDeltaCm,
        userDeltaCm,
        incomingAccessory: i === 0 ? 'Entrada desde tanque elevado' : SEGMENT_SPECS[i - 1].accessoryName,
      };
    });
  }, [config.q0HeightsM, cumulativeLengthsM, notebook.rows.Q0.piezosCm, refTruth.truePiezosM, runRow.piezosCm]);

  // SVG Chart dimensions & scaling
  const svgW = 760;
  const svgH = 300;
  const padL = 56;
  const padR = 24;
  const padT = 22;
  const padB = 42;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const maxX = Math.max(1, cumulativeLengthsM[11]);
  const allDeltas = profilePoints.flatMap((p) =>
    p.userDeltaCm !== null ? [p.trueDeltaCm, p.userDeltaCm] : [p.trueDeltaCm],
  );
  const rawMinY = Math.min(-5, ...allDeltas);
  const rawMaxY = Math.max(2, ...allDeltas);
  const minY = Math.floor(rawMinY / 5) * 5 - 2;
  const maxY = Math.ceil(rawMaxY / 5) * 5 + 2;

  const mapX = (xM: number) => padL + (xM / maxX) * plotW;
  const mapY = (yCm: number) => padT + ((maxY - yCm) / Math.max(1, maxY - minY)) * plotH;

  const truePolyline = profilePoints.map((p) => `${mapX(p.xM).toFixed(1)},${mapY(p.trueDeltaCm).toFixed(1)}`).join(' ');
  const userLoggedPts = profilePoints.filter((p) => p.userDeltaCm !== null);
  const userPolyline = userLoggedPts
    .map((p) => `${mapX(p.xM).toFixed(1)},${mapY(p.userDeltaCm!).toFixed(1)}`)
    .join(' ');

  const userTemp = parseUserNum(notebook.waterTempC);
  const tempAbsErr = userTemp !== null ? userTemp - config.waterTempC : null;

  const userDeltaH = parseUserNum(runRow.deltaHHgCm);
  const trueDeltaHCm = refTruth.trueDeltaHHgM * 100;
  const dhAbsErr = userDeltaH !== null ? userDeltaH - trueDeltaHCm : null;
  const dhPctErr = dhAbsErr !== null && trueDeltaHCm > 0.05 ? (dhAbsErr / trueDeltaHCm) * 100 : null;

  const unpurgedCount = bubbleFaults.filter((f) => f.severity > 0.02).length;
  const roughnessAged = Math.abs(effectiveRoughnessM - config.roughnessCatalogM) > 1e-7;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-6 px-6 py-4">
          <div className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Revisión de Práctica · IQO071
          </div>
          <div className="hidden md:flex items-center gap-3 text-xs text-slate-500">
            <span>Perfil {config.presetId === 'perfil_2026' ? '2026' : '2023'}</span>
            <span aria-hidden="true">·</span>
            <span>Nivel objetivo {(config.targetLevelM * 100).toFixed(0)} cm</span>
            <span aria-hidden="true">·</span>
            <span>Semilla {config.seed}</span>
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
        {/* Section 1: Session Faults & Conditions Reveal */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Rugosidad real del equipo</p>
            <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {(effectiveRoughnessM * 1000).toFixed(4)} <span className="text-xs font-normal text-slate-500">mm</span>
            </div>
            <p className="mt-1.5 text-xs text-slate-600">
              Catálogo configurado: <span className="font-mono">{(config.roughnessCatalogM * 1000).toFixed(4)} mm</span>.{' '}
              {roughnessAged
                ? `Tubería envejecida oculta (${(effectiveRoughnessM / config.roughnessCatalogM).toFixed(2)}× catálogo).`
                : 'Sin envejecimiento oculto en este modo.'}
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Aire atrapado en mangueras</p>
            <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {bubbleFaults.length === 0
                ? '0 fallas'
                : `${bubbleFaults.length - unpurgedCount} / ${bubbleFaults.length} purgadas`}
            </div>
            {bubbleFaults.length === 0 ? (
              <p className="mt-1.5 text-xs text-slate-600">No se inyectaron burbujas en este nivel de ayuda.</p>
            ) : (
              <ul className="mt-2 space-y-1 text-xs">
                {bubbleFaults.map((f) => {
                  const isVent = f.hoseId === 'V_IN' || f.hoseId === 'V_THROAT';
                  const purged = f.severity <= 0.02;
                  return (
                    <li key={f.hoseId} className="flex items-center justify-between gap-2 font-mono">
                      <span className="text-slate-700">
                        {f.hoseId} ({f.offsetM >= 0 ? '+' : ''}
                        {(f.offsetM * 100).toFixed(1)} {isVent ? 'cmHg' : 'cm'})
                      </span>
                      <span className={purged ? 'text-emerald-700 font-semibold' : 'text-rose-700 font-semibold'}>
                        {purged ? 'Purgada' : 'Sin purgar'}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Estabilidad del tanque elevado</p>
            <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {capturedTruth
                ? `${capturedTruth.tankDriftM >= 0 ? '+' : ''}${(capturedTruth.tankDriftM * 100).toFixed(2)}`
                : '0.00'}{' '}
              <span className="text-xs font-normal text-slate-500">cm en {selectedRun}</span>
            </div>
            <p className="mt-1.5 text-xs text-slate-600">
              Deriva máxima observada durante flujo:{' '}
              <span className="font-mono font-semibold">{(maxObservedTankDriftM * 100).toFixed(2)} cm</span>. Temperatura
              real: <span className="font-mono">{config.waterTempC.toFixed(1)} °C</span>
              {userTemp !== null && tempAbsErr !== null
                ? ` (anotada ${userTemp.toFixed(1)} °C, error ${tempAbsErr >= 0 ? '+' : ''}${tempAbsErr.toFixed(2)} °C)`
                : ' (no anotada)'}
              .
            </p>
          </div>
        </section>

        {/* Section 2: Piezometric Profile Chart */}
        <section className="rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Perfil piezométrico (Pᵢ − Pᵢ,Q0 vs. L acumulada)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Incluye el cambio de carga de velocidad Δ(v²/2g) en la contracción P8–P9 y recuperación parcial en la
                expansión P10–P11.
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1">
              {RUN_KEYS.map((rk) => (
                <button
                  key={rk}
                  type="button"
                  onClick={() => setSelectedRun(rk)}
                  className={`rounded px-2.5 py-1 font-mono text-xs font-semibold transition-colors cursor-pointer ${
                    selectedRun === rk
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {rk}
                  {recordedRuns[rk] ? '·' : ''}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600">
            <div className="flex items-center gap-5">
              <span className="inline-flex items-center gap-2">
                <span className="inline-block h-0.5 w-6 bg-sky-700" />
                Simulación verdadera ({(refTruth.flowRateM3s * 1000).toFixed(3)} L/s)
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="inline-block h-0.5 w-6 border-t-2 border-dashed border-amber-600" />
                Lectura anotada en tablilla ({selectedRun})
              </span>
            </div>
            {!capturedTruth && selectedRun !== 'Q0' && (
              <span className="text-amber-700">
                Corrida {selectedRun} sin registros capturados — se muestra el estado actual del banco como referencia.
              </span>
            )}
          </div>

          <div className="mt-4 overflow-x-auto">
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              className="w-full min-w-[620px] max-h-[320px]"
              role="img"
              aria-label="Gráfica del perfil piezométrico"
            >
              {/* Horizontal grid lines */}
              {Array.from({ length: 6 }, (_, g) => {
                const yVal = minY + ((maxY - minY) * g) / 5;
                const yPx = mapY(yVal);
                return (
                  <g key={g}>
                    <line x1={padL} y1={yPx} x2={svgW - padR} y2={yPx} stroke="#e2e8f0" strokeWidth="1" />
                    <text
                      x={padL - 8}
                      y={yPx + 4}
                      textAnchor="end"
                      fontSize="10"
                      fill="#64748b"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {yVal.toFixed(0)}
                    </text>
                  </g>
                );
              })}

              {/* Zero reference line */}
              <line x1={padL} y1={mapY(0)} x2={svgW - padR} y2={mapY(0)} stroke="#94a3b8" strokeDasharray="3 3" />

              {/* Highlight contraction (P8-P9) & expansion (P10-P11) bands */}
              <rect
                x={mapX(cumulativeLengthsM[7])}
                y={padT}
                width={mapX(cumulativeLengthsM[8]) - mapX(cumulativeLengthsM[7])}
                height={plotH}
                fill="rgba(239, 68, 68, 0.06)"
              />
              <rect
                x={mapX(cumulativeLengthsM[9])}
                y={padT}
                width={mapX(cumulativeLengthsM[10]) - mapX(cumulativeLengthsM[9])}
                height={plotH}
                fill="rgba(16, 185, 129, 0.06)"
              />

              {/* Axes */}
              <line x1={padL} y1={padT} x2={padL} y2={svgH - padB} stroke="#475569" strokeWidth="1.2" />
              <line x1={padL} y1={svgH - padB} x2={svgW - padR} y2={svgH - padB} stroke="#475569" strokeWidth="1.2" />

              {/* True simulated curve */}
              <polyline fill="none" stroke="#0369a1" strokeWidth="2.2" points={truePolyline} />

              {/* User logged curve */}
              {userLoggedPts.length >= 2 && (
                <polyline
                  fill="none"
                  stroke="#d97706"
                  strokeWidth="2"
                  strokeDasharray="6 4"
                  points={userPolyline}
                />
              )}

              {/* Data points & X station labels */}
              {profilePoints.map((p) => {
                const cx = mapX(p.xM);
                const cyTrue = mapY(p.trueDeltaCm);
                const isHov = hoveredStation === p.idx;
                return (
                  <g
                    key={p.label}
                    onMouseEnter={() => setHoveredStation(p.idx)}
                    onMouseLeave={() => setHoveredStation(null)}
                    className="cursor-pointer"
                  >
                    {isHov && (
                      <line x1={cx} y1={padT} x2={cx} y2={svgH - padB} stroke="#0284c7" strokeWidth="1" strokeDasharray="2 2" />
                    )}
                    <circle cx={cx} cy={cyTrue} r={isHov ? 5.5 : 3.8} fill="#0369a1" stroke="#ffffff" strokeWidth="1.5" />
                    {p.userDeltaCm !== null && (
                      <circle
                        cx={cx}
                        cy={mapY(p.userDeltaCm)}
                        r={isHov ? 5.5 : 4}
                        fill="#d97706"
                        stroke="#ffffff"
                        strokeWidth="1.5"
                      />
                    )}
                    <text
                      x={cx}
                      y={svgH - padB + 15}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight={isHov ? '700' : '500'}
                      fill={isHov ? '#0f172a' : '#475569'}
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {p.label}
                    </text>
                  </g>
                );
              })}

              {/* Axis captions */}
              <text x={svgW / 2} y={svgH - 6} textAnchor="middle" fontSize="11" fill="#475569">
                Longitud acumulada L (m) — P1 a P12 ({maxX.toFixed(2)} m)
              </text>
              <text
                x={16}
                y={svgH / 2}
                textAnchor="middle"
                fontSize="11"
                fill="#475569"
                transform={`rotate(-90 16 ${svgH / 2})`}
              >
                Pᵢ − Pᵢ,Q0 (cm H₂O)
              </text>
            </svg>
          </div>

          {hoveredStation !== null && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-xs font-mono text-slate-700">
              <span>
                <strong>{profilePoints[hoveredStation].label}</strong> · L ={' '}
                {profilePoints[hoveredStation].xM.toFixed(2)} m · {profilePoints[hoveredStation].incomingAccessory}
              </span>
              <span>
                Verdadero: {profilePoints[hoveredStation].trueDeltaCm.toFixed(2)} cm · Anotado:{' '}
                {profilePoints[hoveredStation].userDeltaCm !== null
                  ? `${profilePoints[hoveredStation].userDeltaCm!.toFixed(2)} cm`
                  : '—'}
              </span>
            </div>
          )}
        </section>

        {/* Section 3: Side-by-Side Comparison Table */}
        <section className="rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Comparación de lecturas — Corrida {selectedRun}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Valores verdaderos simulados (sin offset de burbuja) frente a tus anotaciones manuales.
              </p>
            </div>
            <div className="text-xs font-mono text-slate-600">
              Q verdadero: <strong>{(refTruth.flowRateM3s * 1000).toFixed(3)} L/s</strong>
            </div>
          </div>

          {/* Summary Venturi & Gauging Times */}
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div className="rounded border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] text-slate-500">Manómetro Δh_Hg (cmHg)</div>
              <div className="mt-1 font-mono text-sm font-semibold text-slate-900">
                Real: {trueDeltaHCm.toFixed(2)} · Tuyo: {userDeltaH !== null ? userDeltaH.toFixed(2) : '—'}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-slate-600">
                Error: {dhAbsErr !== null ? `${dhAbsErr >= 0 ? '+' : ''}${dhAbsErr.toFixed(2)} cmHg` : '—'}
                {dhPctErr !== null ? ` (${dhPctErr >= 0 ? '+' : ''}${dhPctErr.toFixed(1)}%)` : ''}
              </div>
            </div>

            {(['t1s', 't2s', 't3s'] as const).map((slot, idx) => {
              const labels = ['t1 (0–5 cm)', 't2 (5–10 cm)', 't3 (10–15 cm)'];
              const uVal = parseUserNum(runRow[slot]);
              const tTrue = refTruth.trueTime5cmS;
              const absErr = uVal !== null && tTrue > 0 ? uVal - tTrue : null;
              const pctErr = absErr !== null && tTrue > 0 ? (absErr / tTrue) * 100 : null;
              return (
                <div key={slot} className="rounded border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-500">Aforo {labels[idx]}</div>
                  <div className="mt-1 font-mono text-sm font-semibold text-slate-900">
                    Real: {tTrue > 0 ? `${tTrue.toFixed(2)} s` : '—'} · Tuyo: {uVal !== null ? `${uVal.toFixed(2)} s` : '—'}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-600">
                    Error: {absErr !== null ? `${absErr >= 0 ? '+' : ''}${absErr.toFixed(2)} s` : '—'}
                    {pctErr !== null ? ` (${pctErr >= 0 ? '+' : ''}${pctErr.toFixed(1)}%)` : ''}
                  </div>
                </div>
              );
            })}
          </div>

          {/* 12 Piezometers comparison table */}
          <div className="mt-5 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs font-mono tabular-nums">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-3 py-2 font-semibold">Estación</th>
                  <th className="px-3 py-2 font-semibold">Verdadero (cm)</th>
                  <th className="px-3 py-2 font-semibold">Anotado (cm)</th>
                  <th className="px-3 py-2 font-semibold">Error abs. (cm)</th>
                  <th className="px-3 py-2 font-semibold">Error (%)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {profilePoints.map((p) => {
                  const absErr = p.userCm !== null ? p.userCm - p.trueCm : null;
                  const pctErr = absErr !== null && p.trueCm > 0 ? (absErr / p.trueCm) * 100 : null;
                  const largeErr = absErr !== null && Math.abs(absErr) > 1.0;
                  return (
                    <tr key={p.label} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-semibold text-slate-900">{p.label}</td>
                      <td className="px-3 py-2 text-slate-800">{p.trueCm.toFixed(2)}</td>
                      <td className="px-3 py-2 text-slate-800">{p.userCm !== null ? p.userCm.toFixed(2) : '—'}</td>
                      <td
                        className={`px-3 py-2 ${
                          absErr === null
                            ? 'text-slate-400'
                            : largeErr
                            ? 'font-semibold text-rose-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {absErr !== null ? `${absErr >= 0 ? '+' : ''}${absErr.toFixed(2)}` : '—'}
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        {pctErr !== null ? `${pctErr >= 0 ? '+' : ''}${pctErr.toFixed(2)}%` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Section 4: Automated Numerical Verification Suite (verify.ts) */}
        <section className="rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Verificación numérica del motor físico (SI)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Comprueba continuidad, Colebrook-White y 64/Re, caída monótona en tramos rectos, balance cinético en
                P8–P9 y P10–P11, Venturi con (1 − β⁴) y longitud equivalente.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setVerificationResults(runPhysicsVerification(config))}
              className="inline-flex items-center gap-2 rounded-md bg-sky-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-sky-800 whitespace-nowrap cursor-pointer"
            >
              <Play className="h-3.5 w-3.5" />
              Ejecutar pruebas de verify.ts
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
