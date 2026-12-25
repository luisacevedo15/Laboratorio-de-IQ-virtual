// Procedural PBR 3D Bench for Practice 3: Pitot Tube in Circular PVC Air Duct (IQO071 - UNMSM)
// Resolves 30_ANCHORS_THREEJS nodes from shared entorno_lab_iqo071.glb if present, with verified room fallbacks.

import * as THREE from 'three';
import {
  INCH_TO_M,
  PITOT_FREQUENCIES_HZ,
  PITOT_RADII_CM,
  PitotFreqHz,
  PitotSimConfig,
} from '../sim/pitot/config';
import { PitotEngineSnapshot } from '../sim/pitot/engine';
import { PRACTICE_3_ANCHORS } from '../sim/practices';
import {
  createBorosilicateGlassMaterials,
  createConcaveMeniscusGeometry,
  createOpticalUniformBank,
  createWaterColumnMaterial,
  createWaterMeniscusMaterial,
} from './liquidMaterials';

export type PitotInteractableKind =
  | 'blower_switch'
  | 'vfd_freq'
  | 'pitot_traverse'
  | 'pitot_align'
  | 'manometer_scale'
  | 'mano_zero'
  | 'thermometer';

export interface PitotInteractable {
  id: string;
  kind: PitotInteractableKind;
  label: string;
  hint: string;
  freqHz?: PitotFreqHz;
  meshes: THREE.Mesh[];
  highlightMeshes: THREE.Mesh[];
  zoomTarget?: THREE.Vector3;
  zoomNormal?: THREE.Vector3;
  zoomMinDist?: number;
  zoomMaxDist?: number;
  zoomDefaultDist?: number;
  zoomPanMinY?: number;
  zoomPanMaxY?: number;
}

export interface PitotBenchBuildResult {
  root: THREE.Group;
  interactables: PitotInteractable[];
  colliderBoxes: THREE.Box3[];
  playerSpawn: THREE.Vector3;
  blowerCenterWorld: THREE.Vector3;
  ductCenterWorld: THREE.Vector3;
  manometerColumnZeroWorldY: number;
  manometerScaleSpanM: number;
  updateFromSnapshot: (snap: PitotEngineSnapshot, dt: number, elapsedSec: number) => void;
  dispose: () => void;
}

function resolveAnchor(room: THREE.Object3D | null, anchorName: string): THREE.Vector3 {
  if (room) {
    const node = room.getObjectByName(anchorName);
    if (node) {
      const world = new THREE.Vector3();
      node.getWorldPosition(world);
      return world;
    }
  }
  const spec = PRACTICE_3_ANCHORS.find((a) => a.name === anchorName);
  if (spec) {
    return new THREE.Vector3(...spec.fallbackWorldPos);
  }
  return new THREE.Vector3(4.2, 0, 1.45);
}

