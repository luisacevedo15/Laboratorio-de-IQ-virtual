import * as THREE from 'three';

/**
 * Shared procedural GLSL optical materials & high-resolution LatheGeometry builders
 * for borosilicate glass tubing, Beer-Lambert translucent water, concave 3D water menisci,
 * specular liquid mercury with convex 3D domes, clear water over Hg, optical air bubbles,
 * and internal wet-film sheen.
 *
 * Key optical invariants:
 * 1. Exact Perspective + Orthographic view vector detection via `projectionMatrix[3][3] > 0.5`
 *    so main camera and second-pass OrthographicCamera Loupe (L) render identically.
 * 2. Linear shading ending with `#include <tonemapping_fragment>` and `#include <colorspace_fragment>`
 *    (`toneMapped: true`) so main viewport and Loupe RenderTarget have 1:1 color & brightness parity.
 * 3. Zero external textures, zero `.hdr`/`.glb` files, zero milky `transmission` passes.
 * 4. Strict zero-bias datum calibration:
 *    - Water concave meniscus: bottom interior tangent at local `y = 0` (`y_world = h_phys`).
 *    - Mercury convex meniscus: top dome apex at local `y = 0` (`y_world = h_phys`).
 */

export interface OpticalUniformBank {
  uTime: { value: number };
  uFlowIntensity: { value: number };
}

export function createOpticalUniformBank(): OpticalUniformBank {
  return {
    uTime: { value: 0 },
    uFlowIntensity: { value: 0 },
  };
}

/** Shared GLSL snippet computing exact view direction for both Perspective and Orthographic cameras */
const GLSL_VIEW_DIR_HELPER = /* glsl */ `
vec3 computeViewDir(vec3 viewPos) {
  return isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(-viewPos);
}
`;

// ============================================================================
// 1. THICK-WALLED BOROSILICATE GLASS SHADER (OUTER + SUBTLE INNER WALL PASS)
// ============================================================================

