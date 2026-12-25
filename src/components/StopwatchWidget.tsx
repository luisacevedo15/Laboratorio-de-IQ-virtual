import React from 'react';
import { Timer } from 'lucide-react';
import { StopwatchState } from '../sim/engine';

interface StopwatchWidgetProps {
  stopwatch: StopwatchState;
  timeScale: 1 | 5 | 10;
  hiddenByZoom: boolean;
  lapLabels?: string[];
  showCumulative?: boolean;
  onStartOrLap: () => void;
  onReset: () => void;
  onTimeScaleChange: (scale: 1 | 5 | 10) => void;
  onToggleVisible: () => void;
}

function formatChrono(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec - mins * 60;
  const whole = Math.floor(rem);
  const cs = Math.floor((rem - whole) * 100);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export const StopwatchWidget: React.FC<StopwatchWidgetProps> = ({
  stopwatch,
  timeScale,
  hiddenByZoom,
  lapLabels = ['0→5 cm', '5→10 cm', '10→15 cm'],
  showCumulative = false,
  onStartOrLap,
  onReset,
  onTimeScaleChange,
  onToggleVisible,
}) => {
  // Automatically hidden during close-up instrument zoom so it NEVER obscures scale numbers
  if (hiddenByZoom) return null;

  // Collapsed discreet tab in general 3D view (expandable via click, T key, or Space)
  if (!stopwatch.visible) {
    return (
      <div
        className="fixed bottom-4 left-4 z-20 select-none"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onToggleVisible}
          title="Desplegar cronómetro físico (T o Espacio)"
          className="inline-flex items-center gap-2 rounded-md border border-slate-600/90 bg-slate-900/90 px-3 py-1.5 text-xs font-mono font-semibold text-slate-100 shadow-lg transition-colors hover:bg-slate-800 cursor-pointer"
        >
          <Timer className="h-3.5 w-3.5 text-amber-400" />
          <span>Cronómetro (T)</span>
          {timeScale !== 1 && (
            <span className="rounded bg-amber-500 px-1 py-0.5 text-[10px] font-bold text-slate-950">
              {timeScale}×
            </span>
          )}
        </button>
      </div>
    );
  }

  let runningCum = 0;

  return (
    <div
      className="fixed bottom-5 left-5 z-20 select-none"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="relative flex items-center">
        {/* Main molded polymer handheld stopwatch body */}
        <div className="relative w-60 rounded-2xl border-2 border-slate-700 bg-gradient-to-b from-slate-800 to-slate-900 p-3.5 text-slate-100 shadow-2xl">
          {/* Top physical plunger buttons */}
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onReset}
              title="Reiniciar cronómetro (R)"
              className="rounded-t-md border border-slate-500 bg-slate-700 px-2.5 py-1 text-[10px] font-mono font-semibold text-slate-200 hover:bg-slate-600 cursor-pointer"
            >
              RESET (R)
            </button>
            <button
              type="button"
              onClick={onStartOrLap}
              title="Iniciar / Marcar Lap (Espacio)"
              className="rounded-t-md border border-amber-500/60 bg-amber-600 px-2.5 py-1 text-[10px] font-mono font-semibold text-white hover:bg-amber-500 cursor-pointer"
            >
              {stopwatch.running ? 'LAP (ESP)' : 'INICIO (ESP)'}
            </button>
          </div>

          {/* Recessed High-Contrast Monochrome LCD Display */}
          <div className="lcd-surface rounded-md border-2 border-slate-950 px-3 py-2 text-[#091209]">
            <div className="flex items-center justify-between text-[10px] font-mono font-bold text-[#0f1c0f]">
              <span>CRONÓMETRO</span>
              <span>{stopwatch.running ? 'RUN' : 'STOP'}</span>
            </div>
            <div className="mt-0.5 text-center font-mono text-2xl font-extrabold tracking-tight text-[#071007] tabular-nums">
              {formatChrono(stopwatch.elapsedSec)}
            </div>

            {/* Lap slots (3 laps for P1-P3, 6 intervals with Δt + Σt for P4) */}
            <div className="mt-2 space-y-0.5 border-t border-[#091209]/35 pt-1.5 text-[10px] font-mono tabular-nums">
              {lapLabels.map((lbl, idx) => {
                const lapVal = stopwatch.lapsSec[idx];
                if (lapVal !== undefined) runningCum += lapVal;
                return (
                  <div key={lbl} className="flex justify-between gap-1.5">
                    <span className="font-bold text-[#0c180c]">
                      L{idx + 1} {lbl}
                    </span>
                    <span className="font-extrabold text-[#071007]">
                      {lapVal !== undefined
                        ? showCumulative
                          ? `${lapVal.toFixed(1)}s (${runningCum.toFixed(1)}s)`
                          : `${lapVal.toFixed(2)} s`
                        : showCumulative
                        ? '--.-s (--.-s)'
                        : '--.-- s'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Discreet collapse latch at bottom */}
          <div className="mt-2 flex items-center justify-between text-[10px] text-slate-300">
            <span className="font-mono text-slate-400">IQO071-LAB</span>
            <button
              type="button"
              onClick={onToggleVisible}
              title="Minimizar cronómetro (T)"
              className="text-slate-300 hover:text-white cursor-pointer"
            >
              Guardar (T)
            </button>
          </div>
        </div>

        {/* Physical Side Mechanical Slide Switch (1× / 5× / 10×) */}
        <div
          className="-ml-1 flex flex-col gap-1 rounded-r-lg border border-l-0 border-slate-600 bg-slate-800 p-1.5 shadow-lg"
          title="Selector mecánico de tiempo para estabilización"
        >
          {([1, 5, 10] as const).map((sc) => (
            <button
              key={sc}
              type="button"
              onClick={() => onTimeScaleChange(sc)}
              className={`rounded px-1.5 py-1 font-mono text-[10px] font-bold transition-colors cursor-pointer ${
                timeScale === sc
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
              }`}
            >
              {sc}×
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
