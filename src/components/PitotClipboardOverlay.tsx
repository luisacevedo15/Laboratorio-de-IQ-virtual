import React, { useEffect, useState } from 'react';
import {
  PITOT_FREQUENCIES_HZ,
  PITOT_GUIDE_STEPS,
  PitotFreqHz,
  PitotNotebookData,
  PitotNotebookRow,
  PitotSimConfig,
} from '../sim/pitot/config';
import { PitotZoomInfo } from '../scene/PitotLabScene';
import { Check, ClipboardList, Download, FileSpreadsheet, X } from 'lucide-react';

interface PitotClipboardOverlayProps {
  open: boolean;
  zoomInfo: PitotZoomInfo | null;
  config: PitotSimConfig;
  notebook: PitotNotebookData;
  activeFreqHz: PitotFreqHz;
  onActiveFreqChange: (freqHz: PitotFreqHz) => void;
  onUpdateHeader: (field: 'airTempC' | 'pAtmMmHg' | 'zeroVerifiedNote', val: string) => void;
  onUpdateRowField: (
    rowId: string,
    freqHz: PitotFreqHz,
    radioCm: number,
    field: keyof Pick<PitotNotebookRow, 'serie1In' | 'serie2In' | 'serie3In' | 'observaciones'>,
    val: string,
  ) => void;
  onToggleStep: (stepId: string) => void;
  onClose: () => void;
  onFinishAndReview: () => void;
}

