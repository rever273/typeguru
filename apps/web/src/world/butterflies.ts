import * as THREE from "three";
import { explorer } from "./explorer";

/**
 * 2026-12-14 (owner): butterflies about the flowers. A few of them flutter round flower blocks in the view, now and then one flies over to
 * another flower; a flower that leaves the view lets its butterfly go (it shrinks away). Two instanced meshes (the left and the right
 * wings), so all of them are two draw calls; nothing is drawn without flowers in view. They move with the birds (engine ambientStep).
 */

const MAX = 4;
/** cells a second, flying from flower to flower */
const SPEED = 1.3;
/** seconds to appear or to go */
const GROW_S = 1.2;
const COLOURS = [0xf29a2e, 0xfaf6e8, 0xf5d547, 0x6fa8f0, 0xe86fa8, 0xf2c4e0];

interface Fly {
  /** the flower it circles (its cell's bottom centre) */
  home: THREE.Vector3;
  /** a flower it flies to */
  to: THREE.Vector3 | null;
  phase: number;
  colour: number;
  /** 0..1: appearing, 1: here, going back to 0 when it leaves */
  size: number;
  leaving: boolean;
}

/** a wing: a fore and a hind lobe beside the body, along +z (the way it flies), on the side `s` (-1 left, 1 right) */
function wing(s: number): THREE.BufferGeometry {
  const p = (x: number, z: number) => [s * x * 1.3, 0, z * 1.3];
  const v = [
    ...p(0, 0.02), ...p(0.13, 0.1), ...p(0.15, 0.0),
    ...p(0, 0.02), ...p(0.15, 0.0), ...p(0.03, -0.02),
    ...p(0, -0.01), ...p(0.1, -0.03), ...p(0.07, -0.11),
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

/** about one flower bed in five, chosen by its place */
export const favoured = (v: THREE.Vector3): boolean => {
  const h = Math.sin(v.x * 12.9898 + v.z * 78.233 + v.y * 37.719) * 43758.5453;
  return h - Math.floor(h) < 0.2;
};

export class Butterflies {
  readonly group = new THREE.Group();
  private readonly left: THREE.InstancedMesh;
  private readonly right: THREE.InstancedMesh;
  private readonly material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  private flies: Fly[] = [];
  /** seconds until the flowers in view are looked up again */
  private wait = 0;
  private readonly m = new THREE.Matrix4();
  private readonly turn = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly pos = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly colour = new THREE.Color();

  constructor() {
    this.left = new THREE.InstancedMesh(wing(-1), this.material, MAX);
    this.right = new THREE.InstancedMesh(wing(1), this.material, MAX);
    for (let i = 0; i < MAX; i++) {
      this.left.setColorAt(i, this.colour);
      this.right.setColorAt(i, this.colour);
    }
    for (const mesh of [this.left, this.right]) {
      mesh.count = 0;
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
  }

  get count(): number {
    return this.flies.length;
  }

  /** moves the butterflies on by `dt` seconds; `flowers()` gives the flower cells in the view, in random order (none when too far out) */
  update(dt: number, time: number, flowers: () => THREE.Vector3[]): void {
    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = 5 + Math.random() * 4;
      this.settle(flowers());
    }
    for (const f of this.flies) {
      f.size = f.leaving ? Math.max(0, f.size - dt / GROW_S) : Math.min(1, f.size + dt / GROW_S);
      if (f.to) {
        const d = f.home.distanceTo(f.to);
        if (d <= SPEED * dt) {
          f.home.copy(f.to);
          f.to = null;
        } else f.home.lerp(f.to, (SPEED * dt) / d);
      }
    }
    this.flies = this.flies.filter((f) => !(f.leaving && f.size <= 0));
    this.flies.forEach((f, i) => {
      this.at(f, time, this.pos);
      this.at(f, time + 0.08, this.ahead);
      this.q.setFromAxisAngle(this.up, Math.atan2(this.ahead.x - this.pos.x, this.ahead.z - this.pos.z));
      // quick beats with a short glide now and then
      const flap = 0.25 + 0.95 * (0.5 + 0.5 * Math.sin(time * 17 + f.phase)) * (Math.sin(time * 0.7 + f.phase) > -0.75 ? 1 : 0.15);
      this.m.compose(this.pos, this.q, this.scale.setScalar(f.size));
      this.left.setMatrixAt(i, this.turn.makeRotationZ(-flap).premultiply(this.m));
      this.right.setMatrixAt(i, this.turn.makeRotationZ(flap).premultiply(this.m));
      this.colour.setHex(f.colour);
      this.left.setColorAt(i, this.colour);
      this.right.setColorAt(i, this.colour);
    });
    this.left.instanceColor!.needsUpdate = this.right.instanceColor!.needsUpdate = true;
    this.left.count = this.right.count = this.flies.length;
    this.left.instanceMatrix.needsUpdate = this.right.instanceMatrix.needsUpdate = true;
  }

  /** where a butterfly is: loops about its flower, now low over the petals, now higher */
  private at(f: Fly, t: number, out: THREE.Vector3): THREE.Vector3 {
    const p = f.phase;
    return out.set(
      f.home.x + 0.42 * Math.sin(t * 0.9 + p) + 0.12 * Math.sin(t * 2.3 + p * 2),
      f.home.y + 0.62 + 0.2 * Math.sin(t * 1.4 + p) + 0.04 * Math.sin(t * 9 + p),
      f.home.z + 0.42 * Math.cos(t * 0.75 + p * 1.3) + 0.12 * Math.cos(t * 2.1 + p),
    );
  }

  /** one butterfly to a flower in view: the others leave, new ones appear, and now and then one flies to another flower */
  private settle(flowers: THREE.Vector3[]): void {
    const key = (v: THREE.Vector3) => `${v.x}|${v.y}|${v.z}`;
    // only some flower beds draw a butterfly (about one in five, the same beds every time): not one over every flower
    flowers = flowers.filter(favoured);
    const shown = new Set(flowers.map(key));
    const taken = new Set<string>();
    for (const f of this.flies) {
      const at = key(f.to ?? f.home);
      if (!f.leaving && !shown.has(at)) f.leaving = true;
      if (!f.leaving) taken.add(at);
    }
    const free = flowers.filter((v) => !taken.has(key(v)));
    for (const f of this.flies) {
      if (f.leaving || f.to || free.length === 0 || Math.random() > 0.25) continue;
      const next = free.splice(Math.floor(Math.random() * free.length), 1)[0]!;
      taken.delete(key(f.home));
      f.to = next.clone();
    }
    if (free.length && this.flies.length < MAX) explorer.see("butterfly");
    for (const v of free) {
      if (this.flies.length >= MAX) break;
      this.flies.push({ home: v.clone(), to: null, phase: Math.random() * Math.PI * 2, colour: COLOURS[Math.floor(Math.random() * COLOURS.length)]!, size: 0, leaving: false });
    }
  }

  /** all of them gone at once (the look changed, the page hid) */
  clear(): void {
    this.flies = [];
    this.left.count = this.right.count = 0;
  }

  dispose(): void {
    for (const mesh of [this.left, this.right]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.material.dispose();
  }
}
