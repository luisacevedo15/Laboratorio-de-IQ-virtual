import React, { useState } from 'react';
import { HelpLevel, PRESETS, PresetId, SEGMENT_SPECS, SimConfig } from '../sim/config';
import { ChevronDown, ChevronUp, RefreshCw } from 'lucide-react';
import type { LabLightingMode } from '../scene/labLighting';

interface PreLabSetupProps {
  config: SimConfig;
  onChange: (next: SimConfig) => void;
  onEnterLab: () => void;
  lightingMode: LabLightingMode;
  onLightingChange: (mode: LabLightingMode) => void;
}

const HELP_OPTIONS: Array<{ id: HelpLevel; title: string; desc: string }> = [
  {
    id: 'guided',
    title: 'Con guía',
    desc: 'Pasos operativos visibles y marcables en la cara Guía de la tablilla. Sin lecturas automáticas.',
  },
  {
    id: 'clipboard_only',
    title: 'Solo tablilla de datos',
    desc: 'Sin recordatorios de procedimiento; únicamente la hoja de registro manual y el equipo.',
  },
  {
    id: 'faults',
    title: 'Con fallas activas',
    desc: 'Aire atrapado en 1–3 mangueras aleatorias, mayor fluctuación de menisco y rugosidad envejecida oculta.',
  },
];

