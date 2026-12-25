// First-person 3D Laboratory Scene Controller for Practice 2 (Centrifugal Pumps in Series & Parallel)
// Shares entorno_lab_iqo071.glb, afternoon HDR/lightmaps, RenderClock, WASD + PointerLock/drag fallback,
// low-parallax zoom, and optical magnifier loupe compatibility.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { LabAudioEngine } from '../sim/audio';
import { PumpSimConfig, PumpValveId } from '../sim/pumps/config';
import { PumpHydraulicEngine } from '../sim/pumps/engine';
import {
  buildPumpBench,
  PumpBenchBuildResult,
  PumpInteractable,
  PumpInteractableKind,
} from './buildPumpBench';
import { disposeBench } from './buildRig';
import {
  applyRoomOnlyMaps,
  EQUIPMENT_VISUAL_SCALE,
  LAB_BOUNDS,
  LAB_ENVIRONMENT_FILE,
  lightLab,
  loadRoomOnlyMaps,
} from './labLighting';
import { RenderClock } from './RenderClock';

export const PUMP_INTERACT_DISTANCE = 3.4;
const LOOK_DRAG_THRESHOLD_PX = 6;
const MAX_LOOK_PITCH = Math.PI * 0.42;
const LOCK_LOOK_SENSITIVITY = 0.0015;
const MAX_LOCK_TURN_PER_SEC = 2.6;

export interface PumpHoverInfo {
  id: string;
  kind: PumpInteractableKind;
  label: string;
  hint: string;
  screenX: number;
  screenY: number;
  pointerLocked: boolean;
}

export interface PumpZoomInfo {
  id: string;
  kind: PumpInteractableKind;
  label: string;
}

export interface PumpSceneCallbacks {
  onHoverChange: (hover: PumpHoverInfo | null) => void;
  onZoomChange: (zoom: PumpZoomInfo | null) => void;
  onPointerLockChange: (locked: boolean) => void;
  onLoupeMagStep?: (dir: 1 | -1) => void;
  onWebGLError?: (msg: string) => void;
  onReady?: () => void;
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

export class PumpLabSceneController {
  private container: HTMLElement;
  private engine: PumpHydraulicEngine;
  private audio: LabAudioEngine;
  private callbacks: PumpSceneCallbacks;

  private isSoftwareGl = false;
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private bench!: PumpBenchBuildResult;
  private room: THREE.Group | null = null;
  private panorama: THREE.DataTexture | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;

  private readonly renderClock = new RenderClock();
  private frameId = 0;
  private destroyed = false;
  private paused = false;
  private clipboardOpen = false;
  private lastTimestamp = 0;
  private elapsedSec = 0;

  private readonly eyeHeight = 1.65;
  private playerPos = new THREE.Vector3(4.2, 1.65, 4.15);
  private yaw = 0;
  private pitch = -0.14;
  private keys: Record<string, boolean> = {};

  private pointerLocked = false;
  private readonly lockedLookDelta = new THREE.Vector2();
  private draggingLook = false;
  private dragPointerId: number | null = null;
  private draggingValve: PumpInteractable | null = null;
  private valveDidDrag = false;
  private lastPointerPos = new THREE.Vector2();
  private pointerMovedDist = 0;
  private pointerNdc = new THREE.Vector2(0, 0);
  private pointerScreen = new THREE.Vector2(0, 0);
  private lastRaycastMs = 0;

  private interactableById = new Map<string, PumpInteractable>();
  private hovered: PumpInteractable | null = null;
  private highlightedMeshes = new Map<THREE.Mesh, THREE.Color>();

  private activeZoom: PumpInteractable | null = null;
  private returningFromZoom = false;
  private zoomPanY = 0;
  private zoomDistCurrent = 0.36;
  private currentFov = 58;

  // Optical magnifier compatibility (real second-pass OrthographicCamera lens)
  private loupeActive = false;
  private loupeScreenX = 0;
  private loupeScreenY = 0;
  private loupeMag = 2.5;
  private loupeDiameterPx = 220;
  private loupeCamera = new THREE.OrthographicCamera(-0.05, 0.05, 0.05, -0.05, 0.01, 4);
  private loupeRenderTarget: THREE.WebGLRenderTarget | null = null;
  private loupeCompositeScene = new THREE.Scene();
  private loupeCompositeCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private loupeCompositeGeo: THREE.CircleGeometry | null = null;
  private loupeCompositeMat: THREE.MeshBasicMaterial | null = null;

