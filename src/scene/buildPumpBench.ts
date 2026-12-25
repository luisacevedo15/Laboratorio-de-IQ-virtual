// Procedural PBR 3D Bench for Practice 2: Centrifugal Pumps in Series & Parallel
// Compatible with 30_ANCHORS_THREEJS (resolves Blender Empty nodes if present, otherwise uses PRACTICE_2_ANCHORS fallbacks).
// Reuses liquidMaterials.ts for borosilicate sight glass & water meniscus and shared afternoon lab room lighting.

import * as THREE from 'three';
import { PRACTICE_2_ANCHORS } from '../sim/practices';
import { PumpSimConfig, PumpValveId } from '../sim/pumps/config';
import { PumpEngineSnapshot } from '../sim/pumps/engine';
import {
  createBorosilicateGlassMaterials,
  createConcaveMeniscusGeometry,
  createOpticalUniformBank,
  createWaterColumnMaterial,
  createWaterMeniscusMaterial,
} from './liquidMaterials';
import { createGalvanizedTexture, createThermometerScaleTexture } from './textures';

export type PumpInteractableKind =
  | 'pump_switch'
  | 'pump_valve'
  | 'pump_prime'
  | 'pump_drain'
  | 'gauge_suction'
  | 'gauge_discharge'
  | 'panel_wattmeter'
  | 'aforo_scale'
  | 'suction_thermometer';

export interface PumpInteractable {
  id: string;
  kind: PumpInteractableKind;
  label: string;
  actionHint: string;
  collider: THREE.Object3D;
  highlightMeshes: THREE.Mesh[];
  valveId?: PumpValveId;
  pumpUnit?: 'B1' | 'B2';
  zoomTarget?: THREE.Vector3;
  zoomNormal?: THREE.Vector3;
  zoomDist?: number;
  zoomMinDist?: number;
  zoomMaxDist?: number;
  zoomFullDist?: number;
  loupeMinSpanM?: number;
}

export interface PumpBenchBuildResult {
  group: THREE.Group;
  interactables: PumpInteractable[];
  colliderBoxes: THREE.Box3[];
  playerSpawn: THREE.Vector3;
  pumpsCenterWorld: THREE.Vector3;
  aforoTankWorld: THREE.Vector3;
  updateFromSnapshot: (snap: PumpEngineSnapshot, dt: number, elapsedSec: number) => void;
  dispose: () => void;
}

function resolveAnchor(room: THREE.Group, name: string): THREE.Vector3 {
  const found = room.getObjectByName(name);
  if (found) {
    const pos = new THREE.Vector3();
    found.getWorldPosition(pos);
    return pos;
  }
  const spec = PRACTICE_2_ANCHORS.find((a) => a.name === name);
  if (spec) {
    return new THREE.Vector3(
      spec.fallbackWorldPos[0],
      spec.fallbackWorldPos[1],
      spec.fallbackWorldPos[2],
    );
  }
  return new THREE.Vector3(4.2, 0, 1.35);
}

function makeCanvasTex(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  linearFilter = true,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(16, Math.max(1, anisotropy));
  tex.minFilter = linearFilter ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Crisp 1024×1024 Bourdon analog pressure gauge face */
function createBourdonDialTexture(opts: {
  title: string;
  unit: string;
  minVal: number;
  maxVal: number;
  majorStep: number;
  minorStep: number;
  vacuumArc?: boolean;
  anisotropy: number;
}): THREE.CanvasTexture {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.45;

  // Warm matte enamel dial paper
  ctx.fillStyle = '#eceee8';
  ctx.fillRect(0, 0, size, size);

  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.03, 0, Math.PI * 2);
  ctx.fillStyle = '#f2f3ee';
  ctx.fill();
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#252b30';
  ctx.stroke();

  // Sweep from 135° (bottom-left) clockwise to 405° (bottom-right) -> 270° span
  const startAng = Math.PI * 0.75;
  const sweepAng = Math.PI * 1.5;
  const valToAngle = (v: number) =>
    startAng + ((v - opts.minVal) / (opts.maxVal - opts.minVal)) * sweepAng;

  if (opts.vacuumArc && opts.minVal < 0) {
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.84, valToAngle(opts.minVal), valToAngle(0), false);
    ctx.strokeStyle = '#b91c1c';
    ctx.lineWidth = 16;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.84, valToAngle(0), valToAngle(opts.maxVal), false);
    ctx.strokeStyle = '#1e3a5f';
    ctx.lineWidth = 10;
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.84, startAng, startAng + sweepAng, false);
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = 10;
    ctx.stroke();
  }

  // Minor & major ticks
  const steps = Math.round((opts.maxVal - opts.minVal) / opts.minorStep);
  for (let i = 0; i <= steps; i++) {
    const val = opts.minVal + i * opts.minorStep;
    const ang = valToAngle(val);
    const isMajor = Math.abs(Math.round(val / opts.majorStep) * opts.majorStep - val) < opts.minorStep * 0.15;
    const isMid = !isMajor && Math.abs(Math.round(val / (opts.majorStep / 2)) * (opts.majorStep / 2) - val) < opts.minorStep * 0.15;
    const innerR = isMajor ? r * 0.67 : isMid ? r * 0.73 : r * 0.77;
    const outerR = r * 0.86;

    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * innerR, cy + Math.sin(ang) * innerR);
    ctx.lineTo(cx + Math.cos(ang) * outerR, cy + Math.sin(ang) * outerR);
    ctx.strokeStyle = opts.vacuumArc && val < 0 ? '#991b1b' : '#111827';
    ctx.lineWidth = isMajor ? 7 : isMid ? 4.5 : 2.5;
    ctx.stroke();

    if (isMajor) {
      const labelR = r * 0.54;
      ctx.font = '700 44px "IBM Plex Mono", monospace';
      ctx.fillStyle = opts.vacuumArc && val < 0 ? '#991b1b' : '#0f172a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const txt = Number.isInteger(val) ? String(val) : val.toFixed(1);
      ctx.fillText(txt, cx + Math.cos(ang) * labelR, cy + Math.sin(ang) * labelR);
    }
  }

  // Instrument title & SI unit
  ctx.font = '700 34px system-ui, sans-serif';
  ctx.fillStyle = '#1e293b';
  ctx.textAlign = 'center';
  ctx.fillText(opts.title, cx, cy - r * 0.22);

  ctx.font = '700 40px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#0f172a';
  ctx.fillText(opts.unit, cx, cy + r * 0.34);

  ctx.font = '600 24px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#475569';
  ctx.fillText('CLASE 1.0 · IQO071', cx, cy + r * 0.52);

  return makeCanvasTex(c, opts.anisotropy, true);
}

/** Crisp rectangular analog Wattmeter dial (BHP 0.00 - 1.20 kW) */
function createWattmeterDialTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 1024;
  const h = 640;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#eceee7';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#1f2937';
  ctx.lineWidth = 12;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  const cx = w / 2;
  const cy = h * 0.86;
  const r = h * 0.68;
  const aStart = -Math.PI * 0.80;
  const aEnd = -Math.PI * 0.20;

  ctx.beginPath();
  ctx.arc(cx, cy, r, aStart, aEnd, false);
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 8;
  ctx.stroke();

  const maxKw = 1.2;
  const steps = 60; // 0.02 kW minor ticks
  for (let i = 0; i <= steps; i++) {
    const val = (i / steps) * maxKw;
    const ang = aStart + (i / steps) * (aEnd - aStart);
    const isMajor = i % 10 === 0;
    const isMid = i % 5 === 0 && !isMajor;
    const rIn = isMajor ? r - 48 : isMid ? r - 34 : r - 20;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * rIn, cy + Math.sin(ang) * rIn);
    ctx.lineTo(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r);
    ctx.strokeStyle = val >= 1.0 ? '#b91c1c' : '#111827';
    ctx.lineWidth = isMajor ? 6 : isMid ? 4 : 2.2;
    ctx.stroke();

    if (isMajor) {
      const rTxt = r - 84;
      ctx.font = '700 38px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(val.toFixed(1), cx + Math.cos(ang) * rTxt, cy + Math.sin(ang) * rTxt);
    }
  }

  ctx.font = '800 42px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'center';
  ctx.fillText('POTENCIA BHP (kW)', cx, h * 0.62);
  ctx.font = '600 24px system-ui, sans-serif';
  ctx.fillStyle = '#475569';
  ctx.fillText('VATÍMETRO TOTAL (B1 + B2)', cx, h * 0.72);

  return makeCanvasTex(c, anisotropy, true);
}

