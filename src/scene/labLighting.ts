import * as THREE from 'three';
import lighting from './lighting_threejs.json';
import { refineLabSurface } from './labSurfaces';

export const EQUIPMENT_VISUAL_SCALE = 1.25;
export const LAB_ENVIRONMENT_FILE = 'luz/tarde/entorno.hdr';
const { left, right, rear, front } = lighting.bounds;
export const LAB_BOUNDS = {
  minX: left * EQUIPMENT_VISUAL_SCALE, maxX: right * EQUIPMENT_VISUAL_SCALE,
  minZ: rear * EQUIPMENT_VISUAL_SCALE, maxZ: front * EQUIPMENT_VISUAL_SCALE,
};

export function lightLab(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  panorama: THREE.DataTexture,
) {
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.88;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromEquirectangular(panorama);
  pmrem.dispose();
  scene.environment = environment.texture;
  scene.environmentIntensity = lighting.environment.intensity;

  return environment;
}

const atlases = ['piso', 'muros', 'techo', 'utileria', 'herrajes', 'red', 'tanques', 'medida'] as const;
const eveningSurfaces = ['techo', 'piso', 'red', 'tanques'] as const;
type LabMaps = Record<typeof atlases[number] | 'rugosidad', THREE.Texture>
  & Partial<Record<`color_${typeof eveningSurfaces[number]}`, THREE.Texture>>;

export async function loadLabMaps(root: string): Promise<LabMaps> {
  const loader = new THREE.TextureLoader();
  const lightmapFolder = 'luz/tarde/';
  const files = [
    ...atlases.map(key => ({ key, file: lightmapFolder + key + '.png', lightmap: true })),
    { key: 'rugosidad', file: 'luz/rugosidad.png', lightmap: false },
  ];
  for (const name of eveningSurfaces) {
    files.push({ key: 'color_' + name, file: lightmapFolder + 'color_' + name + '.jpg', lightmap: false });
  }
  const results = await Promise.allSettled(files.map(async ({ key, file, lightmap }) => {
    const texture = await loader.loadAsync(root + file);
    texture.name = key;
    // GLTFLoader already uses glTF's upper-left UV origin.
    texture.flipY = false;
    if (key !== 'rugosidad') texture.colorSpace = THREE.SRGBColorSpace;
    // The evening wall atlas combines diffuse, lighting and AgX in UV0.
    if (lightmap && key !== 'muros') texture.channel = 1;
    return texture;
  }));
  const maps = {} as LabMaps;
  for (const result of results) {
    if (result.status === 'fulfilled') maps[result.value.name as keyof LabMaps] = result.value;
  }
  const failed = results.find(r => r.status === 'rejected');
  if (failed) {
    Object.values(maps).forEach(map => map.dispose());
    throw failed.reason;
  }
  return maps;
}

