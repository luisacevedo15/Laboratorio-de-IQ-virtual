import { useCallback, useEffect, useRef, useState } from 'react';
import { ClipboardOverlay } from './components/ClipboardOverlay';
import { ContextualReticle } from './components/ContextualReticle';
import { DEFAULT_LOUPE_MAG, LOUPE_MAG_LEVELS, LoupeMag, MagnifierOverlay } from './components/MagnifierOverlay';
import { PauseMenu } from './components/PauseMenu';
import { PreLabSetup } from './components/PreLabSetup';
import { ReviewMode } from './components/ReviewMode';
import { StopwatchWidget } from './components/StopwatchWidget';
import { ValveInspectionView } from './components/ValveInspectionView';
import { HoverInfo, LabSceneController, ValveInspectionInfo, ZoomInfo } from './scene/LabScene';
import type { LabLightingMode } from './scene/labLighting';
import { LabAudioEngine } from './sim/audio';
import {
  createDefaultConfig,
  createEmptyNotebook,
  NotebookData,
  RecordedRunTruth,
  RunKey,
  SimConfig,
} from './sim/config';
import { HydraulicEngine, StopwatchState } from './sim/engine';

type AppPhase = 'setup' | 'lab' | 'review';

export default function App() {
  const [phase, setPhase] = useState<AppPhase>('setup');
  const [lightingMode, setLightingMode] = useState<LabLightingMode>('normal');
  const [config, setConfig] = useState<SimConfig>(() => createDefaultConfig('perfil_2026'));
  const [notebook, setNotebook] = useState<NotebookData>(() => createEmptyNotebook());
  const [activeRun, setActiveRun] = useState<RunKey>('Q0');

  // In-lab diegetic overlay states (strictly NO digital telemetry panels!)
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);
  const [zoomInfo, setZoomInfo] = useState<ZoomInfo | null>(null);
  const [loupeActive, setLoupeActive] = useState(false);
  const [loupeMag, setLoupeMag] = useState<LoupeMag>(DEFAULT_LOUPE_MAG);
  const [inspectedValve, setInspectedValve] = useState<ValveInspectionInfo | null>(null);
  const [pointerLocked, setPointerLocked] = useState(false);
  const [clipboardOpen, setClipboardOpen] = useState(false);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [timeScale, setTimeScale] = useState<1 | 5 | 10>(1);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [benchLoading, setBenchLoading] = useState(false);

  // Physical stopwatch state (driven strictly by engine simTimeSec so 1x/5x/10x stays physically consistent)
  const [stopwatch, setStopwatch] = useState<StopwatchState>({
    visible: false,
    running: false,
    elapsedSec: 0,
    lapsSec: [],
    lastLapSplitSec: 0,
  });

  // Review snapshot state
  const [reviewData, setReviewData] = useState<{
    recordedRuns: Partial<Record<RunKey, RecordedRunTruth>>;
    currentTruth: RecordedRunTruth;
  } | null>(null);

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<HydraulicEngine | null>(null);
  const audioRef = useRef<LabAudioEngine | null>(null);
  const sceneRef = useRef<LabSceneController | null>(null);
  const lastStopwatchSimTimeRef = useRef<number>(0);

  // Start a new laboratory session from PreLabSetup
  const enterLab = useCallback(() => {
    setWebglError(null);
    setBenchLoading(true);
    setNotebook(createEmptyNotebook());
    setActiveRun('Q0');
    setHoverInfo(null);
    setZoomInfo(null);
    setLoupeActive(false);
    setLoupeMag(DEFAULT_LOUPE_MAG);
    setInspectedValve(null);
    setClipboardOpen(false);
    setPaused(false);
    setTimeScale(1);
    setStopwatch({
      visible: false,
      running: false,
      elapsedSec: 0,
      lapsSec: [],
      lastLapSplitSec: 0,
    });

    const engine = new HydraulicEngine(config);
    const audio = new LabAudioEngine();
    audio.setMuted(muted);
    engineRef.current = engine;
    audioRef.current = audio;
    lastStopwatchSimTimeRef.current = 0;

    setPhase('lab');
  }, [config, muted]);

  const stepLoupeMag = useCallback((dir: 1 | -1) => {
    setLoupeMag((prev) => {
      const idx = LOUPE_MAG_LEVELS.indexOf(prev);
      const nextIdx = Math.max(0, Math.min(LOUPE_MAG_LEVELS.length - 1, idx + dir));
      return LOUPE_MAG_LEVELS[nextIdx];
    });
  }, []);

  const cycleLoupeMag = useCallback(() => {
    setLoupeMag((prev) => {
      const idx = LOUPE_MAG_LEVELS.indexOf(prev);
      return LOUPE_MAG_LEVELS[(idx + 1) % LOUPE_MAG_LEVELS.length];
    });
  }, []);

  // Mount & tear down Three.js WebGL scene strictly when entering/exiting lab phase
  useEffect(() => {
    if (phase !== 'lab') return;
    const mount = canvasMountRef.current;
    const engine = engineRef.current;
    const audio = audioRef.current;
    if (!mount || !engine || !audio) return;

    const controller = new LabSceneController(mount, engine.config, engine, audio, {
      onHoverChange: (info) => setHoverInfo(info),
      onZoomChange: (zoom) => {
        setZoomInfo(zoom);
        if (zoom) {
          setInspectedValve(null);
          setClipboardOpen(true);
        } else {
          setLoupeActive(false);
        }
      },
      onValveInspect: (valve) => {
        setZoomInfo(null);
        setLoupeActive(false);
        setInspectedValve(valve);
        setClipboardOpen(true);
      },
      onLoupeMagStep: (dir) => stepLoupeMag(dir),
      onPointerLockChange: (locked) => setPointerLocked(locked),
      onReady: () => setBenchLoading(false),
      onWebGLError: (msg) => setWebglError(msg),
    }, lightingMode);
    sceneRef.current = controller;

    return () => {
      controller.dispose();
      sceneRef.current = null;
    };
  }, [phase, lightingMode, stepLoupeMag]);

  // Dispose audio when leaving back to setup
  useEffect(() => {
    if (phase === 'setup') {
      audioRef.current?.dispose();
      audioRef.current = null;
      engineRef.current = null;
    }
  }, [phase]);

  // Sync pause & clipboard flags into Three.js controller without recreating canvas
  useEffect(() => {
    sceneRef.current?.setPaused(paused || phase !== 'lab');
  }, [paused, phase]);

  useEffect(() => {
    sceneRef.current?.setClipboardOpen(clipboardOpen);
  }, [clipboardOpen]);

  useEffect(() => {
    sceneRef.current?.setInspectionOpen(inspectedValve !== null);
  }, [inspectedValve]);

  // Stopwatch ticker synced to engine.simTimeSec (updates display cleanly at ~20 Hz while running)
  useEffect(() => {
    if (phase !== 'lab' || paused || !stopwatch.running) return;
    const id = window.setInterval(() => {
      const eng = engineRef.current;
      if (!eng) return;
      const deltaSim = eng.simTimeSec - lastStopwatchSimTimeRef.current;
      lastStopwatchSimTimeRef.current = eng.simTimeSec;
      if (deltaSim > 0) {
        setStopwatch((prev) => (prev.running ? { ...prev, elapsedSec: prev.elapsedSec + deltaSim } : prev));
      }
    }, 50);
    return () => window.clearInterval(id);
  }, [phase, paused, stopwatch.running]);

  const handleStopwatchStartOrLap = useCallback(() => {
    const eng = engineRef.current;
    const audio = audioRef.current;
    audio?.unlock();

    setStopwatch((prev) => {
      if (!prev.visible || !prev.running) {
        if (eng) lastStopwatchSimTimeRef.current = eng.simTimeSec;
        audio?.playStopwatchBeep('start');
        return {
          ...prev,
          visible: true,
          running: true,
        };
      }
      // Record lap interval (0->5, 5->10, 10->15 cm)
      const deltaSim = eng ? eng.simTimeSec - lastStopwatchSimTimeRef.current : 0;
      if (eng) lastStopwatchSimTimeRef.current = eng.simTimeSec;
      const totalNow = prev.elapsedSec + Math.max(0, deltaSim);
      const lapDuration = totalNow - prev.lastLapSplitSec;
      const nextLaps = [...prev.lapsSec, lapDuration].slice(0, 3);
      const finishedAllThree = nextLaps.length >= 3;
      audio?.playStopwatchBeep('lap');
      return {
        visible: true,
        running: !finishedAllThree,
        elapsedSec: totalNow,
        lapsSec: nextLaps,
        lastLapSplitSec: totalNow,
      };
    });
  }, []);

  const handleStopwatchReset = useCallback(() => {
    const eng = engineRef.current;
    audioRef.current?.unlock();
    audioRef.current?.playStopwatchBeep('reset');
    if (eng) lastStopwatchSimTimeRef.current = eng.simTimeSec;
    setStopwatch((prev) => ({
      ...prev,
      visible: true,
      running: false,
      elapsedSec: 0,
      lapsSec: [],
      lastLapSplitSec: 0,
    }));
  }, []);

  const handleTimeScaleChange = useCallback((scale: 1 | 5 | 10) => {
    setTimeScale(scale);
    engineRef.current?.setTimeScale(scale);
  }, []);

  // Global in-lab keyboard shortcuts (strictly disabled when typing inside any <input>)
  useEffect(() => {
    if (phase !== 'lab') return;

    const isInputFocused = () => {
      const el = document.activeElement;
      if (!el) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement).isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        if (e.repeat) return;
        if (sceneRef.current?.releaseMouse()) return;
        if (isInputFocused()) {
          (document.activeElement as HTMLElement).blur();
        }
        if (inspectedValve !== null) {
          e.preventDefault();
          setInspectedValve(null);
          setClipboardOpen(false);
          return;
        }
        if (sceneRef.current?.isZoomed()) {
          e.preventDefault();
          setLoupeActive(false);
          sceneRef.current.exitZoom();
          setClipboardOpen(false);
          return;
        }
        if (clipboardOpen) {
          e.preventDefault();
          setClipboardOpen(false);
          return;
        }
        e.preventDefault();
        setPaused((p) => !p);
        return;
      }

      if (isInputFocused()) return;

      if (e.code === 'KeyL' && !paused && zoomInfo !== null && inspectedValve === null) {
        if (e.repeat) return;
        e.preventDefault();
        setLoupeActive((v) => !v);
        return;
      }

      if (e.code === 'Tab' || e.code === 'KeyC') {
        if (paused || e.repeat) return;
        e.preventDefault();
        if (inspectedValve !== null) {
          setInspectedValve(null);
          setClipboardOpen(false);
        } else if (sceneRef.current?.isZoomed()) {
          setLoupeActive(false);
          sceneRef.current.exitZoom();
          setClipboardOpen(false);
        } else {
          setClipboardOpen((v) => !v);
        }
        return;
      }

      if (e.code === 'Space' && !paused) {
        e.preventDefault();
        if (e.repeat) return;
        if (document.activeElement instanceof HTMLButtonElement) {
          document.activeElement.blur();
        }
        handleStopwatchStartOrLap();
        return;
      }

      if (e.code === 'KeyT' && !paused) {
        if (e.repeat) return;
        e.preventDefault();
        setStopwatch((prev) => ({ ...prev, visible: !prev.visible }));
        return;
      }

      if (e.code === 'KeyR' && !paused) {
        if (e.repeat) return;
        e.preventDefault();
        handleStopwatchReset();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, paused, clipboardOpen, zoomInfo, inspectedValve, handleStopwatchStartOrLap, handleStopwatchReset]);

  // Manual Notebook handlers (NEVER auto-fill; silently snapshot ground truth for Review Mode)
  const recordTouch = useCallback((run: RunKey) => {
    engineRef.current?.captureTruthForRun(run);
  }, []);

  const handleUpdateTemp = useCallback((val: string) => {
    setNotebook((prev) => ({ ...prev, waterTempC: val }));
  }, []);

  const handleUpdateTankLevel = useCallback(
    (run: RunKey, val: string) => {
      recordTouch(run);
      setNotebook((prev) => ({
        ...prev,
        rows: {
          ...prev.rows,
          [run]: { ...prev.rows[run], tankLevelCm: val },
        },
      }));
    },
    [recordTouch],
  );

  const handleUpdatePiezo = useCallback(
    (run: RunKey, piezoIdx: number, val: string) => {
      recordTouch(run);
      setNotebook((prev) => {
        const nextRow = {
          ...prev.rows[run],
          piezosCm: prev.rows[run].piezosCm.map((old, i) => (i === piezoIdx ? val : old)),
        };
        return { ...prev, rows: { ...prev.rows, [run]: nextRow } };
      });
    },
    [recordTouch],
  );

  const handleUpdateDeltaH = useCallback(
    (run: RunKey, val: string) => {
      recordTouch(run);
      setNotebook((prev) => ({
        ...prev,
        rows: {
          ...prev.rows,
          [run]: { ...prev.rows[run], deltaHHgCm: val },
        },
      }));
    },
    [recordTouch],
  );

  const handleUpdateTime = useCallback(
    (run: RunKey, slot: 't1s' | 't2s' | 't3s', val: string) => {
      recordTouch(run);
      setNotebook((prev) => ({
        ...prev,
        rows: {
          ...prev.rows,
          [run]: { ...prev.rows[run], [slot]: val },
        },
      }));
    },
    [recordTouch],
  );

  const handleToggleStep = useCallback((stepId: string) => {
    setNotebook((prev) => ({
      ...prev,
      checkedSteps: { ...prev.checkedSteps, [stepId]: !prev.checkedSteps[stepId] },
    }));
  }, []);

  const handleFinishAndReview = useCallback(() => {
    const eng = engineRef.current;
    if (!eng) return;
    if (sceneRef.current?.isZoomed()) {
      sceneRef.current.exitZoom();
    }
    setInspectedValve(null);
    setPaused(false);
    setClipboardOpen(false);
    const snap = eng.getSnapshot();
    const areaD = eng.config.dischargeTankWidthM * eng.config.dischargeTankLengthM;
    const currentTruth: RecordedRunTruth = {
      runKey: activeRun,
      capturedAtSimSec: snap.simTimeSec,
      flowRateM3s: snap.flowRateFilteredM3s,
      truePiezosM: [...snap.piezosCleanFilteredM],
      displayedPiezosM: [...snap.piezosDisplayedM],
      trueDeltaHHgM: snap.deltaHHgCleanFilteredM,
      displayedDeltaHHgM: snap.deltaHHgDisplayedM,
      trueTime5cmS: snap.flowRateFilteredM3s > 1e-6 ? (areaD * 0.05) / snap.flowRateFilteredM3s : 0,
      tankDriftM: snap.feedTankDriftM,
      activeFaultHoses: eng.bubbleFaults.filter((f) => f.severity > 0.02).map((f) => f.hoseId),
    };
    setReviewData({
      recordedRuns: { ...eng.recordedRuns },
      currentTruth,
    });
    setPhase('review');
  }, [activeRun]);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      audioRef.current?.setMuted(next);
      return next;
    });
  }, []);

  if (phase === 'setup') {
    return (
      <PreLabSetup
        config={config}
        onChange={setConfig}
        onEnterLab={enterLab}
        lightingMode={lightingMode}
        onLightingChange={setLightingMode}
      />
    );
  }

  if (phase === 'review' && engineRef.current && reviewData) {
    return (
      <ReviewMode
        config={engineRef.current.config}
        notebook={notebook}
        recordedRuns={reviewData.recordedRuns}
        bubbleFaults={engineRef.current.bubbleFaults}
        effectiveRoughnessM={engineRef.current.effectiveRoughnessM}
        maxObservedTankDriftM={engineRef.current.maxObservedTankDriftM}
        currentSnapshotTruth={reviewData.currentTruth}
        onReturnToLab={() => {
          setPaused(false);
          setPhase('lab');
        }}
        onNewSession={() => setPhase('setup')}
      />
    );
  }

  // Phase === 'lab': Full-viewport 3D first-person laboratory with ZERO digital HUD panels
  return (
    <div className="relative h-screen w-screen overflow-hidden bg-slate-900 select-none">
      {/* Dedicated isolated WebGL canvas container */}
      <div
        ref={canvasMountRef}
        className={`h-full w-full ${hoverInfo && !pointerLocked ? 'cursor-pointer' : 'cursor-default'}`}
      />

      {benchLoading && !webglError && (
        <div role="status" className="fixed inset-0 z-50 grid place-items-center bg-slate-950 text-sm text-slate-200">
          Cargando el banco hidráulico…
        </div>
      )}

      {webglError && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-6 text-center text-white">
          <div className="max-w-md rounded-lg border border-slate-700 bg-slate-900 p-6">
            <h2 className="font-display text-lg font-bold">Error de renderizado 3D</h2>
            <p className="mt-2 text-sm text-slate-300">{webglError}</p>
            <button
              type="button"
              onClick={() => setPhase('setup')}
              className="mt-4 rounded-md bg-sky-600 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              Volver a configuración
            </button>
          </div>
        </div>
      )}

      {/* Contextual First-Person Reticle (strictly Pointer Lock only, auto-hidden in overlays/zoom/pause) */}
      <ContextualReticle
        visible={!zoomInfo && !inspectedValve && !clipboardOpen && !paused}
        focused={hoverInfo !== null}
        label={hoverInfo?.label ?? null}
      />

      {/* Click-outside dark backdrop & dedicated 60% Left Valve Inspection 3D Viewport */}
      {inspectedValve && engineRef.current && audioRef.current && !paused && (
        <>
          <div
            className="fixed inset-0 z-[15] bg-slate-950/60"
            onPointerDown={() => {
              setInspectedValve(null);
              setClipboardOpen(false);
            }}
          />
          <ValveInspectionView
            valve={inspectedValve}
            engine={engineRef.current}
            audio={audioRef.current}
            onExit={() => {
              setInspectedValve(null);
              setClipboardOpen(false);
            }}
          />
        </>
      )}

      {/* Ultra-slim top pill & unobstructed bottom zoom bar centered strictly inside left panel */}
      {inspectedValve && !paused ? (
        <div className="pointer-events-none fixed top-2.5 left-0 z-40 flex w-[min(60vw,calc(100vw-348px))] justify-center px-3">
          <button
            type="button"
            onClick={() => {
              setInspectedValve(null);
              setClipboardOpen(false);
            }}
            className="pointer-events-auto max-w-full truncate rounded-full border border-slate-700/80 bg-slate-950/88 px-3.5 py-1 text-[11px] text-slate-100 shadow-md hover:bg-slate-900 cursor-pointer"
          >
            Inspección de válvula · Clic fuera o Esc para volver
          </button>
        </div>
      ) : zoomInfo && !paused ? (
        <>
          <div className="pointer-events-none fixed top-2 left-0 z-20 flex w-[calc(100vw-min(540px,48vw)-16px)] justify-center px-3">
            <div className="max-w-full truncate rounded-full border border-slate-700/75 bg-slate-950/86 px-2.5 py-0.5 text-[10px] leading-tight text-slate-100 shadow-md">
              {zoomInfo.label} · Rueda: subir/bajar · Esc para volver
            </div>
          </div>

          <div
            className="pointer-events-none fixed bottom-2.5 left-0 z-20 flex w-[calc(100vw-min(540px,48vw)-16px)] justify-center px-3"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="pointer-events-auto flex items-center gap-0.5 rounded-full border border-slate-700/75 bg-slate-950/86 px-1.5 py-0.5 text-[11px] font-medium text-slate-200 shadow-md">
              {zoomInfo.kind !== 'venturi_hg' && zoomInfo.kind !== 'piezo' && (
                <>
                  <button
                    type="button"
                    onClick={() => sceneRef.current?.adjustZoomDistance(0.11)}
                    className="rounded-full px-2 py-0.5 hover:bg-slate-800 cursor-pointer"
                    title="Alejar vista"
                  >
                    − Alejar
                  </button>
                  <button
                    type="button"
                    onClick={() => sceneRef.current?.adjustZoomDistance(-0.11)}
                    className="rounded-full px-2 py-0.5 hover:bg-slate-800 cursor-pointer"
                    title="Acercar vista"
                  >
                    + Acercar
                  </button>
                  <span className="mx-0.5 h-3 w-px bg-slate-700" />
                  <button
                    type="button"
                    onClick={() => sceneRef.current?.setZoomPreset('full')}
                    className="rounded-full px-2 py-0.5 hover:bg-slate-800 cursor-pointer"
                    title="Encuadrar instrumento completo"
                  >
                    Ver completo
                  </button>
                  <button
                    type="button"
                    onClick={() => sceneRef.current?.setZoomPreset('detail')}
                    className="rounded-full px-2 py-0.5 hover:bg-slate-800 cursor-pointer"
                    title="Acercar para lectura fina al 0.1 cm"
                  >
                    Detalle
                  </button>
                  <span className="mx-0.5 h-3 w-px bg-slate-700" />
                </>
              )}
              <button
                type="button"
                onClick={() => setLoupeActive((v) => !v)}
                className={`rounded-full px-2 py-0.5 cursor-pointer transition-colors ${
                  loupeActive
                    ? 'bg-amber-600/35 text-amber-200 hover:bg-amber-600/45'
                    : 'hover:bg-slate-800 text-slate-200'
                }`}
                title="Tomar o guardar lupa óptica (tecla L)"
              >
                {loupeActive ? 'Guardar lupa (L)' : 'Lupa (L)'}
              </button>
            </div>
          </div>
        </>
      ) : null}

      {/* Physical Laboratory Optical Magnifier (stowed behind clipboard left edge in all analog zoom views) */}
      <MagnifierOverlay
        visible={zoomInfo !== null && !inspectedValve && !paused}
        active={loupeActive}
        magnification={loupeMag}
        sceneRef={sceneRef}
        onActivate={() => setLoupeActive(true)}
        onStow={() => setLoupeActive(false)}
        onCycleMag={cycleLoupeMag}
      />

      {/* Subtle one-line key reference at bottom center when walking freely (zero telemetry/numbers) */}
      {!zoomInfo && !inspectedValve && !clipboardOpen && !paused && !stopwatch.visible && (
        <div className="pointer-events-none fixed bottom-3 left-1/2 z-10 -translate-x-1/2 rounded bg-slate-950/70 px-3.5 py-1 text-[11px] text-slate-200 whitespace-nowrap">
          WASD caminar · Ratón para mirar · Tab tablilla · T/Espacio cronómetro · {pointerLocked ? 'Esc soltar ratón' : 'Esc pausa'}
          {!pointerLocked && (
            <button
              type="button"
              className="pointer-events-auto ml-2 rounded bg-slate-700 px-2 py-0.5 font-medium text-white hover:bg-slate-600"
              onClick={(e) => {
                e.currentTarget.blur();
                sceneRef.current?.captureMouse();
              }}
            >
              Capturar ratón
            </button>
          )}
        </div>
      )}

      {/* Collapsible Handheld Stopwatch (auto-hidden during close-up zoom or valve inspection) */}
      <StopwatchWidget
        stopwatch={stopwatch}
        timeScale={timeScale}
        hiddenByZoom={zoomInfo !== null || inspectedValve !== null}
        onStartOrLap={handleStopwatchStartOrLap}
        onReset={handleStopwatchReset}
        onTimeScaleChange={handleTimeScaleChange}
        onToggleVisible={() => setStopwatch((prev) => ({ ...prev, visible: !prev.visible }))}
      />

      {/* Physical Handheld Clipboard (Guide + Data Table) */}
      <ClipboardOverlay
        open={clipboardOpen}
        zoomInfo={zoomInfo}
        inspectedValve={inspectedValve}
        config={engineRef.current?.config ?? config}
        notebook={notebook}
        activeRun={activeRun}
        onActiveRunChange={setActiveRun}
        onUpdateTemp={handleUpdateTemp}
        onUpdateTankLevel={handleUpdateTankLevel}
        onUpdatePiezo={handleUpdatePiezo}
        onUpdateDeltaH={handleUpdateDeltaH}
        onUpdateTime={handleUpdateTime}
        onToggleStep={handleToggleStep}
        onClose={() => {
          setLoupeActive(false);
          if (sceneRef.current?.isZoomed()) {
            sceneRef.current.exitZoom();
          }
          setInspectedValve(null);
          setClipboardOpen(false);
        }}
        onFinishAndReview={handleFinishAndReview}
      />

      {/* Pause Menu (Esc) */}
      <PauseMenu
        open={paused}
        muted={muted}
        onResume={() => setPaused(false)}
        onToggleMute={handleToggleMute}
        onFinishAndReview={handleFinishAndReview}
        onBackToSetup={() => {
          setPaused(false);
          setPhase('setup');
        }}
      />
    </div>
  );
}
