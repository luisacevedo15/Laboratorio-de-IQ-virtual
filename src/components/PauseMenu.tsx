import React from 'react';
import { Volume2, VolumeX } from 'lucide-react';

interface PauseMenuProps {
  open: boolean;
  muted: boolean;
  onResume: () => void;
  onToggleMute: () => void;
  onFinishAndReview: () => void;
  onBackToSetup: () => void;
}

export const PauseMenu: React.FC<PauseMenuProps> = ({
  open,
  muted,
  onResume,
  onToggleMute,
  onFinishAndReview,
  onBackToSetup,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/70 p-4"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="w-full max-w-md rounded-lg border border-slate-700 bg-slate-900 p-6 text-slate-100 shadow-2xl">
        <p className="text-xs text-slate-400">Práctica en pausa</p>
        <h2 className="mt-1 font-display text-xl font-bold text-white">
          Laboratorio IQO071 — Práctica 1,2,3,4
        </h2>

        <div className="mt-5 space-y-2.5">
          <button
            type="button"
            onClick={onResume}
            className="w-full rounded-md bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-sky-500 cursor-pointer"
          >
            Continuar práctica
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            className="flex w-full items-center justify-center gap-2 rounded-md border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-700 cursor-pointer"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            {muted ? 'Audio silenciado — Activar' : 'Audio activado — Silenciar'}
          </button>

          <button
            type="button"
            onClick={onFinishAndReview}
            className="w-full rounded-md border border-emerald-600/60 bg-emerald-900/40 px-4 py-2.5 text-sm font-semibold text-emerald-200 transition-colors hover:bg-emerald-900/70 cursor-pointer"
          >
            Terminar y revisar resultados
          </button>

          <button
            type="button"
            onClick={onBackToSetup}
            className="w-full rounded-md border border-slate-700 bg-transparent px-4 py-2 text-xs font-medium text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-200 cursor-pointer"
          >
            Salir a configuración previa
          </button>
        </div>

        <div className="mt-6 border-t border-slate-800 pt-4 text-xs text-slate-400 space-y-1.5">
          <div className="flex justify-between">
            <span>Caminar / Mirar</span>
            <span className="font-mono text-slate-300">WASD · Ratón / Arrastre</span>
          </div>
          <div className="flex justify-between">
            <span>Válvulas</span>
            <span className="font-mono text-slate-300">Arrastrar o Rueda</span>
          </div>
          <div className="flex justify-between">
            <span>Tablilla (Guía / Datos)</span>
            <span className="font-mono text-slate-300">Tab o C</span>
          </div>
          <div className="flex justify-between">
            <span>Cronómetro / Lap / Reset</span>
            <span className="font-mono text-slate-300">Espacio · R</span>
          </div>
        </div>
      </div>
    </div>
  );
};
