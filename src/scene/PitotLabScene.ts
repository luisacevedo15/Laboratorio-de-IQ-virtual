// First-person 3D Laboratory Scene Controller for Practice 3 (Pitot Tube in Circular PVC Air Duct)
// Shares entorno_lab_iqo071.glb, afternoon HDR/lightmaps, RenderClock, WASD + PointerLock/drag fallback,
// low-parallax telephoto zoom, and optical magnifier loupe compatibility.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { LabAudioEngine } from '../sim/audio';
import { PitotSimConfig } from '../sim/pitot/config';
import { PitotHydraulicEngine } from '../sim/pitot/engine';
import {
  buildPitotBench,
  PitotBenchBuildResult,
  PitotInteractable,
  PitotInteractableKind,
} from './buildPitotBench';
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

export const PITOT_INTERACT_DISTANCE = 3.4;
const LOOK_DRAG_THRESHOLD_PX = 6;
const MAX_LOOK_PITCH = Math.PI * 0.42;
const LOCK_LOOK_SENSITIVITY = 0.0015;
const MAX_LOCK_TURN_PER_SEC = 2.6;

export interface PitotHoverInfo {
  id: string;
  kind: PitotInteractableKind;
  label: string;
  hint: string;
  screenX: number;
  screenY: number;
  pointerLocked: boolean;
}

export interface PitotZoomInfo {
  id: string;
  kind: PitotInteractableKind;
  label: string;
}

export interface PitotSceneCallbacks {
  onHoverChange: (hover: PitotHoverInfo | null) => void;
  onZoomChange: (zoom: PitotZoomInfo | null) => void;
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

export class PitotLabSceneController {
  private container: HTMLElement;
  private engine: PitotHydraulicEngine;
  private audio: LabAudioEngine;
  private callbacks: PitotSceneCallbacks;

  private isSoftwareGl = false;
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private bench!: PitotBenchBuildResult;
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
  private playerPos = new THREE.Vector3(4.2, 1.65, 3.85);
  private yaw = 0;
  private pitch = -0.14;
  private keys: Record<string, boolean> = {};

  private pointerLocked = false;
  private readonly lockedLookDelta = new THREE.Vector2();
  private draggingLook = false;
  private dragPointerId: number | null = null;
  private draggingTraverse = false;
  private traverseDidDrag = false;
  private traverseDragAccumPx = 0;
  private lastPointerPos = new THREE.Vector2();
  private pointerMovedDist = 0;
  private pointerNdc = new THREE.Vector2(0, 0);
  private pointerScreen = new THREE.Vector2(0, 0);
  private lastRaycastMs = 0;

  private interactableById = new Map<string, PitotInteractable>();
  private hovered: PitotInteractable | null = null;
  private highlightedMeshes = new Map<THREE.Mesh, THREE.Color>();

  private activeZoom: PitotInteractable | null = null;
  private returningFromZoom = false;
  private zoomDistCurrent = 0.48;
  private zoomPanY = 0;
  private currentFov = 58;

  // Optical Loupe (second-pass real 3D magnifying lens)
  private loupeActive = false;
  private loupeDragging = false;
  private loupeCenterX = 0;
  private loupeCenterY = 0;
  private loupeRadiusPx = 110;
  private loupeMag = 3.0;
  private loupeRenderTarget: THREE.WebGLRenderTarget | null = null;
  private loupeCamera = new THREE.PerspectiveCamera(26, 1, 0.04, 45);
  private loupeCompositeScene = new THREE.Scene();
  private loupeCompositeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private loupeCompositeGeo: THREE.CircleGeometry | null = null;
  private loupeCompositeMat: THREE.MeshBasicMaterial | null = null;

  private raycaster = new THREE.Raycaster();
  private tmpVecA = new THREE.Vector3();
  private tmpVecB = new THREE.Vector3();
  private tmpVecC = new THREE.Vector3();
  private tmpQuat = new THREE.Quaternion();
  private tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private tmpMat4 = new THREE.Matrix4();