export function createBorosilicateGlassMaterials(uniforms: OpticalUniformBank): {
  outer: THREE.ShaderMaterial;
  inner: THREE.ShaderMaterial;
} {
  const vertexShader = /* glsl */ `
    varying vec3 vViewNormal;
    varying vec3 vViewPos;
    varying vec3 vWorldPos;
    varying vec2 vUv;

    void main() {
      vUv = uv;
      vViewNormal = normalize(normalMatrix * normal);
      vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
      vViewPos = mvPos.xyz;
      vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
      gl_Position = projectionMatrix * mvPos;
    }
  `;

  // Outer borosilicate wall: crisp dark slate-blue Fresnel edges, subtle double-wall refraction line,
  // ultra-clear center (0.04-0.07 opacity), and two fine asymmetric fluorescent ceiling reflections.
  const outer = new THREE.ShaderMaterial({
    uniforms: {
      uTime: uniforms.uTime,
      uEdgeDark: { value: new THREE.Color(0x2f3e4a) },
      uEdgeMid: { value: new THREE.Color(0x4d6070) },
      uGlassTint: { value: new THREE.Color(0xdce8f0) },
      uFluoroColor: { value: new THREE.Color(0xf2f8ff) },
    },
    vertexShader,
    fragmentShader: /* glsl */ `
      uniform vec3 uEdgeDark;
      uniform vec3 uEdgeMid;
      uniform vec3 uGlassTint;
      uniform vec3 uFluoroColor;

      varying vec3 vViewNormal;
      varying vec3 vViewPos;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      ${GLSL_VIEW_DIR_HELPER}

      void main() {
        vec3 N = normalize(vViewNormal);
        vec3 V = computeViewDir(vViewPos);
        float NdotV = clamp(dot(N, V), 0.0, 1.0);

        // Outer glass wall Fresnel contour (crisp dark borosilicate edge, near-invisible center)
        float fresnel = pow(1.0 - NdotV, 2.55);
        float outerRim = smoothstep(0.42, 0.08, NdotV);
        // Subtle second internal refraction peak inside the glass wall thickness
        float innerRefractLine = exp(-pow((NdotV - 0.34) / 0.065, 2.0));

        // Two fine asymmetric vertical fluorescent tube reflections (left stronger, right very subtle)
        // Computed from view-space horizontal normal so they work smoothly on both straight tubes and U-bends
        float leftFluoro = exp(-pow((N.x + 0.38) / 0.062, 2.0)) * smoothstep(0.18, 0.55, NdotV);
        float rightFluoro = exp(-pow((N.x - 0.52) / 0.075, 2.0)) * smoothstep(0.16, 0.50, NdotV);
        float ceilingMod = 0.88 + 0.12 * sin(vWorldPos.y * 5.2 + 0.6);

        vec3 wallColor = mix(uGlassTint, uEdgeMid, smoothstep(0.08, 0.55, fresnel));
        wallColor = mix(wallColor, uEdgeDark, outerRim * 0.82);
        wallColor = mix(wallColor, uEdgeMid * 1.15, innerRefractLine * 0.42);

        float specStrength = (leftFluoro * 0.42 + rightFluoro * 0.14) * ceilingMod;
        vec3 finalColor = mix(wallColor, uFluoroColor, clamp(specStrength * 1.65, 0.0, 0.92));

        // Ultra-clear center (~0.045) so scale graduations & meniscus stay razor-sharp
        float alpha = 0.045
          + fresnel * 0.44
          + outerRim * 0.24
          + innerRefractLine * 0.11
          + specStrength * 0.32;

        gl_FragColor = vec4(finalColor, clamp(alpha, 0.0, 0.78));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    toneMapped: true,
  });

  // Subtle inner borosilicate wall pass: gives unmistakable hollow thick-walled tube depth
  // without fogging the center or covering the meniscus.
  const inner = new THREE.ShaderMaterial({
    uniforms: {
      uInnerRim: { value: new THREE.Color(0x3a4d5c) },
      uInnerHighlight: { value: new THREE.Color(0xcfe0ec) },
    },
    vertexShader,
    fragmentShader: /* glsl */ `
      uniform vec3 uInnerRim;
      uniform vec3 uInnerHighlight;

      varying vec3 vViewNormal;
      varying vec3 vViewPos;

      ${GLSL_VIEW_DIR_HELPER}

      void main() {
        vec3 N = normalize(vViewNormal);
        vec3 V = computeViewDir(vViewPos);
        float NdotV = clamp(dot(N, V), 0.0, 1.0);

        // Only visible near the inner wall grazing boundary (center alpha = 0.0)
        float innerWall = smoothstep(0.42, 0.06, NdotV);
        float thinGlint = exp(-pow((N.x + 0.58) / 0.08, 2.0)) * innerWall;
        vec3 col = mix(uInnerRim, uInnerHighlight, thinGlint * 0.55);
        float alpha = innerWall * 0.26 + thinGlint * 0.08;

        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.38));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    toneMapped: true,
  });

  return { outer, inner };
}

// ============================================================================
// 2. TRANSLUCENT BEER-LAMBERT WATER COLUMN SHADER (PIEZOS, AFORO, ELEV. TANK)
// ============================================================================