/** High-DPI graduated Pitot radial traverse scale (-4.2 to +4.2 cm) */
function createTraverseScaleTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f3f5f7';
  ctx.fillRect(0, 0, w, h);

  // Subtle brushed aluminum grain
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 1;
  for (let y = 0; y < h; y += 6) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Border & header
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 5;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(10, 10, w - 20, 66);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('RADIO PITOT r (cm)', w / 2, 44);

  const padTop = 108;
  const padBot = 62;
  const spanPx = h - padTop - padBot;

  // Map r in [-4.2, +4.2] cm -> y pixel (top = +4.2 cm, bottom = -4.2 cm)
  const rToY = (rCm: number) => padTop + ((4.2 - rCm) / 8.4) * spanPx;

  // Center guide line
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(w * 0.44, padTop);
  ctx.lineTo(w * 0.44, h - padBot);
  ctx.stroke();

  // Fine 0.1 cm ruler ticks
  for (let i = -42; i <= 42; i++) {
    const r = i / 10;
    const y = rToY(r);
    const isMajor = i % 10 === 0;
    const isHalf = i % 5 === 0;
    const tickLen = isMajor ? 58 : isHalf ? 38 : 20;
    ctx.strokeStyle = isMajor ? '#0f172a' : '#475569';
    ctx.lineWidth = isMajor ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(w * 0.44, y);
    ctx.lineTo(w * 0.44 - tickLen, y);
    ctx.stroke();
  }

  // Highlight all 15 exact traverse stops on the right side
  for (const r of PITOT_RADII_CM) {
    const y = rToY(r);
    const isCenter = Math.abs(r) < 0.01;
    ctx.strokeStyle = isCenter ? '#dc2626' : '#0369a1';
    ctx.lineWidth = isCenter ? 5 : 3;
    ctx.beginPath();
    ctx.moveTo(w * 0.44, y);
    ctx.lineTo(w * 0.44 + (isCenter ? 74 : 52), y);
    ctx.stroke();

    ctx.fillStyle = isCenter ? '#b91c1c' : '#0f172a';
    ctx.font = isCenter ? 'bold 28px monospace' : 'bold 22px monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const txt = isCenter ? '0.0 (EJE)' : r > 0 ? `+${r.toFixed(1)}` : r.toFixed(1);
    ctx.fillText(txt, w * 0.44 + (isCenter ? 82 : 62), y);
  }

  // Left-side integer labels (-4..+4)
  ctx.fillStyle = '#334155';
  ctx.font = 'bold 24px monospace';
  ctx.textAlign = 'right';
  for (let cm = -4; cm <= 4; cm++) {
    const y = rToY(cm);
    ctx.fillText(cm > 0 ? `+${cm}` : `${cm}`, w * 0.44 - 66, y);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/** High-DPI dual-unit differential manometer scale (0.00..6.00 in on left, 0.000..0.155 m on right) */
function createManometerScaleTexture(
  fluidSG: number,
  maxIn: number,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const w = 1024;
  const h = 2048;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Matte ivory-white anodized aluminum scale face for maximum meniscus contrast
  ctx.fillStyle = '#f8f9fa';
  ctx.fillRect(0, 0, w, h);

  // Subtle vertical slot shading behind the central glass column
  const grad = ctx.createLinearGradient(w * 0.42, 0, w * 0.58, 0);
  grad.addColorStop(0, '#eef2f6');
  grad.addColorStop(0.5, '#ffffff');
  grad.addColorStop(1, '#eef2f6');
  ctx.fillStyle = grad;
  ctx.fillRect(w * 0.42, 160, w * 0.16, h - 240);

  // Header band
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(18, 18, w - 36, 128);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 38px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('MANÓMETRO DIFERENCIAL (TUBO PITOT)', w / 2, 58);
  ctx.fillStyle = '#93c5fd';
  ctx.font = 'bold 26px monospace';
  ctx.fillText(`Δh dinámico · Fluido SG = ${fluidSG.toFixed(3)} · Cero a 0 Hz`, w / 2, 108);

  // Column unit subtitles
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 30px monospace';
  ctx.textAlign = 'right';
  ctx.fillText('PULGADAS (in)', w * 0.40, 178);
  ctx.textAlign = 'left';
  ctx.fillText('METROS (m)', w * 0.60, 178);

  // Calibrated vertical span: yBot corresponds to 0.00 in, yTop corresponds to maxIn (6.00 in)
  // Keep 8% bottom margin below 0.00 in so small negative zero-offsets remain readable!
  const yTop = 230;
  const yBot = 1860;
  const spanPx = yBot - yTop;
  const inToY = (valIn: number) => yBot - (valIn / maxIn) * spanPx;

  // Left side: Inches from -0.20 to 6.00 in (0.02 in minor ticks, 0.10 in medium, 0.50 & 1.00 major)
  const minSteps = -10; // -0.20 in
  const maxSteps = Math.round(maxIn * 50); // 0.02 in increments
  for (let step = minSteps; step <= maxSteps; step++) {
    const valIn = step / 50;
    const y = inToY(valIn);
    if (y > h - 40 || y < 200) continue;

    const isWhole = step % 50 === 0;
    const isHalf = step % 25 === 0;
    const isTenth = step % 5 === 0;
    const isZero = step === 0;

    let tickLen = 28;
    let lw = 1.6;
    if (isWhole) {
      tickLen = 110;
      lw = 4.2;
    } else if (isHalf) {
      tickLen = 84;
      lw = 3.2;
    } else if (isTenth) {
      tickLen = 58;
      lw = 2.4;
    }

    ctx.strokeStyle = isZero ? '#dc2626' : isWhole ? '#0f172a' : '#334155';
    ctx.lineWidth = isZero ? 5 : lw;
    ctx.beginPath();
    ctx.moveTo(w * 0.44, y);
    ctx.lineTo(w * 0.44 - tickLen, y);
    ctx.stroke();

    // Extend subtle hairline across column at every 0.10 in for parallax-free meniscus reading
    if (isTenth) {
      ctx.strokeStyle = isZero ? 'rgba(220, 38, 38, 0.65)' : isHalf ? 'rgba(15, 23, 42, 0.28)' : 'rgba(100, 116, 139, 0.18)';
      ctx.lineWidth = isZero ? 3.5 : 1.5;
      ctx.beginPath();
      ctx.moveTo(w * 0.44, y);
      ctx.lineTo(w * 0.56, y);
      ctx.stroke();
    }

    // Labels: every 0.10 in (bold at 0.50 & 1.00, crisp medium at 0.10..0.90)
    if (isWhole || isHalf) {
      ctx.fillStyle = isZero ? '#b91c1c' : '#0f172a';
      ctx.font = 'bold 34px monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(valIn.toFixed(2), w * 0.44 - 122, y);
    } else if (isTenth && valIn >= 0) {
      ctx.fillStyle = '#475569';
      ctx.font = 'bold 22px monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(valIn.toFixed(1), w * 0.44 - 68, y);
    }
  }

  // Right side: Meters (0.000 m to 0.155 m, ticks every 0.001 m = 1 mm, labels every 0.010 m)
  const maxMm = Math.floor(maxIn * INCH_TO_M * 1000);
  for (let mm = -5; mm <= maxMm; mm++) {
    const valM = mm / 1000;
    const valIn = valM / INCH_TO_M;
    const y = inToY(valIn);
    if (y > h - 40 || y < 200) continue;

    const isCm = mm % 10 === 0;
    const isHalfCm = mm % 5 === 0;
    const tickLen = isCm ? 96 : isHalfCm ? 62 : 30;
    ctx.strokeStyle = mm === 0 ? '#dc2626' : isCm ? '#0f172a' : '#475569';
    ctx.lineWidth = mm === 0 ? 5 : isCm ? 3.6 : 1.8;
    ctx.beginPath();
    ctx.moveTo(w * 0.56, y);
    ctx.lineTo(w * 0.56 + tickLen, y);
    ctx.stroke();

    if (isCm) {
      ctx.fillStyle = mm === 0 ? '#b91c1c' : '#0f172a';
      ctx.font = 'bold 30px monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(valM.toFixed(3), w * 0.56 + 108, y);
    }
  }

  // Outer metal bezel line
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/** Dynamic diegetic 7-segment LED VFD display canvas */
function createVfdScreenCanvas(): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
  draw: (blowerOn: boolean, actualFreqHz: number, targetFreqHz: PitotFreqHz) => void;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  let lastKey = '';
  const draw = (blowerOn: boolean, actualFreqHz: number, targetFreqHz: PitotFreqHz) => {
    const key = `${blowerOn ? 1 : 0}_${actualFreqHz.toFixed(1)}_${targetFreqHz}`;
    if (key === lastKey) return;
    lastKey = key;

    ctx.fillStyle = '#090d14';
    ctx.fillRect(0, 0, 512, 256);

    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, 500, 244);

    // Header
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 24px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('VARIADOR DE FRECUENCIA (VFD)', 26, 40);

    // Status LED pill
    ctx.fillStyle = blowerOn ? '#22c55e' : '#ef4444';
    ctx.beginPath();
    ctx.arc(465, 34, 11, 0, Math.PI * 2);
    ctx.fill();

    // Big red/amber LED frequency display
    ctx.fillStyle = '#1b1111';
    ctx.fillRect(24, 62, 464, 118);
    ctx.fillStyle = blowerOn || actualFreqHz > 0.2 ? '#ff3b30' : '#7f1d1d';
    ctx.font = 'bold 88px monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const displayStr = actualFreqHz < 0.05 ? '00.0 Hz' : `${actualFreqHz.toFixed(1).padStart(4, '0')} Hz`;
    ctx.fillText(displayStr, 462, 124);

    // Footer setpoint indicator
    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 22px monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(`REF: ${targetFreqHz} Hz`, 28, 224);
    ctx.textAlign = 'right';
    ctx.fillStyle = blowerOn ? '#86efac' : '#fca5a5';
    ctx.fillText(blowerOn ? 'RUN · SOPLADOR' : 'STOP · 0 Hz', 484, 224);

    tex.needsUpdate = true;
  };

  draw(false, 0, 8);
  return { canvas, ctx, tex, draw };
}

