// Modular Practice Registry & 30_ANCHORS_THREEJS scene contract (pure TypeScript, SI units)
// Zero React or Three.js dependencies.

export type PracticeId = 'practica_1' | 'practica_2' | 'practica_3' | 'practica_4';

export interface SceneAnchorSpec {
  /** Standardized Blender / 30_ANCHORS_THREEJS node name */
  name: string;
  role:
    | 'bench_origin'
    | 'player_spawn'
    | 'pump'
    | 'valve'
    | 'gauge'
    | 'panel'
    | 'tank'
    | 'fitting'
    | 'blower'
    | 'duct'
    | 'probe'
    | 'manometer'
    | 'tube'
    | 'jet'
    | 'collector';
  description: string;
  /** Fallback coordinates in shared lab room space (m, before EQUIPMENT_VISUAL_SCALE or world-aligned) */
  fallbackWorldPos: [number, number, number];
  /** Whether the anchor currently exists in the baked GLB or is resolved procedurally */
  presentInCurrentGlb: boolean;
}

export interface SharedRoomAssets {
  roomGlb: string;
  environmentHdr: string;
  lightingConfig: string;
}

export interface PracticeDefinition {
  id: PracticeId;
  code: string;
  shortTitle: string;
  title: string;
  subtitle: string;
  equipmentSummary: string;
  sharedRoom: SharedRoomAssets;
  benchAsset: string | null;
  anchors: SceneAnchorSpec[];
}

export const SHARED_LAB_ROOM_ASSETS: SharedRoomAssets = {
  roomGlb: 'entorno_lab_iqo071.glb',
  environmentHdr: 'luz/tarde/entorno.hdr',
  lightingConfig: 'src/scene/lighting_threejs.json',
};

/**
 * Standardized 30_ANCHORS_THREEJS anchor contract for Practice 2 (Centrifugal Pumps).
 * All positions sit cleanly inside the shared UNMSM IQO071 room bounds (entorno_lab_iqo071.glb).
 * If a future Blender GLB provides Empty nodes with these exact names, buildPumpBench resolves them automatically.
 */
