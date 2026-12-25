import React, { useEffect, useState } from 'react';
import {
  PUMP_GUIDE_STEPS,
  PumpArrangement,
  PumpNotebookData,
  PumpNotebookRow,
  PumpSimConfig,
} from '../sim/pumps/config';
import { PumpZoomInfo } from '../scene/PumpLabScene';
import { Check, ClipboardList, Download, FileSpreadsheet, Plus, X } from 'lucide-react';

interface PumpClipboardOverlayProps {
  open: boolean;
  zoomInfo: PumpZoomInfo | null;
  config: PumpSimConfig;
  notebook: PumpNotebookData;
  activeRowId: string;
  onActiveRowChange: (rowId: string) => void;
  onUpdateHeader: (field: 'waterTempC' | 'pAtmMmHg', val: string) => void;
  onUpdateRowField: (rowId: string, field: keyof PumpNotebookRow, val: string) => void;
  onAddRunRow: (configuracion: PumpArrangement) => void;
  onToggleStep: (stepId: string) => void;
  onClose: () => void;
  onFinishAndReview: () => void;
}

export const PumpClipboardOverlay: React.FC<PumpClipboardOverlayProps> = ({
  open,
  zoomInfo,
  config,
  notebook,
  activeRowId,
  onActiveRowChange,
  onUpdateHeader,
  onUpdateRowField,
  onAddRunRow,
  onToggleStep,
  onClose,
  onFinishAndReview,
}) => {
  const showGuideByDefault = config.helpLevel === 'guided' && !zoomInfo;
  const [face, setFace] = useState<'guide' | 'data'>(showGuideByDefault ? 'guide' : 'data');
  const [filterCfg, setFilterCfg] = useState<'todas' | PumpArrangement>('todas');

  useEffect(() => {
    if (zoomInfo) {
      setFace('data');
    }
  }, [zoomInfo]);

  const visibleRows =
    filterCfg === 'todas'
      ? notebook.rows
      : notebook.rows.filter((r) => r.configuracion === filterCfg);

  const exportCsv = () => {
    const lines: string[] = [];
    lines.push('# IQO071 Practica 2 - Bombas Centrifugas en Serie y Paralelo (UNMSM)');
    lines.push(
      `# T_agua_anotada_C,${notebook.waterTempC.trim()},P_atm_anotada_mmHg,${notebook.pAtmMmHg.trim()},Vol_ref_m3,${config.referenceVolumeM3}`,
    );
    lines.push(
      [
        'Configuracion',
        'Corrida',
        'Volumen_m3',
        't1_s',
        't2_s',
        't3_s',
        'P_succion_kPa',
        'P_descarga_kPa',
        'H_m',
        'BHP_kW',
        'HPH_kW',
        'NPSH_d_m',
        'NPSH_r_m',
        'Observaciones',
      ].join(','),
    );
    for (const r of notebook.rows) {
      const safeObs = `"${r.observaciones.replace(/"/g, '""')}"`;
      lines.push(
        [
          r.configuracion,
          r.corrida,
          r.volumenM3.trim(),
          r.t1s.trim(),
          r.t2s.trim(),
          r.t3s.trim(),
          r.pSuccionKpa.trim(),
          r.pDescargaKpa.trim(),
          r.hUsefulM.trim(),
          r.bhpKw.trim(),
          r.hphKw.trim(),
          r.npshDispM.trim(),
          r.npshReqM.trim(),
          safeObs,
        ].join(','),
      );
    }

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `IQO071_Practica2_Bombas.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!open && !zoomInfo) return null;

  const isFieldFocused = (field: keyof PumpNotebookRow) => {
    if (!zoomInfo) return false;
    if (zoomInfo.kind === 'gauge_suction' && field === 'pSuccionKpa') return true;
    if (zoomInfo.kind === 'gauge_discharge' && field === 'pDescargaKpa') return true;
    if (zoomInfo.kind === 'panel_wattmeter' && field === 'bhpKw') return true;
    if (zoomInfo.kind === 'aforo_scale' && (field === 't1s' || field === 't2s' || field === 't3s')) return true;
    return false;
  };

  return (
    <div
      className={`fixed z-30 flex items-center justify-center transition-transform duration-200 ${
        zoomInfo
          ? 'top-4 bottom-4 right-4 w-[min(620px,50vw)]'
          : 'top-6 bottom-6 right-6 w-[min(740px,94vw)]'
      }`}
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Physical Masonite Clipboard Backing (exact visual continuity with Practice 1) */}
      <div className="relative flex h-full w-full flex-col rounded-xl border-2 border-[#4e3824] bg-[#6e5034] p-3 pt-7 shadow-2xl">
        <div className="pointer-events-none absolute -top-2 left-1/2 flex -translate-x-1/2 flex-col items-center">
          <div className="h-4 w-28 rounded-t-md border border-slate-500 bg-gradient-to-b from-slate-200 via-slate-300 to-slate-400 shadow" />
          <div className="h-3.5 w-36 rounded-b-sm border border-slate-500 bg-gradient-to-b from-slate-300 to-slate-400 shadow-sm" />
        </div>

        <div className="paper-grid flex min-h-0 flex-1 flex-col overflow-hidden rounded-sm border border-stone-300 text-slate-900 shadow-inner">
          {/* Header Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-300 bg-[#f4f1e6] px-3.5 py-2">
            <div className="flex items-center gap-1 rounded bg-stone-200/80 p-0.5">
              <button
                type="button"
                onClick={() => setFace('guide')}
                className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-semibold whitespace-nowrap cursor-pointer ${
                  face === 'guide' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ClipboardList className="h-3.5 w-3.5" />
                Guía
              </button>
              <button
                type="button"
                onClick={() => setFace('data')}
                className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-semibold whitespace-nowrap cursor-pointer ${
                  face === 'data' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Datos
              </button>
            </div>

            <div className="flex items-center gap-1.5 min-w-0">
              {zoomInfo && (
                <span className="text-[11px] font-medium text-sky-800 truncate max-w-[210px]">
                  Leyendo: {zoomInfo.label}
                </span>
              )}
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
                  Hoja de Procedimiento — Práctica 2: Bombas Centrífugas (IQO071)
                </h3>
                {config.helpLevel === 'clipboard_only' ? (
                  <p className="mt-3 text-xs leading-relaxed text-slate-600">
                    Modo <strong>Solo tablilla de datos</strong> activo. Cambia a la cara <strong>Datos</strong> para
                    registrar manualmente tus lecturas de serie y paralelo.
                  </p>
                ) : (
                  <>
                    <p className="mt-1 text-xs text-slate-600">
                      Marca cada etapa conforme la ejecutas. Volumen de referencia para aforo:{' '}
                      <strong className="font-mono">{config.referenceVolumeM3.toFixed(3)} m³</strong> (18 L por réplica).
                    </p>
                    <ul className="mt-3 space-y-2">
                      {PUMP_GUIDE_STEPS.map((st, idx) => {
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

                    <div className="mt-4 border-t border-stone-300 pt-3 text-[11px] text-slate-600 space-y-1">
                      <p className="font-semibold text-slate-800">Esquema de válvulas del banco</p>
                      <p>
                        <strong className="font-mono text-amber-900">SERIE:</strong> V_SUC1 abierta · V_SERIE abierta ·
                        V_SUC2 cerrada · V_PAR1 cerrada · regular caudal con V_ESTRANG.
                      </p>
                      <p>
                        <strong className="font-mono text-emerald-900">PARALELO:</strong> V_SUC1 abierta · V_SUC2
                        abierta · V_PAR1 abierta · V_SERIE cerrada · regular caudal con V_ESTRANG.
                      </p>
                      <p>
                        <strong className="font-mono text-sky-900">Cebado:</strong> accionar V_CEBADO antes de energizar
                        Bomba 1 y Bomba 2.
                      </p>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {/* Ambient conditions header + Series/Parallel filter */}
                <div className="flex flex-wrap items-end justify-between gap-2.5 border-b border-stone-300 pb-3">
                  <div className="flex flex-wrap items-end gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">T_agua (°C)</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="ej. 24.0"
                        value={notebook.waterTempC}
                        onChange={(e) => onUpdateHeader('waterTempC', e.target.value)}
                        className={`mt-1 w-20 rounded border px-2 py-1 text-xs font-mono bg-white focus:outline-none ${
                          zoomInfo?.kind === 'suction_thermometer'
                            ? 'border-sky-600 ring-2 ring-sky-200'
                            : 'border-stone-400 focus:border-sky-700'
                        }`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">P_atm (mmHg)</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="ej. 760"
                        value={notebook.pAtmMmHg}
                        onChange={(e) => onUpdateHeader('pAtmMmHg', e.target.value)}
                        className="mt-1 w-20 rounded border border-stone-400 px-2 py-1 text-xs font-mono bg-white focus:border-sky-700 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-1 rounded bg-stone-200/80 p-0.5 text-[11px] font-semibold">
                    {(['todas', 'serie', 'paralelo'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setFilterCfg(f)}
                        className={`rounded px-2 py-0.5 capitalize cursor-pointer ${
                          filterCfg === f ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Editable Runs Table (manual entry only — zero auto-fill) */}
                <div className="w-full overflow-x-auto pb-1.5">
                  <table className="w-full min-w-[780px] border-collapse text-[11px] font-mono tabular-nums">
                    <thead>
                      <tr className="border-b border-stone-400 bg-stone-200/90 text-slate-800">
                        <th className="sticky left-0 z-10 bg-stone-200 px-1.5 py-1 text-left">Corrida</th>
                        <th className="px-1 py-1 text-center">V (m³)</th>
                        <th className="px-1 py-1 text-center">t1 (s)</th>
                        <th className="px-1 py-1 text-center">t2 (s)</th>
                        <th className="px-1 py-1 text-center">t3 (s)</th>
                        <th className="px-1 py-1 text-center">P_suc (kPa)</th>
                        <th className="px-1 py-1 text-center">P_desc (kPa)</th>
                        <th className="px-1 py-1 text-center">H (m)</th>
                        <th className="px-1 py-1 text-center">BHP (kW)</th>
                        <th className="px-1 py-1 text-center">HPH (kW)</th>
                        <th className="px-1 py-1 text-center">NPSH_d (m)</th>
                        <th className="px-1 py-1 text-center">NPSH_r (m)</th>
                        <th className="px-1 py-1 text-left">Observaciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleRows.map((row) => {
                        const isActive = row.id === activeRowId;
                        const badgeCls =
                          row.configuracion === 'serie'
                            ? 'text-amber-900 bg-amber-100/90'
                            : 'text-emerald-900 bg-emerald-100/90';
                        const numFields: Array<{ key: keyof PumpNotebookRow; w: string }> = [
                          { key: 'volumenM3', w: 'w-14' },
                          { key: 't1s', w: 'w-12' },
                          { key: 't2s', w: 'w-12' },
                          { key: 't3s', w: 'w-12' },
                          { key: 'pSuccionKpa', w: 'w-14' },
                          { key: 'pDescargaKpa', w: 'w-14' },
                          { key: 'hUsefulM', w: 'w-14' },
                          { key: 'bhpKw', w: 'w-14' },
                          { key: 'hphKw', w: 'w-14' },
                          { key: 'npshDispM', w: 'w-14' },
                          { key: 'npshReqM', w: 'w-14' },
                        ];
                        return (
                          <tr
                            key={row.id}
                            onClick={() => onActiveRowChange(row.id)}
                            className={`border-b border-stone-200 ${isActive ? 'bg-sky-50/75' : ''}`}
                          >
                            <td
                              className={`sticky left-0 z-10 whitespace-nowrap px-1.5 py-1 font-semibold ${
                                isActive ? 'bg-sky-100 text-slate-950' : 'bg-[#fbf8ef] text-slate-800'
                              }`}
                            >
                              <span className={`rounded px-1 py-0.5 text-[10px] uppercase ${badgeCls}`}>
                                {row.configuracion === 'serie' ? 'SER' : 'PAR'} {row.corrida}
                              </span>
                            </td>
                            {numFields.map(({ key, w }) => {
                              const focused = isActive && isFieldFocused(key);
                              return (
                                <td key={key} className="p-0.5">
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    value={String(row[key])}
                                    onFocus={() => onActiveRowChange(row.id)}
                                    onChange={(e) => onUpdateRowField(row.id, key, e.target.value)}
                                    className={`${w} rounded border bg-white px-1 py-0.5 text-center text-[11px] tabular-nums focus:outline-none ${
                                      focused
                                        ? 'border-sky-600 ring-1 ring-sky-300 font-semibold'
                                        : 'border-stone-300 focus:border-sky-700'
                                    }`}
                                  />
                                </td>
                              );
                            })}
                            <td className="p-0.5">
                              <input
                                type="text"
                                value={row.observaciones}
                                placeholder="ej. estable / NPSH OK"
                                onFocus={() => onActiveRowChange(row.id)}
                                onChange={(e) => onUpdateRowField(row.id, 'observaciones', e.target.value)}
                                className="w-32 rounded border border-stone-300 bg-white px-1.5 py-0.5 font-sans text-[11px] focus:border-sky-700 focus:outline-none"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Add extra run buttons */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onAddRunRow('serie')}
                    className="inline-flex items-center gap-1 rounded border border-stone-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-stone-100 cursor-pointer"
                  >
                    <Plus className="h-3 w-3" /> Corrida Serie
                  </button>
                  <button
                    type="button"
                    onClick={() => onAddRunRow('paralelo')}
                    className="inline-flex items-center gap-1 rounded border border-stone-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-stone-100 cursor-pointer"
                  >
                    <Plus className="h-3 w-3" /> Corrida Paralelo
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Bottom Sheet Actions */}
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