export const PreLabSetup: React.FC<PreLabSetupProps> = ({
  config, onChange, onEnterLab, lightingMode, onLightingChange,
}) => {
  const [showGeometry, setShowGeometry] = useState(false);

  const selectPreset = (presetId: PresetId) => {
    const base = PRESETS[presetId];
    onChange({
      ...config,
      ...base,
      segmentLengthsM: [...base.segmentLengthsM],
      q0HeightsM: [...base.q0HeightsM],
    });
  };

  const updateNumber = <K extends keyof SimConfig>(key: K, raw: string, scale = 1) => {
    const num = Number.parseFloat(raw);
    if (!Number.isFinite(num)) return;
    onChange({ ...config, [key]: num * scale });
  };

  const updateLength = (idx: number, raw: string) => {
    const num = Number.parseFloat(raw);
    if (!Number.isFinite(num) || num <= 0) return;
    const next = [...config.segmentLengthsM];
    next[idx] = num;
    onChange({ ...config, segmentLengthsM: next });
  };

  const updateQ0 = (idx: number, rawCm: string) => {
    const num = Number.parseFloat(rawCm);
    if (!Number.isFinite(num) || num <= 0) return;
    const next = [...config.q0HeightsM];
    next[idx] = num / 100;
    onChange({ ...config, q0HeightsM: next });
  };

  const randomizeSeed = () => {
    onChange({ ...config, seed: Math.floor(100000 + Math.random() * 899999) });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-6 py-4">
          <div className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            IQO071 · Práctica 1
          </div>
          <div className="hidden md:flex items-center gap-3 text-xs text-slate-500">
            <span>UNMSM</span>
            <span aria-hidden="true">·</span>
            <span>Laboratorio de Operaciones Unitarias</span>
            <span aria-hidden="true">·</span>
            <span>Pérdidas por fricción en tuberías y accesorios</span>
          </div>
          <button
            type="button"
            onClick={onEnterLab}
            className="rounded-md bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Entrar al laboratorio
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">
        <div className="mb-8 max-w-3xl">
          <p className="text-xs font-medium text-slate-500 mb-2">
            Configuración previa a la práctica · Único punto de ajuste de parámetros
          </p>
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 text-balance">
            Pérdidas por fricción en tuberías y accesorios
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            Una vez dentro de la sala trabajarás en primera persona frente al banco hidráulico sin paneles digitales
            de apoyo. Todas las lecturas se obtienen directamente de las escalas graduadas y se anotan manualmente en
            la tablilla.
          </p>
          <fieldset className="mt-5">
            <legend className="mb-2 text-sm font-semibold text-slate-800">Iluminación</legend>
            <div className="inline-flex gap-2">
              {(['normal', 'tarde'] as const).map(mode => (
                <label key={mode} className="cursor-pointer">
                  <input
                    className="peer sr-only"
                    type="radio"
                    name="lightingMode"
                    checked={lightingMode === mode}
                    onChange={() => onLightingChange(mode)}
                  />
                  <span className="block rounded-md border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 peer-checked:border-sky-700 peer-checked:bg-sky-50 peer-focus-visible:ring-2 peer-focus-visible:ring-sky-700">
                    {mode === 'tarde' ? 'Tarde' : 'Normal'}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Left column: Help Level + Equipment Preset */}
          <div className="space-y-8 lg:col-span-5">
            <section className="rounded-lg border border-slate-200 bg-white p-6">
              <h2 className="font-display text-base font-semibold text-slate-900">1. Nivel de ayuda</h2>
              <p className="mt-1 text-xs text-slate-500">
                Define el grado de guía operativa y las condiciones experimentales del banco.
              </p>

              <div className="mt-4 space-y-2.5">
                {HELP_OPTIONS.map((opt) => {
                  const active = config.helpLevel === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChange({ ...config, helpLevel: opt.id })}
                      className={`w-full rounded-md border p-3.5 text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-sky-700 bg-sky-50/70'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-sm font-semibold text-slate-900">{opt.title}</span>
                        <span
                          className={`h-3.5 w-3.5 rounded-full border ${
                            active ? 'border-sky-700 bg-sky-700' : 'border-slate-300 bg-white'
                          }`}
                        />
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600">{opt.desc}</p>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="rounded-lg border border-slate-200 bg-white p-6">
              <h2 className="font-display text-base font-semibold text-slate-900">Controles dentro de la sala</h2>
              <dl className="mt-4 space-y-2.5 text-xs">
                <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                  <dt className="font-medium text-slate-700">Caminar y mirar</dt>
                  <dd className="font-mono text-slate-600 text-right">WASD · Ratón para mirar</dd>
                </div>
                <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                  <dt className="font-medium text-slate-700">Válvulas (descarga y alimentación)</dt>
                  <dd className="font-mono text-slate-600 text-right">Arrastrar o rueda del mouse</dd>
                </div>
                <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                  <dt className="font-medium text-slate-700">Leer instrumentos / Purgar aire</dt>
                  <dd className="font-mono text-slate-600 text-right">Clic directo en escala o manguera</dd>
                </div>
                <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                  <dt className="font-medium text-slate-700">Tablilla en mano (Guía / Datos)</dt>
                  <dd className="font-mono text-slate-600 text-right">Tab o C</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="font-medium text-slate-700">Cronómetro de aforo (0–5–10–15 cm)</dt>
                  <dd className="font-mono text-slate-600 text-right">Espacio (Lap) · R (Reiniciar)</dd>
                </div>
              </dl>
            </section>
          </div>

          {/* Right column: Equipment Preset & Editable Parameters */}
          <div className="space-y-6 lg:col-span-7">
            <section className="rounded-lg border border-slate-200 bg-white p-6">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900">2. Perfil del equipo</h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Acero galvanizado Cd. 40 (Di 2&quot; = 0.0525 m, Di 1½&quot; = 0.0409 m) · Manómetro Hg bajo agua
                  </p>
                </div>
                <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => selectPreset('perfil_2026')}
                    className={`rounded px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      config.presetId === 'perfil_2026'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Perfil 2026
                  </button>
                  <button
                    type="button"
                    onClick={() => selectPreset('perfil_2023')}
                    className={`rounded px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      config.presetId === 'perfil_2023'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Perfil 2023
                  </button>
                </div>
              </div>

              <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                {/* Target elevated tank level */}
                <div>
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-700">Nivel objetivo tanque elevado (cm)</label>
                    <div className="flex gap-1.5 text-[11px]">
                      {[86, 90, 100].map((cm) => (
                        <button
                          key={cm}
                          type="button"
                          onClick={() => onChange({ ...config, targetLevelM: cm / 100 })}
                          className={`rounded px-1.5 py-0.5 font-mono cursor-pointer ${
                            Math.round(config.targetLevelM * 100) === cm
                              ? 'bg-sky-700 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {cm}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="number"
                    step="1"
                    min="40"
                    max="115"
                    value={Number((config.targetLevelM * 100).toFixed(1))}
                    onChange={(e) => updateNumber('targetLevelM', e.target.value, 0.01)}
                    className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                  />
                </div>

                {/* Water temperature */}
                <div>
                  <label className="text-xs font-medium text-slate-700">Temperatura del agua T_agua (°C)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="10"
                    max="40"
                    value={config.waterTempC}
                    onChange={(e) => updateNumber('waterTempC', e.target.value)}
                    className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                  />
                </div>

                {/* Atmospheric pressure */}
                <div>
                  <label className="text-xs font-medium text-slate-700">Presión atmosférica P_atm (mmHg)</label>
                  <input
                    type="number"
                    step="1"
                    min="500"
                    max="780"
                    value={config.pAtmMmHg}
                    onChange={(e) => updateNumber('pAtmMmHg', e.target.value)}
                    className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                  />
                </div>

                {/* Venturi throat diameter */}
                <div>
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-700">Garganta Venturi d_g (m)</label>
                    <div className="flex gap-1.5 text-[11px]">
                      {[0.0175, 0.018].map((dg) => (
                        <button
                          key={dg}
                          type="button"
                          onClick={() => onChange({ ...config, venturiThroatM: dg })}
                          className={`rounded px-1.5 py-0.5 font-mono cursor-pointer ${
                            Math.abs(config.venturiThroatM - dg) < 1e-5
                              ? 'bg-sky-700 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {dg}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="number"
                    step="0.0005"
                    min="0.012"
                    max="0.030"
                    value={config.venturiThroatM}
                    onChange={(e) => updateNumber('venturiThroatM', e.target.value)}
                    className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                  />
                </div>

                {/* Discharge tank dimensions */}
                <div className="sm:col-span-2">
                  <label className="text-xs font-medium text-slate-700">
                    Dimensiones del tanque de descarga (ancho × largo × alto, m)
                  </label>
                  <div className="mt-1.5 grid grid-cols-3 gap-2.5">
                    <input
                      type="number"
                      step="0.002"
                      min="0.25"
                      max="1.0"
                      value={config.dischargeTankWidthM}
                      onChange={(e) => updateNumber('dischargeTankWidthM', e.target.value)}
                      aria-label="Ancho tanque descarga (m)"
                      className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                    />
                    <input
                      type="number"
                      step="0.002"
                      min="0.25"
                      max="1.0"
                      value={config.dischargeTankLengthM}
                      onChange={(e) => updateNumber('dischargeTankLengthM', e.target.value)}
                      aria-label="Largo tanque descarga (m)"
                      className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                    />
                    <input
                      type="number"
                      step="0.002"
                      min="0.35"
                      max="1.2"
                      value={config.dischargeTankHeightM}
                      onChange={(e) => updateNumber('dischargeTankHeightM', e.target.value)}
                      aria-label="Alto tanque descarga (m)"
                      className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Catalog Roughness */}
                <div>
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-700">Rugosidad ε catálogo (m)</label>
                    <div className="flex gap-1.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => onChange({ ...config, roughnessCatalogM: 0.00015 })}
                        className={`rounded px-1.5 py-0.5 cursor-pointer ${
                          Math.abs(config.roughnessCatalogM - 0.00015) < 1e-6
                            ? 'bg-sky-700 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        Galv.
                      </button>
                      <button
                        type="button"
                        onClick={() => onChange({ ...config, roughnessCatalogM: 0.000046 })}
                        className={`rounded px-1.5 py-0.5 cursor-pointer ${
                          Math.abs(config.roughnessCatalogM - 0.000046) < 1e-6
                            ? 'bg-sky-700 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        Comercial
                      </button>
                    </div>
                  </div>
                  <input
                    type="number"
                    step="0.00001"
                    min="0.000001"
                    max="0.002"
                    value={config.roughnessCatalogM}
                    onChange={(e) => updateNumber('roughnessCatalogM', e.target.value)}
                    className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                  />
                </div>

                {/* Random Seed */}
                <div>
                  <label className="text-xs font-medium text-slate-700">Semilla aleatoria (ruido / fallas)</label>
                  <div className="mt-1.5 flex gap-2">
                    <input
                      type="number"
                      step="1"
                      value={config.seed}
                      onChange={(e) => updateNumber('seed', e.target.value)}
                      className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={randomizeSeed}
                      title="Nueva semilla"
                      className="inline-flex items-center justify-center rounded-md border border-slate-300 bg-slate-50 px-3 text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      <RefreshCw className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Collapsible detailed lengths & Q0 reference heights */}
              <div className="mt-6 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setShowGeometry((v) => !v)}
                  className="flex w-full items-center justify-between text-xs font-semibold text-slate-700 hover:text-slate-900 cursor-pointer"
                >
                  <span>Longitudes de tramo (11 tramos) y alturas de referencia Q0 (P1–P12)</span>
                  {showGeometry ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>

                {showGeometry && (
                  <div className="mt-4 space-y-5">
                    <div>
                      <p className="mb-2 text-[11px] font-medium text-slate-500">Longitudes L_tramo (m)</p>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {SEGMENT_SPECS.map((seg, i) => (
                          <label key={seg.label} className="block">
                            <span className="block text-[11px] text-slate-500 truncate" title={seg.accessoryName}>
                              {seg.label} · {seg.accessoryName}
                            </span>
                            <input
                              type="number"
                              step="0.01"
                              min="0.2"
                              value={config.segmentLengthsM[i]}
                              onChange={(e) => updateLength(i, e.target.value)}
                              className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-xs"
                            />
                          </label>
                        ))}
                      </div>
                    </div>

                    <div>
                      <p className="mb-2 text-[11px] font-medium text-slate-500">
                        Alturas de referencia en reposo Q0 (cm)
                      </p>
                      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                        {config.q0HeightsM.map((valM, i) => (
                          <label key={i} className="block">
                            <span className="block text-[11px] font-mono text-slate-600">P{i + 1}</span>
                            <input
                              type="number"
                              step="0.1"
                              value={Number((valM * 100).toFixed(2))}
                              onChange={(e) => updateQ0(i, e.target.value)}
                              className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-xs"
                            />
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-6 flex items-center justify-end border-t border-slate-100 pt-5">
                <button
                  type="button"
                  onClick={onEnterLab}
                  className="rounded-md bg-sky-700 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-sky-800 cursor-pointer"
                >
                  Entrar al laboratorio
                </button>
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
};
