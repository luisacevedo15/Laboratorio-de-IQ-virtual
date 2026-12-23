import * as THREE from 'three';

export const PIEZO_FOCUS_LAYER = 1;

/** Strong background blur while the selected station is drawn at native resolution. */
export class PiezoFocusPass {
  private readonly main = this.createBuffers();
  private readonly loupe = this.createBuffers();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly scene = new THREE.Scene();
  private readonly geometry = new THREE.PlaneGeometry(2, 2);
  private readonly blur = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { sourceMap: { value: null }, stepUv: { value: new THREE.Vector2() } },
    vertexShader: `
      varying vec2 texCoord;
      void main() {
        texCoord = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D sourceMap;
      uniform vec2 stepUv;
      varying vec2 texCoord;
      void main() {
        vec3 color = vec3(0.0);
        float total = 0.0;
        for (int i = -7; i <= 7; ++i) {
          float offset = float(i);
          float weight = exp(-offset * offset / 23.12);
          color += texture2D(sourceMap, texCoord + offset * stepUv).rgb * weight;
          total += weight;
        }
        gl_FragColor = vec4(color / total, 1.0);
      }
    `,
  });
  private readonly present = new THREE.MeshBasicMaterial({ depthTest: false, depthWrite: false });
  private readonly quad = new THREE.Mesh<THREE.PlaneGeometry, THREE.Material>(this.geometry, this.blur);

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.camera.position.z = 0.5;
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  private createBuffers() {
    return {
      image: new THREE.WebGLRenderTarget(1, 1),
      scratch: new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }),
      view: new THREE.Matrix4(),
      projection: new THREE.Matrix4(),
      station: null as THREE.Mesh[] | null,
      updatedAt: -Infinity,
    };
  }

  render(
    scene: THREE.Scene,
    camera: THREE.Camera,
    station: THREE.Mesh[],
    width: number,
    height: number,
    output: THREE.WebGLRenderTarget | null,
  ): void {
    const { renderer } = this;
    const buffers = output ? this.loupe : this.main;
    const w = Math.max(1, Math.round(width / 10));
    const h = Math.max(1, Math.round(height / 10));
    camera.updateMatrixWorld();
    const now = performance.now();
    // Reuse the heavily blurred background between camera changes.
    // Refresh the moving scene periodically while still drawing the reading every frame.
    const refresh = buffers.image.width !== w || buffers.image.height !== h ||
      buffers.station !== station || !buffers.view.equals(camera.matrixWorld) ||
      !buffers.projection.equals(camera.projectionMatrix) || now - buffers.updatedAt >= 120;
    buffers.image.setSize(w, h);
    buffers.scratch.setSize(w, h);
    const cameraLayers = camera.layers.mask;
    const meshLayers = station.map((mesh) => mesh.layers.mask);
    const background = scene.background;
    const autoClear = renderer.autoClear;
    const shadowAutoUpdate = renderer.shadowMap.autoUpdate;
    const target = renderer.getRenderTarget();

    try {
      for (const mesh of station) mesh.layers.set(PIEZO_FOCUS_LAYER);
      renderer.autoClear = true;
      renderer.shadowMap.autoUpdate = false;
      if (refresh) {
        camera.layers.set(0);
        renderer.setRenderTarget(buffers.image);
        renderer.render(scene, camera);

        this.quad.material = this.blur;
        this.blur.uniforms.sourceMap.value = buffers.image.texture;
        this.blur.uniforms.stepUv.value.set(1 / w, 0);
        renderer.setRenderTarget(buffers.scratch);
        renderer.render(this.scene, this.camera);
        this.blur.uniforms.sourceMap.value = buffers.scratch.texture;
        this.blur.uniforms.stepUv.value.set(0, 1 / h);
        renderer.setRenderTarget(buffers.image);
        renderer.render(this.scene, this.camera);

        buffers.view.copy(camera.matrixWorld);
        buffers.projection.copy(camera.projectionMatrix);
        buffers.station = station;
        buffers.updatedAt = now;
      }

      if (!this.present.map) this.present.needsUpdate = true;
      this.present.map = buffers.image.texture;
      this.quad.material = this.present;
      renderer.setRenderTarget(output);
      renderer.render(this.scene, this.camera);

      scene.background = null;
      renderer.autoClear = false;
      renderer.clearDepth();
      camera.layers.set(PIEZO_FOCUS_LAYER);
      renderer.render(scene, camera);
    } finally {
      station.forEach((mesh, index) => { mesh.layers.mask = meshLayers[index]; });
      camera.layers.mask = cameraLayers;
      scene.background = background;
      renderer.autoClear = autoClear;
      renderer.shadowMap.autoUpdate = shadowAutoUpdate;
      renderer.setRenderTarget(target);
    }
  }

  dispose(): void {
    for (const buffers of [this.main, this.loupe]) {
      buffers.image.dispose();
      buffers.scratch.dispose();
    }
    this.blur.dispose();
    this.present.dispose();
    this.geometry.dispose();
  }
}