export function applyLabMaps(
  bench: THREE.Group, room: THREE.Group, maps: LabMaps,
  environment: THREE.Texture, anisotropy: number,
) {
  const lit = new Set<string>();
  for (const group of [room, bench]) group.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const material = object.material as THREE.MeshStandardMaterial;
    if (material.name === 'LAB_vidrio' || material.name === 'IQO071_latex') {
      material.transparent = true;
      material.depthWrite = false;
      return;
    }
    if (object.name.startsWith('VALVE_')) {
      material.envMapIntensity = 1.45;
      material.emissiveMap = material.map;
      material.emissive.setScalar(.24);
      return;
    }
    const key = material.name.replace(/^(LAB_|IQO071_)/, '') as typeof atlases[number];
    if (!atlases.includes(key) || !object.geometry.hasAttribute('uv1')) {
      throw new Error('Falta el segundo UV en ' + object.name);
    }
    lit.add(key);
    if (key === 'muros') {
      maps.muros.anisotropy = Math.min(4, anisotropy);
      object.material = new THREE.MeshBasicMaterial({
        name: material.name, map: maps.muros, toneMapped: false, fog: false, side: material.side,
      });
      material.map?.dispose();
      material.dispose();
      return;
    }
    const color = maps[`color_${key}` as keyof LabMaps];
    if (color) {
      material.map?.dispose();
      material.map = color;
    }
    material.lightMap = maps[key];
    // Cycles stores diffuse outgoing radiance for white albedo. Restore the
    // PNG headroom in finish_lightmaps.py and compensate Three's Lambert 1/π factor.
    material.lightMapIntensity = (group === room && key !== 'piso' ? 12 : 4) * Math.PI;
    if (key === 'medida') {
      // Pale instrument boards remain legible in deep shadow. The printed
      // graduations stay dark because the fill follows the existing albedo.
      material.emissiveMap = material.map;
      material.emissive.setScalar(.055);
    }
    // Matte architectural surfaces already include direct and indirect light.
    if (key === 'techo') {
      if (material.map) material.map.anisotropy = Math.min(4, anisotropy);
      object.material = new THREE.MeshBasicMaterial({
        name: material.name, map: material.map, lightMap: maps[key],
        lightMapIntensity: material.lightMapIntensity, fog: false, side: material.side,
      });
      material.dispose();
      return;
    }
    const ambient = { piso: .72, tanques: .73, red: .24, herrajes: .15 };
    if (key in ambient) {
      material.envMap = environment;
      material.envMapIntensity = ambient[key as keyof typeof ambient];
      material.lightMapIntensity *= group === room ? .91 : .94;
      refineLabSurface(material, key, EQUIPMENT_VISUAL_SCALE);
    }
    if (group !== room) return;

    material.fog = false;
    if (material.map) material.map.anisotropy = Math.min(8, anisotropy);
    if (key === 'piso') {
      material.roughness = .47;
      material.roughnessMap = maps.rugosidad;
      if (material.map) material.map.anisotropy = anisotropy;
      material.roughnessMap.anisotropy = 1;
      material.lightMap.anisotropy = Math.min(4, anisotropy);
    } else if (key === 'utileria') {
      object.material = new THREE.MeshBasicMaterial({
        name: material.name, map: material.map, lightMap: material.lightMap,
        lightMapIntensity: material.lightMapIntensity, fog: false,
      });
      material.dispose();
    }
  });
  if (lit.size !== atlases.length) throw new Error('Faltan atlas de luz del laboratorio.');
  const outside = new THREE.Mesh(
    new THREE.SphereGeometry(19, 48, 24),
    new THREE.MeshBasicMaterial({ color: 0xeaf1f9, side: THREE.BackSide, fog: false, toneMapped: false }),
  );
  const { left, right, rear, front } = lighting.bounds;
  outside.position.set((left + right) / 2, 1.6, (rear + front) / 2);
  outside.renderOrder = 10;
  outside.raycast = () => {};
  room.add(outside);
}

const roomAtlases = ['piso', 'muros', 'techo', 'utileria', 'herrajes'] as const;
const roomEveningColors = ['techo', 'piso'] as const;
export type RoomOnlyMaps = Record<typeof roomAtlases[number] | 'rugosidad', THREE.Texture>
  & Partial<Record<`color_${typeof roomEveningColors[number]}`, THREE.Texture>>;

