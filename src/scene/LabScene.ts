import { RenderClock } from './RenderClock';
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { lightLab, LAB_BOUNDS, applyLabMaps, loadLabMaps, LAB_ENVIRONMENT_FILE } from './labLighting';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { LabAudioEngine } from '../sim/audio';
import { HoseId, SimConfig } from '../sim/config';
import { HydraulicEngine } from '../sim/engine';
import { buildLabAndRig, disposeBench, InteractableHandle, InteractableKind, RigBuildResult } from './buildRig';
import { PiezoFocusPass } from './PiezoFocusPass';
import { prepareBenchDetail } from './benchDetail';

/** Maximum first-person interaction & reticle focus reach (m) */
export const INTERACT_DISTANCE = 3.2;
const LOOK_DRAG_THRESHOLD_PX = 6;
const MAX_LOOK_PITCH = Math.PI * 0.42;
const LOCK_SETTLE_MS = 100;
const LOCK_LOOK_SENSITIVITY = 0.0015;
const MAX_LOCK_TURN_PER_SEC = 2.6;

/** Verified previous close-up FOV (40°) and low-parallax telephoto reading FOV (22°) */
const ZOOM_REF_FOV_DEG = 40;
const ZOOM_TELE_FOV_DEG = 22;
const ZOOM_REF_HALF_TAN = Math.tan(THREE.MathUtils.degToRad(ZOOM_REF_FOV_DEG * 0.5));
const ZOOM_TELE_HALF_TAN = Math.tan(THREE.MathUtils.degToRad(ZOOM_TELE_FOV_DEG * 0.5));
const ZOOM_TELE_DIST_SCALE = ZOOM_REF_HALF_TAN / ZOOM_TELE_HALF_TAN;

export interface HoverInfo {
  id: string;
  kind: InteractableKind;
  label: string;
  hint: string;
  isFaultyHose?: boolean;
  screenX: number;
  screenY: number;
  pointerLocked: boolean;
}

export interface ZoomInfo {
  id: string;
  kind: InteractableKind;
  label: string;
  piezoIndex?: number;
}

export type ValveKind = 'discharge_valve' | 'feed_valve' | 'drain_valve' | 'gate_valve';

export interface ValveInspectionInfo {
  id: string;
  kind: ValveKind;
  label: string;
  model: THREE.Object3D;
  bench: THREE.Group;
  room: THREE.Group;
  renderer: THREE.WebGLRenderer;
  environment: THREE.Texture | null;
  environmentIntensity: number;
  software: boolean;
}

export interface LabSceneCallbacks {
  onHoverChange: (hover: HoverInfo | null) => void;
  onZoomChange: (zoom: ZoomInfo | null) => void;
  onValveInspect?: (valve: ValveInspectionInfo) => void;
  onPointerLockChange: (locked: boolean) => void;
  onDrainToggled?: (open: boolean) => void;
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

export class LabSceneController {
  private container: HTMLElement;
  private engine: HydraulicEngine;
  private audio: LabAudioEngine;
  private callbacks: LabSceneCallbacks;

  private isSoftwareGl: boolean;
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private rig!: RigBuildResult;
  private benchDetail?: Awaited<ReturnType<typeof prepareBenchDetail>>;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private piezoFocusPass: PiezoFocusPass | null = null;
  private bench: THREE.Group | null = null;
  private room: THREE.Group | null = null;
  private panorama: THREE.DataTexture | null = null;

  // Animation loop state
  private readonly renderClock = new RenderClock();
  private frameId = 0;
  private destroyed = false;
  private paused = false;
  private clipboardOpen = false;
  private inspectionOpen = false;
  private lastTimestamp = 0;
  private elapsedSec = 0;

  // First-person player state (eye height 1.65 m, centered to frame wall bench, tanks & perpendicular right wing)
  private readonly eyeHeight = 1.65;
  private playerPos = new THREE.Vector3(-3.53, 1.65, 5.45);
  private yaw = 0;
  private pitch = 0.078;
  private keys: Record<string, boolean> = {};

  // Mouse look & valve drag state
  private pointerLocked = false;
  private freeLookPosition: { x: number; y: number } | null = null;
  private ignoreLockedMotionUntil = 0;
  private readonly lockedLookDelta = new THREE.Vector2();
  private draggingLook = false;
  private dragPointerId: number | null = null;
  private draggingValve: InteractableHandle | null = null;
  private valveDragDist = 0;
  private valveDidDrag = false;
  private lastPointerPos = new THREE.Vector2();
  private pointerMovedDist = 0;
  private pointerNdc = new THREE.Vector2(0, 0);
  private pointerScreen = new THREE.Vector2(0, 0);
  private lastRaycastMs = 0;
  private readonly lastRaycastPosition = new THREE.Vector3();
  private readonly lastRaycastRotation = new THREE.Quaternion();
  private readonly lastRaycastPointer = new THREE.Vector2();
  private readonly lastRaycastProjection = new THREE.Matrix4();

  // Hover & highlight state
  private interactableById: Map<string, InteractableHandle> = new Map();
  private hovered: InteractableHandle | null = null;
  private lastHoverFaulty = false;
  private lastHoverLocked = false;
  private lastHoverScreenX = -1;
  private lastHoverScreenY = -1;
  private highlightedMeshes: Map<THREE.Mesh, THREE.Color> = new Map();

  // Smooth zoom state
  private activeZoom: InteractableHandle | null = null;
  private returningFromZoom = false;
  private zoomPanY = 0;
  private zoomDistCurrent = 0.30;
  private currentFov = 58;
  private zoomViewOffsetFrac = 0; // Dynamically centers instrument inside left panel next to clipboard

  // Real second-pass optical laboratory magnifier (zero CSS blur, perpendicular OrthographicCamera)
  private loupeActive = false;
  private loupeDragging = false;
  private loupeScreenX = 0;
  private loupeScreenY = 0;
  private loupeMag = 2.5;
  private loupeDiameterPx = 0;
  private loupeCamera = new THREE.PerspectiveCamera();
  private loupeRT: THREE.WebGLRenderTarget | null = null;
  private loupeRTSize = 0;
  private loupeCompositeScene = new THREE.Scene();
  private loupeCompositeCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
  private loupeCompositeGeo: THREE.CircleGeometry | null = null;
  private loupeCompositeMat: THREE.MeshBasicMaterial | null = null;

  // Cached telephoto obstacle-clearance guard (avoids redundant per-frame raycasts when stationary)
  private cachedObstacleItem: InteractableHandle | null = null;
  private cachedObstacleRefDist = -1;
  private cachedObstacleTargetY = -999;
  private cachedObstacleSafeDist = 0.5;

