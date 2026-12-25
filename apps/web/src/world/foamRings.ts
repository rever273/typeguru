// Rings of foam that widen on the water and fade: under the dolphins and the whale (sealife.ts) and round the kraken (kraken.ts).
import * as THREE from "three";

const RINGS = 8;

export class FoamRings {
  private readonly geometry: THREE.BufferGeometry;
  private readonly rings: Array<{ mesh: THREE.Mesh; material: THREE.MeshBasicMaterial; age: number; life: number; size: number }> = [];

  /** `inner`: the hole of a ring of radius 1; `start`: its scale at first; `opacity`: how white it is then */
  constructor(group: THREE.Group, inner: number, private readonly start: number, private readonly opacity: number) {
    this.geometry = new THREE.RingGeometry(inner, 1, 28).rotateX(-Math.PI / 2);
    for (let i = 0; i < RINGS; i++) {
      const material = new THREE.MeshBasicMaterial({ color: 0xf4fbff, transparent: true, opacity: 0, depthWrite: false });
      const mesh = new THREE.Mesh(this.geometry, material);
      mesh.visible = false;
      group.add(mesh);
      this.rings.push({ mesh, material, age: 0, life: 1, size: 1 });
    }
  }

  /** the index of a ring that is not shown, or -1 */
  free(): number {
    return this.rings.findIndex((r) => !r.mesh.visible);
  }
  show(index: number, x: number, y: number, z: number, size: number, life: number): void {
    const r = this.rings[index]!;
    r.mesh.position.set(x, y, z);
    r.mesh.visible = true;
    r.age = 0;
    r.life = life;
    r.size = size;
  }
  update(dt: number): void {
    for (const r of this.rings) {
      if (!r.mesh.visible) continue;
      r.age += dt;
      const k = r.age / r.life;
      if (k >= 1) {
        r.mesh.visible = false;
        continue;
      }
      r.mesh.scale.setScalar(r.size * (this.start + 0.9 * k));
      r.material.opacity = this.opacity * (1 - k) * (1 - k);
    }
  }
  clear(): void {
    for (const r of this.rings) r.mesh.visible = false;
  }
  dispose(): void {
    this.geometry.dispose();
    for (const r of this.rings) r.material.dispose();
  }
}