  constructor(
    container: HTMLElement,
    config: PitotSimConfig,
    engine: PitotHydraulicEngine,
    audio: LabAudioEngine,
    callbacks: PitotSceneCallbacks,
  ) {
    this.container = container;
    this.engine = engine;
    this.audio = audio;
    this.callbacks = callbacks;

    void this.boot(config);
  }

  private async boot(config: PitotSimConfig): Promise<void> {
    try {
      const base = import.meta.env.BASE_URL;
      const gltfLoader = new GLTFLoader();
      const hdrLoader = new HDRLoader();

      const [roomGltf, panorama, maps] = await Promise.all([
        gltfLoader.loadAsync(`${base}entorno_lab_iqo071.glb`),
        hdrLoader.loadAsync(`${base}${LAB_ENVIRONMENT_FILE}`),
        loadRoomOnlyMaps(base),
      ]);

      if (this.destroyed) {
        disposeBench(roomGltf.scene);
        panorama.dispose();
        return;
      }

      this.room = roomGltf.scene;
      this.panorama = panorama;
      this.initThree(config, roomGltf.scene, panorama, maps);
      this.bindEvents();
      this.callbacks.onReady?.();

      this.lastTimestamp = performance.now();
      this.frameId = requestAnimationFrame(this.animate);
    } catch (err) {
      if (this.destroyed) return;
      this.callbacks.onWebGLError?.(
        err instanceof Error
          ? err.message
          : 'No se pudo cargar el entorno del laboratorio para la Práctica 3.',
      );
    }
  }

  private initThree(
    config: PitotSimConfig,
    room: THREE.Group,
    panorama: THREE.DataTexture,
    maps: Awaited<ReturnType<typeof loadRoomOnlyMaps>>,
  ): void {
    this.isSoftwareGl = detectSoftwareGl();
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = !this.isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(renderer.domElement);
    this.renderer = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xb8bcb8);
    scene.fog = new THREE.FogExp2(0xb8bcb8, 0.014);
    this.scene = scene;

    this.envRT = lightLab(renderer, scene, panorama);

    const hemi = new THREE.HemisphereLight(0xf6f1e6, 0x626b70, 0.95);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.35);
    keyLight.position.set(2.8, 4.4, 5.2);
    scene.add(keyLight);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    room.scale.setScalar(EQUIPMENT_VISUAL_SCALE);
    applyRoomOnlyMaps(room, maps, this.envRT.texture, maxAniso);
    scene.add(room);
    room.updateMatrixWorld(true);

    this.bench = buildPitotBench(scene, room, config, maxAniso);
    this.interactableById.clear();
    for (const item of this.bench.interactables) {
      this.interactableById.set(item.id, item);
    }

    this.playerPos.copy(this.bench.playerSpawn);
    this.yaw = 0;
    this.pitch = -0.14;

    const camera = new THREE.PerspectiveCamera(58, width / height, 0.04, 45);
    camera.position.copy(this.playerPos);
    this.tmpEuler.set(this.pitch, this.yaw, 0, 'YXZ');
    camera.quaternion.setFromEuler(this.tmpEuler);
    this.camera = camera;

    this.bench.updateFromSnapshot(this.engine.getSnapshot(), 0.016, 0);

    // Circular composite lens for optical loupe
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
      this.draggingTraverse = false;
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

  public stepPitotRadius(dir: 1 | -1): void {
    const prev = this.engine.radiusIndex;
    const next = this.engine.stepRadius(dir);
    if (next !== prev) {
      this.audio.unlock();
      this.audio.playPitotTraverseStep(dir);
    }
  }

  public adjustZoomDistance(delta: number): void {
    if (!this.activeZoom) return;
    const minD = this.activeZoom.zoomMinDist ?? 0.22;
    const maxD = this.activeZoom.zoomMaxDist ?? 0.92;
    this.zoomDistCurrent = Math.max(minD, Math.min(maxD, this.zoomDistCurrent + delta));
  }