export function createWaterColumnMaterial(uniforms: OpticalUniformBank): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: uniforms.uTime,
      uFlowIntensity: uniforms.uFlowIntensity,
      uCenterColor: { value: new THREE.Color(0x5bb5f0) },
      uMidColor: { value: new THREE.Color(0x1668b2) },
      uEdgeColor: { value: new THREE.Color(0x0b437a) },
      uContactDark: { value: new THREE.Color(0x072b52) },
      uContactGlint: { value: new THREE.Color(0xa6ddff) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vViewNormal;
      varying vec3 vViewPos;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      void main() {
        vUv = uv;
        vViewNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = mvPos.xyz;
        vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uFlowIntensity;
      uniform vec3 uCenterColor;
      uniform vec3 uMidColor;
      uniform vec3 uEdgeColor;
      uniform vec3 uContactDark;
      uniform vec3 uContactGlint;

      varying vec3 vViewNormal;
      varying vec3 vViewPos;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      ${GLSL_VIEW_DIR_HELPER}

      void main() {
        vec3 N = normalize(vViewNormal);
        vec3 V = computeViewDir(vViewPos);
        float NdotV = clamp(dot(N, V), 0.0, 1.0);

        // Optical Beer-Lambert curved cylinder absorption:
        // Brighter luminous cyan-blue core along the axis, richer deep blue toward inner glass wall.
        float edgeFactor = pow(1.0 - NdotV, 1.55);
        vec3 bodyColor = mix(uCenterColor, uMidColor, smoothstep(0.06, 0.62, edgeFactor));
        bodyColor = mix(bodyColor, uEdgeColor, smoothstep(0.45, 0.96, edgeFactor));

        // Subtle warm/luminous backlit core boost along the vertical center axis
        float coreGlow = pow(NdotV, 2.2);
        bodyColor = mix(bodyColor, bodyColor * 1.18, coreGlow * 0.45);

        // Liquid-glass interface contact darkening + crisp refractive vertical glint near wall
        float contactShadow = smoothstep(0.30, 0.04, NdotV);
        bodyColor = mix(bodyColor, uContactDark, contactShadow * 0.55);
        float contactGlint = exp(-pow((NdotV - 0.28) / 0.055, 2.0)) * smoothstep(-0.8, 0.3, -N.x);
        bodyColor = mix(bodyColor, uContactGlint, contactGlint * 0.32);

        // Subtle meniscus under-shadow right below the open top edge of the cylinder
        float topShade = smoothstep(0.92, 1.0, vUv.y);
        bodyColor = mix(bodyColor, uContactDark, topShade * 0.24);

        // Very subtle living optical shimmer only when flow is active (0 at rest)
        float shimmer = uFlowIntensity * 0.03 * sin(vWorldPos.y * 42.0 - uTime * 5.0 + N.x * 4.0);
        bodyColor += vec3(shimmer * 0.4, shimmer * 0.7, shimmer);

        // Translucent center (~0.62) for clean glass-water volume read; denser walls (~0.90) for crisp borders
        float alpha = mix(0.60, 0.90, smoothstep(0.05, 0.92, edgeFactor));
        alpha = clamp(alpha + contactShadow * 0.06, 0.0, 0.94);

        gl_FragColor = vec4(bodyColor, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    toneMapped: true,
  });
}

// ============================================================================
// 3. REALISTIC 3D CONCAVE WATER MENISCUS (LATHEGEOMETRY + OPTICAL SHADER)
// ============================================================================

/**
 * Builds a high-resolution 3D concave capillary meniscus (64 radial segments)
 * with exact datum calibration:
 * - Bottom interior tangent point at `(r = 0, y = 0)` -> `y_world === h_phys` (0.00 cm bias)
 * - Exponential Young-Laplace rise to `(r = radius, y = +capHeightM)`
 * - Short vertical outer perimeter skirt descending to `y = -skirtDropM` at `r = radius`
 *   to overlap the open-ended water cylinder seamlessly from every viewing angle.
 */
export function createConcaveMeniscusGeometry(
  radius: number,
  capHeightM: number,
  radialSegments = 64,
): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  const curveSteps = 22;
  const k = 3.8; // Realistic sharp borosilicate capillary curve (flat bottom, steep glass climb)
  const denom = Math.exp(k) - 1.0 - k;

  // Start strictly at bottom center (tiny non-zero r avoids degenerate pole normals)
  for (let i = 0; i <= curveSteps; i++) {
    const t = i / curveSteps;
    const r = Math.max(0.00008, radius * t);
    const rise = (Math.exp(k * t) - 1.0 - k * t) / denom;
    const y = capHeightM * rise;
    pts.push(new THREE.Vector2(r, y));
  }

  // Tiny rounded outer lip + vertical outer perimeter skirt overlapping open cylinder top seamlessly
  const skirtDropM = Math.max(0.00045, capHeightM * 0.35);
  pts.push(new THREE.Vector2(radius, capHeightM * 0.72));
  pts.push(new THREE.Vector2(radius, 0.0));
  pts.push(new THREE.Vector2(radius, -skirtDropM));

  const geo = new THREE.LatheGeometry(pts, radialSegments);
  geo.computeVertexNormals();
  return geo;
}

