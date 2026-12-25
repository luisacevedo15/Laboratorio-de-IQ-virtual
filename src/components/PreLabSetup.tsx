import React, { useState } from 'react';
import { HelpLevel, PRESETS, PresetId, SEGMENT_SPECS, SimConfig } from '../sim/config';
import {
  EFFLUX_TANK_IDS,
  EFFLUX_TANKS,
  EFFLUX_TUBE_IDS,
  EFFLUX_TUBES,
  EffluxSimConfig,
  TankId,
  TubeId,
} from '../sim/efflux/config';
import { PITOT_FREQUENCIES_HZ, PITOT_RADII_CM, PitotSimConfig } from '../sim/pitot/config';
import { PRACTICE_LIST, PRACTICE_REGISTRY, PracticeId } from '../sim/practices';
import { PumpSimConfig } from '../sim/pumps/config';
import { ChevronDown, ChevronUp, GripVertical, Mouse, MousePointer2, RefreshCw } from 'lucide-react';

interface PreLabSetupProps {
  practiceId: PracticeId;
  onPracticeChange: (id: PracticeId) => void;
  config: SimConfig;
  onChange: (next: SimConfig) => void;
  pumpConfig: PumpSimConfig;
  onPumpConfigChange: (next: PumpSimConfig) => void;
  pitotConfig: PitotSimConfig;
  onPitotConfigChange: (next: PitotSimConfig) => void;
  effluxConfig: EffluxSimConfig;
  onEffluxConfigChange: (next: EffluxSimConfig) => void;
  onEnterLab: () => void;
}

