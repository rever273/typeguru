import * as THREE from "three";

/** The geometry builder of TypeWorld's shapes and the small helpers the shape sets share (see shapes.ts for the cell conventions). */

export class Builder {
  /** the triangles of each named piece (see part), by material slot */
  private readonly pieces = new Map<string, Map<number, number[]>>();
  private slots = new Map<number, number[]>();
  constructor() {
    this.pieces.set("base", this.slots);
  }
  /**
   * What follows belongs to the named piece of an animated block (ANIM_PIECES), until the next call; "base" is the rest. A plain build
   * joins all pieces, so naming them changes nothing in the standing block.
   */
  part(name: string): void {
    let slots = this.pieces.get(name);
    if (!slots) this.pieces.set(name, (slots = new Map()));
    this.slots = slots;
  }
  private push(slot: number, p: THREE.Vector3[], n: THREE.Vector3, uv?: (v: THREE.Vector3) => readonly [number, number]): void {
    const list = this.slots.get(slot) ?? [];
    this.slots.set(slot, list);
    const ax = Math.abs(n.x);
    const ay = Math.abs(n.y);
    const az = Math.abs(n.z);
    for (const v of p) {
      // world-aligned texture coordinates: tops by x/z, sides by their horizontal axis and height (or as the caller says)
      const [u, w] = uv ? uv(v) : ay >= ax && ay >= az ? [v.x + 0.5, v.z + 0.5] : ax >= az ? [v.z + 0.5, v.y] : [v.x + 0.5, v.y];
      list.push(v.x, v.y, v.z, n.x, n.y, n.z, u, w);
    }
  }
  tri(slot: number, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, uv?: (v: THREE.Vector3) => readonly [number, number]): void {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
    this.push(slot, [a, b, c], n, uv);
  }
  /** an axis-aligned box; `slot` picks the material by the outward direction of a face */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, slot: (dir: "top" | "bottom" | "side", axis: "x" | "z") => number, inset = 0): void {
    const v = (x: number, y: number, z: number) => {
      const trim = y === y1 ? inset : 0;
      return new THREE.Vector3(x + (x === x0 ? trim : -trim), y, z + (z === z0 ? trim : -trim));
    };
    const quad = (s: number, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => {
      this.tri(s, a, b, c);
      this.tri(s, a, c, d);
    };
    quad(slot("top", "x"), v(x0, y1, z0), v(x0, y1, z1), v(x1, y1, z1), v(x1, y1, z0));
    quad(slot("bottom", "x"), v(x0, y0, z0), v(x1, y0, z0), v(x1, y0, z1), v(x0, y0, z1));
    quad(slot("side", "z"), v(x0, y0, z1), v(x1, y0, z1), v(x1, y1, z1), v(x0, y1, z1));
    quad(slot("side", "z"), v(x1, y0, z0), v(x0, y0, z0), v(x0, y1, z0), v(x1, y1, z0));
    quad(slot("side", "x"), v(x1, y0, z1), v(x1, y0, z0), v(x1, y1, z0), v(x1, y1, z1));
    quad(slot("side", "x"), v(x0, y0, z0), v(x0, y0, z1), v(x0, y1, z1), v(x0, y1, z0));
  }
  /** Turn a radial silhouette around Y, sharing the rim between successive bands. */
  profile(slot: number, sides: number, points: readonly [number, number][], wrap = false): void {
    const path = points.map(([radius, height]) => new THREE.Vector2(radius, height));
    this.mesh(new THREE.LatheGeometry(path, sides), slot, new THREE.Matrix4(), wrap);
  }
  /** any three.js geometry, flat-shaded, moved by `m` */
  mesh(geometry: THREE.BufferGeometry, slot: number, m: THREE.Matrix4, useMeshUV = false): void {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const pos = g.getAttribute("position");
    const uv = useMeshUV ? g.getAttribute("uv") : null;
    for (let i = 0; i < pos.count; i += 3) {
      const a = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m);
      const b = new THREE.Vector3().fromBufferAttribute(pos, i + 1).applyMatrix4(m);
      const c = new THREE.Vector3().fromBufferAttribute(pos, i + 2).applyMatrix4(m);
      if (uv) {
        let j = i;
        this.tri(slot, a, b, c, () => [uv.getX(j), uv.getY(j++)]);
      } else this.tri(slot, a, b, c);
    }
    geometry.dispose();
    if (g !== geometry) g.dispose();
  }
  /** `remap` joins slots that use the same material, so a block draws in as few calls as it has different surfaces */
  build(remap: readonly number[] = [], only?: string): THREE.BufferGeometry {
    const data: number[] = [];
    const geometry = new THREE.BufferGeometry();
    const joined = new Map<number, number[]>();
    for (const [name, slots] of this.pieces) {
      if (only !== undefined && name !== only) continue;
      for (const [slot, list] of slots) {
        const to = remap[slot] ?? slot;
        const into = joined.get(to) ?? [];
        for (let i = 0; i < list.length; i++) into.push(list[i]!);
        joined.set(to, into);
      }
    }
    let start = 0;
    for (const slot of [...joined.keys()].sort((a, b) => a - b)) {
      const list = joined.get(slot)!;
      for (let i = 0; i < list.length; i++) data.push(list[i]!);
      geometry.addGroup(start, list.length / 8, slot);
      start += list.length / 8;
    }
    const all = new Float32Array(data);
    const inter = new THREE.InterleavedBuffer(all, 8);
    geometry.setAttribute("position", new THREE.InterleavedBufferAttribute(inter, 3, 0));
    geometry.setAttribute("normal", new THREE.InterleavedBufferAttribute(inter, 3, 3));
    geometry.setAttribute("uv", new THREE.InterleavedBufferAttribute(inter, 2, 6));
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    return geometry;
  }
}