export const PRACTICE_2_ANCHORS: SceneAnchorSpec[] = [
  {
    name: 'ANCHOR_P2_BENCH_ORIGIN',
    role: 'bench_origin',
    description: 'Origen del bastidor de bombas centrífugas sobre el piso del laboratorio',
    fallbackWorldPos: [4.2, 0.0, 1.35],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P2_PLAYER_SPAWN',
    role: 'player_spawn',
    description: 'Posición inicial del operador en primera persona frente al banco de bombas',
    fallbackWorldPos: [4.2, 1.65, 4.15],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P2_TANK_SUCTION',
    role: 'tank',
    description: 'Tanque reservorio de succión (alimentación de 2" a bombas)',
    fallbackWorldPos: [2.25, 0.0, 1.35],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P2_PUMP_1',
    role: 'pump',
    description: 'Bomba centrífuga 1 (eje motor + voluta acoplada a succión 2" y descarga 1½")',
    fallbackWorldPos: [3.45, 0.42, 1.42],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P2_PUMP_2',
    role: 'pump',
    description: 'Bomba centrífuga 2 (acoplable en serie o paralelo con Bomba 1)',
    fallbackWorldPos: [4.55, 0.42, 1.42],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P2_PANEL_CTRL',
    role: 'panel',
    description: 'Tablero eléctrico mural con interruptores B1/B2, pilotos y vatímetro analógico BHP (kW)',
    fallbackWorldPos: [4.0, 1.52, 0.68],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P2_GAUGE_SUC',
    role: 'gauge',
    description: 'Manovacuómetro Bourdon en colector de succión (2", kPa manométricos)',
    fallbackWorldPos: [2.98, 1.02, 1.46],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P2_GAUGE_DESC',
    role: 'gauge',
    description: 'Manómetro Bourdon en colector de descarga (1½", kPa manométricos)',
    fallbackWorldPos: [5.12, 1.36, 1.38],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P2_VALVE_SUC1',
    role: 'valve',
    description: 'Válvula de compuerta en succión de Bomba 1 (2")',
    fallbackWorldPos: [3.10, 0.46, 1.56],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P2_VALVE_SUC2',
    role: 'valve',
    description: 'Válvula de compuerta en succión independiente de Bomba 2 (2", cerrada en serie / abierta en paralelo)',
    fallbackWorldPos: [4.18, 0.46, 1.72],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P2_VALVE_SERIE',
    role: 'valve',
    description: 'Válvula de interconexión serie descarga B1 → succión B2 (1½")',
    fallbackWorldPos: [4.00, 0.86, 1.40],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P2_VALVE_PAR1',
    role: 'valve',
    description: 'Válvula de descarga directa de B1 al colector paralelo (1½")',
    fallbackWorldPos: [3.62, 1.24, 1.22],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P2_VALVE_ESTRANG',
    role: 'valve',
    description: 'Válvula de estrangulamiento principal de descarga (regulación de caudal)',
    fallbackWorldPos: [5.42, 1.18, 1.36],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P2_VALVE_CEBADO',
    role: 'valve',
    description: 'Válvula / purga de cebado en cabezal de bombas',
    fallbackWorldPos: [3.98, 1.18, 1.50],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P2_EXPANSION',
    role: 'fitting',
    description: 'Tramo de expansión brusca 1½" → 2" en línea de descarga hacia tanque de aforo',
    fallbackWorldPos: [5.72, 1.18, 1.36],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P2_TANK_AFORO',
    role: 'tank',
    description: 'Tanque de aforo volumétrico graduado (referencia 0.018 m³ por intervalo t1, t2, t3)',
    fallbackWorldPos: [6.22, 0.0, 1.36],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P2_VALVE_DREN',
    role: 'valve',
    description: 'Llave de drenaje / recirculación del tanque de aforo al tanque de succión',
    fallbackWorldPos: [6.22, 0.24, 1.82],
    presentInCurrentGlb: false,
  },
];

/**
 * Standardized 30_ANCHORS_THREEJS anchor contract for Practice 3 (Pitot Tube in PVC Air Duct).
 * All positions sit cleanly inside the shared UNMSM IQO071 room bounds (entorno_lab_iqo071.glb).
 * If a future Blender GLB provides Empty nodes with these exact names, buildPitotBench resolves them automatically.
 */
export const PRACTICE_3_ANCHORS: SceneAnchorSpec[] = [
  {
    name: 'ANCHOR_P3_BENCH_ORIGIN',
    role: 'bench_origin',
    description: 'Origen de la mesa/bastidor del túnel de aire de PVC con tubo de Pitot',
    fallbackWorldPos: [4.2, 0.0, 1.45],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P3_PLAYER_SPAWN',
    role: 'player_spawn',
    description: 'Posición inicial del operador en primera persona frente al banco de tubo de Pitot',
    fallbackWorldPos: [4.2, 1.65, 3.85],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P3_BLOWER',
    role: 'blower',
    description: 'Soplador centrífugo de aire con motor acoplado a la entrada del ducto de PVC',
    fallbackWorldPos: [2.55, 0.88, 1.45],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P3_VFD_PANEL',
    role: 'panel',
    description: 'Tablero del variador de frecuencia (8 / 15 / 25 / 38 Hz) e interruptor del soplador',
    fallbackWorldPos: [2.78, 1.48, 1.05],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P3_PVC_DUCT',
    role: 'duct',
    description: 'Tubería circular de PVC (Di = 8.40 cm) con tramo de inspección acrílico',
    fallbackWorldPos: [4.35, 1.08, 1.45],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P3_PITOT_TRAVERSE',
    role: 'probe',
    description: 'Mecanismo de desplazamiento diametral graduado (-4.2 a +4.2 cm) sobre el ducto de PVC',
    fallbackWorldPos: [4.55, 1.24, 1.45],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P3_PITOT_PROBE',
    role: 'probe',
    description: 'Sonda móvil del tubo de Pitot (punta enfrentada al flujo de aire dentro del ducto)',
    fallbackWorldPos: [4.55, 1.08, 1.45],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P3_MANOMETER',
    role: 'manometer',
    description: 'Tablero del manómetro diferencial en U graduado en pulgadas (in) y metros (m)',
    fallbackWorldPos: [5.48, 1.42, 1.18],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P3_MANO_COLUMN',
    role: 'manometer',
    description: 'Columna de líquido manométrico animada (menisco diferencial Δh)',
    fallbackWorldPos: [5.48, 1.42, 1.24],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P3_ZERO_KNOB',
    role: 'manometer',
    description: 'Tornillo/perilla de nivelación de cero del manómetro diferencial a 0 Hz',
    fallbackWorldPos: [5.48, 1.04, 1.24],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P3_THERMO',
    role: 'gauge',
    description: 'Termómetro y barómetro ambiental de pared (T_aire °C y P_atm mmHg)',
    fallbackWorldPos: [6.05, 1.48, 1.18],
    presentInCurrentGlb: false,
  },
];