const HELP_OPTIONS_P1: Array<{ id: HelpLevel; title: string; desc: string }> = [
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

const HELP_OPTIONS_P2: Array<{ id: HelpLevel; title: string; desc: string }> = [
  {
    id: 'guided',
    title: 'Con guía',
    desc: 'Pasos operativos marcables (cebado, serie, paralelo, aforo y NPSH) en la cara Guía. Sin lecturas automáticas.',
  },
  {
    id: 'clipboard_only',
    title: 'Solo tablilla de datos',
    desc: 'Sin recordatorios de secuencia; únicamente la tablilla de corridas y el banco de bombas.',
  },
  {
    id: 'faults',
    title: 'Con fallas activas',
    desc: 'Bombas inicialmente sin cebar, mayor oscilación en agujas Bourdon y mayor sensibilidad a cavitación.',
  },
];

const HELP_OPTIONS_P3: Array<{ id: HelpLevel; title: string; desc: string }> = [
  {
    id: 'guided',
    title: 'Con guía',
    desc: 'Pasos operativos marcables (cero a 0 Hz, alineación Pitot, barrido en 8/15/25/38 Hz y 3 series) en la cara Guía.',
  },
  {
    id: 'clipboard_only',
    title: 'Solo tablilla de datos',
    desc: 'Sin recordatorios de secuencia; únicamente la hoja editable por frecuencia y el túnel de aire PVC.',
  },
  {
    id: 'faults',
    title: 'Con fallas activas',
    desc: 'Desfase inicial de cero mayor, boquilla Pitot inicialmente desalineada y mayor fluctuación turbulenta del menisco.',
  },
];

const HELP_OPTIONS_P4: Array<{ id: HelpLevel; title: string; desc: string }> = [
  {
    id: 'guided',
    title: 'Con guía',
    desc: 'Pasos operativos marcables (inspección geométrica, enrase en 30 cm, reposo superficial y 6 tramos de 5 cm) en la cara Guía.',
  },
  {
    id: 'clipboard_only',
    title: 'Solo tablilla de datos',
    desc: 'Sin recordatorios de secuencia; únicamente la hoja editable por tanque/tubo y el banco de escurrimiento.',
  },
  {
    id: 'faults',
    title: 'Con fallas activas',
    desc: 'Tanque inicialmente parcialmente lleno con agitación superficial y ligera dispersión hidráulica entre tubos.',
  },
];

function Keycap({ children }: { children: string }) {
  return <kbd className="inline-flex h-6 min-w-6 items-center justify-center rounded border border-slate-300 border-b-2 bg-slate-50 px-1.5 font-mono font-semibold text-slate-800">{children}</kbd>;
}

function Control({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2 last:border-0 last:pb-0">
      <dt className="font-medium text-slate-700">{label}</dt>
      <dd className="flex shrink-0 flex-wrap items-center justify-end gap-1 text-slate-700">{children}</dd>
    </div>
  );
}

export const PreLabSetup: React.FC<PreLabSetupProps> = ({
  practiceId,
  onPracticeChange,
  config,
  onChange,
  pumpConfig,
  onPumpConfigChange,
  pitotConfig,
  onPitotConfigChange,
  effluxConfig,
  onEffluxConfigChange,
  onEnterLab,
}) => {
  const [showGeometry, setShowGeometry] = useState(false);
  const [showPumpDetails, setShowPumpDetails] = useState(false);
  const [showPitotDetails, setShowPitotDetails] = useState(false);
  const [showEffluxDetails, setShowEffluxDetails] = useState(false);

  const practiceDef = PRACTICE_REGISTRY[practiceId];
  const isP2 = practiceId === 'practica_2';
  const isP3 = practiceId === 'practica_3';
  const isP4 = practiceId === 'practica_4';
  const helpOptions = isP4
    ? HELP_OPTIONS_P4
    : isP3
    ? HELP_OPTIONS_P3
    : isP2
    ? HELP_OPTIONS_P2
    : HELP_OPTIONS_P1;
  const activeHelpLevel = isP4
    ? effluxConfig.helpLevel
    : isP3
    ? pitotConfig.helpLevel
    : isP2
    ? pumpConfig.helpLevel
    : config.helpLevel;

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

  const updatePumpNumber = <K extends keyof PumpSimConfig>(key: K, raw: string) => {
    const num = Number.parseFloat(raw);
    if (!Number.isFinite(num)) return;
    onPumpConfigChange({ ...pumpConfig, [key]: num });
  };

  const updatePitotNumber = <K extends keyof PitotSimConfig>(key: K, raw: string) => {
    const num = Number.parseFloat(raw);
    if (!Number.isFinite(num)) return;
    onPitotConfigChange({ ...pitotConfig, [key]: num });
  };

  const updateEffluxNumber = <K extends keyof EffluxSimConfig>(key: K, raw: string) => {
    const num = Number.parseFloat(raw);
    if (!Number.isFinite(num)) return;
    onEffluxConfigChange({ ...effluxConfig, [key]: num });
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
    const nextSeed = Math.floor(100000 + Math.random() * 899999);
    if (isP4) {
      onEffluxConfigChange({ ...effluxConfig, seed: nextSeed });
    } else if (isP3) {
      onPitotConfigChange({ ...pitotConfig, seed: nextSeed });
    } else if (isP2) {
      onPumpConfigChange({ ...pumpConfig, seed: nextSeed });
    } else {
      onChange({ ...config, seed: nextSeed });
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-6 py-4">
          <div className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            IQO071 · Práctica 1,2,3,4
          </div>
          <div className="hidden md:flex items-center gap-3 text-xs text-slate-500">
            <span>UNMSM</span>
            <span aria-hidden="true">·</span>
            <span>Laboratorio de Operaciones Unitarias</span>
            <span aria-hidden="true">·</span>
            <span>{practiceDef.title}</span>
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
        {/* Practice Selector */}
        <section aria-label="Selector de práctica" className="mb-7">
          <p className="mb-2 text-xs font-medium text-slate-500">
            Selecciona la práctica de IQO071 (UNMSM)
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {PRACTICE_LIST.map((prac) => {
              const selected = prac.id === practiceId;
              return (
                <button
                  key={prac.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onPracticeChange(prac.id)}
                  className={`rounded-lg border p-4 text-left transition-colors cursor-pointer ${
                    selected
                      ? 'border-sky-700 bg-white ring-1 ring-sky-700/20'
                      : 'border-slate-200 bg-white/70 hover:border-slate-300 hover:bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[11px] font-mono font-semibold uppercase tracking-wide text-sky-700">
                      {prac.code}
                    </span>
                    <span
                      className={`h-3.5 w-3.5 rounded-full border ${
                        selected ? 'border-sky-700 bg-sky-700' : 'border-slate-300 bg-white'
                      }`}
                    />
                  </div>
                  <div className="mt-1 font-display text-sm font-bold text-slate-900">
                    {prac.title}
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-slate-600">{prac.subtitle}</p>
                </button>
              );
            })}
          </div>
        </section>

        <div className="mb-8 max-w-3xl">
          <p className="text-xs font-medium text-slate-500 mb-2">
            Configuración previa a la práctica · Único punto de ajuste de parámetros
          </p>
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 text-balance">
            {practiceDef.title}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            {isP4
              ? 'Una vez dentro de la sala trabajarás en primera persona frente al banco de 3 tanques circulares sin paneles digitales de apoyo. Selecciona tanque (1–3) y tubo de salida (1–6), llena y enrasa en H₀ = 30 cm con la superficie quieta, abre la descarga y cronometra los 6 tramos de 5 cm.'
              : isP3
              ? 'Una vez dentro de la sala trabajarás en primera persona frente al túnel de aire de PVC sin paneles digitales de apoyo. Ajusta el cero a 0 Hz, selecciona la frecuencia del variador (8, 15, 25 o 38 Hz), desplaza el tubo de Pitot por las 15 posiciones radiales y lee Δh directamente en el manómetro diferencial.'
              : isP2
              ? 'Una vez dentro de la sala trabajarás en primera persona frente al banco de bombas centrífugas sin paneles digitales de apoyo. Las presiones, potencia al freno y tiempos volumétricos se leen directamente en los manómetros Bourdon, vatímetro analógico y tanque de aforo, y se registran manualmente en la tablilla.'
              : 'Una vez dentro de la sala trabajarás en primera persona frente al banco hidráulico sin paneles digitales de apoyo. Todas las lecturas se obtienen directamente de las escalas graduadas y se anotan manualmente en la tablilla.'}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Left column: Help Level + Controls */}
          <div className="space-y-8 lg:col-span-5">
            <section className="rounded-lg border border-slate-200 bg-white p-6">
              <h2 className="font-display text-base font-semibold text-slate-900">1. Nivel de ayuda</h2>
              <p className="mt-1 text-xs text-slate-500">
                Define el grado de guía operativa y las condiciones experimentales del banco.
              </p>

              <div className="mt-4 space-y-2.5">
                {helpOptions.map((opt) => {
                  const active = activeHelpLevel === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        isP4
                          ? onEffluxConfigChange({ ...effluxConfig, helpLevel: opt.id })
                          : isP3
                          ? onPitotConfigChange({ ...pitotConfig, helpLevel: opt.id })
                          : isP2
                          ? onPumpConfigChange({ ...pumpConfig, helpLevel: opt.id })
                          : onChange({ ...config, helpLevel: opt.id })
                      }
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
                <Control label="Caminar y mirar">
                  {['W', 'A', 'S', 'D'].map(key => <Keycap key={key}>{key}</Keycap>)}
                  <Mouse size={16} role="img" aria-label="Mover el ratón para mirar"><title>Mover el ratón para mirar</title></Mouse>
                </Control>
                <Control
                  label={
                    isP4
                      ? 'Activar tanque (1–3), acoplar tubo (1–6) o abrir llaves'
                      : isP3
                      ? 'Desplazar sonda Pitot (-4.2 a +4.2 cm)'
                      : isP2
                      ? 'Válvulas de configuración y estrangulamiento'
                      : 'Maniobrar válvulas'
                  }
                >
                  <MousePointer2 size={16} role="img" aria-label="Arrastrar o clic"><title>Arrastrar o clic</title></MousePointer2>
                  <GripVertical size={16} role="img" aria-label="Girar la rueda del ratón"><title>Girar la rueda del ratón</title></GripVertical>
                </Control>
                <Control
                  label={
                    isP4
                      ? 'Leer regleta 0–30 cm o placa de dimensiones / termómetro'
                      : isP3
                      ? 'Variador (Hz), cero 0 Hz, alinear Pitot o leer Δh'
                      : isP2
                      ? 'Arrancar B1/B2, cebar o leer manómetros/aforo'
                      : 'Leer instrumentos o purgar aire'
                  }
                >
                  <MousePointer2 size={16} role="img" aria-label="Clic en el instrumento o interruptor"><title>Clic en el instrumento o interruptor</title></MousePointer2>
                </Control>
                <Control label="Tablilla">
                  <Keycap>Tab</Keycap><Keycap>C</Keycap>
                </Control>
                <Control label="Lupa durante la inspección">
                  <Keycap>L</Keycap>
                </Control>
                <Control label="Mostrar u ocultar el cronómetro">
                  <Keycap>T</Keycap>
                </Control>
                <Control label="Iniciar o marcar un tiempo">
                  <Keycap>Espacio</Keycap>
                </Control>
                <Control label="Reiniciar el cronómetro">
                  <Keycap>R</Keycap>
                </Control>
                <Control label="Cerrar inspección o pausar">
                  <Keycap>Esc</Keycap>
                </Control>
              </dl>
            </section>
          </div>

          {/* Right column: Equipment Preset & Editable Parameters */}
          <div className="space-y-6 lg:col-span-7">
            {isP4 ? (
              <section className="rounded-lg border border-slate-200 bg-white p-6">
                <div className="border-b border-slate-100 pb-4">
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    2. Parámetros del banco de escurrimiento
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {practiceDef.equipmentSummary}
                  </p>
                </div>

                <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-medium text-slate-700">Temperatura del agua T_agua (°C)</label>
                    <input
                      type="number"
                      step="0.5"
                      min="10"
                      max="40"
                      value={effluxConfig.waterTempC}
                      onChange={(e) => updateEffluxNumber('waterTempC', e.target.value)}
                      className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-medium text-slate-700">Semilla aleatoria (variación leve)</label>
                    <div className="mt-1.5 flex gap-2">
                      <input
                        type="number"
                        step="1"
                        value={effluxConfig.seed}
                        onChange={(e) => updateEffluxNumber('seed', e.target.value)}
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

                  <div>
                    <label className="text-xs font-medium text-slate-700">Tanque inicial seleccionado</label>
                    <div className="mt-1.5 flex gap-1.5">
                      {EFFLUX_TANK_IDS.map((tId: TankId) => (
                        <button
                          key={tId}
                          type="button"
                          onClick={() => onEffluxConfigChange({ ...effluxConfig, initialTankId: tId })}
                          className={`flex-1 rounded-md border px-3 py-2 text-xs font-semibold cursor-pointer ${
                            effluxConfig.initialTankId === tId
                              ? 'border-sky-700 bg-sky-700 text-white'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          Tanque {tId}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-medium text-slate-700">Tubo de salida acoplado inicial</label>
                    <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                      {EFFLUX_TUBE_IDS.map((uId: TubeId) => (
                        <button
                          key={uId}
                          type="button"
                          onClick={() => onEffluxConfigChange({ ...effluxConfig, initialTubeId: uId })}
                          className={`rounded-md border px-2 py-1.5 font-mono text-xs font-semibold cursor-pointer ${
                            effluxConfig.initialTubeId === uId
                              ? 'border-sky-700 bg-sky-700 text-white'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          Tubo {uId}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Collapsible tank & 6 exit tubes physical specifications */}
                <div className="mt-6 border-t border-slate-100 pt-4">
                  <button
                    type="button"
                    onClick={() => setShowEffluxDetails((v) => !v)}
                    className="flex w-full items-center justify-between text-xs font-semibold text-slate-700 hover:text-slate-900 cursor-pointer"
                  >
                    <span>Dimensiones de los 3 tanques y 6 tubos de salida (Ø y longitud)</span>
                    {showEffluxDetails ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </button>

                  {showEffluxDetails && (
                    <div className="mt-4 space-y-3 text-xs text-slate-600">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        {EFFLUX_TANK_IDS.map((tId) => {
                          const tk = EFFLUX_TANKS[tId];
                          return (
                            <div key={tId} className="rounded border border-slate-200 bg-slate-50 p-2.5">
                              <div className="font-mono text-[11px] font-semibold text-slate-800">{tk.name}</div>
                              <div className="mt-0.5 font-mono text-[11px]">
                                Di = {(tk.diameterM * 100).toFixed(2)} cm · H: 0–30 cm
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {EFFLUX_TUBE_IDS.map((uId) => {
                          const tb = EFFLUX_TUBES[uId];
                          return (
                            <div key={uId} className="rounded border border-slate-200 bg-white p-2">
                              <div className="font-mono text-[11px] font-semibold text-slate-800">
                                {tb.name} · Ø {(tb.diameterM * 1000).toFixed(2)} mm · L {(tb.lengthM * 100).toFixed(1)} cm
                              </div>
                              <div className="mt-0.5 text-[11px] text-slate-500">{tb.note}</div>
                            </div>
                          );
                        })}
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
            ) : isP3 ? (
              <section className="rounded-lg border border-slate-200 bg-white p-6">
                <div className="border-b border-slate-100 pb-4">
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    2. Parámetros del ducto PVC y tubo de Pitot
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {practiceDef.equipmentSummary}
                  </p>
                </div>

                <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-medium text-slate-700">Temperatura del aire T_aire (°C)</label>
                    <input
                      type="number"
                      step="0.5"
                      min="10"
                      max="40"
                      value={pitotConfig.airTempC}
                      onChange={(e) => updatePitotNumber('airTempC', e.target.value)}
                      className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-medium text-slate-700">Presión atmosférica P_atm (mmHg)</label>
                    <input
                      type="number"
                      step="1"
                      min="500"
                      max="780"
                      value={pitotConfig.pAtmMmHg}
                      onChange={(e) => updatePitotNumber('pAtmMmHg', e.target.value)}
                      className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-slate-700">Fluido manométrico (SG)</label>
                      <div className="flex gap-1.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => onPitotConfigChange({ ...pitotConfig, manometerFluidSG: 0.827 })}
                          className={`rounded px-1.5 py-0.5 cursor-pointer ${
                            Math.abs(pitotConfig.manometerFluidSG - 0.827) < 0.01
                              ? 'bg-sky-700 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          Aceite 0.827
                        </button>
                        <button
                          type="button"
                          onClick={() => onPitotConfigChange({ ...pitotConfig, manometerFluidSG: 1.0 })}
                          className={`rounded px-1.5 py-0.5 cursor-pointer ${
                            Math.abs(pitotConfig.manometerFluidSG - 1.0) < 0.01
                              ? 'bg-sky-700 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          Agua 1.000
                        </button>
                      </div>
                    </div>
                    <input
                      type="number"
                      step="0.001"
                      min="0.75"
                      max="1.20"
                      value={pitotConfig.manometerFluidSG}
                      onChange={(e) => updatePitotNumber('manometerFluidSG', e.target.value)}
                      className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-medium text-slate-700">Semilla aleatoria (réplicas / cero inicial)</label>
                    <div className="mt-1.5 flex gap-2">
                      <input
                        type="number"
                        step="1"
                        value={pitotConfig.seed}
                        onChange={(e) => updatePitotNumber('seed', e.target.value)}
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

                {/* Collapsible duct geometry & traverse stops */}
                <div className="mt-6 border-t border-slate-100 pt-4">
                  <button
                    type="button"
                    onClick={() => setShowPitotDetails((v) => !v)}
                    className="flex w-full items-center justify-between text-xs font-semibold text-slate-700 hover:text-slate-900 cursor-pointer"
                  >
                    <span>Regímenes del variador (4 frecuencias) y 15 estaciones radiales</span>
                    {showPitotDetails ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </button>

                  {showPitotDetails && (
                    <div className="mt-4 space-y-3 text-xs text-slate-600">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div className="rounded border border-slate-200 bg-slate-50 p-2.5">
                          <div className="font-mono text-[11px] font-semibold text-slate-800">Ducto circular PVC</div>
                          <div className="mt-0.5 text-[11px]">
                            Di = {(pitotConfig.ductDiameterM * 100).toFixed(2)} cm (R = {(pitotConfig.ductDiameterM * 50).toFixed(2)} cm) · Cp = {pitotConfig.pitotCoeff.toFixed(3)}
                          </div>
                        </div>
                        <div className="rounded border border-slate-200 bg-slate-50 p-2.5">
                          <div className="font-mono text-[11px] font-semibold text-slate-800">Frecuencias VFD</div>
                          <div className="mt-0.5 font-mono text-[11px]">
                            {PITOT_FREQUENCIES_HZ.map((f) => `${f} Hz`).join(' · ')}
                          </div>
                        </div>
                      </div>
                      <div className="rounded border border-slate-200 bg-white p-2.5">
                        <div className="font-semibold text-slate-800">Estaciones radiales simétricas (cm)</div>
                        <p className="mt-1 font-mono text-[11px] text-slate-600">
                          {PITOT_RADII_CM.map((r) => (r > 0 ? `+${r.toFixed(1)}` : r.toFixed(1))).join(', ')}
                        </p>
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
            ) : isP2 ? (
              <section className="rounded-lg border border-slate-200 bg-white p-6">
                <div className="border-b border-slate-100 pb-4">
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    2. Parámetros del banco de bombas
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {practiceDef.equipmentSummary}
                  </p>
                </div>

                <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {/* Water temperature */}
                  <div>
                    <label className="text-xs font-medium text-slate-700">Temperatura del agua T_agua (°C)</label>
                    <input
                      type="number"
                      step="0.5"
                      min="10"
                      max="50"
                      value={pumpConfig.waterTempC}
                      onChange={(e) => updatePumpNumber('waterTempC', e.target.value)}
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
                      value={pumpConfig.pAtmMmHg}
                      onChange={(e) => updatePumpNumber('pAtmMmHg', e.target.value)}
                      className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                    />
                  </div>

                  {/* Reference gauging volume */}
                  <div>
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-slate-700">Volumen de referencia aforo (m³)</label>
                      <div className="flex gap-1.5 text-[11px]">
                        {[0.018, 0.025].map((vol) => (
                          <button
                            key={vol}
                            type="button"
                            onClick={() => onPumpConfigChange({ ...pumpConfig, referenceVolumeM3: vol })}
                            className={`rounded px-1.5 py-0.5 font-mono cursor-pointer ${
                              Math.abs(pumpConfig.referenceVolumeM3 - vol) < 1e-4
                                ? 'bg-sky-700 text-white'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                            }`}
                          >
                            {vol.toFixed(3)}
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      type="number"
                      step="0.001"
                      min="0.009"
                      max="0.040"
                      value={pumpConfig.referenceVolumeM3}
                      onChange={(e) => updatePumpNumber('referenceVolumeM3', e.target.value)}
                      className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                    />
                  </div>

                  {/* Suction static head */}
                  <div>
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-slate-700">Altura estática de succión z_s (m)</label>
                      <div className="flex gap-1.5 text-[11px]">
                        {[0.35, 0.0, -0.8].map((zs) => (
                          <button
                            key={zs}
                            type="button"
                            onClick={() => onPumpConfigChange({ ...pumpConfig, suctionStaticHeadM: zs })}
                            className={`rounded px-1.5 py-0.5 font-mono cursor-pointer ${
                              Math.abs(pumpConfig.suctionStaticHeadM - zs) < 1e-3
                                ? 'bg-sky-700 text-white'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                            }`}
                          >
                            {zs >= 0 ? `+${zs}` : zs}
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      type="number"
                      step="0.05"
                      min="-3.0"
                      max="1.5"
                      value={pumpConfig.suctionStaticHeadM}
                      onChange={(e) => updatePumpNumber('suctionStaticHeadM', e.target.value)}
                      className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                    />
                  </div>

                  {/* Roughness */}
                  <div>
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-slate-700">Rugosidad ε de tuberías (m)</label>
                      <div className="flex gap-1.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => onPumpConfigChange({ ...pumpConfig, roughnessM: 0.00015 })}
                          className={`rounded px-1.5 py-0.5 cursor-pointer ${
                            Math.abs(pumpConfig.roughnessM - 0.00015) < 1e-6
                              ? 'bg-sky-700 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          Galv.
                        </button>
                        <button
                          type="button"
                          onClick={() => onPumpConfigChange({ ...pumpConfig, roughnessM: 0.000046 })}
                          className={`rounded px-1.5 py-0.5 cursor-pointer ${
                            Math.abs(pumpConfig.roughnessM - 0.000046) < 1e-6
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
                      value={pumpConfig.roughnessM}
                      onChange={(e) => updatePumpNumber('roughnessM', e.target.value)}
                      className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                    />
                  </div>

                  {/* Random Seed */}
                  <div>
                    <label className="text-xs font-medium text-slate-700">Semilla aleatoria (oscilación / ruido)</label>
                    <div className="mt-1.5 flex gap-2">
                      <input
                        type="number"
                        step="1"
                        value={pumpConfig.seed}
                        onChange={(e) => updatePumpNumber('seed', e.target.value)}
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

                {/* Collapsible hydraulic circuit & valve lineup summary */}
                <div className="mt-6 border-t border-slate-100 pt-4">
                  <button
                    type="button"
                    onClick={() => setShowPumpDetails((v) => !v)}
                    className="flex w-full items-center justify-between text-xs font-semibold text-slate-700 hover:text-slate-900 cursor-pointer"
                  >
                    <span>Geometría de tuberías y alineamiento de válvulas (Serie / Paralelo)</span>
                    {showPumpDetails ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </button>

                  {showPumpDetails && (
                    <div className="mt-4 space-y-3 text-xs text-slate-600">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <div className="rounded border border-slate-200 bg-slate-50 p-2.5">
                          <div className="font-mono text-[11px] font-semibold text-slate-800">Succión 2&quot; Cd. 40</div>
                          <div className="mt-0.5 text-[11px]">Di = {pumpConfig.suctionDiameterM.toFixed(4)} m · L = {pumpConfig.suctionLengthM.toFixed(2)} m</div>
                        </div>
                        <div className="rounded border border-slate-200 bg-slate-50 p-2.5">
                          <div className="font-mono text-[11px] font-semibold text-slate-800">Descarga 1½&quot; Cd. 40</div>
                          <div className="mt-0.5 text-[11px]">Di = {pumpConfig.dischargeDiameterM.toFixed(4)} m · L = {pumpConfig.dischargeLengthM.toFixed(2)} m</div>
                        </div>
                        <div className="rounded border border-slate-200 bg-slate-50 p-2.5">
                          <div className="font-mono text-[11px] font-semibold text-slate-800">Expansión 1½&quot; → 2&quot;</div>
                          <div className="mt-0.5 text-[11px]">Área aforo = {pumpConfig.aforoTankAreaM2.toFixed(2)} m² (10 cm = 0.018 m³)</div>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div className="rounded border border-slate-200 bg-white p-2.5">
                          <div className="font-semibold text-slate-800">Alineamiento en Serie (B1 → B2)</div>
                          <p className="mt-1 text-[11px] font-mono text-slate-600">
                            V_SUC1: Abierta · V_SERIE: Abierta · V_SUC2: Cerrada · V_PAR1: Cerrada
                          </p>
                        </div>
                        <div className="rounded border border-slate-200 bg-white p-2.5">
                          <div className="font-semibold text-slate-800">Alineamiento en Paralelo (B1 ∥ B2)</div>
                          <p className="mt-1 text-[11px] font-mono text-slate-600">
                            V_SUC1: Abierta · V_SUC2: Abierta · V_PAR1: Abierta · V_SERIE: Cerrada
                          </p>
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
            ) : (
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
            )}
          </div>
        </div>
      </main>
    </div>
  );
};
