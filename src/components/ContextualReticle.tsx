import React from 'react';

interface ContextualReticleProps {
  /** Strictly visible only when Pointer Lock is active and no modal/zoom/inspection/clipboard is open */
  visible: boolean;
  /** True when the center ray hits an allowed interactable within INTERACT_DISTANCE */
  focused: boolean;
  /** Optional minimal station/instrument identifier (never includes measurements or hints) */
  label: string | null;
}

/**
 * Diegetic first-person contextual reticle:
 * - Idle: subtle 4–5 px semi-transparent white dot with soft dark contrast halo
 * - Focused: smoothly expands (~165 ms ease-out) into a 20 px hollow white focus ring
 * - Strictly pointer-events-none so canvas interactions are never intercepted
 */
export const ContextualReticle: React.FC<ContextualReticleProps> = ({
  visible,
  focused,
  label,
}) => {
  if (!visible) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 select-none"
    >
      <div className="relative flex items-center justify-center">
        {/* Resting white dot -> expands smoothly into hollow white focus ring */}
        <div
          className={`rounded-full transition-[width,height,background-color,border-width,opacity,box-shadow] duration-[165ms] ease-out ${
            focused
              ? 'h-[20px] w-[20px] border-[1.75px] border-white bg-transparent opacity-95 shadow-[0_0_0_1px_rgba(15,23,42,0.42),inset_0_0_0_1px_rgba(15,23,42,0.28),0_1px_4px_rgba(0,0,0,0.48)]'
              : 'h-[5px] w-[5px] border-0 border-white bg-white opacity-65 shadow-[0_0_0_1px_rgba(15,23,42,0.42),0_1px_3px_rgba(0,0,0,0.52)]'
          }`}
        />

        {/* Ultra-discreet minimal station/instrument identifier (zero tooltips or readings) */}
        {focused && label && (
          <span className="absolute top-[26px] left-1/2 -translate-x-1/2 whitespace-nowrap text-[11px] font-medium tracking-wide text-white/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
            {label}
          </span>
        )}
      </div>
    </div>
  );
};