export const PitotClipboardOverlay: React.FC<PitotClipboardOverlayProps> = ({
  open,
  zoomInfo,
  config,
  notebook,
  activeFreqHz,
  onActiveFreqChange,
  onUpdateHeader,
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

  const visibleRows = notebook.rows.filter((r) => r.frecuenciaHz === activeFreqHz);

  const exportCsv = () => {
    const lines: string[] = [];
    lines.push('# IQO071 Practica 3 - Tubo de Pitot en Tuberia de PVC (UNMSM)');
    lines.push(
      `# T_aire_anotada_C,${notebook.airTempC.trim()},P_atm_anotada_mmHg,${notebook.pAtmMmHg.trim()},D_PVC_m,${config.ductDiameterM.toFixed(4)},SG_manometro,${config.manometerFluidSG.toFixed(3)},Cero_0Hz,${JSON.stringify(notebook.zeroVerifiedNote.trim())}`,
    );
    lines.push('frecuencia_Hz,radio_cm,serie_1_in,serie_2_in,serie_3_in,observaciones');
    for (const row of notebook.rows) {
      lines.push(
        [
          row.frecuenciaHz,
          row.radioCm.toFixed(1),
          row.serie1In.trim(),
          row.serie2In.trim(),
          row.serie3In.trim(),
          JSON.stringify(row.observaciones.trim()),
        ].join(','),
      );
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `IQO071_Practica3_Pitot_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!open) return null;

  const isSidePanel = zoomInfo !== null;
  const completedSteps = PITOT_GUIDE_STEPS.filter((s) => notebook.checkedSteps[s.id]).length;

  return (
    <div
      className={`fixed z-30 flex flex-col transition-all ${
        isSidePanel
          ? 'top-3 right-3 bottom-3 w-[min(540px,48vw)]'
          : 'top-1/2 left-1/2 h-[min(86vh,760px)] w-[min(920px,94vw)] -translate-x-1/2 -translate-y-1/2'
      }`}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Physical masonite clipboard frame matching Practice 1 & 2 */}
      <div className="relative flex h-full flex-col overflow-hidden rounded-xl border-4 border-[#6c4f35] bg-[#8b6747] p-2.5 shadow-2xl">
        <div className="mx-auto mb-1.5 flex h-5 w-36 items-center justify-center rounded-t-md border border-slate-500 bg-gradient-to-b from-slate-300 to-slate-400 shadow-inner">
          <div className="h-1.5 w-16 rounded-full bg-slate-600/60" />
        </div>

        {/* Paper sheet */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md bg-[#fbfaf6] text-slate-900 shadow-inner">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 bg-[#f3efe5] px-4 py-2.5">
            <div className="min-w-0">
              <div className="text-[11px] font-mono font-semibold tracking-wide text-slate-500 uppercase">
                IQO071 · Práctica 3 · Tubo de Pitot (PVC)
              </div>
              <div className="truncate font-display text-sm font-bold text-slate-900">
                {zoomInfo ? `Inspección: ${zoomInfo.label}` : 'Tablilla de registro manual (Δh en in)'}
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
                    Guía ({completedSteps}/{PITOT_GUIDE_STEPS.length})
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
                Marca cada paso al completarlo en el equipo. Ningún valor se rellena automáticamente: lee el menisco en
                el manómetro diferencial y anota las 3 series por radio.
              </p>
              <div className="space-y-2.5">
                {PITOT_GUIDE_STEPS.map((step) => {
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
              {/* Ambient T, P_atm & zero verification note */}
              <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-[#f6f3eb] px-4 py-2 text-xs">
                <label className="flex items-center gap-1.5">
                  <span className="font-medium text-slate-700">T_aire (°C):</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="—"
                    value={notebook.airTempC}
                    onChange={(e) => onUpdateHeader('airTempC', e.target.value)}
                    className="w-16 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs focus:border-sky-600 focus:outline-none"
                  />
                </label>
                <label className="flex items-center gap-1.5">
                  <span className="font-medium text-slate-700">P_atm (mmHg):</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="—"
                    value={notebook.pAtmMmHg}
                    onChange={(e) => onUpdateHeader('pAtmMmHg', e.target.value)}
                    className="w-20 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs focus:border-sky-600 focus:outline-none"
                  />
                </label>
                <label className="flex min-w-[150px] flex-1 items-center gap-1.5">
                  <span className="font-medium text-slate-700 whitespace-nowrap">Cero 0 Hz:</span>
                  <input
                    type="text"
                    placeholder="0.00 in verificado"
                    value={notebook.zeroVerifiedNote}
                    onChange={(e) => onUpdateHeader('zeroVerifiedNote', e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs focus:border-sky-600 focus:outline-none"
                  />
                </label>
              </div>

              {/* Frequency tabs (8, 15, 25, 38 Hz) */}
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2">
                <div className="flex items-center gap-1">
                  {PITOT_FREQUENCIES_HZ.map((fHz) => {
                    const active = activeFreqHz === fHz;
                    const filledCount = notebook.rows.filter(
                      (r) =>
                        r.frecuenciaHz === fHz &&
                        (r.serie1In.trim() !== '' || r.serie2In.trim() !== '' || r.serie3In.trim() !== ''),
                    ).length;
                    return (
                      <button
                        key={fHz}
                        type="button"
                        onClick={() => onActiveFreqChange(fHz)}
                        className={`rounded px-2.5 py-1 text-xs font-mono font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-sky-700 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {fHz} Hz{filledCount > 0 ? ` (${filledCount})` : ''}
                      </button>
                    );
                  })}
                </div>
                <span className="hidden sm:inline text-[11px] font-mono text-slate-500">
                  D = {(config.ductDiameterM * 100).toFixed(1)} cm · Δh en pulgadas (in)
                </span>
              </div>

              {/* Editable 15-point radial traverse table */}
              <div className="min-h-0 flex-1 overflow-auto px-3 py-2">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="sticky top-0 z-10 border-b border-slate-300 bg-[#f3efe5] text-left text-[11px] text-slate-700">
                      <th className="px-2 py-1.5 font-mono">Radio r (cm)</th>
                      <th className="px-1.5 py-1.5 font-mono">Serie 1 (in)</th>
                      <th className="px-1.5 py-1.5 font-mono">Serie 2 (in)</th>
                      <th className="px-1.5 py-1.5 font-mono">Serie 3 (in)</th>
                      <th className="px-1.5 py-1.5">Observaciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map((row) => {
                      const isCenter = Math.abs(row.radioCm) < 0.01;
                      return (
                        <tr
                          key={row.id}
                          className={`border-b border-slate-200/80 ${
                            isCenter ? 'bg-amber-50/75 font-semibold' : 'hover:bg-slate-50/80'
                          }`}
                        >
                          <td className="px-2 py-1 font-mono whitespace-nowrap">
                            <span className={isCenter ? 'text-amber-900 font-bold' : 'text-slate-800'}>
                              {row.radioCm > 0 ? `+${row.radioCm.toFixed(1)}` : row.radioCm.toFixed(1)}
                            </span>
                            {isCenter && (
                              <span className="ml-1 text-[10px] font-sans font-semibold text-amber-700">
                                (eje)
                              </span>
                            )}
                          </td>
                          {(['serie1In', 'serie2In', 'serie3In'] as const).map((field) => (
                            <td key={field} className="px-1 py-1">
                              <input
                                type="text"
                                inputMode="decimal"
                                placeholder="0.00"
                                value={row[field]}
                                onChange={(e) =>
                                  onUpdateRowField(row.id, row.frecuenciaHz, row.radioCm, field, e.target.value)
                                }
                                className="w-full min-w-[58px] rounded border border-slate-300 bg-white px-1.5 py-1 font-mono text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
                              />
                            </td>
                          ))}
                          <td className="px-1 py-1">
                            <input
                              type="text"
                              placeholder="—"
                              value={row.observaciones}
                              onChange={(e) =>
                                onUpdateRowField(
                                  row.id,
                                  row.frecuenciaHz,
                                  row.radioCm,
                                  'observaciones',
                                  e.target.value,
                                )
                              }
                              className="w-full min-w-[90px] rounded border border-slate-300 bg-white px-1.5 py-1 text-xs text-slate-800 focus:border-sky-600 focus:outline-none"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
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