/** Crisp volumetric aforo tank graduated scale showing both cm and 0.018 m³ reference marks */
function createAforoVolumeScaleTexture(
  boardW: number,
  boardH: number,
  maxHeightCm: number,
  areaM2: number,
  refVolM3: number,
  anisotropy: number,
): THREE.CanvasTexture {
  const w = 1024;
  const h = Math.round((w * boardH) / boardW);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#eaede8';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#262c33';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, w - 10, h - 10);

  // Header band clear of sight glass
  const headerH = Math.round(h * 0.11);
  ctx.fillStyle = '#1b314a';
  ctx.fillRect(10, 10, w - 20, headerH);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 54px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('AFORO (L / m³)', w / 2, 10 + headerH * 0.52);

  const scaleTopY = headerH + 34;
  const scaleBotY = h - 38;
  const scaleSpanPx = scaleBotY - scaleTopY;

  const cmToY = (cm: number) => scaleBotY - (cm / maxHeightCm) * scaleSpanPx;

  // Fine 0.5 cm & 1 cm ticks on left side (cm) and right side (Litros)
  for (let half = 0; half <= maxHeightCm * 2; half++) {
    const cm = half * 0.5;
    const y = cmToY(cm);
    const is5 = Math.abs(cm % 5) < 1e-4;
    const is1 = Math.abs(cm % 1) < 1e-4;

    ctx.strokeStyle = is5 ? '#0f172a' : '#334155';
    ctx.lineWidth = is5 ? 5 : is1 ? 3 : 1.6;

    // Left tick
    const leftLen = is5 ? 115 : is1 ? 75 : 42;
    ctx.beginPath();
    ctx.moveTo(22, y);
    ctx.lineTo(22 + leftLen, y);
    ctx.stroke();

    // Right tick
    const rightLen = is5 ? 115 : is1 ? 75 : 42;
    ctx.beginPath();
    ctx.moveTo(w - 22, y);
    ctx.lineTo(w - 22 - rightLen, y);
    ctx.stroke();

    if (is5) {
      ctx.font = '700 42px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${cm.toFixed(0)}`, 146, y);

      const liters = (cm / 100) * areaM2 * 1000;
      ctx.textAlign = 'right';
      ctx.fillStyle = '#1e3a5f';
      ctx.fillText(`${liters.toFixed(0)}L`, w - 146, y);
    }
  }

  // Highlight reference ΔV = 0.018 m³ marks (0, 1×Vref, 2×Vref, 3×Vref) in bold crimson bands
  const stepCm = (refVolM3 / areaM2) * 100; // 10 cm for 0.018 m³ at 0.18 m²
  for (let k = 0; k <= 3; k++) {
    const cm = k * stepCm;
    if (cm > maxHeightCm) break;
    const y = cmToY(cm);
    ctx.strokeStyle = '#b91c1c';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(20, y);
    ctx.lineTo(w * 0.36, y);
    ctx.moveTo(w * 0.64, y);
    ctx.lineTo(w - 20, y);
    ctx.stroke();

    if (k > 0) {
      ctx.font = '800 32px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#991b1b';
      ctx.textAlign = 'right';
      ctx.fillText(`t${k} (${(k * refVolM3).toFixed(3)}m³)`, w - 26, y - 26);
    }
  }

  return makeCanvasTex(c, anisotropy, true);
}

/** Engraved industrial nameplate plaque texture */
function createNameplateTexture(
  title: string,
  subtitle: string,
  accentHex: string,
  anisotropy: number,
): THREE.CanvasTexture {
  const w = 512;
  const h = 192;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#161c22';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 54px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, w / 2, h * 0.40);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 28px system-ui, sans-serif';
  ctx.fillText(subtitle, w / 2, h * 0.74);

  return makeCanvasTex(c, anisotropy, true);
}

/** Builds a realistic composite centrifugal pump (9 parts: baseplate, pads, finned motor, cowl, j-box, coupling, volute, flanges, stencil) */
function buildCentrifugalPumpMesh(
  label: string,
  motorMat: THREE.Material,
  voluteMat: THREE.Material,
  steelMat: THREE.Material,
  darkMat: THREE.Material,
  anisotropy: number,
  track: <T extends { dispose: () => void }>(item: T) => T,
): { root: THREE.Group; shaft: THREE.Object3D } {
  const root = new THREE.Group();
  root.name = `PUMP_UNIT_${label}`;

  // 1. Cast-iron mounting baseplate + rubber pads
  const basePlate = new THREE.Mesh(track(new THREE.BoxGeometry(0.48, 0.045, 0.26)), darkMat);
  basePlate.position.set(0, 0.0225, 0);
  root.add(basePlate);

  // 2. Electric motor main barrel
  const motorBarrel = new THREE.Mesh(track(new THREE.CylinderGeometry(0.115, 0.115, 0.26, 24)), motorMat);
  motorBarrel.rotation.z = Math.PI / 2;
  motorBarrel.position.set(-0.08, 0.17, 0);
  root.add(motorBarrel);

  // 3. Cooling fins around motor barrel (radial ribs)
  for (let i = 0; i < 10; i++) {
    const ang = (i / 10) * Math.PI * 2;
    const fin = new THREE.Mesh(track(new THREE.BoxGeometry(0.22, 0.012, 0.024)), motorMat);
    fin.position.set(-0.08, 0.17 + Math.sin(ang) * 0.118, Math.cos(ang) * 0.118);
    fin.rotation.x = -ang;
    root.add(fin);
  }

  // 4. Rear fan cowl
  const cowl = new THREE.Mesh(track(new THREE.CylinderGeometry(0.112, 0.105, 0.065, 24)), darkMat);
  cowl.rotation.z = Math.PI / 2;
  cowl.position.set(-0.23, 0.17, 0);
  root.add(cowl);

  // 5. Top electrical junction box
  const jbox = new THREE.Mesh(track(new THREE.BoxGeometry(0.095, 0.065, 0.085)), darkMat);
  jbox.position.set(-0.08, 0.305, 0);
  root.add(jbox);

  // 6. Rotating shaft & coupling hub
  const shaft = new THREE.Group();
  shaft.position.set(0.085, 0.17, 0);
  const shaftRod = new THREE.Mesh(track(new THREE.CylinderGeometry(0.018, 0.018, 0.09, 14)), steelMat);
  shaftRod.rotation.z = Math.PI / 2;
  shaft.add(shaftRod);
  const keyFin = new THREE.Mesh(track(new THREE.BoxGeometry(0.055, 0.048, 0.012)), darkMat);
  shaft.add(keyFin);
  root.add(shaft);

  // 7. Spiral volute pump casing
  const volute = new THREE.Mesh(track(new THREE.CylinderGeometry(0.115, 0.115, 0.095, 28)), voluteMat);
  volute.rotation.z = Math.PI / 2;
  volute.position.set(0.165, 0.17, 0);
  root.add(volute);

  // 8. Front suction flange (2") + Top discharge flange (1½")
  const sucFlange = new THREE.Mesh(track(new THREE.CylinderGeometry(0.058, 0.058, 0.032, 20)), steelMat);
  sucFlange.rotation.z = Math.PI / 2;
  sucFlange.position.set(0.225, 0.17, 0);
  root.add(sucFlange);

  const dischNeck = new THREE.Mesh(track(new THREE.CylinderGeometry(0.032, 0.036, 0.09, 18)), voluteMat);
  dischNeck.position.set(0.165, 0.295, 0);
  root.add(dischNeck);

  const dischFlange = new THREE.Mesh(track(new THREE.CylinderGeometry(0.052, 0.052, 0.022, 18)), steelMat);
  dischFlange.position.set(0.165, 0.34, 0);
  root.add(dischFlange);

  // 9. Engraved unit nameplate facing operator (+Z)
  const plateTex = track(createNameplateTexture(label, 'CENTRÍFUGA 3450 RPM', '#38bdf8', anisotropy));
  const plateMat = track(
    new THREE.MeshBasicMaterial({ map: plateTex, toneMapped: false }),
  );
  const plate = new THREE.Mesh(track(new THREE.PlaneGeometry(0.18, 0.068)), plateMat);
  plate.position.set(-0.08, 0.17, 0.132);
  root.add(plate);

  return { root, shaft };
}