// The camera always looks down (polar angle at most 1.22 rad) and blocks turn only about the vertical, so a downward face is always
// back-facing and never seen. Bottoms are drawn with the sides: one draw call less per mesh of a block with a separate bottom surface,
// and the shadow pass (depth only) is unchanged.
export const cubeSlots = (dir: "top" | "bottom" | "side"): number => (dir === "top" ? 0 : 1);
export const one = () => 0;
export const at = (x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, ry = 0, rz = 0, rx = 0): THREE.Matrix4 =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

/** draws a shape of a cell (`shape`: which one, for a function that draws a few alike) */
export type Shape = (b: Builder, shape: string) => void;
export type ShapeSet = Record<string, Shape>;

/** a round rod from one point to another (ropes, legs, branches) */
export function rodIn(b: Builder, slot: number, from: THREE.Vector3, to: THREE.Vector3, r: number): void {
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
  b.mesh(new THREE.CylinderGeometry(r, r, from.distanceTo(to), 5), slot, new THREE.Matrix4().compose(from.clone().add(to).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
}

/** Thin canvas, visible from both sides. Keep stripes aligned across every fold. `folds` 1: a flat cloth at the folds' middle height. */
export function cloth(b: Builder, slot: number, width: number, profile: readonly (readonly [number, number])[], drop: number, rearHem = true, folds = 16): void {
  const wave = (i: number) => (folds === 1 ? 0.5 : i % 2);
  const uv = (v: THREE.Vector3): [number, number] => [v.x / width + 0.5, v.y - v.z];
  const panel = (a: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, e: THREE.Vector3) => {
    b.tri(slot, a, c, d, uv);
    b.tri(slot, a, d, e, uv);
    b.tri(slot, d, c, a, uv);
    b.tri(slot, e, d, a, uv);
  };
  const point = (i: number, [z, y]: readonly [number, number]) =>
    new THREE.Vector3(width * (i / folds - 0.5), y + wave(i) * 0.012, z);
  const hems = rearHem ? [profile[0]!, profile[profile.length - 1]!] : [profile[profile.length - 1]!];
  for (let i = 0; i < folds; i++) {
    for (let k = 1; k < profile.length; k++) {
      const p = profile[k - 1]!;
      const q = profile[k]!;
      panel(point(i, p), point(i, q), point(i + 1, q), point(i + 1, p));
    }
    for (const end of hems) {
      const hem = (j: number) => point(j, end).add(new THREE.Vector3(0, -drop - wave(j) * 0.045, 0));
      panel(point(i, end), hem(i), hem(i + 1), point(i + 1, end));
    }
  }
}

/** Straight and corner stairs share the same rise and tread depth at every seam. */
export function steps(b: Builder, kind?: "outer" | "inner", side = 1): void {
  for (let i = 0; i < 3; i++) {
    const y = i / 3;
    const top = (i + 1) / 3;
    const edge = 0.5 - y;
    const x0 = side > 0 ? y - 0.5 : -0.5;
    const x1 = side > 0 ? 0.5 : edge;
    if (kind === "outer") b.box(x0, y, -0.5, x1, top, edge, cubeSlots);
    else {
      b.box(-0.5, y, -0.5, 0.5, top, edge, cubeSlots);
      if (kind === "inner" && i > 0) b.box(x0, y, edge, x1, top, 0.5, cubeSlots);
    }
  }
}