/**
 * Standardized 30_ANCHORS_THREEJS anchor contract for Practice 4 (Efflux Time / Tank Drainage).
 * All positions sit cleanly inside the shared UNMSM IQO071 room bounds (entorno_lab_iqo071.glb).
 * If a future Blender GLB provides Empty nodes with these exact names, buildEffluxBench resolves them automatically.
 */
export const PRACTICE_4_ANCHORS: SceneAnchorSpec[] = [
  {
    name: 'ANCHOR_P4_BENCH_ORIGIN',
    role: 'bench_origin',
    description: 'Origen del bastidor metálico del banco de 3 tanques de escurrimiento',
    fallbackWorldPos: [4.2, 0.0, 1.45],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P4_PLAYER_SPAWN',
    role: 'player_spawn',
    description: 'Posición inicial del operador en primera persona frente al banco de escurrimiento',
    fallbackWorldPos: [4.2, 1.65, 3.65],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P4_TANK_1',
    role: 'tank',
    description: 'Tanque circular 1 (Di = 14.99 cm) con escala vertical graduada 0–30 cm',
    fallbackWorldPos: [3.62, 1.38, 1.45],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P4_TANK_2',
    role: 'tank',
    description: 'Tanque circular 2 (Di = 14.89 cm) con escala vertical graduada 0–30 cm',
    fallbackWorldPos: [4.20, 1.38, 1.45],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P4_TANK_3',
    role: 'tank',
    description: 'Tanque circular 3 (Di = 14.90 cm) con escala vertical graduada 0–30 cm',
    fallbackWorldPos: [4.78, 1.38, 1.45],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P4_WATER_LEVEL',
    role: 'tank',
    description: 'Plano de referencia del nivel de agua y menisco (0–30 cm) en el tanque activo',
    fallbackWorldPos: [4.20, 1.53, 1.45],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P4_FILL_VALVE',
    role: 'valve',
    description: 'Válvula de llenado superior de alimentación de agua a los tanques',
    fallbackWorldPos: [3.22, 1.88, 1.45],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P4_DRAIN_VALVE',
    role: 'valve',
    description: 'Tapón / válvula de descarga rápida en la base del tanque activo',
    fallbackWorldPos: [4.20, 1.24, 1.45],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P4_EXIT_TUBE',
    role: 'tube',
    description: 'Acople inferior para intercambio visual de los tubos de salida (Tubo 1 a Tubo 6)',
    fallbackWorldPos: [4.20, 0.92, 1.45],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P4_JET_OUTLET',
    role: 'jet',
    description: 'Boquilla inferior de descarga donde nace el chorro parabólico dinámico',
    fallbackWorldPos: [4.20, 0.72, 1.50],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P4_COLLECTOR',
    role: 'collector',
    description: 'Canaleta / tanque colector de desagüe bajo los tubos de salida',
    fallbackWorldPos: [4.20, 0.34, 1.56],
    presentInCurrentGlb: false,
  },
  {
    name: 'ANCHOR_P4_THERMO',
    role: 'gauge',
    description: 'Termómetro de inmersión y placa de dimensiones geométricas (tanques y tubos 1–6)',
    fallbackWorldPos: [5.48, 1.52, 1.22],
    presentInCurrentGlb: false,
  },
];

