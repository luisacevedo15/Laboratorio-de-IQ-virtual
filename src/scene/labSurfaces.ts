import * as THREE from 'three';
import lighting from './lighting_threejs.json';

// Select the painted surfaces by the dark green/gray base color of the
// existing atlases. Brass fittings, bare galvanized panels and hardware keep
// their maps. Preserve the normal map and a small amount of color variation.
const paint = `
  float baseLuma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  float isPaint = (1.0 - smoothstep(0.065, 0.23, baseLuma))
    * (1.0 - smoothstep(0.011, 0.045, diffuseColor.r - diffuseColor.g));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.023, 0.028, 0.027) + baseLuma * 0.052, isPaint);
`;

const smoothContact = `
  float contactFalloff(vec2 offset, vec2 size) {
    return 1.0 - smoothstep(0.12, 1.0, length(offset / size));
  }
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
  const bakedPaint = surface === 'red' || surface === 'tanques';
  const painted = surface === 'herrajes';

  material.customProgramCacheKey = () => `lab-surface-${surface}`;
  material.onBeforeCompile = shader => {
    if (floor) {
      shader.vertexShader = 'varying vec3 labPosition;\n' + shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        labPosition = (modelMatrix * vec4(transformed, 1.0)).xyz / ${scale.toFixed(4)};`,
      );
      shader.fragmentShader = 'varying vec3 labPosition;\n' + shader.fragmentShader;
    }
    if (floor) shader.fragmentShader = smoothContact + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        ${painted ? paint : ''}
        ${floor ? floorContacts : ''}`)
      .replace('#include <lights_fragment_maps>', THREE.ShaderChunk.lights_fragment_maps
        .replace('iblIrradiance += getIBLIrradiance( geometryNormal );', ''));

    if (bakedPaint) {
      // Keep the baked wear and zinc pattern. A diffuse component compensates
      // for local area lights absent from the single reflection probe.
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
          metalnessFactor *= ${surface === 'tanques' ? '0.52' : '0.40'};`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = clamp(roughnessFactor, 0.29, 0.53);`);
    }
    if (painted) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.41, isPaint);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - 0.96 * isPaint;');
    }

    if (floor) {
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
