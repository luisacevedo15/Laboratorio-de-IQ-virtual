import React, { useEffect, useState } from 'react';
import {
  EFFLUX_GUIDE_STEPS,
  EFFLUX_TANK_IDS,
  EFFLUX_TUBE_IDS,
  EFFLUX_TUBES,
  EffluxNotebookData,
  EffluxNotebookRow,
  EffluxSimConfig,
  TankId,
  TubeId,
} from '../sim/efflux/config';
import { EffluxZoomInfo } from '../scene/EffluxLabScene';
import { Check, ClipboardList, Download, FileSpreadsheet, X } from 'lucide-react';

interface EffluxClipboardOverlayProps {
  open: boolean;
  zoomInfo: EffluxZoomInfo | null;
  config: EffluxSimConfig;
  notebook: EffluxNotebookData;
  activeTankId: TankId;
  activeTubeId: TubeId;
  onActiveTankChange: (tankId: TankId) => void;
  onActiveTubeChange: (tubeId: TubeId) => void;
  onUpdateTemp: (val: string) => void;
  onUpdateRowField: (
    rowId: string,
    tankId: TankId,
    tubeId: TubeId,
    field: keyof Pick<EffluxNotebookRow, 'dtS' | 'tAcumS' | 'observaciones'>,
    val: string,
  ) => void;
  onToggleStep: (stepId: string) => void;
  onClose: () => void;
  onFinishAndReview: () => void;
}

