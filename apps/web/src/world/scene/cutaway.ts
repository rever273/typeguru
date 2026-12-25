import * as THREE from "three";

/** The cutaway by layers: what stands above the chosen layer is clipped away, for this page only. */
export class Cutaway {
  /** the highest layer shown (null: the whole world); everything above it is clipped away, for this page only */
  y: number | null = null;
  private readonly planes = [new THREE.Plane(new THREE.Vector3(0, -1, 0), 0)];

  /** a height is cut away */
  over(y: number): boolean {
    return this.y !== null && y > this.y;
  }

  /**
   * Blocks stand on whole heights, so a plane at the top of layer `y` hides every block above it whole. The plane is set on the
   * materials (local clipping), not on the renderer: three.js leaves the renderer's planes out of the shadow pass, and the sun would still
   * cast the shadows of the hidden blocks.
   */
  set(y: number | null): void {
    this.y = y;
    // a hair above the layer's top: the faces lying on it stay drawn
    this.planes[0]!.constant = y === null ? 0 : y + 1 + 0.002;
  }

  /** puts the cut plane on every material in the scene (meshes built since the last call included; cheap, only while cutting) */
  clip(scene: THREE.Scene): void {
    if (this.y === null) return;
    const cut = (one: THREE.Material) => {
      if (one.clippingPlanes === this.planes) return;
      one.clippingPlanes = this.planes;
      // the shadow pass clips only materials that ask for it
      one.clipShadows = true;
    };
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const m = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (m) for (const one of Array.isArray(m) ? m : [m]) cut(one);
      if (mesh.customDepthMaterial) cut(mesh.customDepthMaterial);
    });
  }
}