/** Loads only the shared laboratory room lightmaps & roughness for practices using custom/procedural benches */
export async function loadRoomOnlyMaps(root: string): Promise<RoomOnlyMaps> {
  const loader = new THREE.TextureLoader();
  const lightmapFolder = 'luz/tarde/';
  const files: Array<{ key: string; file: string; lightmap: boolean }> = [
    ...roomAtlases.map((key) => ({ key, file: lightmapFolder + key + '.png', lightmap: true })),
    { key: 'rugosidad', file: 'luz/rugosidad.png', lightmap: false },
    ...roomEveningColors.map((name) => ({
      key: 'color_' + name,
      file: lightmapFolder + 'color_' + name + '.jpg',
      lightmap: false,
    })),
  ];
  const results = await Promise.allSettled(
    files.map(async ({ key, file, lightmap }) => {
      const texture = await loader.loadAsync(root + file);
      texture.name = key;
      texture.flipY = false;
      if (key !== 'rugosidad') texture.colorSpace = THREE.SRGBColorSpace;
      if (lightmap && key !== 'muros') texture.channel = 1;
      return texture;
    }),
  );
  const maps = {} as RoomOnlyMaps;
  for (const result of results) {
    if (result.status === 'fulfilled') maps[result.value.name as keyof RoomOnlyMaps] = result.value;
  }
  const failed = results.find((r) => r.status === 'rejected');
  if (failed) {
    Object.values(maps).forEach((map) => map.dispose());
    throw failed.reason;
  }
  return maps;
}

/** Applies baked afternoon lightmaps and environment reflections to the shared lab room GLB */
export function applyRoomOnlyMaps(
  room: THREE.Group,
  maps: RoomOnlyMaps,
  environment: THREE.Texture,
  anisotropy: number,
): void {
  room.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const material = object.material as THREE.MeshStandardMaterial;
    if (material.name === 'LAB_vidrio') {
      material.transparent = true;
      material.depthWrite = false;
      return;
    }
    const key = material.name.replace(/^LAB_/, '') as typeof roomAtlases[number];
    if (!roomAtlases.includes(key) || !object.geometry.hasAttribute('uv1')) return;

    if (key === 'muros') {
      maps.muros.anisotropy = Math.min(4, anisotropy);
      object.material = new THREE.MeshBasicMaterial({
        name: material.name,
        map: maps.muros,
        toneMapped: false,
        fog: false,
        side: material.side,
      });
      material.map?.dispose();
      material.dispose();
      return;
    }

    const color = maps[`color_${key}` as keyof RoomOnlyMaps];
    if (color) {
      material.map?.dispose();
      material.map = color;
    }
    material.lightMap = maps[key];
    material.lightMapIntensity = (key !== 'piso' ? 12 : 4) * Math.PI;

    if (key === 'techo') {
      if (material.map) material.map.anisotropy = Math.min(4, anisotropy);
      object.material = new THREE.MeshBasicMaterial({
        name: material.name,
        map: material.map,
        lightMap: maps[key],
        lightMapIntensity: material.lightMapIntensity,
        fog: false,
        side: material.side,
      });
      material.dispose();
      return;
    }

    const ambient = { piso: 0.72, herrajes: 0.15 } as const;
    if (key in ambient) {
      material.envMap = environment;
      material.envMapIntensity = ambient[key as keyof typeof ambient];
      material.lightMapIntensity *= 0.91;
      refineLabSurface(material, key, EQUIPMENT_VISUAL_SCALE);
    }

    material.fog = false;
    if (material.map) material.map.anisotropy = Math.min(8, anisotropy);
    if (key === 'piso') {
      material.roughness = 0.47;
      material.roughnessMap = maps.rugosidad;
      if (material.map) material.map.anisotropy = anisotropy;
      material.roughnessMap.anisotropy = 1;
      material.lightMap.anisotropy = Math.min(4, anisotropy);
    } else if (key === 'utileria') {
      object.material = new THREE.MeshBasicMaterial({
        name: material.name,
        map: material.map,
        lightMap: material.lightMap,
        lightMapIntensity: material.lightMapIntensity,
        fog: false,
      });
      material.dispose();
    }
  });

  const outside = new THREE.Mesh(
    new THREE.SphereGeometry(19, 48, 24),
    new THREE.MeshBasicMaterial({ color: 0xeaf1f9, side: THREE.BackSide, fog: false, toneMapped: false }),
  );
  const { left, right, rear, front } = lighting.bounds;
  outside.position.set((left + right) / 2, 1.6, (rear + front) / 2);
  outside.renderOrder = 10;
  outside.raycast = () => {};
  room.add(outside);
}

