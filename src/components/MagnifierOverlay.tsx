import React, { useEffect, useRef, useState } from 'react';

export interface LoupeSceneHost {
  setLoupeState: (active: boolean, screenX: number, screenY: number, magnification: number, diameterPx: number) => void;
  setLoupeDragging: (dragging: boolean) => void;
}

export const LOUPE_MAG_LEVELS = [1.5, 2, 2.5, 3] as const;
export type LoupeMag = (typeof LOUPE_MAG_LEVELS)[number];
export const DEFAULT_LOUPE_MAG = LOUPE_MAG_LEVELS[2];

function getLeftPanelWidth() {
  const vw = window.innerWidth;
  return vw - Math.min(540, vw * 0.48) - 16;
}

function getLensDiameter() {
  return Math.max(96, Math.round(Math.min(540, window.innerHeight * 0.57, getLeftPanelWidth() - 24)));
}

interface MagnifierOverlayProps {
  visible: boolean;
  active: boolean;
  magnification: LoupeMag;
  sceneRef: React.RefObject<LoupeSceneHost | null>;
  onActivate: () => void;
  onStow: () => void;
  onCycleMag: () => void;
}

/**
 * Physical diegetic laboratory magnifying glass stowed behind the left edge of the clipboard.
 * Pairs pixel-for-pixel with LabSceneController's real second-pass OrthographicCamera lens
 * (zero CSS scaling blur, zero digital readings, full analog horizontal enrase reticle).
 */
