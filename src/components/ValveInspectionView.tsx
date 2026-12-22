import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ValveInspectionInfo, ValveKind } from '../scene/LabScene';
import { createGalvanizedTexture } from '../scene/textures';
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

/** Procedural helical acme thread bands for realistic rising steel valve stem */
function createThreadedStemTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#aeb7c0';
  ctx.fillRect(0, 0, c.width, c.height);

  const pitch = 14;
  for (let y = -c.width; y < c.height + c.width; y += pitch) {
    ctx.strokeStyle = '#2d353c';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(c.width, y + pitch * 0.85);
    ctx.stroke();

    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, y + 4.5);
    ctx.lineTo(c.width, y + 4.5 + pitch * 0.85);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 2.4);
  tex.anisotropy = maxAniso;
  return tex;
}

/** Procedural subtle sand-cast bronze surface micro-grain */
function createCastBronzeTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#b98d3c';
  ctx.fillRect(0, 0, 256, 256);

  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 3600; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 0.6 + rand() * 1.8;
    const dark = rand() > 0.45;
    ctx.fillStyle = dark ? 'rgba(62, 42, 14, 0.14)' : 'rgba(246, 222, 162, 0.14)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.anisotropy = maxAniso;
  return tex;
}

/**
 * Embossed industrial handwheel face plate with standard mechanical convention:
 *   ↺ ABRIR (counterclockwise) · ↻ CERRAR (clockwise)
 * Applied to the cast center medallion of the handwheel so rotation direction reads immediately.
 */