  // Pre-allocated math helpers (zero GC in render loop)
  private readonly raycaster = new THREE.Raycaster();
  private readonly obstacleRaycaster = new THREE.Raycaster();
  private readonly moveForward = new THREE.Vector3();
  private readonly moveRight = new THREE.Vector3();
  private readonly moveDelta = new THREE.Vector3();
  private readonly nextPos = new THREE.Vector3();
  private readonly tmpTargetPos = new THREE.Vector3();
  private readonly tmpCamGoal = new THREE.Vector3();
  private readonly tmpObstacleOrigin = new THREE.Vector3();
  private readonly tmpLookMat = new THREE.Matrix4();
  private readonly tmpGoalQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly upVec = new THREE.Vector3(0, 1, 0);
  private readonly tmpLoupePlane = new THREE.Plane();
  private readonly tmpLoupeNdc = new THREE.Vector2();
  private readonly tmpLoupeHit = new THREE.Vector3();
  private readonly tmpCamOffset = new THREE.Vector3();

  // Room walking bounds
  private readonly roomBounds = {
    minX: LAB_BOUNDS.minX + 0.35,
    maxX: LAB_BOUNDS.maxX - 0.35,
    minZ: LAB_BOUNDS.minZ + 0.35,
    maxZ: LAB_BOUNDS.maxZ - 0.35,
  };

  constructor(
    container: HTMLElement,
    config: SimConfig,
    engine: HydraulicEngine,
    audio: LabAudioEngine,
    callbacks: LabSceneCallbacks,
  ) {
    this.container = container;
    this.engine = engine;
    this.audio = audio;
    this.callbacks = callbacks;
    this.isSoftwareGl = false;
    void this.load(config);
  }

  private async load(config: SimConfig): Promise<void> {
    const root = import.meta.env.BASE_URL;
    const loader = new GLTFLoader();
    const loadBench = async () => {
      const urls = [
        root + 'banco_p1.gltf',
        root + 'banco_p1.glb',
        'https://raw.githubusercontent.com/luisacevedo15/Laboratorio-de-IQ-virtual/main/public/banco_p1.glb',
      ];
      let lastError: unknown;
      for (const url of urls) {
        try {
          return await loader.loadAsync(url);
        } catch (err) {
          lastError = err;
        }
      }
      throw lastError;
    };
    const [bench, room, hdr, maps] = await Promise.allSettled([
      loadBench(),
      loader.loadAsync(root + 'entorno_lab_iqo071.glb'),
      new HDRLoader().loadAsync(root + LAB_ENVIRONMENT_FILE),
      loadLabMaps(root),
    ]);
    if (this.destroyed || bench.status === 'rejected' || room.status === 'rejected' ||
        hdr.status === 'rejected' || maps.status === 'rejected') {
      if (maps.status === 'fulfilled') Object.values(maps.value).forEach(tex => tex.dispose());
      if (bench.status === 'fulfilled') disposeBench(bench.value.scene);
      if (room.status === 'fulfilled') disposeBench(room.value.scene);
      if (hdr.status === 'fulfilled') hdr.value.dispose();
      if (!this.destroyed) {
        const failed = [
          ['banco', bench],
          ['sala', room],
          ['hdr', hdr],
          ['mapas', maps],
        ]
          .filter(([, r]) => (r as PromiseSettledResult<unknown>).status === 'rejected')
          .map(([name, r]) => {
            const reason = (r as PromiseRejectedResult).reason;
            const status = reason?.response?.status;
            const url = reason?.response?.url;
            return { name, status, url, message: reason?.message ?? String(reason) };
          });
        console.error('Recursos del laboratorio', failed);
        this.callbacks.onWebGLError?.('No se pudo cargar el banco, la sala o su iluminación.');
      }
      return;
    }
    this.bench = bench.value.scene;
    this.room = room.value.scene;
    this.panorama = hdr.value;
    try {
      this.isSoftwareGl = detectSoftwareGl();
      this.initThree(config, this.bench, this.room, this.panorama, maps.value);
      const detail = await prepareBenchDetail(this.bench);
      if (this.destroyed) {
        detail.dispose();
        return;
      }
      this.benchDetail = detail;
      if (!this.isSoftwareGl) {
        // Prepare shaders and upload the new atlases before the first interactive frame.
        await this.renderer.compileAsync(this.scene, this.camera);
        for (const texture of Object.values(maps.value)) {
          if (this.destroyed) return;
          this.renderer.initTexture(texture);
          await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
        }
        if (this.destroyed) return;
      }
      this.bindEvents();
      this.onResize();
      // Prepare the offscreen scene and blur programs behind the loading screen.
      const station = this.rig.interactables.find(item => item.focusMeshes)?.focusMeshes;
      if (station && !this.isSoftwareGl) {
        this.renderPiezoFocus(this.camera, station, this.container.clientWidth, this.container.clientHeight, null);
      }
      this.lastTimestamp = performance.now();
      this.tick(this.lastTimestamp);
      this.callbacks.onReady?.();
    } catch (err) {
      this.dispose();
      this.callbacks.onWebGLError?.(
        err instanceof Error ? err.message : 'No se pudo inicializar WebGL en este navegador.',
      );
    }
  }

  private initThree(config: SimConfig, bench: THREE.Group, room: THREE.Group, panorama: THREE.DataTexture,
    maps: Awaited<ReturnType<typeof loadLabMaps>>): void {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);

    const renderer = new THREE.WebGLRenderer({
      alpha: true, // The same canvas also overlays the blurred valve background.
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer = renderer;

    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    this.container.appendChild(renderer.domElement);

    // Scene & subtle depth fog matching warm concrete laboratory walls
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xb8bcb8);
    scene.fog = new THREE.FogExp2(0xb8bcb8, 0.016);
    this.scene = scene;

    this.envRT = lightLab(renderer, scene, panorama);

    // Camera
    const camera = new THREE.PerspectiveCamera(58, width / height, 0.04, 45);
    // Keep the tank inside the left edge on narrow screens.
    const halfWidth = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect);
    this.yaw = -Math.min(.91, .21 + halfWidth);
    camera.position.copy(this.playerPos);
    this.tmpEuler.set(this.pitch, this.yaw, 0, 'YXZ');
    camera.quaternion.setFromEuler(this.tmpEuler);
    this.camera = camera;

    // Assemble the baked bench with the live instruments and surrounding room.
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    applyLabMaps(bench, room, maps, this.envRT.texture, maxAniso);
    this.rig = buildLabAndRig(scene, bench, room, config, maxAniso);
    this.interactableById.clear();
    for (const item of this.rig.interactables) {
      this.interactableById.set(item.id, item);
    }

