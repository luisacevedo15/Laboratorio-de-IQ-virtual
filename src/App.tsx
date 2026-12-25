import { useCallback, useEffect, useRef, useState } from 'react';
import { ClipboardOverlay } from './components/ClipboardOverlay';
import { ContextualReticle } from './components/ContextualReticle';
import {
  DEFAULT_LOUPE_MAG,
  LOUPE_MAG_LEVELS,
  LoupeMag,
  LoupeSceneHost,
  MagnifierOverlay,
} from './components/MagnifierOverlay';
import { EffluxClipboardOverlay } from './components/EffluxClipboardOverlay';
import { EffluxReviewMode } from './components/EffluxReviewMode';
import { PauseMenu } from './components/PauseMenu';
import { PitotClipboardOverlay } from './components/PitotClipboardOverlay';
import { PitotReviewMode } from './components/PitotReviewMode';
import { PreLabSetup } from './components/PreLabSetup';
import { PumpClipboardOverlay } from './components/PumpClipboardOverlay';
import { PumpReviewMode } from './components/PumpReviewMode';
import { ReviewMode } from './components/ReviewMode';
import { StopwatchWidget } from './components/StopwatchWidget';
import { ValveInspectionView } from './components/ValveInspectionView';
import { EffluxHoverInfo, EffluxLabSceneController, EffluxZoomInfo } from './scene/EffluxLabScene';
import { HoverInfo, LabSceneController, ValveInspectionInfo, ZoomInfo } from './scene/LabScene';
import { PitotHoverInfo, PitotLabSceneController, PitotZoomInfo } from './scene/PitotLabScene';
import { PumpHoverInfo, PumpLabSceneController, PumpZoomInfo } from './scene/PumpLabScene';
import { LabAudioEngine } from './sim/audio';
import {
  createDefaultConfig,
  createEmptyNotebook,
  NotebookData,
  RecordedRunTruth,
  RunKey,
  SimConfig,
} from './sim/config';
import {
  createDefaultEffluxConfig,
  createDefaultEffluxNotebook,
  EffluxAuditEvent,
  EffluxNotebookData,
  EffluxNotebookRow,
  EffluxRunTruth,
  EffluxSimConfig,
  TankId,
  TubeId,
} from './sim/efflux/config';
import { EffluxHydraulicEngine } from './sim/efflux/engine';
import { HydraulicEngine, StopwatchState } from './sim/engine';
import {
  createDefaultPitotConfig,
  createDefaultPitotNotebook,
  PitotAuditEvent,
  PitotFreqHz,
  PitotNotebookData,
  PitotNotebookRow,
  PitotRecordedPointTruth,
  PitotSimConfig,
} from './sim/pitot/config';
import { PitotHydraulicEngine } from './sim/pitot/engine';
import { PracticeId } from './sim/practices';
import {
  createDefaultPumpConfig,
  createDefaultPumpNotebook,
  PumpArrangement,
  PumpAuditEvent,
  PumpNotebookData,
  PumpNotebookRow,
  PumpRecordedRunTruth,
  PumpSimConfig,
} from './sim/pumps/config';
import { PumpHydraulicEngine } from './sim/pumps/engine';

type AppPhase = 'setup' | 'lab' | 'review';

const PUMP_MEASUREMENT_FIELDS: ReadonlySet<keyof PumpNotebookRow> = new Set([
  't1s',
  't2s',
  't3s',
  'pSuccionKpa',
  'pDescargaKpa',
  'hUsefulM',
  'bhpKw',
  'hphKw',
  'npshDispM',
  'npshReqM',
]);

