import * as THREE from 'three';
import { computePiezoDatumMapping, FEED_TANK_FLOOR_WORLD_Y_M, HoseId, SimConfig } from '../sim/config';
import { HydraulicSnapshot } from '../sim/engine';
import { createThermometerScaleTexture } from './textures';
import { bindValvePose } from './benchValves';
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
} from './liquidMaterials';
import hosePaths from './hosePaths.json';

import { EQUIPMENT_VISUAL_SCALE, type LabLightingMode } from './labLighting';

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
  valvePreview?: THREE.Object3D;
  focusMeshes?: THREE.Mesh[];
  piezoIndex?: number;
  hoseId?: HoseId;
  /** World-space position & normal for zero-parallax front instrument zoom */
  zoomTarget?: THREE.Vector3;
  zoomNormal?: THREE.Vector3;
  zoomDist?: number;
  zoomMinDist?: number;
  zoomMaxDist?: number;
  zoomFullDist?: number;
  /** Minimum physical field of the loupe at its widest setting. */
  loupeMinSpanM?: number;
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
  currentWaterY: number;
}

interface HoseVisual {
  hoseId: HoseId;
  curve: THREE.CatmullRomCurve3;
  tubeMesh: THREE.Object3D;
  bubbles: THREE.Mesh[];
  bubblePhases: number[];
  bubbleScales: number[];
  worldCenter: THREE.Vector3;
  restX: number;
  shakeTimer: number;
  purgeSurgeTimer: number;
  ventBurstTimer: number;
}

export interface RigBuildResult {
  room: THREE.Group;
  interactables: InteractableHandle[];
  colliderBoxes: THREE.Box3[];
  /** Returns true when a shadow-casting valve changed its pose. */
  updateFromSnapshot: (snap: HydraulicSnapshot, dt: number, elapsedSec: number) => boolean;
  triggerHoseShake: (hoseId: HoseId, moved?: boolean, cleared?: boolean) => void;
  getNearestFaultDistance: (camPos: THREE.Vector3, snap: HydraulicSnapshot) => number;
  dischargeTankWorldPos: THREE.Vector3;
  dispose: () => void;
}

function meshesIn(node: THREE.Object3D): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  node.traverse((object) => {
    if (object instanceof THREE.Mesh) meshes.push(object);
  });
  return meshes;
}

export function disposeBench(model: THREE.Object3D): void {
  const resources = new Set<{ dispose: () => void }>();
  const bitmaps = new Set<ImageBitmap>();
  for (const mesh of meshesIn(model)) {
    resources.add(mesh.geometry);
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      resources.add(material);
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) {
          resources.add(value);
          if (typeof ImageBitmap !== 'undefined' && value.image instanceof ImageBitmap) bitmaps.add(value.image);
        }
      }
    }
  }
  model.removeFromParent();
  for (const resource of resources) resource.dispose();
  for (const bitmap of bitmaps) bitmap.close();
}