export function createWaterMeniscusMaterial(
  capHeightM: number,
  radius: number,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uCapHeight: { value: Math.max(0.0005, capHeightM) },
      uRadius: { value: Math.max(0.001, radius) },
      uTirLineColor: { value: new THREE.Color(0x082847) },
      uDeepWater: { value: new THREE.Color(0x0d477e) },
      uBodyWater: { value: new THREE.Color(0x2a86d1) },
      uCrescentColor: { value: new THREE.Color(0xdcf1ff) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vViewNormal;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;

      void main() {
        vLocalPos = position;
        vViewNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uCapHeight;
      uniform float uRadius;
      uniform vec3 uTirLineColor;
      uniform vec3 uDeepWater;
      uniform vec3 uBodyWater;
      uniform vec3 uCrescentColor;

      varying vec3 vViewNormal;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;

      ${GLSL_VIEW_DIR_HELPER}

      void main() {
        vec3 N = normalize(vViewNormal);
        if (!gl_FrontFacing) N = -N;
        vec3 V = computeViewDir(vViewPos);
        float NdotV = clamp(dot(N, V), 0.0, 1.0);

        float rFrac = clamp(length(vLocalPos.xz) / uRadius, 0.0, 1.0);
        float yNorm = vLocalPos.y / uCapHeight; // 0.0 = exact bottom datum (h_phys), 1.0 = top capillary lip, <0 = outer skirt

        // Outer perimeter skirt below y = 0 blends seamlessly into the water cylinder wall
        if (yNorm < -0.02) {
          float edgeF = pow(1.0 - NdotV, 1.55);
          vec3 skirtCol = mix(uBodyWater, uDeepWater, smoothstep(0.1, 0.85, edgeF));
          float skirtFade = smoothstep(-0.36, -0.02, yNorm);
          gl_FragColor = vec4(skirtCol, 0.78 * skirtFade);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          return;
        }

        // 1. Razor-sharp thin dark TIR tangent line at the exact bottom (yNorm == 0 -> y == h_phys)
        //    High visual contrast so the student reads the exact 0.1 cm graduation without ambiguity.
        float bottomBand = exp(-pow((yNorm - 0.03) / 0.16, 2.0)) * smoothstep(0.98, 0.15, rFrac);
        float grazingTir = pow(1.0 - NdotV, 1.45);

        // 2. Subtle bright silvery-cyan overhead reflection crescent just above the bottom tangent
        float crescentBand = exp(-pow((yNorm - 0.36) / 0.22, 2.0)) * smoothstep(0.95, 0.20, rFrac);
        vec3 Ltop = normalize(vec3(-0.22, 0.86, 0.46));
        vec3 H = normalize(Ltop + V);
        float spec = pow(clamp(dot(N, H), 0.0, 1.0), 28.0);

        // 3. Crisp dark blue capillary "ears" hugging the inner borosilicate glass wall
        float earRegion = smoothstep(0.66, 0.99, rFrac) * smoothstep(0.08, 0.72, yNorm);
        float topLipFeather = smoothstep(1.02, 0.82, yNorm);

        // Compose color: dark TIR bottom line -> luminous curved liquid film -> deep capillary wall contact
        vec3 col = mix(uBodyWater, uDeepWater, 0.45 + 0.55 * earRegion);
        col = mix(col, uCrescentColor, clamp(crescentBand * 0.56 + spec * 0.65, 0.0, 0.88));
        col = mix(col, uTirLineColor, clamp(bottomBand * (0.78 + 0.22 * grazingTir) + earRegion * 0.42, 0.0, 0.98));

        // Tight alpha profile: crisp opaque dark datum line & capillary wall contact, delicate liquid film above
        float alpha = 0.24
          + bottomBand * 0.74
          + earRegion * 0.58
          + crescentBand * 0.28
          + spec * 0.22;
        alpha *= topLipFeather;

        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.96));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: true,
  });
}

// ============================================================================
// 4. PROCEDURAL LIQUID MERCURY SHADER & CONVEX 3D DOME (VENTURI U-TUBE)
// ============================================================================

/**
 * Builds a high-resolution 3D convex mercury meniscus dome (64 radial segments)
 * with exact datum calibration and C1 vertical-tangent continuity to the straight Hg column:
 * - Apex sits strictly at `(r = 0, y = 0)` -> `y_world === h_phys` (0.00 cm bias)
 * - Dome curves downward with contact angle > 90° to `(r = radius, y = -domeHeightM)`
 *   with a strictly vertical outer tangent so normals match the open cylinder wall seamlessly.
 * - Tiny vertical overlap skirt below `-domeHeightM` prevents any micro-seam.
 */