export default function App() {
  const [practiceId, setPracticeId] = useState<PracticeId>('practica_1');
  const [phase, setPhase] = useState<AppPhase>('setup');

  // Practice 1 state
  const [config, setConfig] = useState<SimConfig>(() => createDefaultConfig('perfil_2026'));
  const [notebook, setNotebook] = useState<NotebookData>(() => createEmptyNotebook());
  const [activeRun, setActiveRun] = useState<RunKey>('Q0');
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);
  const [zoomInfo, setZoomInfo] = useState<ZoomInfo | null>(null);
  const [inspectedValve, setInspectedValve] = useState<ValveInspectionInfo | null>(null);
  const [reviewData, setReviewData] = useState<{
    recordedRuns: Partial<Record<RunKey, RecordedRunTruth>>;
    currentTruth: RecordedRunTruth;
  } | null>(null);

  // Practice 2 state
  const [pumpConfig, setPumpConfig] = useState<PumpSimConfig>(() => createDefaultPumpConfig());
  const [pumpNotebook, setPumpNotebook] = useState<PumpNotebookData>(() => createDefaultPumpNotebook());
  const [activePumpRowId, setActivePumpRowId] = useState<string>('serie-1');
  const [pumpHoverInfo, setPumpHoverInfo] = useState<PumpHoverInfo | null>(null);
  const [pumpZoomInfo, setPumpZoomInfo] = useState<PumpZoomInfo | null>(null);
  const [pumpReviewData, setPumpReviewData] = useState<{
    recordedRuns: Record<string, PumpRecordedRunTruth>;
    auditEvents: PumpAuditEvent[];
  } | null>(null);

  // Practice 3 state (Pitot tube in PVC air duct)
  const [pitotConfig, setPitotConfig] = useState<PitotSimConfig>(() => createDefaultPitotConfig());
  const [pitotNotebook, setPitotNotebook] = useState<PitotNotebookData>(() => createDefaultPitotNotebook());
  const [activePitotFreqHz, setActivePitotFreqHz] = useState<PitotFreqHz>(8);
  const [pitotHoverInfo, setPitotHoverInfo] = useState<PitotHoverInfo | null>(null);
  const [pitotZoomInfo, setPitotZoomInfo] = useState<PitotZoomInfo | null>(null);
  const [pitotReviewData, setPitotReviewData] = useState<{
    recordedPoints: Record<string, PitotRecordedPointTruth>;
    auditEvents: PitotAuditEvent[];
    zeroChecked: boolean;
  } | null>(null);

  // Practice 4 state (Efflux Time / Tank Drainage)
  const [effluxConfig, setEffluxConfig] = useState<EffluxSimConfig>(() => createDefaultEffluxConfig());
  const [effluxNotebook, setEffluxNotebook] = useState<EffluxNotebookData>(() => createDefaultEffluxNotebook());
  const [activeEffluxTankId, setActiveEffluxTankId] = useState<TankId>(1);
  const [activeEffluxTubeId, setActiveEffluxTubeId] = useState<TubeId>(1);
  const [effluxHoverInfo, setEffluxHoverInfo] = useState<EffluxHoverInfo | null>(null);
  const [effluxZoomInfo, setEffluxZoomInfo] = useState<EffluxZoomInfo | null>(null);
  const [effluxReviewData, setEffluxReviewData] = useState<{
    recordedRuns: Record<string, EffluxRunTruth>;
    auditEvents: EffluxAuditEvent[];
  } | null>(null);

  // Shared in-lab diegetic overlay states (strictly NO digital telemetry panels!)
  const [loupeActive, setLoupeActive] = useState(false);
  const [loupeMag, setLoupeMag] = useState<LoupeMag>(DEFAULT_LOUPE_MAG);
  const [pointerLocked, setPointerLocked] = useState(false);
  const [clipboardOpen, setClipboardOpen] = useState(false);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [timeScale, setTimeScale] = useState<1 | 5 | 10>(1);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [benchLoading, setBenchLoading] = useState(false);

  // Physical stopwatch state (driven strictly by active engine simTimeSec so 1x/5x/10x stays physically consistent)
  const [stopwatch, setStopwatch] = useState<StopwatchState>({
    visible: false,
    running: false,
    elapsedSec: 0,
    lapsSec: [],
    lastLapSplitSec: 0,
  });

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<HydraulicEngine | null>(null);
  const pumpEngineRef = useRef<PumpHydraulicEngine | null>(null);
  const pitotEngineRef = useRef<PitotHydraulicEngine | null>(null);
  const effluxEngineRef = useRef<EffluxHydraulicEngine | null>(null);
  const audioRef = useRef<LabAudioEngine | null>(null);
  const sceneRef = useRef<LabSceneController | null>(null);
  const pumpSceneRef = useRef<PumpLabSceneController | null>(null);
  const pitotSceneRef = useRef<PitotLabSceneController | null>(null);
  const effluxSceneRef = useRef<EffluxLabSceneController | null>(null);
  const loupeHostRef = useRef<LoupeSceneHost | null>(null);
  const lastStopwatchSimTimeRef = useRef<number>(0);

  const isP2 = practiceId === 'practica_2';
  const isP3 = practiceId === 'practica_3';
  const isP4 = practiceId === 'practica_4';
  const activeHoverLabel = isP4
    ? (effluxHoverInfo?.label ?? null)
    : isP3
    ? (pitotHoverInfo?.label ?? null)
    : isP2
    ? (pumpHoverInfo?.label ?? null)
    : (hoverInfo?.label ?? null);
  const activeHoverPresent = isP4
    ? effluxHoverInfo !== null
    : isP3
    ? pitotHoverInfo !== null
    : isP2
    ? pumpHoverInfo !== null
    : hoverInfo !== null;
  const activeZoomPresent = isP4
    ? effluxZoomInfo !== null
    : isP3
    ? pitotZoomInfo !== null
    : isP2
    ? pumpZoomInfo !== null
    : zoomInfo !== null;
  const activeZoomLabel = isP4
    ? effluxZoomInfo?.label
    : isP3
    ? pitotZoomInfo?.label
    : isP2
    ? pumpZoomInfo?.label
    : zoomInfo?.label;

  const getActiveSimTimeSec = useCallback((): number => {
    if (practiceId === 'practica_4') return effluxEngineRef.current?.simTimeSec ?? 0;
    if (practiceId === 'practica_3') return pitotEngineRef.current?.simTimeSec ?? 0;
    if (practiceId === 'practica_2') return pumpEngineRef.current?.simTimeSec ?? 0;
    return engineRef.current?.simTimeSec ?? 0;
  }, [practiceId]);

  const isActiveSceneZoomed = useCallback((): boolean => {
    if (practiceId === 'practica_4') return Boolean(effluxSceneRef.current?.isZoomed());
    if (practiceId === 'practica_3') return Boolean(pitotSceneRef.current?.isZoomed());
    if (practiceId === 'practica_2') return Boolean(pumpSceneRef.current?.isZoomed());
    return Boolean(sceneRef.current?.isZoomed());
  }, [practiceId]);

  const exitActiveZoom = useCallback(() => {
    if (practiceId === 'practica_4') {
      effluxSceneRef.current?.exitZoom();
    } else if (practiceId === 'practica_3') {
      pitotSceneRef.current?.exitZoom();
    } else if (practiceId === 'practica_2') {
      pumpSceneRef.current?.exitZoom();
    } else {
      sceneRef.current?.exitZoom();
    }
  }, [practiceId]);

  const releaseActiveMouse = useCallback((): boolean => {
    if (practiceId === 'practica_4') return Boolean(effluxSceneRef.current?.releaseMouse());
    if (practiceId === 'practica_3') return Boolean(pitotSceneRef.current?.releaseMouse());
    if (practiceId === 'practica_2') return Boolean(pumpSceneRef.current?.releaseMouse());
    return Boolean(sceneRef.current?.releaseMouse());
  }, [practiceId]);

  const captureActiveMouse = useCallback(() => {
    if (practiceId === 'practica_4') {
      effluxSceneRef.current?.captureMouse();
    } else if (practiceId === 'practica_3') {
      pitotSceneRef.current?.captureMouse();
    } else if (practiceId === 'practica_2') {
      pumpSceneRef.current?.captureMouse();
    } else {
      sceneRef.current?.captureMouse();
    }
  }, [practiceId]);

  // Start a new laboratory session from PreLabSetup
  const enterLab = useCallback(() => {
    setWebglError(null);
    setBenchLoading(true);
    setHoverInfo(null);
    setZoomInfo(null);
    setPumpHoverInfo(null);
    setPumpZoomInfo(null);
    setPitotHoverInfo(null);
    setPitotZoomInfo(null);
    setEffluxHoverInfo(null);
    setEffluxZoomInfo(null);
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

    const audio = new LabAudioEngine();
    audio.setMuted(muted);
    audioRef.current = audio;
    lastStopwatchSimTimeRef.current = 0;

    if (practiceId === 'practica_4') {
      setEffluxNotebook(createDefaultEffluxNotebook());
      setActiveEffluxTankId(effluxConfig.initialTankId);
      setActiveEffluxTubeId(effluxConfig.initialTubeId);
      effluxEngineRef.current = new EffluxHydraulicEngine(effluxConfig);
      pitotEngineRef.current = null;
      pumpEngineRef.current = null;
      engineRef.current = null;
    } else if (practiceId === 'practica_3') {
      setPitotNotebook(createDefaultPitotNotebook());
      setActivePitotFreqHz(8);
      pitotEngineRef.current = new PitotHydraulicEngine(pitotConfig);
      effluxEngineRef.current = null;
      pumpEngineRef.current = null;
      engineRef.current = null;
    } else if (practiceId === 'practica_2') {
      const nb = createDefaultPumpNotebook(pumpConfig.referenceVolumeM3);
      setPumpNotebook(nb);
      setActivePumpRowId(nb.rows[0]?.id ?? 'serie-1');
      pumpEngineRef.current = new PumpHydraulicEngine(pumpConfig);
      effluxEngineRef.current = null;
      pitotEngineRef.current = null;
      engineRef.current = null;
    } else {
      setNotebook(createEmptyNotebook());
      setActiveRun('Q0');
      engineRef.current = new HydraulicEngine(config);
      effluxEngineRef.current = null;
      pumpEngineRef.current = null;
      pitotEngineRef.current = null;
    }

    setPhase('lab');
  }, [practiceId, config, pumpConfig, pitotConfig, effluxConfig, muted]);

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
    const audio = audioRef.current;
    if (!mount || !audio) return;

    if (practiceId === 'practica_4') {
      const effluxEngine = effluxEngineRef.current;
      if (!effluxEngine) return;

      const controller = new EffluxLabSceneController(mount, effluxEngine.config, effluxEngine, audio, {
        onHoverChange: (info) => setEffluxHoverInfo(info),
        onZoomChange: (zoom) => {
          setEffluxZoomInfo(zoom);
          if (zoom) {
            setClipboardOpen(true);
          } else {
            setLoupeActive(false);
          }
        },
        onActiveSelectionChange: (tankId, tubeId) => {
          setActiveEffluxTankId(tankId);
          setActiveEffluxTubeId(tubeId);
        },
        onLoupeMagStep: (dir) => stepLoupeMag(dir),
        onPointerLockChange: (locked) => setPointerLocked(locked),
        onReady: () => setBenchLoading(false),
        onWebGLError: (msg) => setWebglError(msg),
      });
      effluxSceneRef.current = controller;
      loupeHostRef.current = controller;

      return () => {
        controller.dispose();
        effluxSceneRef.current = null;
        loupeHostRef.current = null;
      };
    }

    if (practiceId === 'practica_3') {
      const pitotEngine = pitotEngineRef.current;
      if (!pitotEngine) return;

      const controller = new PitotLabSceneController(mount, pitotEngine.config, pitotEngine, audio, {
        onHoverChange: (info) => setPitotHoverInfo(info),
        onZoomChange: (zoom) => {
          setPitotZoomInfo(zoom);
          if (zoom) {
            setClipboardOpen(true);
          } else {
            setLoupeActive(false);
          }
        },
        onLoupeMagStep: (dir) => stepLoupeMag(dir),
        onPointerLockChange: (locked) => setPointerLocked(locked),
        onReady: () => setBenchLoading(false),
        onWebGLError: (msg) => setWebglError(msg),
      });
      pitotSceneRef.current = controller;
      loupeHostRef.current = controller;

      return () => {
        controller.dispose();
        pitotSceneRef.current = null;
        loupeHostRef.current = null;
      };
    }

    if (practiceId === 'practica_2') {
      const pumpEngine = pumpEngineRef.current;
      if (!pumpEngine) return;

      const controller = new PumpLabSceneController(mount, pumpEngine.config, pumpEngine, audio, {
        onHoverChange: (info) => setPumpHoverInfo(info),
        onZoomChange: (zoom) => {
          setPumpZoomInfo(zoom);
          if (zoom) {
            setClipboardOpen(true);
          } else {
            setLoupeActive(false);
          }
        },
        onLoupeMagStep: (dir) => stepLoupeMag(dir),
        onPointerLockChange: (locked) => setPointerLocked(locked),
        onReady: () => setBenchLoading(false),
        onWebGLError: (msg) => setWebglError(msg),
      });
      pumpSceneRef.current = controller;
      loupeHostRef.current = controller;

      return () => {
        controller.dispose();
        pumpSceneRef.current = null;
        loupeHostRef.current = null;
      };
    }

    const engine = engineRef.current;
    if (!engine) return;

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
    });
    sceneRef.current = controller;
    loupeHostRef.current = controller;

    return () => {
      controller.dispose();
      sceneRef.current = null;
      loupeHostRef.current = null;
    };
  }, [phase, practiceId, stepLoupeMag]);

  // Dispose audio & engines when leaving back to setup
  useEffect(() => {
    if (phase === 'setup') {
      audioRef.current?.dispose();
      audioRef.current = null;
      engineRef.current = null;
      pumpEngineRef.current = null;
      pitotEngineRef.current = null;
      effluxEngineRef.current = null;
    }
  }, [phase]);

  // Sync pause & clipboard flags into active Three.js controller without recreating canvas
  useEffect(() => {
    sceneRef.current?.setPaused(paused || phase !== 'lab');
    pumpSceneRef.current?.setPaused(paused || phase !== 'lab');
    pitotSceneRef.current?.setPaused(paused || phase !== 'lab');
    effluxSceneRef.current?.setPaused(paused || phase !== 'lab');
  }, [paused, phase]);

  useEffect(() => {
    sceneRef.current?.setClipboardOpen(clipboardOpen);
    pumpSceneRef.current?.setClipboardOpen(clipboardOpen);
    pitotSceneRef.current?.setClipboardOpen(clipboardOpen);
    effluxSceneRef.current?.setClipboardOpen(clipboardOpen);
  }, [clipboardOpen]);

  useEffect(() => {
    sceneRef.current?.setInspectionOpen(inspectedValve !== null);
  }, [inspectedValve]);

  // Stopwatch ticker synced to active engine simTimeSec (updates display cleanly at ~20 Hz while running)
  useEffect(() => {
    if (phase !== 'lab' || paused || !stopwatch.running) return;
    const id = window.setInterval(() => {
      const nowSim = getActiveSimTimeSec();
      const deltaSim = nowSim - lastStopwatchSimTimeRef.current;
      lastStopwatchSimTimeRef.current = nowSim;
      if (deltaSim > 0) {
        setStopwatch((prev) => (prev.running ? { ...prev, elapsedSec: prev.elapsedSec + deltaSim } : prev));
      }
    }, 50);
    return () => window.clearInterval(id);
  }, [phase, paused, stopwatch.running, getActiveSimTimeSec]);

  const handleStopwatchStartOrLap = useCallback(() => {
    const nowSim = getActiveSimTimeSec();
    const audio = audioRef.current;
    audio?.unlock();
    const maxLaps = practiceId === 'practica_4' ? 6 : 3;

    setStopwatch((prev) => {
      if (!prev.visible || !prev.running) {
        lastStopwatchSimTimeRef.current = nowSim;
        audio?.playStopwatchBeep('start');
        if (practiceId === 'practica_4') {
          effluxEngineRef.current?.notifyStopwatchStarted();
        }
        return {
          ...prev,
          visible: true,
          running: true,
        };
      }
      const deltaSim = nowSim - lastStopwatchSimTimeRef.current;
      lastStopwatchSimTimeRef.current = nowSim;
      const totalNow = prev.elapsedSec + Math.max(0, deltaSim);
      const lapDuration = totalNow - prev.lastLapSplitSec;
      const nextLaps = [...prev.lapsSec, lapDuration].slice(0, maxLaps);
      const finishedAll = nextLaps.length >= maxLaps;
      audio?.playStopwatchBeep('lap');
      return {
        visible: true,
        running: !finishedAll,
        elapsedSec: totalNow,
        lapsSec: nextLaps,
        lastLapSplitSec: totalNow,
      };
    });
  }, [getActiveSimTimeSec, practiceId]);

  const handleStopwatchReset = useCallback(() => {
    audioRef.current?.unlock();
    audioRef.current?.playStopwatchBeep('reset');
    lastStopwatchSimTimeRef.current = getActiveSimTimeSec();
    setStopwatch((prev) => ({
      ...prev,
      visible: true,
      running: false,
      elapsedSec: 0,
      lapsSec: [],
      lastLapSplitSec: 0,
    }));
  }, [getActiveSimTimeSec]);

  const handleTimeScaleChange = useCallback((scale: 1 | 5 | 10) => {
    setTimeScale(scale);
    engineRef.current?.setTimeScale(scale);
    pumpEngineRef.current?.setTimeScale(scale);
    pitotEngineRef.current?.setTimeScale(scale);
    effluxEngineRef.current?.setTimeScale(scale);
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
        if (releaseActiveMouse()) return;
        if (isInputFocused()) {
          (document.activeElement as HTMLElement).blur();
        }
        if (inspectedValve !== null) {
          e.preventDefault();
          setInspectedValve(null);
          setClipboardOpen(false);
          return;
        }
        if (isActiveSceneZoomed()) {
          e.preventDefault();
          setLoupeActive(false);
          exitActiveZoom();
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

      if (e.code === 'KeyL' && !paused && activeZoomPresent && inspectedValve === null) {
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
        } else if (isActiveSceneZoomed()) {
          setLoupeActive(false);
          exitActiveZoom();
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
  }, [
    phase,
    paused,
    clipboardOpen,
    activeZoomPresent,
    inspectedValve,
    handleStopwatchStartOrLap,
    handleStopwatchReset,
    releaseActiveMouse,
    isActiveSceneZoomed,
    exitActiveZoom,
  ]);

  // Practice 1 manual notebook handlers
  const recordTouch = useCallback((run: RunKey) => {
    engineRef.current?.captureTruthForRun(run);
    audioRef.current?.playRecordClick();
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
    audioRef.current?.playRecordClick();
    setNotebook((prev) => ({
      ...prev,
      checkedSteps: { ...prev.checkedSteps, [stepId]: !prev.checkedSteps[stepId] },
    }));
  }, []);

  // Practice 2 manual notebook handlers
  const handleUpdatePumpHeader = useCallback((field: 'waterTempC' | 'pAtmMmHg', val: string) => {
    audioRef.current?.playRecordClick();
    setPumpNotebook((prev) => ({ ...prev, [field]: val }));
  }, []);

  const handleUpdatePumpRowField = useCallback(
    (rowId: string, field: keyof PumpNotebookRow, val: string) => {
      audioRef.current?.playRecordClick();
      if (PUMP_MEASUREMENT_FIELDS.has(field) && val.trim() !== '') {
        pumpEngineRef.current?.captureTruthForRow(rowId);
      }
      setPumpNotebook((prev) => ({
        ...prev,
        rows: prev.rows.map((row) => (row.id === rowId ? { ...row, [field]: val } : row)),
      }));
    },
    [],
  );

  const handleAddPumpRow = useCallback((configuracion: PumpArrangement) => {
    audioRef.current?.playRecordClick();
    setPumpNotebook((prev) => {
      const sameCfgCount = prev.rows.filter((r) => r.configuracion === configuracion).length;
      const corrida = sameCfgCount + 1;
      const newId = `${configuracion}-${corrida}-${Date.now().toString(36)}`;
      const newRow: PumpNotebookRow = {
        id: newId,
        configuracion,
        corrida,
        volumenM3: (pumpEngineRef.current?.config.referenceVolumeM3 ?? pumpConfig.referenceVolumeM3).toFixed(3),
        t1s: '',
        t2s: '',
        t3s: '',
        pSuccionKpa: '',
        pDescargaKpa: '',
        hUsefulM: '',
        bhpKw: '',
        hphKw: '',
        npshDispM: '',
        npshReqM: '',
        observaciones: '',
      };
      setActivePumpRowId(newId);
      return { ...prev, rows: [...prev.rows, newRow] };
    });
  }, [pumpConfig.referenceVolumeM3]);

  const handleTogglePumpStep = useCallback((stepId: string) => {
    audioRef.current?.playRecordClick();
    setPumpNotebook((prev) => ({
      ...prev,
      checkedSteps: { ...prev.checkedSteps, [stepId]: !prev.checkedSteps[stepId] },
    }));
  }, []);

  // Practice 3 manual notebook handlers (NEVER auto-fill; silently snapshot ground truth on series entry)
  const handleUpdatePitotHeader = useCallback(
    (field: 'airTempC' | 'pAtmMmHg' | 'zeroVerifiedNote', val: string) => {
      audioRef.current?.playRecordClick();
      setPitotNotebook((prev) => ({ ...prev, [field]: val }));
    },
    [],
  );

  const handleUpdatePitotRowField = useCallback(
    (
      rowId: string,
      freqHz: PitotFreqHz,
      radioCm: number,
      field: keyof Pick<PitotNotebookRow, 'serie1In' | 'serie2In' | 'serie3In' | 'observaciones'>,
      val: string,
    ) => {
      audioRef.current?.playRecordClick();
      if (field !== 'observaciones' && val.trim() !== '') {
        pitotEngineRef.current?.captureTruthForRow(rowId, freqHz, radioCm);
      }
      setPitotNotebook((prev) => ({
        ...prev,
        rows: prev.rows.map((row) => (row.id === rowId ? { ...row, [field]: val } : row)),
      }));
    },
    [],
  );

  const handleTogglePitotStep = useCallback((stepId: string) => {
    audioRef.current?.playRecordClick();
    setPitotNotebook((prev) => ({
      ...prev,
      checkedSteps: { ...prev.checkedSteps, [stepId]: !prev.checkedSteps[stepId] },
    }));
  }, []);

  // Practice 4 manual notebook handlers (NEVER auto-fill)
  const handleUpdateEffluxTemp = useCallback((val: string) => {
    audioRef.current?.playRecordClick();
    setEffluxNotebook((prev) => ({ ...prev, waterTempC: val }));
  }, []);

  const handleUpdateEffluxRowField = useCallback(
    (
      rowId: string,
      tankId: TankId,
      tubeId: TubeId,
      field: keyof Pick<EffluxNotebookRow, 'dtS' | 'tAcumS' | 'observaciones'>,
      val: string,
    ) => {
      audioRef.current?.playRecordClick();
      if (field !== 'observaciones' && val.trim() !== '') {
        effluxEngineRef.current?.captureManualEntry(tankId, tubeId);
      }
      setEffluxNotebook((prev) => ({
        ...prev,
        rows: prev.rows.map((row) => (row.id === rowId ? { ...row, [field]: val } : row)),
      }));
    },
    [],
  );

  const handleToggleEffluxStep = useCallback((stepId: string) => {
    audioRef.current?.playRecordClick();
    setEffluxNotebook((prev) => ({
      ...prev,
      checkedSteps: { ...prev.checkedSteps, [stepId]: !prev.checkedSteps[stepId] },
    }));
  }, []);

  const handleFinishAndReview = useCallback(() => {
    if (isActiveSceneZoomed()) {
      exitActiveZoom();
    }
    setLoupeActive(false);
    setInspectedValve(null);
    setPaused(false);
    setClipboardOpen(false);

    if (practiceId === 'practica_4') {
      const effluxEng = effluxEngineRef.current;
      if (!effluxEng) return;
      setEffluxReviewData({
        recordedRuns: { ...effluxEng.recordedRuns },
        auditEvents: [...effluxEng.auditEvents],
      });
      setPhase('review');
      return;
    }

    if (practiceId === 'practica_3') {
      const pitotEng = pitotEngineRef.current;
      if (!pitotEng) return;
      setPitotReviewData({
        recordedPoints: { ...pitotEng.recordedPoints },
        auditEvents: [...pitotEng.auditEvents],
        zeroChecked: pitotEng.zeroChecked,
      });
      setPhase('review');
      return;
    }

    if (practiceId === 'practica_2') {
      const pumpEng = pumpEngineRef.current;
      if (!pumpEng) return;
      setPumpReviewData({
        recordedRuns: { ...pumpEng.recordedRuns },
        auditEvents: [...pumpEng.auditEvents],
      });
      setPhase('review');
      return;
    }

    const eng = engineRef.current;
    if (!eng) return;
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
  }, [practiceId, activeRun, isActiveSceneZoomed, exitActiveZoom]);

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
        practiceId={practiceId}
        onPracticeChange={setPracticeId}
        config={config}
        onChange={setConfig}
        pumpConfig={pumpConfig}
        onPumpConfigChange={setPumpConfig}
        pitotConfig={pitotConfig}
        onPitotConfigChange={setPitotConfig}
        effluxConfig={effluxConfig}
        onEffluxConfigChange={setEffluxConfig}
        onEnterLab={enterLab}
      />
    );
  }

  if (phase === 'review' && practiceId === 'practica_4' && effluxEngineRef.current && effluxReviewData) {
    return (
      <EffluxReviewMode
        config={effluxEngineRef.current.config}
        notebook={effluxNotebook}
        recordedRuns={effluxReviewData.recordedRuns}
        auditEvents={effluxReviewData.auditEvents}
        onReturnToLab={() => {
          setPaused(false);
          setPhase('lab');
        }}
        onNewSession={() => setPhase('setup')}
      />
    );
  }

  if (phase === 'review' && practiceId === 'practica_3' && pitotEngineRef.current && pitotReviewData) {
    return (
      <PitotReviewMode
        config={pitotEngineRef.current.config}
        notebook={pitotNotebook}
        recordedPoints={pitotReviewData.recordedPoints}
        auditEvents={pitotReviewData.auditEvents}
        zeroChecked={pitotReviewData.zeroChecked}
        onReturnToLab={() => {
          setPaused(false);
          setPhase('lab');
        }}
        onNewSession={() => setPhase('setup')}
      />
    );
  }

  if (phase === 'review' && practiceId === 'practica_2' && pumpEngineRef.current && pumpReviewData) {
    return (
      <PumpReviewMode
        config={pumpEngineRef.current.config}
        notebook={pumpNotebook}
        recordedRuns={pumpReviewData.recordedRuns}
        auditEvents={pumpReviewData.auditEvents}
        onReturnToLab={() => {
          setPaused(false);
          setPhase('lab');
        }}
        onNewSession={() => setPhase('setup')}
      />
    );
  }

  if (phase === 'review' && practiceId === 'practica_1' && engineRef.current && reviewData) {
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
        className={`h-full w-full ${activeHoverPresent && !pointerLocked ? 'cursor-pointer' : 'cursor-default'}`}
      />

      {benchLoading && !webglError && (
        <div role="status" className="fixed inset-0 z-50 grid place-items-center bg-slate-950 text-sm text-slate-200">
          {isP4
            ? 'Cargando el banco de 3 tanques de escurrimiento…'
            : isP3
            ? 'Cargando el túnel de aire PVC y tubo de Pitot…'
            : isP2
            ? 'Cargando el banco de bombas centrífugas…'
            : 'Cargando el banco hidráulico…'}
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
        visible={!activeZoomPresent && !inspectedValve && !clipboardOpen && !paused}
        focused={activeHoverPresent}
        label={activeHoverLabel}
      />

      {/* Practice 1: Click-outside dark backdrop & dedicated 60% Left Valve Inspection 3D Viewport */}
      {!isP2 && !isP3 && !isP4 && inspectedValve && engineRef.current && audioRef.current && !paused && (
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
      {!isP2 && !isP3 && !isP4 && inspectedValve && !paused ? (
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
      ) : activeZoomPresent && !paused ? (
        <>
          <div className="pointer-events-none fixed top-2 left-0 z-20 flex w-[calc(100vw-min(540px,48vw)-16px)] justify-center px-3">
            <div className="max-w-full truncate rounded-full border border-slate-700/75 bg-slate-950/86 px-2.5 py-0.5 text-[10px] leading-tight text-slate-100 shadow-md">
              {activeZoomLabel} ·{' '}
              {isP3 && pitotZoomInfo?.kind === 'pitot_traverse'
                ? 'Rueda: mover sonda · Esc para volver'
                : 'Rueda: subir/bajar · Esc para volver'}
            </div>
          </div>

          <div
            className="pointer-events-none fixed bottom-2.5 left-0 z-20 flex w-[calc(100vw-min(540px,48vw)-16px)] justify-center px-3"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-0.5 rounded-full border border-slate-700/75 bg-slate-950/86 px-1.5 py-0.5 text-[11px] font-medium text-slate-200 shadow-md">
              {isP4 && effluxZoomInfo?.kind === 'tank_scale' && (
                <>
                  <button
                    type="button"
                    onClick={() => effluxSceneRef.current?.toggleFillValve()}
                    className="rounded-full px-2 py-0.5 hover:bg-slate-800 cursor-pointer"
                    title="Abrir o cerrar válvula de llenado (V_LLENADO)"
                  >
                    Llenado
                  </button>
                  <button
                    type="button"
                    onClick={() => effluxSceneRef.current?.toggleDrainValve()}
                    className="rounded-full px-2 py-0.5 hover:bg-slate-800 cursor-pointer"
                    title="Abrir o cerrar tapón/válvula de descarga"
                  >
                    Descarga
                  </button>
                  <span className="mx-0.5 h-3 w-px bg-slate-700" />
                </>
              )}
              {isP3 && pitotZoomInfo?.kind === 'pitot_traverse' && (
                <>
                  <button
                    type="button"
                    onClick={() => pitotSceneRef.current?.stepPitotRadius(-1)}
                    className="rounded-full px-2 py-0.5 hover:bg-slate-800 cursor-pointer"
                    title="Bajar sonda Pitot al siguiente radio"
                  >
                    ↓ Bajar sonda
                  </button>
                  <button
                    type="button"
                    onClick={() => pitotSceneRef.current?.stepPitotRadius(1)}
                    className="rounded-full px-2 py-0.5 hover:bg-slate-800 cursor-pointer"
                    title="Subir sonda Pitot al siguiente radio"
                  >
                    ↑ Subir sonda
                  </button>
                  <span className="mx-0.5 h-3 w-px bg-slate-700" />
                </>
              )}
              {(isP2 || isP3 || isP4 || (zoomInfo && zoomInfo.kind !== 'venturi_hg' && zoomInfo.kind !== 'piezo')) && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      isP4
                        ? effluxSceneRef.current?.adjustZoomDistance(0.11)
                        : isP3
                        ? pitotSceneRef.current?.adjustZoomDistance(0.11)
                        : isP2
                        ? pumpSceneRef.current?.adjustZoomDistance(0.11)
                        : sceneRef.current?.adjustZoomDistance(0.11)
                    }
                    className="rounded-full px-2 py-0.5 hover:bg-slate-800 cursor-pointer"
                    title="Alejar vista"
                  >
                    − Alejar
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      isP4
                        ? effluxSceneRef.current?.adjustZoomDistance(-0.11)
                        : isP3
                        ? pitotSceneRef.current?.adjustZoomDistance(-0.11)
                        : isP2
                        ? pumpSceneRef.current?.adjustZoomDistance(-0.11)
                        : sceneRef.current?.adjustZoomDistance(-0.11)
                    }
                    className="rounded-full px-2 py-0.5 hover:bg-slate-800 cursor-pointer"
                    title="Acercar vista"
                  >
                    + Acercar
                  </button>
                  <span className="mx-0.5 h-3 w-px bg-slate-700" />
                  <button
                    type="button"
                    onClick={() =>
                      isP4
                        ? effluxSceneRef.current?.setZoomPreset('full')
                        : isP3
                        ? pitotSceneRef.current?.setZoomPreset('full')
                        : isP2
                        ? pumpSceneRef.current?.setZoomPreset('full')
                        : sceneRef.current?.setZoomPreset('full')
                    }
                    className="rounded-full px-2 py-0.5 hover:bg-slate-800 cursor-pointer"
                    title="Encuadrar instrumento completo"
                  >
                    Ver completo
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      isP4
                        ? effluxSceneRef.current?.setZoomPreset('detail')
                        : isP3
                        ? pitotSceneRef.current?.setZoomPreset('detail')
                        : isP2
                        ? pumpSceneRef.current?.setZoomPreset('detail')
                        : sceneRef.current?.setZoomPreset('detail')
                    }
                    className="rounded-full px-2 py-0.5 hover:bg-slate-800 cursor-pointer"
                    title="Acercar para lectura fina"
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
        visible={activeZoomPresent && !inspectedValve && !paused}
        active={loupeActive}
        magnification={loupeMag}
        sceneRef={loupeHostRef}
        onActivate={() => setLoupeActive(true)}
        onStow={() => setLoupeActive(false)}
        onCycleMag={cycleLoupeMag}
      />

      {/* Subtle one-line key reference at bottom center when walking freely (zero telemetry/numbers) */}
      {!activeZoomPresent && !inspectedValve && !clipboardOpen && !paused && !stopwatch.visible && (
        <div className="pointer-events-none fixed bottom-3 left-1/2 z-10 -translate-x-1/2 rounded bg-slate-950/70 px-3.5 py-1 text-[11px] text-slate-200 whitespace-nowrap">
          WASD caminar · Ratón para mirar · Tab tablilla · T/Espacio cronómetro · {pointerLocked ? 'Esc soltar ratón' : 'Esc pausa'}
          {!pointerLocked && (
            <button
              type="button"
              className="pointer-events-auto ml-2 rounded bg-slate-700 px-2 py-0.5 font-medium text-white hover:bg-slate-600"
              onClick={(e) => {
                e.currentTarget.blur();
                captureActiveMouse();
              }}
            >
              Capturar ratón
            </button>
          )}
        </div>
      )}

      {/* Collapsible Handheld Stopwatch (stays accessible during P4 tank scale zoom so user can mark 5 cm crossings!) */}
      <StopwatchWidget
        stopwatch={stopwatch}
        timeScale={timeScale}
        hiddenByZoom={isP4 ? false : activeZoomPresent || inspectedValve !== null}
        lapLabels={
          isP4
            ? ['30→25', '25→20', '20→15', '15→10', '10→05', '05→00']
            : isP3
            ? ['S1', 'S2', 'S3']
            : isP2
            ? ['t1 (V)', 't2 (V)', 't3 (V)']
            : undefined
        }
        showCumulative={isP4}
        onStartOrLap={handleStopwatchStartOrLap}
        onReset={handleStopwatchReset}
        onTimeScaleChange={handleTimeScaleChange}
        onToggleVisible={() => setStopwatch((prev) => ({ ...prev, visible: !prev.visible }))}
      />

      {/* Physical Handheld Clipboard (Practice 1..4) */}
      {isP4 ? (
        <EffluxClipboardOverlay
          open={clipboardOpen}
          zoomInfo={effluxZoomInfo}
          config={effluxEngineRef.current?.config ?? effluxConfig}
          notebook={effluxNotebook}
          activeTankId={activeEffluxTankId}
          activeTubeId={activeEffluxTubeId}
          onActiveTankChange={setActiveEffluxTankId}
          onActiveTubeChange={setActiveEffluxTubeId}
          onUpdateTemp={handleUpdateEffluxTemp}
          onUpdateRowField={handleUpdateEffluxRowField}
          onToggleStep={handleToggleEffluxStep}
          onClose={() => {
            setLoupeActive(false);
            if (effluxSceneRef.current?.isZoomed()) {
              effluxSceneRef.current.exitZoom();
            }
            setClipboardOpen(false);
          }}
          onFinishAndReview={handleFinishAndReview}
        />
      ) : isP3 ? (
        <PitotClipboardOverlay
          open={clipboardOpen}
          zoomInfo={pitotZoomInfo}
          config={pitotEngineRef.current?.config ?? pitotConfig}
          notebook={pitotNotebook}
          activeFreqHz={activePitotFreqHz}
          onActiveFreqChange={setActivePitotFreqHz}
          onUpdateHeader={handleUpdatePitotHeader}
          onUpdateRowField={handleUpdatePitotRowField}
          onToggleStep={handleTogglePitotStep}
          onClose={() => {
            setLoupeActive(false);
            if (pitotSceneRef.current?.isZoomed()) {
              pitotSceneRef.current.exitZoom();
            }
            setClipboardOpen(false);
          }}
          onFinishAndReview={handleFinishAndReview}
        />
      ) : isP2 ? (
        <PumpClipboardOverlay
          open={clipboardOpen}
          zoomInfo={pumpZoomInfo}
          config={pumpEngineRef.current?.config ?? pumpConfig}
          notebook={pumpNotebook}
          activeRowId={activePumpRowId}
          onActiveRowChange={setActivePumpRowId}
          onUpdateHeader={handleUpdatePumpHeader}
          onUpdateRowField={handleUpdatePumpRowField}
          onAddRunRow={handleAddPumpRow}
          onToggleStep={handleTogglePumpStep}
          onClose={() => {
            setLoupeActive(false);
            if (pumpSceneRef.current?.isZoomed()) {
              pumpSceneRef.current.exitZoom();
            }
            setClipboardOpen(false);
          }}
          onFinishAndReview={handleFinishAndReview}
        />
      ) : (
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
      )}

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