function createHandwheelFaceTexture(
  isBlueWheel: boolean,
  isFixedOpen: boolean,
  maxAniso: number,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const cx = 256;
  const cy = 256;

  // Cast wheel metallic disc base
  ctx.fillStyle = isBlueWheel ? '#154d82' : '#961e1b';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle recessed ring
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(cx, cy, 224, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(15,23,42,0.5)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(cx, cy, 206, 0, Math.PI * 2);
  ctx.stroke();

  // Wide high-contrast reference wedge pointing to the rim marker (top = 12 o'clock / -PI/2)
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.moveTo(cx - 26, 20);
  ctx.lineTo(cx + 26, 20);
  ctx.lineTo(cx + 14, 72);
  ctx.lineTo(cx - 14, 72);
  ctx.closePath();
  ctx.fill();

  const drawCurvedArrow = (
    radius: number,
    startAng: number,
    endAng: number,
    anticlockwise: boolean,
    color: string,
  ) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, radius, startAng, endAng, anticlockwise);
    ctx.stroke();

    // Arrowhead at endAng
    const tipX = cx + Math.cos(endAng) * radius;
    const tipY = cy + Math.sin(endAng) * radius;
    const tangent = endAng + (anticlockwise ? -Math.PI / 2 : Math.PI / 2);
    ctx.translate(tipX, tipY);
    ctx.rotate(tangent);
    ctx.beginPath();
    ctx.moveTo(18, 0);
    ctx.lineTo(-14, -14);
    ctx.lineTo(-14, 14);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  if (isFixedOpen) {
    ctx.fillStyle = '#fef3c7';
    ctx.font = 'bold 42px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ABIERTA', cx, cy - 115);
    ctx.font = 'bold 34px "IBM Plex Mono", monospace';
    ctx.fillText('FIJA P1–P2', cx, cy + 120);
  } else {
    // Upper-left counterclockwise arrow (↺ ABRIR)
    drawCurvedArrow(155, -Math.PI * 0.62, -Math.PI * 1.18, true, '#e0f2fe');
    // Upper-right clockwise arrow (↻ CERRAR)
    drawCurvedArrow(155, -Math.PI * 0.38, Math.PI * 0.18, false, '#fde68a');

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 34px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('↺ ABRIR', cx - 102, cy + 112);

    ctx.fillStyle = '#fde68a';
    ctx.fillText('CERRAR ↻', cx + 102, cy + 112);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

/** Cast bronze flow-direction / valve nameplate mounted on the valve body */
function createBodyPlateTexture(kind: ValveKind, maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 176;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#1e2429';
  ctx.fillRect(0, 0, c.width, c.height);

  ctx.strokeStyle = '#d4aa52';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, c.width - 16, c.height - 16);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (kind === 'gate_valve') {
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 42px "IBM Plex Mono", monospace';
    ctx.fillText('FLUJO  P1 → P2', c.width / 2, 62);
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 28px "IBM Plex Mono", monospace';
    ctx.fillText('COMPUERTA FIJA ABIERTA', c.width / 2, 122);
  } else if (kind === 'discharge_valve') {
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 40px "IBM Plex Mono", monospace';
    ctx.fillText('← FLUJO AFORO', c.width / 2, 62);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 25px "IBM Plex Mono", monospace';
    ctx.fillText('DESCARGA (P12 → TANQUE)', c.width / 2, 122);
  } else if (kind === 'feed_valve') {
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 40px "IBM Plex Mono", monospace';
    ctx.fillText('↑ ALIMENTACIÓN', c.width / 2, 62);
    ctx.fillStyle = '#bae6fd';
    ctx.font = '600 25px "IBM Plex Mono", monospace';
    ctx.fillText('COLUMNA VERTICAL', c.width / 2, 122);
  } else {
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 36px "IBM Plex Mono", monospace';
    ctx.fillText('A ←  90°  → C', c.width / 2, 62);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 24px "IBM Plex Mono", monospace';
    ctx.fillText('ABIERTA      CERRADA', c.width / 2, 122);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

/**
 * Engraved physical stem-travel guide strip showing ONLY two legible end marks:
 *   C (Cerrada, flush with bonnet) and A (Abierta, max stem extension) — ZERO numbers or percentages!
 */
function createStemGuideScaleTexture(
  horizontalAxis: boolean,
  maxAniso: number,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = horizontalAxis ? 320 : 128;
  c.height = horizontalAxis ? 128 : 320;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#242b31';
  ctx.fillRect(0, 0, c.width, c.height);

  ctx.strokeStyle = '#c99f49';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, c.width - 8, c.height - 8);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (horizontalAxis) {
    // Under ZYX assembly + rotation.z = -PI/2 viewed from +X/+Z 3/4 camera:
    // Left (u=0) = +Y_assembly (+Z_world, outward max extension A), Right (u=1) = -Y_assembly (bonnet stop C)
    const xA = 36;
    const xC = c.width - 36;
    // Recessed guide groove
    ctx.fillStyle = '#11161a';
    ctx.fillRect(xA, 76, xC - xA, 12);

    // Physical stop ticks (unnumbered)
    for (let i = 0; i <= 4; i++) {
      const x = xA + (i / 4) * (xC - xA);
      const isEnd = i === 0 || i === 4;
      ctx.strokeStyle = isEnd ? '#f8fafc' : '#94a3b8';
      ctx.lineWidth = isEnd ? 6 : 3;
      ctx.beginPath();
      ctx.moveTo(x, isEnd ? 56 : 66);
      ctx.lineTo(x, 102);
      ctx.stroke();
    }

    ctx.font = 'bold 38px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#bae6fd';
    ctx.fillText('A', xA, 34);
    ctx.fillStyle = '#fde68a';
    ctx.fillText('C', xC, 34);
  } else {
    // Bottom = C (near bonnet), Top = A (max upward extension)
    const yC = c.height - 36;
    const yA = 36;
    ctx.fillStyle = '#11161a';
    ctx.fillRect(24, yA, 12, yC - yA);

    for (let i = 0; i <= 4; i++) {
      const y = yC - (i / 4) * (yC - yA);
      const isEnd = i === 0 || i === 4;
      ctx.strokeStyle = isEnd ? '#f8fafc' : '#94a3b8';
      ctx.lineWidth = isEnd ? 6 : 3;
      ctx.beginPath();
      ctx.moveTo(16, y);
      ctx.lineTo(isEnd ? 62 : 50, y);
      ctx.stroke();
    }

    ctx.font = 'bold 38px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#bae6fd';
    ctx.fillText('A', 92, yA);
    ctx.fillStyle = '#fde68a';
    ctx.fillText('C', 92, yC);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export const ValveInspectionView: React.FC<ValveInspectionViewProps> = ({
  valve,
  engine,
  audio,
  onExit,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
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
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const disposables: Array<{ dispose: () => void }> = [];
    const track = <T extends { dispose: () => void }>(item: T): T => {
      disposables.push(item);
      return item;
    };

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x22282d);
    scene.fog = new THREE.FogExp2(0x22282d, 0.34);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.03, 12);

    // Warm key + cool hemisphere + crisp rim 3-point lighting rig
    const hemi = new THREE.HemisphereLight(0xeef5fc, 0x383e42, 0.94);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff5e4, 1.55);
    keyLight.position.set(1.2, 1.9, 1.7);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -0.8;
    keyLight.shadow.camera.right = 0.8;
    keyLight.shadow.camera.top = 0.8;
    keyLight.shadow.camera.bottom = -0.8;
    keyLight.shadow.camera.near = 0.3;
    keyLight.shadow.camera.far = 5;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.015;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xcbe2f8, 0.68);
    fillLight.position.set(-1.5, 1.0, 1.1);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xffffff, 0.72);
    rimLight.position.set(0.2, 1.4, -1.6);
    scene.add(rimLight);

    // High-contrast industrial PBR materials
    const galvTex = track(createGalvanizedTexture(maxAniso));
    const bronzeTex = track(createCastBronzeTexture(maxAniso));
    const threadTex = track(createThreadedStemTexture(maxAniso));
    const plateTex = track(createBodyPlateTexture(valve.kind, maxAniso));
    const wheelFaceTex = track(
      createHandwheelFaceTexture(valve.kind === 'feed_valve', valve.kind === 'gate_valve', maxAniso),
    );
    const stemGuideTex = track(createStemGuideScaleTexture(valve.kind === 'feed_valve', maxAniso));

    const matPipe = track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: galvTex,
        roughness: 0.56,
        metalness: 0.40,
      }),
    );
    const matTankWall = track(
      new THREE.MeshStandardMaterial({
        color: 0x7e858c,
        roughness: 0.34,
        metalness: 0.72,
      }),
    );
    const matCastBronze = track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: bronzeTex,
        roughness: 0.42,
        metalness: 0.80,
      }),
    );
    const matMachinedBrass = track(
      new THREE.MeshStandardMaterial({
        color: 0xd8b155,
        roughness: 0.24,
        metalness: 0.90,
      }),
    );
    const matPacking = track(
      new THREE.MeshStandardMaterial({
        color: 0x26292d,
        roughness: 0.82,
        metalness: 0.12,
      }),
    );
    const matDarkIron = track(
      new THREE.MeshStandardMaterial({
        color: 0x21272c,
        roughness: 0.48,
        metalness: 0.64,
      }),
    );
    const matStemThread = track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: threadTex,
        roughness: 0.26,
        metalness: 0.90,
      }),
    );
    const matBrushedSteel = track(
      new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        roughness: 0.24,
        metalness: 0.92,
      }),
    );
    const matWheelPaint = track(
      new THREE.MeshPhysicalMaterial({
        color: valve.kind === 'feed_valve' ? 0x185fa0 : 0xb92622,
        roughness: 0.34,
        metalness: 0.14,
        clearcoat: 0.55,
        clearcoatRoughness: 0.22,
      }),
    );
    const matWheelFace = track(
      new THREE.MeshStandardMaterial({
        map: wheelFaceTex,
        roughness: 0.38,
        metalness: 0.18,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    const matWhiteMark = track(
      new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        roughness: 0.30,
        metalness: 0.05,
      }),
    );
    const matAccentStripe = track(
      new THREE.MeshStandardMaterial({
        color: valve.kind === 'feed_valve' ? 0xdc2626 : 0xfacc15,
        roughness: 0.32,
        metalness: 0.08,
      }),
    );
    const matPlate = track(
      new THREE.MeshStandardMaterial({
        map: plateTex,
        roughness: 0.44,
        metalness: 0.18,
      }),
    );
    const matStemScale = track(
      new THREE.MeshStandardMaterial({
        map: stemGuideTex,
        roughness: 0.42,
        metalness: 0.15,
      }),
    );

    // Matte dark workshop backdrop wall behind assembly
    const backWall = new THREE.Mesh(
      track(new THREE.PlaneGeometry(3.8, 2.8)),
      track(new THREE.MeshStandardMaterial({ color: 0x2b3238, roughness: 0.92, metalness: 0.0 })),
    );
    backWall.position.set(0, 0.05, -0.45);
    backWall.receiveShadow = true;
    scene.add(backWall);

    // =========================================================================
    // BUILD PROCEDURAL VALVE ASSEMBLY MATCHING EXACT REAL BENCH ORIENTATION
    // =========================================================================
    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    let wheelPivot: THREE.Group | null = null;
    let stemPivot: THREE.Group | null = null;
    let drainLeverPivot: THREE.Group | null = null;

    const pipeR = valve.kind === 'feed_valve' ? 0.030 : 0.040;
    const baseStemY = pipeR * 4.30;
    const travelSpan = 0.072; // Exact physical travel between C (bonnet stop) and A (max extension stop)

    const addFlange = (parent: THREE.Object3D, x: number, radius: number) => {
      const fg = new THREE.Group();
      fg.position.x = x;

      const discGeo = track(new THREE.CylinderGeometry(radius * 1.62, radius * 1.62, 0.018, 28));
      discGeo.rotateZ(Math.PI / 2);
      const disc = new THREE.Mesh(discGeo, matDarkIron);
      disc.castShadow = true;
      disc.receiveShadow = true;
      fg.add(disc);

      const boltGeo = track(new THREE.CylinderGeometry(0.0075, 0.0075, 0.036, 6));
      boltGeo.rotateZ(Math.PI / 2);
      for (let b = 0; b < 6; b++) {
        const ang = (b / 6) * Math.PI * 2;
        const bolt = new THREE.Mesh(boltGeo, matBrushedSteel);
        bolt.position.set(0, Math.sin(ang) * radius * 1.32, Math.cos(ang) * radius * 1.32);
        fg.add(bolt);
      }
      parent.add(fg);
    };

    const buildHandwheelAssembly = (isVerticalPipe: boolean, isFixedOpen: boolean) => {
      const assembly = new THREE.Group();
      rootGroup.add(assembly);

      // Connecting galvanized steel pipe along local X (rotated to World +Y for vertical feed riser!)
      const pipeGeo = track(new THREE.CylinderGeometry(pipeR, pipeR, 0.96, 28));
      pipeGeo.rotateZ(Math.PI / 2);
      const pipeMesh = new THREE.Mesh(pipeGeo, matPipe);
      pipeMesh.castShadow = true;
      pipeMesh.receiveShadow = true;
      assembly.add(pipeMesh);

      addFlange(assembly, -0.145, pipeR);
      addFlange(assembly, 0.145, pipeR);

      // Cast-bronze valve body: octagonal hex ends, globe/gate chamber, bolted bonnet (6 hex bolts)
      const hexEndGeo = track(new THREE.CylinderGeometry(pipeR * 1.44, pipeR * 1.44, 0.044, 8));
      hexEndGeo.rotateZ(Math.PI / 2);
      const leftHex = new THREE.Mesh(hexEndGeo, matMachinedBrass);
      leftHex.position.x = -0.105;
      leftHex.castShadow = true;
      const rightHex = new THREE.Mesh(hexEndGeo, matMachinedBrass);
      rightHex.position.x = 0.105;
      rightHex.castShadow = true;

      const bodyChamber = new THREE.Mesh(
        track(new THREE.SphereGeometry(pipeR * 1.72, 28, 22)),
        matCastBronze,
      );
      bodyChamber.scale.set(1.38, 1.04, 1.06);
      bodyChamber.castShadow = true;
      bodyChamber.receiveShadow = true;

      const bodyCollar = new THREE.Mesh(
        track(new THREE.CylinderGeometry(pipeR * 1.38, pipeR * 1.54, 0.065, 24)),
        matCastBronze,
      );
      bodyCollar.position.y = pipeR * 1.25;
      bodyCollar.castShadow = true;

      const bonnetFlange = new THREE.Mesh(
        track(new THREE.CylinderGeometry(pipeR * 1.66, pipeR * 1.66, 0.022, 28)),
        matCastBronze,
      );
      bonnetFlange.position.y = pipeR * 1.85;
      bonnetFlange.castShadow = true;

      const bonnetGasket = new THREE.Mesh(
        track(new THREE.CylinderGeometry(pipeR * 1.60, pipeR * 1.60, 0.006, 28)),
        matPacking,
      );
      bonnetGasket.position.y = pipeR * 1.58;

      const bBoltGeo = track(new THREE.CylinderGeometry(0.0065, 0.0065, 0.036, 6));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
        const bolt = new THREE.Mesh(bBoltGeo, matDarkIron);
        bolt.position.set(Math.cos(a) * pipeR * 1.35, pipeR * 1.88, Math.sin(a) * pipeR * 1.35);
        assembly.add(bolt);
      }

      const bonnetNeck = new THREE.Mesh(
        track(new THREE.CylinderGeometry(pipeR * 0.78, pipeR * 1.15, 0.082, 24)),
        matCastBronze,
      );
      bonnetNeck.position.y = pipeR * 2.75;
      bonnetNeck.castShadow = true;

      const stuffingBox = new THREE.Mesh(
        track(new THREE.CylinderGeometry(pipeR * 0.62, pipeR * 0.68, 0.036, 20)),
        matMachinedBrass,
      );
      stuffingBox.position.y = pipeR * 3.55;

      const graphiteGland = new THREE.Mesh(
        track(new THREE.CylinderGeometry(pipeR * 0.46, pipeR * 0.46, 0.014, 18)),
        matPacking,
      );
      graphiteGland.position.y = pipeR * 3.92;

      const packingNut = new THREE.Mesh(
        track(new THREE.CylinderGeometry(pipeR * 0.66, pipeR * 0.66, 0.028, 6)),
        matMachinedBrass,
      );
      packingNut.position.y = pipeR * 4.22;
      packingNut.castShadow = true;

      // Body flow-direction nameplate (oriented upright in world space for both horizontal & vertical pipes!)
      const plateFrame = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.125, 0.044, 0.007)),
        matPlate,
      );
      if (isVerticalPipe) {
        // Under ZYX (Rx(90°), Rz(90°)): local +X -> world +Y, local +Y -> world +Z, local +Z -> world +X
        // Rotation.z = -PI/2 maps Box +Y -> world +Y (upright) and Box +Z -> world +X (facing 3/4 camera)
        plateFrame.position.set(-0.115, 0.0, pipeR * 1.48);
        plateFrame.rotation.set(0, 0, -Math.PI / 2);
      } else {
        plateFrame.position.set(0, 0.004, pipeR * 1.88);
      }

      // =========================================================================
      // PHYSICAL STEM-TRAVEL GUIDE RAIL WITH HARD STOPS AT C (0) AND A (1)
      // =========================================================================
      const washerLocalY = 0.010;
      const stopCY = baseStemY + washerLocalY - 0.0055; // Flush against washer bottom at closed (0)
      const stopAY = baseStemY + travelSpan + washerLocalY + 0.0055; // Flush against washer top at open (1)
      const guideCenterY = (stopCY + stopAY) * 0.5;
      const guideSpan = stopAY - stopCY + 0.026;

      if (isVerticalPipe) {
        // For vertical feed riser (stem extends horizontally along +Z):
        // Place the guide rail & horizontal C—A scale directly ABOVE the horizontal stem (local +X = world +Y)!
        const guidePost = new THREE.Mesh(
          track(new THREE.BoxGeometry(0.008, guideSpan + 0.012, 0.008)),
          matDarkIron,
        );
        guidePost.position.set(pipeR * 1.10, guideCenterY, 0.010);

        const guideMount = new THREE.Mesh(
          track(new THREE.BoxGeometry(pipeR * 1.15, 0.012, 0.012)),
          matDarkIron,
        );
        guideMount.position.set(pipeR * 0.56, baseStemY - 0.006, 0.008);

        // Horizontal A—C scale strip (Box X = length along stem, Box Y = upright world height, Box Z = faces +X camera)
        const scalePlate = new THREE.Mesh(
          track(new THREE.BoxGeometry(guideSpan + 0.014, 0.044, 0.006)),
          matStemScale,
        );
        scalePlate.position.set(pipeR * 1.65, guideCenterY, 0.012);
        scalePlate.rotation.set(0, 0, -Math.PI / 2);

        // Physical brass hard-stop lugs at C (near bonnet) and A (max extension)
        const lugGeo = track(new THREE.BoxGeometry(0.026, 0.005, 0.014));
        const lugC = new THREE.Mesh(lugGeo, matMachinedBrass);
        lugC.position.set(pipeR * 0.88, stopCY, 0.008);
        const lugA = new THREE.Mesh(lugGeo, matMachinedBrass);
        lugA.position.set(pipeR * 0.88, stopAY, 0.008);

        assembly.add(guidePost, guideMount, scalePlate, lugC, lugA);
      } else {
        // Horizontal 2" run (stem rises vertically along +Y):
        // Place guide post & vertical C—A engraved strip right beside the left side of the stem!
        const guidePost = new THREE.Mesh(
          track(new THREE.BoxGeometry(0.008, guideSpan + 0.012, 0.008)),
          matDarkIron,
        );
        guidePost.position.set(-pipeR * 0.92, guideCenterY, 0.012);

        const guideMount = new THREE.Mesh(
          track(new THREE.BoxGeometry(pipeR * 0.96, 0.012, 0.012)),
          matDarkIron,
        );
        guideMount.position.set(-pipeR * 0.48, baseStemY - 0.006, 0.010);

        const scalePlate = new THREE.Mesh(
          track(new THREE.BoxGeometry(0.046, guideSpan + 0.016, 0.006)),
          matStemScale,
        );
        scalePlate.position.set(-pipeR * 1.42, guideCenterY, 0.014);

        // Physical brass hard-stop lugs at C (bottom) and A (top)
        const lugGeo = track(new THREE.BoxGeometry(0.028, 0.005, 0.014));
        const lugC = new THREE.Mesh(lugGeo, matMachinedBrass);
        lugC.position.set(-pipeR * 0.72, stopCY, 0.012);
        const lugA = new THREE.Mesh(lugGeo, matMachinedBrass);
        lugA.position.set(-pipeR * 0.72, stopAY, 0.012);

        assembly.add(guidePost, guideMount, scalePlate, lugC, lugA);
      }

      assembly.add(
        leftHex,
        rightHex,
        bodyChamber,
        bodyCollar,
        bonnetFlange,
        bonnetGasket,
        bonnetNeck,
        stuffingBox,
        graphiteGland,
        packingNut,
        plateFrame,
      );

      // =========================================================================
      // RISING THREADED STEEL STEM + PHYSICAL SLIDING WASHER COLLAR
      // =========================================================================
      stemPivot = new THREE.Group();
      stemPivot.position.y = baseStemY;
      assembly.add(stemPivot);

      const threadedStem = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.0135, 0.0135, 0.168, 22)),
        matStemThread,
      );
      threadedStem.position.y = 0.044;
      threadedStem.castShadow = true;
      stemPivot.add(threadedStem);

      // Machined sliding indicator collar/washer that physically rides between stop C and stop A!
      const slidingCollar = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.0205, 0.0205, 0.007, 22)),
        matMachinedBrass,
      );
      slidingCollar.position.y = washerLocalY;
      stemPivot.add(slidingCollar);

      const collarTab = new THREE.Mesh(
        track(new THREE.BoxGeometry(isVerticalPipe ? pipeR * 1.02 : pipeR * 0.90, 0.006, 0.008)),
        matWhiteMark,
      );
      if (isVerticalPipe) {
        collarTab.position.set(pipeR * 0.56, washerLocalY, 0.010);
      } else {
        collarTab.position.set(-pipeR * 0.48, washerLocalY, 0.012);
      }
      stemPivot.add(collarTab);

      // =========================================================================
      // 5-SPOKE HANDWHEEL WITH ENGRAVED ↺ ABRIR / ↻ CERRAR FACE + WIDE RIM MARK
      // =========================================================================
      wheelPivot = new THREE.Group();
      wheelPivot.position.y = 0.122;
      stemPivot.add(wheelPivot);

      const wheelR = 0.130;
      const rim = new THREE.Mesh(
        track(new THREE.TorusGeometry(wheelR, 0.0165, 18, 48)),
        matWheelPaint,
      );
      rim.rotation.x = Math.PI / 2;
      rim.castShadow = true;
      wheelPivot.add(rim);

      // Tactile grip scallops along rim
      const bumpGeo = track(new THREE.SphereGeometry(0.0072, 10, 10));
      for (let b = 0; b < 15; b++) {
        const ang = (b / 15) * Math.PI * 2;
        const bump = new THREE.Mesh(bumpGeo, matWheelPaint);
        bump.position.set(Math.cos(ang) * (wheelR + 0.0135), 0, Math.sin(ang) * (wheelR + 0.0135));
        wheelPivot.add(bump);
      }

      // 5 radial spokes
      const spokeGeo = track(new THREE.CylinderGeometry(0.0085, 0.0105, wheelR * 0.92, 12));
      for (let s = 0; s < 5; s++) {
        const ang = (s / 5) * Math.PI * 2;
        const spoke = new THREE.Mesh(spokeGeo, matWheelPaint);
        spoke.position.set(Math.sin(ang) * wheelR * 0.48, -0.005, Math.cos(ang) * wheelR * 0.48);
        spoke.rotation.order = 'YXZ';
        spoke.rotation.y = ang;
        spoke.rotation.x = Math.PI / 2 - 0.12;
        spoke.castShadow = true;
        wheelPivot.add(spoke);
      }

      // Cast front face medallion bearing embossed ↺ ABRIR / ↻ CERRAR convention
      const faceDiscGeo = track(new THREE.CircleGeometry(wheelR * 0.72, 40));
      faceDiscGeo.rotateX(-Math.PI / 2);
      const faceDisc = new THREE.Mesh(faceDiscGeo, matWheelFace);
      faceDisc.position.y = 0.0085;
      // Align 12-o'clock wedge of the face texture cleanly with the physical rim marker!
      if (isVerticalPipe) {
        // Under ZYX (Rx(90°), Rz(90°)), local +X points world UP (+Y), so align marker to +X!
        faceDisc.rotation.y = -Math.PI / 2;
      }
      wheelPivot.add(faceDisc);

      // Central machined hub & hex retaining locknut
      const hub = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.024, 0.028, 0.026, 18)),
        matDarkIron,
      );
      const capNut = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.015, 0.015, 0.016, 6)),
        matMachinedBrass,
      );
      capNut.position.y = 0.019;
      const stemTip = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.0095, 0.0095, 0.010, 14)),
        matBrushedSteel,
      );
      stemTip.position.y = 0.030;
      wheelPivot.add(hub, capNut, stemTip);

      // Wide, unmistakable high-contrast WHITE + RED/ACCENT physical reference band on outer rim
      const markerGroup = new THREE.Group();
      if (isVerticalPipe) {
        markerGroup.rotation.y = -Math.PI / 2; // Top of blue handwheel (+X local -> +Y world)
      } else {
        markerGroup.rotation.y = Math.PI; // Back-top edge (-Z local -> top of circle from front 3/4 view)
      }
      const whiteArc = new THREE.Mesh(
        track(new THREE.TorusGeometry(wheelR, 0.0185, 14, 16, Math.PI * 0.22)),
        matWhiteMark,
      );
      whiteArc.rotation.x = Math.PI / 2;
      whiteArc.rotation.z = Math.PI * 0.5 - Math.PI * 0.11;

      const accentBand = new THREE.Mesh(
        track(new THREE.TorusGeometry(wheelR, 0.0194, 12, 10, Math.PI * 0.07)),
        matAccentStripe,
      );
      accentBand.rotation.x = Math.PI / 2;
      accentBand.rotation.z = Math.PI * 0.5 - Math.PI * 0.035;

      markerGroup.add(whiteArc, accentBand);
      wheelPivot.add(markerGroup);

      if (isFixedOpen) {
        const lockCollar = new THREE.Mesh(
          track(new THREE.CylinderGeometry(0.020, 0.020, 0.016, 16)),
          matMachinedBrass,
        );
        lockCollar.position.y = 0.094;
        stemPivot.add(lockCollar);
      }

      if (isVerticalPipe) {
        // ZYX Euler (Rx(90°) then Rz(90°)):
        //   local +X (pipe)        -> world +Y (STRICTLY VERTICAL!)
        //   local +Y (stem/wheel)  -> world +Z (HORIZONTAL FORWARD TOWARD OPERATOR!)
        //   local +Z               -> world +X
        assembly.rotation.order = 'ZYX';
        assembly.rotation.set(Math.PI / 2, 0, Math.PI / 2);
        assembly.position.set(-0.04, 0.0, -0.09);

        // 3/4 frontal camera: frames BOTH front face of blue wheel AND horizontal profile of threaded stem + C/A stops!
        camera.position.set(0.32, 0.14, 0.54);
        camera.lookAt(-0.01, 0.01, 0.08);
      } else {
        // Horizontal 2" run (discharge valve / P1-P2 gate valve)
        assembly.position.set(0, -0.12, 0);

        // 3/4 frontal-elevated camera: frames BOTH front/top face of red wheel (↺ ABRIR / ↻ CERRAR) AND vertical threaded stem profile + C/A stops!
        camera.position.set(0.18, 0.42, 0.48);
        camera.lookAt(0, 0.09, 0);
      }
    };

    const buildDrainBallValve = () => {
      const assembly = new THREE.Group();
      rootGroup.add(assembly);

      // Satin stainless steel wall section of the cubic gauging tank behind the horizontal drain pipe
      const tankWall = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.72, 0.50, 0.024)),
        matTankWall,
      );
      tankWall.position.set(0, 0.04, -0.17);
      tankWall.receiveShadow = true;
      assembly.add(tankWall);

      const bulkhead = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.056, 0.056, 0.022, 24)),
        matMachinedBrass,
      );
      bulkhead.rotation.x = Math.PI / 2;
      bulkhead.position.set(0, 0, -0.148);
      bulkhead.castShadow = true;
      assembly.add(bulkhead);

      // Horizontal brass drain pipe emerging forward (+Z) from tank base
      const inletNipple = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.026, 0.026, 0.12, 20)),
        matMachinedBrass,
      );
      inletNipple.rotation.x = Math.PI / 2;
      inletNipple.position.set(0, 0, -0.095);
      inletNipple.castShadow = true;

      const outletNozzle = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.024, 0.026, 0.14, 20)),
        matMachinedBrass,
      );
      outletNozzle.rotation.x = Math.PI / 2;
      outletNozzle.position.set(0, 0, 0.095);
      outletNozzle.castShadow = true;

      const bodyBall = new THREE.Mesh(
        track(new THREE.SphereGeometry(0.048, 24, 20)),
        matCastBronze,
      );
      bodyBall.scale.set(1.05, 1.0, 1.25);
      bodyBall.castShadow = true;

      const hexBack = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.042, 0.042, 0.032, 6)),
        matMachinedBrass,
      );
      hexBack.rotation.x = Math.PI / 2;
      hexBack.position.z = -0.052;

      const hexFront = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.042, 0.042, 0.032, 6)),
        matMachinedBrass,
      );
      hexFront.rotation.x = Math.PI / 2;
      hexFront.position.z = 0.052;

      const glandTower = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.024, 0.028, 0.036, 18)),
        matCastBronze,
      );
      glandTower.position.y = 0.048;

      const glandNut = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.022, 0.022, 0.018, 6)),
        matMachinedBrass,
      );
      glandNut.position.y = 0.072;

      // Physical 90° stop collar with raised brass lugs at Open (0° aligned) and Closed (90° perpendicular)
      const stopPlate = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.038, 0.038, 0.008, 24)),
        matDarkIron,
      );
      stopPlate.position.y = 0.082;

      const lugOpen = new THREE.Mesh(track(new THREE.BoxGeometry(0.009, 0.016, 0.009)), matMachinedBrass);
      lugOpen.position.set(-0.023, 0.090, 0.021);
      const lugClosed = new THREE.Mesh(track(new THREE.BoxGeometry(0.009, 0.016, 0.009)), matMachinedBrass);
      lugClosed.position.set(0.021, 0.090, -0.023);

      const plate = new THREE.Mesh(track(new THREE.BoxGeometry(0.155, 0.052, 0.008)), matPlate);
      plate.position.set(0, -0.095, -0.154);

      assembly.add(
        inletNipple,
        outletNozzle,
        bodyBall,
        hexBack,
        hexFront,
        glandTower,
        glandNut,
        stopPlate,
        lugOpen,
        lugClosed,
        plate,
      );

      // Quarter-turn lever pivot (rotates around Y: 0 = aligned with pipe ABIERTA, PI/2 = perpendicular CERRADA)
      drainLeverPivot = new THREE.Group();
      drainLeverPivot.position.set(0, 0.092, 0);
      assembly.add(drainLeverPivot);

      const squareStem = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.016, 0.024, 0.016)),
        matBrushedSteel,
      );
      const leverRetainer = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.013, 0.013, 0.010, 6)),
        matBrushedSteel,
      );
      leverRetainer.position.y = 0.016;

      const leverCrank = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.022, 0.008, 0.064)),
        matBrushedSteel,
      );
      leverCrank.position.set(0, 0.008, 0.026);
      leverCrank.castShadow = true;

      const leverGrip = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.026, 0.015, 0.148)),
        matWheelPaint,
      );
      leverGrip.position.set(0, 0.014, 0.118);
      leverGrip.castShadow = true;

      const leverStripe = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.0065, 0.003, 0.098)),
        matWhiteMark,
      );
      leverStripe.position.set(0, 0.023, 0.130);

      drainLeverPivot.add(squareStem, leverRetainer, leverCrank, leverGrip, leverStripe);

      assembly.position.set(0, -0.03, 0);
      camera.position.set(0.24, 0.34, 0.44);
      camera.lookAt(0.02, 0.03, 0.02);
    };

    if (valve.kind === 'drain_valve') {
      buildDrainBallValve();
    } else if (valve.kind === 'feed_valve') {
      buildHandwheelAssembly(true, false);
    } else if (valve.kind === 'gate_valve') {
      buildHandwheelAssembly(false, true);
    } else {
      buildHandwheelAssembly(false, false);
    }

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
    let inspectYaw = 0.34;
    let inspectPitch = 0.56;
    const baseRadius = 0.62;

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
      const wheelCenterX = rect.left + rect.width * 0.50;
      const wheelCenterY = rect.top + rect.height * (valve.kind === 'feed_valve' ? 0.50 : 0.42);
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
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObs = new ResizeObserver(onResize);
    resizeObs.observe(container);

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

      if (valve.kind === 'drain_valve' && drainLeverPivot) {
        // 0 rad = aligned with pipe (ABIERTA), PI/2 rad = perpendicular (CERRADA)
        drainLeverPivot.rotation.y = (1 - visualVal) * (Math.PI / 2) + bounceOffset * 0.55;
      } else if (wheelPivot && stemPivot) {
        // Positive rotation.y = COUNTERCLOCKWISE (↺) when viewed facing handwheel (+Y local) = ABRIR!
        wheelPivot.rotation.y = visualVal * Math.PI * 6 + bounceOffset;
        stemPivot.position.y = baseStemY + visualVal * travelSpan;
      }

      if (valve.kind === 'gate_valve') {
        const cx = Math.sin(inspectYaw) * Math.cos(inspectPitch) * baseRadius;
        const cy = 0.08 + Math.sin(inspectPitch) * baseRadius;
        const cz = Math.cos(inspectYaw) * Math.cos(inspectPitch) * baseRadius;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, cx, 12, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, cy, 12, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, cz, 12, dt);
        camera.lookAt(0, 0.08, 0);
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
      envRT.dispose();
      for (const d of disposables) d.dispose();
      renderer.dispose();
      if (dom.parentNode === container) {
        container.removeChild(dom);
      }
    };
  }, [valve.kind]);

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
              {drainOpenUi ? 'Palanca alineada (Abierta)' : 'Palanca a 90° (Cerrada)'}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-1.5 rounded border border-slate-600 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700 hover:text-white whitespace-nowrap cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Volver
        </button>
      </div>

      {/* Dedicated Isolated 3D Close-Up Canvas + Subtle Motion-Only Direction Arc */}
      <div className="relative min-h-0 flex-1">
        <div
          ref={mountRef}
          className={`h-full w-full ${
            isGateReadOnly ? 'cursor-grab active:cursor-grabbing' : 'cursor-grab active:cursor-grabbing'
          }`}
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
            <span>Clic, arrastre o rueda (arriba = abrir A / abajo = cerrar C) entre topes de 90°</span>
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
            Rueda arriba / giro antihorario (↺) abre y saca el vástago hacia A · Rueda abajo / horario (↻) cierra hacia C (Shift = fino)
          </span>
        )}
      </div>
    </div>
  );
};