export function createConvexHgMeniscusGeometry(
  radius: number,
  domeHeightM: number,
  radialSegments = 64,
): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 26;

  // Traverse from outer bottom skirt upward to apex so outward normals face +Y/+R (FrontSide)
  const overlapM = Math.max(0.0003, domeHeightM * 0.16);
  pts.push(new THREE.Vector2(radius, -domeHeightM - overlapM));

  for (let i = steps; i >= 0; i--) {
    const theta = (i / steps) * (Math.PI * 0.5); // π/2 (outer shoulder) -> 0 (top apex)
    const sinT = Math.sin(theta);
    const cosT = Math.max(0, Math.cos(theta));
    const r = Math.max(0.00008, radius * sinT);
    // Slightly fuller metallic crown with steep high-surface-tension shoulder roll-off
    const y = -domeHeightM * (1.0 - Math.pow(cosT, 0.78));
    pts.push(new THREE.Vector2(r, y));
  }

  const geo = new THREE.LatheGeometry(pts, radialSegments);
  geo.computeVertexNormals();
  return geo;
}

export interface MercuryMaterialOptions {
  isDome?: boolean;
  isColumn?: boolean;
  domeHeightM?: number;
  radiusM?: number;
  bendBottomWorldY?: number;
}

/**
 * Procedural completely opaque liquid-metal mirror shader for Mercury (Hg).
 * Shared seamlessly across the continuous bottom U-bend, straight vertical legs,
 * and convex meniscus domes so there is ZERO material seam anywhere along the U-tube.
 */