  public setZoomPreset(preset: 'full' | 'detail'): void {
    if (!this.activeZoom) return;
    if (preset === 'full') {
      this.zoomDistCurrent = this.activeZoom.zoomMaxDist ?? 0.85;
      this.zoomPanY = 0;
    } else {
      this.zoomDistCurrent = this.activeZoom.zoomMinDist ?? 0.24;
      // In detail view on the manometer, auto-frame near the current meniscus height (0.00..6.00 in)
      if (this.activeZoom.kind === 'manometer_scale') {
        const snap = this.engine.getSnapshot();
        const frac = Math.max(0, Math.min(1, snap.displayedDeltaHIn / Math.max(1, snap.maxManometerIn)));
        const targetWorldY = this.bench.manometerColumnZeroWorldY + frac * this.bench.manometerScaleSpanM;
        const baseTargetY = this.activeZoom.zoomTarget?.y ?? targetWorldY;
        const minY = this.activeZoom.zoomPanMinY ?? -0.26;
        const maxY = this.activeZoom.zoomPanMaxY ?? 0.28;
        this.zoomPanY = Math.max(minY, Math.min(maxY, targetWorldY - baseTargetY));
      }
    }
  }

  public captureMouse(): void {
    if (this.paused || this.clipboardOpen || this.activeZoom) return;
    this.audio.unlock();
    try {
      const dom = this.renderer?.domElement;
      if (dom && dom.requestPointerLock && document.pointerLockElement !== dom) {
        const maybePromise = dom.requestPointerLock() as unknown as Promise<void> | undefined;
        if (maybePromise && typeof maybePromise.catch === 'function') {
          maybePromise.catch(() => {});
        }
      }
    } catch {
      // Fallback drag-to-look remains active
    }
  }

  public releaseMouse(): boolean {
    if (document.pointerLockElement && document.pointerLockElement === this.renderer?.domElement) {
      document.exitPointerLock?.();
      return true;
    }
    return false;
  }

  public setLoupeState(
    active: boolean,
    centerX: number,
    centerY: number,
    radiusPx: number,
    mag: number,
  ): void {
    this.loupeActive = active;
    this.loupeCenterX = centerX;
    this.loupeCenterY = centerY;
    this.loupeRadiusPx = Math.max(48, radiusPx);
    this.loupeMag = Math.max(1.5, Math.min(6, mag));
  }

  public setLoupeDragging(dragging: boolean): void {
    this.loupeDragging = dragging;
  }

  private renderLoupePass(): void {
    if (!this.loupeActive || !this.activeZoom || this.paused) return;
    if (!this.loupeCompositeGeo || !this.loupeCompositeMat) return;

    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w < 4 || h < 4) return;

