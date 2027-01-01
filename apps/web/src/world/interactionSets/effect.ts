// What every reaction to a click is made of: the running effect, its pieces and the shape of a reaction (build and step together).
import * as THREE from "three";

/** `drop`: how much lower than its cell the piece is drawn (BlockMap.drop: it rests on a floor tile) */
export type Spot = { x: number; y: number; z: number; rot: number; type: string; drop?: number };

/** the parts of an opening chest that move: the lid on its hinge, the straw lining, the thing that comes out and its small extras */
export interface ChestFx {
  variant: number;
  lid: THREE.Group;
  hay: THREE.Mesh[];
  item: THREE.Group;
  head: THREE.Group;
  spring: THREE.Mesh[];
  bits: THREE.Mesh[];
}

export interface Effect {
  key: string;
  movement: Movement;
  group: THREE.Group;
  t: number;
  length: number;
  still: boolean;
  parts: THREE.Mesh[];
  /** the moving pieces of the block by name (animParts) */
  rep?: Record<string, THREE.Mesh>;
  chest?: ChestFx;
  /** which surprise the chest shows */
  variant?: number;
  /** the piece this effect stands in for (hidden while it plays) and its type */
  spot?: Spot;
  type?: string;
  /** the standing piece is really hidden: only then may its own geometry stand in for it */
  hidesBlock?: boolean;
}

export interface Movement {
  /** the pose at the moment k (0..1) of the effect; `fade` rises from 0 to 1 and back */
  step(e: Effect, k: number, fade: number): void;
  /** reduced motion: everything stays in its first pose and glows a moment; a change to that pose, if it needs one */
  still?(e: Effect): void;
}

export interface Reaction extends Movement {
  seconds: number;
  /** drawn in moving parts while it plays: the standing block is hidden and its own pieces (same surfaces) stand in for it */
  inParts?: boolean;
  /** it makes those pieces itself in `build` */
  ownParts?: boolean;
  /** it draws a copy of the block over the standing one */
  copiesBlock?: boolean;
  /** makes the meshes; a reaction without it moves only the block's own pieces */
  build?(e: Effect, kit: PartKit): void;
}

export const sm = THREE.MathUtils.smoothstep;
export const opacity = (m: THREE.Mesh, v: number) => ((m.material as THREE.MeshBasicMaterial).opacity = v);

/** makes the meshes of effects out of a shared box and ball */
export class PartKit {
  readonly pose = new THREE.Object3D();
  readonly geo = new THREE.BoxGeometry(1, 1, 1);
  readonly ball = new THREE.SphereGeometry(1, 12, 9);

  /** each part gets its own material (its opacity is animated); it is disposed with the part when the effect ends */
  mat(color: number, opacity = 1): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });
  }
  part(e: Effect, color: number, w: number, h: number, d: number, x: number, y: number, z: number, opacity = 1, into: THREE.Object3D = e.group): THREE.Mesh {
    const m = new THREE.Mesh(this.geo, this.mat(color, opacity));
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    into.add(m);
    e.parts.push(m);
    return m;
  }

  /** a thin ring (a chime, a ring of sound); its own geometry is disposed with it */
  ring(e: Effect, color: number, radius: number, x: number, y: number, z: number, opacity = 0.7): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.012, 4, 28), this.mat(color, opacity));
    m.position.set(x, y, z);
    e.group.add(m);
    e.parts.push(m);
    return m;
  }
  /** frees the meshes of an effect that ended */
  release(e: Effect): void {
    for (const m of e.parts) {
      if (m instanceof THREE.InstancedMesh) m.dispose();
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.dispose();
      // a shape's own geometry (D201: a crystal's glowing copy) is shared with the map and stays
      if (m.geometry !== this.geo && m.geometry !== this.ball && !m.userData.shared) m.geometry.dispose();
    }
  }
  dispose(): void {
    this.geo.dispose();
    this.ball.dispose();
  }
}