/** Builds a composite handwheel valve with brass body, rising stem, color-coded handwheel, and nameplate */
function buildCompositeValve(opts: {
  id: PumpValveId;
  tag: string;
  wheelColor: number;
  brassMat: THREE.Material;
  steelMat: THREE.Material;
  anisotropy: number;
  track: <T extends { dispose: () => void }>(item: T) => T;
}): {
  root: THREE.Group;
  wheelGroup: THREE.Group;
  stem: THREE.Mesh;
  highlightMeshes: THREE.Mesh[];
  collider: THREE.Mesh;
} {
  const { id, tag, wheelColor, brassMat, steelMat, anisotropy, track } = opts;
  const root = new THREE.Group();
  root.name = `P2_VALVE_${id}`;

  const body = new THREE.Mesh(track(new THREE.CylinderGeometry(0.038, 0.038, 0.095, 16)), brassMat);
  body.rotation.z = Math.PI / 2;
  root.add(body);

  const bonnet = new THREE.Mesh(track(new THREE.CylinderGeometry(0.026, 0.032, 0.068, 12)), brassMat);
  bonnet.position.set(0, 0.048, 0);
  root.add(bonnet);

  const stem = new THREE.Mesh(track(new THREE.CylinderGeometry(0.009, 0.009, 0.085, 12)), steelMat);
  stem.position.set(0, 0.095, 0);
  root.add(stem);

  const wheelMat = track(
    new THREE.MeshStandardMaterial({
      color: wheelColor,
      roughness: 0.42,
      metalness: 0.35,
    }),
  );

  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(0, 0.115, 0);
  const rim = new THREE.Mesh(track(new THREE.TorusGeometry(0.068, 0.011, 10, 24)), wheelMat);
  rim.rotation.x = Math.PI / 2;
  wheelGroup.add(rim);

  for (let s = 0; s < 4; s++) {
    const spoke = new THREE.Mesh(track(new THREE.CylinderGeometry(0.006, 0.006, 0.132, 8)), wheelMat);
    spoke.rotation.z = Math.PI / 2;
    spoke.rotation.y = (s * Math.PI) / 4;
    wheelGroup.add(spoke);
  }
  const hub = new THREE.Mesh(track(new THREE.CylinderGeometry(0.018, 0.018, 0.02, 12)), steelMat);
  wheelGroup.add(hub);
  root.add(wheelGroup);

  // Small crisp tag plate directly under valve
  const tagTex = track(createNameplateTexture(tag, id === 'V_ESTRANG' ? 'ESTRANG.' : 'VÁLVULA', '#f59e0b', anisotropy));
  const tagMat = track(new THREE.MeshBasicMaterial({ map: tagTex, toneMapped: false }));
  const tagPlane = new THREE.Mesh(track(new THREE.PlaneGeometry(0.13, 0.048)), tagMat);
  tagPlane.position.set(0, -0.072, 0.042);
  root.add(tagPlane);

  const collider = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.19, 0.25, 0.19)),
    track(new THREE.MeshBasicMaterial({ visible: false })),
  );
  collider.position.set(0, 0.04, 0);
  root.add(collider);

  return {
    root,
    wheelGroup,
    stem,
    highlightMeshes: [rim, body, bonnet],
    collider,
  };
}

/** Builds a Bourdon pressure gauge assembly with live rotating needle */
function buildBourdonGauge(opts: {
  title: string;
  unit: string;
  minVal: number;
  maxVal: number;
  majorStep: number;
  minorStep: number;
  vacuumArc?: boolean;
  brassMat: THREE.Material;
  anisotropy: number;
  track: <T extends { dispose: () => void }>(item: T) => T;
}): {
  root: THREE.Group;
  needlePivot: THREE.Group;
  collider: THREE.Mesh;
  highlightMeshes: THREE.Mesh[];
  setValue: (val: number) => void;
} {
  const { brassMat, anisotropy, track } = opts;
  const root = new THREE.Group();

  // Bottom brass stem
  const stem = new THREE.Mesh(track(new THREE.CylinderGeometry(0.012, 0.012, 0.08, 12)), brassMat);
  stem.position.set(0, -0.095, 0);
  root.add(stem);

  // Cylindrical brass housing
  const caseMesh = new THREE.Mesh(track(new THREE.CylinderGeometry(0.088, 0.088, 0.045, 32)), brassMat);
  caseMesh.rotation.x = Math.PI / 2;
  root.add(caseMesh);

  // Matte dial face
  const dialTex = track(createBourdonDialTexture(opts));
  const dialMat = track(new THREE.MeshBasicMaterial({ map: dialTex, toneMapped: false }));
  const dialFace = new THREE.Mesh(track(new THREE.CircleGeometry(0.078, 36)), dialMat);
  dialFace.position.set(0, 0, 0.0235);
  root.add(dialFace);

  // Live needle pivot
  const needlePivot = new THREE.Group();
  needlePivot.position.set(0, 0, 0.026);
  const needleMat = track(new THREE.MeshBasicMaterial({ color: 0x111827, toneMapped: false }));
  const needleBlade = new THREE.Mesh(track(new THREE.BoxGeometry(0.062, 0.0045, 0.0015)), needleMat);
  needleBlade.position.set(0.022, 0, 0);
  needlePivot.add(needleBlade);
  const cap = new THREE.Mesh(track(new THREE.CircleGeometry(0.009, 16)), needleMat);
  cap.position.set(0, 0, 0.001);
  needlePivot.add(cap);
  root.add(needlePivot);

  // Front glass cover
  const glassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.16,
      roughness: 0.06,
      metalness: 0,
      depthWrite: false,
    }),
  );
  const glass = new THREE.Mesh(track(new THREE.CircleGeometry(0.08, 32)), glassMat);
  glass.position.set(0, 0, 0.029);
  root.add(glass);

  const collider = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.11, 0.11, 0.09, 16)),
    track(new THREE.MeshBasicMaterial({ visible: false })),
  );
  collider.rotation.x = Math.PI / 2;
  root.add(collider);

  // Canvas angle 135° (bottom-left) clockwise to 405° (bottom-right) -> in Three.js CCW Z rotation:
  // Canvas angle θ_canvas maps to Three.js rotation.z = -θ_canvas
  const setValue = (val: number) => {
    const clamped = Math.max(opts.minVal, Math.min(opts.maxVal, val));
    const frac = (clamped - opts.minVal) / (opts.maxVal - opts.minVal);
    const canvasAng = Math.PI * 0.75 + frac * Math.PI * 1.5;
    needlePivot.rotation.z = -canvasAng;
  };
  setValue(opts.minVal < 0 ? 0 : opts.minVal);

  return {
    root,
    needlePivot,
    collider,
    highlightMeshes: [caseMesh],
    setValue,
  };
}

