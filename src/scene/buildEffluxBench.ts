// Procedural PBR 3D bench for Practice 4: Tiempo de escurrimiento (IQO071 - UNMSM)
// Composite multi-part Three.js models (zero external .glb dependencies for the bench itself).
// Resolves PRACTICE_4_ANCHORS (30_ANCHORS_THREEJS contract) if present in room GLB, else uses verified fallbacks.
// Strict total diegesis: only physical 0-30 cm tank scales, tube tags (T1..T6), thermometer & geometry plaque.

import * as THREE from 'three';
import {
  EFFLUX_TANK_IDS,
  EFFLUX_TANKS,
  EFFLUX_TUBE_IDS,
  EFFLUX_TUBES,
  EffluxSimConfig,
  TankId,
  TubeId,
} from '../sim/efflux/config';
import { EffluxSnapshot } from '../sim/efflux/engine';
import { PRACTICE_4_ANCHORS } from '../sim/practices';

export type EffluxInteractableKind =
  | 'tank_select'
  | 'tank_scale'
  | 'fill_valve'
  | 'drain_valve'
  | 'tube_rack'
  | 'thermo_plaque';

export interface EffluxInteractable {
  id: string;
  kind: EffluxInteractableKind;
  label: string;
  hint: string;
  tankId?: TankId;
  tubeId?: TubeId;
  meshes: THREE.Mesh[];
  highlightMeshes: THREE.Mesh[];
  zoomTarget?: THREE.Vector3;
  zoomNormal?: THREE.Vector3;
  zoomDefaultDist?: number;
  zoomMinDist?: number;
  zoomMaxDist?: number;
  zoomPanMinY?: number;
  zoomPanMaxY?: number;
}

export interface EffluxBenchBuildResult {
  root: THREE.Group;
  playerSpawn: THREE.Vector3;
  benchCenterWorld: THREE.Vector3;
  interactables: EffluxInteractable[];
  colliderBoxes: THREE.Box3[];
  /** World Y of 0 cm mark on the tanks and visual height of 30 cm span */
  scaleZeroWorldY: number;
  scaleSpanM: number;
  updateFromSnapshot: (snap: EffluxSnapshot, dtSec: number, elapsedSec: number) => void;
  dispose: () => void;
}

function resolveAnchor(room: THREE.Group, name: string): THREE.Vector3 {
  const found = room.getObjectByName(name);
  if (found) {
    const out = new THREE.Vector3();
    found.getWorldPosition(out);
    return out;
  }
  const spec = PRACTICE_4_ANCHORS.find((a) => a.name === name);
  if (spec) {
    return new THREE.Vector3(...spec.fallbackWorldPos);
  }
  return new THREE.Vector3(4.2, 0, 1.45);
}

/** High-resolution 0-30 cm graduated scale strip for circular draining tanks (major marks every 5 cm) */
function createTankScaleTexture(tankLabel: string, maxAniso: number): THREE.CanvasTexture {
  const w = 320;
  const h = 1400;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Semi-translucent white ruler strip background with crisp dark frame
  ctx.fillStyle = '#f8f7f2';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, w - 8, h - 8);

  // Header & footer margins so 0..30 cm maps accurately to [padTop .. h - padBot]
  const padTop = 92;
  const padBot = 58;
  const usableH = h - padTop - padBot;

  // Top header title
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 26px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(tankLabel, w / 2, 38);
  ctx.font = 'bold 18px sans-serif';
  ctx.fillStyle = '#475569';
  ctx.fillText('ESCALA H (cm)', w / 2, 66);

  // Draw ticks every 0.2 cm (2 mm) from 0 to 30 cm
  const yForCm = (cm: number) => padTop + (1 - cm / 30) * usableH;

  for (let mm = 0; mm <= 300; mm += 2) {
    const cm = mm / 10;
    const y = yForCm(cm);
    const isMajor5 = mm % 50 === 0;
    const isCm = mm % 10 === 0;
    const isHalfCm = mm % 5 === 0;

    if (isMajor5) {
      // Bold red/crimson benchmark line across almost full width for timing crossings (30, 25, 20, 15, 10, 5, 0)
      ctx.strokeStyle = '#b91c1c';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(14, y);
      ctx.lineTo(140, y);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(w - 58, y);
      ctx.lineTo(w - 14, y);
      ctx.stroke();

      ctx.fillStyle = '#991b1b';
      ctx.font = 'bold 34px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${cm.toFixed(0)}`, w - 68, y + 12);
    } else if (isCm) {
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(14, y);
      ctx.lineTo(92, y);
      ctx.stroke();

      ctx.fillStyle = '#334155';
      ctx.font = 'bold 20px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`${cm.toFixed(0)}`, 102, y + 7);
    } else if (isHalfCm) {
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(14, y);
      ctx.lineTo(66, y);
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(14, y);
      ctx.lineTo(44, y);
      ctx.stroke();
    }
  }

  ctx.fillStyle = '#64748b';
  ctx.font = 'bold 16px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('ΔH = 5 cm por tramo', w / 2, h - 18);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

/** Small engraved brass/enamel badge texture */
function createTagTexture(title: string, subtitle: string, accentHex: string, maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 512, 192);
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 22, 192);
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 5;
  ctx.strokeRect(4, 4, 504, 184);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 54px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(title, 266, 86);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 28px monospace';
  ctx.fillText(subtitle, 266, 144);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