export const MagnifierOverlay: React.FC<MagnifierOverlayProps> = ({
  visible,
  active,
  magnification,
  sceneRef,
  onActivate,
  onStow,
  onCycleMag,
}) => {
  const activeLensRef = useRef<HTMLDivElement | null>(null);
  const [draggingHandle, setDraggingHandle] = useState(false);
  const [d, setDiameter] = useState(getLensDiameter);
  const r = d / 2;

  const posRef = useRef({ x: 260, y: 320 });
  const targetRef = useRef({ x: 260, y: 320 });
  const draggingRef = useRef(false);
  const dragOffsetRef = useRef({ dx: 0, dy: 0 });
  const magRef = useRef(magnification);
  magRef.current = magnification;
  const onStowRef = useRef(onStow);
  onStowRef.current = onStow;

  useEffect(() => {
    const resize = () => setDiameter(getLensDiameter());
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  // Initialize lens neatly centered on the left instrument panel whenever activated
  useEffect(() => {
    if (!visible || !active) {
      draggingRef.current = false;
      setDraggingHandle(false);
      sceneRef.current?.setLoupeDragging(false);
      sceneRef.current?.setLoupeState(false, 0, 0, magRef.current, d);
      return;
    }

    const leftW = getLeftPanelWidth();
    const initX = Math.round(leftW * 0.5);
    const initY = Math.round(window.innerHeight * 0.5);
    posRef.current = { x: initX, y: initY };
    targetRef.current = { x: initX, y: initY };

    if (activeLensRef.current) {
      activeLensRef.current.style.transform = `translate3d(${initX - r}px, ${initY - r}px, 0)`;
    }
    sceneRef.current?.setLoupeState(true, initX, initY, magRef.current, d);

    const onPointerMove = (e: PointerEvent) => {
      const panelW = getLeftPanelWidth();
      const pad = r + 7;
      const clampX = (x: number) => Math.max(pad, Math.min(panelW - pad, x));
      const clampY = (y: number) => Math.max(pad, Math.min(window.innerHeight - pad - 32, y));
      if (draggingRef.current) {
        const nx = e.clientX + dragOffsetRef.current.dx;
        const ny = e.clientY + dragOffsetRef.current.dy;
        targetRef.current.x = clampX(nx);
        targetRef.current.y = clampY(ny);
        return;
      }

      // Smoothly follow pointer ONLY inside the left instrument panel;
      // moving over the right clipboard parks the lens cleanly on the meniscus so the user can type readings!
      if (e.clientX >= 0 && e.clientX <= panelW - 14 && e.clientY >= 36 && e.clientY <= window.innerHeight - 46) {
        targetRef.current.x = clampX(e.clientX);
        targetRef.current.y = clampY(e.clientY);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      setDraggingHandle(false);
      sceneRef.current?.setLoupeDragging(false);

      // Dragging the loupe back onto the left edge of the clipboard stows it naturally!
      const panelW = getLeftPanelWidth();
      if (e.clientX >= panelW - 18) {
        onStowRef.current();
      }
    };

    let rafId = 0;
    let lastT = performance.now();
    const animate = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
      lastT = now;
      const alpha = 1 - Math.exp(-18 * dt);
      posRef.current.x += (targetRef.current.x - posRef.current.x) * alpha;
      posRef.current.y += (targetRef.current.y - posRef.current.y) * alpha;

      const x = posRef.current.x;
      const y = posRef.current.y;
      if (activeLensRef.current) {
        activeLensRef.current.style.transform = `translate3d(${x - r}px, ${y - r}px, 0)`;
      }
      sceneRef.current?.setLoupeState(true, x, y, magRef.current, d);
      rafId = requestAnimationFrame(animate);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      draggingRef.current = false;
      sceneRef.current?.setLoupeDragging(false);
      sceneRef.current?.setLoupeState(false, 0, 0, magRef.current, d);
    };
  }, [visible, active, sceneRef, d, r]);

  // Keep magnification synchronized immediately when the user changes power.
  useEffect(() => {
    if (visible && active) {
      sceneRef.current?.setLoupeState(
        true,
        posRef.current.x,
        posRef.current.y,
        magnification,
        d,
      );
    }
  }, [visible, active, magnification, sceneRef, d]);

  if (!visible) return null;

  const handleStartDrag = (e: React.PointerEvent) => {
    e.stopPropagation();
    draggingRef.current = true;
    setDraggingHandle(true);
    sceneRef.current?.setLoupeDragging(true);
    dragOffsetRef.current = {
      dx: posRef.current.x - e.clientX,
      dy: posRef.current.y - e.clientY,
    };
  };

  return (
    <>
      {/* ===================================================================== */}
      {/* STOWED / PEEKING MAGNIFIER TUCKED BEHIND LEFT EDGE OF CLIPBOARD (z-25)*/}
      {/* Sits strictly behind ClipboardOverlay (z-30) so half of it tucks in!  */}
      {/* ===================================================================== */}
      <div
        className="pointer-events-none fixed bottom-[16%] z-[25] select-none"
        style={{ right: 'calc(min(540px, 48vw) - 22px)' }}
      >
        {!active ? (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onActivate();
            }}
            title="Tomar lupa de inspección (L)"
            className="group pointer-events-auto relative flex items-center cursor-pointer transition-transform duration-200 hover:-translate-x-2.5 focus:outline-none"
            aria-label="Tomar lupa de inspección"
          >
            {/* Realistic SVG laboratory loupe peeking out from behind the masonite board */}
            <svg
              width="126"
              height="168"
              viewBox="0 0 126 168"
              fill="none"
              className="drop-shadow-[-6px_10px_14px_rgba(0,0,0,0.52)]"
            >
              <defs>
                <linearGradient id="stowedRimGrad" x1="12" y1="16" x2="112" y2="116" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#6c747e" />
                  <stop offset="35%" stopColor="#3c434b" />
                  <stop offset="70%" stopColor="#b5924c" />
                  <stop offset="100%" stopColor="#5a4520" />
                </linearGradient>
                <linearGradient id="stowedGlassGrad" x1="20" y1="18" x2="108" y2="106" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#e2f1ff" stopOpacity="0.46" />
                  <stop offset="45%" stopColor="#9fb7cc" stopOpacity="0.16" />
                  <stop offset="100%" stopColor="#1e293b" stopOpacity="0.28" />
                </linearGradient>
                <linearGradient id="stowedHandleGrad" x1="26" y1="98" x2="62" y2="162" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#4f3524" />
                  <stop offset="45%" stopColor="#2c1c12" />
                  <stop offset="100%" stopColor="#180f0a" />
                </linearGradient>
              </defs>

              {/* Angled dark bakelite/walnut handle pointing down-left for natural grab */}
              <g transform="translate(52, 92) rotate(36)">
                {/* Brass ferrule collar */}
                <rect x="-7" y="-2" width="14" height="14" rx="2" fill="#b49048" stroke="#4f3c18" strokeWidth="1.2" />
                <line x1="-6" y1="5" x2="6" y2="5" stroke="#6f5523" strokeWidth="1.2" />
                {/* Ergonomic tapered dark handle */}
                <path
                  d="M-6.5 11 L6.5 11 L8.5 64 C8.5 69.5 4.8 73 0 73 C-4.8 73 -8.5 69.5 -8.5 64 Z"
                  fill="url(#stowedHandleGrad)"
                  stroke="#120c08"
                  strokeWidth="1.2"
                />
                {/* Subtle specular sheen along handle */}
                <path d="M-3.5 16 L-2 61" stroke="#85624a" strokeOpacity="0.45" strokeWidth="2.2" strokeLinecap="round" />
                {/* Brass butt cap */}
                <ellipse cx="0" cy="70" rx="5.5" ry="2.2" fill="#9c7a38" opacity="0.85" />
              </g>

              {/* Circular metallic bezel & tinted glass peeking out from behind clipboard */}
              <circle cx="80" cy="56" r="46" fill="url(#stowedGlassGrad)" stroke="url(#stowedRimGrad)" strokeWidth="9" />
              <circle cx="80" cy="56" r="41" stroke="#d5b878" strokeOpacity="0.55" strokeWidth="1.2" />
              {/* Subtle curved specular glass reflection */}
              <path
                d="M50 38 A36 36 0 0 1 78 21"
                stroke="#ffffff"
                strokeOpacity="0.45"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
            </svg>

            {/* Discreet diegetic hover tag (zero numbers) */}
            <span className="pointer-events-none absolute -top-6 left-2 rounded bg-slate-950/90 px-2 py-0.5 text-[10px] font-medium text-amber-100 opacity-0 shadow transition-opacity duration-150 group-hover:opacity-100 whitespace-nowrap">
              Lupa (L)
            </span>
          </button>
        ) : (
          /* Subtle empty recess shadow behind the clipboard edge — click to tuck loupe back */
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onStow();
            }}
            title="Guardar lupa detrás de la tablilla (L)"
            className="pointer-events-auto flex h-24 w-16 items-center justify-start rounded-l-full border border-dashed border-slate-500/45 bg-slate-950/35 pl-2.5 text-[10px] font-medium text-slate-300/80 shadow-inner transition-colors hover:border-amber-400/60 hover:bg-slate-950/60 hover:text-amber-100 cursor-pointer"
          >
            Guardar
          </button>
        )}
      </div>

      {/* ===================================================================== */}
      {/* ACTIVE PHYSICAL LOUPE FRAME + ANALOG ENRASE RETICLE (z-24)            */}
      {/* Synced 1:1 to LabSceneController's real second-pass Orthographic lens */}
      {/* ===================================================================== */}
      {active && (
        <div
          ref={activeLensRef}
          className="pointer-events-none fixed top-0 left-0 z-[24] select-none"
          style={{ width: d, height: d, willChange: 'transform' }}
        >
          {/* Optical Bezel, Subtle Curved Glass Glint & Full-Diameter Horizontal Enrase Line */}
          <svg
            width={d}
            height={d}
            viewBox={`0 0 ${d} ${d}`}
            fill="none"
            className="overflow-visible drop-shadow-[0_14px_24px_rgba(0,0,0,0.52)]"
          >
            <defs>
              <linearGradient id="activeOuterRim" x1="18" y1="18" x2={d - 18} y2={d - 18} gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#69717c" />
                <stop offset="30%" stopColor="#2e343b" />
                <stop offset="68%" stopColor="#49515a" />
                <stop offset="100%" stopColor="#1b2025" />
              </linearGradient>
              <linearGradient id="activeBrassRing" x1="24" y1="24" x2={d - 24} y2={d - 24} gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#dcc07d" />
                <stop offset="45%" stopColor="#9f7d38" />
                <stop offset="100%" stopColor="#61491b" />
              </linearGradient>
              <linearGradient id="glassGlintArc" x1="24" y1="22" x2="112" y2="96" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#ffffff" stopOpacity="0.0" />
              </linearGradient>
              <linearGradient id="activeHandleGrad" x1="-10" y1="10" x2="10" y2="118" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#523725" />
                <stop offset="42%" stopColor="#2c1b11" />
                <stop offset="100%" stopColor="#140c07" />
              </linearGradient>
              <clipPath id="lensInnerClip">
                <circle cx={r} cy={r} r={r - 5} />
              </clipPath>
            </defs>

            {/* Ergonomic dark bakelite/walnut handle extending downward-right */}
            <g transform={`translate(${r + r * 0.707}, ${r + r * 0.707}) rotate(-45)`}>
              {/* Machined brass collar ferrule */}
              <rect x="-10" y="-2" width="20" height="20" rx="2.5" fill="url(#activeBrassRing)" stroke="#3e2e11" strokeWidth="1.2" />
              <line x1="-9" y1="7" x2="9" y2="7" stroke="#533d15" strokeWidth="1.4" />
              {/* Tapered dark ergonomic grip */}
              <path
                d="M-9 17 L9 17 L12 104 C12 112 6.8 117 0 117 C-6.8 117 -12 112 -12 104 Z"
                fill="url(#activeHandleGrad)"
                stroke="#0f0a06"
                strokeWidth="1.4"
              />
              {/* Soft cylindrical grip highlight */}
              <path d="M-4.5 24 L-3 98" stroke="#8b664d" strokeOpacity="0.42" strokeWidth="3" strokeLinecap="round" />
              {/* Brass pommel cap */}
              <ellipse cx="0" cy="112" rx="7.5" ry="2.8" fill="#a8843b" opacity="0.88" />
            </g>

            {/* Inner crystal optical elements (clipped strictly inside circular lens) */}
            <g clipPath="url(#lensInnerClip)">
              {/* Very subtle inner edge vignette for realistic convex glass thickness */}
              <circle
                cx={r}
                cy={r}
                r={r - 6}
                stroke="#0f172a"
                strokeOpacity="0.22"
                strokeWidth="5"
              />

              {/* Subtle curved specular glass reflection along upper-left rim (never covers central scale) */}
              <path
                d={`M ${r - 78} ${r - 54} A ${r - 18} ${r - 18} 0 0 1 ${r - 12} ${r - 96}`}
                stroke="url(#glassGlintArc)"
                strokeWidth="7"
                strokeLinecap="round"
              />

              {/* ANALOG HORIZONTAL ENRASE LINE (~1 px) spanning full lens diameter for parallax-free meniscus reading */}
              <line
                x1={8}
                y1={r}
                x2={d - 8}
                y2={r}
                stroke="#ffffff"
                strokeOpacity="0.28"
                strokeWidth="2.2"
              />
              <line
                x1={8}
                y1={r}
                x2={d - 8}
                y2={r}
                stroke="#991b1b"
                strokeOpacity="0.84"
                strokeWidth="1.05"
              />
              {/* Discreet center vertical hairline tick (+) */}
              <line
                x1={r}
                y1={r - 7}
                x2={r}
                y2={r + 7}
                stroke="#991b1b"
                strokeOpacity="0.72"
                strokeWidth="1"
              />
            </g>

            {/* Precision metallic outer bezel + aged brass inner accent ring */}
            <circle cx={r} cy={r} r={r - 1} stroke="url(#activeOuterRim)" strokeWidth="9.5" />
            <circle cx={r} cy={r} r={r - 5.5} stroke="url(#activeBrassRing)" strokeWidth="1.8" />
            <circle cx={r} cy={r} r={r + 3.5} stroke="#0b0e12" strokeOpacity="0.55" strokeWidth="1" />
          </svg>

          {/* Interactive drag grip over the ergonomic handle (for touch or click-drag positioning) */}
          <div
            onPointerDown={handleStartDrag}
            title="Arrastra para mover la lupa (suelta junto a la tablilla para guardar)"
            className={`pointer-events-auto absolute h-24 w-16 origin-top-left ${
              draggingHandle ? 'cursor-grabbing' : 'cursor-grab'
            }`}
            style={{
              left: r + r * 0.64,
              top: r + r * 0.64,
              transform: 'rotate(-45deg) translate(-50%, 0)',
            }}
          />

          {/* Lens power and stow controls */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="pointer-events-auto absolute -bottom-8 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full border border-amber-500/40 bg-slate-950/90 px-1.5 py-0.5 text-[10px] font-semibold text-slate-100 shadow-lg"
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCycleMag();
              }}
title="Cambiar aumento óptico (1.5× / 2× / 2.5× / 3× o Shift + rueda)"
              className="rounded-full px-2 py-0.5 text-amber-200 hover:bg-slate-800 cursor-pointer"
            >
              {magnification}×
            </button>
            <span className="h-2.5 w-px bg-slate-700" />
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onStow();
              }}
              title="Guardar lupa detrás de la tablilla (L)"
              className="rounded-full px-2 py-0.5 text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
            >
              Guardar
            </button>
          </div>
        </div>
      )}
    </>
  );
};
