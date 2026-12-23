import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { ValveInspectionInfo } from '../scene/LabScene';
import { bindValvePose } from '../scene/benchValves';
import { lightLab } from '../scene/labLighting';
import { LabAudioEngine } from '../sim/audio';
import { HydraulicEngine } from '../sim/engine';
import { ArrowLeft, Lock, RotateCw } from 'lucide-react';

interface ValveInspectionViewProps {
  valve: ValveInspectionInfo;
  engine: HydraulicEngine;
  audio: LabAudioEngine;
  onExit: () => void;
}

type MotionCueKind = 'opening' | 'closing' | 'limit_open' | 'limit_closed';

interface MotionCueState {
  kind: MotionCueKind;
  visible: boolean;
}

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}


export const ValveInspectionView: React.FC<ValveInspectionViewProps> = ({
  valve,
  engine,
  audio,
  onExit,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const roomCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [drainOpenUi, setDrainOpenUi] = useState<boolean>(engine.drainValveOpen);
  const [motionCue, setMotionCue] = useState<MotionCueState>({ kind: 'opening', visible: false });
  const cueTimerRef = useRef<number | null>(null);

  const engineRef = useRef(engine);
  const audioRef = useRef(audio);
  engineRef.current = engine;
  audioRef.current = audio;

  const triggerMotionCue = (kind: MotionCueKind, holdMs: number) => {
    setMotionCue({ kind, visible: true });
    if (cueTimerRef.current !== null) {
      window.clearTimeout(cueTimerRef.current);
    }
    cueTimerRef.current = window.setTimeout(() => {
      setMotionCue((prev) => ({ ...prev, visible: false }));
      cueTimerRef.current = null;
    }, holdMs);
  };

  useEffect(() => {
    setDrainOpenUi(engine.drainValveOpen);
    setMotionCue({ kind: 'opening', visible: false });
    return () => {
      if (cueTimerRef.current !== null) {
        window.clearTimeout(cueTimerRef.current);
      }
    };
  }, [valve.kind, engine]);

  useEffect(() => {
    const container = mountRef.current;
    const roomCanvas = roomCanvasRef.current;
    const roomContext = roomCanvas?.getContext('2d');
    if (!container || !roomCanvas || !roomContext) return;

    const isSoftwareGl = detectSoftwareGl();
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const roomScene = new THREE.Scene();
    roomScene.background = new THREE.Color(0xb8bcb8);
    const room = valve.room.clone(true);
    roomScene.add(room);
    const envRT = lightLab(renderer, scene, valve.panorama, valve.lightingMode);
    // Render targets belong to one WebGL context, even when the models are shared.
    const localMaterials: THREE.MeshStandardMaterial[] = [];
    const useLocalEnvironment = (mesh: THREE.Object3D) => {
      if (mesh instanceof THREE.Mesh && mesh.material instanceof THREE.MeshStandardMaterial &&
          mesh.material.envMap) {
        const local = mesh.material.clone();
        local.onBeforeCompile = mesh.material.onBeforeCompile;
        local.customProgramCacheKey = mesh.material.customProgramCacheKey;
        local.envMap = envRT.texture;
        mesh.material = local;
        localMaterials.push(local);
      }
    };
    room.traverse(useLocalEnvironment);
    roomScene.environment = envRT.texture;
    roomScene.environmentIntensity = scene.environmentIntensity;

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.025, 45);

    const bench = valve.bench.clone(true);
    bench.traverse(useLocalEnvironment);
    // The bench lives inside the scaled equipment assembly in the lab scene.
    if (valve.bench.parent) {
      valve.bench.parent.updateWorldMatrix(true, false);
      bench.applyMatrix4(valve.bench.parent.matrixWorld);
    }
    const model = valve.model.clone(true);
    bench.getObjectByName(model.name)?.removeFromParent();
    scene.add(bench, model);
    const pose = bindValvePose(model);
    const sphere = new THREE.Box3().setFromObject(model).getBoundingSphere(new THREE.Sphere());
    let cameraDirty = true;
    const positionCamera = (yaw: number, pitch: number) => {
      camera.fov = 36;
      camera.updateProjectionMatrix();
      const target = sphere.center;
      const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
      const halfHorizontalFov = Math.atan(Math.tan(halfFov) * camera.aspect);
      const distance = sphere.radius * 1.24 / Math.sin(Math.min(halfFov, halfHorizontalFov));
      camera.position.set(
        target.x + Math.sin(yaw) * Math.cos(pitch) * distance,
        target.y + Math.sin(pitch) * distance,
        target.z + Math.cos(yaw) * Math.cos(pitch) * distance,
      );
      camera.lookAt(target);
      camera.updateMatrixWorld();
    };
    const wheelOnScreen = new THREE.Vector3();

    // =========================================================================
    // INTERACTION: NATURAL CCW = OPEN POLARITY + HARD-STOP BOUNCE + AUDIO
    // =========================================================================
    let isPointerDown = false;
    let lastX = 0;
    let lastY = 0;
    let dragAccum = 0;
    let drainDidDragToggle = false;

    // Subtle damped elastic micro-bounce on hard stop impact
    let bounceOffset = 0;
    let bounceVel = 0;
    let lastLimitKickMs = 0;

    // Gentle inspect-only orbit angles for fixed-open P1–P2 gate valve
    let inspectYaw = valve.kind === 'feed_valve' ? -0.24 : 0.28;
    let inspectPitch = valve.kind === 'feed_valve' ? 0.18 : 0.38;

    const getValveOpenness = (): number => {
      if (valve.kind === 'discharge_valve') return engineRef.current.dischargeValve;
      if (valve.kind === 'feed_valve') return engineRef.current.feedValve;
      if (valve.kind === 'gate_valve') return 1.0;
      return engineRef.current.drainValveOpen ? 1.0 : 0.0;
    };

    const kickHardStop = (limit: 'open' | 'closed') => {
      const now = performance.now();
      if (now - lastLimitKickMs > 200) {
        lastLimitKickMs = now;
        // Micro-rebound opposite to attempted turn direction
        bounceVel = limit === 'open' ? -2.9 : 2.9;
        audioRef.current.playValveStopClack(limit);
      }
      triggerMotionCue(limit === 'open' ? 'limit_open' : 'limit_closed', 1150);
    };

    const adjustOperableValve = (delta: number) => {
      if (Math.abs(delta) < 1e-5) return;
      const dir: 'open' | 'close' = delta > 0 ? 'open' : 'close';

      if (valve.kind === 'discharge_valve') {
        const prev = engineRef.current.dischargeValve;
        const next = THREE.MathUtils.clamp(prev + delta, 0, 1);
        if (Math.abs(next - prev) > 1e-4) {
          engineRef.current.setDischargeValve(next);
          audioRef.current.playValveTurn(dir, next);
          if (next <= 1e-4 && prev > 1e-4) {
            kickHardStop('closed');
          } else if (next >= 1 - 1e-4 && prev < 1 - 1e-4) {
            kickHardStop('open');
          } else {
            triggerMotionCue(dir === 'open' ? 'opening' : 'closing', 460);
          }
        } else if (prev <= 1e-4 && delta < 0) {
          kickHardStop('closed');
        } else if (prev >= 1 - 1e-4 && delta > 0) {
          kickHardStop('open');
        }
      } else if (valve.kind === 'feed_valve') {
        const prev = engineRef.current.feedValve;
        const next = THREE.MathUtils.clamp(prev + delta, 0, 1);
        if (Math.abs(next - prev) > 1e-4) {
          engineRef.current.setFeedValve(next);
          audioRef.current.playValveTurn(dir, next);
          if (next <= 1e-4 && prev > 1e-4) {
            kickHardStop('closed');
          } else if (next >= 1 - 1e-4 && prev < 1 - 1e-4) {
            kickHardStop('open');
          } else {
            triggerMotionCue(dir === 'open' ? 'opening' : 'closing', 460);
          }
        } else if (prev <= 1e-4 && delta < 0) {
          kickHardStop('closed');
        } else if (prev >= 1 - 1e-4 && delta > 0) {
          kickHardStop('open');
        }
      }
    };

    const toggleDrain = (forceOpen?: boolean) => {
      if (forceOpen !== undefined && engineRef.current.drainValveOpen === forceOpen) {
        kickHardStop(forceOpen ? 'open' : 'closed');
        return;
      }
      const nowOpen = engineRef.current.toggleDrainValve();
      audioRef.current.playDrainToggle(nowOpen);
      audioRef.current.playValveStopClack(nowOpen ? 'open' : 'closed');
      bounceVel = nowOpen ? 2.4 : -2.4;
      setDrainOpenUi(nowOpen);
      triggerMotionCue(nowOpen ? 'limit_open' : 'limit_closed', 1050);
    };

    const dom = renderer.domElement;

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      audioRef.current.unlock();
      isPointerDown = true;
      lastX = e.clientX;
      lastY = e.clientY;
      dragAccum = 0;
      drainDidDragToggle = false;
      dom.setPointerCapture?.(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!isPointerDown) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      dragAccum += Math.hypot(dx, dy);

      if (valve.kind === 'gate_valve') {
        inspectYaw = THREE.MathUtils.clamp(inspectYaw - dx * 0.0085, -1.05, 1.05);
        inspectPitch = THREE.MathUtils.clamp(inspectPitch + dy * 0.0075, 0.08, 1.10);
        cameraDirty = true;
        return;
      }

      if (valve.kind === 'drain_valve') {
        if (!drainDidDragToggle && dragAccum >= 14) {
          drainDidDragToggle = true;
          // Drag left (CCW toward aligned pipe) -> Open (A); drag right (CW 90°) -> Close (C)
          toggleDrain(dx < 0);
        }
        return;
      }

      // Natural circular counterclockwise (↺) drag around handwheel center = OPEN (+delta)
      // Fallback near center: drag left / up follows top ↺ arrow = OPEN (+delta)
      const rect = dom.getBoundingClientRect();
      pose.wheel.getWorldPosition(wheelOnScreen).project(camera);
      const wheelCenterX = rect.left + rect.width * (0.5 + wheelOnScreen.x / 2);
      const wheelCenterY = rect.top + rect.height * (0.5 - wheelOnScreen.y / 2);
      const rx = e.clientX - wheelCenterX;
      const ry = e.clientY - wheelCenterY;
      const rSq = rx * rx + ry * ry;

      const fineMult = e.shiftKey ? 0.34 : 1.0;
      let delta: number;
      if (rSq > 34 * 34) {
        // Screen-space CCW angular step: (ry*dx - rx*dy) / r² > 0 when moving counterclockwise (↺)
        const dThetaCcw = (ry * dx - rx * dy) / Math.max(rSq, 52 * 52);
        // 3 full handwheel revolutions (6π rad) span 0..1 openness
        delta = (dThetaCcw / (Math.PI * 3.8)) * fineMult;
      } else {
        delta = (-dx - dy * 0.55) * 0.0019 * fineMult;
      }
      adjustOperableValve(delta);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!isPointerDown) return;
      isPointerDown = false;
      try {
        dom.releasePointerCapture?.(e.pointerId);
      } catch {
        // Ignore if capture already released
      }

      if (valve.kind === 'drain_valve' && !drainDidDragToggle && dragAccum < 8) {
        toggleDrain();
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      audioRef.current.unlock();

      if (valve.kind === 'gate_valve') return;

      if (valve.kind === 'drain_valve') {
        // Wheel up (e.deltaY < 0) -> Open (A); Wheel down -> Close (C)
        toggleDrain(e.deltaY < 0);
        return;
      }

      // Natural mechanical polarity: Wheel UP (deltaY < 0) = CCW ↺ = OPEN (+delta, stem extends)
      const step = e.shiftKey ? 0.005 : 0.022;
      adjustOperableValve(-Math.sign(e.deltaY) * step);
    };

    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('wheel', onWheel, { passive: false });

    const onResize = () => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      renderer.setSize(w, h);
      roomCanvas.width = Math.max(1, Math.round(w / 2));
      roomCanvas.height = Math.max(1, Math.round(h / 2));
      cameraDirty = true;
    };
    const resizeObs = new ResizeObserver(onResize);
    resizeObs.observe(container);
    onResize();

    // =========================================================================
    // SMOOTH ANIMATION LOOP WITH DAMPED HARD-STOP MICRO-BOUNCE
    // =========================================================================
    let frameId = 0;
    let destroyed = false;
    let lastTime = performance.now();
    let visualVal = getValveOpenness();

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (destroyed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = (now?: number) => {
      if (destroyed) return;
      const tNow = now ?? performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (tNow - lastTime) / 1000));
      lastTime = tNow;

      const targetVal = getValveOpenness();
      visualVal = THREE.MathUtils.damp(visualVal, targetVal, 15, dt);

      // Integrate damped elastic micro-bounce spring for physical hard-stop feedback
      if (Math.abs(bounceOffset) > 1e-4 || Math.abs(bounceVel) > 1e-4) {
        const accel = -220 * bounceOffset - 19 * bounceVel;
        bounceVel += accel * dt;
        bounceOffset += bounceVel * dt;
        bounceOffset = THREE.MathUtils.clamp(bounceOffset, -0.14, 0.14);
      } else {
        bounceOffset = 0;
        bounceVel = 0;
      }


      pose.setOpening(visualVal, bounceOffset);
      if (cameraDirty) {
        positionCamera(inspectYaw, inspectPitch);
        // Reuse the same view for both layers so the room and pipes stay aligned as the camera moves.
        renderer.render(roomScene, camera);
        roomContext.drawImage(dom, 0, 0, roomCanvas.width, roomCanvas.height);
        cameraDirty = false;
      }
      renderer.render(scene, camera);


      if (isSoftwareGl) {
        afterDraw(() => tick());
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    tick(performance.now());

    return () => {
      destroyed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObs.disconnect();
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('wheel', onWheel);
      localMaterials.forEach(material => material.dispose());
      envRT.dispose();
      renderer.dispose();
      if (dom.parentNode === container) {
        container.removeChild(dom);
      }
    };
  }, [valve]);

  const isGateReadOnly = valve.kind === 'gate_valve';
  const isDrain = valve.kind === 'drain_valve';

  const cueIsOpenDir = motionCue.kind === 'opening' || motionCue.kind === 'limit_open';
  const cueText =
    motionCue.kind === 'opening'
      ? 'Abriendo'
      : motionCue.kind === 'closing'
      ? 'Cerrando'
      : motionCue.kind === 'limit_open'
      ? 'Tope: completamente abierta'
      : 'Tope: completamente cerrada';

  return (
    <div
      className="fixed top-3 bottom-3 left-3 z-20 flex w-[calc(60vw-18px)] flex-col overflow-hidden rounded-xl border border-slate-700/90 bg-[#1d2328] shadow-2xl"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Clean Top Strip (Valve identity only — ZERO numbers or percentages) */}
      <div className="flex items-center justify-between gap-3 border-b border-slate-700/80 bg-[#161b20] px-4 py-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`h-2.5 w-2.5 shrink-0 rounded-full ${
              valve.kind === 'feed_valve'
                ? 'bg-sky-500'
                : valve.kind === 'gate_valve'
                ? 'bg-amber-400'
                : 'bg-rose-500'
            }`}
          />
          <span className="truncate font-display text-sm font-bold text-slate-100">
            {valve.label}
          </span>
          {isGateReadOnly && (
            <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-950/60 px-2 py-0.5 text-[11px] font-medium text-amber-200 whitespace-nowrap">
              <Lock className="h-3 w-3" />
              Fija abierta · solo inspección
            </span>
          )}
          {isDrain && (
            <span className="rounded border border-slate-600 bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-200 whitespace-nowrap">
              {drainOpenUi ? 'Abierta' : 'Cerrada'}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 rounded border border-slate-600 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700 hover:text-white whitespace-nowrap cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver
          </button>
        </div>
      </div>

      {/* Dedicated Isolated 3D Close-Up Canvas + Subtle Motion-Only Direction Arc */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <canvas ref={roomCanvasRef} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full scale-105 blur-[8px] brightness-90" />
        <div
          ref={mountRef}
          className="relative h-full w-full cursor-grab active:cursor-grabbing"
        />

        {/* Subtle Diegetic Motion-Only Direction Arc & Limit Cue (fades out automatically, ZERO numbers) */}
        {!isGateReadOnly && (
          <div
            className={`pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 transition-opacity duration-300 ${
              motionCue.visible ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <div
              className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold shadow-lg ${
                cueIsOpenDir
                  ? 'border-sky-400/50 bg-[#102432]/90 text-sky-100'
                  : 'border-amber-400/55 bg-[#2d1e0c]/90 text-amber-100'
              }`}
            >
              {/* Curved translucent direction arrow arc */}
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                className="shrink-0"
                aria-hidden="true"
              >
                {cueIsOpenDir ? (
                  <>
                    <path
                      d="M18.5 13A6.5 6.5 0 1 1 12 5.5c2.2 0 4.1 1.1 5.3 2.7"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                    />
                    <path
                      d="M7.5 6.2L11.6 5.4L9.8 9.2"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      transform="rotate(-55 12 12)"
                    />
                  </>
                ) : (
                  <>
                    <path
                      d="M5.5 13A6.5 6.5 0 1 0 12 5.5c-2.2 0-4.1 1.1-5.3 2.7"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                    />
                    <path
                      d="M16.5 6.2L12.4 5.4L14.2 9.2"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      transform="rotate(55 12 12)"
                    />
                  </>
                )}
              </svg>
              <span className="whitespace-nowrap">{cueText}</span>
            </div>
          </div>
        )}
      </div>

      {/* Minimal Diegetic Operation Footer (purely qualitative cues, zero digital readings) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-700/80 bg-[#161b20] px-4 py-2 text-[11px] text-slate-300">
        {isGateReadOnly ? (
          <span className="inline-flex items-center gap-1.5">
            <RotateCw className="h-3.5 w-3.5 text-slate-400" />
            Arrastra para rotar el ángulo de inspección · No altera el caudal del banco
          </span>
        ) : isDrain ? (
          <div className="flex w-full items-center justify-between gap-3">
            <span>Clic, arrastre o rueda (arriba = abrir / abajo = cerrar) entre topes de 90°</span>
            <button
              type="button"
              onClick={() => {
                audio.unlock();
                const nowOpen = engine.toggleDrainValve();
                audio.playDrainToggle(nowOpen);
                audio.playValveStopClack(nowOpen ? 'open' : 'closed');
                setDrainOpenUi(nowOpen);
                triggerMotionCue(nowOpen ? 'limit_open' : 'limit_closed', 1050);
              }}
              className="rounded border border-slate-500 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-100 hover:bg-slate-700 whitespace-nowrap cursor-pointer"
            >
              {drainOpenUi ? 'Cerrar llave (aforar)' : 'Abrir llave (vaciar)'}
            </button>
          </div>
        ) : (
          <span>
            Rueda arriba / giro antihorario (↺) abre y eleva el vástago · Rueda abajo / horario (↻) cierra (Shift = fino)
          </span>
        )}
      </div>
    </div>
  );
};