export const PRACTICE_REGISTRY: Record<PracticeId, PracticeDefinition> = {
  practica_1: {
    id: 'practica_1',
    code: 'IQO071 · Práctica 1',
    shortTitle: 'Práctica 1 · Fricción',
    title: 'Pérdidas por fricción en tuberías y accesorios',
    subtitle: 'Tuberías 2" y 1½" Cd. 40 · 12 piezómetros · Venturi Hg · Tanque de aforo',
    equipmentSummary: 'Acero galvanizado Cd. 40 (Di 2" = 0.0525 m, Di 1½" = 0.0409 m) · Manómetro Hg bajo agua',
    sharedRoom: SHARED_LAB_ROOM_ASSETS,
    benchAsset: 'banco_p1.gltf',
    anchors: [],
  },
  practica_2: {
    id: 'practica_2',
    code: 'IQO071 · Práctica 2',
    shortTitle: 'Práctica 2 · Bombas',
    title: 'Bombas centrífugas acopladas en serie y en paralelo',
    subtitle: '2 bombas centrífugas · Succión 2" · Descarga 1½" + expansión · Manómetros · Aforo 0.018 m³',
    equipmentSummary: 'Dos bombas centrífugas acoplables · Succión 2" (0.0525 m) · Descarga 1½" (0.0409 m) + expansión 1½"→2"',
    sharedRoom: SHARED_LAB_ROOM_ASSETS,
    benchAsset: null, // Built procedurally inside shared entorno_lab_iqo071.glb using PRACTICE_2_ANCHORS
    anchors: PRACTICE_2_ANCHORS,
  },
  practica_3: {
    id: 'practica_3',
    code: 'IQO071 · Práctica 3',
    shortTitle: 'Práctica 3 · Tubo de Pitot',
    title: 'Medidores de flujo: Tubo de Pitot en tubería de PVC',
    subtitle: 'Soplador con variador (8, 15, 25, 38 Hz) · Ducto PVC Di 8.4 cm · Barrido radial · Manómetro diferencial',
    equipmentSummary: 'Ducto circular PVC (Di = 0.084 m, R = 4.2 cm) · Soplador VFD 4 frecuencias · Tubo de Pitot + Manómetro diferencial',
    sharedRoom: SHARED_LAB_ROOM_ASSETS,
    benchAsset: null, // Built procedurally inside shared entorno_lab_iqo071.glb using PRACTICE_3_ANCHORS
    anchors: PRACTICE_3_ANCHORS,
  },
  practica_4: {
    id: 'practica_4',
    code: 'IQO071 · Práctica 4',
    shortTitle: 'Práctica 4 · Escurrimiento',
    title: 'Tiempo de escurrimiento en tanques circulares',
    subtitle: '3 tanques circulares (0–30 cm) · 6 tubos de salida (Ø y L) · Drenaje por tramos de 5 cm · Bird–Crosby',
    equipmentSummary: '3 tanques circulares (Di ≈ 14.9–15.0 cm, escala 0–30 cm) · 6 tubos intercambiables (Ø 4.05–8.05 mm, L 32–63 cm)',
    sharedRoom: SHARED_LAB_ROOM_ASSETS,
    benchAsset: null, // Built procedurally inside shared entorno_lab_iqo071.glb using PRACTICE_4_ANCHORS
    anchors: PRACTICE_4_ANCHORS,
  },
};

export const PRACTICE_LIST: PracticeDefinition[] = [
  PRACTICE_REGISTRY.practica_1,
  PRACTICE_REGISTRY.practica_2,
  PRACTICE_REGISTRY.practica_3,
  PRACTICE_REGISTRY.practica_4,
];