/** Wall-mounted thermometer + geometric inspection plaque (pure physical specs: T_agua, D_tank, d_tube, L_tube) */
function createThermoPlaqueTexture(waterTempC: number, maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  // Brushed enamel lab board
  ctx.fillStyle = '#f4f2eb';
  ctx.fillRect(0, 0, 1024, 1024);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 14;
  ctx.strokeRect(14, 14, 996, 996);

  // Header band
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(14, 14, 996, 108);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('IQO071 · PRÁCTICA 4 — TIEMPO DE ESCURRIMIENTO', 48, 66);
  ctx.fillStyle = '#93c5fd';
  ctx.font = '600 22px monospace';
  ctx.fillText('TERMÓMETRO DE AGUA Y DIMENSIONES GEOMÉTRICAS DEL EQUIPO', 48, 102);

  // Left side: Analog glass alcohol thermometer (10..40 °C)
  const thX = 110;
  const thTop = 185;
  const thBot = 875;
  const thH = thBot - thTop;

  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 4;
  ctx.fillRect(46, 150, 195, 815);
  ctx.strokeRect(46, 150, 195, 815);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 22px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('T_agua (°C)', 144, 178);

  // Glass stem background
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(thX - 10, thTop, 20, thH);

  // Red alcohol column up to waterTempC
  const tClamped = Math.max(10, Math.min(40, waterTempC));
  const frac = (tClamped - 10) / 30;
  const colTop = thBot - frac * thH;
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(thX - 6, colTop, 12, thBot - colTop + 26);

  // Red bulb
  ctx.beginPath();
  ctx.arc(thX, thBot + 34, 24, 0, Math.PI * 2);
  ctx.fillStyle = '#dc2626';
  ctx.fill();
  ctx.strokeStyle = '#991b1b';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Graduated ticks 10..40 °C
  for (let deg = 10; deg <= 40; deg += 1) {
    const y = thBot - ((deg - 10) / 30) * thH;
    const isMaj = deg % 5 === 0;
    ctx.strokeStyle = isMaj ? '#0f172a' : '#64748b';
    ctx.lineWidth = isMaj ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(thX + 14, y);
    ctx.lineTo(thX + (isMaj ? 42 : 28), y);
    ctx.stroke();
    if (isMaj) {
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 22px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`${deg}°`, thX + 48, y + 8);
    }
  }

  // Right side: Measured Tank & Tube physical dimensions (vernier caliper & tape reference)
  const rx = 278;
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('1. Tanques circulares (escala H: 0–30 cm)', rx, 190);

  // Tanks table
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(rx, 210, 700, 44);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 22px monospace';
  ctx.fillText('Tanque', rx + 16, 240);
  ctx.fillText('D_interno (cm)', rx + 195, 240);
  ctx.fillText('A_tanque (cm²)', rx + 440, 240);

  EFFLUX_TANK_IDS.forEach((tId, idx) => {
    const tk = EFFLUX_TANKS[tId];
    const y = 254 + idx * 46;
    ctx.fillStyle = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
    ctx.fillRect(rx, y, 700, 46);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(rx, y, 700, 46);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 22px monospace';
    ctx.fillText(tk.name, rx + 16, y + 31);
    ctx.fillText((tk.diameterM * 100).toFixed(2), rx + 215, y + 31);
    ctx.fillText((tk.areaM2 * 1e4).toFixed(2), rx + 460, y + 31);
  });

  // Tubes table
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText('2. Tubos de salida intercambiables (1–6)', rx, 446);

  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(rx, 466, 700, 44);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 21px monospace';
  ctx.fillText('Tubo', rx + 14, 496);
  ctx.fillText('d_int (mm)', rx + 135, 496);
  ctx.fillText('L (cm)', rx + 305, 496);
  ctx.fillText('Serie', rx + 445, 496);

  EFFLUX_TUBE_IDS.forEach((uId, idx) => {
    const tb = EFFLUX_TUBES[uId];
    const y = 510 + idx * 54;
    ctx.fillStyle = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
    ctx.fillRect(rx, y, 700, 54);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(rx, y, 700, 54);

    // Color swatch matching tube collar
    ctx.fillStyle = `#${tb.collarColorHex.toString(16).padStart(6, '0')}`;
    ctx.fillRect(rx + 8, y + 12, 12, 30);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 22px monospace';
    ctx.fillText(tb.name, rx + 28, y + 35);
    ctx.fillText((tb.diameterM * 1000).toFixed(2), rx + 150, y + 35);
    ctx.fillText((tb.lengthM * 100).toFixed(1), rx + 310, y + 35);
    ctx.font = '600 18px sans-serif';
    ctx.fillStyle = '#334155';
    ctx.fillText(uId <= 3 ? 'Varía Ø' : 'Igual Ø, varía L', rx + 445, y + 34);
  });

  // Water reference note at bottom
  ctx.fillStyle = '#1e293b';
  ctx.font = '600 20px monospace';
  ctx.fillText(`Agua a 20 °C: ρ = 998.29 kg/m³ · μ = 0.001003 kg/(m·s)`, rx, 886);
  ctx.fillStyle = '#475569';
  ctx.font = '19px sans-serif';
  ctx.fillText('Enrasar H₀ = 30.0 cm con llave cerrada antes de abrir descarga.', rx, 926);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

/** Builds a smooth concave meniscus LatheGeometry (DoubleSide + perimeter skirt) so zero gap appears from any angle */
function createConcaveMeniscusGeometry(radius: number, depth: number): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const r = t * radius;
    const y = depth * Math.pow(t, 2.8);
    pts.push(new THREE.Vector2(r, y));
  }
  // Short downward outer skirt to fuse seamlessly with open-ended cylinder wall
  pts.push(new THREE.Vector2(radius, -0.004));
  return new THREE.LatheGeometry(pts, 36);
}

/** Updates a parabolic jet mesh (cylindrical tube built around a ballistic curve) in place with zero GC */
class DynamicParabolicJet {
  public readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.BufferGeometry;
  private readonly radialSegs = 10;
  private readonly lengthSegs = 22;
  private readonly positions: Float32Array;
  private readonly normals: Float32Array;