export function createMercuryMaterial(options: MercuryMaterialOptions = {}): THREE.ShaderMaterial {
  const isDome = options.isDome ? 1.0 : 0.0;
  const isColumn = options.isColumn ? 1.0 : 0.0;
  const domeHeightM = Math.max(0.0005, options.domeHeightM ?? 0.00206);
  const radiusM = Math.max(0.001, options.radiusM ?? 0.007);
  const bendBottomWorldY = options.bendBottomWorldY ?? 1.65;

  return new THREE.ShaderMaterial({
    uniforms: {
      uIsDome: { value: isDome },
      uIsColumn: { value: isColumn },
      uDomeHeight: { value: domeHeightM },
      uRadius: { value: radiusM },
      uBendBottomY: { value: bendBottomWorldY },
      uEdgeBlack: { value: new THREE.Color(0x0d1218) },
      uDeepGraphite: { value: new THREE.Color(0x1a222b) },
      uLeadDark: { value: new THREE.Color(0x46525e) },
      uSilverMid: { value: new THREE.Color(0x7b8997) },
      uLampHighlight: { value: new THREE.Color(0xeef4fa) },
      uCounterStripe: { value: new THREE.Color(0x8899aa) },
      uApexSilhouette: { value: new THREE.Color(0x0b0f14) },
      uGrooveShadow: { value: new THREE.Color(0x090d12) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vViewNormal;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      void main() {
        vUv = uv;
        vLocalPos = position;
        vViewNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = mvPos.xyz;
        vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uIsDome;
      uniform float uIsColumn;
      uniform float uDomeHeight;
      uniform float uRadius;
      uniform float uBendBottomY;

      uniform vec3 uEdgeBlack;
      uniform vec3 uDeepGraphite;
      uniform vec3 uLeadDark;
      uniform vec3 uSilverMid;
      uniform vec3 uLampHighlight;
      uniform vec3 uCounterStripe;
      uniform vec3 uApexSilhouette;
      uniform vec3 uGrooveShadow;

      varying vec3 vViewNormal;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      ${GLSL_VIEW_DIR_HELPER}

      void main() {
        vec3 N = normalize(vViewNormal);
        vec3 V = computeViewDir(vViewPos);
        float NdotV = clamp(dot(N, V), 0.0, 1.0);
        vec3 R = reflect(-V, N);

        // High-contrast synthetic laboratory reflection environment:
        // Deep graphite/near-black grazing edges -> satin lead-silver core -> crisp primary vertical lamp band.
        vec3 baseMetal = mix(uEdgeBlack, uDeepGraphite, smoothstep(0.06, 0.30, NdotV));
        baseMetal = mix(baseMetal, uLeadDark, smoothstep(0.24, 0.62, NdotV));
        baseMetal = mix(baseMetal, uSilverMid, smoothstep(0.55, 0.96, NdotV) * 0.82);

        // Primary crisp vertical metallic reflection stripe (lab window / fluorescent light, left-of-center)
        float primaryBand = exp(-pow((R.x + 0.34) / 0.145, 2.0)) * smoothstep(0.14, 0.45, NdotV);
        float primaryCore = exp(-pow((R.x + 0.34) / 0.062, 2.0)) * smoothstep(0.22, 0.55, NdotV);
        // Subtle blue-gray secondary counter-stripe on right side
        float secondaryBand = exp(-pow((R.x - 0.52) / 0.16, 2.0)) * smoothstep(0.16, 0.50, NdotV);

        // Dark vertical reflection gap right beside the bright stripe for true liquid-chrome realism
        float darkContrastBand = exp(-pow((R.x - 0.08) / 0.18, 2.0)) * smoothstep(0.15, 0.65, NdotV);

        vec3 col = baseMetal;
        col = mix(col, uDeepGraphite, darkContrastBand * 0.46);
        col = mix(col, uCounterStripe, secondaryBand * 0.46);
        col = mix(col, uLampHighlight * 0.88, primaryBand * 0.72);
        col = mix(col, uLampHighlight, primaryCore * 0.68);

        // Subtle ambient occlusion near the bottom U-bend curve (for U-bend + lower column base)
        float bendAo = smoothstep(uBendBottomY + 0.055, uBendBottomY - 0.058, vWorldPos.y);
        col = mix(col, uEdgeBlack, bendAo * 0.24);

        // Micro ambient shadow right beneath the convex dome shoulder on straight vertical columns
        if (uIsColumn > 0.5) {
          float underMeniscusShadow = smoothstep(0.94, 1.0, vUv.y);
          col = mix(col, uGrooveShadow, underMeniscusShadow * 0.38);
        }

        // Convex meniscus dome optics: reflective metallic crown + ultrafine dark apex silhouette + wall groove
        if (uIsDome > 0.5) {
          float rFrac = clamp(length(vLocalPos.xz) / uRadius, 0.0, 1.0);
          float yNorm = vLocalPos.y / uDomeHeight; // 0.0 = exact apex (h_phys), -1.0 = outer shoulder

          // Overhead concentrated metallic crown highlight slightly offset left-front
          vec3 Lcrown = normalize(vec3(-0.26, 0.84, 0.48));
          vec3 Hcrown = normalize(Lcrown + V);
          float crownSpec = pow(clamp(dot(N, Hcrown), 0.0, 1.0), 20.0);
          float crownSheen = smoothstep(-0.55, -0.02, yNorm) * smoothstep(0.92, 0.10, rFrac);
          col = mix(col, uLampHighlight, clamp(crownSpec * 0.75 + crownSheen * 0.22, 0.0, 0.86));

          // Ultrafine dark grazing silhouette at the very crest so the 0.1 cm tick touching the apex reads instantly
          float apexGrazing = smoothstep(0.38, 0.06, NdotV) * smoothstep(-0.34, -0.01, yNorm);
          col = mix(col, uApexSilhouette, apexGrazing * 0.88);

          // Pronounced dark contact groove where the Hg shoulder curves steeply into the inner glass wall
          float wallGroove = smoothstep(0.76, 0.99, rFrac) * smoothstep(-0.40, -0.96, yNorm);
          col = mix(col, uGrooveShadow, wallGroove * 0.82);
        }

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: false,
    depthWrite: true,
    side: THREE.FrontSide,
    toneMapped: true,
  });
}

// ============================================================================
// 5. ULTRA-CLEAR WATER COLUMN ABOVE MERCURY (VENTURI UPPER LEGS)
// ============================================================================

export function createClearWaterOverHgMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uPaleTint: { value: new THREE.Color(0x9fd6f2) },
      uEdgeTint: { value: new THREE.Color(0x4b89b0) },
      uGlint: { value: new THREE.Color(0xf0f8ff) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vViewNormal;
      varying vec3 vViewPos;

      void main() {
        vViewNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uPaleTint;
      uniform vec3 uEdgeTint;
      uniform vec3 uGlint;

      varying vec3 vViewNormal;
      varying vec3 vViewPos;

      ${GLSL_VIEW_DIR_HELPER}

      void main() {
        vec3 N = normalize(vViewNormal);
        vec3 V = computeViewDir(vViewPos);
        float NdotV = clamp(dot(N, V), 0.0, 1.0);

        float fresnel = pow(1.0 - NdotV, 2.1);
        float leftGlint = exp(-pow((N.x + 0.34) / 0.09, 2.0)) * smoothstep(0.2, 0.6, NdotV);

        vec3 col = mix(uPaleTint, uEdgeTint, fresnel * 0.65);
        col = mix(col, uGlint, leftGlint * 0.45);

        // Very subtle crystal-clear phase (~0.11 center -> ~0.24 edge) contrasting sharply with opaque Hg below
        float alpha = 0.11 + fresnel * 0.14 + leftGlint * 0.08;

        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.30));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    toneMapped: true,
  });
}

// ============================================================================
// 6. OPTICAL AIR BUBBLES (IN HOSES & INSIDE FAULTY PIEZOMETER / HG TUBES)
// ============================================================================

export function createOpticalBubbleMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uRimDark: { value: new THREE.Color(0x0b253e) },
      uBodyGlass: { value: new THREE.Color(0xcceaff) },
      uSpecWhite: { value: new THREE.Color(0xffffff) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vViewNormal;
      varying vec3 vViewPos;

      void main() {
        vViewNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uRimDark;
      uniform vec3 uBodyGlass;
      uniform vec3 uSpecWhite;

      varying vec3 vViewNormal;
      varying vec3 vViewPos;

      ${GLSL_VIEW_DIR_HELPER}

      void main() {
        vec3 N = normalize(vViewNormal);
        vec3 V = computeViewDir(vViewPos);
        float NdotV = clamp(dot(N, V), 0.0, 1.0);

        // Dark refractive TIR rim surrounding a translucent bright air core
        float rim = smoothstep(0.54, 0.12, NdotV);
        vec3 L1 = normalize(vec3(-0.35, 0.72, 0.60));
        vec3 H1 = normalize(L1 + V);
        float spec1 = pow(clamp(dot(N, H1), 0.0, 1.0), 36.0);

        vec3 L2 = normalize(vec3(0.45, -0.42, 0.78));
        vec3 H2 = normalize(L2 + V);
        float spec2 = pow(clamp(dot(N, H2), 0.0, 1.0), 18.0);

        vec3 col = mix(uBodyGlass, uRimDark, rim * 0.90);
        col = mix(col, uSpecWhite, clamp(spec1 * 1.15 + spec2 * 0.35, 0.0, 1.0));

        float alpha = 0.26 + rim * 0.66 + spec1 * 0.45;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.96));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    toneMapped: true,
  });
}