    const dpr = this.renderer.getPixelRatio();
    const rtSize = Math.max(128, Math.min(512, Math.round(this.loupeRadiusPx * 2 * dpr)));
    if (
      !this.loupeRenderTarget ||
      this.loupeRenderTarget.width !== rtSize ||
      this.loupeRenderTarget.height !== rtSize
    ) {
      this.loupeRenderTarget?.dispose();
      this.loupeRenderTarget = new THREE.WebGLRenderTarget(rtSize, rtSize, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
        colorSpace: THREE.SRGBColorSpace,
      });
    }

    const rPx = this.loupeRadiusPx;
    const mag = this.loupeMag;
    const subW = (2 * rPx) / mag;
    const subH = (2 * rPx) / mag;

    const baseOffsetX = this.camera.view?.enabled ? this.camera.view.offsetX : 0;
    const baseOffsetY = this.camera.view?.enabled ? this.camera.view.offsetY : 0;
    const fullW = this.camera.view?.enabled ? this.camera.view.fullWidth : w;
    const fullH = this.camera.view?.enabled ? this.camera.view.fullHeight : h;

    this.loupeCamera.position.copy(this.camera.position);
    this.loupeCamera.quaternion.copy(this.camera.quaternion);
    this.loupeCamera.fov = this.camera.fov;
    this.loupeCamera.near = this.camera.near;
    this.loupeCamera.far = this.camera.far;
    this.loupeCamera.setViewOffset(
      fullW,
      fullH,
      baseOffsetX + this.loupeCenterX - subW * 0.5,
      baseOffsetY + this.loupeCenterY - subH * 0.5,
      subW,
      subH,
    );
    this.loupeCamera.updateProjectionMatrix();

    const prevTarget = this.renderer.getRenderTarget();
    const prevAutoClear = this.renderer.autoClear;
    this.renderer.setRenderTarget(this.loupeRenderTarget);
    this.renderer.clear();
    this.renderer.render(this.scene, this.loupeCamera);
    this.renderer.setRenderTarget(prevTarget);

    this.loupeCompositeMat.map = this.loupeRenderTarget.texture;
    this.loupeCompositeMat.needsUpdate = true;

    const ndcX = (this.loupeCenterX / w) * 2 - 1;
    const ndcY = 1 - (this.loupeCenterY / h) * 2;
    const scaleX = (rPx / w) * 2;
    const scaleY = (rPx / h) * 2;
    const lensMesh = this.loupeCompositeScene.children[0] as THREE.Mesh | undefined;
    if (lensMesh) {
      lensMesh.position.set(ndcX, ndcY, 0);
      lensMesh.scale.set(scaleX, scaleY, 1);
    }

    this.renderer.autoClear = false;
    this.renderer.clearDepth();
    this.renderer.render(this.loupeCompositeScene, this.loupeCompositeCamera);
    this.renderer.autoClear = prevAutoClear;
  }

  private enterZoom(item: PitotInteractable): void {
    if (!item.zoomTarget || !item.zoomNormal) return;
    this.activeZoom = item;
    this.returningFromZoom = false;
    this.zoomDistCurrent = item.zoomDefaultDist ?? 0.52;
    this.zoomPanY = 0;
    this.keys = {};
    this.draggingLook = false;
    this.draggingTraverse = false;
    if (document.pointerLockElement === this.renderer?.domElement) {
      document.exitPointerLock?.();
    }
    this.clearHighlights();
    this.hovered = null;
    this.callbacks.onHoverChange(null);
    this.callbacks.onZoomChange({ id: item.id, kind: item.kind, label: item.label });
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    dom.addEventListener('contextmenu', this.onContextMenu);
  }

  private unbindEvents(): void {
    const dom = this.renderer?.domElement;
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    if (dom) {
      dom.removeEventListener('pointerdown', this.onPointerDown);
      dom.removeEventListener('wheel', this.onWheel);
      dom.removeEventListener('contextmenu', this.onContextMenu);
    }
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
  }

  private onContextMenu = (e: MouseEvent) => e.preventDefault();

  private onResize = () => {
    if (!this.renderer || !this.camera) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private onWindowBlur = () => {
    this.keys = {};
    this.draggingLook = false;
    this.draggingTraverse = false;
  };

  private onPointerLockChange = () => {
    const locked = document.pointerLockElement === this.renderer?.domElement;
    this.pointerLocked = locked;
    this.lockedLookDelta.set(0, 0);
    this.callbacks.onPointerLockChange(locked);
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (this.paused || this.clipboardOpen || this.activeZoom) return;
    const el = document.activeElement;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) return;
    this.keys[e.code] = true;
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys[e.code] = false;
  };

  private updatePointerFromEvent(e: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    this.pointerScreen.set(x, y);
    this.pointerNdc.set((x / Math.max(1, rect.width)) * 2 - 1, -(y / Math.max(1, rect.height)) * 2 + 1);
  }

  private onPointerDown = (e: PointerEvent) => {
    if (this.paused || this.loupeDragging) return;
    if (e.button !== 0) return;
    this.audio.unlock();
    this.updatePointerFromEvent(e);

    if (this.activeZoom) {
      return;
    }

    const hit = this.pickInteractable();
    this.pointerMovedDist = 0;
    this.lastPointerPos.set(e.clientX, e.clientY);
    this.dragPointerId = e.pointerId;

    if (hit && hit.kind === 'pitot_traverse') {
      this.draggingTraverse = true;
      this.traverseDidDrag = false;
      this.traverseDragAccumPx = 0;
      return;
    }

    if (this.pointerLocked) {
      if (hit) this.activateInteractable(hit);
      return;
    }

    this.draggingLook = true;
  };

  private onPointerMove = (e: PointerEvent) => {
    if (this.paused || this.loupeDragging) return;

    if (this.pointerLocked && !this.activeZoom && !this.clipboardOpen) {
      this.lockedLookDelta.x += e.movementX;
      this.lockedLookDelta.y += e.movementY;
      return;
    }

    this.updatePointerFromEvent(e);

    if (this.draggingTraverse && e.pointerId === this.dragPointerId) {
      const dy = e.clientY - this.lastPointerPos.y;
      this.lastPointerPos.set(e.clientX, e.clientY);
      this.traverseDragAccumPx += dy;
      if (Math.abs(this.traverseDragAccumPx) >= 18) {
        const steps = Math.trunc(this.traverseDragAccumPx / 18);
        this.traverseDragAccumPx -= steps * 18;
        this.traverseDidDrag = true;
        // Dragging mouse UP (dy < 0) moves Pitot probe UP (+r)
        const dir: 1 | -1 = steps < 0 ? 1 : -1;
        this.stepPitotRadius(dir);
      }
      return;
    }

    if (this.draggingLook && e.pointerId === this.dragPointerId && !this.activeZoom && !this.clipboardOpen) {
      const dx = e.clientX - this.lastPointerPos.x;
      const dy = e.clientY - this.lastPointerPos.y;
      this.lastPointerPos.set(e.clientX, e.clientY);
      this.pointerMovedDist += Math.hypot(dx, dy);
      if (this.pointerMovedDist > LOOK_DRAG_THRESHOLD_PX) {
        this.yaw -= dx * 0.0032;
        this.pitch = Math.max(-MAX_LOOK_PITCH, Math.min(MAX_LOOK_PITCH, this.pitch - dy * 0.0028));
      }
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    if (e.pointerId !== this.dragPointerId) return;

    if (this.draggingTraverse) {
      const didDrag = this.traverseDidDrag;
      this.draggingTraverse = false;
      this.traverseDidDrag = false;
      this.dragPointerId = null;
      if (!didDrag) {
        const hit = this.pickInteractable();
        if (hit && hit.kind === 'pitot_traverse') {
          this.enterZoom(hit);
        }
      }
      return;
    }

    const wasClick = this.draggingLook && this.pointerMovedDist <= LOOK_DRAG_THRESHOLD_PX;
    this.draggingLook = false;
    this.dragPointerId = null;

    if (wasClick && !this.activeZoom && !this.paused) {
      const hit = this.pickInteractable();
      if (hit) {
        this.activateInteractable(hit);
      }
    }
  };

  private onWheel = (e: WheelEvent) => {
    if (this.paused) return;
    e.preventDefault();

    if (this.loupeActive && this.activeZoom) {
      this.callbacks.onLoupeMagStep?.(e.deltaY < 0 ? 1 : -1);
      return;
    }

    if (this.activeZoom) {
      if (this.activeZoom.kind === 'pitot_traverse') {
        this.stepPitotRadius(e.deltaY < 0 ? 1 : -1);
        return;
      }
      const minY = this.activeZoom.zoomPanMinY ?? -0.26;
      const maxY = this.activeZoom.zoomPanMaxY ?? 0.28;
      this.zoomPanY = Math.max(minY, Math.min(maxY, this.zoomPanY - Math.sign(e.deltaY) * 0.025));
      return;
    }

    const hit = this.pickInteractable();
    if (hit && hit.kind === 'pitot_traverse') {
      this.stepPitotRadius(e.deltaY < 0 ? 1 : -1);
    }
  };

  private activateInteractable(item: PitotInteractable): void {
    this.audio.unlock();
    switch (item.kind) {
      case 'blower_switch': {
        const nowOn = this.engine.toggleBlower();
        this.audio.playMotorSwitch(nowOn);
        return;
      }
      case 'vfd_freq': {
        if (item.freqHz) {
          this.engine.setFrequency(item.freqHz);
          this.audio.playVfdButton(item.freqHz);
        }
        return;
      }
      case 'pitot_align': {
        this.engine.alignProbe();
        this.audio.playPitotTraverseStep(1);
        return;
      }
      case 'mano_zero': {
        const res = this.engine.performZeroAdjustment();
        this.audio.playZeroScrewClick(res.ok);
        return;
      }
      case 'pitot_traverse':
      case 'manometer_scale':
      case 'thermometer': {
        this.enterZoom(item);
        return;
      }
    }
  }

  private pickInteractable(): PitotInteractable | null {
    if (!this.camera || !this.bench) return null;
    const ndc = this.pointerLocked ? this.tmpVecC.set(0, 0, 0) : this.tmpVecC.set(this.pointerNdc.x, this.pointerNdc.y, 0);
    this.raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), this.camera);
    this.raycaster.far = PITOT_INTERACT_DISTANCE;

    const allMeshes: THREE.Mesh[] = [];
    const meshToItem = new Map<THREE.Object3D, PitotInteractable>();
    for (const item of this.bench.interactables) {
      for (const m of item.meshes) {
        allMeshes.push(m);
        meshToItem.set(m, item);
      }
    }
    const hits = this.raycaster.intersectObjects(allMeshes, false);
    if (hits.length === 0) return null;
    return meshToItem.get(hits[0].object) ?? null;
  }

  private clearHighlights(): void {
    for (const [mesh, origEmissive] of this.highlightedMeshes.entries()) {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (mat && mat.emissive) {
        mat.emissive.copy(origEmissive);
      }
    }
    this.highlightedMeshes.clear();
  }

  private applyHighlights(item: PitotInteractable | null): void {
    this.clearHighlights();
    if (!item) return;
    for (const mesh of item.highlightMeshes) {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (mat && mat.emissive) {
        this.highlightedMeshes.set(mesh, mat.emissive.clone());
        mat.emissive.offsetHSL(0, 0, 0.14);
      }
    }
  }

  private performRaycast(): void {
    if (this.paused || this.activeZoom || this.clipboardOpen) {
      if (this.hovered) {
        this.hovered = null;
        this.clearHighlights();
        this.callbacks.onHoverChange(null);
      }
      return;
    }

    const hit = this.pickInteractable();
    if (hit !== this.hovered) {
      this.hovered = hit;
      this.applyHighlights(hit);
      if (hit) {
        this.callbacks.onHoverChange({
          id: hit.id,
          kind: hit.kind,
          label: hit.label,
          hint: hit.hint,
          screenX: this.pointerScreen.x,
          screenY: this.pointerScreen.y,
          pointerLocked: this.pointerLocked,
        });
      } else {
        this.callbacks.onHoverChange(null);
      }
    }
  }

  private animate = (now: number) => {
    if (this.destroyed) return;
    this.frameId = requestAnimationFrame(this.animate);

    const realDt = Math.min(0.05, Math.max(0.001, (now - this.lastTimestamp) / 1000));
    this.lastTimestamp = now;

    if (!this.paused) {
      this.elapsedSec += realDt;
      this.engine.step(realDt);
      const snap = this.engine.getSnapshot();
      this.bench.updateFromSnapshot(snap, realDt, this.elapsedSec);

      // First-person camera locomotion
      if (!this.activeZoom) {
        if (this.pointerLocked && (this.lockedLookDelta.x !== 0 || this.lockedLookDelta.y !== 0)) {
          const maxTurn = MAX_LOCK_TURN_PER_SEC * realDt;
          const dYaw = Math.max(-maxTurn, Math.min(maxTurn, this.lockedLookDelta.x * LOCK_LOOK_SENSITIVITY));
          const dPitch = Math.max(-maxTurn, Math.min(maxTurn, this.lockedLookDelta.y * LOCK_LOOK_SENSITIVITY));
          this.yaw -= dYaw;
          this.pitch = Math.max(-MAX_LOOK_PITCH, Math.min(MAX_LOOK_PITCH, this.pitch - dPitch));
          this.lockedLookDelta.set(0, 0);
        }

        const forward = (this.keys['KeyW'] || this.keys['ArrowUp'] ? 1 : 0) - (this.keys['KeyS'] || this.keys['ArrowDown'] ? 1 : 0);
        const strafe = (this.keys['KeyD'] || this.keys['ArrowRight'] ? 1 : 0) - (this.keys['KeyA'] || this.keys['ArrowLeft'] ? 1 : 0);
        if ((forward !== 0 || strafe !== 0) && !this.clipboardOpen) {
          const speed = 2.35;
          const sinY = Math.sin(this.yaw);
          const cosY = Math.cos(this.yaw);
          let vx = -sinY * forward + cosY * strafe;
          let vz = -cosY * forward - sinY * strafe;
          const len = Math.hypot(vx, vz);
          if (len > 1e-4) {
            vx = (vx / len) * speed * realDt;
            vz = (vz / len) * speed * realDt;
          }
          const candX = Math.max(LAB_BOUNDS.minX, Math.min(LAB_BOUNDS.maxX, this.playerPos.x + vx));
          const candZ = Math.max(LAB_BOUNDS.minZ, Math.min(LAB_BOUNDS.maxZ, this.playerPos.z + vz));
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
        // Low-parallax telephoto zoom (FOV 24°) centered inside left viewport beside clipboard
        const damp = 1 - Math.exp(-8 * realDt);
        this.tmpVecA.copy(this.activeZoom.zoomTarget);
        this.tmpVecA.y += this.zoomPanY;
        this.tmpVecB.copy(this.tmpVecA).addScaledVector(this.activeZoom.zoomNormal, this.zoomDistCurrent * 1.5);
        this.camera.position.lerp(this.tmpVecB, damp);
        this.tmpMat4.lookAt(this.camera.position, this.tmpVecA, THREE.Object3D.DEFAULT_UP);
        this.tmpQuat.setFromRotationMatrix(this.tmpMat4);
        this.camera.quaternion.slerp(this.tmpQuat, damp);
        this.currentFov = THREE.MathUtils.lerp(this.currentFov, 24, damp);
        this.camera.fov = this.currentFov;

        const w = Math.max(1, this.container.clientWidth);
        const h = Math.max(1, this.container.clientHeight);
        const clipW = Math.min(540, w * 0.48);
        const shiftPx = clipW * 0.5;
        this.camera.setViewOffset(w, h, shiftPx, 0, w, h);
        this.camera.updateProjectionMatrix();
      }

      if (now - this.lastRaycastMs >= 50) {
        this.lastRaycastMs = now;
        this.performRaycast();
      }

      // Spatialized Web Audio update for VFD blower + PVC duct airflow
      this.audio.updatePitot({
        actualFreqHz: snap.actualFreqHz,
        distToBlowerM: this.camera.position.distanceTo(this.bench.blowerCenterWorld),
        distToDuctM: this.camera.position.distanceTo(this.bench.ductCenterWorld),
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