export function buildLabAndRig(
  scene: THREE.Scene,
  model: THREE.Group,
  room: THREE.Group,
  config: SimConfig,
  maxAnisotropy: number,
  lightingMode: LabLightingMode,
): RigBuildResult {
  const initialSceneChildren = new Set(scene.children);
  const disposables: Array<{ dispose: () => void }> = [];
  const interactables: InteractableHandle[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };
  const requireNode = (name: string) => {
    const node = model.getObjectByName(name);
    if (!node) throw new Error(`Falta el nodo ${name} en el banco de Blender.`);
    return node;
  };
  const sharedHighlightMaterials = new Set<THREE.Material>();
  const isolateHighlights = (node: THREE.Object3D) => {
    const meshes = meshesIn(node);
    for (const mesh of meshes) {
      const clone = (material: THREE.Material) => {
        sharedHighlightMaterials.add(material);
        return material.clone();
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(clone) : clone(mesh.material);
    }
    return meshes;
  };

  // Validate the contract before building GPU resources for instruments and the room.
  const hoses = Object.entries(hosePaths).map(([name, points]) => ({
    node: requireNode(name),
    points,
    id: (name.startsWith('HOSE_VENTURI_') ? name.replace('HOSE_VENTURI_', 'V_') : `P${Number(name.slice(-2))}`) as HoseId,
  }));
  const piezos = Array.from({ length: 12 }, (_, i) => {
    const station = `P${String(i + 1).padStart(2, '0')}`;
    return {
      anchor: requireNode(`PIEZO_${station}`),
      parts: requireNode(`PIEZO_${station}_PARTS`),
      hose: requireNode(`HOSE_${station}`),
    };
  });
  const elevAnchor = requireNode('ELEV_TANK_GAUGE');
  const aforoAnchor = requireNode('AFORO_TANK_GAUGE');
  const thermAnchor = requireNode('THERMOMETER_ANCHOR');
  const hgAnchor = requireNode('VENTURI_HG_BOARD');
  const valves = [
    { key: 'FEED', kind: 'feed_valve', label: 'Válvula de alimentación' },
    { key: 'DISCHARGE', kind: 'discharge_valve', label: 'Válvula de descarga' },
    { key: 'GATE_P1P2', kind: 'gate_valve', label: 'Válvula de compuerta A' },
    { key: 'DRAIN', kind: 'drain_valve', label: 'Llave de drenaje (tanque de aforo)' },
  ] as const;
  const valveControls = valves.map(({ key, kind, label }) => {
    const body = requireNode(`VALVE_${key}`);
    const { wheel, setOpening } = bindValvePose(body);
    const { fixedOpen } = body.userData;
    const preview = body.clone(true);
    body.getWorldPosition(preview.position);
    body.getWorldQuaternion(preview.quaternion);
    let lastOpening: number | undefined;
    interactables.push({
      id: kind,
      kind,
      label,
      actionHint: fixedOpen ? 'Clic para inspeccionar · Compuerta fija abierta'
        : 'Clic para detalle · Arrastra o rueda para maniobrar',
      collider: body,
      highlightMeshes: isolateHighlights(wheel),
      valvePreview: preview,
    });
    body.userData.interactable = true;
    body.userData.interactableId = kind;
    return (opening: number, dt: number) => {
      const target = fixedOpen ? 1 : opening;
      if (lastOpening === target) return false;
      lastOpening = THREE.MathUtils.damp(lastOpening ?? target, target, 12, dt);
      if (Math.abs(lastOpening - target) < 0.0001) lastOpening = target;
      setOpening(lastOpening);
      return true;
    };
  });

  scene.add(model);
  model.updateMatrixWorld(true);
  const addInstrument = (item: InteractableHandle) => {
    item.collider.userData.interactable = true;
    item.collider.userData.interactableId = item.id;
    interactables.push(item);
  };

  room.scale.setScalar(EQUIPMENT_VISUAL_SCALE);
  scene.add(room);

  const opticalUniforms = createOpticalUniformBank();
  const glassMats = createBorosilicateGlassMaterials(opticalUniforms);
  const matBorosilicateOuter = track(glassMats.outer);
  const matBorosilicateInner = track(glassMats.inner);
  const matWaterOptical = track(createWaterColumnMaterial(opticalUniforms));
  const matClearWaterHg = track(createClearWaterOverHgMaterial());
  const matBubble = track(createOpticalBubbleMaterial());
  const matTankWater = track(new THREE.MeshPhysicalMaterial({
    color: 0x2077c6, roughness: 0.14, transparent: true, opacity: 0.78,
  }));
  if (lightingMode === 'tarde') {
    matTankWater.emissive.copy(matTankWater.color).multiplyScalar(.23);
    matWaterOptical.uniforms.uCenterColor.value.setHex(0x70cbff);
    matWaterOptical.uniforms.uMidColor.value.setHex(0x237ec5);
    matWaterOptical.uniforms.uContactGlint.value.setHex(0xc0eaff);
  }
  const matCollider = track(new THREE.MeshBasicMaterial({ visible: false }));
  const collider = (parent: THREE.Object3D, size: [number, number, number], pos: [number, number, number]) => {
    const mesh = new THREE.Mesh(track(new THREE.BoxGeometry(...size)), matCollider);
    mesh.position.set(...pos);
    parent.add(mesh);
    return mesh;
  };

  // The baked boards remain visible under these transparent graduations.
  const ruler = (
    parent: THREE.Object3D, width: number, bottom: number, top: number, zero: number, stepCm: number,
    x: number, z: number, title: string, markCm?: number,
  ) => {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = Math.min(4096, Math.ceil((top - bottom) * 2500));
    const ctx = canvas.getContext('2d')!;
    const yPx = (y: number) => (top - y) / (top - bottom) * canvas.height;
    ctx.fillStyle = '#17252b';
    ctx.font = 'bold 24px sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, 7, 14, 116);
    ctx.font = '22px sans-serif';
    const min = Math.ceil((bottom - zero) * 100 / stepCm) * stepCm;
    for (let cm = min; zero + cm / 100 <= top; cm += stepCm) {
      const y = yPx(zero + cm / 100);
      if (y < 34 || y > canvas.height - 10) continue;
      const major = cm % (stepCm * 5) === 0;
      ctx.fillRect(6, y, major ? 36 : 19, major ? 3 : 2);
      if (major) ctx.fillText(String(cm), 49, y);
    }
    if (markCm !== undefined) {
      ctx.fillStyle = '#ac2525';
      ctx.fillRect(2, yPx(zero + markCm / 100), 122, 4);
    }
    const map = track(new THREE.CanvasTexture(canvas));
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = maxAnisotropy;
    const material = track(new THREE.MeshStandardMaterial({ map, transparent: true, alphaTest: 0.4, roughness: 0.8 }));
    const mesh = new THREE.Mesh(track(new THREE.PlaneGeometry(width, top - bottom)), material);
    mesh.position.set(x, (bottom + top) / 2, z);
    parent.add(mesh);
    return mesh;
  };

  const tube = (parent: THREE.Object3D, radius: number, height: number, y: number, material: THREE.Material, order: number) => {
    const mesh = new THREE.Mesh(track(new THREE.CylinderGeometry(radius, radius, height, 32, 1, true)), material);
    mesh.position.y = y;
    mesh.renderOrder = order;
    parent.add(mesh);
    return mesh;
  };
  const addSightGlass = (anchor: THREE.Object3D, radius: number, lo: number, hi: number) => {
    const inner = radius * 0.81;
    const middle = (lo + hi) / 2;
    tube(anchor, radius, hi - lo, middle, matBorosilicateOuter, 7);
    tube(anchor, inner * 1.006, hi - lo, middle, matBorosilicateInner, 6);
    const water = tube(anchor, inner, 1, lo, matWaterOptical, 3);
    const cap = 0.0015;
    const meniscusMaterial = track(createWaterMeniscusMaterial(cap, inner));
    if (lightingMode === 'tarde') {
      meniscusMaterial.uniforms.uBodyWater.value.setHex(0x399ee0);
    }
    const meniscus = new THREE.Mesh(
      track(createConcaveMeniscusGeometry(inner, cap, 48)),
      meniscusMaterial,
    );
    meniscus.renderOrder = 4;
    anchor.add(meniscus);
    return { water, meniscus, inner };
  };
  const displayLevel = (sight: ReturnType<typeof addSightGlass>, bottom: number, level: number, ceiling: number) => {
    const height = THREE.MathUtils.clamp(level - bottom, 0.001, ceiling - bottom);
    sight.water.visible = sight.meniscus.visible = level > bottom;
    sight.water.scale.y = height;
    sight.water.position.y = bottom + height / 2;
    sight.meniscus.position.y = bottom + height;
  };

  const datum = computePiezoDatumMapping(config);
  const elevFloor = elevAnchor.getWorldPosition(new THREE.Vector3());
  const aforoFloor = aforoAnchor.getWorldPosition(new THREE.Vector3());
  const rigDatumOffset = elevFloor.y - FEED_TANK_FLOOR_WORLD_Y_M;
  const datumWaterY = datum.staticWaterWorldYM + rigDatumOffset;
  const elevGlassLo = 0.052 + 0.025;
  const elevGlassHi = 1.144 - 0.025;
  const aforoGlassLo = 0.142 + 0.025;
  const aforoGlassHi = 0.634 - 0.025;

  const addTankGauge = (
    anchor: THREE.Object3D, kind: 'elevated_tank' | 'discharge_tank', label: string,
    lo: number, hi: number, zero: number, stepCm: number, focus: number, targetCm?: number,
  ) => {
    const sight = addSightGlass(anchor, 0.006, lo, hi);
    const scale = ruler(anchor, 0.027, lo - 0.012, hi + 0.012, zero, stepCm, 0.026, -0.0105, 'cm', targetCm);
    const zoomTarget = anchor.localToWorld(new THREE.Vector3(0.014, focus, 0));
    addInstrument({
      id: kind, kind, label, actionHint: 'Clic para acercar y leer el nivel',
      collider: collider(anchor, [0.072, hi - lo + 0.035, 0.026], [0.014, (hi + lo) / 2, 0.006]),
      highlightMeshes: [scale],
      zoomTarget, zoomNormal: new THREE.Vector3(0, 0, 1), zoomDist: 0.26,
      loupeMinSpanM: 0.14,
      zoomMinWorldY: zoomTarget.y - focus + lo, zoomMaxWorldY: zoomTarget.y - focus + hi,
      zoomFullDist: 0.95, zoomFullOffsetY: (lo + hi) / 2 - focus,
      getDynamicZoomY: kind === 'elevated_tank' ? () => elevFloor.y + sight.meniscus.position.y : undefined,
    });
    return sight;
  };
  const elevSight = addTankGauge(elevAnchor, 'elevated_tank', 'Regleta del tanque elevado',
    elevGlassLo, elevGlassHi, 0, 1, config.targetLevelM, Math.round(config.targetLevelM * 100));
  // The lower fitting sits above the tank floor. The sight glass uses its own
  // visual zero so the simulator's 0/5/10/15 cm marks remain usable.
  const aforoZero = aforoGlassLo + 0.008;
  const aforoSight = addTankGauge(aforoAnchor, 'discharge_tank', 'Regleta del tanque de aforo',
    aforoGlassLo, aforoGlassHi, aforoZero, 1, aforoZero + 0.082);
  const tankCenter = new THREE.Vector3(aforoFloor.x, aforoFloor.y, aforoFloor.z - 0.253);
  const feedCenter = new THREE.Vector3(elevFloor.x, elevFloor.y, elevFloor.z - 0.317);
  const feedWater = new THREE.Mesh(track(new THREE.CylinderGeometry(0.285, 0.285, 1, 64)), matTankWater);
  const aforoWater = new THREE.Mesh(track(new THREE.BoxGeometry(0.444, 1, 0.444)), matTankWater);
  const streamGeo = track(new THREE.CylinderGeometry(0.010, 0.015, 1, 16));
  const feedStream = new THREE.Mesh(streamGeo, matTankWater);
  const dischargeStream = new THREE.Mesh(streamGeo, matTankWater);
  scene.add(feedWater, aforoWater, feedStream, dischargeStream);

  const thermScale = track(createThermometerScaleTexture(maxAnisotropy));
  const thermBoard = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.068, 0.30, 0.009)),
    track(new THREE.MeshStandardMaterial({ map: thermScale, roughness: 0.45 })),
  );
  thermBoard.position.set(0, 0.15, 0.012);
  thermAnchor.add(thermBoard);
  const thermBulbY = 0.025;
  const tempH = 0.25 * THREE.MathUtils.clamp(config.waterTempC / 50, 0, 1);
  const matAlcohol = track(new THREE.MeshStandardMaterial({ color: 0xc91e1e, roughness: 0.3 }));
  if (lightingMode === 'tarde') {
    thermBoard.material.emissiveMap = thermScale;
    thermBoard.material.emissive.setScalar(.16);
    matAlcohol.emissive.copy(matAlcohol.color).multiplyScalar(.18);
  }
  const bulb = new THREE.Mesh(track(new THREE.SphereGeometry(0.008, 16, 12)), matAlcohol);
  bulb.position.set(0, thermBulbY, 0.022);
  thermAnchor.add(bulb);
  tube(thermAnchor, 0.0048, 0.25, 0.15, matBorosilicateOuter, 7).position.z = 0.022;
  tube(thermAnchor, 0.0026, Math.max(0.001, tempH), thermBulbY + tempH / 2, matAlcohol, 4).position.z = 0.022;
  addInstrument({
    id: 'thermometer', kind: 'thermometer', label: 'Termómetro de agua', actionHint: 'Clic para acercar y leer la temperatura',
    collider: collider(thermAnchor, [0.084, 0.31, 0.033], [0, 0.15, 0.023]),
    highlightMeshes: [thermBoard], zoomTarget: thermAnchor.localToWorld(new THREE.Vector3(0, thermBulbY + tempH, 0.022)),
    zoomNormal: new THREE.Vector3(0, 0, 1), zoomDist: 0.22,
  });

  const hgOrigin = hgAnchor.getWorldPosition(new THREE.Vector3());
  const { x: hgBoardX, y: hgBoardY, z: hgTubeZ } = hgOrigin;
  const hgGroup = new THREE.Group();
  scene.add(hgGroup);
  const hgLegOffset = hgAnchor.userData.legOffsetM as number;
  const hgBottomY = hgBoardY + (hgAnchor.userData.bendCenterYM as number);
  const hgFittingY = hgBoardY + (hgAnchor.userData.tubeTopM as number);
  const hgGlassR = hgAnchor.userData.outerRadiusM as number;
  const hgFluidR = hgGlassR * 0.81;
  const hgDomeH = 0.0016;
  const leftLegX = hgBoardX - hgLegOffset;
  const rightLegX = hgBoardX + hgLegOffset;
  const rulerHg = ruler(hgAnchor, 0.041, -0.33, 0.326, 0, 1, 0, -0.0189, 'cm');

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


  hgGroup.add(hgGlassUTubeInner, hgGlassUTube, hgMercuryBend, hgColL, hgColR,
    hgMeniscusL, hgMeniscusR, hgWaterTopL, hgWaterTopR);
  addInstrument({
    id: 'venturi_hg', kind: 'venturi_hg', label: 'Manómetro en U de Hg (Venturi)',
    actionHint: 'Clic para acercar y leer Δh de Hg',
    collider: collider(hgAnchor, [0.206, 0.77, 0.046], [0, 0, 0.007]),
    highlightMeshes: [rulerHg], zoomTarget: hgOrigin.clone(), zoomNormal: new THREE.Vector3(0, 0, 1),
    zoomDist: 0.85, zoomMinDist: 0.28, zoomMaxDist: 1.24, zoomFullDist: 1.12, loupeMinSpanM: 0.20,
    zoomMinWorldY: hgBottomY, zoomMaxWorldY: hgFittingY,
  });

  const bubbleGeo = track(new THREE.SphereGeometry(0.0026, 12, 12));
  const addBubbles = (parent: THREE.Object3D, count: number) => Array.from({ length: count }, () => {
    const mesh = new THREE.Mesh(bubbleGeo, matBubble);
    mesh.visible = false;
    mesh.raycast = () => {};
    mesh.renderOrder = 5;
    parent.add(mesh);
    return mesh;
  });
  const hgBubblesL = addBubbles(hgGroup, 6);
  const hgBubblesR = addBubbles(hgGroup, 6);

  const piezoMetersPerCm = 0.01;
  const piezoVisuals: PiezoVisual[] = piezos.map(({ anchor, parts, hose }, index) => {
    const label = `P${index + 1}`;
    const origin = anchor.getWorldPosition(new THREE.Vector3());
    const height = anchor.userData.lengthM as number;
    const radius = anchor.userData.outerRadiusM as number;
    const zero = datum.z0OffsetsM[index] + rigDatumOffset - origin.y;
    const sight = addSightGlass(anchor, radius, 0, height);
    const scale = ruler(anchor, 0.014, 0, height, zero, 2, 0.015, -0.0068, label);
    const viewNormal = anchor.getWorldDirection(new THREE.Vector3());
    // In the full-size model several upper boards sit directly behind lower ones.
    // Approach those scales obliquely so the lower instruments stay outside the sightline.
    if (index < 3 || index === 4) {
      viewNormal.applyAxisAngle(new THREE.Vector3(0, 1, 0), index === 4 ? 0.73 : -0.73);
    }
    const visual: PiezoVisual = {
      index, hoseId: label as HoseId, z0M: zero,
      scaleBottomY: 0, scaleTopY: height,
      waterCol: sight.water, meniscusMesh: sight.meniscus,
      tubeBubbles: addBubbles(anchor, 6),
      tubeBubblePhases: Array.from({ length: 6 }, (_, b) => 0.14 + b * 0.13),
      tubeBubbleAngles: Array.from({ length: 6 }, (_, b) => b * 2.15 + index * 0.9),
      tubeBubbleScales: Array.from({ length: 6 }, (_, b) => 0.47 + ((b * 29 + index * 13) % 10) * 0.04),
      currentWaterY: datumWaterY - origin.y,
    };
    addInstrument({
      id: `piezo_${index}`, kind: 'piezo', piezoIndex: index, label: `Piezómetro ${label}`,
      actionHint: 'Clic para acercar y leer el menisco',
      collider: collider(anchor, [0.056, height, 0.025], [0.006, height / 2, 0.008]),
      highlightMeshes: [scale],
      focusMeshes: [...meshesIn(anchor), ...meshesIn(parts), ...meshesIn(hose)],
      zoomTarget: anchor.localToWorld(new THREE.Vector3(0.009, visual.currentWaterY, 0)),
      zoomNormal: viewNormal, zoomDist: 0.22,
      zoomMinWorldY: origin.y, zoomMaxWorldY: origin.y + height,
      getDynamicZoomY: () => origin.y + visual.currentWaterY,
    });
    return visual;
  });
  const piezoWaterR = (piezos[0].anchor.userData.outerRadiusM as number) * 0.81;

  const hoseVisuals: HoseVisual[] = hoses.map(({ id, node, points }) => {
    const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const colMesh = new THREE.Mesh(track(new THREE.TubeGeometry(curve, points.length * 2, 0.017, 8)), matCollider);
    scene.add(colMesh);
    const interactId = `hose_${id}`;
    node.userData.interactable = true;
    node.userData.interactableId = interactId;
    const highlightMeshes = isolateHighlights(node);
    addInstrument({
      id: interactId, kind: 'hose', hoseId: id,
      label: id === 'V_IN' ? 'Manguera de entrada del Venturi'
        : id === 'V_THROAT' ? 'Manguera de garganta del Venturi' : `Manguera ${id}`,
      actionHint: 'Clic para golpear o purgar la manguera',
      collider: colMesh, highlightMeshes,
    });
    return {
      hoseId: id, curve, tubeMesh: node, restX: node.position.x,
      bubbles: addBubbles(scene, 10),
      bubblePhases: Array.from({ length: 10 }, (_, b) => 0.10 + b * 0.076),
      bubbleScales: Array.from({ length: 10 }, (_, b) => 0.68 + ((b * 37) % 10) * 0.06),
      worldCenter: curve.getPoint(0.5), shakeTimer: 0, purgeSurgeTimer: 0, ventBurstTimer: 0,
    };
  });

  // Keep clear walking space beside both faces of the return wing.
  const colliderBoxes = [
    // Eyewash pedestal, hand lever and wall connections.
    new THREE.Box3(new THREE.Vector3(14.11, 0, 3.01), new THREE.Vector3(14.67, 1.1, 3.5)),
    new THREE.Box3(new THREE.Vector3(-1.60, 0, -0.32), new THREE.Vector3(14.04, 3.1, 0.17)),
    new THREE.Box3(new THREE.Vector3(13.55, 0, 0.17), new THREE.Vector3(14.04, 3.1, 1.87)),
    new THREE.Box3(new THREE.Vector3(-1.20, 0, -0.36), new THREE.Vector3(-0.48, 3.1, 0.39)),
  ];

  const tmpPt = new THREE.Vector3();
  const tmpTan = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);

  const updateFromSnapshot = (snap: HydraulicSnapshot, dt: number, elapsedSec: number) => {
    const feedMoved = valveControls[0](snap.feedValve, dt);
    const dischargeMoved = valveControls[1](snap.dischargeValve, dt);
    const gateMoved = valveControls[2](1, dt);
    const drainMoved = valveControls[3](Number(snap.drainValveOpen), dt);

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


    const feedLevel = THREE.MathUtils.clamp(snap.feedTankLevelM, 0.004, 1.184);
    feedWater.scale.y = feedLevel;
    feedWater.position.set(feedCenter.x, feedCenter.y + 0.011 + feedLevel / 2, feedCenter.z);
    displayLevel(elevSight, elevGlassLo, snap.feedTankLevelM + calcFlowOscM(0.4, 0.015, 0.01), elevGlassHi);
    const feedSurface = feedCenter.y + feedLevel;
    const inletY = elevFloor.y + 1.24;
    const feedJet = inletY - feedSurface;
    feedStream.visible = snap.feedValve > 0.015 && feedJet > 0.01;
    feedStream.scale.set(0.7, Math.max(0.01, feedJet), 0.7);
    feedStream.position.set(feedCenter.x, inletY - feedJet / 2, feedCenter.z);

    const aforoLevel = THREE.MathUtils.clamp(snap.dischargeTankLevelM, 0, 0.695);
    aforoWater.visible = aforoLevel > 0.002;
    aforoWater.scale.y = aforoLevel;
    aforoWater.position.set(tankCenter.x, tankCenter.y + 0.004 + aforoLevel / 2, tankCenter.z);
    displayLevel(aforoSight, aforoZero, aforoZero + aforoLevel + calcFlowOscM(1.7, 0.024, 0.01), aforoGlassHi);
    const dischargeTip = tankCenter.y + 0.702 + 0.025;
    const dischargeJet = dischargeTip - tankCenter.y - aforoLevel;
    const jetRadius = 0.4 + 0.85 * Math.sqrt(flowNorm);
    dischargeStream.visible = snap.flowRateFilteredM3s > 0.000015;
    dischargeStream.scale.set(jetRadius, dischargeJet, jetRadius);
    dischargeStream.position.set(tankCenter.x, dischargeTip - dischargeJet / 2, tankCenter.z);

    // The baked red line is zero differential. Both legs use one centimeter per physical centimeter.
    const swing = THREE.MathUtils.clamp(snap.deltaHHgDisplayedM / 2 + calcFlowOscM(2.9, 0.018, 0.01), -0.29, 0.29);
    const hgY = [hgBoardY - swing, hgBoardY + swing];
    const columns = [hgColL, hgColR];
    const menisci = [hgMeniscusL, hgMeniscusR];
    const water = [hgWaterTopL, hgWaterTopR];
    const bubbleLegs = [hgBubblesL, hgBubblesR];
    const hgHoses: HoseId[] = ['V_IN', 'V_THROAT'];
    for (let i = 0; i < 2; i++) {
      const shoulder = hgY[i] - hgDomeH;
      const colHeight = shoulder - hgBottomY;
      columns[i].scale.y = colHeight;
      columns[i].position.y = hgBottomY + colHeight / 2;
      menisci[i].position.y = hgY[i];
      water[i].scale.y = hgFittingY - shoulder;
      water[i].position.y = (hgFittingY + shoulder) / 2;
      const fault = snap.bubbleFaults.find((f) => f.hoseId === hgHoses[i]);
      const legX = i === 0 ? leftLegX : rightLegX;
      for (let b = 0; b < bubbleLegs[i].length; b++) {
        const bubble = bubbleLegs[i][b];
        bubble.visible = (fault?.severity ?? 0) > 0.02 && b < Math.max(2, Math.ceil((fault?.severity ?? 0) * 6));
        if (!bubble.visible) continue;
        const frac = (b * 0.17 + elapsedSec * (0.045 + flowNorm * 0.06)) % 1;
        bubble.position.set(legX + Math.cos(b * 2.1) * hgFluidR * 0.6,
          THREE.MathUtils.lerp(hgY[i] + 0.004, hgFittingY - 0.004, frac),
          hgTubeZ + Math.sin(b * 2.1) * hgFluidR * 0.6);
      }
    }

    // 5. All 12 Piezometers (P1–P12) via explicit physical elevation Y_i = z0[i] + readingM[i]
    //    Coupled cylinder + concave meniscus displacement (strictly 0 oscillation when Q = 0)
    //    + internal tube air bubbles whenever a piezometer has an active unpurged air fault.
    for (let i = 0; i < 12; i++) {
      const pv = piezoVisuals[i];
      const readingM = snap.piezosDisplayedM[i];
      const piezoOscM = calcFlowOscM(3.5 + i * 1.37, 0.022, piezoMetersPerCm);
      const waterY = THREE.MathUtils.clamp(
        pv.z0M + readingM + piezoOscM,
        pv.scaleBottomY + 0.006,
        pv.scaleTopY - 0.006,
      );
      const colH = Math.max(0.004, waterY - pv.scaleBottomY);
      pv.waterCol.scale.y = colH;
      pv.waterCol.position.y = pv.scaleBottomY + colH / 2;
      pv.currentWaterY = waterY;
      pv.meniscusMesh.position.y = waterY;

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
          Math.sin(ang) * wallR * 0.85,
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
        hv.tubeMesh.position.x = hv.restX + Math.sin(elapsedSec * 62) * 0.007 * (hv.shakeTimer / 0.28);
      } else {
        hv.tubeMesh.position.x = hv.restX;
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
    return feedMoved || dischargeMoved || gateMoved || drainMoved;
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

  // Widen each sight glass and its graduated board in the station's own frame.
  // The baked support and fittings share the same transform as the live glass.
  for (const { anchor, parts } of piezos) {
    anchor.updateWorldMatrix(true, false);
    parts.updateWorldMatrix(true, false);
    const frame = anchor.matrixWorld.clone();
    const widen = frame.clone().multiply(new THREE.Matrix4().makeScale(1.55, 1, 1.35))
      .multiply(frame.clone().invert());
    const parentWorld = parts.parent?.matrixWorld ?? new THREE.Matrix4();
    const localWiden = parentWorld.clone().invert().multiply(widen).multiply(parentWorld);
    parts.applyMatrix4(localWiden);
    anchor.scale.x *= 1.55;
    anchor.scale.z *= 1.35;
  }

  // Scale the complete visual assembly together, including live fluids, hoses and
  // interaction colliders. Simulation values remain in their original units.
  const equipment = new THREE.Group();
  equipment.name = 'Equipo hidráulico';
  for (const child of [...scene.children]) {
    if (!initialSceneChildren.has(child) && child !== room) equipment.add(child);
  }
  scene.add(equipment);
  equipment.scale.setScalar(EQUIPMENT_VISUAL_SCALE);
  equipment.updateMatrixWorld(true);
  for (const item of interactables) {
    item.zoomTarget?.multiplyScalar(EQUIPMENT_VISUAL_SCALE);
    for (const key of ['zoomDist', 'zoomMinDist', 'zoomMaxDist', 'zoomFullDist',
      'zoomFullOffsetY', 'zoomMinWorldY', 'zoomMaxWorldY', 'loupeMinSpanM'] as const) {
      if (item[key] !== undefined) item[key] = item[key]! * EQUIPMENT_VISUAL_SCALE;
    }
    if (item.getDynamicZoomY) {
      const getY = item.getDynamicZoomY;
      item.getDynamicZoomY = () => getY() * EQUIPMENT_VISUAL_SCALE;
    }
    if (item.valvePreview) {
      item.valvePreview.position.multiplyScalar(EQUIPMENT_VISUAL_SCALE);
      item.valvePreview.scale.multiplyScalar(EQUIPMENT_VISUAL_SCALE);
    }
  }
  for (const box of colliderBoxes) {
    box.min.multiplyScalar(EQUIPMENT_VISUAL_SCALE);
    box.max.multiplyScalar(EQUIPMENT_VISUAL_SCALE);
  }

  return {
    room,
    interactables,
    colliderBoxes,
    updateFromSnapshot,
    triggerHoseShake,
    getNearestFaultDistance: (camPos, snap) => getNearestFaultDistance(
      camPos.clone().divideScalar(EQUIPMENT_VISUAL_SCALE), snap,
    ) * EQUIPMENT_VISUAL_SCALE,
    dischargeTankWorldPos: tankCenter.clone().multiplyScalar(EQUIPMENT_VISUAL_SCALE),
    dispose: () => {
      for (const item of disposables) item.dispose();
      for (const material of sharedHighlightMaterials) material.dispose();
    },
  };
}