    // Initial visual sync so frame 1 already shows accurate Q0 heights
    this.rig.updateFromSnapshot(this.engine.getSnapshot(), 0.016, 0);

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
      this.cancelPointerDrag();
      if (document.pointerLockElement === this.renderer?.domElement) {
        document.exitPointerLock?.();
      }
    }
  }

  public setClipboardOpen(open: boolean): void {
    this.clipboardOpen = open;
    if (open) {
      this.keys = {};
      this.cancelPointerDrag();
      if (document.pointerLockElement === this.renderer?.domElement) {
        document.exitPointerLock?.();
      }
    }
  }

  public setInspectionOpen(open: boolean): void {
    this.inspectionOpen = open;
    this.renderClock.reset();
    if (open) {
      this.keys = {};
      this.cancelPointerDrag();
      this.clearHighlights();
      this.hovered = null;
      this.callbacks.onHoverChange(null);
      if (document.pointerLockElement === this.renderer?.domElement) {
        document.exitPointerLock?.();
      }
    }
  }

  public exitZoom(): void {
    if (!this.activeZoom) return;
    this.activeZoom = null;
    this.returningFromZoom = true;
    this.zoomPanY = 0;
    this.loupeActive = false;
    this.loupeDragging = false;
    this.callbacks.onZoomChange(null);
  }

  public isZoomed(): boolean {
    return this.activeZoom !== null;
  }

  public captureMouse(): void {
    if (!this.renderer || this.pointerLocked || this.paused || this.inspectionOpen
      || this.activeZoom || this.returningFromZoom || this.clipboardOpen) return;
    try {
      void this.renderer.domElement.requestPointerLock?.()?.catch?.(() => {
        // Drag-to-look remains available if the browser denies Pointer Lock.
      });
    } catch {
      // Some browsers throw when Pointer Lock is unavailable.
    }
  }

  public releaseMouse(): boolean {
    if (!this.pointerLocked) return false;
    document.exitPointerLock?.();
    return true;
  }

  public setLoupeState(
    active: boolean,
    screenX: number,
    screenY: number,
    magnification: number,
    diameterPx = 232,
  ): void {
    this.loupeActive = active;
    this.loupeScreenX = screenX;
    this.loupeScreenY = screenY;
    this.loupeMag = THREE.MathUtils.clamp(magnification, 1.5, 6.0);
    this.loupeDiameterPx = Math.max(96, Math.round(diameterPx));
  }

  public setLoupeDragging(dragging: boolean): void {
    this.loupeDragging = dragging;
  }

  private isFixedDetailZoom(item: InteractableHandle | null): boolean {
    return item !== null && (item.kind === 'venturi_hg' || item.kind === 'piezo');
  }

  private getDetailZoomDist(item: InteractableHandle): number {
    const base = item.zoomDist ?? 0.30;
    const minD = item.zoomMinDist ?? Math.max(0.16, base * 0.62);
    return Math.min(base, minD + 0.05);
  }

  public adjustZoomDistance(deltaM: number): void {
    if (!this.activeZoom || this.isFixedDetailZoom(this.activeZoom)) return;
    const base = this.activeZoom.zoomDist ?? 0.30;
    const minD = this.activeZoom.zoomMinDist ?? Math.max(0.14, base * 0.55);
    const maxD = this.activeZoom.zoomMaxDist ?? Math.max(base * 1.45, 0.62);
    this.zoomDistCurrent = THREE.MathUtils.clamp(this.zoomDistCurrent + deltaM, minD, maxD);
  }

  public setZoomPreset(mode: 'full' | 'detail'): void {
    if (!this.activeZoom || this.isFixedDetailZoom(this.activeZoom)) return;
    const base = this.activeZoom.zoomDist ?? 0.30;
    if (mode === 'full') {
      this.zoomDistCurrent = this.activeZoom.zoomFullDist ?? Math.max(base * 1.35, 0.58);
      this.zoomPanY = this.activeZoom.zoomFullOffsetY ?? 0;
    } else {
      this.zoomDistCurrent = this.getDetailZoomDist(this.activeZoom);
      this.zoomPanY = 0;
    }
  }

  private isTypingInInput(): boolean {
    const el = document.activeElement;
    if (!el) return false;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement).isContentEditable;
  }

  private cancelPointerDrag(): void {
    this.dragPointerId = null;
    this.draggingLook = false;
    this.draggingValve = null;
    this.lockedLookDelta.set(0, 0);
  }

  private onWindowBlur = (): void => {
    this.keys = {};
    this.cancelPointerDrag();
    if (this.pointerLocked) document.exitPointerLock?.();
  };

  private onFocusIn = (e: FocusEvent): void => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const tag = target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
      this.keys = {};
      this.cancelPointerDrag();
    }
  };

  private bindEvents(): void {
    const canvas = this.renderer.domElement;

    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('focusin', this.onFocusIn);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerCancel);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('gesturestart', this.onGestureBlock, { passive: false });
    canvas.addEventListener('gesturechange', this.onGestureBlock, { passive: false });
    canvas.addEventListener('webglcontextlost', this.onContextLost);
  }

  private unbindEvents(): void {
    const canvas = this.renderer?.domElement;
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('focusin', this.onFocusIn);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    if (canvas) {
      canvas.removeEventListener('pointerdown', this.onPointerDown);
      canvas.removeEventListener('wheel', this.onWheel);
      canvas.removeEventListener('gesturestart', this.onGestureBlock);
      canvas.removeEventListener('gesturechange', this.onGestureBlock);
      canvas.removeEventListener('webglcontextlost', this.onContextLost);
    }
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerCancel);
  }

  private onGestureBlock = (e: Event): void => {
    if (this.isFixedDetailZoom(this.activeZoom)) {
      e.preventDefault();
    }
  };

  private onContextLost = (e: Event): void => {
    e.preventDefault();
    this.callbacks.onWebGLError?.('El contexto WebGL se interrumpió. Recarga para continuar.');
  };

  private onResize = (): void => {
    if (!this.renderer || !this.camera) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.applyCameraProjectionOffset();
    if (this.renderer.domElement.parentNode === this.container) this.renderer.setSize(w, h, false);
  };

  private onPointerLockChange = (): void => {
    this.freeLookPosition = null;
    this.pointerLocked = document.pointerLockElement === this.renderer?.domElement;
    this.cancelPointerDrag();
    // Pointer Lock can emit a recentering delta when the browser captures the cursor.
    this.ignoreLockedMotionUntil = this.pointerLocked ? performance.now() + LOCK_SETTLE_MS : 0;
    this.callbacks.onPointerLockChange(this.pointerLocked);
    if (this.pointerLocked) {
      this.pointerNdc.set(0, 0);
      this.pointerScreen.set(window.innerWidth / 2, window.innerHeight / 2);
    }
    this.performRaycast(true);
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.isFixedDetailZoom(this.activeZoom) && (e.ctrlKey || e.metaKey)) {
      if (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_' || e.key === '0') {
        e.preventDefault();
        return;
      }
    }
    if (this.paused || this.inspectionOpen || this.isTypingInInput()) return;
    if (this.clipboardOpen && !this.activeZoom) return;
    this.keys[e.code] = true;
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys[e.code] = false;
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (this.paused || this.inspectionOpen) return;
    this.audio.unlock();

    if (e.button !== 0) return;

    // If zoomed in: when loupe is active, only clicking OUTSIDE the instrument (and not dragging loupe) exits zoom
    if (this.activeZoom) {
      if (this.loupeDragging) return;
      if (this.loupeActive) {
        this.updatePointerCoords(e);
        this.raycaster.setFromCamera(this.pointerNdc, this.camera);
        this.raycaster.far = INTERACT_DISTANCE;
        const hits = this.raycaster.intersectObject(this.activeZoom.collider, false);
        if (hits.length > 0) {
          return;
        }
      }
      this.exitZoom();
      return;
    }

    if (this.clipboardOpen || this.dragPointerId !== null) return;

    this.dragPointerId = e.pointerId;
    this.lastPointerPos.set(e.clientX, e.clientY);
    this.pointerMovedDist = 0;

    // Update immediate raycast so hovering + clicking is responsive
    this.updatePointerCoords(e);
    this.performRaycast(true);

    // If aiming directly at an operable valve, distinguish short click (open detail view) from drag (adjust in 3D)
    if (
      this.hovered &&
      (this.hovered.kind === 'discharge_valve' ||
        this.hovered.kind === 'feed_valve' ||
        this.hovered.kind === 'drain_valve')
    ) {
      this.draggingValve = this.hovered;
      this.valveDragDist = 0;
      this.valveDidDrag = false;
      return;
    }

    // If already pointer-locked, left click immediately interacts with the aimed target
    if (this.pointerLocked && this.hovered) {
      this.activateInteractable(this.hovered);
      return;
    }

    // A background click captures the mouse for continuous viewing.
    if (!this.pointerLocked) {
      if (this.hovered) this.draggingLook = true;
      else this.captureMouse();
    }
  };

  private onPointerCancel = (e: PointerEvent): void => {
    if (e.pointerId === this.dragPointerId) this.cancelPointerDrag();
  };

  private rotateView(dx: number, dy: number): void {
    this.yaw -= dx;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy, -MAX_LOOK_PITCH, MAX_LOOK_PITCH);
  }

  private onPointerMove = (e: PointerEvent): void => {
    if (this.paused || this.inspectionOpen) return;
    if (this.dragPointerId !== null) {
      if (e.pointerId !== this.dragPointerId) return;
      if ((e.buttons & 1) === 0) this.cancelPointerDrag();
    }
    if (this.draggingValve) {
      if (this.pointerLocked && performance.now() < this.ignoreLockedMotionUntil) return;
      const dx = this.pointerLocked ? e.movementX : e.clientX - this.lastPointerPos.x;
      const dy = this.pointerLocked ? e.movementY : e.clientY - this.lastPointerPos.y;
      this.lastPointerPos.set(e.clientX, e.clientY);
      this.valveDragDist += Math.hypot(dx, dy);

      if (this.draggingValve.kind === 'drain_valve') {
        if (!this.valveDidDrag && this.valveDragDist >= 10) {
          this.valveDidDrag = true;
          const nowOpen = this.engine.toggleDrainValve();
          this.audio.playDrainToggle(nowOpen);
          this.callbacks.onDrainToggled?.(nowOpen);
          this.performRaycast(true);
        }
        return;
      }

      if (this.valveDragDist >= 6) {
        this.valveDidDrag = true;
        const delta = (dx - dy * 0.5) * 0.0022;
        this.adjustValve(this.draggingValve.kind, delta);
      }
      return;
    }

    if (this.pointerLocked && !this.activeZoom && !this.clipboardOpen) {
      if (performance.now() >= this.ignoreLockedMotionUntil
        && Number.isFinite(e.movementX) && Number.isFinite(e.movementY)) {
        this.lockedLookDelta.x += e.movementX * LOCK_LOOK_SENSITIVITY;
        this.lockedLookDelta.y += e.movementY * LOCK_LOOK_SENSITIVITY;
      }
      return;
    }

    if (e.pointerType === 'mouse' && !this.activeZoom && !this.clipboardOpen) {
      const previous = this.freeLookPosition;
      this.freeLookPosition = { x: e.clientX, y: e.clientY };
      if (previous) {
        const dx = THREE.MathUtils.clamp(e.clientX - previous.x, -150, 150);
        const dy = THREE.MathUtils.clamp(e.clientY - previous.y, -150, 150);
        this.rotateView(dx * LOCK_LOOK_SENSITIVITY, dy * LOCK_LOOK_SENSITIVITY);
      }
      this.performRaycast(false);
      return;
    }

    if (!this.activeZoom && !this.clipboardOpen) {
      this.updatePointerCoords(e);
      this.performRaycast(false);
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (e.button !== 0 || e.pointerId !== this.dragPointerId) return;
    this.dragPointerId = null;
    if (this.draggingValve) {
      const targetValve = this.draggingValve;
      const didDrag = this.valveDidDrag;
      this.draggingValve = null;
      this.valveDidDrag = false;
      this.valveDragDist = 0;

      // Short click without dragging opens the dedicated valve detail split view
      if (!didDrag) {
        this.openValveInspection(targetValve);
      }
      return;
    }

    if (this.draggingLook) {
      this.draggingLook = false;
      // Treat minimal movement as a clean click
      if (this.pointerMovedDist < LOOK_DRAG_THRESHOLD_PX) {
        this.updatePointerCoords(e);
        this.performRaycast(true);
        if (this.hovered) {
          this.activateInteractable(this.hovered);
        }
      }
    }
  };

  private onWheel = (e: WheelEvent): void => {
    if (this.paused || this.inspectionOpen) return;
    this.audio.unlock();

    // When zoomed into an instrument:
    // - Plain wheel pans vertically along the scale (unchanged)
    // - Shift + wheel with active loupe changes magnification
    // - Shift/Ctrl + wheel without loupe adjusts camera zoom distance
    if (this.activeZoom) {
      e.preventDefault();
      if (this.loupeActive && e.shiftKey && this.callbacks.onLoupeMagStep) {
        this.callbacks.onLoupeMagStep(e.deltaY < 0 ? 1 : -1);
      } else if (this.isFixedDetailZoom(this.activeZoom)) {
        // Locked fixed-detail view for Venturi Hg manometer & piezometers:
        // block pinch/ctrl zoom gestures and allow vertical scale panning only.
        if (e.ctrlKey) return;
        const nextPan = this.zoomPanY - Math.sign(e.deltaY) * 0.025;
        if (
          this.activeZoom.zoomMinWorldY !== undefined &&
          this.activeZoom.zoomMaxWorldY !== undefined &&
          this.activeZoom.zoomTarget
        ) {
          const baseTargetY = this.activeZoom.getDynamicZoomY
            ? this.activeZoom.getDynamicZoomY()
            : this.activeZoom.zoomTarget.y;
          const minPan = this.activeZoom.zoomMinWorldY - baseTargetY;
          const maxPan = this.activeZoom.zoomMaxWorldY - baseTargetY;
          this.zoomPanY = THREE.MathUtils.clamp(nextPan, minPan, maxPan);
        } else {
          this.zoomPanY = THREE.MathUtils.clamp(nextPan, -0.35, 0.35);
        }
      } else if (e.ctrlKey || e.shiftKey) {
        this.adjustZoomDistance(Math.sign(e.deltaY) * 0.075);
      } else {
        const nextPan = this.zoomPanY - Math.sign(e.deltaY) * 0.025;
        if (
          this.activeZoom.zoomMinWorldY !== undefined &&
          this.activeZoom.zoomMaxWorldY !== undefined &&
          this.activeZoom.zoomTarget
        ) {
          const baseTargetY = this.activeZoom.getDynamicZoomY
            ? this.activeZoom.getDynamicZoomY()
            : this.activeZoom.zoomTarget.y;
          const minPan = this.activeZoom.zoomMinWorldY - baseTargetY;
          const maxPan = this.activeZoom.zoomMaxWorldY - baseTargetY;
          this.zoomPanY = THREE.MathUtils.clamp(nextPan, minPan, maxPan);
        } else {
          this.zoomPanY = THREE.MathUtils.clamp(nextPan, -0.35, 0.35);
        }
      }
      return;
    }

    if (this.clipboardOpen || this.isTypingInInput()) return;

    if (!this.pointerLocked) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.pointerScreen.set(e.clientX, e.clientY);
    }

    this.performRaycast(true);
    if (
      this.hovered &&
      (this.hovered.kind === 'discharge_valve' || this.hovered.kind === 'feed_valve')
    ) {
      e.preventDefault();
      const step = e.shiftKey ? 0.006 : 0.025;
      const delta = -Math.sign(e.deltaY) * step;
      this.adjustValve(this.hovered.kind, delta);
    } else if (this.hovered && this.hovered.kind === 'drain_valve') {
      e.preventDefault();
      const wantOpen = e.deltaY < 0;
      if (this.engine.drainValveOpen !== wantOpen) {
        const nowOpen = this.engine.toggleDrainValve();
        this.audio.playDrainToggle(nowOpen);
        this.callbacks.onDrainToggled?.(nowOpen);
        this.performRaycast(true);
      }
    }
  };

  private adjustValve(kind: InteractableKind, delta: number): void {
    if (Math.abs(delta) < 1e-5) return;
    const dir: 'open' | 'close' = delta > 0 ? 'open' : 'close';
    if (kind === 'discharge_valve') {
      const prev = this.engine.dischargeValve;
      const next = THREE.MathUtils.clamp(prev + delta, 0, 1);
      if (Math.abs(next - prev) > 1e-4) {
        this.engine.setDischargeValve(next);
        this.audio.playValveTurn(dir, next);
        if ((next <= 1e-4 && prev > 1e-4) || (next >= 1 - 1e-4 && prev < 1 - 1e-4)) {
          this.audio.playValveStopClack(next >= 0.5 ? 'open' : 'closed');
        }
      } else if ((prev <= 1e-4 && delta < 0) || (prev >= 1 - 1e-4 && delta > 0)) {
        this.audio.playValveStopClack(prev >= 0.5 ? 'open' : 'closed');
      }
    } else if (kind === 'feed_valve') {
      const prev = this.engine.feedValve;
      const next = THREE.MathUtils.clamp(prev + delta, 0, 1);
      if (Math.abs(next - prev) > 1e-4) {
        this.engine.setFeedValve(next);
        this.audio.playValveTurn(dir, next);
        if ((next <= 1e-4 && prev > 1e-4) || (next >= 1 - 1e-4 && prev < 1 - 1e-4)) {
          this.audio.playValveStopClack(next >= 0.5 ? 'open' : 'closed');
        }
      } else if ((prev <= 1e-4 && delta < 0) || (prev >= 1 - 1e-4 && delta > 0)) {
        this.audio.playValveStopClack(prev >= 0.5 ? 'open' : 'closed');
      }
    }
  }

  private openValveInspection(item: InteractableHandle): void {
    if (
      item.kind !== 'discharge_valve' &&
      item.kind !== 'feed_valve' &&
      item.kind !== 'drain_valve' &&
      item.kind !== 'gate_valve'
    ) {
      return;
    }
    if (!item.valvePreview || !this.bench || !this.panorama) return;
    this.clearHighlights();
    this.hovered = null;
    this.callbacks.onHoverChange(null);
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }
    this.callbacks.onValveInspect?.({
      id: item.id,
      kind: item.kind,
      label: item.label,
      model: item.valvePreview,
      bench: this.bench,
      room: this.rig.room,
      renderer: this.renderer,
      environment: this.scene.environment,
      environmentIntensity: this.scene.environmentIntensity,
      software: this.isSoftwareGl,
    });
  }

  private activateInteractable(item: InteractableHandle): void {
    if (
      item.kind === 'discharge_valve' ||
      item.kind === 'feed_valve' ||
      item.kind === 'drain_valve' ||
      item.kind === 'gate_valve'
    ) {
      this.openValveInspection(item);
      return;
    }

    if (item.kind === 'hose' && item.hoseId) {
      const res = this.engine.purgeHose(item.hoseId, 0.36);
      const faultAfter = this.engine.bubbleFaults.find((f) => f.hoseId === item.hoseId);
      const progress = faultAfter ? faultAfter.purgeProgress : 1;
      this.rig.triggerHoseShake(item.hoseId, res.moved, res.cleared);
      this.audio.playPurgeTap(res.moved, res.cleared, progress);
      this.performRaycast(true);
      return;
    }

    // Instrument close-up zoom
    if (item.zoomTarget && item.zoomNormal) {
      this.activeZoom = item;
      this.returningFromZoom = false;
      if (this.isFixedDetailZoom(item)) {
        // Enter directly into fixed Detail framing for Venturi Hg manometer and piezometers P1–P12
        this.zoomPanY = 0;
        this.zoomDistCurrent = this.getDetailZoomDist(item);
      } else {
        this.zoomPanY = 0;
        this.zoomDistCurrent = item.zoomDist ?? 0.30;
      }
      this.clearHighlights();
      this.hovered = null;
      this.callbacks.onHoverChange(null);

      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }

      if (this.isFixedDetailZoom(item)) {
        this.updateCamera(0, true);
        this.renderClock.reset();
      }
      this.callbacks.onZoomChange({
        id: item.id,
        kind: item.kind,
        label: item.label,
        piezoIndex: item.piezoIndex,
      });
    }
  }

  private updatePointerCoords(e: PointerEvent): void {
    if (this.pointerLocked || e.pointerType === 'mouse') {
      this.pointerNdc.set(0, 0);
      this.pointerScreen.set(window.innerWidth / 2, window.innerHeight / 2);
      return;
    }
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.pointerScreen.set(e.clientX, e.clientY);
  }

  private resolveInteractable(obj: THREE.Object3D | null): InteractableHandle | null {
    let curr: THREE.Object3D | null = obj;
    while (curr) {
      if (curr.userData?.interactable === true && typeof curr.userData.interactableId === 'string') {
        return this.interactableById.get(curr.userData.interactableId) ?? null;
      }
      curr = curr.parent;
    }
    return null;
  }

  private clearHighlights(): void {
    this.highlightedMeshes.forEach((origColor, mesh) => {
      const mat = (Array.isArray(mesh.material) ? mesh.material[4] : mesh.material) as THREE.MeshStandardMaterial | undefined;
      if (mat && mat.emissive) {
        mat.emissive.copy(origColor);
      }
    });
    this.highlightedMeshes.clear();
  }

  private applyHighlight(item: InteractableHandle, tintHex: number): void {
    this.clearHighlights();
    for (const mesh of item.highlightMeshes) {
      const mat = (Array.isArray(mesh.material) ? mesh.material[4] : mesh.material) as THREE.MeshStandardMaterial | undefined;
      if (mat && mat.emissive) {
        this.highlightedMeshes.set(mesh, mat.emissive.clone());
        mat.emissive.setHex(tintHex);
      }
    }
  }

  private performRaycast(force: boolean): void {
    const now = performance.now();

    if (this.activeZoom || this.clipboardOpen || this.paused || this.inspectionOpen) {
      if (this.hovered) {
        this.hovered = null;
        this.lastHoverFaulty = false;
        this.clearHighlights();
        this.callbacks.onHoverChange(null);
      }
      return;
    }

    if (this.pointerLocked) {
      this.pointerNdc.set(0, 0);
      this.pointerScreen.set(window.innerWidth / 2, window.innerHeight / 2);
    }

    if (!force) {
      const interval = now - this.lastRaycastMs;
      if (interval < 40) return;
      // Refresh stationary hover occasionally for changing hoses and valve states.
      if (interval < 250 &&
        this.lastRaycastPosition.equals(this.camera.position) &&
        this.lastRaycastRotation.equals(this.camera.quaternion) &&
        this.lastRaycastPointer.equals(this.pointerNdc) &&
        this.lastRaycastProjection.equals(this.camera.projectionMatrix)) return;
    }
    this.lastRaycastMs = now;
    this.lastRaycastPosition.copy(this.camera.position);
    this.lastRaycastRotation.copy(this.camera.quaternion);
    this.lastRaycastPointer.copy(this.pointerNdc);
    this.lastRaycastProjection.copy(this.camera.projectionMatrix);
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    this.raycaster.far = INTERACT_DISTANCE;

    // Intersect scene hierarchy so non-interactable pipes, frame, tanks & walls block targets behind them
    // and resolve child meshes (handwheels, threads, clamps, boards, hoses) via parent-chain userData.interactable
    const hits = this.raycaster.intersectObjects(this.scene.children, true);

    let found: InteractableHandle | null = null;
    if (hits.length > 0 && hits[0].distance <= INTERACT_DISTANCE) {
      found = this.resolveInteractable(hits[0].object);
    }

    const label = found?.label ?? '';
    let hint = found?.actionHint ?? '';
    let isFaultyHose = false;

    if (found?.kind === 'hose' && found.hoseId) {
      const fault = this.engine.getFaultForHose(found.hoseId);
      if (fault) {
        isFaultyHose = true;
        hint = 'Burbuja atrapada — clic repetido para purgar';
      } else {
        hint = 'Sin aire visible — clic para golpear manguera';
      }
    } else if (found?.kind === 'drain_valve') {
      hint = this.engine.drainValveOpen
        ? 'Abierta (vaciando) — clic para detalle · arrastra o rueda para cerrar'
        : 'Cerrada (aforando) — clic para detalle · arrastra o rueda para abrir';
    }

    const targetChanged = found !== this.hovered;
    const visualChanged =
      targetChanged ||
      isFaultyHose !== this.lastHoverFaulty ||
      this.pointerLocked !== this.lastHoverLocked ||
      (!this.pointerLocked &&
        found !== null &&
        (Math.abs(this.pointerScreen.x - this.lastHoverScreenX) > 2 ||
          Math.abs(this.pointerScreen.y - this.lastHoverScreenY) > 2));

    if (targetChanged || (found && isFaultyHose !== this.lastHoverFaulty)) {
      this.hovered = found;
      if (found) {
        this.applyHighlight(found, isFaultyHose ? 0x5c3610 : 0x1b3b5a);
      } else {
        this.clearHighlights();
      }
    }

    if (visualChanged) {
      this.lastHoverFaulty = isFaultyHose;
      this.lastHoverLocked = this.pointerLocked;
      this.lastHoverScreenX = this.pointerScreen.x;
      this.lastHoverScreenY = this.pointerScreen.y;

      if (found) {
        this.callbacks.onHoverChange({
          id: found.id,
          kind: found.kind,
          label,
          hint,
          isFaultyHose,
          screenX: this.pointerScreen.x,
          screenY: this.pointerScreen.y,
          pointerLocked: this.pointerLocked,
        });
      } else {
        this.callbacks.onHoverChange(null);
      }
    }
  }

  private updateMovement(dt: number): void {
    if (this.paused || this.activeZoom || this.clipboardOpen || this.inspectionOpen) return;

    const forwardInput =
      (this.keys['KeyW'] || this.keys['ArrowUp'] ? 1 : 0) -
      (this.keys['KeyS'] || this.keys['ArrowDown'] ? 1 : 0);
    const strafeInput =
      (this.keys['KeyD'] || this.keys['ArrowRight'] ? 1 : 0) -
      (this.keys['KeyA'] || this.keys['ArrowLeft'] ? 1 : 0);

    if (forwardInput === 0 && strafeInput === 0) return;

    const speed = this.keys['ShiftLeft'] || this.keys['ShiftRight'] ? 2.55 : 1.75;
    this.moveForward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.moveRight.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    this.moveDelta
      .set(0, 0, 0)
      .addScaledVector(this.moveForward, forwardInput)
      .addScaledVector(this.moveRight, strafeInput);

    if (this.moveDelta.lengthSq() > 0) {
      this.moveDelta.normalize().multiplyScalar(speed * dt);
    }

    // Separate X and Z collision resolution for smooth sliding along the hydraulic bench
    this.nextPos.copy(this.playerPos);
    this.nextPos.x = THREE.MathUtils.clamp(
      this.playerPos.x + this.moveDelta.x,
      this.roomBounds.minX,
      this.roomBounds.maxX,
    );
    if (!this.collidesWithRig(this.nextPos)) {
      this.playerPos.x = this.nextPos.x;
    }

    this.nextPos.copy(this.playerPos);
    this.nextPos.z = THREE.MathUtils.clamp(
      this.playerPos.z + this.moveDelta.z,
      this.roomBounds.minZ,
      this.roomBounds.maxZ,
    );
    if (!this.collidesWithRig(this.nextPos)) {
      this.playerPos.z = this.nextPos.z;
    }
    this.playerPos.y = this.eyeHeight;
  }

  private collidesWithRig(pos: THREE.Vector3): boolean {
    const pad = 0.28;
    for (const box of this.rig.colliderBoxes) {
      if (
        pos.x >= box.min.x - pad &&
        pos.x <= box.max.x + pad &&
        pos.z >= box.min.z - pad &&
        pos.z <= box.max.z + pad
      ) {
        return true;
      }
    }
    return false;
  }

  private applyCameraProjectionOffset(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    if (this.zoomViewOffsetFrac > 0.002) {
      // Shift view offset right so the targeted 3D instrument appears neatly centered on the LEFT half
      // while the physical clipboard occupies the RIGHT half!
      this.camera.setViewOffset(w, h, Math.round(w * this.zoomViewOffsetFrac), 0, w, h);
    } else {
      this.camera.clearViewOffset();
    }
    this.camera.fov = this.currentFov;
    this.camera.updateProjectionMatrix();
  }

  private isDescendantOf(obj: THREE.Object3D, ancestor: THREE.Object3D | null): boolean {
    if (!ancestor) return false;
    let curr: THREE.Object3D | null = obj;
    while (curr) {
      if (curr === ancestor) return true;
      curr = curr.parent;
    }
    return false;
  }

  private computeSafeTelephotoDist(
    item: InteractableHandle,
    targetPos: THREE.Vector3,
    normal: THREE.Vector3,
    refDist: number,
  ): number {
    const desiredDist = refDist * ZOOM_TELE_DIST_SCALE;

    // 1. Analytical clearance from the laboratory walls.
    let safeDist = desiredDist;
    if (Math.abs(normal.x) > 1e-4) {
      const wallX = normal.x > 0 ? LAB_BOUNDS.maxX - 0.2 : LAB_BOUNDS.minX + 0.2;
      const wallDistX = (wallX - targetPos.x) / normal.x;
      if (wallDistX > 0.12) safeDist = Math.min(safeDist, wallDistX);
    }
    if (Math.abs(normal.z) > 1e-4) {
      const wallZ = normal.z > 0 ? LAB_BOUNDS.maxZ - 0.2 : LAB_BOUNDS.minZ + 0.2;
      const wallDistZ = (wallZ - targetPos.z) / normal.z;
      if (wallDistZ > 0.12) safeDist = Math.min(safeDist, wallDistZ);
    }

    // 2. Raycast along +normal from just in front of the scale to catch intermediate opaque obstacles
    //    (structural frame posts, perpendicular pipes, tanks, or opposing piezometer boards)
    const rayStartOffset = 0.048;
    this.tmpObstacleOrigin.copy(targetPos).addScaledVector(normal, rayStartOffset);
    this.obstacleRaycaster.set(this.tmpObstacleOrigin, normal);
    this.obstacleRaycaster.near = 0.005;
    this.obstacleRaycaster.far = safeDist + 0.12;

    const instrumentRoot = item.collider.parent ?? item.collider;
    const hits = this.obstacleRaycaster.intersectObjects(this.scene.children, true);
    for (let i = 0; i < hits.length; i++) {
      const hit = hits[i];
      if (this.isDescendantOf(hit.object, instrumentRoot)) continue;
      const mesh = hit.object as THREE.Mesh;
      if (!mesh.isMesh) continue;
      const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (!mat || !mat.visible || mat.transparent) continue;

      const maxBeforeObstacle = rayStartOffset + hit.distance - 0.12;
      if (maxBeforeObstacle > 0.14) {
        safeDist = Math.min(safeDist, maxBeforeObstacle);
      }
      break;
    }

    return Math.max(0.14, safeDist);
  }

  private updateCamera(dt: number, snap = false): void {
    if (this.activeZoom && this.activeZoom.zoomTarget && this.activeZoom.zoomNormal) {
      const targetY = this.activeZoom.getDynamicZoomY
        ? this.activeZoom.getDynamicZoomY()
        : this.activeZoom.zoomTarget.y;

      this.tmpTargetPos.set(
        this.activeZoom.zoomTarget.x,
        targetY + this.zoomPanY,
        this.activeZoom.zoomTarget.z,
      );

      const refDist = this.zoomDistCurrent;
      const normal = this.activeZoom.zoomNormal;
      if (
        this.cachedObstacleItem !== this.activeZoom ||
        Math.abs(refDist - this.cachedObstacleRefDist) > 0.002 ||
        Math.abs(this.tmpTargetPos.y - this.cachedObstacleTargetY) > 0.004
      ) {
        this.cachedObstacleItem = this.activeZoom;
        this.cachedObstacleRefDist = refDist;
        this.cachedObstacleTargetY = this.tmpTargetPos.y;
        this.cachedObstacleSafeDist = this.computeSafeTelephotoDist(
          this.activeZoom,
          this.tmpTargetPos,
          normal,
          refDist,
        );
      }

      const safeDist = this.cachedObstacleSafeDist;
      // Preserve identical framed height even if an obstacle shortens the telephoto pullback distance
      const targetFov = THREE.MathUtils.clamp(
        THREE.MathUtils.radToDeg(2 * Math.atan((refDist / safeDist) * ZOOM_REF_HALF_TAN)),
        ZOOM_TELE_FOV_DEG,
        46,
      );

      this.tmpCamGoal
        .copy(this.tmpTargetPos)
        .addScaledVector(normal, safeDist);
      // Enforce minimum height above floor so 0 cm AFORO readings never graze or clip the floor
      this.tmpCamGoal.y = Math.max(0.10, this.tmpCamGoal.y);

      // Frame the first reading immediately. Keep smoothing for wheel-driven panning.
      const blend = snap ? 1 : 1 - Math.exp(-9 * dt);
      this.camera.position.lerp(this.tmpCamGoal, blend);
      this.tmpLookMat.lookAt(this.camera.position, this.tmpTargetPos, this.upVec);
      this.tmpGoalQuat.setFromRotationMatrix(this.tmpLookMat);
      this.camera.quaternion.slerp(this.tmpGoalQuat, blend);
      this.currentFov = THREE.MathUtils.lerp(this.currentFov, targetFov, blend);
      const cw = Math.max(1, this.container.clientWidth);
      const clipOccW = Math.min(540, cw * 0.48) + 16;
      const targetOffsetFrac = THREE.MathUtils.clamp(clipOccW / (2 * cw), 0.16, 0.26);
      this.zoomViewOffsetFrac = THREE.MathUtils.lerp(this.zoomViewOffsetFrac, targetOffsetFrac, blend);
      this.applyCameraProjectionOffset();
    } else if (this.returningFromZoom) {
      const k = 10.0;
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, this.playerPos.x, k, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, this.playerPos.y, k, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, this.playerPos.z, k, dt);

      this.tmpEuler.set(this.pitch, this.yaw, 0, 'YXZ');
      this.tmpGoalQuat.setFromEuler(this.tmpEuler);
      this.camera.quaternion.slerp(this.tmpGoalQuat, 1 - Math.exp(-k * dt));

      this.currentFov = THREE.MathUtils.damp(this.currentFov, 58, k, dt);
      this.zoomViewOffsetFrac = THREE.MathUtils.damp(this.zoomViewOffsetFrac, 0, k, dt);
      this.applyCameraProjectionOffset();

      if (
        this.camera.position.distanceToSquared(this.playerPos) < 0.0004 &&
        Math.abs(this.currentFov - 58) < 0.25
      ) {
        this.returningFromZoom = false;
        this.camera.position.copy(this.playerPos);
        this.currentFov = 58;
        this.zoomViewOffsetFrac = 0;
        this.applyCameraProjectionOffset();
      }
    } else {
      this.camera.position.copy(this.playerPos);
      this.tmpEuler.set(this.pitch, this.yaw, 0, 'YXZ');
      this.camera.quaternion.setFromEuler(this.tmpEuler);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.destroyed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = requestAnimationFrame(cb);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private ensureLoupeRenderTarget(): THREE.WebGLRenderTarget | null {
    if (!this.renderer || !this.loupeCompositeMat) return null;
    const dpr = this.renderer.getPixelRatio();
    const desiredSize = Math.min(1024, Math.max(128, Math.round(this.loupeDiameterPx * dpr)));
    if (this.loupeRT && this.loupeRTSize === desiredSize) {
      return this.loupeRT;
    }
    if (this.loupeRT) {
      this.loupeRT.dispose();
    }
    const useHalfFloat =
      !this.isSoftwareGl &&
      this.renderer.extensions.has('EXT_color_buffer_float') &&
      Boolean(this.renderer.extensions.get('EXT_color_buffer_float'));
    const maxSamples = this.isSoftwareGl ? 0 : Math.min(4, this.renderer.capabilities.maxSamples || 0);
    this.loupeRT = new THREE.WebGLRenderTarget(desiredSize, desiredSize, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: useHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      samples: maxSamples,
    });
    this.loupeRTSize = desiredSize;
    this.loupeCompositeMat.map = this.loupeRT.texture;
    this.loupeCompositeMat.needsUpdate = true;
    return this.loupeRT;
  }

  /**
   * Real second-pass optical magnifier: renders the scene perpendicularly to the instrument's
   * scale plane via an OrthographicCamera into a full-DPR WebGLRenderTarget (zero CSS scaling blur,
   * zero parallax), then composites a circular lens over the active viewport using setViewport/setScissor.
   */
  private renderOpticalLoupe(): void {
    if (!this.loupeActive || !this.activeZoom || !this.activeZoom.zoomTarget || !this.activeZoom.zoomNormal) {
      return;
    }
    const rt = this.ensureLoupeRenderTarget();
    if (!rt) return;

    const cw = Math.max(1, this.container.clientWidth);
    const ch = Math.max(1, this.container.clientHeight);
    // Render the exact screen crop at the requested optical magnification.
    const crop = this.loupeDiameterPx / this.loupeMag;
    const offsetX = this.camera.view?.enabled ? this.camera.view.offsetX : 0;
    const offsetY = this.camera.view?.enabled ? this.camera.view.offsetY : 0;
    this.loupeCamera.copy(this.camera);
    this.loupeCamera.setViewOffset(
      cw, ch,
      offsetX + this.loupeScreenX - crop / 2,
      offsetY + this.loupeScreenY - crop / 2,
      crop, crop,
    );
    this.loupeCamera.updateMatrixWorld();
    // Pass 1: Render perpendicular high-DPR optical magnification into offscreen RT
    const focusMeshes = this.activeZoom.focusMeshes;
    if (focusMeshes) {
      this.renderPiezoFocus(this.loupeCamera, focusMeshes, this.loupeDiameterPx, this.loupeDiameterPx, rt);
    } else {
      this.renderer.setRenderTarget(rt);
      this.renderer.clear();
      this.renderer.render(this.scene, this.loupeCamera);
      this.renderer.setRenderTarget(null);
    }

    // Pass 2: Composite crisp hardware-antialiased circular lens strictly inside setViewport/setScissor
    const d = this.loupeDiameterPx;
    const r = d * 0.5;
    const vx = this.loupeScreenX - r;
    const vy = ch - this.loupeScreenY - r;

    const sx = Math.max(0, Math.floor(vx));
    const sy = Math.max(0, Math.floor(vy));
    const sx2 = Math.min(cw, Math.ceil(vx + d));
    const sy2 = Math.min(ch, Math.ceil(vy + d));
    const sw = sx2 - sx;
    const sh = sy2 - sy;

    if (sw > 0 && sh > 0) {
      const prevAutoClear = this.renderer.autoClear;
      this.renderer.autoClear = false;
      this.renderer.setViewport(vx, vy, d, d);
      this.renderer.setScissor(sx, sy, sw, sh);
      this.renderer.setScissorTest(true);
      this.renderer.render(this.loupeCompositeScene, this.loupeCompositeCam);
      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, cw, ch);
      this.renderer.autoClear = prevAutoClear;
    }
  }

  private renderPiezoFocus(
    camera: THREE.Camera,
    station: THREE.Mesh[],
    width: number,
    height: number,
    output: THREE.WebGLRenderTarget | null,
  ): void {
    this.piezoFocusPass ??= new PiezoFocusPass(this.renderer);
    this.piezoFocusPass.render(this.scene, camera, station, width, height, output);
  }

  private tick = (now?: number): void => {
    if (this.destroyed) return;
    const tNow = now ?? performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (tNow - this.lastTimestamp) / 1000));
    this.lastTimestamp = tNow;

    if (!this.paused) {
      this.elapsedSec += dt;
      this.engine.step(dt);
      if (this.pointerLocked && !this.activeZoom && !this.clipboardOpen && !this.inspectionOpen) {
        this.lockedLookDelta.clampLength(0, MAX_LOCK_TURN_PER_SEC * dt);
        this.rotateView(this.lockedLookDelta.x, this.lockedLookDelta.y);
      }
      this.lockedLookDelta.set(0, 0);
      this.updateMovement(dt);
      this.updateCamera(dt);

      if (!this.activeZoom && !this.clipboardOpen && !this.inspectionOpen && !this.draggingValve && !this.draggingLook) {
        this.performRaycast(false);
      }

      const snap = this.engine.getSnapshot();
      this.rig.updateFromSnapshot(snap, dt, this.elapsedSec);

      // Spatial & flow-driven procedural Web Audio update
      const distToTank = this.camera.position.distanceTo(this.rig.dischargeTankWorldPos);
      const nearestFaultDist = this.rig.getNearestFaultDistance(this.camera.position, snap);
      this.audio.update({
        flowRateM3s: snap.flowRateFilteredM3s,
        dischargeFillRatio: snap.dischargeTankLevelM / Math.max(0.1, snap.dischargeTankHeightM),
        distToTankM: distToTank,
        nearestFaultDistM: nearestFaultDist,
        tankDriftM: snap.feedTankDriftM,
      });
    }

    if (!this.inspectionOpen && !document.hidden && this.renderClock.due(tNow)) {
      const fullDetail = !!this.activeZoom;
      this.benchDetail?.update(this.camera, this.renderer.domElement.height, fullDetail);
      const focusMeshes = this.activeZoom?.focusMeshes;
      if (focusMeshes) {
        this.renderPiezoFocus(this.camera, focusMeshes, this.container.clientWidth, this.container.clientHeight, null);
      } else {
        this.renderer.render(this.scene, this.camera);
      }
      this.renderOpticalLoupe();
    }

    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.unbindEvents();
    this.clearHighlights();
    if (document.pointerLockElement === this.renderer?.domElement) {
      document.exitPointerLock?.();
    }
    this.loupeRT?.dispose();
    this.loupeCompositeGeo?.dispose();
    this.loupeCompositeMat?.dispose();
    this.piezoFocusPass?.dispose();
    this.benchDetail?.dispose();
    this.rig?.dispose();
    if (this.bench) disposeBench(this.bench);
    if (this.room) disposeBench(this.room);
    this.panorama?.dispose();
    this.envRT?.dispose();
    if (this.renderer) {
      this.renderer.dispose();
      if (this.renderer.domElement.parentNode === this.container) {
        this.container.removeChild(this.renderer.domElement);
      }
    }
  }
}
