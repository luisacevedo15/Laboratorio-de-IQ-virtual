import * as THREE from 'three';
import {
  computePiezoDatumMapping,
  FEED_TANK_FLOOR_WORLD_Y_M,
  FEED_TANK_HEIGHT_M,
  FEED_TANK_RADIUS_M,
  HoseId,
  SimConfig,
} from '../sim/config';
import { HydraulicSnapshot } from '../sim/engine';
import {
  createFloorTileTexture,
  createGalvanizedTexture,
  createHgManometerRulerTexture,
  createLabPlacardTexture,
  createPiezometerRulerTexture,
  createPipeStencilTexture,
  createTankRulerTexture,
  createThermometerScaleTexture,
  HgBoardLayoutSpec,
  TankRulerLayoutSpec,
} from './textures';
import {
  createBorosilicateGlassMaterials,
  createClearWaterOverHgMaterial,
  createConcaveMeniscusGeometry,
  createConvexHgMeniscusGeometry,
  createMercuryMaterial,
  createOpticalBubbleMaterial,
  createOpticalUniformBank,
  createWaterColumnMaterial,
  createWaterMeniscusMaterial,
  createWetFilmMaterial,
} from './liquidMaterials';

export type InteractableKind =
  | 'discharge_valve'
  | 'feed_valve'
  | 'drain_valve'
  | 'gate_valve'
  | 'piezo'
  | 'venturi_hg'
  | 'elevated_tank'
  | 'discharge_tank'
  | 'thermometer'
  | 'hose';

export interface InteractableHandle {
  id: string;
  kind: InteractableKind;
  label: string;
  actionHint: string;
  collider: THREE.Object3D;
  highlightMeshes: THREE.Mesh[];
  piezoIndex?: number;
  hoseId?: HoseId;
  /** World-space position & normal for zero-parallax front instrument zoom */
  zoomTarget?: THREE.Vector3;
  zoomNormal?: THREE.Vector3;
  zoomDist?: number;
  zoomMinDist?: number;
  zoomMaxDist?: number;
  zoomFullDist?: number;
  /** Optional vertical target offset (m) in full-instrument framing so top header clears UI pills */
  zoomFullOffsetY?: number;
  /** Optional world-Y pan limits for fixed-detail vertical scrolling along the full scale */
  zoomMinWorldY?: number;
  zoomMaxWorldY?: number;
  /** Optional dynamic Y function so zoom centers on the live meniscus */
  getDynamicZoomY?: () => number;
}

interface PiezoVisual {
  index: number;
  hoseId: HoseId;
  z0M: number;
  scaleBottomY: number;
  scaleTopY: number;
  waterCol: THREE.Mesh;
  meniscusMesh: THREE.Mesh;
  tubeBubbles: THREE.Mesh[];
  tubeBubblePhases: number[];
  tubeBubbleAngles: number[];
  tubeBubbleScales: number[];
  worldX: number;
  worldZ: number;
  currentWaterY: number;
}

interface HoseVisual {
  hoseId: HoseId;
  curve: THREE.CatmullRomCurve3;
  tubeMesh: THREE.Mesh;
  bubbles: THREE.Mesh[];
  bubblePhases: number[];
  bubbleScales: number[];
  worldCenter: THREE.Vector3;
  shakeTimer: number;
  purgeSurgeTimer: number;
  ventBurstTimer: number;
}

export interface RigBuildResult {
  interactables: InteractableHandle[];
  colliderBoxes: THREE.Box3[];
  updateFromSnapshot: (snap: HydraulicSnapshot, dt: number, elapsedSec: number) => void;
  triggerHoseShake: (hoseId: HoseId, moved?: boolean, cleared?: boolean) => void;
  getNearestFaultDistance: (camPos: THREE.Vector3, snap: HydraulicSnapshot) => number;
  dischargeTankWorldPos: THREE.Vector3;
  dispose: () => void;
}

// Optical glass, fluid & LatheGeometry meniscus builders live in ./liquidMaterials.ts

/** Helper to connect two 3D points with a cylinder mesh */
function createPipeSegment(
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  radius: number,
  mat: THREE.Material,
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(p2, p1);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(radius, radius, len, 20);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(p1).add(p2).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Builds a multi-part flanged/universal union collar along axis 'x' or 'z' */
function createFlangeUnion(
  pos: THREE.Vector3,
  radius: number,
  matSteel: THREE.Material,
  matDark: THREE.Material,
  axis: 'x' | 'z' = 'x',
): THREE.Group {
  const g = new THREE.Group();
  g.position.copy(pos);
  if (axis === 'z') {
    g.rotation.y = Math.PI / 2;
  }

  const plateGeo = new THREE.CylinderGeometry(radius * 1.72, radius * 1.72, 0.015, 20);
  plateGeo.rotateZ(Math.PI / 2);

  const leftPlate = new THREE.Mesh(plateGeo, matSteel);
  leftPlate.position.x = -0.012;
  leftPlate.castShadow = true;
  const rightPlate = new THREE.Mesh(plateGeo, matSteel);
  rightPlate.position.x = 0.012;
  rightPlate.castShadow = true;

  const gasketGeo = new THREE.CylinderGeometry(radius * 1.54, radius * 1.54, 0.010, 20);
  gasketGeo.rotateZ(Math.PI / 2);
  const gasket = new THREE.Mesh(gasketGeo, matDark);

  g.add(leftPlate, rightPlate, gasket);

  // 4 hex bolts around flange
  const boltGeo = new THREE.CylinderGeometry(0.0055, 0.0055, 0.046, 6);
  boltGeo.rotateZ(Math.PI / 2);
  for (let b = 0; b < 4; b++) {
    const ang = (b * Math.PI) / 2 + Math.PI / 4;
    const bolt = new THREE.Mesh(boltGeo, matDark);
    bolt.position.set(0, Math.sin(ang) * radius * 1.42, Math.cos(ang) * radius * 1.42);
    g.add(bolt);
  }
  return g;
}

/** Builds a realistic composite handwheel gate/globe valve with painted reference mark & rising stem */
function createHandwheelValve(
  matBrass: THREE.Material,
  matWheel: THREE.Material,
  matSteel: THREE.Material,
  matMarker: THREE.Material,
  scale = 1,
): { group: THREE.Group; wheelGroup: THREE.Group; stemMesh: THREE.Mesh; highlightMeshes: THREE.Mesh[] } {
  const group = new THREE.Group();
  group.scale.setScalar(scale);

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.12, 8), matBrass);
  body.rotation.z = Math.PI / 2;
  body.castShadow = true;

  const bonnet = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.036, 0.075, 16), matBrass);
  bonnet.position.y = 0.055;
  bonnet.castShadow = true;

  const packingNut = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.020, 0.028, 6), matBrass);
  packingNut.position.y = 0.098;

  const stemMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.105, 12), matSteel);
  stemMesh.position.y = 0.14;

  const wheelGroup = new THREE.Group();
  wheelGroup.position.y = 0.185;

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.011, 12, 28), matWheel);
  rim.rotation.x = Math.PI / 2;
  rim.castShadow = true;

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.024, 14), matSteel);

  const spoke1 = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.15, 8), matWheel);
  spoke1.rotation.z = Math.PI / 2;
  const spoke2 = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.15, 8), matWheel);
  spoke2.rotation.x = Math.PI / 2;

  // Physical white painted reference notch on rim so turns are visible analogically
  const rimMark = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.014, 0.026), matMarker);
  rimMark.position.set(0, 0.006, 0.078);

  wheelGroup.add(rim, hub, spoke1, spoke2, rimMark);
  group.add(body, bonnet, packingNut, stemMesh, wheelGroup);

  return { group, wheelGroup, stemMesh, highlightMeshes: [body, rim, spoke1, spoke2] };
}

/** Builds a true circular-arc 90° pipe elbow with forged socket collars so long vs short elbows read clearly */
function createElbow90(
  start: THREE.Vector3,
  corner: THREE.Vector3,
  end: THREE.Vector3,
  radius: number,
  matPipe: THREE.Material,
  matCollar?: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();
  const u = new THREE.Vector3().subVectors(start, corner);
  const v = new THREE.Vector3().subVectors(end, corner);
  const center = new THREE.Vector3().copy(corner).add(u).add(v);
  const arcPts: THREE.Vector3[] = [];
  const steps = 16;
  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * (Math.PI / 2);
    const pt = center
      .clone()
      .addScaledVector(v, -Math.cos(theta))
      .addScaledVector(u, -Math.sin(theta));
    arcPts.push(pt);
  }
  const curve = new THREE.CatmullRomCurve3(arcPts, false, 'centripetal');
  const geo = new THREE.TubeGeometry(curve, 24, radius, 18, false);
  const mesh = new THREE.Mesh(geo, matPipe);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  g.add(mesh);

  if (matCollar) {
    const collarGeo = new THREE.CylinderGeometry(radius * 1.24, radius * 1.24, 0.024, 18);
    const dirStart = new THREE.Vector3().subVectors(corner, start).normalize();
    const dirEnd = new THREE.Vector3().subVectors(end, corner).normalize();

    const c1 = new THREE.Mesh(collarGeo, matCollar);
    c1.position.copy(start);
    c1.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dirStart);
    c1.castShadow = true;

    const c2 = new THREE.Mesh(collarGeo, matCollar);
    c2.position.copy(end);
    c2.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dirEnd);
    c2.castShadow = true;

    g.add(c1, c2);
  }
  return g;
}