  // Reusable scratch objects (zero GC in render loop)
  private readonly raycaster = new THREE.Raycaster();
  private readonly tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpMove = new THREE.Vector3();
  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpMat4 = new THREE.Matrix4();
  private readonly tmpPlane = new THREE.Plane();
  private readonly tmpHit = new THREE.Vector3();
  private readonly tmpNdc = new THREE.Vector2();

  private readonly roomBounds = {
    minX: LAB_BOUNDS.minX + 0.4,
    maxX: LAB_BOUNDS.maxX - 0.4,
    minZ: LAB_BOUNDS.minZ + 0.4,
    maxZ: LAB_BOUNDS.maxZ - 0.4,
  };

  constructor(
    container: HTMLElement,
    config: PumpSimConfig,
    engine: PumpHydraulicEngine,
    audio: LabAudioEngine,
    callbacks: PumpSceneCallbacks,
  ) {
    this.container = container;
    this.engine = engine;
    this.audio = audio;
    this.callbacks = callbacks;
    void this.load(config);
  }

  private async load(config: PumpSimConfig): Promise<void> {
    const root = import.meta.env.BASE_URL;
    const loader = new GLTFLoader();
    const [roomRes, hdrRes, mapsRes] = await Promise.allSettled([
      loader.loadAsync(root + 'entorno_lab_iqo071.glb'),
      new HDRLoader().loadAsync(root + LAB_ENVIRONMENT_FILE),
      loadRoomOnlyMaps(root),
    ]);

    if (
      this.destroyed ||
      roomRes.status === 'rejected' ||
      hdrRes.status === 'rejected' ||
      mapsRes.status === 'rejected'
    ) {
      if (mapsRes.status === 'fulfilled') Object.values(mapsRes.value).forEach((t) => t.dispose());
      if (roomRes.status === 'fulfilled') disposeBench(roomRes.value.scene);
      if (hdrRes.status === 'fulfilled') hdrRes.value.dispose();
      if (!this.destroyed) {
        this.callbacks.onWebGLError?.('No se pudo cargar la sala compartida o la iluminación de Práctica 2.');
      }
      return;
    }

    this.room = roomRes.value.scene;
    this.panorama = hdrRes.value;

    try {
      this.isSoftwareGl = detectSoftwareGl();
      this.initThree(config, this.room, this.panorama, mapsRes.value);
      if (!this.isSoftwareGl) {
        await this.renderer.compileAsync(this.scene, this.camera);
        if (this.destroyed) return;
      }
      this.bindEvents();
      this.onResize();
      this.lastTimestamp = performance.now();
      this.tick(this.lastTimestamp);
      this.callbacks.onReady?.();
    } catch (err) {
      this.dispose();
      this.callbacks.onWebGLError?.(
        err instanceof Error ? err.message : 'No se pudo inicializar WebGL en Práctica 2.',
      );
    }
  }

  private initThree(
    config: PumpSimConfig,
    room: THREE.Group,
    panorama: THREE.DataTexture,
    maps: Awaited<ReturnType<typeof loadRoomOnlyMaps>>,
  ): void {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    this.container.appendChild(renderer.domElement);
    this.renderer = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xb8bcb8);
    scene.fog = new THREE.FogExp2(0xb8bcb8, 0.014);
    this.scene = scene;

    this.envRT = lightLab(renderer, scene, panorama);

    // Subtle key + hemisphere lighting so the procedural PBR pump bench matches the warm afternoon lab room
    const hemi = new THREE.HemisphereLight(0xf6f1e6, 0x626b70, 0.95);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.35);
    keyLight.position.set(2.5, 4.4, 5.2);
    scene.add(keyLight);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    room.scale.setScalar(EQUIPMENT_VISUAL_SCALE);
    applyRoomOnlyMaps(room, maps, this.envRT.texture, maxAniso);
    scene.add(room);
    room.updateMatrixWorld(true);

    this.bench = buildPumpBench(scene, room, config, maxAniso);
    this.interactableById.clear();
    for (const item of this.bench.interactables) {
      this.interactableById.set(item.id, item);
    }

    this.playerPos.copy(this.bench.playerSpawn);
    this.yaw = 0;
    this.pitch = -0.15;

