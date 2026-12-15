import * as THREE from 'three';

const MAX_SEGMENTS = 4096;
const VERTS_PER_QUAD = 4;
const INDICES_PER_QUAD = 6;

export class TireMarkSystem {
  private geo: THREE.BufferGeometry;
  private mat: THREE.ShaderMaterial;
  private mesh: THREE.Mesh;

  private positions = new Float32Array(MAX_SEGMENTS * VERTS_PER_QUAD * 3);
  private births = new Float32Array(MAX_SEGMENTS * VERTS_PER_QUAD);
  private alphas = new Float32Array(MAX_SEGMENTS * VERTS_PER_QUAD);
  private colors = new Float32Array(MAX_SEGMENTS * VERTS_PER_QUAD * 3);

  private head = 0;
  private activeCount = 0;
  private prevAxles = new Map<string, { x: number; y: number; z: number }>();

  constructor(scene: THREE.Scene) {
    const indices = new Uint32Array(MAX_SEGMENTS * INDICES_PER_QUAD);
    for (let i = 0; i < MAX_SEGMENTS; i++) {
      const v = i * VERTS_PER_QUAD;
      const k = i * INDICES_PER_QUAD;
      indices[k] = v;
      indices[k + 1] = v + 1;
      indices[k + 2] = v + 2;
      indices[k + 3] = v;
      indices[k + 4] = v + 2;
      indices[k + 5] = v + 3;
    }

    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geo.setAttribute('aBirth', new THREE.BufferAttribute(this.births, 1));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3));
    this.geo.setIndex(new THREE.BufferAttribute(indices, 1));
    this.geo.setDrawRange(0, 0);

    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uNow: { value: 0 },
        uMaxAge: { value: 120 },
      },
      vertexShader: `
        attribute float aBirth;
        attribute float aAlpha;
        attribute vec3 aColor;
        varying float vBirth;
        varying float vAlpha;
        varying vec3 vColor;
        void main() {
          vBirth = aBirth;
          vAlpha = aAlpha;
          vColor = aColor;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uNow;
        uniform float uMaxAge;
        varying float vBirth;
        varying float vAlpha;
        varying vec3 vColor;
        void main() {
          float age = max(0.0, uNow - vBirth);
          float fade = 1.0 - smoothstep(uMaxAge - 18.0, uMaxAge, age);
          float alpha = vAlpha * fade;
          if (alpha <= 0.01) discard;
          gl_FragColor = vec4(vColor, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      side: THREE.DoubleSide,
    });

    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
  }

  public reset(): void {
    this.head = 0;
    this.activeCount = 0;
    this.prevAxles.clear();
    this.geo.setDrawRange(0, 0);
  }

  public emitAxleMark(
    key: string,
    x: number,
    y: number,
    z: number,
    yaw: number,
    halfTrack: number,
    tireHalfWidth: number,
    nowSec: number,
    alpha: number,
    isOffRoad: boolean,
  ): void {
    const prev = this.prevAxles.get(key);
    this.prevAxles.set(key, { x, y, z });
    if (!prev) return;

    const dx = x - prev.x;
    const dz = z - prev.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.25 || dist > 3.5) return;

    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);

    // Emit left & right wheel tracks
    for (const side of [-1, 1]) {
      const cx0 = prev.x + rx * side * halfTrack;
      const cz0 = prev.z + rz * side * halfTrack;
      const cy0 = prev.y + 0.038;

      const cx1 = x + rx * side * halfTrack;
      const cz1 = z + rz * side * halfTrack;
      const cy1 = y + 0.038;

      this.writeQuad(
        cx0 - rx * tireHalfWidth,
        cy0,
        cz0 - rz * tireHalfWidth,
        cx0 + rx * tireHalfWidth,
        cy0,
        cz0 + rz * tireHalfWidth,
        cx1 + rx * tireHalfWidth,
        cy1,
        cz1 + rz * tireHalfWidth,
        cx1 - rx * tireHalfWidth,
        cy1,
        cz1 - rz * tireHalfWidth,
        nowSec,
        alpha,
        isOffRoad ? 0.34 : 0.06,
        isOffRoad ? 0.26 : 0.06,
        isOffRoad ? 0.18 : 0.07,
      );
    }
  }

  public clearPrev(key: string): void {
    this.prevAxles.delete(key);
  }

  private writeQuad(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    x3: number,
    y3: number,
    z3: number,
    birth: number,
    alpha: number,
    r: number,
    g: number,
    b: number,
  ): void {
    const seg = this.head;
    this.head = (this.head + 1) % MAX_SEGMENTS;
    if (this.activeCount < MAX_SEGMENTS) {
      this.activeCount += 1;
    }

    const vBase = seg * VERTS_PER_QUAD;
    const coords = [
      x0, y0, z0,
      x1, y1, z1,
      x2, y2, z2,
      x3, y3, z3,
    ];
    for (let i = 0; i < VERTS_PER_QUAD; i++) {
      const v = vBase + i;
      this.positions[v * 3] = coords[i * 3];
      this.positions[v * 3 + 1] = coords[i * 3 + 1];
      this.positions[v * 3 + 2] = coords[i * 3 + 2];
      this.births[v] = birth;
      this.alphas[v] = alpha;
      this.colors[v * 3] = r;
      this.colors[v * 3 + 1] = g;
      this.colors[v * 3 + 2] = b;
    }

    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.aBirth as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
    this.geo.setDrawRange(0, this.activeCount * INDICES_PER_QUAD);
  }

  public update(nowSec: number): void {
    this.mat.uniforms.uNow.value = nowSec;
  }

  public dispose(): void {
    this.mesh.parent?.remove(this.mesh);
    this.geo.dispose();
    this.mat.dispose();
    this.prevAxles.clear();
  }
}
