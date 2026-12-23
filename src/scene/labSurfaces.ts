import * as THREE from 'three';
import lighting from './lighting_threejs.json';

// The production build always uses the full revision. Vite enables intermediate
// stages only in the separate build used for the fixed-camera comparisons.
const review = import.meta.env.VITE_LAB_VISUAL_REVIEW === '1'
  ? new URLSearchParams(location.search)
  : null;
export const visualStage = Number(review?.get('stage') ?? 6);

export function setLabTone(renderer: THREE.WebGLRenderer) {
  const mode = review?.get('tone') ?? 'aces';
  renderer.toneMapping = visualStage === 0 || mode === 'agx' ? THREE.AgXToneMapping
    : mode === 'neutral' ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = visualStage === 0 ? lighting.exposure
    : mode === 'agx' ? 1.18 : mode === 'neutral' ? 0.78 : 1.04;
}

// Keep the thin terrazzo skirting at its original height, using a lower
// amplitude, finer aggregate in room coordinates instead of the old atlas.
const skirting = `
  // Three times the original Blender granite scale of 215 cells/m.
  const float grainScale = 645.0;
  vec3 grainCell = floor(labPosition * grainScale);
  float grain = fract(sin(dot(grainCell, vec3(12.9898, 78.233, 45.164))) * 43758.5453);
  float fade = 1.0 - smoothstep(0.55, 1.5, max(length(dFdx(labPosition)), length(dFdy(labPosition))) * grainScale);
  vec3 aggregate = vec3(0.079, 0.084, 0.080) + (grain - 0.5) * 0.038 * fade;
  diffuseColor.rgb = mix(diffuseColor.rgb, aggregate, 1.0 - step(0.161, labPosition.y));
`;

// Select the painted surfaces by the dark green/gray base color of the
// existing atlases. Brass fittings, bare galvanized panels and hardware keep
// their maps. Preserve the normal map and a small amount of color variation.
const paint = (pipe: boolean) => `
  float baseLuma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  float isPaint = (1.0 - smoothstep(${pipe ? '0.15, 0.32' : '0.065, 0.23'}, baseLuma))
    * (1.0 - smoothstep(0.011, 0.045, diffuseColor.r - diffuseColor.g));
  diffuseColor.rgb = mix(diffuseColor.rgb, ${pipe ? 'vec3(0.025, 0.038, 0.036)' : 'vec3(0.023, 0.028, 0.027)'} + baseLuma * 0.052, isPaint);
`;

const smoothContact = `
  float contactFalloff(vec2 offset, vec2 size) {
    return 1.0 - smoothstep(0.12, 1.0, length(offset / size));
  }
`;

const wallContacts = `
  // Centres and elevations are the locations of the modeled wall anchors.
  float anchorX = abs(labPosition.x - 0.56);
  ${[2.28, 4.43, 6.26, 8.37, 10.7, 12.97].map(x => `anchorX = min(anchorX, abs(labPosition.x - ${x}));`).join('\n')}
  float anchorY = min(abs(labPosition.y - 0.98), abs(labPosition.y - 1.62));
  float rearAnchor = contactFalloff(vec2(anchorX, anchorY + 0.023), vec2(0.132, 0.123))
    * (1.0 - smoothstep(0.035, 0.13, abs(labPosition.z - ${lighting.bounds.rear})));
  float endAnchor = contactFalloff(vec2(labPosition.z - 1.78,
      min(abs(labPosition.y - 1.15), abs(labPosition.y - 1.45))),
      vec2(0.135, 0.115))
    * (1.0 - smoothstep(0.03, 0.12, abs(labPosition.x - ${lighting.bounds.right})));
  diffuseColor.rgb *= 1.0 - 0.36 * max(rearAnchor, endAnchor);
`;

const floorContacts = `
  vec2 footOffset = abs(labPosition.xz - vec2(-0.843, -0.003)) - vec2(0.307);
  float feet = contactFalloff(footOffset, vec2(0.13, 0.116));
  float eyewash = contactFalloff(labPosition.xz - vec2(${lighting.bounds.right - .35}, 3.24), vec2(0.19, 0.19));
  vec2 door = labPosition.xz - vec2(${lighting.bounds.right - .135}, ${lighting.bounds.front - 1.86});
  float sill = (1.0 - smoothstep(0.017, 0.18, abs(door.x))) * (1.0 - smoothstep(0.87, 1.03, abs(door.y)));
  diffuseColor.rgb *= 1.0 - max(max(0.60 * feet, 0.47 * eyewash), 0.46 * sill);
`;

export function refineLabSurface(material: THREE.MeshStandardMaterial, surface: string, scale: number) {
  const floor = surface === 'piso';
  const walls = surface === 'muros';
  const painted = visualStage >= 4 && ['red', 'tanques', 'herrajes'].includes(surface);
  const baseboard = walls && visualStage >= 3;
  const contacts = (floor || walls) && visualStage >= 5;
  const boxProjection = floor && visualStage >= 6;
  const needsRoomPosition = baseboard || contacts || boxProjection;
  const useBakedDiffuse = ['piso', 'muros', 'techo', 'tanques', 'red', 'herrajes'].includes(surface);
  if (visualStage < 1 || !useBakedDiffuse) return;

  material.customProgramCacheKey = () => `lab-surface-${surface}-${visualStage}`;
  material.onBeforeCompile = shader => {
    if (needsRoomPosition) {
      shader.vertexShader = 'varying vec3 labPosition;\n' + shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        labPosition = (modelMatrix * vec4(transformed, 1.0)).xyz / ${scale.toFixed(4)};`,
      );
      shader.fragmentShader = 'varying vec3 labPosition;\n' + shader.fragmentShader;
    }
    if (contacts) shader.fragmentShader = smoothContact + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        ${baseboard ? skirting : ''}
        ${painted ? paint(surface === 'red') : ''}
        ${contacts ? (floor ? floorContacts : wallContacts) : ''}`)
      .replace('#include <lights_fragment_maps>', THREE.ShaderChunk.lights_fragment_maps
        .replace('iblIrradiance += getIBLIrradiance( geometryNormal );', ''));

    if (painted) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.41, isPaint);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - 0.96 * isPaint;');
    }

    if (boxProjection) {
      const b = lighting.bounds;
      const center = lighting.environment.position.join(', ');
      shader.fragmentShader = shader.fragmentShader.replace('#include <envmap_physical_pars_fragment>',
        THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
          'reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );',
          `reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );
          vec3 roomMin = vec3(${b.left}, 0.0, ${b.rear});
          vec3 roomMax = vec3(${b.right}, ${b.top}, ${b.front});
          vec3 safeDir = mix(vec3(-1.0), vec3(1.0), step(0.0, reflectVec)) * max(abs(reflectVec), vec3(0.0001));
          vec3 tExit = (mix(roomMin, roomMax, step(0.0, safeDir)) - labPosition) / safeDir;
          vec3 hit = labPosition + max(0.0, min(tExit.x, min(tExit.y, tExit.z))) * reflectVec;
          reflectVec = normalize(hit - vec3(${center}));`,
        ));
    }
  };
}

export function brightenLabExterior(material: THREE.MeshBasicMaterial) {
  if (visualStage < 2) return;
  material.customProgramCacheKey = () => 'lab-exterior';
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>',
      `vec3 exterior = texture2D(map, vMapUv, 2.5).rgb;
      diffuseColor.rgb = min(vec3(1.0), exterior * 1.32 + vec3(0.29, 0.32, 0.35));`);
  };
}