    const camera = new THREE.PerspectiveCamera(58, width / height, 0.04, 45);
    camera.position.copy(this.playerPos);
    this.tmpEuler.set(this.pitch, this.yaw, 0, 'YXZ');
    camera.quaternion.setFromEuler(this.tmpEuler);
    this.camera = camera;

    this.bench.updateFromSnapshot(this.engine.getSnapshot(), 0.016, 0);

    // Prepare circular composite mesh for real second-pass optical loupe
    this.loupeCompositeGeo = new THREE.CircleGeometry(1, 72);
    this.loupeCompositeMat = new THREE.MeshBasicMaterial({
      depthTest: false,
      depthWrite: false,
      toneMapped: true,
    });
    const loupeMesh = new THREE.Mesh(this.loupeCompositeGeo, this.loupeCompositeMat);
    loupeMesh.frustumCulled = false;
    this.loupeCompositeScene.add(loupeMesh);
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.keys = {};
      this.draggingLook = false;
      this.draggingValve = null;
      if (document.pointerLockElement === this.renderer?.domElement) {
        document.exitPointerLock?.();
      }
    }
  }

  public setClipboardOpen(open: boolean): void {
    this.clipboardOpen = open;
    if (open) {
      this.keys = {};
      if (document.pointerLockElement === this.renderer?.domElement) {
        document.exitPointerLock?.();
      }
    }
  }

  public isZoomed(): boolean {
    return this.activeZoom !== null;
  }

  public exitZoom(): void {
    if (!this.activeZoom) return;
    this.activeZoom = null;
    this.returningFromZoom = true;
    this.zoomPanY = 0;
    this.callbacks.onZoomChange(null);
  }

  public adjustZoomDistance(delta: number): void {
    if (!this.activeZoom) return;
    const minD = this.activeZoom.zoomMinDist ?? 0.2;
    const maxD = this.activeZoom.zoomMaxDist ?? 0.85;
    this.zoomDistCurrent = Math.max(minD, Math.min(maxD, this.zoomDistCurrent + delta));
  }

  public setZoomPreset(preset: 'full' | 'detail'): void {
    if (!this.activeZoom) return;
    if (preset === 'full') {
      this.zoomDistCurrent = this.activeZoom.zoomFullDist ?? 0.68;
      this.zoomPanY = 0;
    } else {
      this.zoomDistCurrent = this.activeZoom.zoomDist ?? 0.34;
    }
  }

  public captureMouse(): void {
    if (!this.renderer || this.activeZoom || this.clipboardOpen || this.paused) return;
    try {
      this.renderer.domElement.requestPointerLock?.();
    } catch {
      // Fallback drag-look works automatically
    }
  }

  public releaseMouse(): boolean {
    if (document.pointerLockElement === this.renderer?.domElement) {
      document.exitPointerLock?.();
      return true;
    }
    return false;
  }

  public setLoupeState(
    active: boolean,
    screenX: number,
    screenY: number,
    magnification: number,
    diameterPx: number,
  ): void {
    this.loupeActive = active;
    this.loupeScreenX = screenX;
    this.loupeScreenY = screenY;
    this.loupeMag = magnification;
    this.loupeDiameterPx = diameterPx;
  }

  public setLoupeDragging(_dragging: boolean): void {
    // Kept for LoupeSceneHost parity with LabSceneController
  }

  private renderLoupePass(): void {
    if (!this.loupeActive || !this.activeZoom?.zoomTarget || !this.activeZoom.zoomNormal || !this.loupeCompositeMat) {
      return;
    }
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    this.tmpNdc.set(
      ((this.loupeScreenX - rect.left) / rect.width) * 2 - 1,
      -((this.loupeScreenY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.tmpNdc, this.camera);
    this.tmpPlane.setFromNormalAndCoplanarPoint(this.activeZoom.zoomNormal, this.activeZoom.zoomTarget);
    if (!this.raycaster.ray.intersectPlane(this.tmpPlane, this.tmpHit)) {
      this.tmpHit.copy(this.activeZoom.zoomTarget);
    }

    const baseSpan = this.activeZoom.loupeMinSpanM ?? 0.08;
    const halfSpan = Math.max(0.014, (baseSpan / Math.max(1.5, this.loupeMag)) * 0.85);
    this.loupeCamera.left = -halfSpan;
    this.loupeCamera.right = halfSpan;
    this.loupeCamera.top = halfSpan;
    this.loupeCamera.bottom = -halfSpan;
    this.loupeCamera.near = 0.02;
    this.loupeCamera.far = 2.0;
    this.loupeCamera.position.copy(this.tmpHit).addScaledVector(this.activeZoom.zoomNormal, 0.45);
    this.loupeCamera.lookAt(this.tmpHit);
    this.loupeCamera.updateProjectionMatrix();
    this.loupeCamera.updateMatrixWorld();

    const rtSize = this.isSoftwareGl ? 256 : 512;
    if (!this.loupeRenderTarget || this.loupeRenderTarget.width !== rtSize) {
      this.loupeRenderTarget?.dispose();
      this.loupeRenderTarget = new THREE.WebGLRenderTarget(rtSize, rtSize, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
      });
    }

    const prevTarget = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.loupeRenderTarget);
    this.renderer.render(this.scene, this.loupeCamera);
    this.renderer.setRenderTarget(prevTarget);

    this.loupeCompositeMat.map = this.loupeRenderTarget.texture;
    const radiusPx = Math.max(24, this.loupeDiameterPx * 0.5 - 5);
    const vpX = this.loupeScreenX - rect.left - radiusPx;
    const vpY = rect.height - (this.loupeScreenY - rect.top) - radiusPx;
    const prevAutoClear = this.renderer.autoClear;
    this.renderer.autoClear = false;
    this.renderer.setScissorTest(true);
    this.renderer.setViewport(vpX, vpY, radiusPx * 2, radiusPx * 2);
    this.renderer.setScissor(vpX, vpY, radiusPx * 2, radiusPx * 2);
    this.renderer.render(this.loupeCompositeScene, this.loupeCompositeCam);
    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, rect.width, rect.height);
    this.renderer.autoClear = prevAutoClear;
  }

  private clearHighlights(): void {
    this.highlightedMeshes.forEach((origColor, mesh) => {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (mat && 'emissive' in mat && mat.emissive) {
        mat.emissive.copy(origColor);
      }
    });
    this.highlightedMeshes.clear();
  }

  private applyHighlight(item: PumpInteractable | null): void {
    this.clearHighlights();
    if (!item) return;
    for (const mesh of item.highlightMeshes) {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (mat && 'emissive' in mat && mat.emissive) {
        this.highlightedMeshes.set(mesh, mat.emissive.clone());
        mat.emissive.setHex(0x1f4b6e);
      }
    }
  }

  private findInteractableFromObject(obj: THREE.Object3D | null): PumpInteractable | null {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (cur.userData?.interactable && typeof cur.userData.interactableId === 'string') {
        return this.interactableById.get(cur.userData.interactableId) ?? null;
      }
      cur = cur.parent;
    }
    return null;
  }

  private performRaycast(): void {
    if (this.activeZoom || this.paused || this.clipboardOpen) {
      if (this.hovered) {
        this.hovered = null;
        this.clearHighlights();
        this.callbacks.onHoverChange(null);
      }
      return;
    }

    const ndc = this.pointerLocked ? this.tmpNdc.set(0, 0) : this.pointerNdc;
    this.raycaster.setFromCamera(ndc, this.camera);
    this.raycaster.far = PUMP_INTERACT_DISTANCE;
    const colliders = this.bench.interactables.map((i) => i.collider);
    const hits = this.raycaster.intersectObjects(colliders, false);

    let nextHover: PumpInteractable | null = null;
    if (hits.length > 0 && hits[0].distance <= PUMP_INTERACT_DISTANCE) {
      nextHover = this.findInteractableFromObject(hits[0].object);
    }

    if (nextHover !== this.hovered) {
      this.hovered = nextHover;
      this.applyHighlight(nextHover);
      if (nextHover) {
        this.callbacks.onHoverChange({
          id: nextHover.id,
          kind: nextHover.kind,
          label: nextHover.label,
          hint: nextHover.actionHint,
          screenX: this.pointerScreen.x,
          screenY: this.pointerScreen.y,
          pointerLocked: this.pointerLocked,
        });
      } else {
        this.callbacks.onHoverChange(null);
      }
    }
  }

  private adjustValve(id: PumpValveId, delta: number): void {
    const prev = this.engine.valves[id];
    const next = Math.max(0, Math.min(1, prev + delta));
    this.engine.setValve(id, next);
    if (Math.abs(next - prev) > 0.002) {
      this.audio.playValveTurn(delta > 0 ? 'open' : 'close', next);
      if ((next <= 0.001 && prev > 0.001) || (next >= 0.999 && prev < 0.999)) {
        this.audio.playValveStopClack(next <= 0.001 ? 'closed' : 'open');
      }
    }
  }

  private activateInteractable(item: PumpInteractable): void {
    this.audio.unlock();

    if (item.kind === 'pump_switch' && item.pumpUnit) {
      const turnedOn = this.engine.togglePump(item.pumpUnit);
      this.audio.playMotorSwitch(turnedOn);
      return;
    }

    if (item.kind === 'pump_prime') {
      const res = this.engine.triggerPrimePulse();
      this.audio.playPurgeTap(true, res.primedNow, res.progress);
      return;
    }

    if (item.kind === 'pump_drain') {
      const open = this.engine.toggleDrain();
      this.audio.playDrainToggle(open);
      return;
    }

    if (item.kind === 'pump_valve' && item.valveId) {
      if (item.valveId === 'V_ESTRANG') {
        // Step throttle by +15% on simple click (wrapping from 100% -> 20%) or use drag/wheel for continuous control
        const cur = this.engine.valves.V_ESTRANG;
        const next = cur >= 0.95 ? 0.20 : Math.min(1.0, cur + 0.15);
        this.adjustValve('V_ESTRANG', next - cur);
      } else {
        // Isolation manifold valves toggle cleanly open/closed on click (and also allow fine drag/wheel)
        const cur = this.engine.valves[item.valveId];
        const target = cur > 0.5 ? 0.0 : 1.0;
        this.adjustValve(item.valveId, target - cur);
      }
      return;
    }

    // Instrument close-up zoom (pressure gauges, wattmeter, aforo scale, thermometer)
    if (item.zoomTarget && item.zoomNormal) {
      this.activeZoom = item;
      this.returningFromZoom = false;
      this.zoomPanY = 0;
      this.zoomDistCurrent = item.zoomDist ?? 0.36;
      this.clearHighlights();
      this.hovered = null;
      this.callbacks.onHoverChange(null);
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
      this.callbacks.onZoomChange({
        id: item.id,
        kind: item.kind,
        label: item.label,
      });
    }
  }

  // Event handlers
  private readonly onKeyDown = (e: KeyboardEvent) => {
    const el = document.activeElement;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) return;
    this.keys[e.code] = true;
  };

  private readonly onKeyUp = (e: KeyboardEvent) => {
    this.keys[e.code] = false;
  };

  private readonly onPointerLockChange = () => {
    const locked = document.pointerLockElement === this.renderer?.domElement;
    this.pointerLocked = locked;
    this.lockedLookDelta.set(0, 0);
    this.callbacks.onPointerLockChange(locked);
  };

  private readonly onPointerDown = (e: PointerEvent) => {
    if (this.paused || this.clipboardOpen || e.button !== 0) return;
    this.audio.unlock();
    this.lastPointerPos.set(e.clientX, e.clientY);
    this.pointerMovedDist = 0;
    this.valveDidDrag = false;

    if (this.hovered && this.hovered.kind === 'pump_valve') {
      this.draggingValve = this.hovered;
      this.dragPointerId = e.pointerId;
      return;
    }

    if (!this.pointerLocked && !this.activeZoom) {
      this.draggingLook = true;
      this.dragPointerId = e.pointerId;
    }
  };

  private readonly onPointerMove = (e: PointerEvent) => {
    if (this.paused) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerScreen.set(e.clientX, e.clientY);
    if (rect.width > 0 && rect.height > 0) {
      this.pointerNdc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
    }

    if (this.pointerLocked && !this.activeZoom && !this.clipboardOpen) {
      this.lockedLookDelta.x += e.movementX;
      this.lockedLookDelta.y += e.movementY;
      return;
    }

    const dx = e.clientX - this.lastPointerPos.x;
    const dy = e.clientY - this.lastPointerPos.y;
    this.lastPointerPos.set(e.clientX, e.clientY);
    this.pointerMovedDist += Math.hypot(dx, dy);

    if (this.draggingValve && this.draggingValve.valveId) {
      if (this.pointerMovedDist > LOOK_DRAG_THRESHOLD_PX) {
        this.valveDidDrag = true;
        this.adjustValve(this.draggingValve.valveId, (dx - dy) * 0.0038);
      }
      return;
    }

    if (this.draggingLook && !this.activeZoom && !this.clipboardOpen) {
      this.yaw -= dx * 0.0032;
      this.pitch = Math.max(-MAX_LOOK_PITCH, Math.min(MAX_LOOK_PITCH, this.pitch - dy * 0.0032));
    }
  };

  private readonly onPointerUp = (e: PointerEvent) => {
    if (e.pointerId === this.dragPointerId) {
      this.dragPointerId = null;
    }
    const wasValve = this.draggingValve;
    const didValveDrag = this.valveDidDrag;
    this.draggingValve = null;
    this.draggingLook = false;

    if (this.paused || this.clipboardOpen) return;

    if (wasValve && !didValveDrag) {
      this.activateInteractable(wasValve);
      return;
    }

    if (!wasValve && this.pointerMovedDist <= LOOK_DRAG_THRESHOLD_PX && this.hovered) {
      this.activateInteractable(this.hovered);
    }
  };

  private readonly onWheel = (e: WheelEvent) => {
    if (this.paused || this.clipboardOpen) return;
    if (this.activeZoom) {
      e.preventDefault();
      this.zoomPanY = Math.max(-0.22, Math.min(0.22, this.zoomPanY - e.deltaY * 0.00035));
      return;
    }
    if (this.hovered && this.hovered.kind === 'pump_valve' && this.hovered.valveId) {
      e.preventDefault();
      this.audio.unlock();
      this.adjustValve(this.hovered.valveId, e.deltaY < 0 ? 0.06 : -0.06);
    }
  };

  private readonly onResize = () => {
    if (!this.renderer || !this.camera) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('resize', this.onResize);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
  }

  private unbindEvents(): void {
    const dom = this.renderer?.domElement;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    if (dom) {
      dom.removeEventListener('pointerdown', this.onPointerDown);
      dom.removeEventListener('wheel', this.onWheel);
    }
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
  }

  private tick = (now: number) => {
    if (this.destroyed) return;
    this.frameId = requestAnimationFrame(this.tick);

    const realDt = Math.min(0.05, Math.max(0.001, (now - this.lastTimestamp) / 1000));
    this.lastTimestamp = now;

    if (!this.paused) {
      this.elapsedSec += realDt;
      this.engine.step(realDt);
      const snap = this.engine.getSnapshot();
      this.bench.updateFromSnapshot(snap, realDt, this.elapsedSec);

      // Update first-person camera or zoom camera
      if (!this.activeZoom && !this.clipboardOpen) {
        // Apply pointer-lock look deltas
        if (this.pointerLocked) {
          const maxTurn = MAX_LOCK_TURN_PER_SEC * realDt;
          const dYaw = THREE.MathUtils.clamp(this.lockedLookDelta.x * LOCK_LOOK_SENSITIVITY, -maxTurn, maxTurn);
          const dPitch = THREE.MathUtils.clamp(this.lockedLookDelta.y * LOCK_LOOK_SENSITIVITY, -maxTurn, maxTurn);
          this.yaw -= dYaw;
          this.pitch = THREE.MathUtils.clamp(this.pitch - dPitch, -MAX_LOOK_PITCH, MAX_LOOK_PITCH);
          this.lockedLookDelta.set(0, 0);
        }

        // WASD movement with room & bench collisions
        const speed = this.keys.ShiftLeft || this.keys.ShiftRight ? 3.2 : 2.1;
        this.tmpForward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
        this.tmpRight.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
        this.tmpMove.set(0, 0, 0);
        if (this.keys.KeyW || this.keys.ArrowUp) this.tmpMove.add(this.tmpForward);
        if (this.keys.KeyS || this.keys.ArrowDown) this.tmpMove.sub(this.tmpForward);
        if (this.keys.KeyD || this.keys.ArrowRight) this.tmpMove.add(this.tmpRight);
        if (this.keys.KeyA || this.keys.ArrowLeft) this.tmpMove.sub(this.tmpRight);
        if (this.tmpMove.lengthSq() > 0) {
          this.tmpMove.normalize().multiplyScalar(speed * realDt);
          const candX = THREE.MathUtils.clamp(this.playerPos.x + this.tmpMove.x, this.roomBounds.minX, this.roomBounds.maxX);
          const candZ = THREE.MathUtils.clamp(this.playerPos.z + this.tmpMove.z, this.roomBounds.minZ, this.roomBounds.maxZ);
          const testPt = this.tmpVecA.set(candX, 1.0, candZ);
          const blocked = this.bench.colliderBoxes.some((b) => b.containsPoint(testPt));
          if (!blocked) {
            this.playerPos.x = candX;
            this.playerPos.z = candZ;
          }
        }
        this.playerPos.y = this.eyeHeight;

        if (this.returningFromZoom) {
          const damp = 1 - Math.exp(-8 * realDt);
          this.camera.position.lerp(this.playerPos, damp);
          this.tmpEuler.set(this.pitch, this.yaw, 0, 'YXZ');
          this.tmpQuat.setFromEuler(this.tmpEuler);
          this.camera.quaternion.slerp(this.tmpQuat, damp);
          this.currentFov = THREE.MathUtils.lerp(this.currentFov, 58, damp);
          this.camera.fov = this.currentFov;
          this.camera.clearViewOffset();
          this.camera.updateProjectionMatrix();
          if (this.camera.position.distanceTo(this.playerPos) < 0.015) {
            this.returningFromZoom = false;
          }
        } else {
          this.camera.position.copy(this.playerPos);
          this.tmpEuler.set(this.pitch, this.yaw, 0, 'YXZ');
          this.camera.quaternion.setFromEuler(this.tmpEuler);
          if (Math.abs(this.currentFov - 58) > 0.05) {
            this.currentFov = 58;
            this.camera.fov = 58;
            this.camera.clearViewOffset();
            this.camera.updateProjectionMatrix();
          }
        }
      } else if (this.activeZoom && this.activeZoom.zoomTarget && this.activeZoom.zoomNormal) {
        const damp = 1 - Math.exp(-8 * realDt);
        this.tmpVecA.copy(this.activeZoom.zoomTarget);
        this.tmpVecA.y += this.zoomPanY;
        this.tmpVecB.copy(this.tmpVecA).addScaledVector(this.activeZoom.zoomNormal, this.zoomDistCurrent * 1.45);
        this.camera.position.lerp(this.tmpVecB, damp);
        this.tmpMat4.lookAt(this.camera.position, this.tmpVecA, THREE.Object3D.DEFAULT_UP);
        this.tmpQuat.setFromRotationMatrix(this.tmpMat4);
        this.camera.quaternion.slerp(this.tmpQuat, damp);
        this.currentFov = THREE.MathUtils.lerp(this.currentFov, 26, damp);
        this.camera.fov = this.currentFov;

        // Shift view offset so instrument centers inside the left viewport beside the open clipboard
        const w = Math.max(1, this.container.clientWidth);
        const h = Math.max(1, this.container.clientHeight);
        const clipW = Math.min(540, w * 0.48);
        const shiftPx = clipW * 0.5;
        this.camera.setViewOffset(w, h, shiftPx, 0, w, h);
        this.camera.updateProjectionMatrix();
      }

      // Throttled raycast (20 Hz)
      if (now - this.lastRaycastMs >= 50) {
        this.lastRaycastMs = now;
        this.performRaycast();
      }

      // Spatialized Web Audio update
      this.audio.updatePumps({
        pump1Speed: snap.pump1SpeedFrac,
        pump2Speed: snap.pump2SpeedFrac,
        flowRateM3s: snap.flowRateFilteredM3s,
        aforoFillRatio: snap.aforoLevelM / Math.max(0.1, snap.aforoHeightM),
        distToPumpsM: this.camera.position.distanceTo(this.bench.pumpsCenterWorld),
        distToAforoM: this.camera.position.distanceTo(this.bench.aforoTankWorld),
        vibration: snap.vibrationIntensity,
        cavitation: snap.cavitationSeverity,
      });
    }

    if (this.renderClock.due(now)) {
      this.renderer.render(this.scene, this.camera);
      this.renderLoupePass();
    }
  };

  public dispose(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.frameId);
    this.unbindEvents();
    this.clearHighlights();
    this.bench?.dispose();
    if (this.room) disposeBench(this.room);
    this.panorama?.dispose();
    this.envRT?.dispose();
    this.loupeRenderTarget?.dispose();
    this.loupeCompositeGeo?.dispose();
    this.loupeCompositeMat?.dispose();
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.domElement.remove();
    }
  }
}
