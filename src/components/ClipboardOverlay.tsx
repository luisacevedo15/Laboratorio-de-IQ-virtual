import React, { useEffect, useMemo, useState } from 'react';
import {
  NotebookData,
  RUN_KEYS,
  RunKey,
  SEGMENT_SPECS,
  SimConfig,
} from '../sim/config';
import { ValveInspectionInfo, ZoomInfo } from '../scene/LabScene';
import { Check, ClipboardList, Download, FileSpreadsheet, X } from 'lucide-react';

interface ClipboardOverlayProps {
  open: boolean;
  zoomInfo: ZoomInfo | null;
  inspectedValve: ValveInspectionInfo | null;
  config: SimConfig;
  notebook: NotebookData;
  activeRun: RunKey;
  onActiveRunChange: (run: RunKey) => void;
  onUpdateTemp: (val: string) => void;
  onUpdateTankLevel: (run: RunKey, val: string) => void;
  onUpdatePiezo: (run: RunKey, piezoIdx: number, val: string) => void;
  onUpdateDeltaH: (run: RunKey, val: string) => void;
  onUpdateTime: (run: RunKey, slot: 't1s' | 't2s' | 't3s', val: string) => void;
  onToggleStep: (stepId: string) => void;
  onClose: () => void;
  onFinishAndReview: () => void;
}