  constructor(material: THREE.Material) {
    const ringCount = this.lengthSegs + 1;
    const vertCount = ringCount * (this.radialSegs + 1);
    this.positions = new Float32Array(vertCount * 3);
    this.normals = new Float32Array(vertCount * 3);
    const indices: number[] = [];

    for (let i = 0; i < this.lengthSegs; i++) {
      for (let j = 0; j < this.radialSegs; j++) {
        const a = i * (this.radialSegs + 1) + j;
        const b = (i + 1) * (this.radialSegs + 1) + j;
        const c = b + 1;
        const d = a + 1;
        indices.push(a, b, d, b, c, d);
      }
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('normal', new THREE.BufferAttribute(this.normals, 3));
    this.geometry.setIndex(indices);
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /**
   * Computes parabola from (startX, startY, startZ) with initial velocity (0, vy0, vz0) down to endY.
   * Returns impact Z coordinate in local bench space so splash ring tracks impact accurately.
   */
  public update(
    startX: number,
    startY: number,
    startZ: number,
    endY: number,
    vz0: number,
    vy0: number,
    baseRadius: number,
    shimmerPhase: number,
  ): number {
    const dropY = Math.max(0.04, startY - endY);
    const g = 9.81;
    // Solve 0.5*g*t^2 - vy0*t - dropY = 0 (vy0 is negative downward)
    const vDown = Math.max(0.05, -vy0);
    const tTotal = (-vDown + Math.sqrt(vDown * vDown + 2 * g * dropY)) / g;

    let vIdx = 0;
    for (let i = 0; i <= this.lengthSegs; i++) {
      const s = i / this.lengthSegs;
      const t = s * tTotal;
      const py = startY - vDown * t - 0.5 * g * t * t;
      const pz = startZ + vz0 * t;

      // Tangent along parabola (0, ty, tz)
      const ty = -(vDown + g * t);
      const tz = vz0;
      const tLen = Math.hypot(ty, tz) || 1;
      const nyBase = tz / tLen;
      const nzBase = -ty / tLen;

      // Slight vena-contracta thinning as jet accelerates downward + subtle surface shimmer
      const speedRatio = Math.sqrt(Math.max(0.25, Math.hypot(vDown, vz0) / Math.max(0.1, tLen)));
      const shimmer = 1 + 0.08 * Math.sin(s * 18 - shimmerPhase * 16);
      const rad = Math.max(0.0022, baseRadius * speedRatio * shimmer);

      for (let j = 0; j <= this.radialSegs; j++) {
        const phi = (j / this.radialSegs) * Math.PI * 2;
        const cosP = Math.cos(phi);
        const sinP = Math.sin(phi);
        const nx = cosP;
        const ny = sinP * nyBase;
        const nz = sinP * nzBase;

        this.positions[vIdx] = startX + nx * rad;
        this.positions[vIdx + 1] = py + ny * rad;
        this.positions[vIdx + 2] = pz + nz * rad;

        this.normals[vIdx] = nx;
        this.normals[vIdx + 1] = ny;
        this.normals[vIdx + 2] = nz;
        vIdx += 3;
      }
    }

    (this.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.normal as THREE.BufferAttribute).needsUpdate = true;
    return startZ + vz0 * tTotal;
  }

  public dispose(): void {
    this.geometry.dispose();
  }
}

export function buildEffluxBench(
  scene: THREE.Scene,
  room: THREE.Group,
  config: EffluxSimConfig,
  maxAniso: number,
): EffluxBenchBuildResult {
  const origin = resolveAnchor(room, 'ANCHOR_P4_BENCH_ORIGIN');
  const playerSpawn = resolveAnchor(room, 'ANCHOR_P4_PLAYER_SPAWN');

  const root = new THREE.Group();
  root.name = 'EffluxBenchRoot';
  root.position.set(origin.x, 0, origin.z);
  scene.add(root);

  const interactables: EffluxInteractable[] = [];
  const colliderBoxes: THREE.Box3[] = [];
  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  const disposableTexs: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposableMats.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    disposableTexs.push(t);
    return t;
  };

  // --- Shared PBR Material Palette (distinct roughness/metalness contrast) ---
  const frameSteelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.46, metalness: 0.65 }),
  );
  const deckSteelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.38, metalness: 0.72 }),
  );
  const stainlessMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.24, metalness: 0.88 }),
  );
  const brassMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xc8a146, roughness: 0.28, metalness: 0.86 }),
  );
  const copperMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xb86f43, roughness: 0.32, metalness: 0.84 }),
  );
  const valveRedMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.36, metalness: 0.22 }),
  );
  const drainLeverMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.38, metalness: 0.18 }),
  );
  const rubberMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.86, metalness: 0.05 }),
  );
  const acrylicTankMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xe6f4fb,
      roughness: 0.07,
      metalness: 0.02,
      transparent: true,
      opacity: 0.26,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      depthWrite: false,
    }),
  );
  const waterBodyMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x1d8fc4,
      roughness: 0.1,
      metalness: 0.02,
      transparent: true,
      opacity: 0.74,
      depthWrite: false,
    }),
  );
  const meniscusMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x67d3f5,
      emissive: 0x0c4a6e,
      emissiveIntensity: 0.28,
      roughness: 0.08,
      metalness: 0.05,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: true,
    }),
  );
  const jetWaterMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xbae6fd,
      emissive: 0x0369a1,
      emissiveIntensity: 0.18,
      roughness: 0.06,
      metalness: 0.04,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    }),
  );
  const activeRingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      emissive: 0x0284c7,
      emissiveIntensity: 0.55,
      roughness: 0.3,
      metalness: 0.4,
    }),
  );
  const inactiveRingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.48,
      metalness: 0.5,
    }),
  );

  // --- 1. Grounded Contact Shadow & Structural Steel Frame ---
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 256;
  shadowCanvas.height = 256;
  const sctx = shadowCanvas.getContext('2d')!;
  const grad = sctx.createRadialGradient(128, 128, 18, 128, 128, 124);
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.42)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0.0)');
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 256, 256);
  const shadowTex = trackTex(new THREE.CanvasTexture(shadowCanvas));
  const shadowPlane = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(3.1, 1.4)),
    trackMat(new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })),
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(0.2, 0.004, 0.06);
  root.add(shadowPlane);

  const frameGroup = new THREE.Group();
  const frameW = 2.08;
  const frameD = 0.64;
  const deckY = 1.24;
  const topY = 1.98;

  // 4 vertical square-tube legs + rubber feet
  const legPositions: Array<[number, number]> = [
    [-frameW / 2, -frameD / 2],
    [frameW / 2, -frameD / 2],
    [-frameW / 2, frameD / 2],
    [frameW / 2, frameD / 2],
  ];
  const legGeo = trackGeo(new THREE.BoxGeometry(0.052, topY, 0.052));
  const footGeo = trackGeo(new THREE.CylinderGeometry(0.04, 0.044, 0.024, 16));
  for (const [lx, lz] of legPositions) {
    const leg = new THREE.Mesh(legGeo, frameSteelMat);
    leg.position.set(lx, topY / 2 + 0.02, lz);
    leg.castShadow = true;
    leg.receiveShadow = true;
    frameGroup.add(leg);

    const foot = new THREE.Mesh(footGeo, rubberMat);
    foot.position.set(lx, 0.012, lz);
    frameGroup.add(foot);
  }

  // Horizontal structural rails (lower, tank deck, top manifold support)
  const hRailGeo = trackGeo(new THREE.BoxGeometry(frameW + 0.05, 0.048, 0.052));
  const sRailGeo = trackGeo(new THREE.BoxGeometry(0.052, 0.048, frameD));
  for (const ry of [0.22, deckY, topY]) {
    for (const rz of [-frameD / 2, frameD / 2]) {
      const r = new THREE.Mesh(hRailGeo, frameSteelMat);
      r.position.set(0, ry, rz);
      r.castShadow = true;
      frameGroup.add(r);
    }
    for (const rx of [-frameW / 2, frameW / 2]) {
      const sr = new THREE.Mesh(sRailGeo, frameSteelMat);
      sr.position.set(rx, ry, 0);
      frameGroup.add(sr);
    }
  }

  // Perforated tank cradle deck slab
  const deckSlab = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(frameW - 0.06, 0.032, frameD - 0.08)), deckSteelMat);
  deckSlab.position.set(0, deckY, 0);
  deckSlab.receiveShadow = true;
  frameGroup.add(deckSlab);

  // Back splash panel behind tubes so water jet & exit tubes read cleanly with high contrast
  const backPanel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(frameW - 0.06, 1.05, 0.016)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.72, metalness: 0.08 })),
  );
  backPanel.position.set(0, 0.74, -frameD / 2 + 0.02);
  backPanel.receiveShadow = true;
  frameGroup.add(backPanel);

  // --- 2. Lower Stainless-Steel Collector Basin (canaleta de desagüe) ---
  const basinY = 0.25;
  const basinH = 0.17;
  const basinW = 1.92;
  const basinD = 0.56;
  const basinZ = 0.04;

  const basinBottom = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(basinW, 0.018, basinD)), stainlessMat);
  basinBottom.position.set(0, basinY, basinZ);
  frameGroup.add(basinBottom);

  const wallFront = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(basinW, basinH, 0.016)), stainlessMat);
  wallFront.position.set(0, basinY + basinH / 2, basinZ + basinD / 2);
  frameGroup.add(wallFront);
  const wallBack = wallFront.clone();
  wallBack.position.z = basinZ - basinD / 2;
  frameGroup.add(wallBack);

  const wallLeft = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.016, basinH, basinD)), stainlessMat);
  wallLeft.position.set(-basinW / 2, basinY + basinH / 2, basinZ);
  frameGroup.add(wallLeft);
  const wallRight = wallLeft.clone();
  wallRight.position.x = basinW / 2;
  frameGroup.add(wallRight);

  // Shallow pooled water inside collector basin
  const basinWaterY = basinY + 0.07;
  const basinWater = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(basinW - 0.04, 0.055, basinD - 0.04)),
    trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x0ea5e9,
        roughness: 0.12,
        metalness: 0.05,
        transparent: true,
        opacity: 0.58,
      }),
    ),
  );
  basinWater.position.set(0, basinY + 0.042, basinZ);
  frameGroup.add(basinWater);

  // Floor drain pipe under collector
  const floorDrain = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.026, 0.026, 0.24, 16)), frameSteelMat);
  floorDrain.position.set(0, 0.12, basinZ);
  frameGroup.add(floorDrain);

  root.add(frameGroup);

  // --- 3. Three Circular Draining Tanks (Tanque 1, Tanque 2, Tanque 3) ---
  // Visual scale: 0..30 cm scale spans 0.42 m vertically (1.4x true scale for razor-sharp meniscus reading)
  const scaleSpanM = 0.42;
  const tankShellH = 0.49;
  const tankBaseY = deckY + 0.02;
  const scaleZeroLocalY = tankBaseY + 0.028; // 0 cm mark sits cleanly above bottom brass flange
  const scaleZeroWorldY = scaleZeroLocalY;
  const tankXOffsets: Record<TankId, number> = { 1: -0.58, 2: 0.0, 3: 0.58 };

  interface TankVisualRefs {
    tankId: TankId;
    xLocal: number;
    visualRadius: number;
    waterColumn: THREE.Mesh;
    meniscusMesh: THREE.Mesh;
    activeRing: THREE.Mesh;
    scaleCenterWorld: THREE.Vector3;
  }
  const tankVisuals = new Map<TankId, TankVisualRefs>();

  for (const tId of EFFLUX_TANK_IDS) {
    const tSpec = EFFLUX_TANKS[tId];
    const tx = tankXOffsets[tId];
    // Preserve true relative diameters between T1, T2, T3 at 1.45x visual readability
    const visualR = (tSpec.diameterM / 2) * 1.48;
    const innerR = visualR - 0.0055;

    const tankGroup = new THREE.Group();
    tankGroup.position.set(tx, tankBaseY, 0);
    root.add(tankGroup);

    // Base flange & active selector indicator ring
    const baseFlange = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(visualR + 0.018, visualR + 0.022, 0.022, 32)),
      stainlessMat,
    );
    baseFlange.position.y = 0.011;
    tankGroup.add(baseFlange);

    const activeRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(visualR + 0.016, 0.007, 12, 36)),
      tId === config.initialTankId ? activeRingMat : inactiveRingMat,
    );
    activeRing.rotation.x = Math.PI / 2;
    activeRing.position.y = 0.025;
    tankGroup.add(activeRing);

    // Top stainless collar
    const topCollar = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(visualR + 0.004, 0.008, 12, 36)),
      stainlessMat,
    );
    topCollar.rotation.x = Math.PI / 2;
    topCollar.position.y = tankShellH;
    tankGroup.add(topCollar);

    // Open-ended acrylic transparent tank wall
    const shellMesh = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(visualR, visualR, tankShellH, 36, 1, true)),
      acrylicTankMat,
    );
    shellMesh.position.y = tankShellH / 2 + 0.012;
    shellMesh.renderOrder = 4;
    tankGroup.add(shellMesh);

    // Internal water column (openEnded: true on top so no flat disk cuts across concave meniscus)
    const waterGeo = trackGeo(new THREE.CylinderGeometry(innerR, innerR, 1.0, 36, 1, true));
    waterGeo.translate(0, 0.5, 0); // bottom-anchored at y=0
    const waterColumn = new THREE.Mesh(waterGeo, waterBodyMat);
    waterColumn.position.y = 0.022;
    waterColumn.scale.y = 0.001;
    waterColumn.visible = false;
    waterColumn.renderOrder = 2;
    tankGroup.add(waterColumn);

    // Concave meniscus (LatheGeometry, DoubleSide) sitting flush at water top
    const meniscusGeo = trackGeo(createConcaveMeniscusGeometry(innerR, 0.0045));
    const meniscusMesh = new THREE.Mesh(meniscusGeo, meniscusMat);
    meniscusMesh.position.y = 0.022;
    meniscusMesh.visible = false;
    meniscusMesh.renderOrder = 3;
    tankGroup.add(meniscusMesh);

    // Etched front graduated 0-30 cm scale strip (positioned right next to front acrylic wall)
    const scaleTex = trackTex(createTankScaleTexture(`TANQUE ${tId}`, maxAniso));
    const scaleMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: scaleTex,
        roughness: 0.42,
        metalness: 0.04,
      }),
    );
    // Align texture padTop (92/1400) and padBot (58/1400) so 0..30 cm maps EXACTLY to [scaleZeroLocalY .. scaleZeroLocalY + scaleSpanM]
    const usableFrac = (1400 - 92 - 58) / 1400; // 1250/1400 = 0.892857
    const stripTotalH = scaleSpanM / usableFrac;
    const stripCenterLocalY = 0.028 + scaleSpanM * 0.5 + ((92 - 58) / 1400) * stripTotalH * 0.5;
    const stripMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.088, stripTotalH)), scaleMat);
    stripMesh.position.set(visualR + 0.052, stripCenterLocalY, 0.015);
    tankGroup.add(stripMesh);

    // Thin aluminum ruler backing bar
    const rulerBack = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.092, stripTotalH + 0.008, 0.008)),
      stainlessMat,
    );
    rulerBack.position.set(visualR + 0.052, stripCenterLocalY, 0.009);
    tankGroup.add(rulerBack);

    // Brass bottom outlet fitting under each tank
    const outletStub = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 0.055, 16)), brassMat);
    outletStub.position.set(0, -0.028, 0);
    tankGroup.add(outletStub);

    // Nameplate below tank on front rail
    const tagTex = trackTex(
      createTagTexture(`TANQUE ${tId}`, `Di = ${(tSpec.diameterM * 100).toFixed(2)} cm`, '#0284c7', maxAniso),
    );
    const tagMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.24, 0.072, 0.012)),
      trackMat(new THREE.MeshStandardMaterial({ map: tagTex, roughness: 0.45, metalness: 0.15 })),
    );
    tagMesh.position.set(0, -0.02, frameD / 2 + 0.01);
    tankGroup.add(tagMesh);

    const scaleCenterWorld = new THREE.Vector3(
      origin.x + tx + visualR * 0.45,
      scaleZeroLocalY + scaleSpanM * 0.5,
      origin.z + 0.02,
    );

    tankVisuals.set(tId, {
      tankId: tId,
      xLocal: tx,
      visualRadius: visualR,
      waterColumn,
      meniscusMesh,
      activeRing,
      scaleCenterWorld,
    });

    // Click tank nameplate/body to select tank
    interactables.push({
      id: `tank_select_${tId}`,
      kind: 'tank_select',
      tankId: tId,
      label: `Tanque ${tId} (Di = ${(tSpec.diameterM * 100).toFixed(2)} cm)`,
      hint: 'Clic para activar este tanque',
      meshes: [tagMesh, baseFlange],
      highlightMeshes: [tagMesh, baseFlange],
    });

    // Click graduated scale or acrylic wall to zoom closely onto the 0-30 cm meniscus!
    interactables.push({
      id: `tank_scale_${tId}`,
      kind: 'tank_scale',
      tankId: tId,
      label: `Escala 0–30 cm · Tanque ${tId}`,
      hint: 'Clic para acercar y leer menisco (0–30 cm)',
      meshes: [stripMesh, shellMesh],
      highlightMeshes: [rulerBack],
      zoomTarget: scaleCenterWorld.clone(),
      zoomNormal: new THREE.Vector3(0, 0, 1),
      zoomDefaultDist: 0.68,
      zoomMinDist: 0.34,
      zoomMaxDist: 0.92,
      zoomPanMinY: -0.22,
      zoomPanMaxY: 0.24,
    });
  }

  // --- 4. Overhead Water Supply Manifold, Fill Handwheel Valve & Movable Fill Spout ---
  const riserPipe = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.016, 0.016, 1.88, 14)), copperMat);
  riserPipe.position.set(-frameW / 2 + 0.08, 0.95, -0.08);
  root.add(riserPipe);

  const headerPipe = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.015, 0.015, 1.56, 14)), copperMat);
  headerPipe.rotation.z = Math.PI / 2;
  headerPipe.position.set(-0.16, 1.89, -0.08);
  root.add(headerPipe);

  // Fill valve assembly (accessible at chest/eye level on left side)
  const fillValveGroup = new THREE.Group();
  fillValveGroup.position.set(-frameW / 2 + 0.08, 1.56, 0.04);
  root.add(fillValveGroup);

  const fillBody = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.026, 0.026, 0.075, 16)), brassMat);
  fillValveGroup.add(fillBody);

  const fillWheelGroup = new THREE.Group();
  fillWheelGroup.position.set(0, 0, 0.055);
  fillValveGroup.add(fillWheelGroup);

  const wheelRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.068, 0.011, 12, 24)), valveRedMat);
  fillWheelGroup.add(wheelRim);
  const spokeA = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.007, 0.007, 0.132, 8)), valveRedMat);
  fillWheelGroup.add(spokeA);
  const spokeB = spokeA.clone();
  spokeB.rotation.z = Math.PI / 2;
  fillWheelGroup.add(spokeB);

  const fillTagTex = trackTex(createTagTexture('V_LLENADO', 'Agua de red', '#b91c1c', maxAniso));
  const fillTag = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.22, 0.065, 0.012)),
    trackMat(new THREE.MeshStandardMaterial({ map: fillTagTex, roughness: 0.45 })),
  );
  fillTag.position.set(0, -0.11, 0.02);
  fillValveGroup.add(fillTag);

  interactables.push({
    id: 'fill_valve',
    kind: 'fill_valve',
    label: 'Válvula de llenado (V_LLENADO)',
    hint: 'Clic para abrir o cerrar alimentación de agua',
    meshes: [wheelRim, fillBody, fillTag],
    highlightMeshes: [wheelRim, fillBody],
  });

  // Movable overhead fill nozzle + pouring water stream positioned above active tank
  const fillSpoutGroup = new THREE.Group();
  fillSpoutGroup.position.set(tankXOffsets[config.initialTankId], 1.89, 0);
  root.add(fillSpoutGroup);

  const spoutElbow = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.013, 0.013, 0.10, 12)), copperMat);
  spoutElbow.rotation.x = Math.PI / 2;
  spoutElbow.position.set(0, 0, -0.04);
  fillSpoutGroup.add(spoutElbow);

  const spoutDown = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.012, 0.010, 0.12, 12)), stainlessMat);
  spoutDown.position.set(0, -0.06, 0);
  fillSpoutGroup.add(spoutDown);

  const fillStreamGeo = trackGeo(new THREE.CylinderGeometry(0.0075, 0.006, 1.0, 12));
  fillStreamGeo.translate(0, -0.5, 0); // top-anchored at y=0
  const fillStreamMesh = new THREE.Mesh(fillStreamGeo, jetWaterMat);
  fillStreamMesh.position.set(0, -0.12, 0);
  fillStreamMesh.visible = false;
  fillSpoutGroup.add(fillStreamMesh);

  // --- 5. Active Drain Valve + Interchangeable Exit Tube Assembly (moves smoothly under active tank) ---
  const outletAssembly = new THREE.Group();
  outletAssembly.position.set(tankXOffsets[config.initialTankId], tankBaseY - 0.04, 0);
  root.add(outletAssembly);

  // Brass ball-valve body
  const drainBody = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.024, 0.024, 0.068, 16)), brassMat);
  drainBody.position.y = -0.034;
  outletAssembly.add(drainBody);

  // Quarter-turn drain lever (rotates 90° around Z when opening/closing)
  const drainLeverPivot = new THREE.Group();
  drainLeverPivot.position.set(0, -0.034, 0.03);
  outletAssembly.add(drainLeverPivot);

  const leverArm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.115, 0.018, 0.016)), drainLeverMat);
  leverArm.position.set(0.052, 0, 0);
  drainLeverPivot.add(leverArm);

  const drainHitProxy = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.18, 0.11, 0.14)),
    trackMat(new THREE.MeshBasicMaterial({ visible: false })),
  );
  drainHitProxy.position.set(0.03, -0.034, 0.02);
  outletAssembly.add(drainHitProxy);

  interactables.push({
    id: 'drain_valve',
    kind: 'drain_valve',
    label: 'Válvula / Tapón de descarga rápida',
    hint: 'Clic para abrir o cerrar el vaciado del tanque activo',
    meshes: [drainHitProxy, drainBody, leverArm],
    highlightMeshes: [drainBody, leverArm],
  });

  // Brass union nut below drain valve
  const unionNut = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.026, 0.026, 0.028, 6)), brassMat);
  unionNut.position.y = -0.082;
  outletAssembly.add(unionNut);

  // Interchangeable vertical exit tube mesh (dynamically resized for Tubes 1..6!)
  const activeTubeGeo = trackGeo(new THREE.CylinderGeometry(1, 1, 1, 20));
  activeTubeGeo.translate(0, -0.5, 0); // hangs downward from unionNut
  const activeTubeMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xb88940, roughness: 0.28, metalness: 0.78 }),
  );
  const activeTubeMesh = new THREE.Mesh(activeTubeGeo, activeTubeMat);
  activeTubeMesh.position.y = -0.095;
  outletAssembly.add(activeTubeMesh);

  // Colored collar band on installed exit tube
  const activeCollarMat = trackMat(
    new THREE.MeshStandardMaterial({ color: EFFLUX_TUBES[config.initialTubeId].collarColorHex, roughness: 0.35, metalness: 0.2 }),
  );
  const activeCollarMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.021, 0.021, 0.028, 16)),
    activeCollarMat,
  );
  activeCollarMesh.position.y = -0.125;
  outletAssembly.add(activeCollarMesh);

  // Curved discharge nozzle elbow at bottom end of exit tube
  const nozzleElbow = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.011, 0.009, 0.042, 14)), brassMat);
  nozzleElbow.rotation.x = Math.PI * 0.32;
  outletAssembly.add(nozzleElbow);

  // --- 6. Dynamic Parabolic Water Jet + Splash Ring + Final Drip Droplet ---
  const parabolicJet = new DynamicParabolicJet(jetWaterMat);
  root.add(parabolicJet.mesh);

  const splashRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const splashRing = new THREE.Mesh(trackGeo(new THREE.RingGeometry(0.012, 0.044, 24)), splashRingMat);
  splashRing.rotation.x = -Math.PI / 2;
  splashRing.position.set(0, basinWaterY + 0.006, 0.14);
  splashRing.visible = false;
  root.add(splashRing);

  const dripDroplet = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.007, 12, 12)), jetWaterMat);
  dripDroplet.visible = false;
  root.add(dripDroplet);

  // --- 7. Side Interchangeable Tube Rack (Portatubos: Tubo 1 .. Tubo 6) ---
  const rackX = frameW / 2 + 0.32;
  const rackGroup = new THREE.Group();
  rackGroup.position.set(rackX, 0, -0.02);
  root.add(rackGroup);

  // Stand legs + crossbar
  const rackBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.56, 0.035, 0.24)), frameSteelMat);
  rackBase.position.y = 0.018;
  rackGroup.add(rackBase);
  for (const sx of [-0.24, 0.24]) {
    const post = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 1.24, 12)), frameSteelMat);
    post.position.set(sx, 0.64, 0);
    rackGroup.add(post);
  }
  const rackBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.54, 0.038, 0.055)), deckSteelMat);
  rackBar.position.set(0, 1.18, 0);
  rackGroup.add(rackBar);

  const rackTitleTex = trackTex(createTagTexture('PORTATUBOS 1–6', 'Clic para acoplar', '#0f766e', maxAniso));
  const rackTitle = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.46, 0.082, 0.016)),
    trackMat(new THREE.MeshStandardMaterial({ map: rackTitleTex, roughness: 0.45 })),
  );
  rackTitle.position.set(0, 1.27, 0.01);
  rackGroup.add(rackTitle);

  const rackTubeMeshes = new Map<TubeId, { body: THREE.Mesh; collar: THREE.Mesh; tag: THREE.Mesh }>();

  EFFLUX_TUBE_IDS.forEach((uId, idx) => {
    const tb = EFFLUX_TUBES[uId];
    const slotX = -0.20 + idx * 0.08;
    // Visual thickness clearly differentiates d = 4.05, 4.65, 7.00, 8.05 mm
    const visR = 0.0055 + (tb.diameterM / 0.00805) * 0.0075;
    const visLen = tb.lengthM * 0.88; // faithful relative lengths (0.28..0.55 m)

    const collarMat = trackMat(
      new THREE.MeshStandardMaterial({ color: tb.collarColorHex, roughness: 0.35, metalness: 0.2 }),
    );
    const collar = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.017, 0.017, 0.026, 14)), collarMat);
    collar.position.set(slotX, 1.15, 0.015);
    rackGroup.add(collar);

    const body = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(visR, visR, visLen, 16)), brassMat);
    body.position.set(slotX, 1.14 - visLen / 2, 0.015);
    rackGroup.add(body);

    const tagTex = trackTex(
      createTagTexture(`T${uId}`, `${(tb.diameterM * 1000).toFixed(1)}mm`, `#${tb.collarColorHex.toString(16).padStart(6, '0')}`, maxAniso),
    );
    const tag = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.072, 0.052, 0.012)),
      trackMat(new THREE.MeshStandardMaterial({ map: tagTex, roughness: 0.45 })),
    );
    tag.position.set(slotX, 1.205, 0.036);
    rackGroup.add(tag);

    const hitBox = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.074, Math.max(0.36, visLen + 0.14), 0.09)),
      trackMat(new THREE.MeshBasicMaterial({ visible: false })),
    );
    hitBox.position.set(slotX, 1.18 - visLen * 0.42, 0.02);
    rackGroup.add(hitBox);

    rackTubeMeshes.set(uId, { body, collar, tag });

    interactables.push({
      id: `tube_rack_${uId}`,
      kind: 'tube_rack',
      tubeId: uId,
      label: `${tb.name} · Ø ${(tb.diameterM * 1000).toFixed(2)} mm · L ${(tb.lengthM * 100).toFixed(1)} cm`,
      hint: 'Clic para acoplar este tubo de salida al tanque activo',
      meshes: [hitBox, body, tag],
      highlightMeshes: [body, collar, tag],
    });
  });

  // --- 8. Wall-Mounted Thermometer & Geometry Plaque ---
  const thermoAnchor = resolveAnchor(room, 'ANCHOR_P4_THERMO');
  const plaqueGroup = new THREE.Group();
  plaqueGroup.position.set(thermoAnchor.x - origin.x, thermoAnchor.y, thermoAnchor.z - origin.z);
  root.add(plaqueGroup);

  const plaqueTex = trackTex(createThermoPlaqueTexture(config.waterTempC, maxAniso));
  const plaqueMat = trackMat(new THREE.MeshStandardMaterial({ map: plaqueTex, roughness: 0.38, metalness: 0.05 }));
  const plaqueMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.58, 0.58, 0.022)), plaqueMat);
  plaqueGroup.add(plaqueMesh);

  // Mounting stand pole so plaque is grounded cleanly
  const plaquePost = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.018, 0.022, thermoAnchor.y - 0.25, 12)), frameSteelMat);
  plaquePost.position.set(0, -(thermoAnchor.y - 0.25) / 2 - 0.28, -0.01);
  plaqueGroup.add(plaquePost);
  const plaqueFoot = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.11, 0.12, 0.025, 20)), frameSteelMat);
  plaqueFoot.position.set(0, -thermoAnchor.y + 0.012, -0.01);
  plaqueGroup.add(plaqueFoot);

  interactables.push({
    id: 'thermo_plaque',
    kind: 'thermo_plaque',
    label: 'Termómetro de agua y tabla de dimensiones (tanques y tubos)',
    hint: 'Clic para acercar y leer T_agua, D_tanques y d/L de los 6 tubos',
    meshes: [plaqueMesh],
    highlightMeshes: [plaqueMesh],
    zoomTarget: thermoAnchor.clone(),
    zoomNormal: new THREE.Vector3(0, 0, 1),
    zoomDefaultDist: 0.88,
    zoomMinDist: 0.42,
    zoomMaxDist: 1.15,
    zoomPanMinY: -0.22,
    zoomPanMaxY: 0.22,
  });

  // --- Collision Boxes ---
  colliderBoxes.push(
    new THREE.Box3(
      new THREE.Vector3(origin.x - frameW / 2 - 0.18, 0, origin.z - frameD / 2 - 0.18),
      new THREE.Vector3(origin.x + frameW / 2 + 0.65, 2.2, origin.z + frameD / 2 + 0.24),
    ),
  );

  // --- Per-frame visual update from pure SI snapshot ---
  let lastAppliedTubeId: TubeId | null = null;
  let lastAppliedTankId: TankId | null = null;

  const updateFromSnapshot = (snap: EffluxSnapshot, _dtSec: number, elapsedSec: number): void => {
    const activeX = tankXOffsets[snap.activeTankId];

    // 1. Update tank water columns, concave menisci, agitation tilt, and active indicator rings
    for (const tId of EFFLUX_TANK_IDS) {
      const tv = tankVisuals.get(tId)!;
      const isActive = tId === snap.activeTankId;
      if (lastAppliedTankId !== snap.activeTankId) {
        tv.activeRing.material = isActive ? activeRingMat : inactiveRingMat;
      }

      const lvlM = isActive ? snap.activeDisplayedLevelM : snap.tankLevelsM[tId];
      const visH = (lvlM / 0.30) * scaleSpanM; // 30 cm -> scaleSpanM
      const bottomOffset = 0.006; // 0 cm mark sits 0.028 above base, water starts at 0.022
      const totalColH = visH + bottomOffset;

      if (lvlM > 0.0004) {
        tv.waterColumn.visible = true;
        tv.waterColumn.scale.y = Math.max(0.001, totalColH);
        tv.meniscusMesh.visible = true;
        tv.meniscusMesh.position.y = 0.022 + totalColH;
        // Visible surface wave wobble when filling or newly filled (agitation > 0)
        if (isActive && snap.agitation > 0.01) {
          const tilt = snap.agitation * 0.085;
          tv.meniscusMesh.rotation.x = tilt * Math.sin(elapsedSec * 12.5);
          tv.meniscusMesh.rotation.z = tilt * Math.cos(elapsedSec * 10.2);
        } else {
          tv.meniscusMesh.rotation.set(0, 0, 0);
        }
      } else {
        tv.waterColumn.visible = false;
        tv.meniscusMesh.visible = false;
      }
    }
    lastAppliedTankId = snap.activeTankId;

    // 2. Position overhead fill spout & bottom outlet assembly under active tank
    fillSpoutGroup.position.x = activeX;
    outletAssembly.position.x = activeX;

    // Rotate fill handwheel and show pouring fill stream when filling
    fillWheelGroup.rotation.z = -snap.fillValveVisual * Math.PI * 2.5;
    if (snap.fillValveVisual > 0.08) {
      fillStreamMesh.visible = true;
      const activeVisH = (snap.activeLevelM / 0.30) * scaleSpanM;
      const waterSurfaceLocalY = tankBaseY + 0.028 + activeVisH;
      const spoutExitY = 1.89 - 0.12;
      const streamLen = Math.max(0.06, spoutExitY - waterSurfaceLocalY);
      fillStreamMesh.scale.set(
        0.5 + 0.5 * snap.fillValveVisual,
        streamLen,
        0.5 + 0.5 * snap.fillValveVisual,
      );
    } else {
      fillStreamMesh.visible = false;
    }

    // 3. Rotate quick-release drain lever (0 = horizontal CLOSED, -90° = vertical OPEN)
    drainLeverPivot.rotation.z = -snap.drainVisual * (Math.PI * 0.5);

    // 4. Update active interchangeable exit tube geometry (diameter, length, color collar) & rack visibility
    const tb = EFFLUX_TUBES[snap.activeTubeId];
    const visTubeR = 0.0055 + (tb.diameterM / 0.00805) * 0.0075;
    const visTubeLen = tb.lengthM * 0.85; // 0.27 m (T6) to 0.54 m (T4) — clears collector cleanly!

    if (lastAppliedTubeId !== snap.activeTubeId) {
      lastAppliedTubeId = snap.activeTubeId;
      activeTubeMesh.scale.set(visTubeR, visTubeLen, visTubeR);
      activeCollarMat.color.setHex(tb.collarColorHex);
      nozzleElbow.position.set(0, -0.095 - visTubeLen - 0.012, 0.012);

      // Hide installed tube from side rack so user sees physically which tube is mounted
      for (const uId of EFFLUX_TUBE_IDS) {
        const slot = rackTubeMeshes.get(uId);
        if (slot) {
          slot.body.visible = uId !== snap.activeTubeId;
          slot.collar.visible = uId !== snap.activeTubeId;
        }
      }
    }

    // 5. Dynamic parabolic water jet curving from nozzle into collector basin
    const nozzleWorldLocalY = tankBaseY - 0.04 - 0.095 - visTubeLen - 0.024;
    const nozzleLocalZ = 0.028;

    if (snap.drainOpen && snap.exitVelocityMs > 0.08 && !snap.isDrippingFinal) {
      parabolicJet.mesh.visible = true;
      dripDroplet.visible = false;
      // Forward horizontal & downward velocity components proportional to true SI exitVelocityMs
      const vScale = snap.exitVelocityMs;
      const vz0 = Math.min(1.4, 0.14 + vScale * 0.26);
      const vy0 = -(0.4 + vScale * 0.55);
      const jetRadius = Math.max(0.0032, visTubeR * 0.62);
      const impactZ = parabolicJet.update(
        activeX,
        nozzleWorldLocalY,
        nozzleLocalZ,
        basinWaterY,
        vz0,
        vy0,
        jetRadius,
        elapsedSec,
      );

      // Animated splash ring at jet impact point in collector basin
      splashRing.visible = true;
      splashRing.position.set(activeX, basinWaterY + 0.006, Math.min(basinZ + basinD / 2 - 0.04, impactZ));
      const pulse = 0.85 + 0.35 * ((elapsedSec * 4.5) % 1);
      const velScale = Math.max(0.45, Math.min(1.3, vScale / 2.2));
      splashRing.scale.setScalar(pulse * velScale);
      splashRingMat.opacity = (1 - ((elapsedSec * 4.5) % 1)) * 0.72 * velScale;
    } else if (snap.isDrippingFinal) {
      parabolicJet.mesh.visible = false;
      splashRing.visible = false;
      dripDroplet.visible = true;
      const fallFrac = (elapsedSec * 2.1) % 1;
      const dropY = nozzleWorldLocalY - fallFrac * fallFrac * (nozzleWorldLocalY - basinWaterY);
      dripDroplet.position.set(activeX, Math.max(basinWaterY, dropY), nozzleLocalZ);
    } else {
      parabolicJet.mesh.visible = false;
      splashRing.visible = false;
      dripDroplet.visible = false;
    }
  };

  const dispose = (): void => {
    parabolicJet.dispose();
    for (const g of disposableGeos) g.dispose();
    for (const m of disposableMats) m.dispose();
    for (const t of disposableTexs) t.dispose();
    root.removeFromParent();
  };

  return {
    root,
    playerSpawn,
    benchCenterWorld: new THREE.Vector3(origin.x, 1.15, origin.z),
    interactables,
    colliderBoxes,
    scaleZeroWorldY,
    scaleSpanM,
    updateFromSnapshot,
    dispose,
  };
}