export function buildLabAndRig(
  scene: THREE.Scene,
  config: SimConfig,
  maxAnisotropy: number,
  maxTextureSize: number,
  _isSoftwareGl: boolean,
): RigBuildResult {
  const disposables: Array<{ dispose: () => void }> = [];
  const interactables: InteractableHandle[] = [];
  const colliderBoxes: THREE.Box3[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };
  const markInteractable = (obj: THREE.Object3D, id: string, kind: InteractableKind) => {
    obj.userData.interactable = true;
    obj.userData.interactableId = id;
    obj.userData.interactableKind = kind;
  };

  // Explicit communicating-vessels & z0[i] datum mapping shared across all 12 piezometers
  const datum = computePiezoDatumMapping(config);

  // =========================================================================
  // 0. INDUSTRIAL CONCRETE & PAINTED-STEEL PBR MATERIALS
  // =========================================================================
  const floorTex = track(createFloorTileTexture(maxAnisotropy));
  const galvTex = track(createGalvanizedTexture(maxAnisotropy));

  const matFloor = track(
    new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.72,
      metalness: 0.04,
    }),
  );

  // Matte warm concrete laboratory wall (#bcc0bc) + darker lower dado (#7c8280)
  const matWall = track(
    new THREE.MeshStandardMaterial({
      color: 0xbcc0bc,
      roughness: 0.90,
      metalness: 0.0,
    }),
  );

  const matDado = track(
    new THREE.MeshStandardMaterial({
      color: 0x7c8280,
      roughness: 0.82,
      metalness: 0.02,
    }),
  );

  const matCeiling = track(
    new THREE.MeshStandardMaterial({
      color: 0xcfd3cf,
      roughness: 0.92,
      metalness: 0.0,
    }),
  );

  // Dark greenish-slate industrial painted steel piping (#2c3b3a–#364645, roughness ~0.6)
  const matGalvPipe = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: galvTex,
      roughness: 0.60,
      metalness: 0.36,
    }),
  );

  // Charcoal/black industrial structural steel frame (#1e2327)
  const matFrameSteel = track(
    new THREE.MeshStandardMaterial({
      color: 0x1e2327,
      roughness: 0.52,
      metalness: 0.56,
    }),
  );

  // Forged dark elbow collars & reducer sleeves
  const matReducerDark = track(
    new THREE.MeshStandardMaterial({
      color: 0x242e2f,
      roughness: 0.46,
      metalness: 0.58,
    }),
  );

  // Satin industrial steel gray for elevated cylindrical tank & cubic gauging tank (#7e858c)
  const matStainlessTank = track(
    new THREE.MeshStandardMaterial({
      color: 0x7e858c,
      roughness: 0.36,
      metalness: 0.72,
    }),
  );

  const matBrass = track(
    new THREE.MeshStandardMaterial({
      color: 0xc59a3e,
      roughness: 0.32,
      metalness: 0.86,
    }),
  );

  const matWheelRed = track(
    new THREE.MeshStandardMaterial({
      color: 0xb92622,
      roughness: 0.44,
      metalness: 0.16,
    }),
  );

  const matWheelBlue = track(
    new THREE.MeshStandardMaterial({
      color: 0x185fa0,
      roughness: 0.40,
      metalness: 0.20,
    }),
  );

  const matDarkBolt = track(
    new THREE.MeshStandardMaterial({
      color: 0x22282d,
      roughness: 0.55,
      metalness: 0.65,
    }),
  );

  const matValveMark = track(
    new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.42,
      metalness: 0.08,
    }),
  );

  // Shared procedural GLSL optical materials (borosilicate glass, Beer-Lambert water, clear water, bubbles, wet film)
  const opticalUniforms = createOpticalUniformBank();
  const borosilicateMats = createBorosilicateGlassMaterials(opticalUniforms);
  const matBorosilicateOuter = track(borosilicateMats.outer);
  const matBorosilicateInner = track(borosilicateMats.inner);
  const matWaterOptical = track(createWaterColumnMaterial(opticalUniforms));
  const matClearWaterHg = track(createClearWaterOverHgMaterial());
  const matBubble = track(createOpticalBubbleMaterial());
  const matWetFilm = track(createWetFilmMaterial(opticalUniforms));

  // Higher-contrast translucent dark amber/smoke vinyl tubing for Venturi Hg manometer hoses
  const matHosePvc = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x5c5346,
      roughness: 0.28,
      metalness: 0.05,
      transparent: true,
      opacity: 0.70,
      depthWrite: false,
    }),
  );

  // Soft translucent warm amber/yellowish flexible vinyl tubing for piezometers P1–P12 (UNMSM lab style)
  const matPiezoHose = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xd9b86c,
      roughness: 0.22,
      metalness: 0.02,
      transparent: true,
      opacity: 0.76,
      clearcoat: 0.65,
      clearcoatRoughness: 0.18,
      depthWrite: false,
    }),
  );

  // Dark matte slate-green metallic tap nipples & saddle clamps matching real painted UNMSM fittings
  const matTapNipple = track(
    new THREE.MeshStandardMaterial({
      color: 0x2b3a38,
      roughness: 0.56,
      metalness: 0.52,
    }),
  );

  // Discreet brushed galvanized-steel square washer plate on lower front face of each piezometer board
  const matMountWasher = track(
    new THREE.MeshStandardMaterial({
      color: 0x6f777f,
      roughness: 0.48,
      metalness: 0.62,
    }),
  );

  // Dark metallic saddle clamps & compression collars at pipe tap insertion points
  const matClampDark = track(
    new THREE.MeshStandardMaterial({
      color: 0x1b2024,
      roughness: 0.42,
      metalness: 0.72,
    }),
  );

  // Side frame material for tank ruler boards
  const matTankBoardSide = track(
    new THREE.MeshStandardMaterial({
      color: 0x262c33,
      roughness: 0.62,
      metalness: 0.12,
    }),
  );

  // Bulk water inside open elevated & cubic gauging tanks and pouring jets
  const matTankWater = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x2077c6,
      roughness: 0.14,
      metalness: 0.06,
      transparent: true,
      opacity: 0.78,
    }),
  );

  const matColliderHidden = track(
    new THREE.MeshBasicMaterial({
      visible: false,
    }),
  );

  // =========================================================================
  // 1. LABORATORY ROOM SHELL (9.8 m wide × 6.8 m deep × 3.6 m tall)
  // =========================================================================
  const roomW = 9.8;
  const roomD = 6.8;
  const roomH = 3.6;

  const floor = new THREE.Mesh(track(new THREE.PlaneGeometry(roomW, roomD)), matFloor);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const ceiling = new THREE.Mesh(track(new THREE.PlaneGeometry(roomW, roomD)), matCeiling);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = roomH;
  scene.add(ceiling);

  // Concrete walls with darker lower dado & charcoal baseboard
  const addWall = (w: number, h: number, pos: THREE.Vector3, rotY: number) => {
    const wallGroup = new THREE.Group();
    wallGroup.position.copy(pos);
    wallGroup.rotation.y = rotY;

    const upper = new THREE.Mesh(track(new THREE.PlaneGeometry(w, h - 1.12)), matWall);
    upper.position.y = 1.12 + (h - 1.12) / 2;
    upper.receiveShadow = true;

    const lower = new THREE.Mesh(track(new THREE.PlaneGeometry(w, 1.12)), matDado);
    lower.position.y = 1.12 / 2;
    lower.receiveShadow = true;

    const dadoTrim = new THREE.Mesh(track(new THREE.BoxGeometry(w, 0.032, 0.018)), matFrameSteel);
    dadoTrim.position.set(0, 1.12, 0.009);

    const baseboard = new THREE.Mesh(track(new THREE.BoxGeometry(w, 0.11, 0.022)), matDarkBolt);
    baseboard.position.set(0, 0.055, 0.011);

    wallGroup.add(upper, lower, dadoTrim, baseboard);
    scene.add(wallGroup);
  };

  addWall(roomW, roomH, new THREE.Vector3(0.4, 0, -2.6), 0);
  addWall(roomW, roomH, new THREE.Vector3(0.4, 0, 4.2), Math.PI);
  addWall(roomD, roomH, new THREE.Vector3(-4.5, 0, 0.8), Math.PI / 2);
  addWall(roomD, roomH, new THREE.Vector3(5.3, 0, 0.8), -Math.PI / 2);

  // High-contrast UNMSM wall placard mounted cleanly above instrumentation boards
  const placardTex = track(createLabPlacardTexture(maxAnisotropy));
  const matPlacard = track(new THREE.MeshStandardMaterial({ map: placardTex, roughness: 0.62 }));
  const placard = new THREE.Mesh(track(new THREE.BoxGeometry(1.80, 0.62, 0.024)), matPlacard);
  placard.position.set(0.10, 2.86, -2.58);
  scene.add(placard);

  // Overhead industrial linear LED fixtures
  const matFixtureBody = track(new THREE.MeshStandardMaterial({ color: 0x3b4248, roughness: 0.5, metalness: 0.55 }));
  const matLightDiffuser = track(
    new THREE.MeshStandardMaterial({
      color: 0xf4f7fa,
      emissive: 0xeff5fc,
      emissiveIntensity: 0.95,
      roughness: 0.3,
    }),
  );
  for (const fx of [-2.0, 0.4, 2.8]) {
    for (const fz of [-1.2, 1.4]) {
      const fixGroup = new THREE.Group();
      fixGroup.position.set(fx, roomH - 0.06, fz);
      const housing = new THREE.Mesh(track(new THREE.BoxGeometry(1.45, 0.07, 0.22)), matFixtureBody);
      const lens = new THREE.Mesh(track(new THREE.BoxGeometry(1.38, 0.02, 0.18)), matLightDiffuser);
      lens.position.y = -0.04;
      fixGroup.add(housing, lens);
      scene.add(fixGroup);
    }
  }

  // Upper clerestory daylight window strip (natural soft light without blowing out exposure)
  const matWindowFrame = track(new THREE.MeshStandardMaterial({ color: 0x2b3136, roughness: 0.45, metalness: 0.6 }));
  const matWindowPane = track(
    new THREE.MeshStandardMaterial({
      color: 0xdbe8f2,
      emissive: 0xcbe0f2,
      emissiveIntensity: 0.34,
      roughness: 0.2,
    }),
  );
  // Clerestory strip along upper back wall (above placard height)
  for (const wx of [-2.8, 2.9]) {
    const cWin = new THREE.Group();
    cWin.position.set(wx, 3.24, -2.57);
    const frame = new THREE.Mesh(track(new THREE.BoxGeometry(2.6, 0.42, 0.05)), matWindowFrame);
    const pane = new THREE.Mesh(track(new THREE.BoxGeometry(2.48, 0.32, 0.06)), matWindowPane);
    const mulL = new THREE.Mesh(track(new THREE.BoxGeometry(0.04, 0.36, 0.07)), matWindowFrame);
    mulL.position.x = -0.82;
    const mulR = new THREE.Mesh(track(new THREE.BoxGeometry(0.04, 0.36, 0.07)), matWindowFrame);
    mulR.position.x = 0.82;
    cWin.add(frame, pane, mulL, mulR);
    scene.add(cWin);
  }
  // Upper daylight windows on left wall
  for (const wz of [-0.6, 1.9]) {
    const winGroup = new THREE.Group();
    winGroup.position.set(-4.48, 2.52, wz);
    winGroup.rotation.y = Math.PI / 2;
    const frame = new THREE.Mesh(track(new THREE.BoxGeometry(1.95, 1.05, 0.06)), matWindowFrame);
    const pane = new THREE.Mesh(track(new THREE.BoxGeometry(1.82, 0.92, 0.07)), matWindowPane);
    const mullion = new THREE.Mesh(track(new THREE.BoxGeometry(0.045, 0.94, 0.08)), matWindowFrame);
    winGroup.add(frame, pane, mullion);
    scene.add(winGroup);
  }

  // =========================================================================
  // 2. HYDRAULIC RIG COORDINATES & CHARCOAL STRUCTURAL SUPPORT FRAME
  // =========================================================================
  const rigGroup = new THREE.Group();
  scene.add(rigGroup);

  const upperY = 1.32; // Upper 2" run axis height (m)
  const lowerY = 0.68; // Lower return run axis height (m)
  const mainZ = -1.60; // Main wall-mounted piping plane Z
  const upperBoardZ = mainZ - 0.014; // Upper wall boards P1–P4 Z (-1.614) -> front glass/hose sits plumb at z = mainZ (-1.600)
  const lowerBoardZ = mainZ + 0.050; // Lower wall boards P7–P12 Z (-1.550) -> D_ext/2 + 1.85 cm frontal clearance (1.25 cm air gap ahead of upper pipe)
  const hgBoardFixedZ = mainZ - 0.068; // Keep Venturi Hg manometer board at its exact original Z (-1.668)
  const rearPostZ = mainZ - 0.12; // Wall rear frame posts Z (-1.72)
  const xLoopX = 1.80; // X axis of right-hand perpendicular wing (+Z)
  const loopFrontZ = 0.16; // Front vertical drop Z (+1.76 m perpendicular projection ≈ 2 m bench scale)
  const perpRearX = xLoopX + 0.12; // Outer/rear frame plane of perpendicular wing (1.92)
  const perpFrontX = xLoopX - 0.16; // Inner/front lower frame plane of perpendicular wing (1.64)
  const r2Inch = 0.0315; // Schedule 40 2" pipe outer radius
  const r15Inch = 0.0198; // Visibly thinner 1½" pipe outer radius

  // Modular charcoal/black steel structural frame grounded at y = 0 (posts strictly clear of all 12 piezometers & accessories)
  const frameXPositions = [-1.96, -0.42, 0.74, 1.48];
  const frameTopY = datum.scaleTopWorldYM + 0.06;
  const legGeo = track(new THREE.BoxGeometry(0.044, upperY + 0.04, 0.044));
  const rearPostGeo = track(new THREE.BoxGeometry(0.040, frameTopY, 0.040));
  const footGeo = track(new THREE.CylinderGeometry(0.032, 0.036, 0.025, 12));

  for (const fx of frameXPositions) {
    // Front leg up to upper pipe
    const fLeg = new THREE.Mesh(legGeo, matFrameSteel);
    fLeg.position.set(fx, (upperY + 0.04) / 2, mainZ + 0.16);
    fLeg.castShadow = true;
    fLeg.receiveShadow = true;
    const fFoot = new THREE.Mesh(footGeo, matDarkBolt);
    fFoot.position.set(fx, 0.0125, mainZ + 0.16);

    // Tall rear post rising to support the instrumentation rails
    const rPost = new THREE.Mesh(rearPostGeo, matFrameSteel);
    rPost.position.set(fx, frameTopY / 2, rearPostZ);
    rPost.castShadow = true;
    rPost.receiveShadow = true;
    const rFoot = new THREE.Mesh(footGeo, matDarkBolt);
    rFoot.position.set(fx, 0.0125, rearPostZ);

    rigGroup.add(fLeg, fFoot, rPost, rFoot);

    // Crossbars at bottom, lower pipe, upper pipe
    for (const cy of [0.10, lowerY - 0.05, upperY - 0.05]) {
      const bar = new THREE.Mesh(track(new THREE.BoxGeometry(0.036, 0.036, 0.34)), matFrameSteel);
      bar.position.set(fx, cy, (rearPostZ + (mainZ + 0.16)) / 2);
      rigGroup.add(bar);
    }
  }

  // Horizontal bottom rails & rear instrumentation mounting rails along main wall bench
  const mainRailLen = 3.48;
  const mainRailCenterX = -0.24;
  for (const rz of [rearPostZ, mainZ + 0.16]) {
    const rail = new THREE.Mesh(track(new THREE.BoxGeometry(mainRailLen, 0.038, 0.038)), matFrameSteel);
    rail.position.set(mainRailCenterX, 0.10, rz);
    rigGroup.add(rail);
  }
  for (const ry of [1.48, datum.scaleTopWorldYM - 0.04]) {
    const instrRail = new THREE.Mesh(track(new THREE.BoxGeometry(mainRailLen, 0.034, 0.028)), matFrameSteel);
    instrRail.position.set(mainRailCenterX, ry, rearPostZ + 0.018);
    instrRail.castShadow = true;
    rigGroup.add(instrRail);
  }

  // L-shaped structural frame extension along perpendicular right wing (+Z: from wall -1.72 to front +0.04)
  const perpWingZPositions = [-1.14, 0.04];
  // Corner tall post tying back wall frame to perpendicular wing outer plane
  const cornerPost = new THREE.Mesh(rearPostGeo, matFrameSteel);
  cornerPost.position.set(perpRearX, frameTopY / 2, rearPostZ);
  cornerPost.castShadow = true;
  cornerPost.receiveShadow = true;
  const cornerFoot = new THREE.Mesh(footGeo, matDarkBolt);
  cornerFoot.position.set(perpRearX, 0.0125, rearPostZ);
  rigGroup.add(cornerPost, cornerFoot);

  for (const pz of perpWingZPositions) {
    // Inner lower leg supporting perpendicular upper & lower pipes
    const pFrontLeg = new THREE.Mesh(legGeo, matFrameSteel);
    pFrontLeg.position.set(perpFrontX, (upperY + 0.04) / 2, pz);
    pFrontLeg.castShadow = true;
    pFrontLeg.receiveShadow = true;
    const pFrontFoot = new THREE.Mesh(footGeo, matDarkBolt);
    pFrontFoot.position.set(perpFrontX, 0.0125, pz);

    // Outer tall post supporting perpendicular instrumentation rails (P5 & P6)
    const pRearPost = new THREE.Mesh(rearPostGeo, matFrameSteel);
    pRearPost.position.set(perpRearX, frameTopY / 2, pz);
    pRearPost.castShadow = true;
    pRearPost.receiveShadow = true;
    const pRearFoot = new THREE.Mesh(footGeo, matDarkBolt);
    pRearFoot.position.set(perpRearX, 0.0125, pz);

    rigGroup.add(pFrontLeg, pFrontFoot, pRearPost, pRearFoot);

    // Crossbars bridging inner & outer perpendicular posts at floor, lower pipe, and upper pipe
    const pSpanX = perpRearX - perpFrontX + 0.04;
    for (const cy of [0.10, lowerY - 0.05, upperY - 0.05]) {
      const pBar = new THREE.Mesh(track(new THREE.BoxGeometry(pSpanX, 0.036, 0.036)), matFrameSteel);
      pBar.position.set((perpFrontX + perpRearX) / 2, cy, pz);
      rigGroup.add(pBar);
    }
  }

  // Longitudinal rails along perpendicular wing (+Z)
  const perpOuterLen = 0.04 - rearPostZ + 0.04; // 1.80 m
  const perpOuterMidZ = (rearPostZ + 0.04) / 2;
  const perpOuterBotRail = new THREE.Mesh(track(new THREE.BoxGeometry(0.038, 0.038, perpOuterLen)), matFrameSteel);
  perpOuterBotRail.position.set(perpRearX, 0.10, perpOuterMidZ);
  rigGroup.add(perpOuterBotRail);

  const perpInnerLen = 0.04 - (mainZ + 0.16) + 0.04; // 1.52 m
  const perpInnerMidZ = (mainZ + 0.16 + 0.04) / 2;
  const perpInnerBotRail = new THREE.Mesh(track(new THREE.BoxGeometry(0.038, 0.038, perpInnerLen)), matFrameSteel);
  perpInnerBotRail.position.set(perpFrontX, 0.10, perpInnerMidZ);
  rigGroup.add(perpInnerBotRail);

  // Corner tie bars closing L-frame rigidly to wall right bay (x = 1.48)
  const cornerTieLen = perpRearX - 1.48 + 0.04;
  for (const ty of [0.10, 1.48, datum.scaleTopWorldYM - 0.04]) {
    const tie = new THREE.Mesh(track(new THREE.BoxGeometry(cornerTieLen, 0.034, 0.032)), matFrameSteel);
    tie.position.set((1.48 + perpRearX) / 2, ty, rearPostZ);
    rigGroup.add(tie);
  }
  const innerCornerTie = new THREE.Mesh(track(new THREE.BoxGeometry(perpFrontX - 1.48 + 0.04, 0.036, 0.036)), matFrameSteel);
  innerCornerTie.position.set((1.48 + perpFrontX) / 2, 0.10, mainZ + 0.16);
  rigGroup.add(innerCornerTie);

  // Perpendicular rear instrumentation rails for P5 & P6 boards
  for (const ry of [1.48, datum.scaleTopWorldYM - 0.04]) {
    const perpInstrRail = new THREE.Mesh(track(new THREE.BoxGeometry(0.028, 0.034, perpOuterLen)), matFrameSteel);
    perpInstrRail.position.set(perpRearX - 0.018, ry, perpOuterMidZ);
    perpInstrRail.castShadow = true;
    rigGroup.add(perpInstrRail);
  }

  // =========================================================================
  // 3. ELEVATED CYLINDRICAL FEED TANK (LEFT, x = -2.48, z = mainZ)
  // =========================================================================
  const feedTankX = -2.48;
  const feedTankBaseY = FEED_TANK_FLOOR_WORLD_Y_M - 0.02; // 1.30 m -> internal floor = 1.32 m = FEED_TANK_FLOOR_WORLD_Y_M
  const feedTankGroup = new THREE.Group();
  feedTankGroup.position.set(feedTankX, 0, mainZ);
  rigGroup.add(feedTankGroup);

  // 4-leg charcoal structural stand grounded at y = 0
  const standW = 0.62;
  for (const sx of [-standW / 2, standW / 2]) {
    for (const sz of [-standW / 2, standW / 2]) {
      const post = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.046, feedTankBaseY, 0.046)),
        matFrameSteel,
      );
      post.position.set(sx, feedTankBaseY / 2, sz);
      post.castShadow = true;
      feedTankGroup.add(post);
    }
  }
  const platform = new THREE.Mesh(track(new THREE.BoxGeometry(standW + 0.06, 0.045, standW + 0.06)), matFrameSteel);
  platform.position.y = feedTankBaseY - 0.022;
  platform.castShadow = true;
  const midBraceF = new THREE.Mesh(track(new THREE.BoxGeometry(standW, 0.035, 0.035)), matFrameSteel);
  midBraceF.position.set(0, 0.72, standW / 2);
  const midBraceB = new THREE.Mesh(track(new THREE.BoxGeometry(standW, 0.035, 0.035)), matFrameSteel);
  midBraceB.position.set(0, 0.72, -standW / 2);
  feedTankGroup.add(platform, midBraceF, midBraceB);

  // Satin industrial gray cylindrical tank shell
  const tankShell = new THREE.Mesh(
    track(new THREE.CylinderGeometry(FEED_TANK_RADIUS_M, FEED_TANK_RADIUS_M, FEED_TANK_HEIGHT_M, 36, 1, true)),
    matStainlessTank,
  );
  tankShell.position.y = feedTankBaseY + FEED_TANK_HEIGHT_M / 2;
  tankShell.castShadow = true;
  tankShell.receiveShadow = true;
  const tankInner = new THREE.Mesh(
    track(new THREE.CylinderGeometry(FEED_TANK_RADIUS_M - 0.006, FEED_TANK_RADIUS_M - 0.006, FEED_TANK_HEIGHT_M, 36, 1, true)),
    track(new THREE.MeshStandardMaterial({ color: 0x565e66, roughness: 0.55, metalness: 0.6, side: THREE.BackSide })),
  );
  tankInner.position.copy(tankShell.position);
  const tankRim = new THREE.Mesh(track(new THREE.TorusGeometry(FEED_TANK_RADIUS_M, 0.012, 12, 36)), matFrameSteel);
  tankRim.rotation.x = Math.PI / 2;
  tankRim.position.y = feedTankBaseY + FEED_TANK_HEIGHT_M;
  const tankBottom = new THREE.Mesh(
    track(new THREE.CylinderGeometry(FEED_TANK_RADIUS_M, FEED_TANK_RADIUS_M, 0.02, 32)),
    matStainlessTank,
  );
  tankBottom.position.y = feedTankBaseY + 0.01;
  feedTankGroup.add(tankShell, tankInner, tankRim, tankBottom);

  // Animated water inside elevated tank
  const feedTankWaterMesh = new THREE.Mesh(
    track(new THREE.CylinderGeometry(FEED_TANK_RADIUS_M - 0.012, FEED_TANK_RADIUS_M - 0.012, 1.0, 32)),
    matTankWater,
  );
  feedTankWaterMesh.position.y = FEED_TANK_FLOOR_WORLD_Y_M + 0.5;
  feedTankGroup.add(feedTankWaterMesh);

  // Exact-aspect, anti-glare vertical sight-glass & ruler (0–120 cm) + physical red/black target collar ring
  const elevRulerMinCm = 0;
  const elevRulerMaxCm = 120;
  const elevRulerUsableH = 1.20; // True 1:1 physical scale
  const elevBoardW = 0.165; // 16.5 cm wide -> exact 1:8 ratio with 1.320 m height (1024×8192 or 512×4096)
  const elevTopPadM = 0.080; // 8.0 cm top zone: header banner strictly above top brass fitting
  const elevBotPadM = 0.040; // 4.0 cm bottom margin below 0 cm
  const elevBoardH = elevRulerUsableH + elevTopPadM + elevBotPadM; // 1.320 m
  const elevBoardBottomY = FEED_TANK_FLOOR_WORLD_Y_M - elevBotPadM;
  const targetCmRounded = Math.round(config.targetLevelM * 100);

  const elevLayout: TankRulerLayoutSpec = {
    boardW: elevBoardW,
    boardH: elevBoardH,
    topPadFrac: elevTopPadM / elevBoardH,
    botPadFrac: elevBotPadM / elevBoardH,
    headerFracOfTopPad: 0.56,
  };
  const elevRulerRes = createTankRulerTexture(
    elevRulerMinCm,
    elevRulerMaxCm,
    'TANQUE ELEV. (cm)',
    [],
    targetCmRounded,
    maxAnisotropy,
    maxTextureSize,
    elevLayout,
  );
  const elevRulerTex = track(elevRulerRes.texture);
  const elevRulerGroup = new THREE.Group();
  elevRulerGroup.position.set(0.16, 0, FEED_TANK_RADIUS_M + 0.055);
  feedTankGroup.add(elevRulerGroup);

  const elevBoardMat = track(
    new THREE.MeshBasicMaterial({
      map: elevRulerTex,
      toneMapped: false,
    }),
  );
  const elevBoard = new THREE.Mesh(
    track(new THREE.BoxGeometry(elevBoardW, elevBoardH, 0.014)),
    [matTankBoardSide, matTankBoardSide, matTankBoardSide, matTankBoardSide, elevBoardMat, matTankBoardSide],
  );
  elevBoard.position.y = elevBoardBottomY + elevBoardH / 2;
  elevRulerGroup.add(elevBoard);

  const elevGlassR = 0.0112;
  const elevGlassRInner = elevGlassR * 0.81; // Exact inner borosilicate wall (0.009072 m)
  const elevMetersPerCm = elevRulerUsableH / (elevRulerMaxCm - elevRulerMinCm); // 0.010 m/cm
  const elevCapH = 0.15 * elevMetersPerCm; // Exact 0.15 cm capillary rise on elevated tank scale
  const elevGlassBotY = FEED_TANK_FLOOR_WORLD_Y_M - 0.010;
  const elevGlassTopY = FEED_TANK_FLOOR_WORLD_Y_M + elevRulerUsableH + 0.010; // Strictly below top header banner
  const elevGlassH = elevGlassTopY - elevGlassBotY;
  const elevGlassMidY = (elevGlassBotY + elevGlassTopY) / 2;

  // Double-walled borosilicate glass sight tube (subtle inner wall + crisp Fresnel/fluorescent outer wall)
  const elevGlassInner = new THREE.Mesh(
    track(new THREE.CylinderGeometry(elevGlassRInner * 1.006, elevGlassRInner * 1.006, elevGlassH, 36, 1, true)),
    matBorosilicateInner,
  );
  elevGlassInner.position.set(0, elevGlassMidY, 0.017);
  elevGlassInner.renderOrder = 6;
  const elevGlass = new THREE.Mesh(
    track(new THREE.CylinderGeometry(elevGlassR, elevGlassR, elevGlassH, 44, 1, true)),
    matBorosilicateOuter,
  );
  elevGlass.position.set(0, elevGlassMidY, 0.017);
  elevGlass.renderOrder = 7;
  elevRulerGroup.add(elevGlassInner, elevGlass);

  // Open-ended Beer-Lambert water column filling strictly up to rInner (zero floating gap)
  const elevSightWater = new THREE.Mesh(
    track(new THREE.CylinderGeometry(elevGlassRInner, elevGlassRInner, 1.0, 44, 1, true)),
    matWaterOptical,
  );
  elevSightWater.position.set(0, FEED_TANK_FLOOR_WORLD_Y_M + 0.5, 0.017);
  elevSightWater.renderOrder = 3;
  elevRulerGroup.add(elevSightWater);

  // Calibrated 3D concave water meniscus (64 segs, DoubleSide + outer skirt; bottom tangent === h_phys)
  const elevMeniscusMat = track(createWaterMeniscusMaterial(elevCapH, elevGlassRInner));
  const elevMeniscusMesh = new THREE.Mesh(
    track(createConcaveMeniscusGeometry(elevGlassRInner, elevCapH, 64)),
    elevMeniscusMat,
  );
  elevMeniscusMesh.position.set(0, FEED_TANK_FLOOR_WORLD_Y_M + config.targetLevelM, 0.017);
  elevMeniscusMesh.renderOrder = 4;
  elevRulerGroup.add(elevMeniscusMesh);

  // Physical 3D red/black reference calibration collar & pointer tape at targetLevelM (86 / 90 / 100 cm)
  const targetWorldY = FEED_TANK_FLOOR_WORLD_Y_M + config.targetLevelM;
  const matTargetRed = track(new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.35, metalness: 0.1 }));
  const matTargetBlack = track(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4, metalness: 0.2 }));

  const targetCollarRing = new THREE.Mesh(
    track(new THREE.TorusGeometry(elevGlassR + 0.0022, 0.0020, 10, 24)),
    matTargetRed,
  );
  targetCollarRing.rotation.x = Math.PI / 2;
  targetCollarRing.position.set(0, targetWorldY, 0.017);
  targetCollarRing.renderOrder = 6;

  // Black border hairline bar spanning across the ruler edge for instant ±0.5 cm drift detection
  const targetPointerLeft = new THREE.Mesh(track(new THREE.BoxGeometry(0.058, 0.0045, 0.006)), matTargetBlack);
  targetPointerLeft.position.set(-0.048, targetWorldY, 0.011);
  const targetPointerRight = new THREE.Mesh(track(new THREE.BoxGeometry(0.058, 0.0045, 0.006)), matTargetBlack);
  targetPointerRight.position.set(0.048, targetWorldY, 0.011);
  const targetRibbonLeft = new THREE.Mesh(track(new THREE.BoxGeometry(0.055, 0.0022, 0.008)), matTargetRed);
  targetRibbonLeft.position.set(-0.048, targetWorldY, 0.012);
  const targetRibbonRight = new THREE.Mesh(track(new THREE.BoxGeometry(0.055, 0.0022, 0.008)), matTargetRed);
  targetRibbonRight.position.set(0.048, targetWorldY, 0.012);
  elevRulerGroup.add(targetCollarRing, targetPointerLeft, targetPointerRight, targetRibbonLeft, targetRibbonRight);

  // Brass sight-glass compression fittings connecting cleanly into elevated tank (strictly below top header)
  const sightCollarGeo = track(new THREE.CylinderGeometry(elevGlassR + 0.0042, elevGlassR + 0.0042, 0.016, 12));
  const sightCollarBot = new THREE.Mesh(sightCollarGeo, matTapNipple);
  sightCollarBot.position.set(0, elevGlassBotY, 0.017);
  const sightCollarTop = new THREE.Mesh(sightCollarGeo, matTapNipple);
  sightCollarTop.position.set(0, elevGlassTopY, 0.017);
  const sightConnBot = new THREE.Mesh(track(new THREE.CylinderGeometry(0.010, 0.010, 0.095, 10)), matBrass);
  sightConnBot.rotation.x = Math.PI / 2;
  sightConnBot.position.set(0, elevGlassBotY, -0.025);
  const sightConnTop = new THREE.Mesh(track(new THREE.CylinderGeometry(0.010, 0.010, 0.095, 10)), matBrass);
  sightConnTop.rotation.x = Math.PI / 2;
  sightConnTop.position.set(0, elevGlassTopY, -0.025);
  elevRulerGroup.add(sightCollarBot, sightCollarTop, sightConnBot, sightConnTop);

  const elevCollider = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, elevBoardH + 0.1, 0.18)), matColliderHidden);
  elevCollider.position.set(0, elevBoardBottomY + elevBoardH / 2, 0.02);
  elevRulerGroup.add(elevCollider);

  const elevWorldPos = new THREE.Vector3(feedTankX + 0.16, targetWorldY, mainZ + FEED_TANK_RADIUS_M + 0.072);
  let currentElevMeniscusY = targetWorldY;
  markInteractable(elevRulerGroup, 'elevated_tank', 'elevated_tank');
  interactables.push({
    id: 'elevated_tank',
    kind: 'elevated_tank',
    label: 'Regleta del tanque elevado',
    actionHint: 'Clic para acercar y leer nivel',
    collider: elevCollider,
    highlightMeshes: [sightConnBot, sightConnTop, sightCollarBot, sightCollarTop],
    zoomTarget: elevWorldPos.clone(),
    zoomNormal: new THREE.Vector3(0, 0, 1),
    zoomDist: 0.34,
    zoomMinWorldY: FEED_TANK_FLOOR_WORLD_Y_M,
    zoomMaxWorldY: FEED_TANK_FLOOR_WORLD_Y_M + elevRulerUsableH + 0.06,
    getDynamicZoomY: () => currentElevMeniscusY,
  });

  // =========================================================================
  // 4. FEED SUPPLY PIPE & ERGONOMIC EXTENSION-STEM FEED VALVE (BLUE WHEEL)
  // =========================================================================
  // Supply line arches over elevated tank; ergonomic vertical extension stem brings the blue handwheel
  // right down to comfortable chest/eye working height (y = 1.66 m) beside the tank sight-glass!
  const feedPipeR = 0.022;
  const feedTopY = feedTankBaseY + FEED_TANK_HEIGHT_M + 0.16;
  const feedRiserPts = [
    new THREE.Vector3(feedTankX - 0.42, 0.0, mainZ + 0.22),
    new THREE.Vector3(feedTankX - 0.42, feedTopY, mainZ + 0.22),
    new THREE.Vector3(feedTankX - 0.08, feedTopY, mainZ + 0.06),
    new THREE.Vector3(feedTankX - 0.02, feedTankBaseY + FEED_TANK_HEIGHT_M + 0.02, mainZ + 0.06),
  ];
  rigGroup.add(createPipeSegment(feedRiserPts[0], feedRiserPts[1], feedPipeR, matGalvPipe));
  rigGroup.add(createPipeSegment(feedRiserPts[1], feedRiserPts[2], feedPipeR, matGalvPipe));
  rigGroup.add(createPipeSegment(feedRiserPts[2], feedRiserPts[3], feedPipeR * 0.85, matGalvPipe));

  // Brass valve body inline on the vertical feed riser right at ergonomic working height (y = 1.62 m)
  // so operator regulates inflow effortlessly while keeping eyes locked on the target tape!
  const feedValveBuilt = createHandwheelValve(matBrass, matWheelBlue, matFrameSteel, matValveMark, 1.18);
  feedValveBuilt.group.position.set(feedTankX - 0.42, 1.62, mainZ + 0.22);
  // ZYX Euler (Rx(90°) then Rz(90°)): aligns local X (valve body) strictly VERTICAL (+Y) and local Y (stem/wheel) HORIZONTAL forward (+Z)
  feedValveBuilt.group.rotation.order = 'ZYX';
  feedValveBuilt.group.rotation.set(Math.PI / 2, 0, Math.PI / 2);
  rigGroup.add(feedValveBuilt.group);

  // Clean dark-steel pipe clamp brackets securing the vertical feed riser directly to the steel stand leg (never piercing the tank wall!)
  const standLegX = feedTankX - standW / 2;
  const standLegZ = mainZ + standW / 2;
  const riserX = feedTankX - 0.42;
  const riserZ = mainZ + 0.22;
  for (const clampY of [0.72, 1.24]) {
    const clampRing = new THREE.Mesh(
      track(new THREE.CylinderGeometry(feedPipeR + 0.009, feedPipeR + 0.009, 0.028, 16)),
      matClampDark,
    );
    clampRing.position.set(riserX, clampY, riserZ);
    rigGroup.add(clampRing);

    const armVec = new THREE.Vector3(standLegX - riserX, 0, standLegZ - riserZ);
    const armLen = armVec.length();
    const clampArm = new THREE.Mesh(
      track(new THREE.BoxGeometry(armLen, 0.026, 0.026)),
      matFrameSteel,
    );
    clampArm.position.set((riserX + standLegX) / 2, clampY, (riserZ + standLegZ) / 2);
    clampArm.rotation.y = -Math.atan2(armVec.z, armVec.x);
    clampArm.castShadow = true;
    rigGroup.add(clampArm);
  }

  const feedValveCollider = new THREE.Mesh(track(new THREE.SphereGeometry(0.20, 12, 12)), matColliderHidden);
  feedValveCollider.position.set(0, 0.14, 0);
  feedValveBuilt.group.add(feedValveCollider);

  markInteractable(feedValveBuilt.group, 'feed_valve', 'feed_valve');
  interactables.push({
    id: 'feed_valve',
    kind: 'feed_valve',
    label: 'Válvula de alimentación',
    actionHint: 'Clic para detalle · Arrastra o rueda para regular nivel',
    collider: feedValveCollider,
    highlightMeshes: feedValveBuilt.highlightMeshes,
  });

  const feedStreamMesh = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.012, 0.015, 0.5, 12)),
    matTankWater,
  );
  feedStreamMesh.visible = false;
  rigGroup.add(feedStreamMesh);

  // =========================================================================
  // 5. MAIN PIPING NETWORK (UPPER RUN, REALISTIC RIGHT U-LOOP, LOWER RETURN)
  // =========================================================================
  // Outlet elbow from bottom of elevated tank into upper 2" run
  const tankOutTop = new THREE.Vector3(feedTankX, feedTankBaseY, mainZ);
  const tankOutBend = new THREE.Vector3(feedTankX, upperY, mainZ);
  const upperStart = new THREE.Vector3(-2.14, upperY, mainZ);
  rigGroup.add(createPipeSegment(tankOutTop, new THREE.Vector3(feedTankX, upperY + 0.02, mainZ), r2Inch, matGalvPipe));
  rigGroup.add(createElbow90(new THREE.Vector3(feedTankX, upperY + 0.02, mainZ), tankOutBend, upperStart, r2Inch, matGalvPipe, matReducerDark));

  // Upper 2" run X coordinates (staggered cleanly so NO piezometer board or accessory overlaps any other!)
  const xP1 = -1.84;
  const xGateA = -1.47;
  const xP2 = -1.10;
  const xUnionB = -0.76;
  const xP3 = -0.56;
  const xVentIn = -0.28;
  const xVentThroat = -0.06;
  const xVentOut = 0.20;
  const xP4 = 0.54;
  const longR = 0.34; // Wide unmistakable long-radius sweep for codo largo 90° (D–D')
  const shortR = 0.085; // Tight forged 90° turn for codos cortos (E–E', F–F', H–H')
  const xElbowDStart = xLoopX - longR; // 1.46 m

  // Pipe from tank outlet to Venturi inlet
  rigGroup.add(
    createPipeSegment(upperStart, new THREE.Vector3(xVentIn, upperY, mainZ), r2Inch, matGalvPipe),
  );

  // Accessory A: Open Gate Valve 2" (P1–P2) — FIXED OPEN, clickable for visual inspection only
  const gateValveA = createHandwheelValve(matBrass, matWheelRed, matFrameSteel, matValveMark, 1.02);
  gateValveA.group.position.set(xGateA, upperY, mainZ);
  gateValveA.stemMesh.position.y = 0.14 + 0.032;
  gateValveA.wheelGroup.position.y = 0.185 + 0.032;
  rigGroup.add(gateValveA.group);

  const gateValveCollider = new THREE.Mesh(track(new THREE.SphereGeometry(0.16, 12, 12)), matColliderHidden);
  gateValveCollider.position.set(0, 0.14, 0);
  gateValveA.group.add(gateValveCollider);

  markInteractable(gateValveA.group, 'gate_valve_p1_p2', 'gate_valve');
  interactables.push({
    id: 'gate_valve_p1_p2',
    kind: 'gate_valve',
    label: 'Válvula de compuerta (P1–P2)',
    actionHint: 'Clic para inspeccionar accesorio (fija abierta)',
    collider: gateValveCollider,
    highlightMeshes: gateValveA.highlightMeshes,
  });

  // Accessory B: Universal Union / Flange 2"
  rigGroup.add(createFlangeUnion(new THREE.Vector3(xUnionB, upperY, mainZ), r2Inch, matReducerDark, matDarkBolt, 'x'));

  // Accessory C: Brass Venturi Meter (converging cone -> throat -> diffuser)
  const ventLen = xVentOut - xVentIn;
  const ventProfile: THREE.Vector2[] = [
    new THREE.Vector2(r2Inch * 1.18, 0),
    new THREE.Vector2(r2Inch * 1.18, 0.025),
    new THREE.Vector2(r2Inch, 0.03),
    new THREE.Vector2(0.0155, xVentThroat - xVentIn - 0.025),
    new THREE.Vector2(0.0155, xVentThroat - xVentIn + 0.025),
    new THREE.Vector2(r2Inch, ventLen - 0.03),
    new THREE.Vector2(r2Inch * 1.18, ventLen - 0.025),
    new THREE.Vector2(r2Inch * 1.18, ventLen),
  ];
  const ventGeo = track(new THREE.LatheGeometry(ventProfile, 28));
  ventGeo.rotateZ(-Math.PI / 2);
  const ventMesh = new THREE.Mesh(ventGeo, matBrass);
  ventMesh.position.set(xVentIn, upperY, mainZ);
  ventMesh.castShadow = true;
  rigGroup.add(ventMesh);

  // Pipe from Venturi outlet past P4 to Long-Radius Elbow D
  rigGroup.add(
    createPipeSegment(new THREE.Vector3(xVentOut, upperY, mainZ), new THREE.Vector3(xElbowDStart, upperY, mainZ), r2Inch, matGalvPipe),
  );

  // =========================================================================
  // REALISTIC RIGHT-HAND PERPENDICULAR WING (+Z, EXACT UNMSM SCHEMATIC ORDER):
  // Codo largo 90° (D–D') -> Ramal sup-perp (+Z) con P5 -> Codo corto 90° (E–E') ->
  // Bajada vertical lisa (E'→F) -> Codo corto 90° (F–F') -> Ramal inf-perp (-Z) con P6 y Unión universal 2" (G–G') ->
  // Codo corto 90° (H–H') -> Ramal inf-pared (-X) con P7..P12
  // =========================================================================

  // Accessory D–D': Codo largo 90° (+X -> +Z, wide R = 0.34 m circular sweep)
  const elbowDEnd = new THREE.Vector3(xLoopX, upperY, mainZ + longR); // (1.80, 1.32, -1.26)
  rigGroup.add(
    createElbow90(
      new THREE.Vector3(xElbowDStart, upperY, mainZ),
      new THREE.Vector3(xLoopX, upperY, mainZ),
      elbowDEnd,
      r2Inch,
      matGalvPipe,
      matReducerDark,
    ),
  );

  // Upper perpendicular horizontal run (+Z: -1.26 -> +0.075, ~1.34 m clear) hosting P5 at midpoint
  const zP5 = -0.60;
  const elbowEStart = new THREE.Vector3(xLoopX, upperY, loopFrontZ - shortR); // (1.80, 1.32, +0.075)
  rigGroup.add(createPipeSegment(elbowDEnd, elbowEStart, r2Inch, matGalvPipe));

  // Accessory E–E': Codo corto 90° (+Z -> -Y vertical drop)
  const elbowEEnd = new THREE.Vector3(xLoopX, upperY - shortR, loopFrontZ); // (1.80, 1.235, +0.16)
  rigGroup.add(
    createElbow90(
      elbowEStart,
      new THREE.Vector3(xLoopX, upperY, loopFrontZ),
      elbowEEnd,
      r2Inch,
      matGalvPipe,
      matReducerDark,
    ),
  );

  // Smooth, continuous vertical drop E'→F (ZERO unions, ZERO intermediate piezometers)
  const elbowFStart = new THREE.Vector3(xLoopX, lowerY + shortR, loopFrontZ); // (1.80, 0.765, +0.16)
  rigGroup.add(createPipeSegment(elbowEEnd, elbowFStart, r2Inch, matGalvPipe));

  // Accessory F–F': Codo corto 90° (-Y -> -Z returning toward wall directly under upper perpendicular run)
  const elbowFEnd = new THREE.Vector3(xLoopX, lowerY, loopFrontZ - shortR); // (1.80, 0.68, +0.075)
  rigGroup.add(
    createElbow90(
      elbowFStart,
      new THREE.Vector3(xLoopX, lowerY, loopFrontZ),
      elbowFEnd,
      r2Inch,
      matGalvPipe,
      matReducerDark,
    ),
  );

  // Lower perpendicular return run (-Z: +0.075 -> -1.515, ~1.59 m clear): first P6, then Unión universal 2" (G–G')
  const zP6 = -0.22;
  const zUnionG = -0.96;
  const elbowHStart = new THREE.Vector3(xLoopX, lowerY, mainZ + shortR); // (1.80, 0.68, -1.515)
  rigGroup.add(createPipeSegment(elbowFEnd, elbowHStart, r2Inch, matGalvPipe));
  rigGroup.add(createFlangeUnion(new THREE.Vector3(xLoopX, lowerY, zUnionG), r2Inch, matReducerDark, matDarkBolt, 'z'));

  // Accessory H–H': Codo corto 90° (-Z -> -X back into wall-mounted lower return line)
  const elbowHEnd = new THREE.Vector3(xLoopX - shortR, lowerY, mainZ); // (1.715, 0.68, -1.60)
  rigGroup.add(
    createElbow90(
      elbowHStart,
      new THREE.Vector3(xLoopX, lowerY, mainZ),
      elbowHEnd,
      r2Inch,
      matGalvPipe,
      matReducerDark,
    ),
  );

  // =========================================================================
  // LOWER WALL RETURN RUN (-X at y = lowerY, z = mainZ):
  // P7 -> P8 -> [I: Contraction 2"->1½"] -> P9 -> [J: Union 1½"] -> P10 -> [K: Expansion 1½"->2"] -> P11 -> P12 -> Discharge Valve
  // =========================================================================
  const xP7 = 1.28;
  const xP8 = 0.92;
  const xContraction = 0.60; // Clearly visible sudden contraction 2" -> 1½" (I)
  const xP9 = 0.30;
  const xUnionJ = -0.30; // Clearly visible universal union 1½" (J)
  const xP10 = -0.82;
  const xExpansion = -1.06; // Clearly visible sudden expansion 1½" -> 2" (K)
  const xP11 = -1.30;
  const xP12 = -1.64;
  const xDischargeValve = -2.06;

  // 2" pipe from Elbow H past P7 & P8 to Contraction I
  rigGroup.add(
    createPipeSegment(elbowHEnd, new THREE.Vector3(xContraction + 0.04, lowerY, mainZ), r2Inch, matGalvPipe),
  );

  // Accessory I: Machined sudden contraction 2" -> 1½" (unmistakable silhouette & brass step)
  const contrGroup = new THREE.Group();
  contrGroup.position.set(xContraction, lowerY, mainZ);
  const contrCollarLarge = new THREE.Mesh(track(new THREE.CylinderGeometry(r2Inch * 1.34, r2Inch * 1.34, 0.046, 20)), matReducerDark);
  contrCollarLarge.rotation.z = Math.PI / 2;
  contrCollarLarge.position.x = 0.024;
  const contrStep = new THREE.Mesh(track(new THREE.CylinderGeometry(r15Inch * 1.28, r2Inch * 1.28, 0.036, 20)), matBrass);
  contrStep.rotation.z = Math.PI / 2;
  contrStep.position.x = -0.014;
  const contrCollarSmall = new THREE.Mesh(track(new THREE.CylinderGeometry(r15Inch * 1.32, r15Inch * 1.32, 0.034, 20)), matReducerDark);
  contrCollarSmall.rotation.z = Math.PI / 2;
  contrCollarSmall.position.x = -0.046;
  contrGroup.add(contrCollarLarge, contrStep, contrCollarSmall);
  rigGroup.add(contrGroup);

  // Clearly thinner 1½" pipe section from Contraction I through P9, Union J, P10 to Expansion K
  rigGroup.add(
    createPipeSegment(new THREE.Vector3(xContraction - 0.05, lowerY, mainZ), new THREE.Vector3(xExpansion + 0.05, lowerY, mainZ), r15Inch, matGalvPipe),
  );

  // Accessory J: Universal Union 1½"
  rigGroup.add(createFlangeUnion(new THREE.Vector3(xUnionJ, lowerY, mainZ), r15Inch, matReducerDark, matDarkBolt, 'x'));

  // Accessory K: Machined sudden expansion 1½" -> 2"
  const expGroup = new THREE.Group();
  expGroup.position.set(xExpansion, lowerY, mainZ);
  const expCollarSmall = new THREE.Mesh(track(new THREE.CylinderGeometry(r15Inch * 1.32, r15Inch * 1.32, 0.034, 20)), matReducerDark);
  expCollarSmall.rotation.z = Math.PI / 2;
  expCollarSmall.position.x = 0.046;
  const expStep = new THREE.Mesh(track(new THREE.CylinderGeometry(r2Inch * 1.28, r15Inch * 1.28, 0.036, 20)), matBrass);
  expStep.rotation.z = Math.PI / 2;
  expStep.position.x = 0.014;
  const expCollarLarge = new THREE.Mesh(track(new THREE.CylinderGeometry(r2Inch * 1.34, r2Inch * 1.34, 0.046, 20)), matReducerDark);
  expCollarLarge.rotation.z = Math.PI / 2;
  expCollarLarge.position.x = -0.024;
  expGroup.add(expCollarSmall, expStep, expCollarLarge);
  rigGroup.add(expGroup);

  // 2" pipe from Expansion K past P11 & P12 to Discharge Valve
  rigGroup.add(
    createPipeSegment(new THREE.Vector3(xExpansion - 0.04, lowerY, mainZ), new THREE.Vector3(xDischargeValve, lowerY, mainZ), r2Inch, matGalvPipe),
  );

  // =========================================================================
  // 6. INTERACTIVE DISCHARGE VALVE (AFTER P12) & CUBIC GAUGING TANK
  // =========================================================================
  const dischargeValveBuilt = createHandwheelValve(matBrass, matWheelRed, matFrameSteel, matValveMark, 1.15);
  dischargeValveBuilt.group.position.set(xDischargeValve, lowerY, mainZ);
  dischargeValveBuilt.group.rotation.x = 0.25;
  rigGroup.add(dischargeValveBuilt.group);

  const dischargeValveCollider = new THREE.Mesh(track(new THREE.SphereGeometry(0.18, 12, 12)), matColliderHidden);
  dischargeValveCollider.position.set(0, 0.12, 0);
  dischargeValveBuilt.group.add(dischargeValveCollider);

  markInteractable(dischargeValveBuilt.group, 'discharge_valve', 'discharge_valve');
  interactables.push({
    id: 'discharge_valve',
    kind: 'discharge_valve',
    label: 'Válvula de descarga',
    actionHint: 'Clic para detalle · Arrastra o rueda para regular caudal',
    collider: dischargeValveCollider,
    highlightMeshes: dischargeValveBuilt.highlightMeshes,
  });

  // Curved brass spout curving down into cubic gauging tank
  const spoutEndX = -2.42;
  const spoutCurve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(xDischargeValve - 0.06, lowerY, mainZ),
    new THREE.Vector3(spoutEndX, lowerY, mainZ),
    new THREE.Vector3(spoutEndX, lowerY - 0.14, mainZ),
  );
  const spoutMesh = new THREE.Mesh(track(new THREE.TubeGeometry(spoutCurve, 12, r2Inch * 0.72, 14, false)), matBrass);
  spoutMesh.castShadow = true;
  rigGroup.add(spoutMesh);

  // Cubic Discharge Gauging Tank grounded at y = 0
  const tankW = config.dischargeTankWidthM;
  const tankL = config.dischargeTankLengthM;
  const tankH = config.dischargeTankHeightM;
  const dischTankX = -2.48;
  const dischTankZ = mainZ;
  const dischTankGroup = new THREE.Group();
  dischTankGroup.position.set(dischTankX, 0, dischTankZ);
  rigGroup.add(dischTankGroup);

  const wallThick = 0.012;
  const dBottom = new THREE.Mesh(track(new THREE.BoxGeometry(tankW, wallThick, tankL)), matStainlessTank);
  dBottom.position.y = 0.04 + wallThick / 2;
  const dBack = new THREE.Mesh(track(new THREE.BoxGeometry(tankW, tankH, wallThick)), matStainlessTank);
  dBack.position.set(0, 0.04 + tankH / 2, -tankL / 2 + wallThick / 2);
  const dLeft = new THREE.Mesh(track(new THREE.BoxGeometry(wallThick, tankH, tankL)), matStainlessTank);
  dLeft.position.set(-tankW / 2 + wallThick / 2, 0.04 + tankH / 2, 0);
  const dRight = new THREE.Mesh(track(new THREE.BoxGeometry(wallThick, tankH, tankL)), matStainlessTank);
  dRight.position.set(tankW / 2 - wallThick / 2, 0.04 + tankH / 2, 0);

  for (const fx of [-tankW / 2 + 0.04, tankW / 2 - 0.04]) {
    for (const fz of [-tankL / 2 + 0.04, tankL / 2 - 0.04]) {
      const f = new THREE.Mesh(track(new THREE.CylinderGeometry(0.022, 0.025, 0.04, 10)), matDarkBolt);
      f.position.set(fx, 0.02, fz);
      dischTankGroup.add(f);
    }
  }

  const matTankFrontAcrylic = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xdcebf4,
      roughness: 0.08,
      metalness: 0.0,
      transparent: true,
      opacity: 0.16,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
      depthWrite: false,
    }),
  );
  const dFrontGlass = new THREE.Mesh(track(new THREE.BoxGeometry(tankW - 0.02, tankH - 0.02, 0.008)), matTankFrontAcrylic);
  dFrontGlass.position.set(0, 0.04 + tankH / 2, tankL / 2 - 0.004);
  dFrontGlass.renderOrder = 4;

  // High-contrast engraved horizontal calibration lines on front acrylic window at 0, 5, 10, 15 cm (#175e96)
  const matTankMark = track(new THREE.MeshBasicMaterial({ color: 0x175e96, toneMapped: false }));
  for (const markCm of [0, 5, 10, 15]) {
    const bar = new THREE.Mesh(track(new THREE.BoxGeometry(tankW - 0.04, 0.0024, 0.0036)), matTankMark);
    bar.position.set(0, 0.055 + markCm / 100, tankL / 2 + 0.002);
    bar.renderOrder = 5;
    dischTankGroup.add(bar);
  }

  const dTopRimFront = new THREE.Mesh(track(new THREE.BoxGeometry(tankW, 0.018, 0.02)), matFrameSteel);
  dTopRimFront.position.set(0, 0.04 + tankH, tankL / 2 - 0.006);
  dischTankGroup.add(dBottom, dBack, dLeft, dRight, dFrontGlass, dTopRimFront);

  const dischWaterMesh = new THREE.Mesh(
    track(new THREE.BoxGeometry(tankW - 0.03, 1.0, tankL - 0.03)),
    matTankWater,
  );
  dischWaterMesh.position.set(0, 0.05, 0);
  dischWaterMesh.scale.y = 0.001;
  dischWaterMesh.renderOrder = 2;
  dischTankGroup.add(dischWaterMesh);

  const dischargeStreamMesh = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.013, 0.018, 1.0, 14)),
    matTankWater,
  );
  dischargeStreamMesh.visible = false;
  rigGroup.add(dischargeStreamMesh);

  // Exact-aspect, anti-glare vertical sight-glass & ruler (AFORO 0–40 cm with 0, 5, 10, 15 cm dark-navy badges)
  const dischRulerSpanCm = 40;
  const dischUsableH = 0.40; // Exact 1:1 40.0 cm scale
  const dischBoardW = 0.150; // 15.0 cm wide
  const dischTopPadM = 0.070; // 7.0 cm top zone: 2.4 cm clearance for upper fitting + 4.6 cm unobstructed "AFORO (cm)" header
  const dischBotPadM = 0.030; // 3.0 cm bottom margin below 0 cm
  const dischBoardH = dischUsableH + dischTopPadM + dischBotPadM; // 0.500 m -> exact 3:10 aspect (1080×3600 px, 72 px/cm)
  const dischBoardBottomY = 0.055 - dischBotPadM; // 0.025 m

  const dischLayout: TankRulerLayoutSpec = {
    boardW: dischBoardW,
    boardH: dischBoardH,
    topPadFrac: dischTopPadM / dischBoardH,
    botPadFrac: dischBotPadM / dischBoardH,
    headerFracOfTopPad: 0.54,
  };
  const dischRulerRes = createTankRulerTexture(
    0,
    dischRulerSpanCm,
    'AFORO (cm)',
    [0, 5, 10, 15],
    null,
    maxAnisotropy,
    maxTextureSize,
    dischLayout,
  );
  const dischRulerTex = track(dischRulerRes.texture);
  const dischRulerGroup = new THREE.Group();
  dischRulerGroup.position.set(0.06, 0, tankL / 2 + 0.022);
  dischTankGroup.add(dischRulerGroup);

  const dischBoardMat = track(
    new THREE.MeshBasicMaterial({
      map: dischRulerTex,
      toneMapped: false,
    }),
  );
  const dischBoard = new THREE.Mesh(
    track(new THREE.BoxGeometry(dischBoardW, dischBoardH, 0.010)),
    [matTankBoardSide, matTankBoardSide, matTankBoardSide, matTankBoardSide, dischBoardMat, matTankBoardSide],
  );
  dischBoard.position.y = dischBoardBottomY + dischBoardH / 2;
  dischRulerGroup.add(dischBoard);

  // Double-walled borosilicate sight glass spanning 0.044..0.466 m (strictly BELOW the "AFORO (cm)" header banner)
  const dischGlassR = 0.0092;
  const dischGlassRInner = dischGlassR * 0.81; // Exact inner borosilicate wall (0.007452 m)
  const dischMetersPerCm = dischUsableH / dischRulerSpanCm; // 0.010 m/cm
  const dischCapH = 0.15 * dischMetersPerCm; // Exact 0.15 cm capillary rise on AFORO scale
  const dischGlassBotY = 0.044;
  const dischGlassTopY = 0.055 + dischUsableH + 0.011; // 0.466 m (header sits at 0.487..0.522 m)
  const dischGlassH = dischGlassTopY - dischGlassBotY;
  const dischGlassMidY = (dischGlassBotY + dischGlassTopY) / 2;

  const dischGlassInner = new THREE.Mesh(
    track(new THREE.CylinderGeometry(dischGlassRInner * 1.006, dischGlassRInner * 1.006, dischGlassH, 36, 1, true)),
    matBorosilicateInner,
  );
  dischGlassInner.position.set(0, dischGlassMidY, 0.014);
  dischGlassInner.renderOrder = 6;
  const dischGlass = new THREE.Mesh(
    track(new THREE.CylinderGeometry(dischGlassR, dischGlassR, dischGlassH, 44, 1, true)),
    matBorosilicateOuter,
  );
  dischGlass.position.set(0, dischGlassMidY, 0.014);
  dischGlass.renderOrder = 7;
  dischRulerGroup.add(dischGlassInner, dischGlass);

  // Visible dark-metallic & brass lower and upper sight-glass return fittings connected into the tank wall
  const dischCollarGeo = track(new THREE.CylinderGeometry(dischGlassR + 0.0036, dischGlassR + 0.0036, 0.014, 12));
  const dischHexGeo = track(new THREE.CylinderGeometry(0.0135, 0.0135, 0.011, 6));
  const dischReturnPipeGeo = track(new THREE.CylinderGeometry(0.0078, 0.0078, 0.044, 12));
  dischReturnPipeGeo.rotateX(Math.PI / 2);

  const dischBotCollar = new THREE.Mesh(dischCollarGeo, matTapNipple);
  dischBotCollar.position.set(0, dischGlassBotY, 0.014);
  const dischBotHex = new THREE.Mesh(dischHexGeo, matBrass);
  dischBotHex.position.set(0, dischGlassBotY - 0.007, 0.014);
  const dischBotPipe = new THREE.Mesh(dischReturnPipeGeo, matTapNipple);
  dischBotPipe.position.set(0, dischGlassBotY - 0.003, -0.006);

  const dischTopCollar = new THREE.Mesh(dischCollarGeo, matTapNipple);
  dischTopCollar.position.set(0, dischGlassTopY, 0.014);
  const dischTopHex = new THREE.Mesh(dischHexGeo, matBrass);
  dischTopHex.position.set(0, dischGlassTopY + 0.007, 0.014);
  const dischTopPipe = new THREE.Mesh(dischReturnPipeGeo, matTapNipple);
  dischTopPipe.position.set(0, dischGlassTopY + 0.003, -0.006);

  dischRulerGroup.add(dischBotCollar, dischBotHex, dischBotPipe, dischTopCollar, dischTopHex, dischTopPipe);

  // Open-ended Beer-Lambert translucent water column filling strictly to rInner (zero floating rod gap)
  const dischSightWater = new THREE.Mesh(
    track(new THREE.CylinderGeometry(dischGlassRInner, dischGlassRInner, 1.0, 44, 1, true)),
    matWaterOptical,
  );
  dischSightWater.position.set(0, 0.055, 0.014);
  dischSightWater.scale.y = 0.001;
  dischSightWater.renderOrder = 3;
  dischRulerGroup.add(dischSightWater);

  // Calibrated 3D concave meniscus (64 segs, DoubleSide + outer skirt; bottom tangent === exact 0, 5, 10, 15 cm lines)
  const dischMeniscusMat = track(createWaterMeniscusMaterial(dischCapH, dischGlassRInner));
  const dischSightMeniscus = new THREE.Mesh(
    track(createConcaveMeniscusGeometry(dischGlassRInner, dischCapH, 64)),
    dischMeniscusMat,
  );
  dischSightMeniscus.position.set(0, 0.055, 0.014);
  dischSightMeniscus.renderOrder = 4;
  dischRulerGroup.add(dischSightMeniscus);

  // Subtle internal wet-film / micro-condensation sheen just above the AFORO meniscus lip
  const dischWetFilmH = 0.018;
  const dischWetFilm = new THREE.Mesh(
    track(new THREE.CylinderGeometry(dischGlassRInner * 0.996, dischGlassRInner * 0.996, dischWetFilmH, 36, 1, true)),
    matWetFilm,
  );
  dischWetFilm.position.set(0, 0.055 + dischCapH + dischWetFilmH * 0.5, 0.014);
  dischWetFilm.visible = false;
  dischWetFilm.renderOrder = 4;
  dischRulerGroup.add(dischWetFilm);

  const dischRulerCollider = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, dischBoardH + 0.08, 0.14)), matColliderHidden);
  dischRulerCollider.position.set(0, dischBoardBottomY + dischBoardH / 2, 0.01);
  dischRulerGroup.add(dischRulerCollider);

  markInteractable(dischRulerGroup, 'discharge_tank', 'discharge_tank');
  interactables.push({
    id: 'discharge_tank',
    kind: 'discharge_tank',
    label: 'Regleta del tanque de aforo',
    actionHint: 'Clic para acercar (0, 5, 10, 15 cm · Espacio = Lap)',
    collider: dischRulerCollider,
    highlightMeshes: [dischTopCollar, dischTopHex, dischBotCollar, dischBotHex],
    // Default framing centers on ~8.2 cm so 0–16 cm (L1, L2, L3 crossings) are all visible simultaneously
    zoomTarget: new THREE.Vector3(dischTankX + 0.06, 0.055 + 0.082, dischTankZ + tankL / 2 + 0.036),
    zoomNormal: new THREE.Vector3(0, 0, 1),
    zoomDist: 0.29,
    zoomMinDist: 0.16,
    zoomMaxDist: 0.68,
    zoomFullDist: 0.78,
    zoomFullOffsetY: 0.165,
    zoomMinWorldY: 0.055,
    zoomMaxWorldY: 0.055 + dischUsableH + 0.04,
  });

  // Drain Valve (Llave de drenaje) at base of cubic gauging tank
  const drainGroup = new THREE.Group();
  drainGroup.position.set(-0.12, 0.08, tankL / 2 + 0.05);
  dischTankGroup.add(drainGroup);

  const drainPipe = new THREE.Mesh(track(new THREE.CylinderGeometry(0.015, 0.015, 0.10, 12)), matBrass);
  drainPipe.rotation.x = Math.PI / 2;
  const drainBody = new THREE.Mesh(track(new THREE.CylinderGeometry(0.022, 0.022, 0.05, 10)), matBrass);
  drainBody.position.z = 0.02;

  const drainLeverGroup = new THREE.Group();
  drainLeverGroup.position.set(0, 0.032, 0.02);
  const drainLeverBar = new THREE.Mesh(track(new THREE.BoxGeometry(0.014, 0.012, 0.11)), matWheelRed);
  drainLeverBar.position.z = 0.045;
  drainLeverGroup.add(drainLeverBar);

  const drainCollider = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 0.16, 0.18)), matColliderHidden);
  drainCollider.position.set(0, 0.02, 0.03);
  drainGroup.add(drainPipe, drainBody, drainLeverGroup, drainCollider);

  markInteractable(drainGroup, 'drain_valve', 'drain_valve');
  interactables.push({
    id: 'drain_valve',
    kind: 'drain_valve',
    label: 'Llave de drenaje (tanque de aforo)',
    actionHint: 'Clic para detalle · Arrastra o rueda para abrir / cerrar',
    collider: drainCollider,
    highlightMeshes: [drainBody, drainLeverBar],
  });

  // =========================================================================
  // 7. PIPE-MOUNTED THERMOMETER ON UPPER 2" LINE (SAME COLUMN x = -2.04, T_agua)
  // =========================================================================
  const thermGroup = new THREE.Group();
  const thermBoardH = 0.30;
  const thermBoardBottomY = upperY + r2Inch + 0.0385; // 1.390 m (~3.85 cm above upper 2" pipe crown, aligned with P1)
  const thermWorldPos = new THREE.Vector3(-2.04, thermBoardBottomY + thermBoardH / 2, mainZ - 0.009);
  thermGroup.position.copy(thermWorldPos);
  rigGroup.add(thermGroup);

  // Vertical thermowell (termopozo) threaded directly into the top crown of the upper 2" pipe (world z = mainZ)
  const pipeCrownLocalY = upperY + r2Inch - thermWorldPos.y; // -0.1885 m
  const thermSaddle = new THREE.Mesh(track(new THREE.CylinderGeometry(0.013, 0.0155, 0.022, 14)), matTapNipple);
  thermSaddle.position.set(0, pipeCrownLocalY - 0.004, 0.009);
  const thermHexNut = new THREE.Mesh(track(new THREE.CylinderGeometry(0.0135, 0.0135, 0.014, 6)), matBrass);
  thermHexNut.position.set(0, pipeCrownLocalY + 0.013, 0.009);
  const thermStemNeck = new THREE.Mesh(track(new THREE.CylinderGeometry(0.0062, 0.0062, 0.032, 12)), matBrass);
  thermStemNeck.position.set(0, pipeCrownLocalY + 0.028, 0.009);
  const thermCollar = new THREE.Mesh(track(new THREE.CylinderGeometry(0.0085, 0.0085, 0.010, 12)), matMountWasher);
  thermCollar.position.set(0, -thermBoardH / 2 + 0.002, 0.009);
  const thermMountFoot = new THREE.Mesh(track(new THREE.BoxGeometry(0.024, 0.014, 0.014)), matMountWasher);
  thermMountFoot.position.set(0, -thermBoardH / 2 + 0.002, 0.003);
  thermGroup.add(thermSaddle, thermHexNut, thermStemNeck, thermCollar, thermMountFoot);

  const thermTex = track(createThermometerScaleTexture(maxAnisotropy));
  const thermBoardMat = track(new THREE.MeshStandardMaterial({ map: thermTex, roughness: 0.45 }));
  const thermBoard = new THREE.Mesh(track(new THREE.BoxGeometry(0.068, thermBoardH, 0.009)), thermBoardMat);
  thermGroup.add(thermBoard);

  const thermTube = new THREE.Mesh(track(new THREE.CylinderGeometry(0.0055, 0.0055, 0.25, 24, 1, true)), matBorosilicateOuter);
  thermTube.position.z = 0.009;
  thermTube.renderOrder = 7;
  thermGroup.add(thermTube);

  const matRedAlcohol = track(new THREE.MeshStandardMaterial({ color: 0xc91e1e, roughness: 0.25 }));
  const thermBulb = new THREE.Mesh(track(new THREE.SphereGeometry(0.011, 14, 14)), matRedAlcohol);
  thermBulb.position.set(0, -0.125, 0.009);
  thermGroup.add(thermBulb);

  const thermUsableH = thermBoardH * ((2048 - 340) / 2048);
  const thermBottomY = -thermUsableH / 2;
  const tempFrac = Math.max(0, Math.min(1, config.waterTempC / 50));
  const thermColH = Math.max(0.004, tempFrac * thermUsableH);
  const thermCol = new THREE.Mesh(track(new THREE.CylinderGeometry(0.0026, 0.0026, thermColH, 10)), matRedAlcohol);
  thermCol.position.set(0, thermBottomY + thermColH / 2, 0.009);
  thermCol.renderOrder = 4;
  thermGroup.add(thermCol);

  const thermCollider = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.36, 0.12)), matColliderHidden);
  thermGroup.add(thermCollider);

  markInteractable(thermGroup, 'thermometer', 'thermometer');
  interactables.push({
    id: 'thermometer',
    kind: 'thermometer',
    label: 'Termómetro de agua',
    actionHint: 'Clic para acercar y leer T_agua',
    collider: thermCollider,
    highlightMeshes: [thermBoard],
    zoomTarget: new THREE.Vector3(thermWorldPos.x, thermWorldPos.y + thermBottomY + thermColH, thermWorldPos.z + 0.009),
    zoomNormal: new THREE.Vector3(0, 0, 1),
    zoomDist: 0.22,
  });

  // =========================================================================
  // 8. VENTURI MERCURY U-TUBE MANOMETER (EXACT 1:2 ASPECT BOARD + SEAMLESS U-TUBE)
  // =========================================================================
  const hgBoardX = -0.10; // Clean unobstructed slot between P3 (-0.56) and P9 (+0.30)
  const hgBoardY = 1.94;
  const hgBoardZ = hgBoardFixedZ;
  const hgBoardW = 0.28; // 28.0 cm wide
  const hgBoardH = 0.56; // 56.0 cm tall (exact 1:2 ratio === 2048x4096 or 1024x2048 canvas)
  const hgTopPadFrac = 0.165; // 9.24 cm top zone: clear header banner + brass fitting clearance
  const hgBotPadFrac = 0.145; // 8.12 cm bottom zone: full semicircular U-bend + bottom margin
  const hgScaleSpanFrac = 1 - hgTopPadFrac - hgBotPadFrac; // 0.690 -> 38.64 cm for 0..30 cm
  const hgUsableH = hgBoardH * hgScaleSpanFrac;
  // Exact world-Y matching CanvasTexture topPadFrac/botPadFrac (0.00 mm offset!)
  const hgBottomY = hgBoardY + hgBoardH * (hgBotPadFrac - 0.5); // Exact 0.0 cm mark
  const hgTopY = hgBottomY + hgUsableH; // Exact 30.0 cm mark

  const hgLegOffset = 0.058; // ±5.8 cm -> 11.6 cm center-to-center, generous central scale room
  const hgTubeZ = hgBoardZ + 0.022;
  const hgGlassR = 0.0086;
  const hgFluidR = hgGlassR * 0.81; // Exact inner borosilicate wall (0.006966 m) — zero floating gap!
  const hgMetersPerCm = hgUsableH / 30; // Exact cm->world scale for Venturi board (~0.01288 m/cm)
  const hgDomeH = 0.16 * hgMetersPerCm; // Exact 0.16 cm convex dome height on the 0–30 cm Venturi scale

  const hgLayout: HgBoardLayoutSpec = {
    boardW: hgBoardW,
    boardH: hgBoardH,
    topPadFrac: hgTopPadFrac,
    botPadFrac: hgBotPadFrac,
    legOffsetM: hgLegOffset,
    glassRadiusM: hgGlassR,
  };

  const hgGroup = new THREE.Group();
  rigGroup.add(hgGroup);

  const hgRulerRes = createHgManometerRulerTexture(maxAnisotropy, maxTextureSize, hgLayout);
  const hgTex = track(hgRulerRes.texture);
  // Anti-glare unwashed matte printed scale face (sRGB CanvasTexture + toneMapped: false prevents blown-out whites)
  const hgBoardMat = track(
    new THREE.MeshBasicMaterial({
      map: hgTex,
      toneMapped: false,
    }),
  );
  const hgBoardSideMat = track(new THREE.MeshStandardMaterial({ color: 0x262d35, roughness: 0.55, metalness: 0.15 }));
  const hgBoard = new THREE.Mesh(
    track(new THREE.BoxGeometry(hgBoardW, hgBoardH, 0.016)),
    [hgBoardSideMat, hgBoardSideMat, hgBoardSideMat, hgBoardSideMat, hgBoardMat, hgBoardSideMat],
  );
  hgBoard.position.set(hgBoardX, hgBoardY, hgBoardZ);
  hgBoard.castShadow = true;
  hgGroup.add(hgBoard);

  const hgBracket = new THREE.Mesh(track(new THREE.BoxGeometry(0.034, 0.66, 0.032)), matFrameSteel);
  hgBracket.position.set(hgBoardX, hgBoardY - 0.15, (hgBoardZ + rearPostZ) / 2);
  hgGroup.add(hgBracket);

  const leftLegX = hgBoardX - hgLegOffset;
  const rightLegX = hgBoardX + hgLegOffset;
  const hgFittingY = hgTopY + 0.011; // Cleanly below header banner (~2.0 cm clearance), well above 30 cm mark

  // Continuous seamless double-walled borosilicate glass U-tube (ZERO transmission haze, ZERO seam at 0 cm)
  const glassCurvePts: THREE.Vector3[] = [];
  const legSteps = 10;
  for (let i = 0; i < legSteps; i++) {
    const t = i / legSteps;
    glassCurvePts.push(new THREE.Vector3(leftLegX, hgFittingY - t * (hgFittingY - hgBottomY), hgTubeZ));
  }
  const bendArcPts = 28;
  for (let i = 0; i <= bendArcPts; i++) {
    const ang = Math.PI + (i / bendArcPts) * Math.PI; // π (left) -> 3π/2 (bottom) -> 2π (right)
    glassCurvePts.push(
      new THREE.Vector3(
        hgBoardX + Math.cos(ang) * hgLegOffset,
        hgBottomY + Math.sin(ang) * hgLegOffset,
        hgTubeZ,
      ),
    );
  }
  for (let i = 1; i <= legSteps; i++) {
    const t = i / legSteps;
    glassCurvePts.push(new THREE.Vector3(rightLegX, hgBottomY + t * (hgFittingY - hgBottomY), hgTubeZ));
  }

  const hgGlassCurve = new THREE.CatmullRomCurve3(glassCurvePts, false, 'centripetal');
  const hgGlassUTubeInner = new THREE.Mesh(
    track(new THREE.TubeGeometry(hgGlassCurve, 128, hgFluidR * 1.006, 24, false)),
    matBorosilicateInner,
  );
  hgGlassUTubeInner.renderOrder = 6;
  const hgGlassUTube = new THREE.Mesh(
    track(new THREE.TubeGeometry(hgGlassCurve, 128, hgGlassR, 32, false)),
    matBorosilicateOuter,
  );
  hgGlassUTube.renderOrder = 7;

  // Shared procedural liquid-metal mirror shaders across U-bend, straight legs, and convex domes
  const matHgBend = track(
    createMercuryMaterial({
      isDome: false,
      isColumn: false,
      domeHeightM: hgDomeH,
      radiusM: hgFluidR,
      bendBottomWorldY: hgBottomY,
    }),
  );
  const matHgCol = track(
    createMercuryMaterial({
      isDome: false,
      isColumn: true,
      domeHeightM: hgDomeH,
      radiusM: hgFluidR,
      bendBottomWorldY: hgBottomY,
    }),
  );
  const matHgDome = track(
    createMercuryMaterial({
      isDome: true,
      isColumn: false,
      domeHeightM: hgDomeH,
      radiusM: hgFluidR,
      bendBottomWorldY: hgBottomY,
    }),
  );

  // Continuous seamless lower Mercury U-bend (joins straight open-ended Hg legs cleanly at 0 cm)
  const hgBendPts: THREE.Vector3[] = [
    new THREE.Vector3(leftLegX, hgBottomY + 0.005, hgTubeZ),
    new THREE.Vector3(leftLegX, hgBottomY + 0.0015, hgTubeZ),
  ];
  for (let i = 0; i <= bendArcPts; i++) {
    const ang = Math.PI + (i / bendArcPts) * Math.PI;
    hgBendPts.push(
      new THREE.Vector3(
        hgBoardX + Math.cos(ang) * hgLegOffset,
        hgBottomY + Math.sin(ang) * hgLegOffset,
        hgTubeZ,
      ),
    );
  }
  hgBendPts.push(
    new THREE.Vector3(rightLegX, hgBottomY + 0.0015, hgTubeZ),
    new THREE.Vector3(rightLegX, hgBottomY + 0.005, hgTubeZ),
  );
  const hgMercuryBendCurve = new THREE.CatmullRomCurve3(hgBendPts, false, 'centripetal');
  const hgMercuryBend = new THREE.Mesh(
    track(new THREE.TubeGeometry(hgMercuryBendCurve, 72, hgFluidR, 32, false)),
    matHgBend,
  );
  hgMercuryBend.renderOrder = 2;

  // Machined brass compression fittings & U-tube retainer clips
  const hgFitL = new THREE.Mesh(track(new THREE.CylinderGeometry(0.0105, 0.0112, 0.022, 14)), matBrass);
  hgFitL.position.set(leftLegX, hgFittingY + 0.004, hgTubeZ);
  const hgFitR = new THREE.Mesh(track(new THREE.CylinderGeometry(0.0105, 0.0112, 0.022, 14)), matBrass);
  hgFitR.position.set(rightLegX, hgFittingY + 0.004, hgTubeZ);

  // Subtle dark retaining clips holding glass legs gently to the board without obstructing any scale ticks
  const hgClipGeo = track(new THREE.BoxGeometry(0.024, 0.006, 0.014));
  for (const clipY of [hgBottomY + hgUsableH * 0.16, hgBottomY + hgUsableH * 0.84]) {
    const clipL = new THREE.Mesh(hgClipGeo, matClampDark);
    clipL.position.set(leftLegX, clipY, hgBoardZ + 0.014);
    const clipR = new THREE.Mesh(hgClipGeo, matClampDark);
    clipR.position.set(rightLegX, clipY, hgBoardZ + 0.014);
    hgGroup.add(clipL, clipR);
  }

  // Opaque liquid-metal Hg vertical columns (openEnded: true -> seamless normal continuity from U-bend to convex dome)
  const hgColL = new THREE.Mesh(
    track(new THREE.CylinderGeometry(hgFluidR, hgFluidR, 1.0, 48, 1, true)),
    matHgCol,
  );
  hgColL.position.set(leftLegX, hgBottomY + 0.1, hgTubeZ);
  hgColL.renderOrder = 2;
  const hgColR = new THREE.Mesh(
    track(new THREE.CylinderGeometry(hgFluidR, hgFluidR, 1.0, 48, 1, true)),
    matHgCol,
  );
  hgColR.position.set(rightLegX, hgBottomY + 0.1, hgTubeZ);
  hgColR.renderOrder = 2;

  // Calibrated 3D convex mercury meniscus domes (64 segs; apex === h_phys, shoulder at h_phys - 0.16 cm)
  const convexMeniscusGeo = track(createConvexHgMeniscusGeometry(hgFluidR, hgDomeH, 64));
  const hgMeniscusL = new THREE.Mesh(convexMeniscusGeo, matHgDome);
  hgMeniscusL.position.set(leftLegX, hgBoardY, hgTubeZ);
  hgMeniscusL.renderOrder = 2;

  const hgMeniscusR = new THREE.Mesh(convexMeniscusGeo, matHgDome);
  hgMeniscusR.position.set(rightLegX, hgBoardY, hgTubeZ);
  hgMeniscusR.renderOrder = 2;

  // Ultra-clear water phase above Hg (openEnded: true, exact rInner, starts at h_phys - hgDomeH so opaque Hg depth buffer clips cleanly!)
  const hgWaterTopL = new THREE.Mesh(
    track(new THREE.CylinderGeometry(hgFluidR, hgFluidR, 1.0, 36, 1, true)),
    matClearWaterHg,
  );
  hgWaterTopL.position.set(leftLegX, hgBoardY, hgTubeZ);
  hgWaterTopL.renderOrder = 3;
  const hgWaterTopR = new THREE.Mesh(
    track(new THREE.CylinderGeometry(hgFluidR, hgFluidR, 1.0, 36, 1, true)),
    matClearWaterHg,
  );
  hgWaterTopR.position.set(rightLegX, hgBoardY, hgTubeZ);
  hgWaterTopR.renderOrder = 3;

  // Optical internal air bubbles inside Venturi legs above Hg when V_IN or V_THROAT has an active unpurged fault
  const tubeBubbleGeo = track(new THREE.SphereGeometry(0.0021, 14, 14));
  const hgBubblesL: THREE.Mesh[] = [];
  const hgBubblesR: THREE.Mesh[] = [];
  for (let b = 0; b < 6; b++) {
    const bL = new THREE.Mesh(tubeBubbleGeo, matBubble);
    bL.visible = false;
    bL.renderOrder = 5;
    hgGroup.add(bL);
    hgBubblesL.push(bL);

    const bR = new THREE.Mesh(tubeBubbleGeo, matBubble);
    bR.visible = false;
    bR.renderOrder = 5;
    hgGroup.add(bR);
    hgBubblesR.push(bR);
  }

  hgGroup.add(
    hgGlassUTubeInner,
    hgGlassUTube,
    hgMercuryBend,
    hgFitL,
    hgFitR,
    hgColL,
    hgColR,
    hgMeniscusL,
    hgMeniscusR,
    hgWaterTopL,
    hgWaterTopR,
  );

  const hgCollider = new THREE.Mesh(track(new THREE.BoxGeometry(hgBoardW + 0.08, hgBoardH + 0.08, 0.12)), matColliderHidden);
  hgCollider.position.set(hgBoardX, hgBoardY, hgBoardZ + 0.02);
  hgGroup.add(hgCollider);

  markInteractable(hgGroup, 'venturi_hg', 'venturi_hg');
  interactables.push({
    id: 'venturi_hg',
    kind: 'venturi_hg',
    label: 'Manómetro en U de Hg (Venturi)',
    actionHint: 'Clic para acercar y leer Δh_Hg',
    collider: hgCollider,
    highlightMeshes: [hgBracket, hgFitL, hgFitR],
    zoomTarget: new THREE.Vector3(hgBoardX, hgBoardY, hgTubeZ),
    zoomNormal: new THREE.Vector3(0, 0, 1),
    zoomDist: 0.92,
    zoomMinDist: 0.30,
    zoomMaxDist: 1.14,
    zoomFullDist: 1.04,
    zoomFullOffsetY: 0.016,
    zoomMinWorldY: hgBottomY - 0.03,
    zoomMaxWorldY: hgTopY + 0.05,
  });

  // =========================================================================
  // 9. HOSE HELPER (REALISTIC AIR SLUGS, MICRO-BUBBLES & LOCALIZED PURGE)
  // =========================================================================
  const hoseVisuals: HoseVisual[] = [];
  const bubbleGeo = track(new THREE.SphereGeometry(0.0054, 12, 12));

  const addHose = (
    hoseId: HoseId,
    labelName: string,
    points: THREE.Vector3[],
    tubularSegments = 36,
    radialSegments = 12,
    hoseMat: THREE.Material = matHosePvc,
    hoseRadius = 0.0062,
  ) => {
    const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
    const tubeGeo = track(new THREE.TubeGeometry(curve, tubularSegments, hoseRadius, radialSegments, false));
    const tubeMesh = new THREE.Mesh(tubeGeo, hoseMat.clone());
    track(tubeMesh.material as THREE.Material);
    tubeMesh.renderOrder = 4;
    rigGroup.add(tubeMesh);

    const bubbles: THREE.Mesh[] = [];
    const bubblePhases: number[] = [];
    const bubbleScales: number[] = [];
    for (let b = 0; b < 10; b++) {
      const bm = new THREE.Mesh(bubbleGeo, matBubble);
      bm.visible = false;
      bm.renderOrder = 5;
      rigGroup.add(bm);
      bubbles.push(bm);
      bubblePhases.push(0.10 + (b / 10) * 0.76);
      bubbleScales.push(0.68 + ((b * 37) % 10) * 0.06);
    }

    const colGeo = track(new THREE.TubeGeometry(curve, 12, 0.026, 8, false));
    const colMesh = new THREE.Mesh(colGeo, matColliderHidden);
    rigGroup.add(colMesh);

    const mid = curve.getPoint(0.5);
    hoseVisuals.push({
      hoseId,
      curve,
      tubeMesh,
      bubbles,
      bubblePhases,
      bubbleScales,
      worldCenter: mid,
      shakeTimer: 0,
      purgeSurgeTimer: 0,
      ventBurstTimer: 0,
    });

    const hoseInteractId = `hose_${hoseId}`;
    markInteractable(colMesh, hoseInteractId, 'hose');
    markInteractable(tubeMesh, hoseInteractId, 'hose');

    interactables.push({
      id: hoseInteractId,
      kind: 'hose',
      hoseId,
      label: labelName,
      actionHint: 'Clic para golpear / purgar manguera',
      collider: colMesh,
      highlightMeshes: [tubeMesh],
    });
  };

  /** Helper: dark metallic saddle clamp wrapping around pipe at each tap insertion point */
  const addPipeSaddleClamp = (
    pipeCenter: THREE.Vector3,
    pipeRadius: number,
    axis: 'x' | 'z',
  ) => {
    const saddleGeo = track(new THREE.CylinderGeometry(pipeRadius + 0.0055, pipeRadius + 0.0055, 0.030, 18));
    if (axis === 'x') {
      saddleGeo.rotateZ(Math.PI / 2);
    } else {
      saddleGeo.rotateX(Math.PI / 2);
    }
    const saddle = new THREE.Mesh(saddleGeo, matClampDark);
    saddle.position.copy(pipeCenter);
    saddle.castShadow = true;
    rigGroup.add(saddle);

    const boss = new THREE.Mesh(track(new THREE.CylinderGeometry(0.013, 0.015, 0.018, 12)), matClampDark);
    boss.position.set(pipeCenter.x, pipeCenter.y + pipeRadius + 0.006, pipeCenter.z);
    rigGroup.add(boss);
  };

  // Connect Venturi Hg manometer hoses DIRECTLY to Venturi inlet & throat taps
  const vTapInPos = new THREE.Vector3(xVentIn + 0.04, upperY + r2Inch + 0.015, mainZ);
  const vTapThroatPos = new THREE.Vector3(xVentThroat, upperY + 0.022, mainZ);
  addPipeSaddleClamp(new THREE.Vector3(xVentIn + 0.04, upperY, mainZ), r2Inch, 'x');
  addPipeSaddleClamp(new THREE.Vector3(xVentThroat, upperY, mainZ), 0.016, 'x');
  for (const tp of [vTapInPos, vTapThroatPos]) {
    const tap = new THREE.Mesh(track(new THREE.CylinderGeometry(0.008, 0.009, 0.032, 10)), matBrass);
    tap.position.copy(tp);
    rigGroup.add(tap);
  }

  // Smooth high-segment flexible hoses exiting cleanly outward below header banner (zero header occlusion!)
  addHose(
    'V_IN',
    'Manguera Venturi (Entrada)',
    [
      vTapInPos.clone(),
      new THREE.Vector3(xVentIn + 0.01, upperY + 0.22, mainZ + 0.008),
      new THREE.Vector3(hgBoardX - hgBoardW * 0.58, hgBottomY - 0.01, hgTubeZ + 0.012),
      new THREE.Vector3(hgBoardX - hgBoardW * 0.58, hgBoardY + 0.04, hgTubeZ + 0.008),
      new THREE.Vector3(leftLegX - 0.072, hgFittingY - 0.006, hgTubeZ + 0.004),
      new THREE.Vector3(leftLegX - 0.032, hgFittingY + 0.012, hgTubeZ + 0.002),
      new THREE.Vector3(leftLegX, hgFittingY + 0.010, hgTubeZ),
    ],
    72,
    16,
  );

  addHose(
    'V_THROAT',
    'Manguera Venturi (Garganta)',
    [
      vTapThroatPos.clone(),
      new THREE.Vector3(xVentThroat + 0.05, upperY + 0.24, mainZ + 0.008),
      new THREE.Vector3(hgBoardX + hgBoardW * 0.58, hgBottomY - 0.01, hgTubeZ + 0.012),
      new THREE.Vector3(hgBoardX + hgBoardW * 0.58, hgBoardY + 0.04, hgTubeZ + 0.008),
      new THREE.Vector3(rightLegX + 0.072, hgFittingY - 0.006, hgTubeZ + 0.004),
      new THREE.Vector3(rightLegX + 0.032, hgFittingY + 0.012, hgTubeZ + 0.002),
      new THREE.Vector3(rightLegX, hgFittingY + 0.010, hgTubeZ),
    ],
    72,
    16,
  );

  // =========================================================================
  // 10. 12 PIEZOMETERS (P1–P12): REAL UNMSM LAB MOUNTING
  //     - Exact longitudinal alignment over each pipe tap (zero lateral brass elbows)
  //     - Board bottom hovers ~2.8–3.7 cm above pipe crown; graduated tape starts 8.0 cm above board bottom
  //     - Vertical dark matte/slate-green tap nipple -> translucent soft-amber flexible vinyl hose
  //       climbing straight up front face (P1–P5) or via smooth S-curve around lower lip (P6–P12)
  //     - Lower lines (P6, P7–P12) offset frontally by minimal 5.0 cm (1.25 cm clear ahead of upper pipe)
  //     - Uniform scaleTopY = datum.scaleTopWorldYM & z0[i] calibration -> exact Q0 communicating vessels
  // =========================================================================
  type LineZone = 'upper' | 'loop_upper' | 'loop_lower' | 'lower';

  interface TapDef {
    idx: number;
    label: string;
    hoseId: HoseId;
    zone: LineZone;
    pipeAxis: 'x' | 'z';
    pipeCenter: THREE.Vector3;
    tapPos: THREE.Vector3;
    pipeRadius: number;
    boardX: number;
    boardZ: number;
    boardRotY: number;
    boardBottomWorldY: number;
    stencilOffset: THREE.Vector3;
    stencilRotY: number;
  }

  const botPadM = 0.080; // 8.0 cm clean white coupling zone at bottom of each board below graduated ticks
  const upperBoardBottomY = 1.380; // 2.85 cm clear above upper 2" pipe crown (1.3515 m)
  const lower2BoardBottomY = 0.748; // 3.65 cm clear above lower 2" pipe crown (0.7115 m)
  const lower15BoardBottomY = 0.737; // 3.72 cm clear above lower 1½" pipe crown (0.6998 m)
  const perpUpperBoardX = xLoopX + 0.014; // 1.814 m -> front glass/hose sits plumb at x = 1.800 (zero offset)
  const perpLowerBoardX = xLoopX - 0.050; // 1.750 m -> minimal 5.0 cm frontal offset (1.25 cm clear ahead of upper perp pipe)

  const tapDefs: TapDef[] = [
    // Upper wall line (sup-pared, +X): ONLY P1, P2, P3, P4 — plumb directly over upper pipe
    { idx: 0, label: 'P1', hoseId: 'P1', zone: 'upper', pipeAxis: 'x', pipeCenter: new THREE.Vector3(xP1, upperY, mainZ), tapPos: new THREE.Vector3(xP1, upperY + r2Inch, mainZ), pipeRadius: r2Inch, boardX: xP1, boardZ: upperBoardZ, boardRotY: 0, boardBottomWorldY: upperBoardBottomY, stencilOffset: new THREE.Vector3(0.068, -r2Inch * 0.08, r2Inch + 0.0018), stencilRotY: 0 },
    { idx: 1, label: 'P2', hoseId: 'P2', zone: 'upper', pipeAxis: 'x', pipeCenter: new THREE.Vector3(xP2, upperY, mainZ), tapPos: new THREE.Vector3(xP2, upperY + r2Inch, mainZ), pipeRadius: r2Inch, boardX: xP2, boardZ: upperBoardZ, boardRotY: 0, boardBottomWorldY: upperBoardBottomY, stencilOffset: new THREE.Vector3(0.068, -r2Inch * 0.08, r2Inch + 0.0018), stencilRotY: 0 },
    { idx: 2, label: 'P3', hoseId: 'P3', zone: 'upper', pipeAxis: 'x', pipeCenter: new THREE.Vector3(xP3, upperY, mainZ), tapPos: new THREE.Vector3(xP3, upperY + r2Inch, mainZ), pipeRadius: r2Inch, boardX: xP3, boardZ: upperBoardZ, boardRotY: 0, boardBottomWorldY: upperBoardBottomY, stencilOffset: new THREE.Vector3(0.068, -r2Inch * 0.08, r2Inch + 0.0018), stencilRotY: 0 },
    { idx: 3, label: 'P4', hoseId: 'P4', zone: 'upper', pipeAxis: 'x', pipeCenter: new THREE.Vector3(xP4, upperY, mainZ), tapPos: new THREE.Vector3(xP4, upperY + r2Inch, mainZ), pipeRadius: r2Inch, boardX: xP4, boardZ: upperBoardZ, boardRotY: 0, boardBottomWorldY: upperBoardBottomY, stencilOffset: new THREE.Vector3(0.068, -r2Inch * 0.08, r2Inch + 0.0018), stencilRotY: 0 },
    // Upper perpendicular wing (sup-perp, +Z): ONLY P5 — plumb directly over upper perpendicular pipe
    { idx: 4, label: 'P5', hoseId: 'P5', zone: 'loop_upper', pipeAxis: 'z', pipeCenter: new THREE.Vector3(xLoopX, upperY, zP5), tapPos: new THREE.Vector3(xLoopX, upperY + r2Inch, zP5), pipeRadius: r2Inch, boardX: perpUpperBoardX, boardZ: zP5, boardRotY: -Math.PI / 2, boardBottomWorldY: upperBoardBottomY, stencilOffset: new THREE.Vector3(-r2Inch - 0.0018, -r2Inch * 0.08, -0.068), stencilRotY: -Math.PI / 2 },
    // Lower perpendicular wing (inf-perp, -Z): ONLY P6 — aligned in Z, minimal 5.0 cm frontal offset (-X)
    { idx: 5, label: 'P6', hoseId: 'P6', zone: 'loop_lower', pipeAxis: 'z', pipeCenter: new THREE.Vector3(xLoopX, lowerY, zP6), tapPos: new THREE.Vector3(xLoopX, lowerY + r2Inch, zP6), pipeRadius: r2Inch, boardX: perpLowerBoardX, boardZ: zP6, boardRotY: -Math.PI / 2, boardBottomWorldY: lower2BoardBottomY, stencilOffset: new THREE.Vector3(-r2Inch - 0.0018, -r2Inch * 0.08, -0.072), stencilRotY: -Math.PI / 2 },
    // Lower wall return line (inf-pared, -X): P7–P12 — aligned in X, minimal 5.0 cm frontal offset (+Z)
    { idx: 6, label: 'P7', hoseId: 'P7', zone: 'lower', pipeAxis: 'x', pipeCenter: new THREE.Vector3(xP7, lowerY, mainZ), tapPos: new THREE.Vector3(xP7, lowerY + r2Inch, mainZ), pipeRadius: r2Inch, boardX: xP7, boardZ: lowerBoardZ, boardRotY: 0, boardBottomWorldY: lower2BoardBottomY, stencilOffset: new THREE.Vector3(0.074, -r2Inch * 0.08, r2Inch + 0.0018), stencilRotY: 0 },
    { idx: 7, label: 'P8', hoseId: 'P8', zone: 'lower', pipeAxis: 'x', pipeCenter: new THREE.Vector3(xP8, lowerY, mainZ), tapPos: new THREE.Vector3(xP8, lowerY + r2Inch, mainZ), pipeRadius: r2Inch, boardX: xP8, boardZ: lowerBoardZ, boardRotY: 0, boardBottomWorldY: lower2BoardBottomY, stencilOffset: new THREE.Vector3(0.074, -r2Inch * 0.08, r2Inch + 0.0018), stencilRotY: 0 },
    { idx: 8, label: 'P9', hoseId: 'P9', zone: 'lower', pipeAxis: 'x', pipeCenter: new THREE.Vector3(xP9, lowerY, mainZ), tapPos: new THREE.Vector3(xP9, lowerY + r15Inch, mainZ), pipeRadius: r15Inch, boardX: xP9, boardZ: lowerBoardZ, boardRotY: 0, boardBottomWorldY: lower15BoardBottomY, stencilOffset: new THREE.Vector3(0.074, -r15Inch * 0.08, r15Inch + 0.0018), stencilRotY: 0 },
    { idx: 9, label: 'P10', hoseId: 'P10', zone: 'lower', pipeAxis: 'x', pipeCenter: new THREE.Vector3(xP10, lowerY, mainZ), tapPos: new THREE.Vector3(xP10, lowerY + r15Inch, mainZ), pipeRadius: r15Inch, boardX: xP10, boardZ: lowerBoardZ, boardRotY: 0, boardBottomWorldY: lower15BoardBottomY, stencilOffset: new THREE.Vector3(0.074, -r15Inch * 0.08, r15Inch + 0.0018), stencilRotY: 0 },
    { idx: 10, label: 'P11', hoseId: 'P11', zone: 'lower', pipeAxis: 'x', pipeCenter: new THREE.Vector3(xP11, lowerY, mainZ), tapPos: new THREE.Vector3(xP11, lowerY + r2Inch, mainZ), pipeRadius: r2Inch, boardX: xP11, boardZ: lowerBoardZ, boardRotY: 0, boardBottomWorldY: lower2BoardBottomY, stencilOffset: new THREE.Vector3(0.074, -r2Inch * 0.08, r2Inch + 0.0018), stencilRotY: 0 },
    { idx: 11, label: 'P12', hoseId: 'P12', zone: 'lower', pipeAxis: 'x', pipeCenter: new THREE.Vector3(xP12, lowerY, mainZ), tapPos: new THREE.Vector3(xP12, lowerY + r2Inch, mainZ), pipeRadius: r2Inch, boardX: xP12, boardZ: lowerBoardZ, boardRotY: 0, boardBottomWorldY: lower2BoardBottomY, stencilOffset: new THREE.Vector3(0.074, -r2Inch * 0.08, r2Inch + 0.0018), stencilRotY: 0 },
  ];

  const piezoVisuals: PiezoVisual[] = [];
  const piezoGlassR = 0.0082;
  const piezoWaterR = piezoGlassR * 0.81; // Exact inner borosilicate wall (0.006642 m) — zero floating gap!
  const piezoMetersPerCm = 0.01; // Exact 1:1 physical scale
  const piezoCapH = 0.15 * piezoMetersPerCm; // Exact 0.15 cm capillary rise on P1–P12 scales
  const piezoMeniscusGeo = track(createConcaveMeniscusGeometry(piezoWaterR, piezoCapH, 64));
  const matPiezoMeniscus = track(createWaterMeniscusMaterial(piezoCapH, piezoWaterR));

  const scaleTopY = datum.scaleTopWorldYM;
  const topPadM = 0.068; // Uniform 6.8 cm physical top header strip across upper & lower boards
  const boardW = 0.092;
  const stencilGeo = track(new THREE.PlaneGeometry(0.072, 0.036));
  const washerGeo = track(new THREE.BoxGeometry(0.022, 0.022, 0.0026));
  const screwHeadGeo = track(new THREE.CylinderGeometry(0.0042, 0.0042, 0.0036, 10));
  screwHeadGeo.rotateX(Math.PI / 2);
  const nippleHexGeo = track(new THREE.CylinderGeometry(0.0112, 0.0118, 0.011, 6));

  for (const def of tapDefs) {
    const z0M = datum.z0OffsetsM[def.idx];
    const boardBottomWorldY = def.boardBottomWorldY;
    const scaleBottomY = boardBottomWorldY + botPadM;
    const usableH = scaleTopY - scaleBottomY;
    const minCm = (scaleBottomY - z0M) * 100;
    const maxCm = (scaleTopY - z0M) * 100;
    const boardH = usableH + topPadM + botPadM;

    const pGroup = new THREE.Group();
    pGroup.position.set(def.boardX, 0, def.boardZ);
    pGroup.rotation.y = def.boardRotY;
    rigGroup.add(pGroup);

    // Dark matte slate-green saddle clamp + strictly vertical threaded nipple emerging from pipe top-center
    addPipeSaddleClamp(def.pipeCenter, def.pipeRadius, def.pipeAxis);
    const isUpperLine = def.zone === 'upper' || def.zone === 'loop_upper';
    const nippleH = isUpperLine ? 0.042 : 0.030; // ~3–4.2 cm vertical matte metal nipple (clears board base on lower lines)
    const tapHexNut = new THREE.Mesh(nippleHexGeo, matTapNipple);
    tapHexNut.position.set(def.tapPos.x, def.tapPos.y + 0.007, def.tapPos.z);
    const tapNipple = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.0072, 0.0084, nippleH, 12)),
      matTapNipple,
    );
    tapNipple.position.set(def.tapPos.x, def.tapPos.y + nippleH * 0.5, def.tapPos.z);
    tapNipple.castShadow = true;
    rigGroup.add(tapHexNut, tapNipple);

    // Diegetic transparent white stencil painted directly onto dark pipe body beside tap (no protruding black plaque)
    const stencilTex = track(createPipeStencilTexture(def.label, maxAnisotropy));
    const stencilMat = track(
      new THREE.MeshStandardMaterial({
        map: stencilTex,
        transparent: true,
        alphaTest: 0.05,
        roughness: 0.72,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    const stencilMesh = new THREE.Mesh(stencilGeo, stencilMat);
    stencilMesh.position.set(
      def.pipeCenter.x + def.stencilOffset.x,
      def.pipeCenter.y + def.stencilOffset.y,
      def.pipeCenter.z + def.stencilOffset.z,
    );
    stencilMesh.rotation.y = def.stencilRotY;
    rigGroup.add(stencilMesh);

    // Physically anchored white graduated board (exact 1:1 physical cm scale starting 8 cm above board base + P1–P12 top header)
    const pTex = track(
      createPiezometerRulerTexture(
        minCm,
        maxCm,
        def.label,
        maxAnisotropy,
        maxTextureSize,
        topPadM / boardH,
        botPadM / boardH,
      ),
    );
    const pMat = track(new THREE.MeshStandardMaterial({ map: pTex, roughness: 0.52 }));
    const board = new THREE.Mesh(track(new THREE.BoxGeometry(boardW, boardH, 0.012)), pMat);
    board.position.y = boardBottomWorldY + boardH / 2;
    board.castShadow = true;
    pGroup.add(board);

    // Discreet square metallic mounting washer + machine screw on lower front face of white board (UNMSM lab detail)
    const mountY = boardBottomWorldY + 0.032;
    const washer = new THREE.Mesh(washerGeo, matMountWasher);
    washer.position.set(0.024, mountY, 0.0073);
    const screwHead = new THREE.Mesh(screwHeadGeo, matDarkBolt);
    screwHead.position.set(0.024, mountY, 0.0092);
    pGroup.add(washer, screwHead);

    // Structural mounting brackets tying every board cleanly to the L-frame rails (zero floating)
    if (def.zone === 'upper') {
      for (const by of [1.48, scaleTopY - 0.04]) {
        const armLen = Math.abs(def.boardZ - 0.006 - (rearPostZ + 0.018));
        const arm = new THREE.Mesh(track(new THREE.BoxGeometry(0.022, 0.022, Math.max(0.02, armLen))), matClampDark);
        arm.position.set(0, by, -0.006 - armLen / 2);
        pGroup.add(arm);
      }
    } else if (def.zone === 'lower') {
      // Rear-tie standoff arms to wall rear instrumentation rails (strictly above upper pipe)
      for (const by of [1.48, scaleTopY - 0.04]) {
        const armLen = Math.abs(def.boardZ - 0.006 - (rearPostZ + 0.018));
        const arm = new THREE.Mesh(track(new THREE.BoxGeometry(0.020, 0.020, armLen)), matClampDark);
        arm.position.set(0, by, -0.006 - armLen / 2);
        pGroup.add(arm);
      }
    } else if (def.zone === 'loop_upper') {
      // P5 mounts cleanly to perpendicular rear instrumentation rails (local -Z points in world +X)
      for (const by of [1.48, scaleTopY - 0.04]) {
        const armLen = Math.abs(perpRearX - 0.018 - (def.boardX + 0.006));
        const arm = new THREE.Mesh(track(new THREE.BoxGeometry(0.022, 0.022, Math.max(0.02, armLen))), matClampDark);
        arm.position.set(0, by, -0.006 - armLen / 2);
        pGroup.add(arm);
      }
    } else {
      // P6 ties back to perpendicular rear instrumentation rails (strictly above upper perpendicular pipe)
      for (const by of [1.48, scaleTopY - 0.04]) {
        const armLen = Math.abs(perpRearX - 0.018 - (def.boardX + 0.006));
        const arm = new THREE.Mesh(track(new THREE.BoxGeometry(0.020, 0.020, armLen)), matClampDark);
        arm.position.set(0, by, -0.006 - armLen / 2);
        pGroup.add(arm);
      }
    }

    // Double-walled vertical borosilicate reading tube mounted flush on front of board starting at scaleBottomY
    const glassInner = new THREE.Mesh(
      track(new THREE.CylinderGeometry(piezoWaterR * 1.006, piezoWaterR * 1.006, usableH + 0.02, 28, 1, true)),
      matBorosilicateInner,
    );
    glassInner.position.set(0, scaleBottomY + usableH / 2 + 0.006, 0.014);
    glassInner.renderOrder = 6;
    const glass = new THREE.Mesh(
      track(new THREE.CylinderGeometry(piezoGlassR, piezoGlassR, usableH + 0.02, 36, 1, true)),
      matBorosilicateOuter,
    );
    glass.position.set(0, scaleBottomY + usableH / 2 + 0.006, 0.014);
    glass.renderOrder = 7;
    pGroup.add(glassInner, glass);

    // Top tube retainer clip + lower hose-to-tube coupling collar cleanly inside the 8 cm white bottom zone
    const topClip = new THREE.Mesh(track(new THREE.CylinderGeometry(0.0105, 0.0105, 0.014, 12)), matClampDark);
    topClip.position.set(0, scaleTopY + 0.008, 0.014);
    const botCollar = new THREE.Mesh(track(new THREE.CylinderGeometry(0.0098, 0.0102, 0.016, 12)), matTapNipple);
    botCollar.position.set(0, scaleBottomY - 0.002, 0.014);
    pGroup.add(topClip, botCollar);

    // Open-ended Beer-Lambert translucent water column filling strictly to rInner + 3D concave optical meniscus
    const waterCol = new THREE.Mesh(
      track(new THREE.CylinderGeometry(piezoWaterR, piezoWaterR, 1.0, 36, 1, true)),
      matWaterOptical,
    );
    waterCol.position.set(0, scaleBottomY + 0.4, 0.014);
    waterCol.renderOrder = 3;
    pGroup.add(waterCol);

    const meniscusMesh = new THREE.Mesh(piezoMeniscusGeo, matPiezoMeniscus);
    meniscusMesh.position.set(0, datum.staticWaterWorldYM, 0.014);
    meniscusMesh.renderOrder = 4;
    pGroup.add(meniscusMesh);

    // Internal optical air bubbles clinging to inner borosilicate wall / rising whenever this piezometer has an air fault
    const tubeBubbles: THREE.Mesh[] = [];
    const tubeBubblePhases: number[] = [];
    const tubeBubbleAngles: number[] = [];
    const tubeBubbleScales: number[] = [];
    for (let b = 0; b < 6; b++) {
      const tb = new THREE.Mesh(tubeBubbleGeo, matBubble);
      tb.visible = false;
      tb.renderOrder = 5;
      pGroup.add(tb);
      tubeBubbles.push(tb);
      tubeBubblePhases.push(0.14 + (b / 6) * 0.78);
      tubeBubbleAngles.push((b * 2.15 + def.idx * 0.9) % (Math.PI * 2));
      tubeBubbleScales.push(0.58 + ((b * 29 + def.idx * 13) % 10) * 0.065);
    }

    // Collider for zero-parallax front close-up zoom: spans graduated scale + top header (leaves lower amber hose 100% clickable for purging!)
    const scaleColliderH = usableH + topPadM + 0.02;
    const pCollider = new THREE.Mesh(track(new THREE.BoxGeometry(0.108, scaleColliderH, 0.036)), matColliderHidden);
    pCollider.position.set(0, scaleBottomY + scaleColliderH / 2, 0.010);
    pGroup.add(pCollider);

    // Compute world-space normal & glass tube coordinates respecting boardRotY (0 for wall, -π/2 for perp wing)
    const normalX = Math.sin(def.boardRotY);
    const normalZ = Math.cos(def.boardRotY);
    const tubeWorldX = def.boardX + normalX * 0.014;
    const tubeWorldZ = def.boardZ + normalZ * 0.014;

    const pv: PiezoVisual = {
      index: def.idx,
      hoseId: def.hoseId,
      z0M,
      scaleBottomY,
      scaleTopY,
      waterCol,
      meniscusMesh,
      tubeBubbles,
      tubeBubblePhases,
      tubeBubbleAngles,
      tubeBubbleScales,
      worldX: tubeWorldX,
      worldZ: tubeWorldZ,
      currentWaterY: datum.staticWaterWorldYM,
    };
    piezoVisuals.push(pv);

    const piezoInteractId = `piezo_${def.idx}`;
    markInteractable(pGroup, piezoInteractId, 'piezo');

    interactables.push({
      id: piezoInteractId,
      kind: 'piezo',
      piezoIndex: def.idx,
      label: `Piezómetro ${def.label}`,
      actionHint: 'Clic para acercar y leer menisco',
      collider: pCollider,
      highlightMeshes: [board],
      zoomTarget: new THREE.Vector3(tubeWorldX, pv.currentWaterY, tubeWorldZ),
      zoomNormal: new THREE.Vector3(normalX, 0, normalZ),
      zoomDist: 0.22,
      zoomMinWorldY: scaleBottomY,
      zoomMaxWorldY: scaleTopY + 0.03,
      getDynamicZoomY: () => pv.currentWaterY,
    });

    // Continuous translucent soft-amber flexible vinyl hose:
    // - Upper lines (P1–P5): plumb straight vertically off vertical nipple along front face of white board
    // - Lower lines (P6–P12): gentle perpendicular S-curve clearing bottom edge of board cleanly, then vertical up front face
    const hoseEndY = scaleBottomY + 0.004;
    let hosePts: THREE.Vector3[];

    if (isUpperLine) {
      const y0 = def.tapPos.y + nippleH - 0.006;
      const y1 = y0 + (hoseEndY - y0) * 0.34;
      const y2 = y0 + (hoseEndY - y0) * 0.68;
      hosePts = [
        new THREE.Vector3(tubeWorldX, y0, tubeWorldZ),
        new THREE.Vector3(tubeWorldX, y1, tubeWorldZ),
        new THREE.Vector3(tubeWorldX, y2, tubeWorldZ),
        new THREE.Vector3(tubeWorldX, hoseEndY, tubeWorldZ),
      ];
    } else if (def.zone === 'lower') {
      // Constant longitudinal X = def.tapPos.x; gentle forward S-curve in (Y, Z) strictly under boardBottomWorldY
      const yNippleTop = def.tapPos.y + nippleH - 0.004;
      hosePts = [
        new THREE.Vector3(def.tapPos.x, yNippleTop - 0.004, mainZ),
        new THREE.Vector3(def.tapPos.x, yNippleTop + 0.004, mainZ + 0.012),
        new THREE.Vector3(def.tapPos.x, boardBottomWorldY - 0.010, mainZ + 0.048),
        new THREE.Vector3(def.tapPos.x, boardBottomWorldY + 0.016, tubeWorldZ),
        new THREE.Vector3(def.tapPos.x, hoseEndY, tubeWorldZ),
      ];
    } else {
      // P6 (loop_lower): constant longitudinal Z = def.tapPos.z; gentle inward S-curve in (Y, X) strictly under boardBottomWorldY
      const yNippleTop = def.tapPos.y + nippleH - 0.004;
      hosePts = [
        new THREE.Vector3(xLoopX, yNippleTop - 0.004, def.tapPos.z),
        new THREE.Vector3(xLoopX - 0.012, yNippleTop + 0.004, def.tapPos.z),
        new THREE.Vector3(xLoopX - 0.048, boardBottomWorldY - 0.010, def.tapPos.z),
        new THREE.Vector3(tubeWorldX, boardBottomWorldY + 0.016, def.tapPos.z),
        new THREE.Vector3(tubeWorldX, hoseEndY, def.tapPos.z),
      ];
    }
    addHose(def.hoseId, `Manguera ${def.label}`, hosePts, 32, 14, matPiezoHose, 0.0068);
  }

  // =========================================================================
  // 11. L-SHAPED COLLISION BOXES FOR FIRST-PERSON WALKING AROUND ENTIRE BENCH
  // =========================================================================
  // Wall-mounted main bench & tanks
  colliderBoxes.push(new THREE.Box3(new THREE.Vector3(-2.98, 0, -2.15), new THREE.Vector3(2.05, 3.0, -1.28)));
  // Right-hand perpendicular wing (+Z up to vertical drop E'→F)
  colliderBoxes.push(new THREE.Box3(new THREE.Vector3(1.52, 0, -1.60), new THREE.Vector3(2.08, 3.0, 0.34)));

  // =========================================================================
  // 12. REAL-TIME VISUAL UPDATE FUNCTION (ZERO GC IN LOOP)
  // =========================================================================
  let visualDischargeAngle = 0;
  let visualFeedAngle = 0;
  let visualDrainAngle = 0;
  let visualDischargeRise = 0;
  let visualFeedRise = 0;
  const tmpPt = new THREE.Vector3();
  const tmpTan = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);

  const updateFromSnapshot = (snap: HydraulicSnapshot, dt: number, elapsedSec: number) => {
    // 1. Rotate valves & lift rising stems smoothly with physical weight
    const targetDischAngle = snap.dischargeValve * Math.PI * 6;
    visualDischargeAngle = THREE.MathUtils.damp(visualDischargeAngle, targetDischAngle, 12, dt);
    visualDischargeRise = THREE.MathUtils.damp(visualDischargeRise, snap.dischargeValve * 0.032, 12, dt);
    dischargeValveBuilt.wheelGroup.rotation.y = visualDischargeAngle;
    dischargeValveBuilt.wheelGroup.position.y = 0.185 + visualDischargeRise;
    dischargeValveBuilt.stemMesh.position.y = 0.14 + visualDischargeRise;

    const targetFeedAngle = snap.feedValve * Math.PI * 6;
    visualFeedAngle = THREE.MathUtils.damp(visualFeedAngle, targetFeedAngle, 12, dt);
    visualFeedRise = THREE.MathUtils.damp(visualFeedRise, snap.feedValve * 0.032, 12, dt);
    feedValveBuilt.wheelGroup.rotation.y = visualFeedAngle;
    feedValveBuilt.wheelGroup.position.y = 0.185 + visualFeedRise;
    feedValveBuilt.stemMesh.position.y = 0.14 + visualFeedRise;

    const targetDrainAngle = snap.drainValveOpen ? 0 : Math.PI / 2;
    visualDrainAngle = THREE.MathUtils.damp(visualDrainAngle, targetDrainAngle, 14, dt);
    drainLeverGroup.rotation.y = visualDrainAngle;

    // Shared optical shader uniforms & flow-coupled micro-oscillation (strictly 0 when Q = 0!)
    opticalUniforms.uTime.value = elapsedSec;
    const flowActive = snap.flowRateFilteredM3s > 1e-6;
    const flowNorm = flowActive ? THREE.MathUtils.clamp(snap.flowRateFilteredM3s / 0.0012, 0, 1) : 0;
    opticalUniforms.uFlowIntensity.value = flowNorm;

    const calcFlowOscM = (phaseSeed: number, maxAmpCm: number, metersPerCm: number): number => {
      if (!flowActive) return 0;
      const wave =
        0.65 * Math.sin(elapsedSec * 4.3 + phaseSeed) +
        0.35 * Math.sin(elapsedSec * 7.1 + phaseSeed * 1.9);
      return wave * maxAmpCm * metersPerCm * flowNorm;
    };

    // 2. Elevated tank water level & sight-glass (internal bottom = FEED_TANK_FLOOR_WORLD_Y_M = 1.32 m)
    const elevH = Math.max(0.03, Math.min(1.18, snap.feedTankLevelM));
    feedTankWaterMesh.scale.y = elevH;
    feedTankWaterMesh.position.y = FEED_TANK_FLOOR_WORLD_Y_M + elevH / 2;

    const elevFrac = THREE.MathUtils.clamp((elevH * 100 - elevRulerMinCm) / (elevRulerMaxCm - elevRulerMinCm), 0.005, 0.995);
    const elevOscM = calcFlowOscM(0.4, 0.015, elevMetersPerCm);
    const elevSightH = THREE.MathUtils.clamp(elevFrac * elevRulerUsableH + elevOscM, 0.005, elevRulerUsableH - 0.004);
    elevSightWater.scale.y = elevSightH;
    elevSightWater.position.y = FEED_TANK_FLOOR_WORLD_Y_M + elevSightH / 2;
    currentElevMeniscusY = FEED_TANK_FLOOR_WORLD_Y_M + elevSightH;
    elevMeniscusMesh.position.y = currentElevMeniscusY;

    if (snap.feedValve > 0.015) {
      const nozzleY = feedTankBaseY + FEED_TANK_HEIGHT_M + 0.02;
      const surfaceY = FEED_TANK_FLOOR_WORLD_Y_M + elevH;
      const streamH = Math.max(0.05, nozzleY - surfaceY);
      const rScale = 0.45 + 0.75 * Math.sqrt(snap.feedValve);
      feedStreamMesh.visible = true;
      feedStreamMesh.scale.set(rScale, streamH / 0.5, rScale);
      feedStreamMesh.position.set(feedTankX - 0.02, surfaceY + streamH / 2, mainZ + 0.06);
    } else {
      feedStreamMesh.visible = false;
    }

    // 3. Cubic discharge gauging tank water, coupled meniscus, wet film & pouring stream
    const dischH = Math.max(0.001, Math.min(tankH - 0.03, snap.dischargeTankLevelM));
    dischWaterMesh.visible = snap.dischargeTankLevelM > 0.002;
    dischWaterMesh.scale.y = dischH;
    dischWaterMesh.position.y = 0.052 + dischH / 2;

    const dischVisible = snap.dischargeTankLevelM > 0.002;
    const dischOscM = dischVisible ? calcFlowOscM(1.7, 0.024, dischMetersPerCm) : 0;
    const dischSightH = THREE.MathUtils.clamp(snap.dischargeTankLevelM + dischOscM, 0.001, dischUsableH);
    dischSightWater.visible = dischVisible;
    dischSightWater.scale.y = dischSightH;
    dischSightWater.position.y = 0.055 + dischSightH / 2;
    dischSightMeniscus.visible = dischVisible;
    dischSightMeniscus.position.y = 0.055 + dischSightH;
    dischWetFilm.visible = dischVisible && dischSightH < dischUsableH - 0.02;
    dischWetFilm.position.y = 0.055 + dischSightH + dischCapH + dischWetFilmH * 0.5;

    if (snap.flowRateFilteredM3s > 0.000015) {
      const spoutTipY = lowerY - 0.14;
      const waterTopY = 0.052 + dischH;
      const jetLen = Math.max(0.03, spoutTipY - waterTopY);
      const qFrac = Math.min(1, snap.flowRateFilteredM3s / 0.0013);
      const wobble = 1 + 0.05 * Math.sin(elapsedSec * 28);
      const rad = (0.4 + 0.85 * Math.sqrt(qFrac)) * wobble;
      dischargeStreamMesh.visible = true;
      dischargeStreamMesh.scale.set(rad, jetLen, rad);
      dischargeStreamMesh.position.set(spoutEndX, waterTopY + jetLen / 2, mainZ);
    } else {
      dischargeStreamMesh.visible = false;
    }

    // 4. Venturi Mercury U-tube columns (dome apex === h_phys; straight Hg column up to h_phys - hgDomeH;
    //    clear water above Hg starts at h_phys - hgDomeH so opaque Hg depth buffer clips with ZERO gap)
    const deltaCm = snap.deltaHHgDisplayedM * 100;
    const hgOscM = calcFlowOscM(2.9, 0.018, hgMetersPerCm);
    const leftCm = THREE.MathUtils.clamp(15.0 - deltaCm * 0.5, 0.4, 29.6);
    const rightCm = THREE.MathUtils.clamp(15.0 + deltaCm * 0.5, 0.4, 29.6);

    const leftH = THREE.MathUtils.clamp((leftCm / 30) * hgUsableH - hgOscM, hgDomeH + 0.002, hgUsableH - 0.004);
    const rightH = THREE.MathUtils.clamp((rightCm / 30) * hgUsableH + hgOscM, hgDomeH + 0.002, hgUsableH - 0.004);

    const colLeftH = Math.max(0.002, leftH - hgDomeH);
    hgColL.scale.y = colLeftH;
    hgColL.position.y = hgBottomY + colLeftH / 2;
    hgMeniscusL.position.y = hgBottomY + leftH;

    const colRightH = Math.max(0.002, rightH - hgDomeH);
    hgColR.scale.y = colRightH;
    hgColR.position.y = hgBottomY + colRightH / 2;
    hgMeniscusR.position.y = hgBottomY + rightH;

    const clearTopY = hgFittingY - 0.002;
    const waterBaseL = hgBottomY + leftH - hgDomeH;
    const topL = Math.max(0.004, clearTopY - waterBaseL);
    hgWaterTopL.scale.y = topL;
    hgWaterTopL.position.y = waterBaseL + topL / 2;

    const waterBaseR = hgBottomY + rightH - hgDomeH;
    const topR = Math.max(0.004, clearTopY - waterBaseR);
    hgWaterTopR.scale.y = topR;
    hgWaterTopR.position.y = waterBaseR + topR / 2;

    // Internal optical bubbles in Venturi water legs whenever V_IN / V_THROAT has active unpurged air
    const updateVenturiLegBubbles = (
      hoseId: HoseId,
      legX: number,
      minY: number,
      maxY: number,
      meshes: THREE.Mesh[],
    ) => {
      const fault = snap.bubbleFaults.find((f) => f.hoseId === hoseId);
      const hasAir = fault && fault.severity > 0.02 && maxY - minY > 0.015;
      const count = hasAir ? Math.max(2, Math.ceil(meshes.length * fault.severity)) : 0;
      const wallR = hgFluidR * 0.66;
      for (let b = 0; b < meshes.length; b++) {
        const bm = meshes[b];
        if (!hasAir || b >= count) {
          bm.visible = false;
          continue;
        }
        bm.visible = true;
        const speed = 0.045 + 0.03 * (b % 3) + flowNorm * 0.06;
        const frac = ((b * 0.17 + elapsedSec * speed) % 0.88) + 0.06;
        const ang = b * 1.9 + elapsedSec * (b % 2 === 0 ? 0.35 : -0.25);
        bm.position.set(
          legX + Math.cos(ang) * wallR,
          minY + frac * (maxY - minY),
          hgTubeZ + Math.sin(ang) * wallR * 0.85,
        );
        const s = (0.55 + (b % 3) * 0.22) * (0.75 + 0.35 * fault.severity);
        bm.scale.set(s, s * 1.12, s);
      }
    };
    updateVenturiLegBubbles('V_IN', leftLegX, hgBottomY + leftH + 0.005, clearTopY - 0.006, hgBubblesL);
    updateVenturiLegBubbles('V_THROAT', rightLegX, hgBottomY + rightH + 0.005, clearTopY - 0.006, hgBubblesR);

    // 5. All 12 Piezometers (P1–P12) via explicit physical elevation Y_i = z0[i] + readingM[i]
    //    Coupled cylinder + concave meniscus displacement (strictly 0 oscillation when Q = 0)
    //    + internal tube air bubbles whenever a piezometer has an active unpurged air fault.
    for (let i = 0; i < 12; i++) {
      const pv = piezoVisuals[i];
      const readingM = snap.piezosDisplayedM[i];
      const piezoOscM = calcFlowOscM(3.5 + i * 1.37, 0.022, piezoMetersPerCm);
      const worldWaterY = THREE.MathUtils.clamp(
        pv.z0M + readingM + piezoOscM,
        pv.scaleBottomY + 0.006,
        pv.scaleTopY - 0.006,
      );
      const colH = Math.max(0.004, worldWaterY - pv.scaleBottomY);
      pv.waterCol.scale.y = colH;
      pv.waterCol.position.y = pv.scaleBottomY + colH / 2;
      pv.currentWaterY = worldWaterY;
      pv.meniscusMesh.position.y = worldWaterY;

      const fault = snap.bubbleFaults.find((f) => f.hoseId === pv.hoseId);
      const hasAir = fault && fault.severity > 0.02 && colH > 0.03;
      const visCount = hasAir ? Math.max(2, Math.ceil(pv.tubeBubbles.length * fault.severity)) : 0;
      const wallR = piezoWaterR * 0.64;
      for (let b = 0; b < pv.tubeBubbles.length; b++) {
        const bm = pv.tubeBubbles[b];
        if (!hasAir || b >= visCount) {
          bm.visible = false;
          continue;
        }
        bm.visible = true;
        // Half cling gently to inner glass wall near the meniscus; half slowly rise through the water column
        const isRising = b % 2 === 1;
        const frac = isRising
          ? ((pv.tubeBubblePhases[b] + elapsedSec * (0.04 + flowNorm * 0.07)) % 0.90) + 0.05
          : THREE.MathUtils.clamp(
              0.72 + (b * 0.06) + Math.sin(elapsedSec * 1.4 + b) * 0.015,
              0.12,
              0.96,
            );
        const ang = pv.tubeBubbleAngles[b] + (isRising ? elapsedSec * 0.4 : 0);
        bm.position.set(
          Math.cos(ang) * wallR,
          pv.scaleBottomY + frac * (colH - 0.004),
          0.014 + Math.sin(ang) * wallR * 0.85,
        );
        const s = pv.tubeBubbleScales[b] * (0.75 + 0.35 * fault.severity);
        bm.scale.set(s, s * 1.12, s);
      }
    }

    // 6. Localized Air Bubbles & Purging Surge inside faulty hoses
    const qNormBubble = Math.min(1, snap.flowRateFilteredM3s / 0.0012);

    for (const hv of hoseVisuals) {
      const fault = snap.bubbleFaults.find((f) => f.hoseId === hv.hoseId);
      const active = fault && fault.severity > 0.02;

      if (hv.shakeTimer > 0) {
        hv.shakeTimer = Math.max(0, hv.shakeTimer - dt);
        hv.tubeMesh.position.x = Math.sin(elapsedSec * 62) * 0.007 * (hv.shakeTimer / 0.28);
      } else {
        hv.tubeMesh.position.x = 0;
      }

      if (hv.purgeSurgeTimer > 0) {
        hv.purgeSurgeTimer = Math.max(0, hv.purgeSurgeTimer - dt);
      }

      if (hv.ventBurstTimer > 0) {
        hv.ventBurstTimer = Math.max(0, hv.ventBurstTimer - dt);
        const burstProg = 1 - hv.ventBurstTimer / 0.65;
        for (let b = 0; b < hv.bubbles.length; b++) {
          const bm = hv.bubbles[b];
          const u = 0.62 + (b / hv.bubbles.length) * 0.24 + burstProg * 0.42;
          if (u >= 0.99 || hv.ventBurstTimer <= 0.01) {
            bm.visible = false;
          } else {
            bm.visible = true;
            hv.curve.getPoint(u, tmpPt);
            bm.position.copy(tmpPt);
            const fade = Math.max(0.15, (1 - burstProg) * 0.72);
            bm.scale.set(fade, fade * 1.35, fade);
          }
        }
        continue;
      }

      if (!active) {
        for (const bm of hv.bubbles) bm.visible = false;
        continue;
      }

      const visibleCount = Math.max(2, Math.ceil(hv.bubbles.length * fault.severity));
      const surgeBoost = hv.purgeSurgeTimer > 0 ? Math.sin((hv.purgeSurgeTimer / 0.45) * Math.PI) * 0.14 : 0;

      for (let b = 0; b < hv.bubbles.length; b++) {
        const bm = hv.bubbles[b];
        if (b >= visibleCount) {
          bm.visible = false;
          continue;
        }
        bm.visible = true;
        const baseU = hv.bubblePhases[b];
        const rise = fault.purgeProgress * 0.56 + surgeBoost;
        const bobAmp = 0.015 + 0.022 * qNormBubble;
        const bob = bobAmp * Math.sin(elapsedSec * (3.6 + b * 0.8 + qNormBubble * 4.0) + b * 1.7);
        const u = THREE.MathUtils.clamp(baseU + rise + bob, 0.06, 0.97);
        hv.curve.getPoint(u, tmpPt);
        hv.curve.getTangent(u, tmpTan);
        bm.position.copy(tmpPt);
        bm.quaternion.setFromUnitVectors(yAxis, tmpTan.normalize());

        const s = hv.bubbleScales[b] * (0.78 + 0.35 * fault.severity);
        bm.scale.set(s * 0.88, s * 1.48, s * 0.88);
      }
    }
  };

  const triggerHoseShake = (hoseId: HoseId, moved = false, cleared = false) => {
    const hv = hoseVisuals.find((h) => h.hoseId === hoseId);
    if (hv) {
      hv.shakeTimer = 0.28;
      if (moved) {
        hv.purgeSurgeTimer = 0.45;
      }
      if (cleared) {
        hv.ventBurstTimer = 0.65;
      }
    }
  };

  const getNearestFaultDistance = (camPos: THREE.Vector3, snap: HydraulicSnapshot): number => {
    let minD = 999;
    for (const fault of snap.bubbleFaults) {
      if (fault.severity <= 0.02) continue;
      const hv = hoseVisuals.find((h) => h.hoseId === fault.hoseId);
      if (hv) {
        const d = camPos.distanceTo(hv.worldCenter);
        if (d < minD) minD = d;
      }
    }
    return minD;
  };

  const dispose = () => {
    for (const d of disposables) {
      d.dispose();
    }
  };

  return {
    interactables,
    colliderBoxes,
    updateFromSnapshot,
    triggerHoseShake,
    getNearestFaultDistance,
    dischargeTankWorldPos: new THREE.Vector3(dischTankX, 0.4, dischTankZ),
    dispose,
  };
}
