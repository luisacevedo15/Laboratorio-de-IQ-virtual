import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';

interface DetailLevel {
  geometry: THREE.BufferGeometry;
  error: number;
}

// Each pipe section can be culled independently. A triangle stays whole
// even if it crosses a section boundary.
function splitPipeRun(mesh: THREE.Mesh, original: THREE.BufferGeometry, index: THREE.BufferAttribute) {
  const position = original.getAttribute('position');
  const bins = new Map<number, { indices: number[]; bounds: THREE.Box3 }>();
  const vertex = new THREE.Vector3();
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    const b = index.getX(i + 1);
    const c = index.getX(i + 2);
    const center = (position.getX(a) + position.getX(b) + position.getX(c)) / 3;
    const key = Math.floor(center / 2.5);
    let bin = bins.get(key);
    if (!bin) {
      bin = { indices: [], bounds: new THREE.Box3() };
      bins.set(key, bin);
    }
    bin.indices.push(a, b, c);
    for (const point of [a, b, c]) bin.bounds.expandByPoint(vertex.fromBufferAttribute(position, point));
  }
  if (bins.size < 2) return null;

  return Array.from(bins.values(), ({ indices, bounds }) => {
    const geometry = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(original.attributes)) geometry.setAttribute(name, attribute);
    geometry.setIndex(indices);
    geometry.boundingBox = bounds;
    geometry.boundingSphere = bounds.getBoundingSphere(new THREE.Sphere());
    const section = new THREE.Mesh(geometry, mesh.material);
    section.name = 'STATIC_red_section';
    section.castShadow = mesh.castShadow;
    section.receiveShadow = mesh.receiveShadow;
    section.renderOrder = mesh.renderOrder;
    section.layers.mask = mesh.layers.mask;
    return section;
  });
}

// The originals stay in the GLB and are always used for close-ups and raycasts.
export async function prepareBenchDetail(bench: THREE.Group) {
  const supported = MeshoptSimplifier.supported &&
    await MeshoptSimplifier.ready.then(() => true, () => false);
  const entries: Array<{
    mesh: THREE.Mesh;
    original: THREE.BufferGeometry;
    bounds: THREE.Box3;
    levels: DetailLevel[];
    originalRaycast: THREE.Mesh['raycast'];
  }> = [];
  const cameraPosition = new THREE.Vector3();
  const worldBounds = new THREE.Box3();
  const sections: THREE.Mesh[] = [];
  let unsplit: THREE.Mesh | undefined;

  if (supported) bench.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || !/^(STATIC_|VALVE_)/.test(object.name)) return;
    const original: THREE.BufferGeometry = object.geometry;
    const { position, normal, uv } = original.attributes;
    const index = original.index;
    if (!index || index.count < 3000 || original.groups.length > 0 ||
      !(position instanceof THREE.BufferAttribute) || !(position.array instanceof Float32Array) ||
      !normal || !uv) return;

    if (object.name === 'STATIC_red') {
      const chunks = splitPipeRun(object, original, index);
      if (chunks) {
        unsplit = object;
        sections.push(...chunks);
        // Keep the parent transform and substitute sections only for drawing and picking.
        original.setDrawRange(0, 0);
        object.add(...chunks);
        return;
      }
    }

    const indices = new Uint32Array(index.array);
    const attributes = new Float32Array(5 * position.count);
    for (let i = 0; i < position.count; i++) {
      const offset = 5 * i;
      attributes[offset] = normal.getX(i);
      attributes[offset + 1] = normal.getY(i);
      attributes[offset + 2] = normal.getZ(i);
      attributes[offset + 3] = uv.getX(i);
      attributes[offset + 4] = uv.getY(i);
    }
    if (!original.boundingSphere) original.computeBoundingSphere();
    if (!original.boundingBox) original.computeBoundingBox();
    const bounds = original.boundingBox!;
    const levels: DetailLevel[] = [];
    for (const tolerance of [0.001, 0.003, 0.008, 0.02]) {
      const [simplified, error] = MeshoptSimplifier.simplifyWithAttributes(
        indices, position.array, 3, attributes, 5, [0.3, 0.3, 0.3, 0.8, 0.8],
        null, 0, tolerance, ['LockBorder', 'ErrorAbsolute'],
      );
      const previous = levels.at(-1)?.geometry.index?.count ?? index.count;
      if (simplified.length === 0 || simplified.length > previous * 0.9) continue;
      const geometry = new THREE.BufferGeometry();
      for (const [name, attribute] of Object.entries(original.attributes)) {
        geometry.setAttribute(name, attribute);
      }
      geometry.setIndex(new THREE.BufferAttribute(simplified, 1));
      geometry.boundingBox = bounds.clone();
      geometry.boundingSphere = original.boundingSphere!.clone();
      levels.push({ geometry, error });
    }
    if (!levels.length) return;
    const originalRaycast = object.raycast;
    object.raycast = function (raycaster, hits) {
      const displayGeometry = this.geometry;
      this.geometry = original;
      try {
        originalRaycast.call(this, raycaster, hits);
      } finally {
        this.geometry = displayGeometry;
      }
    };
    entries.push({ mesh: object, original, bounds, levels, originalRaycast });
  });

  return {
    update(camera: THREE.PerspectiveCamera, renderHeight: number, fullDetail: boolean) {
      camera.getWorldPosition(cameraPosition);
      const focalPixels = renderHeight * camera.projectionMatrix.elements[5] / 2;
      for (const { mesh, original, bounds, levels } of entries) {
        let geometry = original;
        if (!fullDetail) {
          worldBounds.copy(bounds).applyMatrix4(mesh.matrixWorld);
          const distance = worldBounds.distanceToPoint(cameraPosition);
          const pixelsPerUnit = focalPixels * mesh.matrixWorld.getMaxScaleOnAxis() / Math.max(0.01, distance);
          for (const level of levels) {
            if (level.error * pixelsPerUnit <= 0.65) geometry = level.geometry;
          }
        }
        mesh.geometry = geometry;
      }
    },
    dispose() {
      for (const { mesh, original, levels, originalRaycast } of entries) {
        mesh.geometry = original;
        mesh.raycast = originalRaycast;
        for (const { geometry } of levels) geometry.dispose();
      }
      if (unsplit) {
        unsplit.geometry.setDrawRange(0, Infinity);
        unsplit.remove(...sections);
        for (const section of sections) section.geometry.dispose();
      }
    },
  };
}
