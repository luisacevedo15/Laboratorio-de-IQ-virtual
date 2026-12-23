import * as THREE from 'three';
import lighting from './lighting_threejs.json';
import { brightenLabExterior, refineLabSurface, setLabTone, visualStage } from './labSurfaces';

export const EQUIPMENT_VISUAL_SCALE = 1.25;
export type LabLightingMode = 'normal' | 'tarde';

export function labEnvironmentFile(mode: LabLightingMode): string {
  return mode === 'tarde' ? 'luz/tarde/entorno.hdr' : lighting.environment.file;
}
const { left, right, rear, front } = lighting.bounds;
export const LAB_BOUNDS = {
  minX: left * EQUIPMENT_VISUAL_SCALE, maxX: right * EQUIPMENT_VISUAL_SCALE,
  minZ: rear * EQUIPMENT_VISUAL_SCALE, maxZ: front * EQUIPMENT_VISUAL_SCALE,
};

export function lightLab(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  panorama: THREE.DataTexture,
  mode: LabLightingMode,
) {
  setLabTone(renderer);
  if (mode === 'tarde') {
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.toneMappingExposure = 1.5;
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromEquirectangular(panorama);
  pmrem.dispose();
  scene.environment = environment.texture;
  scene.environmentIntensity = lighting.environment.intensity;

  return environment;
}

const atlases = ['piso', 'muros', 'techo', 'utileria', 'herrajes', 'red', 'tanques', 'medida'] as const;
const sharedMaps = ['rugosidad', 'exterior'] as const;
type LabMaps = Record<typeof atlases[number] | typeof sharedMaps[number], THREE.Texture>
  & { tubos?: THREE.Texture };

export async function loadLabMaps(root: string, mode: LabLightingMode): Promise<LabMaps> {
  const loader = new THREE.TextureLoader();
  const lightmapFolder = mode === 'tarde' ? 'luz/tarde/' : 'luz/';
  const files = [
    ...atlases.map(key => ({ key, file: lightmapFolder + key + '.png', lightmap: true })),
    { key: 'rugosidad', file: 'luz/rugosidad.png', lightmap: false },
    { key: 'exterior', file: 'luz/exterior.jpg', lightmap: false },
  ];
  if (mode === 'normal') files.push({ key: 'tubos', file: 'luz/tubos.png', lightmap: false });
  const results = await Promise.allSettled(files.map(async ({ key, file, lightmap }) => {
    const texture = await loader.loadAsync(root + file);
    texture.name = key;
    // GLTFLoader already uses glTF's upper-left UV origin.
    texture.flipY = key === 'exterior';
    if (key !== 'rugosidad') texture.colorSpace = THREE.SRGBColorSpace;
    if (lightmap) texture.channel = 1;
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
  environment: THREE.Texture, anisotropy: number, mode: LabLightingMode,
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
    if (object.name.startsWith('VALVE_')) return;
    const key = material.name.replace(/^(LAB_|IQO071_)/, '') as typeof atlases[number];
    if (!atlases.includes(key) || !object.geometry.hasAttribute('uv1')) {
      throw new Error('Falta el segundo UV en ' + object.name);
    }
    lit.add(key);
    material.lightMap = maps[key];
    // Cycles stores diffuse outgoing radiance for white albedo. Restore the
    // PNG headroom in finish_lightmaps.py and compensate Three's Lambert 1/π factor.
    material.lightMapIntensity = (group === room && key !== 'piso' ? 12 : 4) * Math.PI;
    if (mode === 'tarde' && key === 'medida') {
      // Pale instrument boards remain legible in deep shadow. The printed
      // graduations stay dark because the fill follows the existing albedo.
      material.emissiveMap = material.map;
      material.emissive.setScalar(.055);
    }
    if (visualStage >= 1) {
      const ambient = { piso: .12, muros: .035, techo: .025, tanques: .23, red: .24, herrajes: .15 };
      if (key in ambient) {
        material.envMap = environment;
        material.envMapIntensity = mode === 'tarde' && key === 'tanques'
          ? .48 : ambient[key as keyof typeof ambient];
        material.lightMapIntensity *= group === room ? .91 : .94;
        refineLabSurface(material, key, EQUIPMENT_VISUAL_SCALE);
      }
    }
    if (group === room) {
      material.fog = false;
      if (material.map) material.map.anisotropy = Math.min(8, anisotropy);
      if (key === 'muros' || key === 'piso') {
        material.envMap = environment;
        if (visualStage === 0) material.envMapIntensity = key === 'piso' ? .26 : .075;
        if (key === 'piso') {
          material.roughness = visualStage >= 6 ? .84 : 1;
          if (visualStage >= 6) material.envMapIntensity = .30;
          material.roughnessMap = maps.rugosidad;
          if (material.map) material.map.anisotropy = anisotropy;
          material.roughnessMap.anisotropy = anisotropy;
          material.lightMap.anisotropy = anisotropy;
        }
      } else if (key === 'techo') {
        material.emissiveMap = maps.tubos ?? null;
        if (maps.tubos) material.emissive.setRGB(5, 4.44, 3.88);
        if (visualStage === 0) material.envMapIntensity = 0;
        material.envMap = environment;
      } else if (key === 'utileria' || visualStage === 0) {
        // Hardware and accessories already include their full lighting.
        object.material = new THREE.MeshBasicMaterial({
          name: material.name, map: material.map, lightMap: material.lightMap,
          lightMapIntensity: material.lightMapIntensity, fog: false,
        });
        material.dispose();
      }
    }
  });
  if (lit.size !== atlases.length) throw new Error('Faltan atlas de luz del laboratorio.');
  const outside = new THREE.Mesh(
    new THREE.SphereGeometry(19, 48, 24),
    new THREE.MeshBasicMaterial({ map: maps.exterior, side: THREE.BackSide, fog: false, toneMapped: false }),
  );
  const { left, right, rear, front } = lighting.bounds;
  outside.position.set((left + right) / 2, 1.6, (rear + front) / 2);
  outside.renderOrder = 10;
  brightenLabExterior(outside.material);
  outside.raycast = () => {};
  room.add(outside);
}