function addPipeRun(
  parent: THREE.Group,
  points: THREE.Vector3[],
  radius: number,
  mat: THREE.Material,
  track: <T extends { dispose: () => void }>(item: T) => T,
): void {
  const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.08);
  const geo = track(new THREE.TubeGeometry(curve, Math.max(16, points.length * 10), radius, 14, false));
  const mesh = new THREE.Mesh(geo, mat);
  parent.add(mesh);
}

export function buildPumpBench(
  scene: THREE.Scene,
  room: THREE.Group,
  config: PumpSimConfig,
  maxAnisotropy: number,
): PumpBenchBuildResult {
  const group = new THREE.Group();
  group.name = 'BENCH_PRACTICA_2_BOMBAS';
  scene.add(group);

  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const interactables: PumpInteractable[] = [];
  const colliderBoxes: THREE.Box3[] = [];

  // Resolve 30_ANCHORS_THREEJS anchors (with fallback to verified room positions)
  const origin = resolveAnchor(room, 'ANCHOR_P2_BENCH_ORIGIN');
  const playerSpawn = resolveAnchor(room, 'ANCHOR_P2_PLAYER_SPAWN');
  const pSucTank = resolveAnchor(room, 'ANCHOR_P2_TANK_SUCTION');
  const pPump1 = resolveAnchor(room, 'ANCHOR_P2_PUMP_1');
  const pPump2 = resolveAnchor(room, 'ANCHOR_P2_PUMP_2');
  const pPanel = resolveAnchor(room, 'ANCHOR_P2_PANEL_CTRL');
  const pGaugeSuc = resolveAnchor(room, 'ANCHOR_P2_GAUGE_SUC');
  const pGaugeDesc = resolveAnchor(room, 'ANCHOR_P2_GAUGE_DESC');
  const pVSuc1 = resolveAnchor(room, 'ANCHOR_P2_VALVE_SUC1');
  const pVSuc2 = resolveAnchor(room, 'ANCHOR_P2_VALVE_SUC2');
  const pVSerie = resolveAnchor(room, 'ANCHOR_P2_VALVE_SERIE');
  const pVPar1 = resolveAnchor(room, 'ANCHOR_P2_VALVE_PAR1');
  const pVEstrang = resolveAnchor(room, 'ANCHOR_P2_VALVE_ESTRANG');
  const pVCebado = resolveAnchor(room, 'ANCHOR_P2_VALVE_CEBADO');
  const pExpansion = resolveAnchor(room, 'ANCHOR_P2_EXPANSION');
  const pAforo = resolveAnchor(room, 'ANCHOR_P2_TANK_AFORO');
  const pVDren = resolveAnchor(room, 'ANCHOR_P2_VALVE_DREN');

  // Shared PBR material palette (varied roughness >= 0.25 between adjacent parts)
  const galvTex = track(createGalvanizedTexture(maxAnisotropy));
  const pipe2Mat = track(
    new THREE.MeshStandardMaterial({
      map: galvTex,
      color: 0x8ea1a8,
      roughness: 0.44,
      metalness: 0.72,
    }),
  );
  const pipe15Mat = track(
    new THREE.MeshStandardMaterial({
      map: galvTex,
      color: 0x6f828a,
      roughness: 0.48,
      metalness: 0.68,
    }),
  );
  const frameMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x263138,
      roughness: 0.72,
      metalness: 0.35,
    }),
  );
  const tankSteelMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.56,
      metalness: 0.52,
    }),
  );
  const motorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x16537e,
      roughness: 0.42,
      metalness: 0.32,
    }),
  );
  const voluteMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1e4058,
      roughness: 0.52,
      metalness: 0.48,
    }),
  );
  const brassMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xb88c3b,
      roughness: 0.30,
      metalness: 0.86,
    }),
  );
  const steelMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.24,
      metalness: 0.90,
    }),
  );
  const darkMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1b2128,
      roughness: 0.78,
      metalness: 0.22,
    }),
  );

  // 1. Structural Steel Skid Frame supporting Pumps 1 & 2 (flush on floor y=0)
  const skidW = 2.6;
  const skidH = 0.42;
  const skidD = 0.88;
  const skidTop = new THREE.Mesh(track(new THREE.BoxGeometry(skidW, 0.055, skidD)), frameMat);
  skidTop.position.set(origin.x - 0.15, skidH - 0.0275, origin.z + 0.04);
  group.add(skidTop);

  for (const dx of [-skidW / 2 + 0.08, 0, skidW / 2 - 0.08]) {
    for (const dz of [-skidD / 2 + 0.08, skidD / 2 - 0.08]) {
      const leg = new THREE.Mesh(track(new THREE.BoxGeometry(0.065, skidH - 0.05, 0.065)), frameMat);
      leg.position.set(origin.x - 0.15 + dx, (skidH - 0.05) / 2, origin.z + 0.04 + dz);
      group.add(leg);
    }
  }
  // Back support stanchions for upper manifold & control cabinet
  for (const xPos of [origin.x - 1.15, origin.x + 0.05, origin.x + 1.05]) {
    const post = new THREE.Mesh(track(new THREE.BoxGeometry(0.055, 1.85, 0.055)), frameMat);
    post.position.set(xPos, 0.925, origin.z - 0.56);
    group.add(post);
  }
  const crossRail = new THREE.Mesh(track(new THREE.BoxGeometry(2.35, 0.055, 0.055)), frameMat);
  crossRail.position.set(origin.x - 0.05, 1.38, origin.z - 0.56);
  group.add(crossRail);

  // 2. Suction Reservoir Tank (left) + Thermometer
  const sucTankW = 0.78;
  const sucTankH = 1.05;
  const sucTankD = 0.78;
  const sucTankGroup = new THREE.Group();
  sucTankGroup.position.set(pSucTank.x, 0, pSucTank.z);
  const sucBody = new THREE.Mesh(track(new THREE.BoxGeometry(sucTankW, sucTankH, sucTankD)), tankSteelMat);
  sucBody.position.set(0, sucTankH / 2, 0);
  sucTankGroup.add(sucBody);

  const sucLabelTex = track(createNameplateTexture('TANQUE SUCCIÓN', 'RESERVORIO 2" (z_s)', '#38bdf8', maxAnisotropy));
  const sucLabel = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.46, 0.16)),
    track(new THREE.MeshBasicMaterial({ map: sucLabelTex, toneMapped: false })),
  );
  sucLabel.position.set(0, 0.82, sucTankD / 2 + 0.005);
  sucTankGroup.add(sucLabel);

  // Suction water sight tube
  const sucWaterMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      roughness: 0.18,
      metalness: 0.05,
      transparent: true,
      opacity: 0.78,
    }),
  );
  const sucWaterCol = new THREE.Mesh(track(new THREE.CylinderGeometry(0.016, 0.016, 1, 14)), sucWaterMat);
  sucWaterCol.position.set(0.24, 0.35, sucTankD / 2 + 0.025);
  sucTankGroup.add(sucWaterCol);

  // Thermometer mounted on front-left of suction tank
  const thermoTex = track(createThermometerScaleTexture(maxAnisotropy));
  const thermoBoard = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.085, 0.26)),
    track(new THREE.MeshBasicMaterial({ map: thermoTex, toneMapped: false })),
  );
  thermoBoard.position.set(-0.24, 0.62, sucTankD / 2 + 0.012);
  sucTankGroup.add(thermoBoard);

  const thermoFrac = Math.max(0, Math.min(1, config.waterTempC / 50));
  const thermoRed = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.0045, 0.0045, 0.04 + thermoFrac * 0.18, 10)),
    track(new THREE.MeshBasicMaterial({ color: 0xdc2626, toneMapped: false })),
  );
  thermoRed.position.set(-0.24, 0.51 + (0.04 + thermoFrac * 0.18) / 2, sucTankD / 2 + 0.02);
  sucTankGroup.add(thermoRed);

  const thermoCollider = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.16, 0.32, 0.10)),
    track(new THREE.MeshBasicMaterial({ visible: false })),
  );
  thermoCollider.position.set(-0.24, 0.62, sucTankD / 2 + 0.03);
  sucTankGroup.add(thermoCollider);

  group.add(sucTankGroup);

  const thermoWorld = new THREE.Vector3(pSucTank.x - 0.24, 0.62, pSucTank.z + sucTankD / 2 + 0.02);
  interactables.push({
    id: 'p2_thermometer',
    kind: 'suction_thermometer',
    label: 'Termómetro tanque de succión (°C)',
    actionHint: 'Clic para acercar y leer T_agua',
    collider: thermoCollider,
    highlightMeshes: [thermoBoard],
    zoomTarget: thermoWorld,
    zoomNormal: new THREE.Vector3(0, 0, 1),
    zoomDist: 0.36,
    zoomMinDist: 0.22,
    zoomMaxDist: 0.55,
    zoomFullDist: 0.42,
    loupeMinSpanM: 0.07,
  });

  // 3. Pump 1 & Pump 2 Composite Units
  const pump1Build = buildCentrifugalPumpMesh('BOMBA 1', motorMat, voluteMat, steelMat, darkMat, maxAnisotropy, track);
  pump1Build.root.position.copy(pPump1);
  group.add(pump1Build.root);

  const pump2Build = buildCentrifugalPumpMesh('BOMBA 2', motorMat, voluteMat, steelMat, darkMat, maxAnisotropy, track);
  pump2Build.root.position.copy(pPump2);
  group.add(pump2Build.root);

  // 4. Piping Network: Suction 2" (r=0.031 m) & Discharge 1.5" (r=0.024 m) + Expansion 1.5" -> 2"
  const r2 = 0.031;
  const r15 = 0.024;
  // Suction main header from suction tank to Pump 1 & Pump 2
  addPipeRun(
    group,
    [
      new THREE.Vector3(pSucTank.x + sucTankW / 2, 0.46, pSucTank.z + 0.14),
      new THREE.Vector3(pVSuc1.x, 0.46, pVSuc1.z),
      new THREE.Vector3(pPump1.x + 0.22, pPump1.y + 0.17, pPump1.z),
    ],
    r2,
    pipe2Mat,
    track,
  );
  // Suction tap vertical riser to suction gauge
  addPipeRun(
    group,
    [
      new THREE.Vector3(pGaugeSuc.x, 0.46, pVSuc1.z),
      new THREE.Vector3(pGaugeSuc.x, pGaugeSuc.y - 0.10, pGaugeSuc.z),
    ],
    0.012,
    brassMat,
    track,
  );
  // Parallel suction branch to Pump 2 via V_SUC2
  addPipeRun(
    group,
    [
      new THREE.Vector3(pSucTank.x + sucTankW / 2, 0.46, pSucTank.z + 0.26),
      new THREE.Vector3(pVSuc2.x - 0.35, 0.46, pVSuc2.z),
      new THREE.Vector3(pVSuc2.x, pVSuc2.y, pVSuc2.z),
      new THREE.Vector3(pPump2.x + 0.22, pPump2.y + 0.17, pPump2.z),
    ],
    r2,
    pipe2Mat,
    track,
  );
  // Pump 1 discharge riser (1.5") splitting to V_SERIE (to B2 suction) and V_PAR1 (to upper discharge collector)
  addPipeRun(
    group,
    [
      new THREE.Vector3(pPump1.x + 0.165, pPump1.y + 0.34, pPump1.z),
      new THREE.Vector3(pPump1.x + 0.165, pVSerie.y, pVSerie.z),
      new THREE.Vector3(pVSerie.x, pVSerie.y, pVSerie.z),
      new THREE.Vector3(pPump2.x + 0.22, pVSerie.y, pPump2.z),
      new THREE.Vector3(pPump2.x + 0.22, pPump2.y + 0.17, pPump2.z),
    ],
    r15,
    pipe15Mat,
    track,
  );
  // Parallel bypass line from B1 discharge up through V_PAR1 into common discharge header
  addPipeRun(
    group,
    [
      new THREE.Vector3(pPump1.x + 0.165, pVSerie.y, pVSerie.z),
      new THREE.Vector3(pVPar1.x, pVPar1.y, pVPar1.z),
      new THREE.Vector3(pPump2.x + 0.165, pVPar1.y, pVPar1.z),
      new THREE.Vector3(pGaugeDesc.x, 1.18, pVEstrang.z),
    ],
    r15,
    pipe15Mat,
    track,
  );
  // Pump 2 discharge riser into common discharge header
  addPipeRun(
    group,
    [
      new THREE.Vector3(pPump2.x + 0.165, pPump2.y + 0.34, pPump2.z),
      new THREE.Vector3(pPump2.x + 0.165, pVPar1.y, pVPar1.z),
    ],
    r15,
    pipe15Mat,
    track,
  );
  // Discharge header through V_ESTRANG to Sudden Expansion 1.5" -> 2"
  addPipeRun(
    group,
    [
      new THREE.Vector3(pGaugeDesc.x, 1.18, pVEstrang.z),
      new THREE.Vector3(pVEstrang.x, pVEstrang.y, pVEstrang.z),
      new THREE.Vector3(pExpansion.x, pExpansion.y, pExpansion.z),
    ],
    r15,
    pipe15Mat,
    track,
  );
  // Discharge gauge stem riser
  addPipeRun(
    group,
    [
      new THREE.Vector3(pGaugeDesc.x, 1.18, pVEstrang.z),
      new THREE.Vector3(pGaugeDesc.x, pGaugeDesc.y - 0.10, pGaugeDesc.z),
    ],
    0.012,
    brassMat,
    track,
  );
  // Sudden Expansion fitting (1.5" -> 2" flanged reducer-expander) + 2" discharge drop into Aforo Tank
  const expFlangeA = new THREE.Mesh(track(new THREE.CylinderGeometry(0.052, 0.052, 0.025, 20)), brassMat);
  expFlangeA.rotation.z = Math.PI / 2;
  expFlangeA.position.copy(pExpansion);
  group.add(expFlangeA);

  const expPlateTex = track(createNameplateTexture('EXPANSIÓN', '1½" → 2" (Borda)', '#22c55e', maxAnisotropy));
  const expPlate = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.18, 0.068)),
    track(new THREE.MeshBasicMaterial({ map: expPlateTex, toneMapped: false })),
  );
  expPlate.position.set(pExpansion.x + 0.08, pExpansion.y + 0.085, pExpansion.z + 0.035);
  group.add(expPlate);

  addPipeRun(
    group,
    [
      new THREE.Vector3(pExpansion.x, pExpansion.y, pExpansion.z),
      new THREE.Vector3(pAforo.x, pExpansion.y, pAforo.z),
      new THREE.Vector3(pAforo.x, 0.92, pAforo.z),
    ],
    r2,
    pipe2Mat,
    track,
  );

  // Priming sight dome on top of priming manifold (shows fill level during priming!)
  const primeDomeGlass = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.032, 0.032, 0.14, 20)),
    track(
      new THREE.MeshPhysicalMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.35,
        roughness: 0.08,
        depthWrite: false,
      }),
    ),
  );
  primeDomeGlass.position.set(pVCebado.x, pVCebado.y + 0.18, pVCebado.z);
  group.add(primeDomeGlass);

  const primeWaterMesh = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.026, 0.026, 0.12, 18)),
    track(new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.18, transparent: true, opacity: 0.85 })),
  );
  primeWaterMesh.position.set(pVCebado.x, pVCebado.y + 0.12, pVCebado.z);
  primeWaterMesh.scale.y = 0.01;
  group.add(primeWaterMesh);

  // 5. Six Interactive Handwheel Valves + Priming Valve + Drain Valve
  const valveSpecs: Array<{
    id: PumpValveId;
    pos: THREE.Vector3;
    tag: string;
    label: string;
    hint: string;
    color: number;
    kind: PumpInteractableKind;
  }> = [
    {
      id: 'V_SUC1',
      pos: pVSuc1,
      tag: 'V_SUC1',
      label: 'Válvula succión Bomba 1 (2")',
      hint: 'Clic: abrir/cerrar · Rueda/arrastrar: ajustar',
      color: 0x1d4ed8,
      kind: 'pump_valve',
    },
    {
      id: 'V_SUC2',
      pos: pVSuc2,
      tag: 'V_SUC2',
      label: 'Válvula succión Bomba 2 (2")',
      hint: 'Clic: abrir/cerrar (cerrada en serie / abierta en paralelo)',
      color: 0x1d4ed8,
      kind: 'pump_valve',
    },
    {
      id: 'V_SERIE',
      pos: pVSerie,
      tag: 'V_SERIE',
      label: 'Válvula interconexión SERIE (B1 → B2)',
      hint: 'Clic: abrir en SERIE / cerrar en PARALELO',
      color: 0xd97706,
      kind: 'pump_valve',
    },
    {
      id: 'V_PAR1',
      pos: pVPar1,
      tag: 'V_PAR1',
      label: 'Válvula descarga PARALELO B1',
      hint: 'Clic: abrir en PARALELO / cerrar en SERIE',
      color: 0x059669,
      kind: 'pump_valve',
    },
    {
      id: 'V_ESTRANG',
      pos: pVEstrang,
      tag: 'V_ESTRANG',
      label: 'Válvula de estrangulamiento (descarga)',
      hint: 'Arrastrar o rueda del ratón para regular caudal',
      color: 0xb91c1c,
      kind: 'pump_valve',
    },
    {
      id: 'V_CEBADO',
      pos: pVCebado,
      tag: 'V_CEBADO',
      label: 'Válvula de cebado y purga de aire',
      hint: 'Clic repetido para cebar las carcasas antes de encender',
      color: 0x0284c7,
      kind: 'pump_prime',
    },
    {
      id: 'V_DREN',
      pos: pVDren,
      tag: 'V_DREN',
      label: 'Llave de drenaje del tanque de aforo',
      hint: 'Clic: cerrar para aforar 0.018 m³ / abrir para vaciar',
      color: 0x475569,
      kind: 'pump_drain',
    },
  ];

  const valveVisuals = new Map<
    PumpValveId,
    { wheelGroup: THREE.Group; stem: THREE.Mesh; baseStemY: number }
  >();

  for (const vs of valveSpecs) {
    const built = buildCompositeValve({
      id: vs.id,
      tag: vs.tag,
      wheelColor: vs.color,
      brassMat,
      steelMat,
      anisotropy: maxAnisotropy,
      track,
    });
    built.root.position.copy(vs.pos);
    group.add(built.root);
    valveVisuals.set(vs.id, {
      wheelGroup: built.wheelGroup,
      stem: built.stem,
      baseStemY: 0.085,
    });
    interactables.push({
      id: `p2_${vs.id}`,
      kind: vs.kind,
      valveId: vs.id,
      label: vs.label,
      actionHint: vs.hint,
      collider: built.collider,
      highlightMeshes: built.highlightMeshes,
    });
  }

  // 6. Wall-Mounted Industrial Electrical Control Panel (Switches B1/B2, Pilot Lamps, Analog BHP Wattmeter)
  const panelGroup = new THREE.Group();
  panelGroup.position.copy(pPanel);
  const cabinet = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.92, 0.64, 0.22)),
    track(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.52, metalness: 0.45 })),
  );
  panelGroup.add(cabinet);

  // Analog Wattmeter mounted in top half of cabinet
  const wattTex = track(createWattmeterDialTexture(maxAnisotropy));
  const wattFace = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.46, 0.29)),
    track(new THREE.MeshBasicMaterial({ map: wattTex, toneMapped: false })),
  );
  wattFace.position.set(0, 0.13, 0.114);
  panelGroup.add(wattFace);

  const wattNeedlePivot = new THREE.Group();
  wattNeedlePivot.position.set(0, 0.13 - 0.29 * 0.36, 0.118);
  const wattNeedle = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.18, 0.006, 0.002)),
    track(new THREE.MeshBasicMaterial({ color: 0xb91c1c, toneMapped: false })),
  );
  wattNeedle.position.set(0.08, 0, 0);
  wattNeedlePivot.add(wattNeedle);
  panelGroup.add(wattNeedlePivot);

  const wattCollider = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.50, 0.32, 0.08)),
    track(new THREE.MeshBasicMaterial({ visible: false })),
  );
  wattCollider.position.set(0, 0.13, 0.12);
  panelGroup.add(wattCollider);

  interactables.push({
    id: 'p2_wattmeter',
    kind: 'panel_wattmeter',
    label: 'Vatímetro analógico BHP (kW)',
    actionHint: 'Clic para acercar y leer potencia al freno BHP (kW)',
    collider: wattCollider,
    highlightMeshes: [wattFace],
    zoomTarget: new THREE.Vector3(pPanel.x, pPanel.y + 0.13, pPanel.z + 0.115),
    zoomNormal: new THREE.Vector3(0, 0, 1),
    zoomDist: 0.42,
    zoomMinDist: 0.24,
    zoomMaxDist: 0.65,
    zoomFullDist: 0.46,
    loupeMinSpanM: 0.12,
  });

  // B1 & B2 Physical Breaker Switches + Pilot Lamps
  const makePumpSwitch = (unit: 'B1' | 'B2', xOff: number) => {
    const swGroup = new THREE.Group();
    swGroup.position.set(xOff, -0.15, 0.114);

    const plateTex = track(
      createNameplateTexture(unit === 'B1' ? 'BOMBA 1' : 'BOMBA 2', 'ARRANQUE / PARO', '#0ea5e9', maxAnisotropy),
    );
    const plate = new THREE.Mesh(
      track(new THREE.PlaneGeometry(0.24, 0.088)),
      track(new THREE.MeshBasicMaterial({ map: plateTex, toneMapped: false })),
    );
    plate.position.set(0, 0.075, 0.002);
    swGroup.add(plate);

    const leverPivot = new THREE.Group();
    leverPivot.position.set(0, -0.025, 0.01);
    const lever = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.036, 0.085, 0.042)),
      track(new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.38, metalness: 0.25 })),
    );
    lever.position.set(0, 0.025, 0.02);
    leverPivot.add(lever);
    swGroup.add(leverPivot);

    const lampMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        emissive: 0x000000,
        emissiveIntensity: 0,
        roughness: 0.2,
      }),
    );
    const lamp = new THREE.Mesh(track(new THREE.SphereGeometry(0.022, 16, 12)), lampMat);
    lamp.position.set(0.085, -0.02, 0.008);
    swGroup.add(lamp);

    const col = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.26, 0.20, 0.10)),
      track(new THREE.MeshBasicMaterial({ visible: false })),
    );
    swGroup.add(col);
    panelGroup.add(swGroup);

    interactables.push({
      id: `p2_switch_${unit}`,
      kind: 'pump_switch',
      pumpUnit: unit,
      label: unit === 'B1' ? 'Interruptor Bomba 1' : 'Interruptor Bomba 2',
      actionHint: `Clic para encender o apagar ${unit}`,
      collider: col,
      highlightMeshes: [lever],
    });

    return { leverPivot, lampMat };
  };

  const swB1 = makePumpSwitch('B1', -0.24);
  const swB2 = makePumpSwitch('B2', 0.24);

  // Subtle priming pilot lamp in center bottom of panel
  const primeLampMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.2,
    }),
  );
  const primeLamp = new THREE.Mesh(track(new THREE.SphereGeometry(0.018, 16, 12)), primeLampMat);
  primeLamp.position.set(0, -0.17, 0.118);
  panelGroup.add(primeLamp);

  group.add(panelGroup);

  // 7. Suction & Discharge Bourdon Pressure Gauges
  const suctionGauge = buildBourdonGauge({
    title: 'SUCCIÓN (2")',
    unit: 'kPa (man)',
    minVal: -60,
    maxVal: 40,
    majorStep: 20,
    minorStep: 2,
    vacuumArc: true,
    brassMat,
    anisotropy: maxAnisotropy,
    track,
  });
  suctionGauge.root.position.copy(pGaugeSuc);
  group.add(suctionGauge.root);

  interactables.push({
    id: 'p2_gauge_suction',
    kind: 'gauge_suction',
    label: 'Manovacuómetro de Succión (kPa)',
    actionHint: 'Clic para acercar y leer presión de succión P_suc',
    collider: suctionGauge.collider,
    highlightMeshes: suctionGauge.highlightMeshes,
    zoomTarget: pGaugeSuc.clone().add(new THREE.Vector3(0, 0, 0.025)),
    zoomNormal: new THREE.Vector3(0, 0, 1),
    zoomDist: 0.28,
    zoomMinDist: 0.18,
    zoomMaxDist: 0.45,
    zoomFullDist: 0.32,
    loupeMinSpanM: 0.06,
  });

  const dischargeGauge = buildBourdonGauge({
    title: 'DESCARGA (1½")',
    unit: 'kPa (man)',
    minVal: 0,
    maxVal: 360,
    majorStep: 60,
    minorStep: 10,
    vacuumArc: false,
    brassMat,
    anisotropy: maxAnisotropy,
    track,
  });
  dischargeGauge.root.position.copy(pGaugeDesc);
  group.add(dischargeGauge.root);

  interactables.push({
    id: 'p2_gauge_discharge',
    kind: 'gauge_discharge',
    label: 'Manómetro de Descarga (kPa)',
    actionHint: 'Clic para acercar y leer presión de descarga P_desc',
    collider: dischargeGauge.collider,
    highlightMeshes: dischargeGauge.highlightMeshes,
    zoomTarget: pGaugeDesc.clone().add(new THREE.Vector3(0, 0, 0.025)),
    zoomNormal: new THREE.Vector3(0, 0, 1),
    zoomDist: 0.28,
    zoomMinDist: 0.18,
    zoomMaxDist: 0.45,
    zoomFullDist: 0.32,
    loupeMinSpanM: 0.06,
  });

  // 8. Volumetric Aforo Tank (0.45 m × 0.40 m = 0.18 m² -> 10 cm = 0.018 m³) + Optical Borosilicate Sight Glass
  const aforoW = 0.45;
  const aforoD = 0.40;
  const aforoH = config.aforoTankHeightM;
  const aforoBaseY = 0.26; // Raised on legs so drain valve sits underneath

  const aforoGroup = new THREE.Group();
  aforoGroup.position.set(pAforo.x, 0, pAforo.z);

  // Support legs
  for (const dx of [-aforoW / 2 + 0.04, aforoW / 2 - 0.04]) {
    for (const dz of [-aforoD / 2 + 0.04, aforoD / 2 - 0.04]) {
      const leg = new THREE.Mesh(track(new THREE.BoxGeometry(0.04, aforoBaseY, 0.04)), frameMat);
      leg.position.set(dx, aforoBaseY / 2, dz);
      aforoGroup.add(leg);
    }
  }

  // Open-top steel tank shell (4 walls + floor)
  const wallT = 0.016;
  const floorMesh = new THREE.Mesh(track(new THREE.BoxGeometry(aforoW, wallT, aforoD)), tankSteelMat);
  floorMesh.position.set(0, aforoBaseY + wallT / 2, 0);
  aforoGroup.add(floorMesh);

  const backWall = new THREE.Mesh(track(new THREE.BoxGeometry(aforoW, aforoH, wallT)), tankSteelMat);
  backWall.position.set(0, aforoBaseY + aforoH / 2, -aforoD / 2 + wallT / 2);
  aforoGroup.add(backWall);

  const frontWall = new THREE.Mesh(track(new THREE.BoxGeometry(aforoW, aforoH, wallT)), tankSteelMat);
  frontWall.position.set(0, aforoBaseY + aforoH / 2, aforoD / 2 - wallT / 2);
  aforoGroup.add(frontWall);

  const leftWall = new THREE.Mesh(track(new THREE.BoxGeometry(wallT, aforoH, aforoD)), tankSteelMat);
  leftWall.position.set(-aforoW / 2 + wallT / 2, aforoBaseY + aforoH / 2, 0);
  aforoGroup.add(leftWall);

  const rightWall = new THREE.Mesh(track(new THREE.BoxGeometry(wallT, aforoH, aforoD)), tankSteelMat);
  rightWall.position.set(aforoW / 2 - wallT / 2, aforoBaseY + aforoH / 2, 0);
  aforoGroup.add(rightWall);

  // Interior rising water body + pouring stream
  const aforoInnerWater = new THREE.Mesh(
    track(new THREE.BoxGeometry(aforoW - 0.036, 1, aforoD - 0.036)),
    track(
      new THREE.MeshStandardMaterial({
        color: 0x0284c7,
        roughness: 0.14,
        metalness: 0.05,
        transparent: true,
        opacity: 0.72,
      }),
    ),
  );
  aforoInnerWater.position.set(0, aforoBaseY + 0.02, 0);
  aforoInnerWater.scale.y = 0.005;
  aforoGroup.add(aforoInnerWater);

  const jetMesh = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.018, 0.022, 0.65, 16)),
    track(
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        roughness: 0.12,
        transparent: true,
        opacity: 0.68,
      }),
    ),
  );
  jetMesh.position.set(0, aforoBaseY + 0.35, 0);
  jetMesh.visible = false;
  aforoGroup.add(jetMesh);

  // High-contrast graduated scale board + borosilicate sight glass + concave meniscus
  const boardW = 0.22;
  const boardH = aforoH + 0.12;
  const maxScaleCm = Math.round(aforoH * 100);
  const aforoScaleTex = track(
    createAforoVolumeScaleTexture(
      boardW,
      boardH,
      maxScaleCm,
      config.aforoTankAreaM2,
      config.referenceVolumeM3,
      maxAnisotropy,
    ),
  );
  const scaleBoard = new THREE.Mesh(
    track(new THREE.PlaneGeometry(boardW, boardH)),
    track(new THREE.MeshBasicMaterial({ map: aforoScaleTex, toneMapped: false })),
  );
  const boardCenterY = aforoBaseY + aforoH / 2 + 0.05;
  scaleBoard.position.set(0, boardCenterY, aforoD / 2 + 0.014);
  aforoGroup.add(scaleBoard);

  // Sight glass optical stack using shared liquidMaterials.ts
  const opticalUniforms = createOpticalUniformBank();
  const glassMats = createBorosilicateGlassMaterials(opticalUniforms);
  track(glassMats.outer);
  track(glassMats.inner);
  const sightR = 0.011;
  const sightRInner = sightR * 0.80;
  const meniscusCapH = 0.0022;
  const sightSpanM = aforoH * 0.84;
  const sightBottomY = aforoBaseY + 0.02;

  const sightWaterMat = track(createWaterColumnMaterial(opticalUniforms));
  const sightMeniscusMat = track(createWaterMeniscusMaterial(meniscusCapH, sightRInner * 0.985));

  const glassOuter = new THREE.Mesh(
    track(new THREE.CylinderGeometry(sightR, sightR, sightSpanM, 24, 1, true)),
    glassMats.outer,
  );
  glassOuter.position.set(0, sightBottomY + sightSpanM / 2, aforoD / 2 + 0.032);
  glassOuter.renderOrder = 6;
  aforoGroup.add(glassOuter);

  const glassInner = new THREE.Mesh(
    track(new THREE.CylinderGeometry(sightRInner, sightRInner, sightSpanM, 24, 1, true)),
    glassMats.inner,
  );
  glassInner.position.set(0, sightBottomY + sightSpanM / 2, aforoD / 2 + 0.032);
  glassInner.renderOrder = 5;
  aforoGroup.add(glassInner);

  const sightWaterCol = new THREE.Mesh(
    track(new THREE.CylinderGeometry(sightRInner * 0.985, sightRInner * 0.985, 1, 24, 1, true)),
    sightWaterMat,
  );
  sightWaterCol.position.set(0, sightBottomY, aforoD / 2 + 0.032);
  sightWaterCol.renderOrder = 3;
  aforoGroup.add(sightWaterCol);

  const meniscusGeo = track(createConcaveMeniscusGeometry(sightRInner * 0.985, meniscusCapH, 32));
  const sightMeniscus = new THREE.Mesh(meniscusGeo, sightMeniscusMat);
  sightMeniscus.position.set(0, sightBottomY + 0.005, aforoD / 2 + 0.032);
  sightMeniscus.renderOrder = 4;
  aforoGroup.add(sightMeniscus);

  const aforoScaleCollider = new THREE.Mesh(
    track(new THREE.BoxGeometry(boardW + 0.08, boardH + 0.04, 0.12)),
    track(new THREE.MeshBasicMaterial({ visible: false })),
  );
  aforoScaleCollider.position.set(0, boardCenterY, aforoD / 2 + 0.04);
  aforoGroup.add(aforoScaleCollider);

  group.add(aforoGroup);

  interactables.push({
    id: 'p2_aforo_scale',
    kind: 'aforo_scale',
    label: 'Regleta tanque de aforo (0.018 m³)',
    actionHint: 'Clic para acercar y cronometrar t1, t2, t3 con Espacio',
    collider: aforoScaleCollider,
    highlightMeshes: [scaleBoard],
    zoomTarget: new THREE.Vector3(pAforo.x, boardCenterY - 0.02, pAforo.z + aforoD / 2 + 0.032),
    zoomNormal: new THREE.Vector3(0, 0, 1),
    zoomDist: 0.48,
    zoomMinDist: 0.24,
    zoomMaxDist: 0.85,
    zoomFullDist: 0.72,
    loupeMinSpanM: 0.10,
  });

  // Collision boxes so the player cannot walk through tanks or pump skid
  colliderBoxes.push(
    new THREE.Box3(
      new THREE.Vector3(pSucTank.x - 0.55, 0, pSucTank.z - 0.55),
      new THREE.Vector3(pAforo.x + 0.45, 2.2, pSucTank.z + 0.65),
    ),
  );

  // Set userData flags for consistent raycast lookup
  for (const item of interactables) {
    item.collider.userData.interactable = true;
    item.collider.userData.interactableId = item.id;
  }

  const pumpsCenterWorld = pPump1.clone().add(pPump2).multiplyScalar(0.5);
  const aforoTankWorld = pAforo.clone();

  const updateFromSnapshot = (snap: PumpEngineSnapshot, dt: number, elapsedSec: number) => {
    opticalUniforms.uTime.value = elapsedSec;

    // 1. Rotate pump shafts & subtle vibration
    pump1Build.shaft.rotation.x += snap.pump1SpeedFrac * dt * 28;
    pump2Build.shaft.rotation.x += snap.pump2SpeedFrac * dt * 28;

    const vib = snap.vibrationIntensity * 0.0028;
    pump1Build.root.position.set(
      pPump1.x + (snap.pump1On ? Math.sin(elapsedSec * 58) * vib : 0),
      pPump1.y + (snap.pump1On ? Math.cos(elapsedSec * 64) * vib * 0.6 : 0),
      pPump1.z,
    );
    pump2Build.root.position.set(
      pPump2.x + (snap.pump2On ? Math.sin(elapsedSec * 61 + 1.1) * vib : 0),
      pPump2.y + (snap.pump2On ? Math.cos(elapsedSec * 67 + 0.7) * vib * 0.6 : 0),
      pPump2.z,
    );

    // 2. Valve handwheel rotation & rising stem
    (Object.keys(snap.valves) as PumpValveId[]).forEach((vid) => {
      const vis = valveVisuals.get(vid);
      if (!vis) return;
      const open = snap.valves[vid];
      vis.wheelGroup.rotation.y = open * Math.PI * 4;
      vis.stem.position.y = vis.baseStemY + open * 0.024;
      vis.wheelGroup.position.y = 0.115 + open * 0.024;
    });

    // 3. Priming dome water column
    const primeH = Math.max(0.02, snap.primeProgress);
    primeWaterMesh.scale.y = primeH;
    primeWaterMesh.position.y = pVCebado.y + 0.11 + primeH * 0.06;

    // 4. Control panel switches, pilot lamps & BHP analog wattmeter
    swB1.leverPivot.rotation.x = snap.pump1On ? -0.45 : 0.45;
    swB2.leverPivot.rotation.x = snap.pump2On ? -0.45 : 0.45;

    const setLamp = (mat: THREE.MeshStandardMaterial, on: boolean, warn: boolean) => {
      if (!on) {
        mat.color.setHex(0x1e293b);
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0;
      } else if (warn) {
        mat.color.setHex(0xf59e0b);
        mat.emissive.setHex(0xd97706);
        mat.emissiveIntensity = 1.6;
      } else {
        mat.color.setHex(0x22c55e);
        mat.emissive.setHex(0x16a34a);
        mat.emissiveIntensity = 1.5;
      }
    };
    const faultWarn = !snap.primed || !snap.steadyPoint.topology.validForRunning || snap.cavitating;
    setLamp(swB1.lampMat, snap.pump1On, faultWarn);
    setLamp(swB2.lampMat, snap.pump2On, faultWarn);
    setLamp(primeLampMat, snap.primed, false);

    // Wattmeter needle (-0.80π to -0.20π canvas -> 0.80π down to 0.20π Three.js Z)
    const bhpFrac = Math.max(0, Math.min(1, snap.bhpDisplayedKw / 1.2));
    const wattCanvasAng = -Math.PI * 0.80 + bhpFrac * Math.PI * 0.60;
    wattNeedlePivot.rotation.z = -wattCanvasAng;

    // 5. Bourdon pressure gauges
    suctionGauge.setValue(snap.pSuccionDisplayedKpa);
    dischargeGauge.setValue(snap.pDescargaDisplayedKpa);

    // 6. Suction tank & volumetric aforo tank water levels
    const sucH = Math.max(0.08, Math.min(0.92, snap.suctionTankLevelM));
    sucWaterCol.scale.y = sucH;
    sucWaterCol.position.y = 0.04 + sucH / 2;

    const aforoWaterH = Math.max(0.004, Math.min(aforoH - 0.02, snap.aforoLevelM));
    aforoInnerWater.scale.y = aforoWaterH;
    aforoInnerWater.position.y = aforoBaseY + wallT + aforoWaterH / 2;

    const sightH = Math.max(0.004, Math.min(sightSpanM - 0.005, (snap.aforoLevelM / aforoH) * sightSpanM));
    sightWaterCol.scale.y = sightH;
    sightWaterCol.position.y = sightBottomY + sightH / 2;
    sightMeniscus.position.y = sightBottomY + sightH;

    // Animated pouring water jet into aforo tank
    const pouring = snap.flowRateFilteredM3s > 0.00004;
    jetMesh.visible = pouring;
    if (pouring) {
      const qScale = Math.min(1.25, 0.45 + (snap.flowRateFilteredM3s / 0.003) * 0.8);
      const jetTop = 0.92;
      const jetBot = aforoBaseY + wallT + aforoWaterH;
      const jetH = Math.max(0.05, jetTop - jetBot);
      jetMesh.scale.set(qScale, jetH / 0.65, qScale);
      jetMesh.position.y = jetBot + jetH / 2;
    }
  };

  const dispose = () => {
    group.removeFromParent();
    for (const item of disposables) {
      item.dispose();
    }
  };

  return {
    group,
    interactables,
    colliderBoxes,
    playerSpawn,
    pumpsCenterWorld,
    aforoTankWorld,
    updateFromSnapshot,
    dispose,
  };
}