/** Diegetic ambient thermometer + wall barometer plaque */
function createAmbientThermoTexture(
  airTempC: number,
  pAtmMmHg: number,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const w = 512;
  const h = 768;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(14, 14, w - 28, 86);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CONDICIONES AMBIENTALES', w / 2, 57);

  // Thermometer stem (10..40 °C)
  const tx = 145;
  const tTop = 155;
  const tBot = 485;
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 3;
  ctx.strokeRect(tx - 10, tTop, 20, tBot - tTop);

  const frac = Math.max(0, Math.min(1, (airTempC - 10) / 30));
  const mercY = tBot - frac * (tBot - tTop);
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(tx - 6, mercY, 12, tBot - mercY);
  ctx.beginPath();
  ctx.arc(tx, tBot + 18, 22, 0, Math.PI * 2);
  ctx.fill();

  for (let c = 10; c <= 40; c += 2) {
    const y = tBot - ((c - 10) / 30) * (tBot - tTop);
    const maj = c % 5 === 0;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = maj ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(tx + 14, y);
    ctx.lineTo(tx + (maj ? 42 : 28), y);
    ctx.stroke();
    if (maj) {
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 24px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`${c}°C`, tx + 50, y);
    }
  }

  // Right readout box for ambient T & P
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(280, 175, 198, 120);
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 3;
  ctx.strokeRect(280, 175, 198, 120);
  ctx.fillStyle = '#475569';
  ctx.font = 'bold 22px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('T_aire', 379, 208);
  ctx.fillStyle = '#b91c1c';
  ctx.font = 'bold 42px monospace';
  ctx.fillText(`${airTempC.toFixed(1)}°C`, 379, 258);

  // Aneroid barometer dial at bottom
  const bx = w / 2;
  const by = 620;
  const br = 96;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(bx, by, br, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 6;
  ctx.stroke();

  // Ticks 720..780 mmHg
  for (let p = 720; p <= 780; p += 5) {
    const ang = (-135 + ((p - 720) / 60) * 270) * (Math.PI / 180) - Math.PI / 2;
    const maj = p % 10 === 0;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = maj ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(bx + Math.cos(ang) * (br - (maj ? 22 : 12)), by + Math.sin(ang) * (br - (maj ? 22 : 12)));
    ctx.lineTo(bx + Math.cos(ang) * (br - 4), by + Math.sin(ang) * (br - 4));
    ctx.stroke();
  }
  const pAng = (-135 + ((Math.max(720, Math.min(780, pAtmMmHg)) - 720) / 60) * 270) * (Math.PI / 180) - Math.PI / 2;
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(bx + Math.cos(pAng) * (br - 24), by + Math.sin(pAng) * (br - 24));
  ctx.stroke();

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 24px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`${pAtmMmHg.toFixed(0)} mmHg`, bx, by + 44);
  ctx.font = 'bold 18px sans-serif';
  ctx.fillStyle = '#475569';
  ctx.fillText('BARÓMETRO', bx, by - 36);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createLabelPlateTexture(text: string, bg: string, fg: string, maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, 500, 116);
  ctx.fillStyle = fg;
  ctx.font = 'bold 46px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 66);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function buildPitotBench(
  scene: THREE.Scene,
  room: THREE.Object3D | null,
  config: PitotSimConfig,
  maxAnisotropy: number,
): PitotBenchBuildResult {
  const root = new THREE.Group();
  root.name = 'PitotBenchRoot';
  scene.add(root);

  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(obj: T): T => {
    disposables.push(obj);
    return obj;
  };

  // Resolve 30_ANCHORS_THREEJS positions
  const benchOrigin = resolveAnchor(room, 'ANCHOR_P3_BENCH_ORIGIN');
  const playerSpawn = resolveAnchor(room, 'ANCHOR_P3_PLAYER_SPAWN');
  const blowerPos = resolveAnchor(room, 'ANCHOR_P3_BLOWER');
  const vfdPos = resolveAnchor(room, 'ANCHOR_P3_VFD_PANEL');
  const ductAnchor = resolveAnchor(room, 'ANCHOR_P3_PVC_DUCT');
  const traverseAnchor = resolveAnchor(room, 'ANCHOR_P3_PITOT_TRAVERSE');
  const manoPos = resolveAnchor(room, 'ANCHOR_P3_MANOMETER');
  const thermoPos = resolveAnchor(room, 'ANCHOR_P3_THERMO');

  const interactables: PitotInteractable[] = [];
  const colliderBoxes: THREE.Box3[] = [];

  // Shared PBR material palette (varied roughness >= 0.25 & metalness across adjacent parts)
  const frameSteelMat = track(new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.42 }));
  const tabletopMat = track(new THREE.MeshStandardMaterial({ color: 0xd8dce0, metalness: 0.05, roughness: 0.78 }));
  const rubberMat = track(new THREE.MeshStandardMaterial({ color: 0x1e2024, metalness: 0.02, roughness: 0.92 }));
  const pvcGrayMat = track(new THREE.MeshStandardMaterial({ color: 0x9aa3ad, metalness: 0.04, roughness: 0.56 }));
  const pvcCollarMat = track(new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.12, roughness: 0.48 }));
  const blowerBlueMat = track(new THREE.MeshStandardMaterial({ color: 0x1d4e89, metalness: 0.52, roughness: 0.36 }));
  const motorCastMat = track(new THREE.MeshStandardMaterial({ color: 0x263241, metalness: 0.68, roughness: 0.44 }));
  const stainlessMat = track(new THREE.MeshStandardMaterial({ color: 0xdbe3ea, metalness: 0.92, roughness: 0.20 }));
  const brassMat = track(new THREE.MeshStandardMaterial({ color: 0xc89d3c, metalness: 0.88, roughness: 0.26 }));
  const cabinetMat = track(new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.25, roughness: 0.58 }));
  const bezelDarkMat = track(new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.18, roughness: 0.48 }));
  const acrylicMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xe6f4ff,
      metalness: 0.0,
      roughness: 0.08,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );

  // ============================================================================
  // 1. LAB WORKBENCH TABLE (grounded flush at y = 0)
  // ============================================================================
  const benchGroup = new THREE.Group();
  const tableW = 3.70;
  const tableD = 0.92;
  const tableH = 0.82;
  benchGroup.position.set(benchOrigin.x, 0, benchOrigin.z);
  root.add(benchGroup);

  // Tabletop slab
  const tabletop = new THREE.Mesh(track(new THREE.BoxGeometry(tableW, 0.048, tableD)), tabletopMat);
  tabletop.position.set(0, tableH - 0.024, 0);
  tabletop.castShadow = true;
  tabletop.receiveShadow = true;
  benchGroup.add(tabletop);

  // Steel perimeter apron + 4 legs with rubber leveling feet
  const legGeo = track(new THREE.BoxGeometry(0.055, tableH - 0.06, 0.055));
  const footGeo = track(new THREE.CylinderGeometry(0.036, 0.04, 0.024, 16));
  const legOffsets: Array<[number, number]> = [
    [-tableW / 2 + 0.09, -tableD / 2 + 0.08],
    [tableW / 2 - 0.09, -tableD / 2 + 0.08],
    [-tableW / 2 + 0.09, tableD / 2 - 0.08],
    [tableW / 2 - 0.09, tableD / 2 - 0.08],
  ];
  for (const [lx, lz] of legOffsets) {
    const leg = new THREE.Mesh(legGeo, frameSteelMat);
    leg.position.set(lx, (tableH - 0.06) / 2 + 0.012, lz);
    leg.castShadow = true;
    benchGroup.add(leg);
    const foot = new THREE.Mesh(footGeo, rubberMat);
    foot.position.set(lx, 0.012, lz);
    benchGroup.add(foot);
  }

  // Lower horizontal stringers
  const longRailGeo = track(new THREE.BoxGeometry(tableW - 0.18, 0.04, 0.04));
  for (const rz of [-tableD / 2 + 0.08, tableD / 2 - 0.08]) {
    const rail = new THREE.Mesh(longRailGeo, frameSteelMat);
    rail.position.set(0, 0.22, rz);
    benchGroup.add(rail);
  }
  const shortRailGeo = track(new THREE.BoxGeometry(0.04, 0.04, tableD - 0.16));
  for (const rx of [-tableW / 2 + 0.09, tableW / 2 - 0.09]) {
    const rail = new THREE.Mesh(shortRailGeo, frameSteelMat);
    rail.position.set(rx, 0.22, 0);
    benchGroup.add(rail);
  }

  // Soft contact shadow plane on lab floor
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 256;
  shadowCanvas.height = 128;
  const sCtx = shadowCanvas.getContext('2d')!;
  const sGrad = sCtx.createRadialGradient(128, 64, 12, 128, 64, 124);
  sGrad.addColorStop(0, 'rgba(15, 23, 42, 0.36)');
  sGrad.addColorStop(1, 'rgba(15, 23, 42, 0.0)');
  sCtx.fillStyle = sGrad;
  sCtx.fillRect(0, 0, 256, 128);
  const shadowTex = track(new THREE.CanvasTexture(shadowCanvas));
  const shadowPlane = new THREE.Mesh(
    track(new THREE.PlaneGeometry(tableW + 0.5, tableD + 0.5)),
    track(new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })),
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(0, 0.008, 0);
  benchGroup.add(shadowPlane);

  // Player walk collider around the bench
  colliderBoxes.push(
    new THREE.Box3(
      new THREE.Vector3(benchOrigin.x - tableW / 2 - 0.22, 0, benchOrigin.z - tableD / 2 - 0.24),
      new THREE.Vector3(benchOrigin.x + tableW / 2 + 0.22, 2.2, benchOrigin.z + tableD / 2 + 0.26),
    ),
  );

  // ============================================================================
  // 2. CENTRIFUGAL AIR BLOWER (composite 8-part assembly)
  // ============================================================================
  const blowerGroup = new THREE.Group();
  const ductY = ductAnchor.y;
  const ductZ = ductAnchor.z;
  blowerGroup.position.set(blowerPos.x, tableH, ductZ);
  root.add(blowerGroup);

  // Base pedestal
  const blowerPedestal = new THREE.Mesh(track(new THREE.BoxGeometry(0.46, 0.07, 0.42)), frameSteelMat);
  blowerPedestal.position.set(0, 0.035, 0);
  blowerGroup.add(blowerPedestal);

  // Volute scroll housing
  const scrollCenterY = ductY - tableH;
  const voluteDrum = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.185, 0.185, 0.17, 32)),
    blowerBlueMat,
  );
  voluteDrum.rotation.x = Math.PI / 2;
  voluteDrum.position.set(0.03, scrollCenterY, 0);
  voluteDrum.castShadow = true;
  blowerGroup.add(voluteDrum);

  // Scroll tangential discharge neck joining the PVC duct
  const dischargeNeck = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.056, 0.068, 0.24, 24)),
    blowerBlueMat,
  );
  dischargeNeck.rotation.z = -Math.PI / 2;
  dischargeNeck.position.set(0.22, scrollCenterY, 0);
  blowerGroup.add(dischargeNeck);

  // Flexible black rubber vibration cuff
  const flexCuff = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.055, 0.055, 0.09, 24)),
    rubberMat,
  );
  flexCuff.rotation.z = -Math.PI / 2;
  flexCuff.position.set(0.36, scrollCenterY, 0);
  blowerGroup.add(flexCuff);

  // Intake bellmouth ring + visible spinning centrifugal impeller on front (+Z) face
  const intakeRing = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.11, 0.016, 12, 28)),
    stainlessMat,
  );
  intakeRing.position.set(0.03, scrollCenterY, 0.092);
  blowerGroup.add(intakeRing);

  const impellerGroup = new THREE.Group();
  impellerGroup.position.set(0.03, scrollCenterY, 0.088);
  blowerGroup.add(impellerGroup);
  const hub = new THREE.Mesh(track(new THREE.CylinderGeometry(0.028, 0.028, 0.024, 16)), brassMat);
  hub.rotation.x = Math.PI / 2;
  impellerGroup.add(hub);
  const bladeGeo = track(new THREE.BoxGeometry(0.088, 0.016, 0.012));
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2;
    const blade = new THREE.Mesh(bladeGeo, stainlessMat);
    blade.position.set(Math.cos(ang) * 0.055, Math.sin(ang) * 0.055, 0);
    blade.rotation.z = ang + 0.35;
    impellerGroup.add(blade);
  }

  // Induction motor behind volute (-Z) with cooling fins
  const motorBody = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.105, 0.105, 0.24, 24)),
    motorCastMat,
  );
  motorBody.rotation.x = Math.PI / 2;
  motorBody.position.set(0.03, scrollCenterY, -0.21);
  blowerGroup.add(motorBody);
  for (let i = 0; i < 6; i++) {
    const fin = new THREE.Mesh(track(new THREE.CylinderGeometry(0.116, 0.116, 0.008, 24)), motorCastMat);
    fin.rotation.x = Math.PI / 2;
    fin.position.set(0.03, scrollCenterY, -0.13 - i * 0.03);
    blowerGroup.add(fin);
  }

  // ============================================================================
  // 3. VFD CONTROL PANEL (Start/Stop + 4 Frequency Buttons + Live LED Display)
  // ============================================================================
  const vfdGroup = new THREE.Group();
  vfdGroup.position.set(vfdPos.x, vfdPos.y, vfdPos.z);
  root.add(vfdGroup);

  // Stanchion post down to bench
  const vfdPostH = Math.max(0.2, vfdPos.y - tableH);
  const vfdPost = new THREE.Mesh(track(new THREE.CylinderGeometry(0.022, 0.022, vfdPostH, 16)), frameSteelMat);
  vfdPost.position.set(0, -vfdPostH / 2, -0.05);
  vfdGroup.add(vfdPost);

  // Enclosure
  const vfdBox = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 0.46, 0.14)), cabinetMat);
  vfdBox.castShadow = true;
  vfdGroup.add(vfdBox);

  const vfdBezel = new THREE.Mesh(track(new THREE.BoxGeometry(0.38, 0.42, 0.018)), bezelDarkMat);
  vfdBezel.position.set(0, 0, 0.068);
  vfdGroup.add(vfdBezel);

  // Live 7-segment VFD frequency screen
  const vfdScreen = createVfdScreenCanvas();
  track(vfdScreen.tex);
  const screenMesh = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.32, 0.155)),
    track(new THREE.MeshBasicMaterial({ map: vfdScreen.tex, toneMapped: false })),
  );
  screenMesh.position.set(0, 0.11, 0.079);
  vfdGroup.add(screenMesh);

  // Interactive Blower Start/Stop Switch
  const switchPlateTex = track(createLabelPlateTexture('ON / OFF', '#1e293b', '#f8fafc', maxAnisotropy));
  const switchLabel = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.14, 0.036)),
    track(new THREE.MeshBasicMaterial({ map: switchPlateTex, toneMapped: false })),
  );
  switchLabel.position.set(-0.095, -0.01, 0.079);
  vfdGroup.add(switchLabel);

  const switchBtnMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      emissive: 0x7f1d1d,
      emissiveIntensity: 0.4,
      roughness: 0.35,
      metalness: 0.1,
    }),
  );
  const blowerSwitchMesh = new THREE.Mesh(track(new THREE.BoxGeometry(0.11, 0.062, 0.036)), switchBtnMat);
  blowerSwitchMesh.position.set(-0.095, -0.072, 0.088);
  vfdGroup.add(blowerSwitchMesh);

  interactables.push({
    id: 'blower_switch',
    kind: 'blower_switch',
    label: 'Interruptor del soplador (ON/OFF)',
    hint: 'Clic para encender o apagar el soplador',
    meshes: [blowerSwitchMesh],
    highlightMeshes: [blowerSwitchMesh],
  });

  // 4 Interactive Frequency Selector Buttons (8, 15, 25, 38 Hz)
  const freqButtonMats = new Map<PitotFreqHz, THREE.MeshStandardMaterial>();
  const freqButtonCoords: Array<[PitotFreqHz, number, number]> = [
    [8, 0.045, -0.05],
    [15, 0.135, -0.05],
    [25, 0.045, -0.135],
    [38, 0.135, -0.135],
  ];
  for (const [fHz, bx, by] of freqButtonCoords) {
    const btnMat = track(
      new THREE.MeshStandardMaterial({
        color: fHz === 8 ? 0x0284c7 : 0x334155,
        emissive: fHz === 8 ? 0x0369a1 : 0x000000,
        emissiveIntensity: fHz === 8 ? 0.45 : 0,
        roughness: 0.38,
        metalness: 0.18,
      }),
    );
    freqButtonMats.set(fHz, btnMat);
    const btnMesh = new THREE.Mesh(track(new THREE.BoxGeometry(0.074, 0.052, 0.028)), btnMat);
    btnMesh.position.set(bx, by, 0.084);
    vfdGroup.add(btnMesh);

    const lblTex = track(createLabelPlateTexture(`${fHz} Hz`, '#0f172a', '#ffffff', maxAnisotropy));
    const lblMesh = new THREE.Mesh(
      track(new THREE.PlaneGeometry(0.066, 0.034)),
      track(new THREE.MeshBasicMaterial({ map: lblTex, toneMapped: false })),
    );
    lblMesh.position.set(bx, by, 0.10);
    vfdGroup.add(lblMesh);

    interactables.push({
      id: `vfd_${fHz}`,
      kind: 'vfd_freq',
      freqHz: fHz,
      label: `Variador de frecuencia · ${fHz} Hz`,
      hint: `Clic para fijar el variador en ${fHz} Hz`,
      meshes: [btnMesh],
      highlightMeshes: [btnMesh],
    });
  }

  // ============================================================================
  // 4. HORIZONTAL CIRCULAR PVC DUCT + ACRYLIC INSPECTION WINDOW
  // ============================================================================
  const ductRadiusOut = config.ductDiameterM / 2 + 0.0065; // ~0.0485 m outer radius
  const ductStartX = blowerPos.x + 0.40;
  const ductEndX = benchOrigin.x + tableW / 2 - 0.10;
  const probeX = traverseAnchor.x;
  const windowHalfLen = 0.19;

  // Upstream PVC duct segment (blower -> acrylic window)
  const upLen = Math.max(0.4, probeX - windowHalfLen - ductStartX);
  const pvcUp = new THREE.Mesh(
    track(new THREE.CylinderGeometry(ductRadiusOut, ductRadiusOut, upLen, 32)),
    pvcGrayMat,
  );
  pvcUp.rotation.z = -Math.PI / 2;
  pvcUp.position.set(ductStartX + upLen / 2, ductY, ductZ);
  pvcUp.castShadow = true;
  root.add(pvcUp);

  // Downstream PVC duct segment (acrylic window -> exhaust)
  const downStart = probeX + windowHalfLen;
  const downLen = Math.max(0.4, ductEndX - downStart);
  const pvcDown = new THREE.Mesh(
    track(new THREE.CylinderGeometry(ductRadiusOut, ductRadiusOut, downLen, 32)),
    pvcGrayMat,
  );
  pvcDown.rotation.z = -Math.PI / 2;
  pvcDown.position.set(downStart + downLen / 2, ductY, ductZ);
  pvcDown.castShadow = true;
  root.add(pvcDown);

  // Exhaust flared bellmouth + dark interior bore cap
  const exhaustRing = new THREE.Mesh(
    track(new THREE.TorusGeometry(ductRadiusOut, 0.008, 12, 28)),
    pvcCollarMat,
  );
  exhaustRing.rotation.y = Math.PI / 2;
  exhaustRing.position.set(ductEndX, ductY, ductZ);
  root.add(exhaustRing);

  // Clear acrylic inspection window centered at Pitot station
  const acrylicTube = new THREE.Mesh(
    track(new THREE.CylinderGeometry(ductRadiusOut, ductRadiusOut, windowHalfLen * 2, 32, 1, true)),
    acrylicMat,
  );
  acrylicTube.rotation.z = -Math.PI / 2;
  acrylicTube.position.set(probeX, ductY, ductZ);
  acrylicTube.renderOrder = 6;
  root.add(acrylicTube);

  // PVC coupling flanges framing the acrylic section
  for (const fx of [probeX - windowHalfLen, probeX + windowHalfLen]) {
    const flange = new THREE.Mesh(
      track(new THREE.CylinderGeometry(ductRadiusOut + 0.011, ductRadiusOut + 0.011, 0.036, 28)),
      pvcCollarMat,
    );
    flange.rotation.z = -Math.PI / 2;
    flange.position.set(fx, ductY, ductZ);
    root.add(flange);
  }

  // Painted airflow direction placard on upstream PVC duct
  const flowArrowTex = track(createLabelPlateTexture('FLUJO AIRE → PVC 8.4 cm', '#334155', '#e2e8f0', maxAnisotropy));
  const flowArrowPlate = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.44, 0.068)),
    track(new THREE.MeshBasicMaterial({ map: flowArrowTex, toneMapped: false })),
  );
  flowArrowPlate.position.set(ductStartX + upLen * 0.55, ductY + 0.005, ductZ + ductRadiusOut + 0.004);
  root.add(flowArrowPlate);

  // 3 steel saddle supports from tabletop up to PVC duct
  const supportH = Math.max(0.1, ductY - ductRadiusOut - tableH);
  for (const sx of [ductStartX + 0.35, probeX - 0.34, ductEndX - 0.28]) {
    const post = new THREE.Mesh(track(new THREE.CylinderGeometry(0.018, 0.022, supportH, 16)), frameSteelMat);
    post.position.set(sx, tableH + supportH / 2, ductZ);
    root.add(post);
    const saddle = new THREE.Mesh(
      track(new THREE.TorusGeometry(ductRadiusOut + 0.005, 0.008, 10, 24, Math.PI)),
      frameSteelMat,
    );
    saddle.rotation.y = Math.PI / 2;
    saddle.rotation.x = Math.PI;
    saddle.position.set(sx, ductY, ductZ);
    root.add(saddle);
  }

  // ============================================================================
  // 5. PITOT TUBE + GRADUATED RADIAL TRAVERSE MECHANISM (-4.2 to +4.2 cm)
  // ============================================================================
  const traverseGroup = new THREE.Group();
  traverseGroup.position.set(probeX, ductY, ductZ);
  root.add(traverseGroup);

  // Compression gland boss on top of acrylic duct
  const glandBoss = new THREE.Mesh(track(new THREE.CylinderGeometry(0.018, 0.022, 0.036, 20)), brassMat);
  glandBoss.position.set(0, ductRadiusOut + 0.016, 0);
  traverseGroup.add(glandBoss);

  // Twin stainless vertical guide rods + top bridge + knurled adjustment knob
  const railBottomY = ductRadiusOut + 0.034;
  const railHeight = 0.24;
  for (const rx of [-0.048, 0.048]) {
    const rod = new THREE.Mesh(track(new THREE.CylinderGeometry(0.006, 0.006, railHeight, 14)), stainlessMat);
    rod.position.set(rx, railBottomY + railHeight / 2, 0);
    traverseGroup.add(rod);
  }
  const topBridge = new THREE.Mesh(track(new THREE.BoxGeometry(0.12, 0.018, 0.034)), frameSteelMat);
  topBridge.position.set(0, railBottomY + railHeight, 0);
  traverseGroup.add(topBridge);

  const traverseKnob = new THREE.Mesh(track(new THREE.CylinderGeometry(0.024, 0.024, 0.026, 24)), brassMat);
  traverseKnob.position.set(0, railBottomY + railHeight + 0.022, 0);
  traverseGroup.add(traverseKnob);

  // Vertical graduated radial scale board mounted beside the guide rail
  const scalePlateH = 0.165;
  const scalePlateW = 0.088;
  const scaleCenterY = railBottomY + railHeight * 0.50;
  const traverseScaleTex = track(createTraverseScaleTexture(maxAnisotropy));
  const traverseScaleBoard = new THREE.Mesh(
    track(new THREE.PlaneGeometry(scalePlateW, scalePlateH)),
    track(new THREE.MeshBasicMaterial({ map: traverseScaleTex, toneMapped: false })),
  );
  traverseScaleBoard.position.set(0.095, scaleCenterY, 0.016);
  traverseGroup.add(traverseScaleBoard);

  const traverseBackPlate = new THREE.Mesh(
    track(new THREE.BoxGeometry(scalePlateW + 0.008, scalePlateH + 0.008, 0.008)),
    frameSteelMat,
  );
  traverseBackPlate.position.set(0.095, scaleCenterY, 0.010);
  traverseGroup.add(traverseBackPlate);

  // Moving Pitot Probe + Sliding Brass Carriage + Red Pointer Needle
  const probeCarriage = new THREE.Group();
  traverseGroup.add(probeCarriage);

  const carriageBlock = new THREE.Mesh(track(new THREE.BoxGeometry(0.115, 0.026, 0.036)), brassMat);
  carriageBlock.position.set(0, scaleCenterY, 0);
  probeCarriage.add(carriageBlock);

  // Red pointer needle reading directly on the -4.2..+4.2 cm graduated scale
  const redPointerMat = track(new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35, metalness: 0.15 }));
  const pointerNeedle = new THREE.Mesh(track(new THREE.BoxGeometry(0.068, 0.004, 0.006)), redPointerMat);
  pointerNeedle.position.set(0.068, scaleCenterY, 0.020);
  probeCarriage.add(pointerNeedle);

  // Rotatable Pitot probe assembly (allows visual yaw misalignment check & correction!)
  const probeRotor = new THREE.Group();
  probeCarriage.add(probeRotor);

  // Alignment knurled brass collar on top of carriage
  const alignCollarMat = track(new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.78, roughness: 0.28 }));
  const alignCollar = new THREE.Mesh(track(new THREE.CylinderGeometry(0.016, 0.016, 0.022, 20)), alignCollarMat);
  alignCollar.position.set(0, scaleCenterY + 0.024, 0);
  probeRotor.add(alignCollar);

  // Upstream alignment arrow fin on collar (points toward -X when aligned 0°)
  const alignArrow = new THREE.Mesh(track(new THREE.ConeGeometry(0.008, 0.028, 12)), redPointerMat);
  alignArrow.rotation.z = Math.PI / 2;
  alignArrow.position.set(-0.026, scaleCenterY + 0.024, 0);
  probeRotor.add(alignArrow);

  // Vertical stainless Pitot stem reaching down from carriage to pipe centerline (y = 0 at r = 0)
  const stemLen = scaleCenterY + 0.036;
  const pitotStem = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.0042, 0.0042, stemLen, 16)),
    stainlessMat,
  );
  pitotStem.position.set(0, stemLen / 2, 0);
  probeRotor.add(pitotStem);

  // 90-degree elbow + horizontal Pitot tip pointing directly upstream (-X) into airflow
  const pitotElbow = new THREE.Mesh(track(new THREE.SphereGeometry(0.0048, 14, 14)), stainlessMat);
  pitotElbow.position.set(0, 0, 0);
  probeRotor.add(pitotElbow);

  const pitotNose = new THREE.Mesh(track(new THREE.CylinderGeometry(0.0036, 0.0044, 0.072, 16)), stainlessMat);
  pitotNose.rotation.z = Math.PI / 2;
  pitotNose.position.set(-0.036, 0, 0);
  probeRotor.add(pitotNose);

  const pitotTipCap = new THREE.Mesh(track(new THREE.SphereGeometry(0.0036, 12, 12)), brassMat);
  pitotTipCap.position.set(-0.072, 0, 0);
  probeRotor.add(pitotTipCap);

  // Total (+) and Static (-) pressure barb fittings at top of probe
  const totalBarb = new THREE.Mesh(track(new THREE.CylinderGeometry(0.004, 0.004, 0.028, 10)), redPointerMat);
  totalBarb.position.set(-0.012, scaleCenterY + 0.046, 0);
  probeRotor.add(totalBarb);
  const staticBarb = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.004, 0.004, 0.028, 10)),
    track(new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.4 })),
  );
  staticBarb.position.set(0.012, scaleCenterY + 0.046, 0);
  probeRotor.add(staticBarb);

  // Invisible generous click collider for Pitot traverse mechanism
  const traverseCollider = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.24, 0.28, 0.14)),
    track(new THREE.MeshBasicMaterial({ visible: false })),
  );
  traverseCollider.position.set(0.04, scaleCenterY, 0.02);
  traverseGroup.add(traverseCollider);

  const traverseWorldTarget = new THREE.Vector3(probeX + 0.04, ductY + scaleCenterY, ductZ + 0.02);
  interactables.push({
    id: 'pitot_traverse',
    kind: 'pitot_traverse',
    label: 'Posicionador radial Pitot (-4.2 a +4.2 cm)',
    hint: 'Rueda o clic-arrastre vertical para desplazar radio · Clic para acercar escala',
    meshes: [traverseCollider, carriageBlock, traverseKnob, traverseScaleBoard],
    highlightMeshes: [carriageBlock, traverseKnob],
    zoomTarget: traverseWorldTarget,
    zoomNormal: new THREE.Vector3(0, 0, 1),
    zoomMinDist: 0.24,
    zoomMaxDist: 0.65,
    zoomDefaultDist: 0.40,
    zoomPanMinY: -0.09,
    zoomPanMaxY: 0.09,
  });

  interactables.push({
    id: 'pitot_align',
    kind: 'pitot_align',
    label: 'Collarín de alineación del tubo de Pitot',
    hint: 'Clic para alinear la boquilla de Pitot enfrentada al flujo (0°)',
    meshes: [alignCollar, alignArrow],
    highlightMeshes: [alignCollar, alignArrow],
  });

  // ============================================================================
  // 6. DIFFERENTIAL MANOMETER BOARD + ANIMATED LIQUID COLUMN + ZERO SCREW
  // ============================================================================
  const manoGroup = new THREE.Group();
  manoGroup.position.set(manoPos.x, manoPos.y, manoPos.z);
  root.add(manoGroup);

  const manoPostH = Math.max(0.2, manoPos.y - tableH);
  const manoPost = new THREE.Mesh(track(new THREE.CylinderGeometry(0.02, 0.024, manoPostH, 16)), frameSteelMat);
  manoPost.position.set(0, -manoPostH / 2 - 0.16, -0.04);
  manoGroup.add(manoPost);

  const boardW = 0.34;
  const boardH = 0.66;
  const manoBacking = new THREE.Mesh(track(new THREE.BoxGeometry(boardW + 0.024, boardH + 0.024, 0.028)), frameSteelMat);
  manoBacking.position.set(0, 0, -0.016);
  manoBacking.castShadow = true;
  manoGroup.add(manoBacking);

  const maxManoIn = 6.0;
  const manoScaleTex = track(createManometerScaleTexture(config.manometerFluidSG, maxManoIn, maxAnisotropy));
  const manoScaleFace = new THREE.Mesh(
    track(new THREE.PlaneGeometry(boardW, boardH)),
    track(new THREE.MeshBasicMaterial({ map: manoScaleTex, toneMapped: false })),
  );
  manoScaleFace.position.set(0, 0, 0.0);
  manoGroup.add(manoScaleFace);

  // Calibrated world geometry matching texture pixels yBot = 1860, yTop = 230 out of 2048
  const texZeroNorm = 1 - 1860 / 2048; // ~0.0918 from bottom
  const texTopNorm = 1 - 230 / 2048; // ~0.8877 from bottom
  const colZeroLocalY = -boardH / 2 + texZeroNorm * boardH;
  const colTopLocalY = -boardH / 2 + texTopNorm * boardH;
  const colSpanM = colTopLocalY - colZeroLocalY; // physical world height for 0..6.00 in
  const colBottomLocalY = colZeroLocalY - 0.045; // well below 0.00 in

  // Borosilicate glass reading tube + reservoir well + parallel reference return tube
  const opticalUniforms = createOpticalUniformBank();
  const glassMats = createBorosilicateGlassMaterials(opticalUniforms);
  track(glassMats.outer);
  track(glassMats.inner);

  const tubeR = 0.0085;
  const tubeRInner = tubeR * 0.78;
  const tubeTotalH = colTopLocalY - colBottomLocalY + 0.04;
  const tubeZ = 0.018;

  const glassOuter = new THREE.Mesh(
    track(new THREE.CylinderGeometry(tubeR, tubeR, tubeTotalH, 24, 1, true)),
    glassMats.outer,
  );
  glassOuter.position.set(0, colBottomLocalY + tubeTotalH / 2, tubeZ);
  glassOuter.renderOrder = 6;
  manoGroup.add(glassOuter);

  const glassInner = new THREE.Mesh(
    track(new THREE.CylinderGeometry(tubeRInner, tubeRInner, tubeTotalH, 24, 1, true)),
    glassMats.inner,
  );
  glassInner.position.set(0, colBottomLocalY + tubeTotalH / 2, tubeZ);
  glassInner.renderOrder = 5;
  manoGroup.add(glassInner);

  // Manometer liquid column (dyed crimson red gauge oil if SG < 0.95, or high-contrast cyan blue if water)
  const isRedOil = config.manometerFluidSG < 0.95;
  let liquidMat: THREE.Material;
  let meniscusMat: THREE.Material;
  const meniscusCapH = 0.0022;
  if (isRedOil) {
    liquidMat = track(
      new THREE.MeshPhysicalMaterial({
        color: 0xc81e1e,
        emissive: 0x3b0606,
        emissiveIntensity: 0.25,
        roughness: 0.14,
        metalness: 0.0,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
      }),
    );
    meniscusMat = track(
      new THREE.MeshPhysicalMaterial({
        color: 0x991b1b,
        emissive: 0x2c0505,
        emissiveIntensity: 0.3,
        roughness: 0.10,
        metalness: 0.05,
        transparent: true,
        opacity: 0.94,
        side: THREE.DoubleSide,
      }),
    );
  } else {
    liquidMat = track(createWaterColumnMaterial(opticalUniforms));
    meniscusMat = track(createWaterMeniscusMaterial(meniscusCapH, tubeRInner * 0.98));
  }

  const liquidCol = new THREE.Mesh(
    track(new THREE.CylinderGeometry(tubeRInner * 0.98, tubeRInner * 0.98, 1, 24, 1, true)),
    liquidMat,
  );
  liquidCol.position.set(0, colBottomLocalY, tubeZ);
  liquidCol.renderOrder = 3;
  manoGroup.add(liquidCol);

  const meniscusMesh = new THREE.Mesh(
    track(createConcaveMeniscusGeometry(tubeRInner * 0.98, meniscusCapH, 32)),
    meniscusMat,
  );
  meniscusMesh.position.set(0, colZeroLocalY, tubeZ);
  meniscusMesh.renderOrder = 4;
  manoGroup.add(meniscusMesh);

  // Brass bottom reservoir well & top static port header
  const wellBlock = new THREE.Mesh(track(new THREE.BoxGeometry(0.11, 0.044, 0.042)), brassMat);
  wellBlock.position.set(0, colBottomLocalY - 0.015, tubeZ - 0.004);
  manoGroup.add(wellBlock);

  const topPortBlock = new THREE.Mesh(track(new THREE.BoxGeometry(0.068, 0.028, 0.036)), brassMat);
  topPortBlock.position.set(0, colTopLocalY + 0.038, tubeZ - 0.004);
  manoGroup.add(topPortBlock);

  // Interactive Knurled Brass Zero-Adjustment Screw beneath the reservoir well
  const zeroKnobGroup = new THREE.Group();
  zeroKnobGroup.position.set(0, -boardH / 2 - 0.042, tubeZ);
  manoGroup.add(zeroKnobGroup);

  const zeroScrewShaft = new THREE.Mesh(track(new THREE.CylinderGeometry(0.008, 0.008, 0.038, 14)), stainlessMat);
  zeroScrewShaft.position.set(0, 0.02, 0);
  zeroKnobGroup.add(zeroScrewShaft);

  const zeroKnobWheel = new THREE.Mesh(track(new THREE.CylinderGeometry(0.026, 0.026, 0.024, 24)), brassMat);
  zeroKnobWheel.position.set(0, 0, 0);
  zeroKnobGroup.add(zeroKnobWheel);

  const zeroTagTex = track(createLabelPlateTexture('CERO (0 Hz)', '#0f172a', '#fde047', maxAnisotropy));
  const zeroTag = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.14, 0.032)),
    track(new THREE.MeshBasicMaterial({ map: zeroTagTex, toneMapped: false })),
  );
  zeroTag.position.set(0, -0.032, 0.01);
  zeroKnobGroup.add(zeroTag);

  interactables.push({
    id: 'mano_zero',
    kind: 'mano_zero',
    label: 'Tornillo de ajuste de cero del manómetro',
    hint: 'Clic con soplador apagado (0 Hz) para nivelar el menisco en 0.00 in',
    meshes: [zeroKnobWheel, zeroTag],
    highlightMeshes: [zeroKnobWheel],
  });

  // Manometer scale zoomable collider
  const manoCollider = new THREE.Mesh(
    track(new THREE.BoxGeometry(boardW + 0.04, boardH, 0.07)),
    track(new THREE.MeshBasicMaterial({ visible: false })),
  );
  manoCollider.position.set(0, 0, 0.015);
  manoGroup.add(manoCollider);

  interactables.push({
    id: 'manometer_scale',
    kind: 'manometer_scale',
    label: 'Manómetro diferencial · Δh (in / m)',
    hint: 'Clic para acercar y leer Δh · Rueda: subir/bajar · L: Lupa óptica',
    meshes: [manoCollider, manoScaleFace],
    highlightMeshes: [manoBacking],
    zoomTarget: new THREE.Vector3(manoPos.x, manoPos.y + colZeroLocalY + colSpanM * 0.35, manoPos.z + tubeZ),
    zoomNormal: new THREE.Vector3(0, 0, 1),
    zoomMinDist: 0.22,
    zoomMaxDist: 0.92,
    zoomDefaultDist: 0.56,
    zoomPanMinY: -0.26,
    zoomPanMaxY: 0.28,
  });

  // ============================================================================
  // 7. FLEXIBLE VINYL PRESSURE HOSES (Pitot Total + & Static - -> Manometer)
  // ============================================================================
  const totalHoseMat = track(
    new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.38, metalness: 0.05, transparent: true, opacity: 0.85 }),
  );
  const staticHoseMat = track(
    new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.38, metalness: 0.05, transparent: true, opacity: 0.85 }),
  );

  const hoseStart = new THREE.Vector3(probeX, ductY + scaleCenterY + 0.055, ductZ);
  const totalCurve = new THREE.CatmullRomCurve3([
    hoseStart.clone().add(new THREE.Vector3(-0.012, 0, 0)),
    new THREE.Vector3(probeX + 0.22, ductY + scaleCenterY + 0.09, ductZ - 0.10),
    new THREE.Vector3(manoPos.x - 0.22, manoPos.y - 0.22, manoPos.z - 0.06),
    new THREE.Vector3(manoPos.x - 0.03, manoPos.y + colBottomLocalY - 0.01, manoPos.z + tubeZ),
  ]);
  root.add(new THREE.Mesh(track(new THREE.TubeGeometry(totalCurve, 32, 0.0045, 10, false)), totalHoseMat));

  const staticCurve = new THREE.CatmullRomCurve3([
    hoseStart.clone().add(new THREE.Vector3(0.012, 0, 0)),
    new THREE.Vector3(probeX + 0.30, ductY + scaleCenterY + 0.14, ductZ - 0.14),
    new THREE.Vector3(manoPos.x - 0.18, manoPos.y + colTopLocalY + 0.09, manoPos.z - 0.06),
    new THREE.Vector3(manoPos.x, manoPos.y + colTopLocalY + 0.038, manoPos.z + tubeZ),
  ]);
  root.add(new THREE.Mesh(track(new THREE.TubeGeometry(staticCurve, 32, 0.0045, 10, false)), staticHoseMat));

  // ============================================================================
  // 8. AMBIENT THERMOMETER & BAROMETER PLAQUE
  // ============================================================================
  const thermoGroup = new THREE.Group();
  thermoGroup.position.set(thermoPos.x, thermoPos.y, thermoPos.z);
  root.add(thermoGroup);

  const thermoPostH = Math.max(0.2, thermoPos.y - tableH);
  const thermoPost = new THREE.Mesh(track(new THREE.CylinderGeometry(0.016, 0.018, thermoPostH, 14)), frameSteelMat);
  thermoPost.position.set(0, -thermoPostH / 2 - 0.14, -0.025);
  thermoGroup.add(thermoPost);

  const thermoTex = track(createAmbientThermoTexture(config.airTempC, config.pAtmMmHg, maxAnisotropy));
  const thermoBoard = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.26, 0.39)),
    track(new THREE.MeshBasicMaterial({ map: thermoTex, toneMapped: false })),
  );
  thermoGroup.add(thermoBoard);

  const thermoBack = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, 0.41, 0.02)), frameSteelMat);
  thermoBack.position.set(0, 0, -0.012);
  thermoGroup.add(thermoBack);

  interactables.push({
    id: 'thermometer',
    kind: 'thermometer',
    label: 'Termómetro y barómetro ambiental (T_aire, P_atm)',
    hint: 'Clic para leer temperatura del aire y presión atmosférica',
    meshes: [thermoBoard, thermoBack],
    highlightMeshes: [thermoBack],
    zoomTarget: thermoPos.clone(),
    zoomNormal: new THREE.Vector3(0, 0, 1),
    zoomMinDist: 0.24,
    zoomMaxDist: 0.70,
    zoomDefaultDist: 0.42,
    zoomPanMinY: -0.10,
    zoomPanMaxY: 0.10,
  });

  // ============================================================================
  // LIVE ANIMATION UPDATE FROM ENGINE SNAPSHOT
  // ============================================================================
  const updateFromSnapshot = (snap: PitotEngineSnapshot, dt: number, elapsedSec: number) => {
    // 1. Spin centrifugal blower impeller proportional to actualFreqHz
    if (snap.actualFreqHz > 0.05) {
      impellerGroup.rotation.z -= snap.actualFreqHz * 0.55 * dt * Math.PI * 2;
    }

    // 2. Update VFD 7-segment LED display & active frequency button highlights
    vfdScreen.draw(snap.blowerOn, snap.actualFreqHz, snap.targetFreqHz);
    switchBtnMat.color.setHex(snap.blowerOn ? 0x16a34a : 0xdc2626);
    switchBtnMat.emissive.setHex(snap.blowerOn ? 0x14532d : 0x7f1d1d);
    for (const fHz of PITOT_FREQUENCIES_HZ) {
      const m = freqButtonMats.get(fHz);
      if (!m) continue;
      const active = snap.targetFreqHz === fHz;
      m.color.setHex(active ? 0x0284c7 : 0x334155);
      m.emissive.setHex(active ? 0x0369a1 : 0x000000);
      m.emissiveIntensity = active ? 0.5 : 0;
    }

    // 3. Move Pitot carriage & probe vertically along duct diameter (-4.2..+4.2 cm -> world meters)
    const radiusM = snap.actualRadiusCm / 100;
    probeCarriage.position.y = radiusM;

    // 4. Visual yaw misalignment of Pitot probe & alignment collar cue
    const yawRad = snap.probeAligned ? 0 : (snap.probeMisalignmentDeg * Math.PI) / 180;
    probeRotor.rotation.y = yawRad;
    alignCollarMat.color.setHex(snap.probeAligned ? 0xc89d3c : 0xea580c);

    // 5. Update differential manometer fluid column & concave meniscus height
    const clampedIn = Math.max(-0.22, Math.min(maxManoIn, snap.displayedDeltaHIn));
    const meniscusLocalY = colZeroLocalY + (clampedIn / maxManoIn) * colSpanM;
    const colHeight = Math.max(0.008, meniscusLocalY - colBottomLocalY);
    liquidCol.scale.set(1, colHeight, 1);
    liquidCol.position.y = colBottomLocalY + colHeight / 2;
    meniscusMesh.position.y = meniscusLocalY;

    // Update optical shader uniforms when using water mode
    opticalUniforms.uTime.value = elapsedSec;
    opticalUniforms.uFlowIntensity.value = snap.turbulenceIntensity;

    // Rotate zero screw slightly when zeroChecked
    zeroKnobWheel.rotation.y = snap.zeroChecked ? 1.85 : 0;
  };

  return {
    root,
    interactables,
    colliderBoxes,
    playerSpawn,
    blowerCenterWorld: new THREE.Vector3(blowerPos.x, ductY, ductZ),
    ductCenterWorld: new THREE.Vector3(probeX, ductY, ductZ),
    manometerColumnZeroWorldY: manoPos.y + colZeroLocalY,
    manometerScaleSpanM: colSpanM,
    updateFromSnapshot,
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
      root.removeFromParent();
    },
  };
}