// ============================================================================
// 7. SUBTLE INTERNAL WET FILM / MICRO-DROPLETS ABOVE AFORO WATER LINE
// ============================================================================

export function createWetFilmMaterial(uniforms: OpticalUniformBank): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: uniforms.uTime,
      uSheenColor: { value: new THREE.Color(0xcce6f8) },
      uDropEdge: { value: new THREE.Color(0x285a84) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vViewNormal;
      varying vec3 vViewPos;
      varying vec2 vUv;

      void main() {
        vUv = uv;
        vViewNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSheenColor;
      uniform vec3 uDropEdge;

      varying vec3 vViewNormal;
      varying vec3 vViewPos;
      varying vec2 vUv;

      ${GLSL_VIEW_DIR_HELPER}

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      void main() {
        vec3 N = normalize(vViewNormal);
        vec3 V = computeViewDir(vViewPos);
        float NdotV = clamp(dot(N, V), 0.0, 1.0);

        // Fade smoothly upward from just above the meniscus lip (vUv.y = 0 -> 1)
        float verticalFade = smoothstep(1.0, 0.0, vUv.y) * smoothstep(0.0, 0.14, vUv.y);

        // Subtle procedural micro-condensation droplets inside the tube wall
        vec2 gridUv = vec2(vUv.x * 16.0, vUv.y * 5.0);
        vec2 cellId = floor(gridUv);
        vec2 cellF = fract(gridUv) - 0.5;
        float rnd = hash21(cellId);
        vec2 offset = vec2(rnd - 0.5, fract(rnd * 17.3) - 0.5) * 0.42;
        float d = length(cellF - offset);
        float dropMask = smoothstep(0.18, 0.09, d) * step(0.56, rnd);
        float dropRim = smoothstep(0.21, 0.14, d) * (1.0 - smoothstep(0.14, 0.07, d)) * step(0.56, rnd);

        float wetWall = pow(1.0 - NdotV, 2.0) * 0.12;
        vec3 col = mix(uSheenColor, uDropEdge, dropRim * 0.55);
        float alpha = (wetWall + dropMask * 0.11 + dropRim * 0.14) * verticalFade;

        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.22));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    toneMapped: true,
  });
}