export const ClipboardOverlay: React.FC<ClipboardOverlayProps> = ({
  open,
  zoomInfo,
  inspectedValve,
  config,
  notebook,
  activeRun,
  onActiveRunChange,
  onUpdateTemp,
  onUpdateTankLevel,
  onUpdatePiezo,
  onUpdateDeltaH,
  onUpdateTime,
  onToggleStep,
  onClose,
  onFinishAndReview,
}) => {
  const showGuideByDefault = config.helpLevel === 'guided' && !zoomInfo;
  const [face, setFace] = useState<'guide' | 'data'>(showGuideByDefault ? 'guide' : 'data');

  // When zooming an instrument for readings, switch automatically to Datos
  useEffect(() => {
    if (zoomInfo) {
      setFace('data');
    }
  }, [zoomInfo]);

  const targetCm = Math.round(config.targetLevelM * 100);

  const guideSteps = useMemo(
    () => [
      {
        id: 'step_temp',
        text: 'Acércate al termómetro del tanque de aforo y anota T_agua (°C) en la hoja de datos.',
      },
      {
        id: 'step_q0',
        text: 'Con la válvula de descarga cerrada (Q0), lee los 12 piezómetros (P1–P12) y comprueba que ambos meniscos del manómetro de Hg coincidan con la marca roja de cero.',
      },
      {
        id: 'step_purge',
        text: 'Inspecciona las mangueras de P1–P12 y del Venturi; si observas burbujas atrapadas, golpea esa manguera con clic para purgar el aire.',
      },
      {
        id: 'step_q1_q5',
        text: 'Abre gradualmente la válvula de descarga para establecer Δh_Hg en torno a 2, 4, 6, 8 y 10 cmHg (corridas Q1–Q5).',
      },
      {
        id: 'step_level',
        text: `Regula simultáneamente la válvula de alimentación superior para sostener el tanque elevado en ${targetCm} cm (±0.5 cm).`,
      },
      {
        id: 'step_stabilize',
        text: 'Espera la estabilización hidráulica de los meniscos (puedes usar 5× o 10× en el selector lateral del cronómetro) y lee P1–P12 y Δh_Hg.',
      },
      {
        id: 'step_gauge',
        text: 'Cierra la llave de drenaje del tanque cúbico, usa Espacio para cronometrar 0→5, 5→10 y 10→15 cm, anota t1, t2 y t3, y abre el drenaje para vaciar.',
      },
    ],
    [targetCm],
  );

  const exportCsv = () => {
    const lines: string[] = [];
    lines.push(`# IQO071 Practica 1 - Perdidas por Friccion (UNMSM)`);
    lines.push(
      `# Perfil,${config.presetId},T_agua_anotada_C,${notebook.waterTempC || ''},Nivel_obj_cm,${targetCm},d_g_m,${config.venturiThroatM}`,
    );
    lines.push(
      [
        'Corrida',
        ...Array.from({ length: 12 }, (_, i) => `P${i + 1}_cm`),
        'h_tanque_cm',
        'Delta_h_Hg_cmHg',
        'L1_0_5cm_s',
        'L2_5_10cm_s',
        'L3_10_15cm_s',
      ].join(','),
    );
    for (const rk of RUN_KEYS) {
      const r = notebook.rows[rk];
      lines.push(
        [
          rk,
          ...r.piezosCm.map((v) => v.trim()),
          r.tankLevelCm.trim(),
          r.deltaHHgCm.trim(),
          r.t1s.trim(),
          r.t2s.trim(),
          r.t3s.trim(),
        ].join(','),
      );
    }

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `IQO071_Practica1_${config.presetId}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!open && !zoomInfo && !inspectedValve) return null;

  return (
    <div
      className={`fixed z-30 flex items-center justify-center transition-transform duration-200 ${
        inspectedValve
          ? 'top-3 bottom-3 right-3 w-[calc(40vw-18px)] min-w-[330px]'
          : zoomInfo
          ? 'top-4 bottom-4 right-4 w-[min(540px,48vw)]'
          : 'top-6 bottom-6 right-6 w-[min(600px,94vw)]'
      }`}
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Physical Masonite Clipboard Backing */}
      <div className="relative flex h-full w-full flex-col rounded-xl border-2 border-[#4e3824] bg-[#6e5034] p-3 pt-7 shadow-2xl">
        {/* Metallic Spring Clip at Top Center */}
        <div className="pointer-events-none absolute -top-2 left-1/2 flex -translate-x-1/2 flex-col items-center">
          <div className="h-4 w-28 rounded-t-md border border-slate-500 bg-gradient-to-b from-slate-200 via-slate-300 to-slate-400 shadow" />
          <div className="h-3.5 w-36 rounded-b-sm border border-slate-500 bg-gradient-to-b from-slate-300 to-slate-400 shadow-sm" />
        </div>

        {/* Paper Sheet */}
        <div className="paper-grid flex min-h-0 flex-1 flex-col overflow-hidden rounded-sm border border-stone-300 text-slate-900 shadow-inner">
          {/* Top Paper Header & Face Flip Tabs (Guía + Datos only) */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-300 bg-[#f4f1e6] px-3.5 py-2">
            <div className="flex items-center gap-1 rounded bg-stone-200/80 p-0.5">
              <button
                type="button"
                onClick={() => setFace('guide')}
                className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-semibold whitespace-nowrap cursor-pointer ${
                  face === 'guide'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ClipboardList className="h-3.5 w-3.5" />
                Guía
              </button>
              <button
                type="button"
                onClick={() => setFace('data')}
                className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-semibold whitespace-nowrap cursor-pointer ${
                  face === 'data'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Datos
              </button>
            </div>

            <div className="flex items-center gap-1.5 min-w-0">
              {inspectedValve ? (
                <span className="text-[11px] font-semibold text-sky-900 truncate max-w-[200px]">
                  {inspectedValve.label}
                </span>
              ) : zoomInfo ? (
                <span className="text-[11px] font-medium text-sky-800 truncate max-w-[160px]">
                  Leyendo: {zoomInfo.label}
                </span>
              ) : null}
              <button
                type="button"
                onClick={onClose}
                title="Cerrar tablilla (Tab / Esc)"
                className="rounded p-1 text-stone-600 hover:bg-stone-200 hover:text-slate-900 cursor-pointer shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Paper Body */}
          <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-3">
            {face === 'guide' ? (
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Hoja de Procedimiento — Práctica 1 (IQO071)
                </h3>
                {config.helpLevel === 'clipboard_only' ? (
                  <p className="mt-3 text-xs leading-relaxed text-slate-600">
                    Modo <strong>Solo tablilla de datos</strong> activo. Los recordatorios paso a paso están
                    deshabilitados en esta sesión. Cambia a la cara <strong>Datos</strong> para registrar tus lecturas.
                  </p>
                ) : (
                  <>
                    <p className="mt-1 text-xs text-slate-600">
                      Marca cada paso conforme lo completes en el banco. Nivel objetivo configurado:{' '}
                      <strong className="font-mono">{targetCm} cm</strong>.
                    </p>
                    <ul className="mt-3 space-y-2">
                      {guideSteps.map((st, idx) => {
                        const checked = !!notebook.checkedSteps[st.id];
                        return (
                          <li key={st.id}>
                            <button
                              type="button"
                              onClick={() => onToggleStep(st.id)}
                              className={`flex w-full items-start gap-2.5 rounded border p-2.5 text-left transition-colors cursor-pointer ${
                                checked
                                  ? 'border-emerald-300 bg-emerald-50/60 text-slate-500 line-through'
                                  : 'border-stone-300 bg-white/80 text-slate-800 hover:border-stone-400'
                              }`}
                            >
                              <span
                                className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                  checked
                                    ? 'border-emerald-600 bg-emerald-600 text-white'
                                    : 'border-stone-400 bg-white'
                                }`}
                              >
                                {checked && <Check className="h-3 w-3" />}
                              </span>
                              <span className="text-xs leading-relaxed">
                                <span className="font-mono font-semibold mr-1">{idx + 1}.</span>
                                {st.text}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>

                    <div className="mt-4 border-t border-stone-300 pt-3">
                      <p className="text-[11px] font-semibold text-slate-700 mb-1.5">
                        Referencia de tramos del banco (P1–P12)
                      </p>
                      <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-600">
                        {SEGMENT_SPECS.map((seg, i) => (
                          <div key={seg.label} className="truncate">
                            <span className="font-mono font-semibold text-slate-800">{seg.label}</span>{' '}
                            {seg.accessoryName} ({config.segmentLengthsM[i].toFixed(2)} m)
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {/* Top row: Water Temperature + Tabla Q0–Q5 label */}
                <div className="flex flex-wrap items-end justify-between gap-3 border-b border-stone-300 pb-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700">
                      T_agua medida (°C)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="ej. 25.0"
                      value={notebook.waterTempC}
                      onChange={(e) => onUpdateTemp(e.target.value)}
                      className={`mt-1 w-28 rounded border px-2 py-1 text-xs font-mono bg-white focus:outline-none ${
                        zoomInfo?.kind === 'thermometer'
                          ? 'border-sky-600 ring-2 ring-sky-200'
                          : 'border-stone-400 focus:border-sky-700'
                      }`}
                    />
                  </div>

                  <span className="text-xs font-semibold tracking-tight text-slate-700">
                    Tabla Q0–Q5
                  </span>
                </div>

                {/* Full Q0–Q5 Spreadsheet Table */}
                <div className="w-full overflow-x-auto pb-1.5">
                  <table className="w-full min-w-[408px] border-collapse text-[11px] font-mono tabular-nums">
                    <thead>
                      <tr className="border-b border-stone-400 bg-stone-200/90 text-slate-800">
                        <th className="sticky left-0 z-10 whitespace-nowrap bg-stone-200 px-1.5 py-1 text-left">
                          Variable
                        </th>
                        {RUN_KEYS.map((rk) => (
                          <th
                            key={rk}
                            onClick={() => onActiveRunChange(rk)}
                            className={`min-w-[50px] px-0.5 py-1 text-center cursor-pointer transition-colors ${
                              activeRun === rk ? 'bg-slate-900 text-white' : 'hover:bg-stone-300/60'
                            }`}
                          >
                            {rk}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {Array.from({ length: 12 }, (_, idx) => {
                        const isFocusedStation = zoomInfo?.kind === 'piezo' && zoomInfo.piezoIndex === idx;
                        return (
                          <tr
                            key={idx}
                            className={`border-b border-stone-200 ${isFocusedStation ? 'bg-sky-50/90' : ''}`}
                          >
                            <td
                              className={`sticky left-0 z-10 whitespace-nowrap px-1.5 py-0.5 font-semibold ${
                                isFocusedStation ? 'bg-sky-50 text-sky-900' : 'bg-[#fbf8ef] text-slate-700'
                              }`}
                            >
                              P{idx + 1} (cm)
                            </td>
                            {RUN_KEYS.map((rk) => (
                              <td key={rk} className="p-0.5">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={notebook.rows[rk].piezosCm[idx]}
                                  onFocus={() => onActiveRunChange(rk)}
                                  onChange={(e) => onUpdatePiezo(rk, idx, e.target.value)}
                                  className={`min-w-[46px] w-full rounded border bg-white px-1 py-0.5 text-center text-[11px] tabular-nums focus:outline-none ${
                                    isFocusedStation && activeRun === rk
                                      ? 'border-sky-600 ring-1 ring-sky-300 font-semibold'
                                      : 'border-stone-300 focus:border-sky-700'
                                  }`}
                                />
                              </td>
                            ))}
                          </tr>
                        );
                      })}
                      <tr
                        className={`border-b border-stone-300 ${
                          zoomInfo?.kind === 'elevated_tank' ? 'bg-sky-50/90' : 'bg-amber-50/60'
                        }`}
                      >
                        <td
                          className={`sticky left-0 z-10 whitespace-nowrap px-1.5 py-0.5 font-semibold text-slate-800 ${
                            zoomInfo?.kind === 'elevated_tank' ? 'bg-sky-50' : 'bg-[#fdf7e7]'
                          }`}
                        >
                          h_tanque (cm)
                        </td>
                        {RUN_KEYS.map((rk) => (
                          <td key={rk} className="p-0.5">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={notebook.rows[rk].tankLevelCm}
                              onFocus={() => onActiveRunChange(rk)}
                              onChange={(e) => onUpdateTankLevel(rk, e.target.value)}
                              className={`min-w-[46px] w-full rounded border bg-white px-1 py-0.5 text-center text-[11px] tabular-nums focus:outline-none ${
                                zoomInfo?.kind === 'elevated_tank' && activeRun === rk
                                  ? 'border-sky-600 ring-1 ring-sky-300 font-semibold'
                                  : 'border-stone-300 focus:border-sky-700'
                              }`}
                            />
                          </td>
                        ))}
                      </tr>
                      <tr
                        className={`border-b border-stone-300 ${
                          zoomInfo?.kind === 'venturi_hg' ? 'bg-sky-50/90' : 'bg-stone-100/80'
                        }`}
                      >
                        <td
                          className={`sticky left-0 z-10 whitespace-nowrap px-1.5 py-0.5 font-semibold text-slate-800 ${
                            zoomInfo?.kind === 'venturi_hg' ? 'bg-sky-50' : 'bg-stone-100'
                          }`}
                        >
                          Δh_Hg (cmHg)
                        </td>
                        {RUN_KEYS.map((rk) => (
                          <td key={rk} className="p-0.5">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={notebook.rows[rk].deltaHHgCm}
                              onFocus={() => onActiveRunChange(rk)}
                              onChange={(e) => onUpdateDeltaH(rk, e.target.value)}
                              className={`min-w-[46px] w-full rounded border bg-white px-1 py-0.5 text-center text-[11px] tabular-nums focus:outline-none ${
                                zoomInfo?.kind === 'venturi_hg' && activeRun === rk
                                  ? 'border-sky-600 ring-1 ring-sky-300 font-semibold'
                                  : 'border-stone-300 focus:border-sky-700'
                              }`}
                            />
                          </td>
                        ))}
                      </tr>
                      {(
                        [
                          { slot: 't1s', label: 'L1 0→5 (s)' },
                          { slot: 't2s', label: 'L2 5→10 (s)' },
                          { slot: 't3s', label: 'L3 10→15 (s)' },
                        ] as const
                      ).map(({ slot, label }) => (
                        <tr
                          key={slot}
                          className={`border-b border-stone-200 ${
                            zoomInfo?.kind === 'discharge_tank' ? 'bg-sky-50/70' : ''
                          }`}
                        >
                          <td
                            className={`sticky left-0 z-10 whitespace-nowrap px-1.5 py-0.5 font-semibold text-slate-700 ${
                              zoomInfo?.kind === 'discharge_tank' ? 'bg-sky-50' : 'bg-[#fbf8ef]'
                            }`}
                          >
                            {label}
                          </td>
                          {RUN_KEYS.map((rk) => (
                            <td key={rk} className="p-0.5">
                              <input
                                type="text"
                                inputMode="decimal"
                                value={notebook.rows[rk][slot]}
                                onFocus={() => onActiveRunChange(rk)}
                                onChange={(e) => onUpdateTime(rk, slot, e.target.value)}
                                className={`min-w-[46px] w-full rounded border bg-white px-1 py-0.5 text-center text-[11px] tabular-nums focus:outline-none ${
                                  zoomInfo?.kind === 'discharge_tank' && activeRun === rk
                                    ? 'border-sky-600 ring-1 ring-sky-300 font-semibold'
                                    : 'border-stone-300 focus:border-sky-700'
                                }`}
                              />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* Discreet Bottom Corner Actions on Paper Sheet */}
          <div className="flex items-center justify-between gap-2 border-t border-stone-300 bg-[#f4f1e6] px-4 py-2">
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex items-center gap-1.5 rounded border border-stone-400 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-stone-100 whitespace-nowrap cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Exportar CSV
            </button>
            <button
              type="button"
              onClick={onFinishAndReview}
              className="rounded bg-slate-900 px-3 py-1 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              Terminar y revisar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
