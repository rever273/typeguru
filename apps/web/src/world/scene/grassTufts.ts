import * as THREE from "three";
import type { BlockType } from "@typeguru/core";
import { tuftAt, tuftGeometry, tuftMaterial } from "../ambient";
import type { BlockLooks } from "./blockLooks";
import type { Block } from "./blockMap";

/** D161: tufts of grass on the open tops of grass, one mesh per mesh region of a kind of grass. */
export class GrassTufts {
  private readonly meshes = new Map<string, THREE.InstancedMesh>();
  private shown = true;
  private shadows = false;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly looks: BlockLooks,
  ) {}

  /** D161: a tuft on about half the open tops of a kind of grass in a region (none under a block or a plant) */
  rebuild(group: string, t: BlockType, shown: Block[]): void {
    const spots: Array<{ b: Block; at: ReturnType<typeof tuftAt> }> = [];
    for (const b of shown) {
      if (!this.looks.of(b, t).open) continue;
      const at = tuftAt(b.x, b.z);
      if (at.show) spots.push({ b, at });
    }
    let mesh = this.meshes.get(group);
    if (mesh && (spots.length === 0 || mesh.instanceMatrix.count < spots.length)) {
      this.scene.remove(mesh);
      mesh.dispose();
      this.meshes.delete(group);
      mesh = undefined;
    }
    if (spots.length === 0) return;
    if (!mesh) {
      mesh = new THREE.InstancedMesh(tuftGeometry(), tuftMaterial(t), Math.max(8, 2 ** Math.ceil(Math.log2(spots.length * 1.25))));
      this.meshes.set(group, mesh);
      mesh.visible = this.shown;
      this.scene.add(mesh);
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const p = new THREE.Vector3();
    const sc = new THREE.Vector3();
    spots.forEach(({ b, at }, i) => {
      m.compose(p.set(b.x + at.dx, b.y + 1, b.z + at.dz), q.setFromAxisAngle(up, at.turn), sc.setScalar(at.size));
      mesh!.setMatrixAt(i, m);
    });
    mesh.count = spots.length;
    mesh.receiveShadow = this.shadows;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }

  show(on: boolean): void {
    if (on === this.shown) return;
    this.shown = on;
    for (const mesh of this.meshes.values()) mesh.visible = on;
  }
  setShadows(on: boolean): void {
    this.shadows = on;
    for (const mesh of this.meshes.values()) mesh.receiveShadow = on;
  }

  dispose(): void {
    for (const mesh of this.meshes.values()) mesh.dispose();
    this.meshes.clear();
  }
}