export const EffluxClipboardOverlay: React.FC<EffluxClipboardOverlayProps> = ({
  open,
  zoomInfo,
  config,
  notebook,
  activeTankId,
  activeTubeId,
  onActiveTankChange,
  onActiveTubeChange,
  onUpdateTemp,
  onUpdateRowField,
  onToggleStep,
  onClose,
  onFinishAndReview,
}) => {
  const showGuideByDefault = config.helpLevel === 'guided' && !zoomInfo;
  const [face, setFace] = useState<'guide' | 'data'>(showGuideByDefault ? 'guide' : 'data');

  useEffect(() => {
    if (zoomInfo) {
      setFace('data');
    }
  }, [zoomInfo]);

  const visibleRows = notebook.rows.filter(
    (r) => r.tanque === activeTankId && r.tubo === activeTubeId,
  );

  const exportCsv = () => {
    const lines: string[] = [];
    lines.push('# IQO071 Practica 4 - Tiempo de Escurrimiento en Tanques Circulares (UNMSM)');
    lines.push('tanque,tubo,intervalo_cm,dt_s,t_acum_s,temperatura_C,observaciones');
    // Export all rows that have any user input (or current active tank+tube rows if none entered yet)
    const filledRows = notebook.rows.filter(
      (r) => r.dtS.trim() !== '' || r.tAcumS.trim() !== '' || r.observaciones.trim() !== '',
    );
    const rowsToExport = filledRows.length > 0 ? filledRows : visibleRows;
    const tempStr = notebook.waterTempC.trim();
    for (const row of rowsToExport) {
      lines.push(
        [
          `Tanque ${row.tanque}`,
          `Tubo ${row.tubo}`,
          row.intervaloCm,
          row.dtS.trim(),
          row.tAcumS.trim(),
          tempStr,
          JSON.stringify(row.observaciones.trim()),
        ].join(','),
      );
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `IQO071_Practica4_Escurrimiento_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!open) return null;

  const isSidePanel = zoomInfo !== null;
  const completedSteps = EFFLUX_GUIDE_STEPS.filter((s) => notebook.checkedSteps[s.id]).length;
  const activeTubeSpec = EFFLUX_TUBES[activeTubeId];

  return (
    <div
      className={`fixed z-30 flex flex-col transition-all ${
        isSidePanel
          ? 'top-3 right-3 bottom-3 w-[min(540px,48vw)]'
          : 'top-1/2 left-1/2 h-[min(86vh,760px)] w-[min(900px,94vw)] -translate-x-1/2 -translate-y-1/2'
      }`}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Physical masonite clipboard frame consistent with Practices 1-3 */}
      <div className="relative flex h-full flex-col overflow-hidden rounded-xl border-4 border-[#6c4f35] bg-[#8b6747] p-2.5 shadow-2xl">
        <div className="mx-auto mb-1.5 flex h-5 w-36 items-center justify-center rounded-t-md border border-slate-500 bg-gradient-to-b from-slate-300 to-slate-400 shadow-inner">
          <div className="h-1.5 w-16 rounded-full bg-slate-600/60" />
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md bg-[#fbfaf6] text-slate-900 shadow-inner">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 bg-[#f3efe5] px-4 py-2.5">
            <div className="min-w-0">
              <div className="text-[11px] font-mono font-semibold tracking-wide text-slate-500 uppercase">
                IQO071 · Práctica 4 · Tiempo de escurrimiento
              </div>
              <div className="truncate font-display text-sm font-bold text-slate-900">
                {zoomInfo ? `Inspección: ${zoomInfo.label}` : 'Tablilla de registro manual (tramos de 5 cm)'}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {config.helpLevel === 'guided' && (
                <div className="flex rounded border border-slate-300 bg-white p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setFace('guide')}
                    className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-medium cursor-pointer ${
                      face === 'guide' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <ClipboardList className="h-3.5 w-3.5" />
                    Guía ({completedSteps}/{EFFLUX_GUIDE_STEPS.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFace('data')}
                    className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-medium cursor-pointer ${
                      face === 'data' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    Datos
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={onClose}
                title="Cerrar tablilla (Tab / Esc)"
                className="rounded border border-slate-300 bg-white p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Body */}
          {face === 'guide' && config.helpLevel === 'guided' ? (
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              <p className="mb-3 text-xs text-slate-600">
                Marca cada paso al completarlo en el banco de drenaje. Ningún tiempo se rellena automáticamente:
                usa el cronómetro (Espacio para marcar cada marca de 5 cm) y anota Δt y t_acum manualmente.
              </p>
              <div className="space-y-2.5">
                {EFFLUX_GUIDE_STEPS.map((step) => {
                  const done = Boolean(notebook.checkedSteps[step.id]);
                  return (
                    <button
                      key={step.id}
                      type="button"
                      onClick={() => onToggleStep(step.id)}
                      className={`flex w-full items-start gap-3 rounded-md border p-3 text-left transition-colors cursor-pointer ${
                        done
                          ? 'border-emerald-300 bg-emerald-50/70 text-slate-700'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                          done ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-400 bg-white'
                        }`}
                      >
                        {done && <Check className="h-3 w-3" />}
                      </span>
                      <div>
                        <div className={`text-xs font-semibold ${done ? 'line-through text-slate-500' : 'text-slate-900'}`}>
                          {step.title}
                        </div>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">{step.detail}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {/* Temperature & Tank selector */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-[#f6f3eb] px-4 py-2 text-xs">
                <div className="flex items-center gap-1">
                  {EFFLUX_TANK_IDS.map((tId) => {
                    const active = activeTankId === tId;
                    const count = notebook.rows.filter(
                      (r) => r.tanque === tId && (r.dtS.trim() !== '' || r.tAcumS.trim() !== ''),
                    ).length;
                    return (
                      <button
                        key={tId}
                        type="button"
                        onClick={() => onActiveTankChange(tId)}
                        className={`rounded px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-slate-900 text-white'
                            : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        Tanque {tId}{count > 0 ? ` (${count})` : ''}
                      </button>
                    );
                  })}
                </div>

                <label className="flex items-center gap-1.5">
                  <span className="font-medium text-slate-700">T_agua (°C):</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="—"
                    value={notebook.waterTempC}
                    onChange={(e) => onUpdateTemp(e.target.value)}
                    className="w-16 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs tabular-nums focus:border-sky-600 focus:outline-none"
                  />
                </label>
              </div>

              {/* Tube selector (Tubo 1..6) */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2">
                <div className="flex flex-wrap items-center gap-1">
                  {EFFLUX_TUBE_IDS.map((uId) => {
                    const active = activeTubeId === uId;
                    const filled = notebook.rows.filter(
                      (r) =>
                        r.tanque === activeTankId &&
                        r.tubo === uId &&
                        (r.dtS.trim() !== '' || r.tAcumS.trim() !== ''),
                    ).length;
                    return (
                      <button
                        key={uId}
                        type="button"
                        onClick={() => onActiveTubeChange(uId)}
                        className={`rounded px-2 py-1 text-xs font-mono font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-sky-700 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        Tubo {uId}{filled > 0 ? ` (${filled}/6)` : ''}
                      </button>
                    );
                  })}
                </div>
                <span className="text-[11px] font-mono text-slate-500">
                  Ø {(activeTubeSpec.diameterM * 1000).toFixed(2)} mm · L {(activeTubeSpec.lengthM * 100).toFixed(1)} cm
                </span>
              </div>

              {/* Editable 6-interval table (30-25 .. 05-00 cm) */}
              <div className="min-h-0 flex-1 overflow-auto px-3 py-2">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="sticky top-0 z-10 border-b border-slate-300 bg-[#f3efe5] text-left text-[11px] text-slate-700">
                      <th className="px-2 py-1.5 font-mono">Tramo H (cm)</th>
                      <th className="px-2 py-1.5 font-mono">Δt parcial (s)</th>
                      <th className="px-2 py-1.5 font-mono">t_acum (s)</th>
                      <th className="px-2 py-1.5">Observaciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map((row) => (
                      <tr key={row.id} className="border-b border-slate-200/80 hover:bg-slate-50/80">
                        <td className="px-2 py-1.5 font-mono font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                          {row.intervaloCm} cm
                        </td>
                        <td className="px-1.5 py-1">
                          <input
                            type="text"
                            inputMode="decimal"
                            placeholder="0.00"
                            value={row.dtS}
                            onChange={(e) =>
                              onUpdateRowField(row.id, row.tanque, row.tubo, 'dtS', e.target.value)
                            }
                            className="w-full min-w-[72px] rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs text-slate-900 tabular-nums focus:border-sky-600 focus:outline-none"
                          />
                        </td>
                        <td className="px-1.5 py-1">
                          <input
                            type="text"
                            inputMode="decimal"
                            placeholder="0.00"
                            value={row.tAcumS}
                            onChange={(e) =>
                              onUpdateRowField(row.id, row.tanque, row.tubo, 'tAcumS', e.target.value)
                            }
                            className="w-full min-w-[72px] rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs text-slate-900 tabular-nums focus:border-sky-600 focus:outline-none"
                          />
                        </td>
                        <td className="px-1.5 py-1">
                          <input
                            type="text"
                            placeholder="—"
                            value={row.observaciones}
                            onChange={(e) =>
                              onUpdateRowField(row.id, row.tanque, row.tubo, 'observaciones', e.target.value)
                            }
                            className="w-full min-w-[100px] rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 focus:border-sky-600 focus:outline-none"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-2.5 px-2 text-[11px] text-slate-500">
                  Consejo: al cronometrar con <span className="font-mono font-semibold">Espacio</span> en cada marca de
                  5 cm, anota tanto el tiempo parcial Δt como el acumulado t_acum. En tubos delgados (T2, T3) puedes
                  acelerar el tiempo físico a 5× o 10× desde el interruptor lateral del cronómetro.
                </p>
              </div>
            </div>
          )}

          {/* Footer actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-300 bg-[#f3efe5] px-4 py-2.5">
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex items-center gap-1.5 rounded border border-slate-400 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Exportar CSV
            </button>
            <button
              type="button"
              onClick={onFinishAndReview}
              className="rounded bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              Finalizar y revisar práctica
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
