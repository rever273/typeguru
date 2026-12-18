import * as THREE from "three";
import type { BlockShape, BlockType } from "@typeguru/core";

/**
 * The shapes of TypeWorld, built from a few primitives. A cell is 1×1×1 with its origin at the bottom centre: x and z from -0.5 to 0.5,
 * y from 0 to 1. Every triangle carries a material slot that indexes the block type's `faces` (cube-like shapes: 0 top, 1 side,
 * 2 bottom). Texture coordinates are projected from the position, so every shape has the same texel size as a cube. One geometry per
 * shape is shared by all block types of that shape.
 */

class Builder {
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
const cubeSlots = (dir: "top" | "bottom" | "side"): number => (dir === "top" ? 0 : 1);
const one = () => 0;
const at = (x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, ry = 0, rz = 0, rx = 0): THREE.Matrix4 =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

/** a round rod from one point to another (ropes, legs, branches) */
function rodIn(b: Builder, slot: number, from: THREE.Vector3, to: THREE.Vector3, r: number): void {
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
  b.mesh(new THREE.CylinderGeometry(r, r, from.distanceTo(to), 5), slot, new THREE.Matrix4().compose(from.clone().add(to).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
}

/** Thin canvas, visible from both sides. Keep stripes aligned across every fold. */
function cloth(b: Builder, slot: number, width: number, profile: readonly (readonly [number, number])[], drop: number, rearHem = true): void {
  const uv = (v: THREE.Vector3): [number, number] => [v.x / width + 0.5, v.y - v.z];
  const panel = (a: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, e: THREE.Vector3) => {
    b.tri(slot, a, c, d, uv);
    b.tri(slot, a, d, e, uv);
    b.tri(slot, d, c, a, uv);
    b.tri(slot, e, d, a, uv);
  };
  const point = (i: number, [z, y]: readonly [number, number]) =>
    new THREE.Vector3(width * (i / 16 - 0.5), y + (i % 2) * 0.012, z);
  const hems = rearHem ? [profile[0]!, profile[profile.length - 1]!] : [profile[profile.length - 1]!];
  for (let i = 0; i < 16; i++) {
    for (let k = 1; k < profile.length; k++) {
      const p = profile[k - 1]!;
      const q = profile[k]!;
      panel(point(i, p), point(i, q), point(i + 1, q), point(i + 1, p));
    }
    for (const end of hems) {
      const hem = (j: number) => point(j, end).add(new THREE.Vector3(0, -drop - (j % 2) * 0.045, 0));
      panel(point(i, end), hem(i), hem(i + 1), point(i + 1, end));
    }
  }
}

/** Straight and corner stairs share the same rise and tread depth at every seam. */
function steps(b: Builder, kind?: "outer" | "inner", side = 1): void {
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

function make(shape: BlockShape | "canopy" | "portal" | "chestBase" | "chestLid", glyph: NonNullable<BlockType["glyph"]> = [], remap: readonly number[] = [], letterPedestal = true, keep?: { builder?: Builder }): THREE.BufferGeometry {
  const b = new Builder();
  if (keep) keep.builder = b;
  switch (shape) {
    case "cube":
      b.box(-0.5, 0, -0.5, 0.5, 1, 0.5, cubeSlots);
      break;
    case "canopy":
      cloth(b, 0, 1, [[-0.5, 0.24], [-0.26, 0.32], [0, 0.48], [0.26, 0.32], [0.5, 0.24]], 0.1);
      for (const x of [-0.465, 0.465]) for (const z of [-0.46, 0.46])
        b.box(x - 0.02, 0, z - 0.02, x + 0.02, 0.26, z + 0.02, () => 2);
      break;
    case "slab":
      b.box(-0.5, 0, -0.5, 0.5, 0.5, 0.5, cubeSlots);
      break;
    case "floor":
      b.box(-0.5, 0, -0.5, 0.5, 0.125, 0.5, cubeSlots);
      break;
    case "stairs":
      steps(b);
      break;
    case "roof": {
      // a wedge rising from the front edge (z = 0.5) to the back (z = -0.5)
      const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
      const [fl, fr, bl, br, tl, tr] = [v(-0.5, 0, 0.5), v(0.5, 0, 0.5), v(-0.5, 0, -0.5), v(0.5, 0, -0.5), v(-0.5, 1, -0.5), v(0.5, 1, -0.5)];
      b.tri(0, fl, fr, tr);
      b.tri(0, fl, tr, tl);
      b.tri(1, fl, bl, br);
      b.tri(1, fl, br, fr);
      b.tri(1, br, bl, tl);
      b.tri(1, br, tl, tr);
      b.tri(1, fl, tl, bl);
      b.tri(1, fr, br, tr);
      break;
    }
    case "portal":
      b.box(-0.43, 0.07, -0.036, 0.43, 0.93, 0.036, one);
      for (const x of [-0.5, 0.42]) b.box(x, 0.08, -0.09, x + 0.08, 0.92, 0.09, () => 1);
      for (const y of [0, 0.92]) b.box(-0.5, y, -0.105, 0.5, y + 0.08, 0.105, () => 1);
      break;
    case "panel":
      b.box(-0.5, 0, -0.06, 0.5, 1, 0.06, (dir, axis) => (dir === "side" && axis === "z" ? 0 : 1));
      for (const y of [0, 0.955]) b.box(-0.5, y, -0.068, 0.5, y + 0.045, 0.068, () => 1);
      break;
    case "door":
      b.box(-0.45, 0, -0.08, 0.45, 1, 0.08, (dir, axis) => (dir === "side" && axis === "z" ? 0 : 1));
      b.box(-0.5, 0, -0.1, -0.45, 1, 0.1, () => 1);
      b.box(0.45, 0, -0.1, 0.5, 1, 0.1, () => 1);
      b.box(-0.5, 0.92, -0.115, 0.5, 1, 0.115, () => 1);
      break;
    case "column":
      b.box(-0.44, 0, -0.44, 0.44, 0.11, 0.44, one, 0.035);
      b.profile(0, 10, [[0.38, 0.11], [0.29, 0.19], [0.235, 0.82], [0.38, 0.9]]);
      b.box(-0.4, 0.9, -0.4, 0.4, 1, 0.4, one, -0.04);
      break;
    case "chimney":
      b.box(-0.28, 0, -0.28, 0.28, 0.86, 0.28, one);
      b.box(-0.36, 0.86, -0.36, 0.36, 1, 0.36, () => 1);
      break;
    case "arch": {
      const opening = new THREE.Shape();
      opening.moveTo(-0.5, 0);
      opening.lineTo(-0.31, 0);
      for (let k = 0; k <= 8; k++) {
        const angle = Math.PI * k / 8;
        opening.lineTo(-0.31 * Math.cos(angle), 0.53 + 0.31 * Math.sin(angle));
      }
      opening.lineTo(0.31, 0);
      opening.lineTo(0.5, 0);
      opening.lineTo(0.5, 1);
      opening.lineTo(-0.5, 1);
      opening.closePath();
      b.mesh(new THREE.ExtrudeGeometry(opening, { depth: 1, bevelEnabled: false }), 0, at(0, 0, -0.5));
      break;
    }
    case "fence":
      b.box(-0.47, 0, -0.06, -0.33, 0.9, 0.06, one);
      b.box(0.33, 0, -0.06, 0.47, 0.9, 0.06, one);
      b.box(-0.5, 0.28, -0.04, 0.5, 0.38, 0.04, one);
      b.box(-0.5, 0.62, -0.04, 0.5, 0.72, 0.04, one);
      for (const x of [-0.4, 0.4]) b.box(x - 0.09, 0.9, -0.09, x + 0.09, 0.99, 0.09, one, 0.065);
      break;
    case "bridge":
      // D151: a deck at the height of a road (the land's top is 1, a road adds 0.125) over the water (0.85), running along z:
      // the deck (0, its top), beams, posts down into the water and a rail on both sides (1)
      b.box(-0.5, 0.97, -0.5, 0.5, 1.125, 0.5, (dir) => (dir === "top" ? 0 : 1));
      b.box(-0.42, 0.82, -0.5, -0.3, 0.97, 0.5, () => 1);
      b.box(0.3, 0.82, -0.5, 0.42, 0.97, 0.5, () => 1);
      b.box(-0.42, 0, -0.07, -0.28, 0.82, 0.07, () => 1);
      b.box(0.28, 0, -0.07, 0.42, 0.82, 0.07, () => 1);
      for (const x of [-0.5, 0.42]) {
        b.box(x, 1.125, -0.06, x + 0.08, 1.46, 0.06, () => 1, 0.012);
        b.box(x, 1.335, -0.5, x + 0.08, 1.42, 0.5, () => 1);
      }
      break;
    case "treeOak":
    case "treeBirch": {
      const birch = shape === "treeBirch";
      const spread = birch ? 0.14 : 0.23;
      const height = birch ? 0.76 : 0.61;
      b.mesh(new THREE.CylinderGeometry(0.045, birch ? 0.065 : 0.105, height, 6), 0, at(0, height / 2, 0));
      for (const side of [-1, 1]) {
        const x = side * spread;
        const y = height + side * 0.065;
        rodIn(b, 0, new THREE.Vector3(0, height - 0.29, 0), new THREE.Vector3(x, y, -x / 3), 0.033);
        b.mesh(new THREE.IcosahedronGeometry(birch ? 0.18 : 0.26, 0), 1, at(x, y, -x / 3, 1, birch ? 1.36 : 0.94, 1.15, side));
      }
      b.mesh(new THREE.IcosahedronGeometry(birch ? 0.24 : 0.34, 1), 1, at(-0.04, height + 0.18, 0.04, 1, birch ? 1.35 : 1, 1.1));
      break;
    }
    case "treePine":
      b.mesh(new THREE.CylinderGeometry(0.055, 0.085, 0.4, 6), 0, at(0, 0.2, 0));
      for (let i = 0; i < 4; i++) {
        const radius = 0.45 - i * 0.085;
        b.mesh(new THREE.ConeGeometry(radius, 0.44 - i * 0.025, 7), 1, at(0, 0.46 + i * 0.18, 0, 1, 1, 1, i * 0.45));
      }
      break;
    case "treePalm":
      b.mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.86, 6), 0, at(0.04, 0.43, 0, 1, 1, 1, 0, -0.09));
      for (let k = 0; k < 8; k++) {
        const angle = k * Math.PI / 4;
        const point = (r: number, y: number, w = 0) =>
          new THREE.Vector3(0.08 + Math.cos(angle) * r - Math.sin(angle) * w, y, Math.sin(angle) * r + Math.cos(angle) * w);
        const base = point(0, 0.85);
        const ridge = point(0.21, 1 + (k % 2) * 0.06);
        const tip = point(0.43, 0.68 + (k % 2) * 0.15);
        for (const side of [-1, 1]) {
          const edge = point(0.22, ridge.y - 0.085, side * 0.1);
          // Thin folded fronds are visible from above and below.
          b.tri(1, base, ridge, edge);
          b.tri(1, edge, ridge, base);
          b.tri(1, ridge, tip, edge);
          b.tri(1, edge, tip, ridge);
        }
      }
      break;
    case "bush":
      for (const x of [-0.23, 0, 0.23]) {
        b.mesh(new THREE.IcosahedronGeometry(x ? 0.25 : 0.33, 0), 0, at(x, x ? 0.2 : 0.28, x ? 0.06 : -0.06, 1, 1, 1.3, x * 4));
      }
      break;
    case "flowers": {
      // 2026-12-14 (owner: "vary the flowers' form"): a bed (0) of seven flowers of three kinds on leaning stems of uneven height:
      // tulip cups, open daisies and round blooms (1); the engine also turns each bed a quarter turn and stretches it by its place
      const spots = [[-0.27, -0.22], [0.19, -0.29], [-0.02, 0.0], [-0.25, 0.23], [0.28, 0.15], [0.09, -0.1], [0.04, 0.3]] as const;
      b.box(-0.45, 0, -0.45, 0.45, 0.04, 0.45, one);
      spots.forEach(([x, z], i) => {
        const h = 0.17 + 0.2 * ((i * 0.618) % 1);
        const lean = 0.05 * Math.sin(i * 2.4);
        const top = new THREE.Vector3(x + lean * Math.cos(i), h, z + lean * Math.sin(i));
        rodIn(b, 0, new THREE.Vector3(x, 0.03, z), top, 0.016);
        if (i % 2 === 0) b.mesh(new THREE.BoxGeometry(0.12, 0.022, 0.05), 0, at(x, h * 0.45, z, 1, 1, 1, i, 0.38));
        const kind = [0, 1, 2, 1, 0, 2, 1][i]!;
        if (kind === 0) {
          // a tulip: a cup opening upwards
          b.mesh(new THREE.CylinderGeometry(0.078, 0.03, 0.09, 6), 1, at(top.x, h + 0.035, top.z, 1, 1, 1, i, 0.2 * Math.cos(i)));
        } else if (kind === 1) {
          // a daisy: five petals round a small heart, tipped a little towards the sky
          for (let k = 0; k < 5; k++) {
            const a = i + (k * 2 * Math.PI) / 5;
            b.mesh(new THREE.BoxGeometry(0.075, 0.014, 0.034), 1, at(top.x + Math.cos(a) * 0.045, h + 0.012, top.z - Math.sin(a) * 0.045, 1, 1, 1, a, 0.3));
          }
          b.mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.03, 6), 1, at(top.x, h + 0.02, top.z, 1, 1, 1));
        } else {
          // a round bloom, like a clover or an allium head
          b.mesh(new THREE.IcosahedronGeometry(0.055, 0), 1, at(top.x, h + 0.035, top.z, 1, 0.9, 1, i));
        }
      });
      break;
    }
    case "boulder":
      b.mesh(new THREE.DodecahedronGeometry(0.42, 0), 0, at(-0.075, 0.27, -0.06, 1.02, 0.75, 0.94, 0.4, -0.16));
      b.mesh(new THREE.IcosahedronGeometry(0.21, 0), 0, at(0.29, 0.125, 0.23, 1, 0.81, 1.15, 0.7));
      break;
    case "lamp":
      b.mesh(new THREE.CylinderGeometry(0.095, 0.15, 0.14, 8), 0, at(0, 0.07, 0));
      b.mesh(new THREE.CylinderGeometry(0.034, 0.05, 0.59, 8), 0, at(0, 0.435, 0));
      b.mesh(new THREE.CylinderGeometry(0.15, 0.055, 0.075, 4), 0, at(0, 0.755, 0, 1, 1, 1, Math.PI / 4));
      b.box(-0.1, 0.792, -0.1, 0.1, 1.02, 0.1, () => 1);
      for (const x of [-0.1, 0.1]) for (const z of [-0.1, 0.1])
        b.box(x - 0.013, 0.79, z - 0.013, x + 0.013, 1.02, z + 0.013, one);
      b.mesh(new THREE.CylinderGeometry(0.035, 0.225, 0.12, 4), 0, at(0, 1.08, 0, 1, 1, 1, Math.PI / 4));
      break;
    case "bench":
      for (const z of [-0.13, 0, 0.13]) b.box(-0.46, 0.33, z - 0.058, 0.46, 0.39, z + 0.058, one);
      for (const y of [0.51, 0.67]) b.box(-0.46, y - 0.066, -0.2, 0.46, y + 0.066, -0.145, one);
      for (const x of [-0.35, 0.35]) {
        b.box(x - 0.03, 0, -0.245, x + 0.03, 0.71, -0.195, () => 1);
        b.box(x - 0.03, 0, 0.1, x + 0.03, 0.33, 0.16, () => 1);
        b.box(x - 0.033, 0.27, -0.22, x + 0.033, 0.33, 0.17, () => 1);
      }
      break;
    case "keyboard": {
      // a pedestal (0), a tilted marble keyboard (1) with rows of keys (2): the TypeGuru monument
      // taller than one cell on purpose: the monument rises above its neighbours
      b.box(-0.5, 0, -0.5, 0.5, 0.26, 0.5, () => 0);
      b.box(-0.44, 0.26, -0.44, 0.44, 0.36, 0.44, one, 0.065);
      const tilt = new THREE.Matrix4().makeRotationX(0.95).setPosition(0, 0.86, 0.05);
      const keyboard = new THREE.BoxGeometry(0.96, 0.12, 0.78);
      b.mesh(keyboard, 1, tilt);
      const rows = [10, 10, 9, 8];
      rows.forEach((count, r) => {
        const w = 0.075;
        const start = -((count - 1) * (w + 0.012)) / 2;
        for (let k = 0; k < count; k++) {
          const key = new THREE.BoxGeometry(w, 0.05, w);
          b.mesh(key, 2, new THREE.Matrix4().multiplyMatrices(tilt, new THREE.Matrix4().makeTranslation(start + k * (w + 0.012) + (r % 2) * 0.02, 0.08, -0.27 + r * 0.13)));
        }
      });
      const space = new THREE.BoxGeometry(0.42, 0.05, 0.07);
      b.mesh(space, 2, new THREE.Matrix4().multiplyMatrices(tilt, new THREE.Matrix4().makeTranslation(0, 0.08, 0.27)));
      // the back stand that holds it up
      b.box(-0.3, 0.36, -0.36, 0.3, 0.95, -0.2, () => 0);
      break;
    }
    // ---- wall decor (D143): the wall is behind the cell (z = -0.5), the piece faces +z ----
    case "wallPainting": {
      // a frame (0) of four bars around a canvas (1) whose front shows the picture
      b.box(-0.3, 0.36, -0.5, 0.3, 0.74, -0.45, (dir, axis) => (dir === "side" && axis === "z" ? 1 : 0));
      b.box(-0.375, 0.285, -0.5, 0.375, 0.36, -0.395, one);
      b.box(-0.36, 0.74, -0.5, 0.36, 0.8, -0.42, one);
      b.box(-0.36, 0.36, -0.5, -0.3, 0.74, -0.42, one);
      b.box(0.3, 0.36, -0.5, 0.36, 0.74, -0.42, one);
      break;
    }
    case "wallLamp":
      // a wall plate and an arm (0) holding a lantern: a cap and a base (0) around the glowing glass (1)
      b.box(-0.07, 0.5, -0.5, 0.07, 0.78, -0.46, one);
      b.box(-0.025, 0.72, -0.46, 0.025, 0.76, -0.25, one);
      b.box(-0.12, 0.68, -0.37, 0.12, 0.72, -0.13, one);
      b.mesh(new THREE.ConeGeometry(0.11, 0.07, 4), 0, at(0, 0.755, -0.25, 1, 1, 1, Math.PI / 4));
      b.box(-0.085, 0.47, -0.335, 0.085, 0.68, -0.165, () => 1);
      b.box(-0.11, 0.44, -0.36, 0.11, 0.47, -0.14, one);
      for (const x of [-0.085, 0.085]) b.box(x - 0.009, 0.47, -0.18, x + 0.009, 0.68, -0.155, one);
      break;
    case "planter": {
      // a box (0) under the window with greenery (1) and blossoms (2)
      b.box(-0.41, 0.02, -0.45, 0.41, 0.20, -0.28, one, -0.05);
      b.box(-0.48, 0.18, -0.5, 0.48, 0.23, -0.21, one);
      for (let k = 0; k < 5; k++) {
        const x = -0.36 + k * 0.18;
        b.mesh(new THREE.IcosahedronGeometry(0.1, 0), 1, at(x, 0.26, -0.37, 1, 0.8, 1, k));
        b.mesh(new THREE.IcosahedronGeometry(0.05, 0), 2, at(x + (k % 2 ? 0.05 : -0.04), 0.33 + (k % 3) * 0.02, -0.32 + (k % 2) * 0.04));
      }
      break;
    }
    case "ivy": {
      // a patch of leaves (0) creeping over the wall: thicker at the bottom, ragged at the top
      const tops = [0.92, 0.7, 1, 0.82, 0.58, 0.95, 0.76, 0.88];
      tops.forEach((h, i) => {
        const x0 = -0.5 + i * 0.125;
        b.box(x0, 0, -0.5, x0 + 0.125, h, -0.45 + (i % 3) * 0.008, one, 0.022);
        b.mesh(new THREE.OctahedronGeometry(0.09, 0), 0, at(x0 + 0.06, h - 0.03, -0.46, 1, 1, 0.55, i));
        b.mesh(new THREE.OctahedronGeometry(0.09, 0), 0, at(x0 + 0.055, h * 0.45, -0.46, 1, 1, 0.55, i * 2));
      });
      break;
    }
    case "awning": {
      cloth(b, 0, 1, [[-0.5, 0.95], [-0.26, 0.78], [0.05, 0.66]], 0.095, false);
      for (const x of [-0.42, 0.42])
        rodIn(b, 1, new THREE.Vector3(x, 0.34, -0.49), new THREE.Vector3(x, 0.66, 0.04), 0.013);
      break;
    }
    case "clock": {
      // a round face (0) in a dark rim (1) with twelve marks and two hands (1)
      const r = Math.PI / 2;
      b.mesh(new THREE.CylinderGeometry(0.28, 0.3, 0.05, 20), 1, at(0, 0.55, -0.475, 1, 1, 1, 0, 0, r));
      b.mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.06, 20), 0, at(0, 0.55, -0.47, 1, 1, 1, 0, 0, r));
      for (let k = 0; k < 12; k++) {
        const a = (k * Math.PI) / 6;
        const len = k % 3 ? 0.03 : 0.05;
        b.mesh(new THREE.BoxGeometry(k % 3 ? 0.018 : 0.032, len, 0.01), 1, at(Math.sin(a) * (0.22 - len / 2), 0.55 + Math.cos(a) * (0.22 - len / 2), -0.435, 1, 1, 1, 0, -a));
      }
      b.mesh(new THREE.BoxGeometry(0.025, 0.13, 0.012), 1, at(Math.sin(1.9) * 0.06, 0.55 + Math.cos(1.9) * 0.06, -0.432, 1, 1, 1, 0, -1.9));
      b.mesh(new THREE.BoxGeometry(0.018, 0.19, 0.012), 1, at(Math.sin(0.4) * 0.09, 0.55 + Math.cos(0.4) * 0.09, -0.428, 1, 1, 1, 0, -0.4));
      b.mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.02, 8), 1, at(0, 0.55, -0.425, 1, 1, 1, 0, 0, r));
      break;
    }
    case "banner": {
      // a swallow-tailed cloth (0) on a rod held by two brackets, with an emblem (1). The cloth is a 6 x 6 grid (front, back and its
      // edges) so that it can wave in the wind (sky.ts, `flag`): its bottom runs from the corners (y 0.12) up to the notch (0, 0.27)
      const [cols, rows, front, back] = [6, 6, -0.415, -0.44];
      const cloth = (i: number, j: number, z: number) => {
        const x = -0.3 + (0.6 * i) / cols;
        const low = 0.27 - 0.5 * Math.abs(x);
        return new THREE.Vector3(x, low + ((0.88 - low) * j) / rows, z);
      };
      const flat = (v: THREE.Vector3): [number, number] => [v.x + 0.5, v.y];
      const edge = (p: THREE.Vector3, q: THREE.Vector3, out: THREE.Vector3) => {
        const [pb, qb] = [p.clone().setZ(back), q.clone().setZ(back)];
        const n = new THREE.Vector3().subVectors(q, p).cross(new THREE.Vector3().subVectors(qb, p));
        if (n.dot(out) >= 0) {
          b.tri(0, p, q, qb, flat);
          b.tri(0, p, qb, pb, flat);
        } else {
          b.tri(0, q, p, pb, flat);
          b.tri(0, q, pb, qb, flat);
        }
      };
      for (let i = 0; i < cols; i++) {
        for (let j = 0; j < rows; j++) {
          const [a, c, d, e] = [cloth(i, j, front), cloth(i + 1, j, front), cloth(i + 1, j + 1, front), cloth(i, j + 1, front)];
          b.tri(0, a, c, d, flat);
          b.tri(0, a, d, e, flat);
          const [ab, cb, db, eb] = [cloth(i, j, back), cloth(i + 1, j, back), cloth(i + 1, j + 1, back), cloth(i, j + 1, back)];
          b.tri(0, ab, db, cb, flat);
          b.tri(0, ab, eb, db, flat);
        }
        edge(cloth(i, 0, front), cloth(i + 1, 0, front), new THREE.Vector3(0, -1, 0));
        edge(cloth(i, rows, front), cloth(i + 1, rows, front), new THREE.Vector3(0, 1, 0));
      }
      for (let j = 0; j < rows; j++) {
        edge(cloth(0, j, front), cloth(0, j + 1, front), new THREE.Vector3(-1, 0, 0));
        edge(cloth(cols, j, front), cloth(cols, j + 1, front), new THREE.Vector3(1, 0, 0));
      }
      b.box(-0.38, 0.88, -0.44, 0.38, 0.92, -0.4, () => 1);
      for (const x of [-0.34, 0.34]) b.box(x - 0.02, 0.86, -0.5, x + 0.02, 0.94, -0.42, () => 1);
      b.mesh(new THREE.BoxGeometry(0.235, 0.235, 0.012), 1, at(0, 0.6, -0.41, 1, 1, 1, 0, Math.PI / 4));
      b.mesh(new THREE.BoxGeometry(0.12, 0.12, 0.016), 0, at(0, 0.6, -0.4, 1, 1, 1, 0, Math.PI / 4));
      break;
    }
    case "acUnit": {
      // a box (0) on two brackets, a fan behind a round grille and slits (1)
      b.box(-0.34, 0.52, -0.5, 0.34, 0.88, -0.2, one);
      b.mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.02, 16), 1, at(0.12, 0.7, -0.195, 1, 1, 1, 0, 0, Math.PI / 2));
      b.mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 8), 0, at(0.12, 0.7, -0.185, 1, 1, 1, 0, 0, Math.PI / 2));
      for (let i = 0; i < 3; i++) {
        const a = i * Math.PI / 3;
        b.mesh(new THREE.BoxGeometry(0.235, 0.012, 0.01), 0, at(0.12, 0.7, -0.179, 1, 1, 1, 0, a));
      }
      for (let k = 0; k < 5; k++) b.box(-0.28, 0.6 + k * 0.05, -0.2, -0.06, 0.615 + k * 0.05, -0.19, () => 1);
      for (const x of [-0.26, 0.26]) {
        b.box(x - 0.02, 0.46, -0.5, x + 0.02, 0.52, -0.22, () => 1);
        b.box(x - 0.02, 0.3, -0.5, x + 0.02, 0.52, -0.46, () => 1);
      }
      break;
    }
    case "sign": {
      // a blade sign: an iron arm (1) from the wall and a board (0) hanging across it on two short chains
      b.box(-0.025, 0.84, -0.5, 0.025, 0.88, 0.12, () => 1);
      b.box(-0.04, 0.74, -0.5, 0.04, 0.92, -0.46, () => 1);
      for (const z of [-0.26, 0.04]) b.box(-0.008, 0.74, z - 0.008, 0.008, 0.84, z + 0.008, () => 1);
      b.box(-0.035, 0.38, -0.32, 0.035, 0.74, 0.1, one);
      for (const y of [0.38, 0.71]) b.box(-0.043, y, -0.33, 0.043, y + 0.03, 0.11, () => 1);
      break;
    }
    case "balcony": {
      // a floor (0) out from the wall with a railing (1)
      b.box(-0.5, 0, -0.5, 0.5, 0.09, 0.035, one);
      b.box(-0.5, 0.46, -0.033, 0.5, 0.52, 0.033, () => 1);
      for (const x of [-0.48, 0.48]) b.box(x - 0.02, 0.46, -0.5, x + 0.02, 0.5, 0.02, () => 1);
      for (let k = 0; k < 9; k++) b.box(-0.47 + k * 0.1175 - 0.012, 0.08, -0.012, -0.47 + k * 0.1175 + 0.012, 0.46, 0.012, () => 1);
      for (const x of [-0.48, 0.48]) for (let k = 0; k < 4; k++) b.box(x - 0.012, 0.08, -0.38 + k * 0.1 - 0.012, x + 0.012, 0.46, -0.38 + k * 0.1 + 0.012, () => 1);
      break;
    }
    case "cornice":
      // a stepped moulding (0) along the top of the wall
      b.box(-0.5, 0.86, -0.5, 0.5, 1, -0.32, one);
      b.box(-0.5, 0.78, -0.5, 0.5, 0.86, -0.38, one, -0.035);
      b.box(-0.5, 0.72, -0.5, 0.5, 0.78, -0.44, one);
      break;
    case "drainpipe":
      // a pipe (0) running the full height (pipes stack into one), held by two clamps
      b.mesh(new THREE.CylinderGeometry(0.06, 0.06, 1, 10), 0, at(0.32, 0.5, -0.38));
      for (const y of [0.2, 0.72]) {
        b.box(0.245, y, -0.455, 0.395, y + 0.055, -0.305, one, 0.012);
        b.box(0.3, y, -0.5, 0.34, y + 0.05, -0.44, one);
      }
      break;
    case "garland": {
      // a sagging wire (0) with glowing bulbs (1)
      const sag = (x: number) => 0.86 - 0.14 * (1 - (2 * x) ** 2);
      const n = 8;
      for (let k = 0; k < n; k++) {
        const x0 = -0.5 + k / n;
        const x1 = x0 + 1 / n;
        const [y0, y1] = [sag(x0), sag(x1)];
        const len = Math.hypot(x1 - x0, y1 - y0);
        b.mesh(new THREE.BoxGeometry(len, 0.012, 0.012), 0, at((x0 + x1) / 2, (y0 + y1) / 2, -0.44, 1, 1, 1, 0, Math.atan2(y1 - y0, x1 - x0)));
      }
      for (const x of [-0.5, 0.5]) b.box(x - 0.02, 0.84, -0.5, x + 0.02, 0.88, -0.43, one);
      for (let k = 0; k < 6; k++) {
        const x = -0.375 + k * 0.15;
        b.mesh(new THREE.IcosahedronGeometry(0.043, 0), 1, at(x, sag(x) - 0.045, -0.44, 1, k % 2 ? 1.15 : 1.55, 1));
      }
      break;
    }
    case "shelf": {
      // two boards on brackets (0) with rows of books (1 and 2)
      for (const y of [0.3, 0.64]) {
        b.box(-0.44, y, -0.5, 0.44, y + 0.04, -0.27, one);
        for (const x of [-0.36, 0.36]) b.box(x - 0.015, y - 0.08, -0.5, x + 0.015, y, -0.32, one);
        let x = -0.4;
        let k = 0;
        while (x < 0.36) {
          const w = 0.04 + ((k * 7) % 3) * 0.012;
          const h = 0.17 + ((k * 5) % 4) * 0.025;
          if (k % 7 === 5) {
            x += 0.05;
          } else {
            b.box(x, y + 0.04, -0.47, Math.min(0.4, x + w), y + 0.04 + h, -0.31 + 0.014 * (k % 3), () => (k % 3 === 1 ? 2 : 1));
            x += w + 0.006;
          }
          k++;
        }
      }
      break;
    }
    case "shutters":
      // two open louvred shutters (0) at the sides of a window
      for (const [x0, x1] of [[-0.5, -0.33], [0.33, 0.5]] as const) {
        b.box(x0, 0.06, -0.5, x1, 0.94, -0.45, one);
        for (let k = 0; k < 8; k++) b.mesh(new THREE.BoxGeometry(0.14, 0.045, 0.03), 0, at((x0 + x1) / 2, 0.14 + k * 0.1, -0.439, 1, 1, 1, 0, 0, -0.45));
      }
      break;
    // ---- castles, ancient worlds, volcanoes and space (D147) ----
    case "battlement":
      // a wall (0) with a merlon at each corner: rows of them make the crenellated top of a castle wall
      b.box(-0.5, 0, -0.5, 0.5, 0.55, 0.5, one);
      for (const x of [-0.5, 0.15]) for (const z of [-0.5, 0.15]) b.box(x, 0.55, z, x + 0.35, 1, z + 0.35, one, 0.03);
      break;
    case "spire":
      // a tower roof: a stone ring (1) under an eight-sided cone (0) with a finial
      b.mesh(new THREE.CylinderGeometry(0.47, 0.5, 0.14, 8), 1, at(0, 0.07, 0, 1, 1, 1, Math.PI / 8));
      b.profile(0, 8, [[0.5, 0.14], [0.32, 0.31], [0.04, 0.94], [0.01, 0.95]], true);
      b.mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.14, 4), 1, at(0, 0.98, 0));
      b.mesh(new THREE.OctahedronGeometry(0.06), 1, at(0, 1.035, 0));
      break;
    case "pyramid":
      // a four-sided point that fills the cell at its base: the top of a pyramid, a temple or a roof
      b.box(-0.5, 0, -0.5, 0.5, 0.08, 0.5, one, 0.035);
      b.mesh(new THREE.ConeGeometry(0.46 * Math.SQRT2, 0.92, 4), 0, at(0, 0.54, 0, 1, 1, 1, Math.PI / 4));
      break;
    case "obelisk":
      // a plinth and a tapering shaft (0) with a golden point (1)
      b.box(-0.36, 0, -0.36, 0.36, 0.1, 0.36, one, 0.06);
      b.mesh(new THREE.CylinderGeometry(0.13, 0.22, 0.78, 4), 0, at(0, 0.49, 0, 1, 1, 1, Math.PI / 4));
      b.mesh(new THREE.ConeGeometry(0.13, 0.12, 4), 1, at(0, 0.94, 0, 1, 1, 1, Math.PI / 4));
      b.box(-0.125, 0.81, -0.125, 0.125, 0.86, 0.125, () => 1, 0.02);
      break;
    case "lattice": {
      // D165: four corner posts and top and bottom rails (0) with crossed braces on each of the four sides
      const p = 0.043;
      for (const x of [-0.45, 0.45]) for (const z of [-0.45, 0.45]) b.box(x - p, 0, z - p, x + p, 1, z + p, one);
      for (const y of [0.05, 0.95]) {
        for (const z of [-0.45, 0.45]) b.box(-0.5, y - 0.05, z - 0.03, 0.5, y + 0.05, z + 0.03, one);
        for (const x of [-0.45, 0.45]) b.box(x - 0.03, y - 0.05, -0.5, x + 0.03, y + 0.05, 0.5, one);
      }
      const brace = (turn: number, off: number, tilt: number) => b.mesh(new THREE.BoxGeometry(1.22, 0.045, 0.035), 0, new THREE.Matrix4().makeRotationY(turn).multiply(at(0, 0.5, off, 1, 1, 1, 0, tilt)));
      for (const turn of [0, Math.PI / 2]) for (const off of [-0.45, 0.45]) for (const tilt of [Math.PI / 4, -Math.PI / 4]) brace(turn, off, tilt);
      break;
    }
    case "floodlight":
      // a base plate and a post (0), a lamp head tilted up (0) with a glowing lens (1) on its front
      b.box(-0.22, 0, -0.22, 0.22, 0.07, 0.22, one, 0.055);
      b.mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.34, 8), 0, at(0, 0.24, 0));
      b.mesh(new THREE.BoxGeometry(0.58, 0.38, 0.22), 0, at(0, 0.52, 0, 1, 1, 1, 0, 0, -0.45));
      b.mesh(new THREE.BoxGeometry(0.5, 0.3, 0.04), 1, at(0, 0.5 + 0.057, 0.118, 1, 1, 1, 0, 0, -0.45));
      b.mesh(new THREE.BoxGeometry(0.62, 0.035, 0.31), 0, at(0, 0.71, -0.03, 1, 1, 1, 0, 0, -0.45));
      break;
    case "torch": {
      b.mesh(new THREE.CylinderGeometry(0.075, 0.115, 0.07, 6), 2, at(0, 0.035, 0));
      b.mesh(new THREE.CylinderGeometry(0.065, 0.045, 0.57, 6), 0, at(0, 0.35, 0));
      b.mesh(new THREE.CylinderGeometry(0.123, 0.068, 0.15, 8), 2, at(0, 0.63, 0));
      // Asymmetric tongues with a shared pale core, visible from all directions.
      const flame = (x: number, z: number, radius: number, height: number, lean: number) => {
        const tip = new THREE.Vector3(x + lean, 0.69 + height, z + lean / 3);
        const base = new THREE.Vector3(x, 0.66, z);
        const rim = (i: number) => new THREE.Vector3(x + radius * Math.cos(i * Math.PI / 3), 0.69 + height * 0.27, z + radius * Math.sin(i * Math.PI / 3));
        const uv = (v: THREE.Vector3): [number, number] => [0.5, 0.02 + 0.96 * (v.y - base.y) / (tip.y - base.y)];
        for (let i = 0; i < 6; i++) {
          b.tri(1, rim(i), tip, rim(i + 1), uv);
          b.tri(1, rim(i), rim(i + 1), base, uv);
        }
      };
      flame(0, 0, 0.135, 0.49, 0.085);
      flame(-0.075, 0.04, 0.09, 0.32, -0.105);
      flame(0.075, 0.065, 0.072, 0.245, 0.11);
      flame(0, -0.085, 0.078, 0.285, -0.06);
      break;
    }
    case "crystal": {
      // glowing points (0) growing out of a rock (1)
      b.mesh(new THREE.DodecahedronGeometry(0.3, 0), 1, at(0, 0.1, 0, 1.3, 0.45, 1.2));
      const points = [[0, 0, 0.62, 0.15, 0], [0.2, 0.08, 0.42, 0.4, 0.3], [-0.2, -0.1, 0.46, -0.45, 0.2], [-0.05, 0.22, 0.34, 0.2, -0.5], [0.14, -0.2, 0.3, 0.25, 0.55]] as const;
      for (const [x, z, h, tilt, turn] of points) {
        const m = at(x, 0.12, z, 1, h, 1, turn, tilt);
        const shard = new THREE.LatheGeometry([new THREE.Vector2(0.065, 0), new THREE.Vector2(0.105, 0.67), new THREE.Vector2(0.001, 1)], 5);
        b.mesh(shard, 0, m);
      }
      break;
    }
    case "mushroom":
      // a giant mushroom: a stem (0) under a wide cap (1)
      b.profile(0, 8, [[0.16, 0], [0.1, 0.33], [0.14, 0.54], [0.43, 0.6]]);
      b.mesh(new THREE.CylinderGeometry(0.45, 0.43, 0.04, 12), 0, at(0, 0.62, 0));
      b.mesh(new THREE.SphereGeometry(0.46, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2), 1, at(0, 0.64, 0, 1, 0.72, 1));
      break;
    case "deadTree": {
      // a bare, twisted trunk (0) with crooked branches
      b.mesh(new THREE.CylinderGeometry(0.07, 0.12, 0.66, 6), 0, at(0, 0.33, 0, 1, 1, 1, 0, 0.06));
      const branches = [[0.16, 0.6, 0, 0.42, 0.9, 0], [-0.15, 0.66, 0.04, 0.4, -0.85, 0.25], [0.02, 0.74, -0.15, 0.36, 0.2, -0.8], [0.02, 0.8, 0.14, 0.32, -0.15, 0.75], [0.03, 0.82, 0, 0.3, 0.1, 0]] as const;
      for (const [x, y, z, len, rz, rx] of branches) b.mesh(new THREE.CylinderGeometry(0.022, 0.045, len, 5), 0, at(x, y, z, 1, 1, 1, 0, -rz, rx));
      for (const s of [-1, 1]) rodIn(b, 0, new THREE.Vector3(s * 0.2, 0.65, 0), new THREE.Vector3(s * 0.18, 0.84, 0.04), 0.019);
      break;
    }
    case "cactus":
      // a ribbed trunk with two arms (0) and a flower on top (1)
      b.profile(0, 8, [[0.13, 0], [0.15, 0.71], [0.105, 0.84], [0.001, 0.89]]);
      b.mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.2, 8), 0, at(0.2, 0.42, 0, 1, 1, 1, 0, Math.PI / 2));
      b.mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.26, 8), 0, at(0.28, 0.58, 0));
      b.mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.16, 8), 0, at(-0.18, 0.56, 0, 1, 1, 1, 0, Math.PI / 2));
      b.mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.2, 8), 0, at(-0.24, 0.68, 0));
      for (const x of [-0.055, 0, 0.055]) b.mesh(new THREE.OctahedronGeometry(0.063), 1, at(x, 0.89, 0, 1, 1.4, 1, 0, -x * 10));
      break;
    case "dome":
      // a round dome (0) on a low ring (1): a temple, an observatory or the bubble of a space station
      b.mesh(new THREE.CylinderGeometry(0.47, 0.5, 0.14, 12), 1, at(0, 0.07, 0));
      b.profile(0, 14, [[0.48, 0.14], [0.45, 0.33], [0.36, 0.5], [0.16, 0.68], [0.045, 0.8], [0.001, 0.81]]);
      b.mesh(new THREE.OctahedronGeometry(0.06), 1, at(0, 0.82, 0, 1, 1.8, 1));
      break;
    case "antenna":
      // a mast and a tilted dish (0) with a blinking light (1)
      b.box(-0.24, 0, -0.24, 0.24, 0.1, 0.24, one, 0.055);
      b.mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.82, 6), 0, at(0, 0.5, 0));
      b.mesh(new THREE.LatheGeometry([new THREE.Vector2(0.06, -0.065), new THREE.Vector2(0.37, 0.07), new THREE.Vector2(0.34, 0.07), new THREE.Vector2(0.001, -0.05)], 12), 0, at(0, 0.48, 0.1, 1, 1, 1, 0, 0, 0.75));
      b.mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.3, 4), 0, at(0, 0.58, 0.22, 1, 1, 1, 0, 0, 0.75));
      b.mesh(new THREE.IcosahedronGeometry(0.065, 0), 1, at(0, 0.94, 0));
      break;
    case "saucer":
      // a flying saucer: a wide disc (0) on three legs, a glowing cockpit and lights round the rim (1)
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI * 2) / 3;
        b.mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.34, 5), 0, at(Math.cos(a) * 0.22, 0.17, Math.sin(a) * 0.22));
      }
      b.profile(0, 16, [[0.001, 0.3], [0.26, 0.3], [0.49, 0.38], [0.49, 0.42], [0.21, 0.52], [0.001, 0.52]]);

      b.mesh(new THREE.SphereGeometry(0.2, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2), 1, at(0, 0.52, 0, 1, 1.1, 1));
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        b.mesh(new THREE.IcosahedronGeometry(0.048, 0), 1, at(Math.cos(a) * 0.47, 0.41, Math.sin(a) * 0.47));
      }
      break;
    // ---- the street, the harbour and winter (D161) ----
    case "bin":
      // a bin (0) with a domed lid and two hoops (1)
      b.mesh(new THREE.CylinderGeometry(0.2, 0.17, 0.56, 12), 0, at(0, 0.28, 0));
      b.mesh(new THREE.CylinderGeometry(0.208, 0.225, 0.05, 12), 1, at(0, 0.585, 0));
      b.profile(1, 10, [[0.19, 0.61], [0.15, 0.68], [0.135, 0.68], [0.12, 0.62]]);
      b.mesh(new THREE.CylinderGeometry(0.19, 0.185, 0.03, 10, 1, true), 1, at(0, 0.14, 0));
      b.mesh(new THREE.CylinderGeometry(0.205, 0.2, 0.03, 10, 1, true), 1, at(0, 0.42, 0));
      break;
    case "mailbox":
      // a round-topped box (0) on a post (1) with its flag up (2)
      b.box(-0.04, 0, -0.04, 0.04, 0.55, 0.04, () => 1);
      b.box(-0.13, 0.55, -0.22, 0.13, 0.72, 0.22, one);
      b.mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.44, 12, 1, false, Math.PI / 2, Math.PI), 0, at(0, 0.72, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      b.box(0.13, 0.62, 0, 0.15, 0.84, 0.035, () => 2);
      b.box(0.13, 0.76, 0.035, 0.15, 0.84, 0.14, () => 2);
      b.box(-0.09, 0.68, 0.22, 0.09, 0.715, 0.235, () => 1);
      b.box(-0.045, 0.6, 0.22, 0.045, 0.65, 0.233, () => 2);
      break;
    case "trafficLight":
      // a pole and a housing (0) with red, amber and green lights (1, 2, 3) under their visors
      b.box(-0.12, 0, -0.12, 0.12, 0.05, 0.12, one, 0.046);
      b.mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.5, 8), 0, at(0, 0.3, 0));
      b.box(-0.1, 0.52, -0.08, 0.1, 0.98, 0.08, one);
      for (const [y, slot] of [[0.89, 1], [0.75, 2], [0.61, 3]] as const) {
        b.mesh(new THREE.CylinderGeometry(0.055, 0.062, 0.04, 10), slot, at(0, y, 0.09, 1, 1, 1, 0, 0, Math.PI / 2));
        b.box(-0.07, y + 0.055, 0.08, 0.07, y + 0.07, 0.18, one);
      }
      break;
    case "roadSign":
      // a round sign (0) with a white bar (2) on a pole (1)
      b.mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 8), 1, at(0, 0.45, 0));
      b.mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.03, 16), 0, at(0, 0.72, 0.035, 1, 1, 1, 0, 0, Math.PI / 2));
      b.box(-0.13, 0.69, 0.05, 0.13, 0.75, 0.056, () => 2);
      b.mesh(new THREE.CylinderGeometry(0.052, 0.09, 0.1, 8), 1, at(0, 0.05, 0));
      break;
    case "nameBoard":
      // D196: a free-standing name board: a wide board (0) with a frame and a little roof on two posts (1); its text is drawn on both faces
      // by signLabels.ts (the board's faces are at z = ±0.04, its writing area x -0.43..0.43, y 0.37..0.71)
      for (const x of [-0.42, 0.42]) b.box(x - 0.035, 0, -0.035, x + 0.035, 0.8, 0.035, () => 1);
      b.box(-0.46, 0.34, -0.04, 0.46, 0.74, 0.04, one);
      b.box(-0.47, 0.32, -0.045, 0.47, 0.35, 0.045, () => 1);
      b.box(-0.47, 0.73, -0.045, 0.47, 0.76, 0.045, () => 1);
      b.mesh(new THREE.BoxGeometry(1.02, 0.03, 0.15), 1, at(0, 0.79, 0));
      break;
    case "busStop":
      // a shelter: a roof and posts (0), glass at the back and the side (1), a bench (2)
      b.mesh(new THREE.BoxGeometry(1, 0.065, 0.8), 0, at(0, 0.94, -0.1, 1, 1, 1, 0, 0, -0.08));
      for (const x of [-0.46, 0.46]) b.box(x - 0.03, 0, -0.47, x + 0.03, 0.9, -0.41, one);
      b.box(-0.43, 0.12, -0.46, 0.43, 0.88, -0.43, () => 1);
      b.box(-0.47, 0.12, -0.41, -0.44, 0.88, 0.1, () => 1);
      b.box(-0.4, 0.3, -0.4, 0.4, 0.35, -0.18, () => 2);
      b.box(-0.4, 0.4, -0.41, 0.4, 0.52, -0.37, () => 2);
      for (const x of [-0.34, 0.34]) b.box(x - 0.02, 0, -0.32, x + 0.02, 0.3, -0.28, () => 2);
      break;
    case "hydrant":
      // a red hydrant (0) with a white cap (1) and outlets on three sides
      b.mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.06, 12), 0, at(0, 0.03, 0));
      b.mesh(new THREE.CylinderGeometry(0.12, 0.13, 0.42, 12), 0, at(0, 0.27, 0));
      b.mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.04, 12), 0, at(0, 0.48, 0));
      b.mesh(new THREE.SphereGeometry(0.12, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2), 1, at(0, 0.5, 0));
      b.mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.06, 6), 1, at(0, 0.64, 0));
      for (const s of [-1, 1]) b.mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.1, 8), 0, at(s * 0.15, 0.33, 0, 1, 1, 1, 0, Math.PI / 2));
      for (const s of [-1, 1]) b.mesh(new THREE.CylinderGeometry(0.063, 0.063, 0.04, 6), 1, at(s * 0.21, 0.33, 0, 1, 1, 1, 0, Math.PI / 2));
      b.mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.08, 8), 1, at(0, 0.3, 0.15, 1, 1, 1, 0, 0, Math.PI / 2));
      break;
    case "cart": {
      // a food cart: a body (0) on two wheels with a handle (1) under a striped canopy (2)
      b.box(-0.4, 0.22, -0.22, 0.4, 0.58, 0.22, one);
      b.box(-0.43, 0.58, -0.25, 0.43, 0.61, 0.25, () => 1);
      for (const z of [-0.245, 0.245]) b.mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.04, 10), 1, at(-0.12, 0.13, z, 1, 1, 1, 0, 0, Math.PI / 2));
      for (const z of [-0.16, 0.13]) b.box(0.4, 0.46, z, 0.49, 0.49, z + 0.03, () => 1);
      b.box(0.46, 0.46, -0.16, 0.49, 0.49, 0.16, () => 1);
      b.box(0.33, 0, -0.03, 0.37, 0.22, 0.03, () => 1);
      for (const x of [-0.38, 0.38]) for (const z of [-0.2, 0.2]) b.box(x - 0.015, 0.61, z - 0.015, x + 0.015, 0.918, z + 0.015, () => 1);
      cloth(b, 2, 0.92, [[-0.28, 0.88], [0, 1.01], [0.28, 0.88]], 0.065);
      for (const x of [-0.22, 0, 0.22]) b.box(x - 0.085, 0.61, -0.13, x + 0.085, 0.69, 0.13, one, 0.018);
      break;
    }
    case "bicycle": {
      // two tyres, a saddle and a handlebar (0) on a coloured frame (1), along x
      const rod = (slot: number, from: THREE.Vector3, to: THREE.Vector3, r = 0.016) => {
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
        b.mesh(new THREE.CylinderGeometry(r, r, from.distanceTo(to), 5), slot, new THREE.Matrix4().compose(from.clone().add(to).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
      };
      const v = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);
      for (const x of [-0.27, 0.27]) b.mesh(new THREE.TorusGeometry(0.17, 0.024, 4, 16), 0, at(x, 0.2, 0));
      const [rear, front, crank, seat, head] = [v(-0.27, 0.2), v(0.27, 0.2), v(-0.03, 0.2), v(-0.1, 0.48), v(0.2, 0.48)];
      for (const wheel of [rear, front]) for (const angle of [0, Math.PI / 3, -Math.PI / 3])
        b.mesh(new THREE.BoxGeometry(0.33, 0.009, 0.009), 0, at(wheel.x, wheel.y, 0, 1, 1, 1, 0, angle));
      rod(1, rear, crank);
      rod(1, rear, seat);
      rod(1, crank, seat);
      rod(1, crank, head);
      rod(1, seat, head);
      rod(1, head, front);
      rod(1, head, v(0.2, 0.57));
      rod(0, v(0.2, 0.57, -0.13), v(0.2, 0.57, 0.13), 0.018);
      b.box(-0.17, 0.5, -0.045, -0.03, 0.53, 0.045, one);
      break;
    }
    case "car":
    case "taxi":
    case "van": {
      // D164: a car along x, its front towards +x: a body (0), glass (1), tyres and bumpers (2), lights (3); a taxi sign or a van stripe (4)
      const van = shape === "van";
      b.box(-0.47, 0.1, -0.24, 0.47, 0.33, 0.24, one);
      const roof = van ? 0.6 : 0.51;
      const rear = van ? 0.1 : -0.29;
      const front = van ? 0.46 : 0.27;
      const roofRear = van ? rear : -0.19;
      const roofFront = van ? 0.39 : 0.12;
      // Slope both windscreens while keeping the belt line level.
      const cabin = new THREE.BoxGeometry();
      const pos = cabin.getAttribute("position");
      for (let i = 0; i < pos.count; i++) {
        const top = pos.getY(i) > 0;
        const right = pos.getX(i) > 0;
        const x = top ? (right ? roofFront : roofRear) : (right ? front : rear);
        pos.setXYZ(i, x, top ? roof : 0.33, pos.getZ(i) * 0.43);
      }
      b.mesh(cabin, 1, new THREE.Matrix4());
      const halfWidth = van ? 0.245 : 0.23;
      b.box(van ? -0.475 : roofRear - 0.02, roof - 0.004, -halfWidth, roofFront + 0.02, roof + 0.04, halfWidth, one);
      if (van) {
        b.box(-0.469, 0.32, -0.239, rear, roof, 0.239, one);
        b.box(-0.45, 0.36, -0.245, 0.08, 0.43, 0.245, () => 4);
      } else {
        for (const z of [-0.22, 0.21]) b.box(-0.065, 0.33, z, -0.035, roof, z + 0.01, one);
        if (shape === "taxi") b.box(-0.1, 0.55, -0.09, 0.04, 0.64, 0.09, () => 4);
      }
      for (const x of [-0.49, 0.47]) b.box(x, 0.1, -0.22, x + 0.02, 0.17, 0.22, () => 2);
      b.box(0.47, 0.19, -0.1, 0.48, 0.25, 0.1, () => 2);
      for (const z of [-0.21, 0.12]) b.box(0.47, 0.22, z, 0.485, 0.29, z + 0.09, () => 3);
      for (const x of [-0.3, 0.3]) for (const side of [-1, 1]) {
        b.mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.07, 12), 2, at(x, 0.115, side * 0.235, 1, 1, 1, 0, 0, Math.PI / 2));
        b.mesh(new THREE.CircleGeometry(0.058, 8), 0, at(x, 0.115, side * 0.271, 1, 1, 1, side < 0 ? Math.PI : 0));
      }
      break;
    }
    case "boat":
    case "sailboat": {
      // a hull (0) floating on the water (0.85) at sea level, its bow towards -z, a darker inside with seats (1); a sailboat adds a mast
      // and a boom (1) and two sails (2)
      const big = shape === "sailboat";
      const hull = (k: number) => {
        const s = new THREE.Shape();
        const pts = [[-0.2, -0.42], [0.2, -0.42], [0.26, -0.1], [0.2, 0.2], [0, 0.46], [-0.2, 0.2], [-0.26, -0.1]] as const;
        s.moveTo(pts[0][0] * k, pts[0][1] * (big ? 1.05 : 1));
        for (const [x, y] of pts.slice(1)) s.lineTo(x * k, y * (big ? 1.05 : 1));
        s.closePath();
        return s;
      };
      const y0 = 0.76;
      const top = big ? 0.99 : 0.96;
      const body = new THREE.ExtrudeGeometry(hull(big ? 1.1 : 1), { depth: top - y0, bevelEnabled: false });
      const pos = body.getAttribute("position");
      for (let i = 0; i < pos.count; i++) {
        if (pos.getZ(i) === 0) pos.setXY(i, pos.getX(i) * 0.65, pos.getY(i) * 0.8);
      }
      b.mesh(body, 0, at(0, y0, 0, 1, 1, 1, 0, 0, -Math.PI / 2));
      b.mesh(new THREE.ShapeGeometry(hull(big ? 0.9 : 0.82)), 1, at(0, top + 0.005, 0, 0.98, 0.88, 1, 0, 0, -Math.PI / 2));
      if (!big) {
        for (const z of [-0.12, 0.14]) b.box(-0.22, top, z - 0.04, 0.22, top + 0.025, z + 0.04, () => 1);
        for (const s of [-1, 1]) {
          const angle = s * 0.36;
          b.mesh(new THREE.BoxGeometry(0.023, 0.024, 0.62), 1, at(s * 0.18, top + 0.04, 0.02, 1, 1, 1, angle));
          b.mesh(new THREE.BoxGeometry(0.079, 0.023, 0.19), 1, at(s * 0.306, top + 0.04, 0.35, 1, 1, 1, angle));
        }
      } else {
        const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
        b.mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.95, 6), 1, at(0, top + 0.47, -0.08));
        b.mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.46, 5), 1, at(0, top + 0.09, 0.15, 1, 1, 1, 0, 0, Math.PI / 2));
        const sail = (p: THREE.Vector3, q: THREE.Vector3, r: THREE.Vector3) => {
          const belly = p.clone().add(q).add(r).multiplyScalar(1 / 3);
          belly.x = 0.105;
          for (const [a, c] of [[p, q], [q, r], [r, p]] as const) {
            b.tri(2, a, c, belly);
            b.tri(2, c, a, belly);
          }
        };
        sail(v(0, top + 0.12, -0.06), v(0, top + 0.88, -0.06), v(0, top + 0.09, 0.39));
        sail(v(0, top + 0.8, -0.1), v(0, top + 0.12, -0.1), v(0, top + 0.035, -0.44));
      }
      break;
    }
    case "buoy":
      // a red float (0) on the water with a white band (1) and a light on top (2)
      b.profile(0, 10, [[0.18, 0.73], [0.26, 0.87], [0.26, 0.92], [0.17, 0.92]]);
      b.mesh(new THREE.CylinderGeometry(0.12, 0.17, 0.22, 10), 1, at(0, 1.03, 0));
      b.mesh(new THREE.CylinderGeometry(0.06, 0.12, 0.16, 10), 0, at(0, 1.22, 0));
      b.mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.11, 8), 2, at(0, 1.35, 0));
      b.mesh(new THREE.ConeGeometry(0.105, 0.07, 8), 0, at(0, 1.44, 0));
      break;
    case "anchor":
      // an iron anchor (0) standing on its arms: a shank, a stock, a ring and two flukes
      b.mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.74, 8), 0, at(0, 0.45, 0));
      b.box(-0.2, 0.72, -0.03, 0.2, 0.77, 0.03, one);
      b.mesh(new THREE.TorusGeometry(0.07, 0.022, 5, 12), 0, at(0, 0.89, 0));
      b.mesh(new THREE.TorusGeometry(0.24, 0.035, 5, 14, Math.PI), 0, at(0, 0.3, 0, 1, 1, 1, 0, Math.PI));
      for (const s of [-1, 1]) b.mesh(new THREE.ConeGeometry(0.09, 0.17, 4), 0, at(s * 0.24, 0.35, 0, 1, 1, 0.6, 0, s * 0.34));
      break;
    case "barrel": {
      // a bulging wooden barrel (0) with three iron hoops (1)
      const profile = [[0.001, 0], [0.2, 0], [0.24, 0.16], [0.255, 0.3], [0.24, 0.46], [0.2, 0.62], [0.001, 0.62]].map(([r, y]) => new THREE.Vector2(r, y));
      b.mesh(new THREE.LatheGeometry(profile, 12), 0, at(0, 0, 0));
      for (const [y, r] of [[0.08, 0.225], [0.31, 0.262], [0.54, 0.225]] as const) b.mesh(new THREE.CylinderGeometry(r, r, 0.04, 12, 1, true), 1, at(0, y, 0));
      b.mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.018, 6), 1, at(0.1, 0.625, 0));
      break;
    }
    case "snowman": {
      // three snowballs (0), a carrot nose (1), coal eyes and buttons and a hat (2), facing +z
      b.mesh(new THREE.IcosahedronGeometry(0.26, 1), 0, at(0, 0.24, 0));
      b.mesh(new THREE.IcosahedronGeometry(0.19, 1), 0, at(0, 0.58, 0));
      b.mesh(new THREE.IcosahedronGeometry(0.13, 1), 0, at(0, 0.83, 0));
      b.mesh(new THREE.ConeGeometry(0.028, 0.13, 6), 1, at(0, 0.83, 0.18, 1, 1, 1, 0, 0, Math.PI / 2));
      for (const x of [-0.045, 0.045]) b.mesh(new THREE.IcosahedronGeometry(0.02, 0), 2, at(x, 0.86, 0.115));
      for (const y of [0.52, 0.62]) b.mesh(new THREE.IcosahedronGeometry(0.024, 0), 2, at(0, y, 0.18));
      b.mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.02, 12), 2, at(0, 0.95, 0));
      b.mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.12, 12), 2, at(0, 1.02, 0));
      b.mesh(new THREE.CylinderGeometry(0.145, 0.17, 0.056, 10), 1, at(0, 0.719, 0));
      b.box(-0.115, 0.55, 0.15, -0.053, 0.74, 0.195, () => 1);
      for (const side of [-1, 1]) rodIn(b, 2, new THREE.Vector3(side * 0.12, 0.56, 0), new THREE.Vector3(side * 0.36, 0.73, 0), 0.016);
      break;
    }
    case "xmasTree": {
      // a decorated fir: three tiers (0) on a trunk (1), red baubles (2) and a star (3)
      b.box(-0.06, 0, -0.06, 0.06, 0.14, 0.06, () => 1);
      const tiers = [[0.42, 0.36, 0.3], [0.33, 0.32, 0.5], [0.22, 0.28, 0.69]] as const;
      tiers.forEach(([r, h, y], i) => {
        b.mesh(new THREE.ConeGeometry(r, h, 10), 0, at(0, y, 0, 1, 1, 1, i * 0.34));
        for (let k = 0; k < 5; k++) {
          const a = (k * Math.PI * 2) / 5 + i * 0.6;
          const rr = r * 0.82;
          b.mesh(new THREE.OctahedronGeometry(0.044, 0), 2, at(Math.cos(a) * rr, y - h / 2 + 0.05, Math.sin(a) * rr));
        }
      });
      for (const a of [0, Math.PI / 4]) b.mesh(new THREE.OctahedronGeometry(0.086), 3, at(0, 0.89, 0, 1, 1.25, 0.42, 0, a));
      break;
    }
    case "gift":
      // a wrapped box (0) with a ribbon both ways and a bow (1)
      b.box(-0.3, 0, -0.3, 0.3, 0.45, 0.3, one);
      b.box(-0.316, 0.39, -0.316, 0.316, 0.464, 0.316, one, 0.008);
      b.box(-0.317, 0, -0.06, 0.317, 0.467, 0.06, () => 1);
      b.box(-0.06, 0, -0.317, 0.06, 0.47, 0.317, () => 1);
      for (const s of [-1, 1]) b.mesh(new THREE.TorusGeometry(0.07, 0.02, 4, 9), 1, at(s * 0.065, 0.51, 0, 1.3, 0.68, 1, 0, s * 0.48));
      break;
    case "drift":
      // a low heap of snow (0)
      b.mesh(new THREE.IcosahedronGeometry(0.4, 1), 0, at(-0.08, 0.1, 0.04, 1.04, 0.43, 1.0, 0, 0.09));
      b.mesh(new THREE.IcosahedronGeometry(0.28, 1), 0, at(0.2, 0.08, -0.14, 1.04, 0.62, 1.1, 0.5));
      break;
    case "iceSculpture": {
      // an ice swan (0) on a block of snow (1), its neck curving forward (-z)
      const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
      b.box(-0.3, 0, -0.3, 0.3, 0.12, 0.3, () => 1, 0.048);
      b.mesh(new THREE.IcosahedronGeometry(0.2, 1), 0, at(0, 0.3, 0.04, 1, 0.75, 1.35));
      for (const s of [-1, 1]) b.mesh(new THREE.IcosahedronGeometry(0.16, 1), 0, at(s * 0.12, 0.36, 0.08, 0.44, 0.88, 1.12, 0, -s * 0.4, -0.4));
      b.mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([v(0, 0.34, -0.14), v(0, 0.56, -0.12), v(0, 0.72, -0.18), v(0, 0.71, -0.27)]), 10, 0.035, 6), 0, at(0, 0, 0));
      b.mesh(new THREE.IcosahedronGeometry(0.064, 0), 0, at(0, 0.71, -0.28));
      b.mesh(new THREE.ConeGeometry(0.02, 0.08, 5), 0, at(0, 0.7, -0.35, 1, 1, 1, 0, 0, -Math.PI / 2));
      b.mesh(new THREE.ConeGeometry(0.07, 0.16, 5), 0, at(0, 0.42, 0.3, 1, 1, 1, 0, 0, 1));
      break;
    }
    case "sled":
      // a sled along x: seat slats (0) on struts and runners that curl up at the front (1)
      for (const z of [-0.2, 0.2]) {
        b.box(-0.42, 0, z - 0.02, 0.3, 0.035, z + 0.02, () => 1);
        b.mesh(new THREE.BoxGeometry(0.16, 0.035, 0.04), 1, at(0.36, 0.06, z, 1, 1, 1, 0, 0.8));
        for (const x of [-0.3, 0.15]) b.box(x - 0.02, 0.035, z - 0.02, x + 0.02, 0.18, z + 0.02, () => 1);
      }
      for (let k = 0; k < 4; k++) b.box(-0.4 + k * 0.18, 0.18, -0.26, -0.4 + k * 0.18 + 0.15, 0.22, 0.26, one);
      b.box(-0.38, 0.22, -0.24, -0.34, 0.32, 0.24, one);
      b.box(-0.38, 0.32, -0.24, -0.34, 0.39, 0.24, one);
      break;
    // ---- unique pieces (D167): opened by learned letters ----
    case "fountain":
      // a round basin (0) full of water (1), a pillar with an upper bowl and a jet
      b.profile(0, 14, [[0.42, 0], [0.48, 0.16], [0.48, 0.25], [0.42, 0.25], [0.42, 0.2]]);
      b.mesh(new THREE.CircleGeometry(0.424, 14), 1, at(0, 0.22, 0, 1, 1, 1, 0, 0, -Math.PI / 2));
      b.profile(0, 8, [[0.14, 0.21], [0.06, 0.32], [0.055, 0.54], [0.12, 0.61]]);
      b.mesh(new THREE.CylinderGeometry(0.22, 0.12, 0.08, 12), 0, at(0, 0.64, 0));
      b.mesh(new THREE.CircleGeometry(0.2, 12), 1, at(0, 0.683, 0, 1, 1, 1, 0, 0, -Math.PI / 2));
      b.mesh(new THREE.ConeGeometry(0.06, 0.2, 8), 1, at(0, 0.79, 0));
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3;
        const p = (r: number, y: number) => new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
        rodIn(b, 1, p(0.18, 0.68), p(0.26, 0.605), 0.019);
        rodIn(b, 1, p(0.26, 0.605), p(0.33, 0.22), 0.016);
      }
      break;
    case "windmill": {
      // a tapering tower (0) under a conical cap (1), four sails (2) turning on a hub at its front (+z)
      b.mesh(new THREE.CylinderGeometry(0.24, 0.36, 0.62, 8), 0, at(0, 0.31, 0, 1, 1, 1, Math.PI / 8));
      b.mesh(new THREE.ConeGeometry(0.3, 0.26, 8), 1, at(0, 0.75, 0, 1, 1, 1, Math.PI / 8));
      b.box(-0.04, 0.6, 0.2, 0.04, 0.68, 0.34, () => 1);
      b.box(-0.06, 0, 0.32, 0.06, 0.19, 0.37, () => 1);
      b.mesh(new THREE.CylinderGeometry(0.069, 0.069, 0.095, 8), 1, at(0, 0.64, 0.36, 1, 1, 1, 0, 0, Math.PI / 2));
      for (let k = 0; k < 4; k++) {
        const a = Math.PI / 4 + (k * Math.PI) / 2;
        b.mesh(new THREE.BoxGeometry(0.135, 0.31, 0.02), 2, at(-Math.sin(a) * 0.325, 0.64 + Math.cos(a) * 0.325, 0.36, 1, 1, 1, 0, a));
        b.mesh(new THREE.BoxGeometry(0.025, 0.48, 0.023), 1, at(-Math.sin(a) * 0.24, 0.64 + Math.cos(a) * 0.24, 0.38, 1, 1, 1, 0, a));
      }
      break;
    }
    case "balloon":
      // a striped envelope (0) narrowing to its mouth, above a wicker basket (1) on four ropes (2)
      b.profile(0, 16, [[0.08, 0.24], [0.16, 0.32], [0.32, 0.53], [0.365, 0.69], [0.32, 0.84], [0.205, 0.95], [0.09, 0.99], [0.001, 0.99]], true);
      b.mesh(new THREE.CylinderGeometry(0.105, 0.085, 0.05, 10), 2, at(0, 0.25, 0));
      b.box(-0.12, 0, -0.12, 0.12, 0.14, 0.12, () => 1, -0.012);
      for (const x of [-0.1, 0.1]) for (const z of [-0.1, 0.1]) rodIn(b, 2, new THREE.Vector3(x, 0.14, z), new THREE.Vector3(x * 0.65, 0.24, z * 0.65), 0.008);
      break;
    case "ferrisWheel": {
      // a wheel of two rims and spokes (0) on an axle, eight cabins (1) round it, on two A-frames (2)
      const hub = 0.52;
      const r = 0.4;
      for (const z of [-0.08, 0.08]) {
        b.mesh(new THREE.TorusGeometry(r, 0.018, 4, 16), 0, at(0, hub, z));
        for (let k = 0; k < 4; k++) b.mesh(new THREE.BoxGeometry(0.018, r * 2, 0.018), 0, at(0, hub, z, 1, 1, 1, 0, (k * Math.PI) / 4));
      }
      b.mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 8), 2, at(0, hub, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        b.box(Math.cos(a) * r - 0.058, hub + Math.sin(a) * r - 0.1, -0.07, Math.cos(a) * r + 0.058, hub + Math.sin(a) * r - 0.025, 0.07, () => 1, -0.012);
        b.box(Math.cos(a) * r - 0.07, hub + Math.sin(a) * r - 0.025, -0.079, Math.cos(a) * r + 0.07, hub + Math.sin(a) * r, 0.079, () => 2);
      }
      for (const z of [-0.14, 0.14]) for (const x of [-0.3, 0.3]) rodIn(b, 2, new THREE.Vector3(x, 0, z), new THREE.Vector3(0, hub, z), 0.022);
      break;
    }
    case "beacon":
      // the top of a lighthouse: a red gallery (0) with a railing (2), a glowing lantern (1) and a red cap with a finial
      b.mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.12, 12), 0, at(0, 0.06, 0));
      b.mesh(new THREE.TorusGeometry(0.44, 0.015, 4, 16), 2, at(0, 0.3, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        b.box(Math.cos(a) * 0.44 - 0.012, 0.12, Math.sin(a) * 0.44 - 0.012, Math.cos(a) * 0.44 + 0.012, 0.3, Math.sin(a) * 0.44 + 0.012, () => 2);
      }
      b.mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.4, 12), 1, at(0, 0.32, 0));
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3;
        b.mesh(new THREE.BoxGeometry(0.021, 0.4, 0.021), 2, at(0.258 * Math.cos(a), 0.32, 0.258 * Math.sin(a)));
      }
      b.mesh(new THREE.ConeGeometry(0.34, 0.3, 12), 0, at(0, 0.67, 0));
      b.mesh(new THREE.IcosahedronGeometry(0.052, 0), 2, at(0, 0.85, 0));
      break;
    case "chest":
      // a wooden chest (0) with golden bands and a lock (1), gold heaped on its lid (2)
      b.box(-0.36, 0, -0.24, 0.36, 0.34, 0.24, one);
      b.box(-0.37, 0.34, -0.25, 0.37, 0.46, 0.25, one, 0.036);
      for (const x of [-0.25, 0.19]) b.box(x, 0, -0.255, x + 0.06, 0.47, 0.255, () => 1);
      b.box(-0.05, 0.24, 0.24, 0.05, 0.38, 0.27, () => 1);
      for (const x of [-0.13, 0, 0.13]) b.mesh(new THREE.IcosahedronGeometry(0.085), 2, at(x, 0.475, 0, 1, 0.8, 1, x * 5));
      break;
    case "chestBase":
      // the chest of the case above without its lid: the body, the lower half of the bands and the lock, and a low rim round the opening
      b.box(-0.36, 0, -0.24, 0.36, 0.34, 0.24, one);
      for (const x of [-0.25, 0.19]) b.box(x, 0, -0.255, x + 0.06, 0.34, 0.255, () => 1);
      b.box(-0.05, 0.24, 0.24, 0.05, 0.38, 0.27, () => 1);
      b.box(-0.36, 0.34, -0.24, 0.36, 0.4, -0.19, one);
      b.box(-0.36, 0.34, 0.19, 0.36, 0.4, 0.24, one);
      b.box(-0.36, 0.34, -0.19, -0.31, 0.4, 0.19, one);
      b.box(0.31, 0.34, -0.19, 0.36, 0.4, 0.19, one);
      break;
    case "chestLid":
      // the lid with the upper half of the bands and the heap on it, in the same place as in the whole chest
      b.box(-0.37, 0.34, -0.25, 0.37, 0.46, 0.25, one, 0.036);
      for (const x of [-0.25, 0.19]) b.box(x, 0.34, -0.255, x + 0.06, 0.47, 0.255, () => 1);
      for (const x of [-0.13, 0, 0.13]) b.mesh(new THREE.IcosahedronGeometry(0.085), 2, at(x, 0.475, 0, 1, 0.8, 1, x * 5));
      break;
    case "sphinx":
      // a lying lion of sandstone (0), its face towards +x, with a striped headdress (1)
      b.box(-0.4, 0, -0.2, 0.46, 0.08, 0.2, one, 0.025);
      b.box(-0.3, 0.08, -0.15, 0.2, 0.32, 0.15, one, 0.048);
      for (const z of [-0.14, 0.04]) b.box(0.2, 0.08, z, 0.44, 0.15, z + 0.1, one);
      b.box(0.12, 0.08, -0.13, 0.3, 0.48, 0.13, one);
      b.box(0.16, 0.48, -0.1, 0.36, 0.7, 0.1, one);
      b.box(0.14, 0.5, -0.14, 0.3, 0.74, 0.14, () => 1, -0.04);
      for (const z of [-0.14, 0.1]) b.box(0.24, 0.3, z, 0.32, 0.52, z + 0.04, () => 1);
      b.box(-0.36, 0.08, 0.1, -0.3, 0.2, 0.18, one);
      b.box(0.36, 0.54, -0.04, 0.405, 0.625, 0.04, one, 0.013);
      for (const z of [-0.082, 0.033]) b.box(0.36, 0.623, z, 0.37, 0.649, z + 0.049, () => 1);
      break;
    case "dragonEgg":
      // a speckled egg (0) in a straw nest (1), glowing through its cracks (2)
      b.mesh(new THREE.TorusGeometry(0.28, 0.1, 5, 12), 1, at(0, 0.1, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      b.mesh(new THREE.CylinderGeometry(0.3, 0.26, 0.08, 12), 1, at(0, 0.04, 0));
      b.profile(0, 12, [[0.02, 0.12], [0.18, 0.21], [0.235, 0.37], [0.212, 0.52], [0.15, 0.65], [0.07, 0.73], [0.001, 0.75]]);
      for (const [x, y, z] of [[0.21, 0.45, 0], [-0.1, 0.56, 0.18], [0.05, 0.3, -0.2], [-0.17, 0.36, -0.08]] as const) b.mesh(new THREE.IcosahedronGeometry(0.04, 0), 2, at(x, y, z, 1, 1.6, 1));
      break;
    case "runeStone":
      // a standing stone (0) carved with glowing runes (1) on both faces
      b.box(-0.21, 0, -0.11, 0.21, 0.86, 0.11, one);
      b.box(-0.21, 0.86, -0.11, 0.21, 0.98, 0.11, one, 0.078);
      b.box(-0.28, 0, -0.18, 0.28, 0.14, 0.18, one, 0.065);
      for (const [x, y, w, h] of [[-0.08, 0.72, 0.04, 0.16], [0.06, 0.74, 0.12, 0.03], [0.06, 0.66, 0.03, 0.12], [-0.06, 0.48, 0.12, 0.03], [0.07, 0.46, 0.03, 0.18], [-0.1, 0.28, 0.03, 0.14], [0.04, 0.26, 0.14, 0.03]] as const) {
        b.box(x - w / 2, y - h / 2, 0.11, x + w / 2, y + h / 2, 0.125, () => 1);
        b.box(-x - w / 2, y - h / 2, -0.125, -x + w / 2, y + h / 2, -0.11, () => 1);
      }
      break;
    case "bell":
      // a great bronze bell (0) hung in a wooden frame (1)
      for (const x of [-0.44, 0.36]) {
        b.box(x, 0, -0.06, x + 0.08, 0.95, 0.06, () => 1);
        b.box(x - 0.04, 0, -0.2, x + 0.12, 0.06, 0.2, () => 1);
      }
      b.box(-0.46, 0.88, -0.07, 0.46, 0.98, 0.07, () => 1);
      b.box(-0.03, 0.8, -0.03, 0.03, 0.88, 0.03, one);
      b.profile(0, 14, [[0.24, 0.295], [0.29, 0.295], [0.29, 0.33], [0.204, 0.39], [0.145, 0.58], [0.13, 0.74], [0.085, 0.8], [0.001, 0.81]]);
      b.mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.22, 6), 0, at(0, 0.37, 0));

      b.mesh(new THREE.IcosahedronGeometry(0.052, 0), 0, at(0, 0.25, 0));
      break;
    case "rocket":
      // a white body (0) with a red nose and three fins (1), a window and a flame (2)
      b.mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.5, 14), 0, at(0, 0.4, 0));
      b.mesh(new THREE.ConeGeometry(0.13, 0.3, 14), 1, at(0, 0.8, 0));
      b.mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.02, 10), 2, at(0, 0.52, 0.135, 1, 1, 1, 0, 0, Math.PI / 2));
      b.mesh(new THREE.CylinderGeometry(0.135, 0.14, 0.05, 12), 1, at(0, 0.35, 0));
      b.mesh(new THREE.CylinderGeometry(0.08, 0.11, 0.06, 10), 0, at(0, 0.13, 0));
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI * 2) / 3 + Math.PI / 2;
        b.mesh(new THREE.BoxGeometry(0.13, 0.29, 0.035), 1, at(Math.cos(a) * 0.2, 0.2, -Math.sin(a) * 0.2, 1, 1, 1, a, 0.48));
      }
      b.mesh(new THREE.ConeGeometry(0.09, 0.12, 10), 2, at(0, 0.06, 0, 1, 1, 1, 0, Math.PI));
      break;
    case "satellite":
      // a golden body (0) on a pole, two solar wings (1) on an arm, a dish and an aerial (2)
      b.box(-0.18, 0, -0.18, 0.18, 0.05, 0.18, () => 2);
      b.mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 6), 2, at(0, 0.2, 0));
      b.box(-0.13, 0.35, -0.13, 0.13, 0.65, 0.13, one, 0.024);
      b.box(-0.49, 0.49, -0.015, 0.49, 0.51, 0.015, () => 2);
      for (const x of [-0.5, 0.24]) for (let i = 0; i < 3; i++)
        b.box(x + i * 0.09, 0.37, -0.023, x + i * 0.09 + 0.08, 0.63, 0.023, () => 1);
      b.mesh(new THREE.CylinderGeometry(0.16, 0.04, 0.06, 14), 2, at(0, 0.663, 0, 1, 1, 1, 0, 0.4));
      b.mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.24, 4), 2, at(0, 0.77, 0));
      break;
    case "robot":
      // a friendly robot facing +z: a body and head (0), glowing eyes, chest light and aerial bulb (1), dark limbs (2)
      for (const x of [-0.14, 0.04]) {
        b.box(x, 0.05, -0.08, x + 0.1, 0.3, 0.08, () => 2);
        b.box(x - 0.02, 0, -0.08, x + 0.12, 0.05, 0.12, () => 2);
      }
      b.box(-0.2, 0.3, -0.13, 0.2, 0.62, 0.13, one);
      b.box(-0.06, 0.44, 0.13, 0.06, 0.52, 0.14, () => 1);
      for (const x of [-0.28, 0.2]) b.box(x, 0.32, -0.05, x + 0.08, 0.6, 0.05, () => 2);
      b.box(-0.05, 0.62, -0.05, 0.05, 0.64, 0.05, () => 2);
      b.box(-0.165, 0.64, -0.125, 0.165, 0.88, 0.125, one, 0.022);
      b.box(-0.128, 0.703, 0.111, 0.128, 0.82, 0.131, () => 2);
      for (const x of [-0.1, 0.03]) b.box(x, 0.729, 0.131, x + 0.07, 0.792, 0.15, () => 1);
      b.box(-0.01, 0.86, -0.01, 0.01, 0.93, 0.01, () => 2);
      b.mesh(new THREE.IcosahedronGeometry(0.044, 0), 1, at(0, 0.95, 0));
      break;
    case "teleporter":
      // an eight-sided platform (0) with three posts, a glowing pad and rings of light (1) floating above it
      b.mesh(new THREE.CylinderGeometry(0.46, 0.48, 0.1, 8), 0, at(0, 0.05, 0, 1, 1, 1, Math.PI / 8));
      b.mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.02, 16), 1, at(0, 0.11, 0));
      for (const y of [0.35, 0.6, 0.85]) b.mesh(new THREE.TorusGeometry(0.23 + y * 0.12, 0.017, 4, 16), 1, at(0, y, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI * 2) / 3;
        const [x, z] = [Math.cos(a) * 0.4, Math.sin(a) * 0.4];
        b.box(x - 0.05, 0.1, z - 0.05, x + 0.05, 0.9, z + 0.05, one, 0.025);
        b.mesh(new THREE.IcosahedronGeometry(0.04, 0), 1, at(x, 0.93, z));
      }
      break;
    case "telescope": {
      // a brass tube (0) aimed at the sky on a dark tripod (1), a glass lens at its end (2)
      const top = new THREE.Vector3(0, 0.46, 0);
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI * 2) / 3 + 0.3;
        rodIn(b, 1, top, new THREE.Vector3(Math.cos(a) * 0.3, 0, Math.sin(a) * 0.3), 0.018);
      }
      b.mesh(new THREE.IcosahedronGeometry(0.07), 1, at(0, 0.47, 0));
      const tilt = -0.9;
      const [dx, dy] = [-Math.sin(tilt) * 0.35, Math.cos(tilt) * 0.35];
      b.mesh(new THREE.CylinderGeometry(0.095, 0.052, 0.7, 12), 0, at(0.05, 0.6, 0, 1, 1, 1, 0, tilt));
      for (const d of [-0.32, 0.85]) b.mesh(new THREE.CylinderGeometry(d < 0 ? 0.08 : 0.103, d < 0 ? 0.08 : 0.103, 0.04, 10), 1, at(0.05 + dx * d, 0.6 + dy * d, 0, 1, 1, 1, 0, tilt));
      b.mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.02, 12), 2, at(0.05 + dx, 0.6 + dy, 0, 1, 1, 1, 0, tilt));
      b.mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.08, 8), 1, at(0.05 - dx * 1.1, 0.6 - dy * 1.1, 0, 1, 1, 1, 0, tilt));
      break;
    }
    case "trophy":
      // a golden cup (0) with two handles on a black marble base (1)
      b.box(-0.2, 0, -0.2, 0.2, 0.16, 0.2, () => 1, 0.04);
      b.box(-0.15, 0.16, -0.15, 0.15, 0.22, 0.15, () => 1);
      b.mesh(new THREE.CylinderGeometry(0.04, 0.1, 0.22, 12), 0, at(0, 0.33, 0));
      b.mesh(new THREE.IcosahedronGeometry(0.065), 0, at(0, 0.44, 0));
      b.profile(0, 14, [[0.045, 0.46], [0.14, 0.51], [0.21, 0.6], [0.24, 0.8], [0.215, 0.8], [0.18, 0.61], [0.001, 0.51]]);
      b.mesh(new THREE.TorusGeometry(0.24, 0.02, 4, 14), 0, at(0, 0.81, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      b.mesh(new THREE.TorusGeometry(0.1, 0.022, 4, 10, Math.PI), 0, at(0.22, 0.66, 0, 1, 1, 1, 0, -Math.PI / 2));
      b.mesh(new THREE.TorusGeometry(0.1, 0.022, 4, 10, Math.PI), 0, at(-0.22, 0.66, 0, 1, 1, 1, 0, Math.PI / 2));
      break;
    case "globe":
      // the Earth (0), tilted on its axis inside a brass ring on a stand (1)
      b.mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.06, 14), 1, at(0, 0.03, 0));
      b.mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.2, 8), 1, at(0, 0.16, 0));
      b.mesh(new THREE.SphereGeometry(0.3, 16, 10), 0, at(0, 0.56, 0, 1, 1, 1, -0.6, 0.4), true);
      b.mesh(new THREE.TorusGeometry(0.34, 0.018, 4, 22), 1, at(0, 0.56, 0, 1, 1, 1, 0, 0.4));
      b.mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.73, 6), 1, at(0, 0.56, 0, 1, 1, 1, 0, 0.4));
      break;
    case "crystalTree": {
      // a dark twisted trunk and branches (0) bearing glowing crystals (1)
      b.mesh(new THREE.CylinderGeometry(0.06, 0.11, 0.5, 6), 0, at(0, 0.25, 0, 1, 1, 1, 0.3));
      const fork = new THREE.Vector3(0, 0.45, 0);
      for (const [x, z] of [[0.18, 0.04], [-0.16, -0.05], [0.04, 0.18], [-0.04, -0.18]] as const) rodIn(b, 0, fork, new THREE.Vector3(x, 0.62, z), 0.03);
      for (const [x, y, z, s] of [[0, 0.75, 0, 0.17], [0.2, 0.66, 0.05, 0.13], [-0.18, 0.68, -0.06, 0.14], [0.05, 0.62, 0.2, 0.12], [-0.05, 0.64, -0.2, 0.12], [0, 0.86, 0, 0.09]] as const) {
        b.mesh(new THREE.OctahedronGeometry(s, 0), 1, at(x, y, z, 0.85, 1.65, 0.85, x * 3, -x * 2, z * 2));
      }
      break;
    }
    case "meteorite":
      // a crater of dark rock (0) holding a fallen stone that still glows (1), with a few fragments
      b.mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.06, 10), 0, at(0, 0.03, 0));
      b.mesh(new THREE.TorusGeometry(0.375, 0.094, 5, 10), 0, at(0, 0.06, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      b.mesh(new THREE.DodecahedronGeometry(0.26, 0), 1, at(0, 0.28, 0, 1.03, 1.15, 0.91, 0.4, 0.52));
      for (const [x, z, s] of [[0.32, 0.12, 0.06], [-0.28, 0.2, 0.05], [0.1, -0.33, 0.05], [-0.22, -0.24, 0.04]] as const) b.mesh(new THREE.IcosahedronGeometry(s, 0), 0, at(x, 0.09, z));
      break;
    case "typewriter":
      // a vintage typewriter: a dark body and roller (0), rows of ivory keys (1) and a sheet of paper (2)
      b.box(-0.36, 0, -0.3, 0.36, 0.08, 0.3, one);
      b.box(-0.36, 0.08, -0.3, 0.36, 0.32, -0.08, one);
      for (let r = 0; r < 4; r++) {
        const y = 0.09 + r * 0.05;
        const z = 0.22 - r * 0.09;
        b.box(-0.34, 0.08, z - 0.045, 0.34, y + 0.02, z + 0.045, one);
        for (let k = 0; k < 8; k++) b.mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.02, 6), 1, at(-0.28 + k * 0.08 + (r % 2) * 0.02, y + 0.03, z));
      }
      b.mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.78, 12), 0, at(0, 0.36, -0.2, 1, 1, 1, 0, Math.PI / 2));
      for (const x of [-0.41, 0.41]) b.mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.04, 10), 0, at(x, 0.36, -0.2, 1, 1, 1, 0, Math.PI / 2));
      b.box(-0.2, 0.36, -0.215, 0.2, 0.72, -0.205, () => 2);
      for (let i = 0; i < 4; i++) b.box(-0.15, 0.49 + i * 0.05, -0.205, i ? 0.15 : 0.05, 0.503 + i * 0.05, -0.201, one);
      b.box(-0.16, 0.1, 0.26, 0.16, 0.135, 0.3, () => 1);
      b.box(-0.44, 0.38, -0.22, -0.4, 0.4, -0.1, one);
      break;
    case "quill": {
      // D172: a crystal quill (1) with a golden shaft (2) dipped in an inkwell on a round marble plinth (0) with a golden rim
      b.mesh(new THREE.CylinderGeometry(0.3, 0.33, 0.12, 14), 0, at(0, 0.06, 0));
      b.mesh(new THREE.TorusGeometry(0.3, 0.014, 4, 18), 2, at(0, 0.12, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      b.profile(0, 10, [[0.001, 0.12], [0.12, 0.12], [0.13, 0.2], [0.1, 0.27], [0.06, 0.29], [0.06, 0.32]]);
      b.mesh(new THREE.TorusGeometry(0.062, 0.012, 4, 10), 2, at(0, 0.32, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      const from = new THREE.Vector3(0, 0.22, 0);
      const to = new THREE.Vector3(0.2, 0.98, 0.06);
      rodIn(b, 2, from, to, 0.011);
      // the vane: a leaf-shaped blade along the upper part of the shaft, seen from both sides, a little curved
      const dir = to.clone().sub(from).normalize();
      const side = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0.3, 0, 1)).normalize();
      const bend = new THREE.Vector3().crossVectors(side, dir).normalize();
      const point = (u: number, s: number) => {
        const w = 0.095 * Math.pow(Math.sin((Math.PI * (u - 0.3)) / 0.72), 0.75) * (s < 0 ? 0.8 : 1);
        return from.clone().lerp(to, u).addScaledVector(side, s * w).addScaledVector(bend, 0.03 * Math.sin(Math.PI * (u - 0.3) / 0.72) * Math.abs(s));
      };
      const steps = 8;
      for (let i = 0; i < steps; i++) {
        const [u0, u1] = [0.3 + (0.7 * i) / steps, 0.3 + (0.7 * (i + 1)) / steps];
        for (const s of [-1, 1]) {
          const [a, c, d, e] = [from.clone().lerp(to, u0), from.clone().lerp(to, u1), point(u1, s), point(u0, s)];
          b.tri(1, a, c, d);
          b.tri(1, a, d, e);
          b.tri(1, a, d, c);
          b.tri(1, a, e, d);
        }
      }
      break;
    }
    case "alphabetTree": {
      // D172: a tree (bark 0, leaves 1) whose fruit are ivory keycaps (2), one for each of a few letters
      b.mesh(new THREE.CylinderGeometry(0.065, 0.1, 0.5, 7), 0, at(0, 0.25, 0, 1, 1, 1, 0.3));
      rodIn(b, 0, new THREE.Vector3(0, 0.38, 0), new THREE.Vector3(-0.17, 0.56, 0.07), 0.035);
      rodIn(b, 0, new THREE.Vector3(0, 0.42, 0), new THREE.Vector3(0.16, 0.6, -0.05), 0.032);
      const crowns = [[0, 0.7, 0, 0.3], [-0.2, 0.6, 0.08, 0.19], [0.19, 0.63, -0.06, 0.19], [0.02, 0.86, -0.04, 0.17]] as const;
      for (const [x, y, z, r] of crowns) b.mesh(new THREE.IcosahedronGeometry(r, 0), 1, at(x, y, z, 1, 0.9, 1, x * 7));
      // keycaps hanging on the crown, their tops turned outwards
      const caps = [[0.55, 0.3], [1.9, 0.1], [3.1, 0.45], [4.3, -0.05], [5.4, 0.35], [0.9, -0.35], [2.6, -0.3], [4.9, -0.4]] as const;
      for (const [turn, lift] of caps) {
        const n = new THREE.Vector3(Math.cos(turn) * Math.cos(lift), Math.sin(lift), Math.sin(turn) * Math.cos(lift));
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
        const c = new THREE.Vector3(0, 0.7, 0).addScaledVector(n, 0.29);
        b.mesh(new THREE.BoxGeometry(0.085, 0.04, 0.085), 2, new THREE.Matrix4().compose(c, q, new THREE.Vector3(1, 1, 1)));
        b.mesh(new THREE.BoxGeometry(0.065, 0.025, 0.065), 2, new THREE.Matrix4().compose(c.clone().addScaledVector(n, 0.03), q, new THREE.Vector3(1, 1, 1)));
      }
      break;
    }
    // ---- D172: the second piece of every achievement ----
    case "stopwatch": {
      // a bronze stopwatch (0) on a little stand, an ivory dial (1) with dark hands and ticks (2), the crown and its ring on top
      b.box(-0.24, 0, -0.14, 0.24, 0.07, 0.14, one, 0.02);
      for (const x of [-0.12, 0.12]) rodIn(b, 0, new THREE.Vector3(x, 0.06, 0), new THREE.Vector3(x * 0.6, 0.22, 0), 0.025);
      const hub = new THREE.Vector3(0, 0.47, 0);
      b.mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.12, 20), 0, at(hub.x, hub.y, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      for (const z of [0.061, -0.061]) b.mesh(new THREE.CylinderGeometry(0.255, 0.255, 0.004, 20), 1, at(hub.x, hub.y, z, 1, 1, 1, 0, 0, Math.PI / 2));
      for (const s of [1, -1]) {
        const z = s * 0.066;
        for (let k = 0; k < 12; k++) {
          const a = (k * Math.PI) / 6;
          b.mesh(new THREE.BoxGeometry(0.012, k % 3 ? 0.03 : 0.05, 0.004), 2, at(Math.sin(a) * 0.215, hub.y + Math.cos(a) * 0.215, z, 1, 1, 1, 0, -a));
        }
        b.mesh(new THREE.BoxGeometry(0.018, 0.17, 0.005), 2, at(Math.sin(0.9) * 0.08, hub.y + Math.cos(0.9) * 0.08, z * 1.03, 1, 1, 1, 0, -0.9));
        b.mesh(new THREE.BoxGeometry(0.01, 0.21, 0.005), 2, at(Math.sin(-2.3) * 0.1, hub.y + Math.cos(-2.3) * 0.1, z * 1.06, 1, 1, 1, 0, 2.3));
        b.mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.01, 8), 2, at(0, hub.y, z * 1.08, 1, 1, 1, 0, 0, Math.PI / 2));
      }
      b.mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.08, 8), 0, at(0, 0.8, 0));
      b.mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 10), 0, at(0, 0.85, 0));
      b.mesh(new THREE.TorusGeometry(0.055, 0.014, 4, 12), 0, at(0, 0.92, 0));
      break;
    }
    case "raceFlag": {
      // a chequered flag (1) on a silver pole (0) in a stone base (2); the cloth is a grid so that it can flutter (sky.ts, `pennant`)
      b.mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.08, 10), 2, at(0, 0.04, 0));
      b.mesh(new THREE.CylinderGeometry(0.022, 0.026, 1.02, 8), 0, at(0, 0.51, 0));
      b.mesh(new THREE.IcosahedronGeometry(0.04, 0), 0, at(0, 1.04, 0));
      const [cols, rows] = [8, 4];
      const cell = (i: number, j: number) => new THREE.Vector3(0.025 + (0.5 * i) / cols, 0.55 + (0.4 * j) / rows, 0);
      const flat = (v: THREE.Vector3): [number, number] => [(v.x - 0.025) / 0.5, (v.y - 0.55) / 0.4];
      for (let i = 0; i < cols; i++)
        for (let j = 0; j < rows; j++) {
          const [a, c, d, e] = [cell(i, j), cell(i + 1, j), cell(i + 1, j + 1), cell(i, j + 1)];
          b.tri(1, a, c, d, flat);
          b.tri(1, a, d, e, flat);
          b.tri(1, a, d, c, flat);
          b.tri(1, a, e, d, flat);
        }
      break;
    }
    case "bolt": {
      // a golden lightning bolt (0) on a dark marble pedestal (1)
      b.box(-0.3, 0, -0.2, 0.3, 0.16, 0.2, () => 1, 0.03);
      b.box(-0.24, 0.16, -0.15, 0.24, 0.21, 0.15, () => 1);
      const s = new THREE.Shape();
      const pts = [[-0.05, 0.2], [0.15, 0.56], [0.03, 0.56], [0.19, 0.97], [-0.05, 0.97], [-0.16, 0.58], [-0.03, 0.58]] as const;
      s.moveTo(pts[0][0], pts[0][1]);
      for (const [x, y] of pts.slice(1)) s.lineTo(x, y);
      s.closePath();
      const bolt = new THREE.ExtrudeGeometry(s, { depth: 0.07, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 1 });
      b.mesh(bolt.translate(0, 0, -0.035), 0, new THREE.Matrix4());
      break;
    }
    case "comet": {
      // a glowing comet (1) with a long tail, held up on a thin rod over a dark rock (0)
      b.mesh(new THREE.DodecahedronGeometry(0.24, 0), 0, at(0, 0.1, 0, 1.2, 0.5, 1.1, 0.4));
      rodIn(b, 0, new THREE.Vector3(0, 0.15, 0), new THREE.Vector3(0.1, 0.66, 0), 0.016);
      const head = new THREE.Vector3(0.14, 0.74, 0);
      b.mesh(new THREE.IcosahedronGeometry(0.13, 1), 1, at(head.x, head.y, head.z));
      // the tail: three cones streaming away from the head
      for (const [dx, dy, dz, r, len] of [[-1, -0.35, 0, 0.12, 0.6], [-1, -0.1, 0.25, 0.07, 0.45], [-1, -0.55, -0.2, 0.06, 0.42]] as const) {
        const d = new THREE.Vector3(dx, dy, dz).normalize();
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), d);
        b.mesh(new THREE.ConeGeometry(r, len, 7, 1, true), 1, new THREE.Matrix4().compose(head.clone().addScaledVector(d, len / 2 - 0.02), q, new THREE.Vector3(1, 1, 1)));
      }
      break;
    }
    case "gem": {
      // a flawless diamond (0) on a velvet cushion (1) on a golden stand (2)
      b.profile(2, 12, [[0.2, 0], [0.2, 0.05], [0.09, 0.1], [0.07, 0.24], [0.17, 0.3]]);
      b.box(-0.2, 0.3, -0.2, 0.2, 0.4, 0.2, () => 1, 0.04);
      for (const [x, z] of [[-0.19, -0.19], [0.19, -0.19], [-0.19, 0.19], [0.19, 0.19]] as const) b.mesh(new THREE.IcosahedronGeometry(0.025, 0), 2, at(x, 0.36, z));
      b.mesh(new THREE.LatheGeometry([new THREE.Vector2(0.001, 0.42), new THREE.Vector2(0.18, 0.62), new THREE.Vector2(0.12, 0.72), new THREE.Vector2(0.001, 0.72)], 8), 0, at(0, 0, 0, 1, 1, 1, Math.PI / 8));
      break;
    }
    case "laurel": {
      // a laurel wreath (0) standing on a marble column (1), tied at its bottom with a ribbon (2)
      b.profile(1, 10, [[0.18, 0], [0.18, 0.07], [0.1, 0.11], [0.075, 0.36], [0.13, 0.4], [0.13, 0.43]]);
      const centre = new THREE.Vector3(0, 0.7, 0);
      for (let k = 0; k < 18; k++) {
        const a = -Math.PI / 2 + 0.35 + (k / 17) * (2 * Math.PI - 0.7);
        for (const side of [-1, 1]) {
          const r = 0.25 + side * 0.035;
          const p = new THREE.Vector3(Math.cos(a) * r, centre.y + Math.sin(a) * r, side * 0.012);
          b.mesh(new THREE.IcosahedronGeometry(1, 0), 0, at(p.x, p.y, p.z, 0.055, 0.022, 0.03, 0, a + Math.PI / 2 + side * 0.5));
        }
      }
      b.mesh(new THREE.BoxGeometry(0.07, 0.06, 0.05), 2, at(0, centre.y - 0.25, 0));
      for (const s of [-1, 1]) b.mesh(new THREE.BoxGeometry(0.04, 0.14, 0.015), 2, at(s * 0.04, centre.y - 0.33, 0.01, 1, 1, 1, 0, s * 0.35));
      break;
    }
    case "books": {
      // a stack of thick books: red and blue covers (0, 2) round ivory pages (1), each a little turned
      const sizes = [[0.62, 0.11, 0.46, 0.1], [0.56, 0.09, 0.42, -0.15], [0.5, 0.12, 0.38, 0.22], [0.46, 0.08, 0.34, -0.05], [0.4, 0.1, 0.3, 0.3]] as const;
      let y = 0;
      sizes.forEach(([w, h, d, turn], i) => {
        const cover = i % 2 ? 2 : 0;
        const m = (x: number, yy: number, z: number) => at(Math.cos(turn) * x + Math.sin(turn) * z, yy, -Math.sin(turn) * x + Math.cos(turn) * z, 1, 1, 1, turn);
        b.mesh(new THREE.BoxGeometry(w, 0.016, d), cover, m(0, y + 0.008, 0));
        b.mesh(new THREE.BoxGeometry(w, 0.016, d), cover, m(0, y + h - 0.008, 0));
        b.mesh(new THREE.BoxGeometry(0.02, h, d), cover, m(-w / 2 + 0.01, y + h / 2, 0));
        b.mesh(new THREE.BoxGeometry(w - 0.03, h - 0.03, d - 0.02), 1, m(0.005, y + h / 2, 0));
        y += h;
      });
      break;
    }
    case "owl": {
      // a stone owl (0) with glowing amber eyes (1), a dark beak and claws (2), on a stone plinth
      b.box(-0.26, 0, -0.22, 0.26, 0.1, 0.22, one, 0.02);
      b.mesh(new THREE.IcosahedronGeometry(1, 1), 0, at(0, 0.36, 0, 0.22, 0.27, 0.19));
      b.mesh(new THREE.IcosahedronGeometry(1, 1), 0, at(0, 0.7, 0.01, 0.19, 0.15, 0.17));
      for (const s of [-1, 1]) {
        b.mesh(new THREE.ConeGeometry(0.045, 0.12, 5), 0, at(s * 0.12, 0.85, 0, 1, 1, 1, 0, -s * 0.35));
        b.mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.02, 12), 1, at(s * 0.075, 0.72, 0.15, 1, 1, 1, 0, 0, Math.PI / 2 - 0.15));
        b.mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.012, 8), 2, at(s * 0.075, 0.72, 0.163, 1, 1, 1, 0, 0, Math.PI / 2 - 0.15));
        b.mesh(new THREE.IcosahedronGeometry(1, 0), 0, at(s * 0.2, 0.36, -0.01, 0.06, 0.2, 0.14, 0, s * 0.15));
        b.box(s * 0.07 - 0.035, 0.1, 0.09, s * 0.07 + 0.035, 0.13, 0.17, () => 2);
      }
      b.mesh(new THREE.ConeGeometry(0.025, 0.07, 4), 2, at(0, 0.66, 0.17, 1, 1, 1, 0, 0, Math.PI - 0.4));
      break;
    }
    case "scroll": {
      // a great scroll of parchment (0) between two wooden rollers (1), lines of writing (2), on a dark iron stand (2)
      b.box(-0.36, 0, -0.14, 0.36, 0.05, 0.14, () => 2);
      for (const x of [-0.33, 0.33]) b.box(x - 0.02, 0.05, -0.02, x + 0.02, 0.92, 0.02, () => 2);
      for (const y of [0.22, 0.86]) {
        b.mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.62, 10), 1, at(0, y, 0, 1, 1, 1, 0, Math.PI / 2));
        for (const x of [-0.33, 0.33]) b.mesh(new THREE.IcosahedronGeometry(0.035, 0), 1, at(x, y, 0));
      }
      b.box(-0.28, 0.22, -0.006, 0.28, 0.86, 0.006, one);
      for (let i = 0; i < 9; i++) {
        const w = 0.42 - (i % 3) * 0.08;
        for (const z of [0.008, -0.008]) b.box(-0.22, 0.3 + i * 0.058, z - 0.002, -0.22 + w, 0.312 + i * 0.058, z + 0.002, () => 2);
      }
      break;
    }
    case "abcBlocks": {
      // toy letter blocks stacked three, two, one, in red, blue and yellow (0..2), each face with a framed plate of the next colour
      const size = 0.27;
      const blocks = [[-0.29, 0, 0, 0.05], [0, 0, 0.02, -0.08], [0.29, 0, -0.01, 0.12], [-0.145, 1, 0, -0.1], [0.145, 1, 0.01, 0.07], [0, 2, 0, 0.2]] as const;
      blocks.forEach(([x, level, z, turn], i) => {
        const y = level * size + size / 2;
        const colour = i % 3;
        b.mesh(new THREE.BoxGeometry(size, size, size), colour, at(x, y, z, 1, 1, 1, turn));
        const plate = (i + 1) % 3;
        for (let k = 0; k < 4; k++) {
          const a = turn + (k * Math.PI) / 2;
          const [nx, nz] = [Math.sin(a), Math.cos(a)];
          b.mesh(new THREE.BoxGeometry(size * 0.66, size * 0.66, 0.012), plate, at(x + nx * (size / 2 + 0.004), y, z + nz * (size / 2 + 0.004), 1, 1, 1, a));
        }
        b.mesh(new THREE.BoxGeometry(size * 0.66, 0.012, size * 0.66), plate, at(x, y + size / 2 + 0.004, z, 1, 1, 1, turn));
      });
      break;
    }
    // ---- D191: rare pieces paid with album letters (their front faces +z) ----
    case "manhole": {
      // a cast-iron cover (0) with raised rings and bars, set in a square of asphalt (1)
      b.box(-0.48, 0, -0.48, 0.48, 0.03, 0.48, () => 1);
      b.mesh(new THREE.CylinderGeometry(0.4, 0.42, 0.05, 28), 0, at(0, 0.045, 0));
      for (const r of [0.33, 0.2]) b.mesh(new THREE.TorusGeometry(r, 0.016, 4, 28), 0, at(0, 0.072, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      for (let k = 0; k < 4; k++) b.mesh(new THREE.BoxGeometry(0.62, 0.022, 0.03), 0, at(0, 0.077, 0, 1, 1, 1, (k * Math.PI) / 4));
      b.mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 12), 0, at(0, 0.085, 0));
      break;
    }
    case "duck": {
      // a giant rubber duck (0) with an orange beak (1) and dark eyes (2)
      b.mesh(new THREE.SphereGeometry(1, 18, 12), 0, at(0, 0.25, -0.04, 0.31, 0.24, 0.37));
      b.mesh(new THREE.ConeGeometry(0.11, 0.2, 10), 0, at(0, 0.4, -0.37, 1, 1, 1, 0, 0, -0.8));
      for (const s of [-1, 1]) b.mesh(new THREE.SphereGeometry(1, 12, 8), 0, at(s * 0.28, 0.3, -0.06, 0.06, 0.13, 0.21, 0, s * 0.2));
      b.mesh(new THREE.SphereGeometry(0.175, 16, 12), 0, at(0, 0.6, 0.14));
      b.mesh(new THREE.SphereGeometry(1, 12, 8), 1, at(0, 0.56, 0.32, 0.11, 0.045, 0.1));
      for (const s of [-1, 1]) b.mesh(new THREE.SphereGeometry(0.026, 8, 6), 2, at(s * 0.085, 0.67, 0.28));
      break;
    }
    case "scooter": {
      // a kick scooter: a blue deck and stem (0), black wheels (1), red grips (2)
      b.box(-0.07, 0.07, -0.36, 0.07, 0.11, 0.26, one, 0.01);
      for (const z of [-0.36, 0.33]) {
        b.part(z < 0 ? "wheelBack" : "wheelFront");
        b.mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.05, 14), 1, at(0, 0.075, z, 1, 1, 1, 0, Math.PI / 2));
      }
      b.part("base");
      b.box(-0.02, 0.06, -0.44, 0.02, 0.15, -0.3, one);
      rodIn(b, 0, new THREE.Vector3(0, 0.08, 0.33), new THREE.Vector3(0, 0.88, 0.25), 0.025);
      rodIn(b, 0, new THREE.Vector3(-0.2, 0.88, 0.25), new THREE.Vector3(0.2, 0.88, 0.25), 0.02);
      for (const s of [-1, 1]) rodIn(b, 2, new THREE.Vector3(s * 0.2, 0.88, 0.25), new THREE.Vector3(s * 0.29, 0.88, 0.25), 0.03);
      break;
    }
    case "inkwell": {
      // a dark glass inkwell (0) with a golden collar on a golden tray (2), a white quill (1) dipped in it
      b.box(-0.3, 0, -0.3, 0.3, 0.04, 0.3, () => 2, 0.012);
      b.profile(0, 14, [[0.001, 0.04], [0.2, 0.04], [0.25, 0.1], [0.25, 0.27], [0.17, 0.36], [0.09, 0.4], [0.09, 0.46], [0.001, 0.46]]);
      b.mesh(new THREE.TorusGeometry(0.095, 0.018, 4, 14), 2, at(0, 0.44, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      const from = new THREE.Vector3(0.01, 0.38, 0), to = new THREE.Vector3(0.24, 0.98, -0.08);
      b.part("quill");
      rodIn(b, 1, from, to, 0.01);
      const dir = to.clone().sub(from).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      b.mesh(new THREE.SphereGeometry(1, 10, 6), 1, new THREE.Matrix4().compose(from.clone().addScaledVector(dir, 0.43), q, new THREE.Vector3(0.075, 0.24, 0.014)));
      break;
    }
    case "streetClock": {
      // a green iron street clock (0): a base, a post and a round head with ivory dials (1), dark hands and ticks (2), a golden finial (3)
      b.profile(0, 12, [[0.16, 0], [0.16, 0.06], [0.1, 0.1], [0.06, 0.13], [0.001, 0.13]]);
      b.mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.56, 10), 0, at(0, 0.4, 0));
      const hub = 0.77;
      b.mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.11, 22), 0, at(0, hub, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      for (const s of [1, -1]) {
        const z = s * 0.056;
        b.mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.004, 22), 1, at(0, hub, z, 1, 1, 1, 0, 0, Math.PI / 2));
        for (let k = 0; k < 12; k++) {
          const a = (k * Math.PI) / 6;
          b.mesh(new THREE.BoxGeometry(0.012, k % 3 ? 0.022 : 0.04, 0.004), 2, at(Math.sin(a) * 0.125, hub + Math.cos(a) * 0.125, z * 1.04, 1, 1, 1, 0, -a));
        }
        b.part("hour");
        b.mesh(new THREE.BoxGeometry(0.016, 0.08, 0.005), 2, at(Math.sin(1.4) * 0.04, hub + Math.cos(1.4) * 0.04, z * 1.08, 1, 1, 1, 0, -1.4));
        b.part("minute");
        b.mesh(new THREE.BoxGeometry(0.011, 0.11, 0.005), 2, at(0, hub + 0.055, z * 1.1));
        b.part("base");
      }
      b.mesh(new THREE.IcosahedronGeometry(0.035, 0), 3, at(0, 0.98, 0));
      break;
    }
    case "phoneBooth": {
      // a red telephone booth (0): glass panes (1) with glazing bars, lit signs under the roof (2), a dark telephone inside (3)
      b.box(-0.34, 0, -0.34, 0.34, 0.04, 0.34, one);
      for (const x of [-0.31, 0.31]) for (const z of [-0.31, 0.31]) b.box(x - 0.035, 0.04, z - 0.035, x + 0.035, 0.9, z + 0.035, one);
      b.box(-0.36, 0.9, -0.36, 0.36, 0.96, 0.36, one, 0.02);
      b.box(-0.3, 0.96, -0.3, 0.3, 1, 0.3, one, 0.05);
      for (const s of [-1, 1]) {
        b.box(-0.27, 0.8, s * 0.33 - 0.012, 0.27, 0.88, s * 0.33 + 0.012, () => 2);
        b.box(s * 0.33 - 0.012, 0.8, -0.27, s * 0.33 + 0.012, 0.88, 0.27, () => 2);
      }
      // the panes on four sides (the front one is the door) and their bars
      for (const s of [-1, 1]) {
        b.box(-0.28, 0.08, s * 0.31 - 0.008, 0.28, 0.78, s * 0.31 + 0.008, () => 1);
        b.box(s * 0.31 - 0.008, 0.08, -0.28, s * 0.31 + 0.008, 0.78, 0.28, () => 1);
        for (const y of [0.3, 0.55]) {
          b.box(-0.28, y - 0.012, s * 0.31 - 0.014, 0.28, y + 0.012, s * 0.31 + 0.014, one);
          b.box(s * 0.31 - 0.014, y - 0.012, -0.28, s * 0.31 + 0.014, y + 0.012, 0.28, one);
        }
        b.box(-0.012, 0.08, s * 0.31 - 0.014, 0.012, 0.78, s * 0.31 + 0.014, one);
        b.box(s * 0.31 - 0.014, 0.08, -0.012, s * 0.31 + 0.014, 0.78, 0.012, one);
      }
      b.box(-0.08, 0.04, -0.34, 0.08, 0.08, -0.3, one);
      b.part("phone");
      b.box(-0.07, 0.45, -0.3, 0.07, 0.6, -0.24, () => 3);
      break;
    }
    case "vending": {
      // a blue vending machine (0): a glass window (1) with rows of lit goods (2), a dark coin panel and tray (3)
      b.box(-0.36, 0, -0.27, 0.36, 0.96, 0.27, one, 0.015);
      // (the glass is opaque: the goods stand just in front of it, as if seen through)
      b.box(-0.3, 0.32, 0.27, 0.12, 0.9, 0.275, () => 1);
      for (let row = 0; row < 4; row++) {
        const y = 0.36 + row * 0.14;
        b.box(-0.3, y - 0.01, 0.275, 0.12, y, 0.3, () => 3);
        for (let col = 0; col < 4; col++) {
          const x = -0.25 + col * 0.1;
          b.box(x - 0.035, y, 0.275, x + 0.035, y + 0.09, 0.295, () => 2);
        }
      }
      b.box(0.16, 0.55, 0.27, 0.32, 0.88, 0.29, () => 3);
      for (let k = 0; k < 3; k++) b.box(0.19 + k * 0.045, 0.78, 0.29, 0.22 + k * 0.045, 0.81, 0.3, () => 2);
      b.box(-0.3, 0.08, 0.27, 0.12, 0.24, 0.29, () => 3);
      break;
    }
    case "hourglass": {
      // an hourglass: wooden plates and posts (0), a glass body (1), sand in the lower bulb (2)
      for (const y of [0.035, 0.935]) b.mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.07, 6), 0, at(0, y, 0));
      for (let k = 0; k < 3; k++) {
        const a = (k * 2 * Math.PI) / 3;
        rodIn(b, 0, new THREE.Vector3(Math.cos(a) * 0.23, 0.07, Math.sin(a) * 0.23), new THREE.Vector3(Math.cos(a) * 0.23, 0.9, Math.sin(a) * 0.23), 0.024);
      }
      b.profile(2, 16, [[0.001, 0.07], [0.17, 0.08], [0.21, 0.18], [0.2, 0.27], [0.001, 0.27]]);
      b.profile(1, 16, [[0.2, 0.27], [0.13, 0.4], [0.03, 0.48], [0.03, 0.52], [0.13, 0.6], [0.21, 0.74], [0.17, 0.86], [0.001, 0.87]]);
      b.profile(2, 12, [[0.001, 0.62], [0.12, 0.62], [0.001, 0.69]]);
      break;
    }
    case "gramophone": {
      // a gramophone: a wooden box (0), a black record (2) on the turntable, a golden arm and a big golden horn (1)
      b.box(-0.27, 0, -0.24, 0.27, 0.22, 0.24, one, 0.02);
      b.box(-0.24, 0.22, -0.21, 0.24, 0.24, 0.21, one);
      b.part("record");
      b.mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.015, 24), 2, at(-0.03, 0.25, 0.02));
      b.mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 10), 1, at(-0.03, 0.262, 0.02));
      b.part("base");
      b.mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.08, 10), 1, at(0.2, 0.28, -0.16));
      rodIn(b, 1, new THREE.Vector3(0.2, 0.32, -0.16), new THREE.Vector3(0.05, 0.3, 0.12), 0.012);
      // the crank on the side
      rodIn(b, 1, new THREE.Vector3(0.27, 0.12, 0), new THREE.Vector3(0.34, 0.12, 0), 0.012);
      rodIn(b, 1, new THREE.Vector3(0.34, 0.12, 0), new THREE.Vector3(0.34, 0.04, 0.05), 0.012);
      // the horn: a flared trumpet rising from the arm's post towards the front; drawn on both sides so its inside shows
      const horn = [new THREE.Vector2(0.025, 0), new THREE.Vector2(0.03, 0.15), new THREE.Vector2(0.05, 0.3), new THREE.Vector2(0.1, 0.42), new THREE.Vector2(0.2, 0.5), new THREE.Vector2(0.27, 0.53)];
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-0.25, 0.75, 0.6).normalize());
      const base = new THREE.Vector3(0.2, 0.32, -0.16);
      b.mesh(new THREE.LatheGeometry(horn, 18), 1, new THREE.Matrix4().compose(base, q, new THREE.Vector3(1, 1, 1)));
      b.mesh(new THREE.LatheGeometry(horn, 18), 1, new THREE.Matrix4().compose(base, q, new THREE.Vector3(-0.97, 1, 0.97)));
      break;
    }
    case "goldenKey": {
      // a large golden key (0) on a red velvet cushion (2) on a dark marble pedestal (1)
      b.box(-0.3, 0, -0.24, 0.3, 0.12, 0.24, () => 1, 0.03);
      b.box(-0.25, 0.12, -0.19, 0.25, 0.16, 0.19, () => 1);
      b.mesh(new THREE.SphereGeometry(1, 14, 8), 2, at(0, 0.2, 0, 0.42, 0.07, 0.3));
      const y = 0.29;
      b.part("key");
      b.mesh(new THREE.TorusGeometry(0.1, 0.032, 6, 18), 0, at(-0.24, y, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      b.mesh(new THREE.TorusGeometry(0.045, 0.014, 4, 12), 0, at(-0.24, y + 0.005, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      b.mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.46, 10), 0, at(0.08, y, 0, 1, 1, 1, 0, Math.PI / 2));
      for (const x of [-0.11, -0.08]) b.mesh(new THREE.TorusGeometry(0.036, 0.012, 4, 10), 0, at(x, y, 0, 1, 1, 1, Math.PI / 2));
      b.box(0.18, y - 0.022, 0.02, 0.24, y + 0.022, 0.14, () => 0);
      b.box(0.26, y - 0.022, 0.02, 0.3, y + 0.022, 0.11, () => 0);
      b.box(0.2, y - 0.022, 0.1, 0.27, y + 0.022, 0.14, () => 0);
      break;
    }
    case "magicLamp": {
      // a golden genie lamp (0) on a purple cushion (1), a wisp of magic (2) curling out of its spout
      b.box(-0.3, 0, -0.26, 0.3, 0.12, 0.26, () => 1, 0.04);
      for (const [x, z] of [[-0.28, -0.24], [0.28, -0.24], [-0.28, 0.24], [0.28, 0.24]] as const) b.mesh(new THREE.ConeGeometry(0.025, 0.08, 6), 0, at(x, 0.07, z, 1, 1, 1, 0, Math.PI));
      b.part("lamp");
      b.profile(0, 12, [[0.08, 0.12], [0.1, 0.15], [0.05, 0.18]]);
      b.mesh(new THREE.SphereGeometry(1, 16, 10), 0, at(0, 0.25, 0, 0.2, 0.1, 0.15));
      b.mesh(new THREE.ConeGeometry(0.045, 0.32, 10), 0, at(0.27, 0.3, 0, 1, 1, 1, 0, -1.15));
      b.mesh(new THREE.TorusGeometry(0.075, 0.018, 4, 12, Math.PI * 1.3), 0, at(-0.21, 0.27, 0, 1, 1, 1, 0, Math.PI * 0.35));
      b.profile(0, 12, [[0.001, 0.34], [0.09, 0.34], [0.06, 0.38], [0.02, 0.42], [0.001, 0.45]]);
      b.mesh(new THREE.IcosahedronGeometry(0.025, 0), 0, at(0, 0.46, 0));
      b.part("wisp");
      for (const [x, y, z, r] of [[0.43, 0.42, 0, 0.05], [0.46, 0.55, 0.04, 0.065], [0.38, 0.68, -0.02, 0.075], [0.3, 0.8, 0.05, 0.07], [0.36, 0.92, 0, 0.05]] as const)
        b.mesh(new THREE.IcosahedronGeometry(r, 1), 2, at(x, y, z));
      break;
    }
    case "piano": {
      // a black grand piano (0) with its lid propped open, white keys (1) and golden pedals and prop (2); it faces +z
      const outline = () => {
        const s = new THREE.Shape();
        s.moveTo(-0.42, -0.36);
        s.lineTo(0.42, -0.36);
        s.lineTo(0.42, -0.08);
        s.bezierCurveTo(0.42, 0.12, 0.08, 0.06, 0.02, 0.3);
        s.quadraticCurveTo(-0.04, 0.47, -0.24, 0.47);
        s.lineTo(-0.42, 0.47);
        s.closePath();
        return s;
      };
      // the shape is drawn in x and -z, then stood up: its depth becomes the height
      const body = new THREE.ExtrudeGeometry(outline(), { depth: 0.17, bevelEnabled: false, curveSegments: 10 });
      b.mesh(body, 0, at(0, 0.46, 0, 1, 1, 1, 0, 0, -Math.PI / 2));
      b.part("lid");
      const lid = new THREE.ExtrudeGeometry(outline(), { depth: 0.02, bevelEnabled: false, curveSegments: 10 });
      // hinged along the straight bass side (x = -0.42) and lifted on the curved side
      const hinge = new THREE.Matrix4().makeTranslation(-0.42, 0.63, 0).multiply(new THREE.Matrix4().makeRotationZ(0.42)).multiply(new THREE.Matrix4().makeTranslation(0.42, 0, 0));
      b.mesh(lid, 0, hinge.multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)));
      rodIn(b, 2, new THREE.Vector3(0.3, 0.63, 0.1), new THREE.Vector3(0.24, 0.9, 0.1), 0.01);
      b.part("base");
      for (const [x, z] of [[-0.36, 0.3], [0.36, 0.3], [-0.3, -0.38]] as const) b.mesh(new THREE.CylinderGeometry(0.035, 0.028, 0.46, 8), 0, at(x, 0.23, z));
      b.box(-0.08, 0, 0.18, 0.08, 0.04, 0.24, () => 0);
      for (const x of [-0.04, 0, 0.04]) b.box(x - 0.012, 0.04, 0.22, x + 0.012, 0.05, 0.27, () => 2);
      rodIn(b, 0, new THREE.Vector3(0, 0.04, 0.21), new THREE.Vector3(0, 0.46, 0.3), 0.015);
      // the keyboard in front: white keys and the black ones over them
      b.box(-0.4, 0.52, 0.36, 0.4, 0.58, 0.48, () => 0);
      b.box(-0.37, 0.58, 0.36, 0.37, 0.6, 0.47, () => 1);
      for (let k = 0; k < 14; k++) if (k % 7 !== 2 && k % 7 !== 6) b.box(-0.36 + k * 0.052, 0.6, 0.36, -0.336 + k * 0.052, 0.615, 0.42, () => 0);
      break;
    }
    case "carousel": {
      // a little carousel: a blue wooden platform (3), golden poles and finial (1), white horses (2), a striped canopy (0)
      b.mesh(new THREE.CylinderGeometry(0.46, 0.47, 0.08, 24), 3, at(0, 0.04, 0));
      b.mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.74, 10), 1, at(0, 0.45, 0));
      b.profile(0, 16, [[0.48, 0.76], [0.48, 0.8], [0.26, 0.9], [0.001, 0.98]]);
      for (let k = 0; k < 16; k++) {
        const a = (k * Math.PI) / 8;
        b.mesh(new THREE.SphereGeometry(0.03, 6, 4), 1, at(Math.cos(a) * 0.48, 0.75, Math.sin(a) * 0.48));
      }
      b.mesh(new THREE.IcosahedronGeometry(0.035, 0), 1, at(0, 0.99, 0));
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2 + Math.PI / 4;
        const [x, z] = [Math.cos(a) * 0.32, Math.sin(a) * 0.32];
        b.mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.7, 6), 1, at(x, 0.43, z));
        // a horse facing along the ride (the tangent (-sin a, cos a): a box turned by -a), raised on its pole; `along` is along the ride
        const y = 0.3 + (k % 2) * 0.08;
        b.part(`horse${k}`);
        const m = (up: number, along: number, w: number, h: number, d: number) =>
          b.mesh(new THREE.BoxGeometry(w, h, d), 2, at(x - Math.sin(a) * along, y + up, z + Math.cos(a) * along, 1, 1, 1, -a));
        m(0, 0, 0.07, 0.09, 0.2);
        m(0.08, 0.1, 0.06, 0.12, 0.06);
        m(0.13, 0.14, 0.05, 0.05, 0.08);
        for (const s of [-0.07, 0.07]) m(-0.08, s, 0.05, 0.1, 0.03);
        b.part("base");
      }
      break;
    }
    case "armillary": {
      // an armillary sphere: golden rings (1) about a small globe, on a bronze stand (0) and a marble foot (2)
      b.profile(2, 14, [[0.22, 0], [0.22, 0.06], [0.15, 0.1], [0.1, 0.14], [0.001, 0.14]]);
      b.mesh(new THREE.CylinderGeometry(0.03, 0.045, 0.2, 10), 0, at(0, 0.24, 0));
      const c = new THREE.Vector3(0, 0.62, 0);
      // the meridian holding it, the axis tilted, the equator and the ecliptic about it
      b.mesh(new THREE.TorusGeometry(0.33, 0.016, 4, 32), 0, at(c.x, c.y, c.z));
      b.part("sphere");
      const tilt = new THREE.Euler(0, 0, 0.41);
      const rot = (ry: number, rx: number) => new THREE.Matrix4().makeTranslation(c.x, c.y, c.z).multiply(new THREE.Matrix4().makeRotationFromEuler(tilt)).multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, 0)));
      b.mesh(new THREE.TorusGeometry(0.29, 0.014, 4, 32), 1, rot(0, Math.PI / 2));
      b.mesh(new THREE.TorusGeometry(0.29, 0.014, 4, 32), 1, rot(0, Math.PI / 2 + 0.41));
      b.mesh(new THREE.TorusGeometry(0.29, 0.012, 4, 32), 1, rot(0, 0));
      b.mesh(new THREE.TorusGeometry(0.29, 0.012, 4, 32), 1, rot(Math.PI / 2, 0));
      // the two tropics, smaller rings either side of the equator along the axis
      for (const d of [0.21, -0.21]) b.mesh(new THREE.TorusGeometry(0.2, 0.01, 4, 24), 1, rot(0, Math.PI / 2).multiply(new THREE.Matrix4().makeTranslation(0, 0, d)));
      b.mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.72, 6), 1, rot(0, 0));
      b.mesh(new THREE.SphereGeometry(0.07, 14, 10), 1, at(c.x, c.y, c.z));
      break;
    }
    case "crown": {
      // a royal crown (0) set with red gems (1), on a blue velvet cushion (2) with golden tassels
      b.box(-0.32, 0, -0.32, 0.32, 0.16, 0.32, () => 2, 0.05);
      for (const x of [-0.31, 0.31]) for (const z of [-0.31, 0.31]) b.mesh(new THREE.ConeGeometry(0.03, 0.1, 6), 0, at(x, 0.08, z, 1, 1, 1, 0, Math.PI));
      b.part("crown");
      b.profile(0, 24, [[0.2, 0.16], [0.21, 0.2], [0.2, 0.32], [0.215, 0.34]]);
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        const [x, z] = [Math.cos(a) * 0.2, Math.sin(a) * 0.2];
        b.mesh(new THREE.ConeGeometry(0.045, 0.16, 4), 0, at(x * 1.02, 0.41, z * 1.02, 1, 1, 1, -a));
        b.mesh(new THREE.SphereGeometry(0.025, 8, 6), 0, at(x * 1.02, 0.5, z * 1.02));
        b.mesh(new THREE.OctahedronGeometry(0.03, 0), 1, at(Math.cos(a + Math.PI / 8) * 0.215, 0.255, Math.sin(a + Math.PI / 8) * 0.215));
      }
      // two arches over the top, the orb and its cross
      for (const ry of [0, Math.PI / 2]) b.mesh(new THREE.TorusGeometry(0.19, 0.018, 4, 16, Math.PI), 0, at(0, 0.33, 0, 1, 0.9, 1, ry));
      b.mesh(new THREE.SphereGeometry(0.045, 10, 8), 0, at(0, 0.55, 0));
      b.box(-0.012, 0.58, -0.012, 0.012, 0.68, 0.012, () => 0);
      b.box(-0.04, 0.625, -0.012, 0.04, 0.65, 0.012, () => 0);
      b.mesh(new THREE.OctahedronGeometry(0.04, 0), 1, at(0, 0.27, 0.215));
      break;
    }
    case "goldenRing": {
      // a great golden ring (0) standing in a stone base (2), a diamond (1) in its setting on top
      b.box(-0.3, 0, -0.18, 0.3, 0.1, 0.18, () => 2, 0.025);
      b.box(-0.18, 0.1, -0.12, 0.18, 0.14, 0.12, () => 2);
      const c = 0.49;
      b.part("ring");
      b.mesh(new THREE.TorusGeometry(0.31, 0.055, 10, 36), 0, at(0, c, 0, 1, 1, 1, 0.3));
      const top = c + 0.31 + 0.04;
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2 + Math.PI / 4;
        rodIn(b, 0, new THREE.Vector3(0, top - 0.02, 0), new THREE.Vector3(Math.cos(a) * 0.05, top + 0.07, Math.sin(a) * 0.05), 0.01);
      }
      b.mesh(new THREE.CylinderGeometry(0.05, 0.035, 0.04, 10), 0, at(0, top, 0));
      b.mesh(new THREE.LatheGeometry([new THREE.Vector2(0.001, top + 0.01), new THREE.Vector2(0.075, top + 0.08), new THREE.Vector2(0.05, top + 0.12), new THREE.Vector2(0.001, top + 0.12)], 8), 1, at(0, 0, 0, 1, 1, 1, Math.PI / 8));
      break;
    }
    case "letter": {
      if (letterPedestal) {
        b.box(-0.46, 0, -0.23, 0.46, 0.09, 0.23, one);
        b.box(-0.43, 0.09, -0.17, 0.43, 0.14, 0.17, one);
      }
      const contours = glyph.map((row) => {
        const points: THREE.Vector2[] = [];
        for (let i = 0; i < row.length; i += 2)
          points.push(new THREE.Vector2((row[i]! - 5) * 0.071, 0.158 + row[i + 1]! * 0.086));
        return points;
      });
      const outline = new THREE.Shape(contours[0]);
      outline.holes = contours.slice(1).map((points) => new THREE.Path(points));
      // Pale front and back, with a contrasting stone bevel around every opening.
      const depth = 0.065;
      const letter = new THREE.ExtrudeGeometry(outline, {
        depth, bevelSegments: 1, bevelSize: 0.021, bevelThickness: 0.014,
      }).translate(0, 0, -depth / 2);
      const pos = letter.getAttribute("position");
      for (const { start, count, materialIndex } of letter.groups) {
        const point = (i: number) => new THREE.Vector3().fromBufferAttribute(pos, i);
        for (let i = start; i < start + count; i += 3)
          b.tri(materialIndex === 0 ? 1 : 0, point(i), point(i + 1), point(i + 2));
      }
      letter.dispose();
      break;
    }
  }
  return b.build(remap);
}

const cache = new Map<string, THREE.BufferGeometry>();
/** one geometry per shape (a letter monument per letter) */
/** a cube in one material group (the region cube meshes of engine.ts pick top and side pictures in their shader) */
export function plainCubeGeometry(): THREE.BufferGeometry {
  const key = "cube|0,0,0";
  let g = cache.get(key);
  if (!g) {
    g = make("cube", [], [0, 0, 0]);
    cache.set(key, g);
  }
  return g;
}

export function shapeGeometry(t: BlockType): THREE.BufferGeometry {
  const remap = slotsOf(t);
  const shape = t.id === "canvas" ? "canopy" : t.id === "magic_portal" ? "portal" : t.shape;
  const key = `${shape === "letter" ? `letter:${t.id}` : shape}|${remap.join(",")}`;
  let g = cache.get(key);
  if (!g) {
    g = make(shape, t.glyph, remap);
    cache.set(key, g);
  }
  return g;
}

/** The wizard uses the same extruded glyph as the monument, without its pedestal. */
export function freestandingLetterGeometry(t: BlockType): THREE.BufferGeometry {
  const key = `freestanding-letter:${t.id}`;
  let geometry = cache.get(key);
  if (!geometry) {
    geometry = make("letter", t.glyph, slotsOf(t), false);
    cache.set(key, geometry);
  }
  return geometry;
}

/** D162: a roof piece or stairs turned into an outer (hip) or inner (valley) corner; `s` is where the second slope rises (local ±x) */
function makeCorner(shape: BlockShape, kind: "outer" | "inner", s: 1 | -1, remap: readonly number[]): THREE.BufferGeometry {
  const b = new Builder();
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  /** a flat polygon, wound so its normal points along `out` */
  const face = (slot: number, pts: THREE.Vector3[], out: THREE.Vector3, uv?: (v: THREE.Vector3) => readonly [number, number]) => {
    for (let i = 1; i + 1 < pts.length; i++) {
      const [a, c, d] = [pts[0]!, pts[i]!, pts[i + 1]!];
      const n = new THREE.Vector3().subVectors(c, a).cross(new THREE.Vector3().subVectors(d, a));
      if (n.dot(out) >= 0) b.tri(slot, a, c, d, uv);
      else b.tri(slot, a, d, c, uv);
    }
  };
  // D163: the slope rising towards s·x carries the roof's surface turned a quarter, so its rows of tiles run along its eave like those of
  // the slope rising towards -z (whose texture runs from the ridge, v = 0, down to the eave, v = 1) and meet them on the hip or valley
  const across = (p: THREE.Vector3) => [s * p.z + 0.5, 0.5 - s * p.x] as const;
  if (shape === "stairs") {
    steps(b, kind, s);
    return b.build(remap);
  }
  // a roof: the slope (0) rises towards -z and towards s·x; the lower of the two (outer) or the higher (inner); the rest (1)
  const h = s * 0.5;
  const [q0, a0, c0, d0] = [v(h, 0, -0.5), v(-h, 0, -0.5), v(h, 0, 0.5), v(-h, 0, 0.5)];
  const [q1, a1, c1] = [v(h, 1, -0.5), v(-h, 1, -0.5), v(h, 1, 0.5)];
  if (kind === "outer") {
    face(0, [q1, a0, d0], v(-s, 1, 0), across);
    face(0, [q1, d0, c0], v(0, 1, 1));
    face(1, [a0, q0, q1], v(0, 0, -1));
    face(1, [q0, c0, q1], v(s, 0, 0));
  } else {
    face(0, [d0, a1, q1], v(0, 1, 1));
    face(0, [d0, q1, c1], v(-s, 1, 0), across);
    face(1, [a0, q0, q1, a1], v(0, 0, -1));
    face(1, [q0, c0, c1, q1], v(s, 0, 0));
    face(1, [a0, a1, d0], v(-s, 0, 0));
    face(1, [c0, c1, d0], v(0, 0, 1));
  }
  face(1, [a0, d0, c0, q0], v(0, -1, 0));
  return b.build(remap);
}

/** D162: the corner form of a roof piece or stairs (one geometry per shape, form and surfaces) */
export function cornerGeometry(t: BlockType, kind: "outer" | "inner", side: 1 | -1): THREE.BufferGeometry {
  const remap = slotsOf(t);
  const key = `${t.shape}:${kind}:${side}|${remap.join(",")}`;
  let g = cache.get(key);
  if (!g) {
    g = makeCorner(t.shape, kind, side, remap);
    cache.set(key, g);
  }
  return g;
}

/**
 * The two halves of a treasure chest for its opening animation: the body with a rim, and the lid, moved so that its back hinge is the
 * origin. The surfaces are the same as the whole chest's, so swapping the standing chest for these shows no seam.
 */
export function chestPartGeometry(t: BlockType, part: "base" | "lid"): THREE.BufferGeometry {
  const remap = slotsOf(t);
  const key = `chest:${part}|${remap.join(",")}`;
  let g = cache.get(key);
  if (!g) {
    g = make(part === "base" ? "chestBase" : "chestLid", t.glyph, remap);
    if (part === "lid") {
      g.translate(0, -0.34, 0.25);
      g.computeBoundingSphere();
      g.computeBoundingBox();
    }
    cache.set(key, g);
  }
  return g;
}

/** one moving piece of an animated block: its geometry is in block coordinates moved so that `pivot` is the origin */
export interface AnimPart { name: string; geometry: THREE.BufferGeometry; pivot: readonly [number, number, number]; parent?: string }
type PartDef = { name: string; pivot: readonly [number, number, number]; parent?: string; build: (b: Builder) => void };
const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/**
 * The blocks that open, nod or squash when clicked (interactions.ts) are drawn in pieces while they play, with the same surfaces as the
 * whole block (the standing block is hidden meanwhile), so a piece can turn on its own hinge. The pieces together are the whole block
 * (parts that hide inside others may differ in what is not visible); parents come before their children.
 */
const ANIM: Readonly<Record<string, readonly PartDef[]>> = {
  owl: [
    { name: "body", pivot: [0, 0, 0], build: (b) => {
      b.box(-0.26, 0, -0.22, 0.26, 0.1, 0.22, one, 0.02);
      b.mesh(new THREE.IcosahedronGeometry(1, 1), 0, at(0, 0.36, 0, 0.22, 0.27, 0.19));
      for (const s of [-1, 1]) {
        b.mesh(new THREE.IcosahedronGeometry(1, 0), 0, at(s * 0.2, 0.36, -0.01, 0.06, 0.2, 0.14, 0, s * 0.15));
        b.box(s * 0.07 - 0.035, 0.1, 0.09, s * 0.07 + 0.035, 0.13, 0.17, () => 2);
      }
    } },
    { name: "head", pivot: [0, 0.7, 0.01], build: (b) => {
      b.mesh(new THREE.IcosahedronGeometry(1, 1), 0, at(0, 0.7, 0.01, 0.19, 0.15, 0.17));
      for (const s of [-1, 1]) b.mesh(new THREE.ConeGeometry(0.045, 0.12, 5), 0, at(s * 0.12, 0.85, 0, 1, 1, 1, 0, -s * 0.35));
      b.mesh(new THREE.ConeGeometry(0.025, 0.07, 4), 2, at(0, 0.66, 0.17, 1, 1, 1, 0, 0, Math.PI - 0.4));
    } },
    { name: "eyes", pivot: [0, 0.72, 0.15], parent: "head", build: (b) => {
      for (const s of [-1, 1]) {
        b.mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.02, 12), 1, at(s * 0.075, 0.72, 0.15, 1, 1, 1, 0, 0, Math.PI / 2 - 0.15));
        b.mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.012, 8), 2, at(s * 0.075, 0.72, 0.163, 1, 1, 1, 0, 0, Math.PI / 2 - 0.15));
      }
    } },
  ],
  duck: [
    { name: "body", pivot: [0, 0, 0], build: (b) => {
      b.mesh(new THREE.SphereGeometry(1, 18, 12), 0, at(0, 0.25, -0.04, 0.31, 0.24, 0.37));
      b.mesh(new THREE.ConeGeometry(0.11, 0.2, 10), 0, at(0, 0.4, -0.37, 1, 1, 1, 0, 0, -0.8));
      for (const s of [-1, 1]) b.mesh(new THREE.SphereGeometry(1, 12, 8), 0, at(s * 0.28, 0.3, -0.06, 0.06, 0.13, 0.21, 0, s * 0.2));
      b.mesh(new THREE.SphereGeometry(0.175, 16, 12), 0, at(0, 0.6, 0.14));
      for (const s of [-1, 1]) b.mesh(new THREE.SphereGeometry(0.026, 8, 6), 2, at(s * 0.085, 0.67, 0.28));
    } },
    // the upper bill is the whole bill of the standing duck; a lower jaw hides inside it until the beak opens
    { name: "bill", pivot: [0, 0.56, 0.24], parent: "body", build: (b) => b.mesh(new THREE.SphereGeometry(1, 12, 8), 1, at(0, 0.56, 0.32, 0.11, 0.045, 0.1)) },
    { name: "jaw", pivot: [0, 0.55, 0.24], parent: "body", build: (b) => b.mesh(new THREE.SphereGeometry(1, 12, 8), 1, at(0, 0.545, 0.32, 0.09, 0.02, 0.085)) },
  ],
  gift: [
    { name: "base", pivot: [0, 0, 0], build: (b) => {
      b.box(-0.3, 0, -0.3, 0.3, 0.39, 0.3, one);
      b.box(-0.317, 0, -0.06, 0.317, 0.39, 0.06, () => 1);
      b.box(-0.06, 0, -0.317, 0.06, 0.39, 0.317, () => 1);
    } },
    { name: "lid", pivot: [0, 0.39, -0.316], build: (b) => {
      b.box(-0.316, 0.39, -0.316, 0.316, 0.464, 0.316, one, 0.008);
      b.box(-0.317, 0.39, -0.06, 0.317, 0.467, 0.06, () => 1);
      b.box(-0.06, 0.39, -0.317, 0.06, 0.47, 0.317, () => 1);
      for (const s of [-1, 1]) b.mesh(new THREE.TorusGeometry(0.07, 0.02, 4, 9), 1, at(s * 0.065, 0.51, 0, 1.3, 0.68, 1, 0, s * 0.48));
    } },
  ],
  balloon: [
    { name: "basket", pivot: [0, 0, 0], build: (b) => {
      b.mesh(new THREE.CylinderGeometry(0.105, 0.085, 0.05, 10), 2, at(0, 0.25, 0));
      b.box(-0.12, 0, -0.12, 0.12, 0.14, 0.12, () => 1, -0.012);
      for (const x of [-0.1, 0.1]) for (const z of [-0.1, 0.1]) rodIn(b, 2, V3(x, 0.14, z), V3(x * 0.65, 0.24, z * 0.65), 0.008);
    } },
    { name: "envelope", pivot: [0, 0.24, 0], build: (b) =>
      b.profile(0, 16, [[0.08, 0.24], [0.16, 0.32], [0.32, 0.53], [0.365, 0.69], [0.32, 0.84], [0.205, 0.95], [0.09, 0.99], [0.001, 0.99]], true) },
  ],
  mushroom: [
    { name: "stem", pivot: [0, 0, 0], build: (b) => b.profile(0, 8, [[0.16, 0], [0.1, 0.33], [0.14, 0.54], [0.43, 0.6]]) },
    { name: "cap", pivot: [0, 0.6, 0], build: (b) => {
      b.mesh(new THREE.CylinderGeometry(0.45, 0.43, 0.04, 12), 0, at(0, 0.62, 0));
      b.mesh(new THREE.SphereGeometry(0.46, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2), 1, at(0, 0.64, 0, 1, 0.72, 1));
    } },
  ],
  cactus: [
    { name: "trunk", pivot: [0, 0, 0], build: (b) => b.profile(0, 8, [[0.13, 0], [0.15, 0.71], [0.105, 0.84], [0.001, 0.89]]) },
    { name: "armR", pivot: [0.1, 0.42, 0], build: (b) => {
      b.mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.2, 8), 0, at(0.2, 0.42, 0, 1, 1, 1, 0, Math.PI / 2));
      b.mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.26, 8), 0, at(0.28, 0.58, 0));
    } },
    { name: "armL", pivot: [-0.1, 0.56, 0], build: (b) => {
      b.mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.16, 8), 0, at(-0.18, 0.56, 0, 1, 1, 1, 0, Math.PI / 2));
      b.mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.2, 8), 0, at(-0.24, 0.68, 0));
    } },
    { name: "flower", pivot: [0, 0.89, 0], build: (b) => {
      for (const x of [-0.055, 0, 0.055]) b.mesh(new THREE.OctahedronGeometry(0.063), 1, at(x, 0.89, 0, 1, 1.4, 1, 0, -x * 10));
    } },
  ],
  manhole: [
    { name: "road", pivot: [0, 0, 0], build: (b) => b.box(-0.48, 0, -0.48, 0.48, 0.03, 0.48, () => 1) },
    { name: "cover", pivot: [-0.41, 0.03, 0], build: (b) => {
      b.mesh(new THREE.CylinderGeometry(0.4, 0.42, 0.05, 28), 0, at(0, 0.045, 0));
      for (const r of [0.33, 0.2]) b.mesh(new THREE.TorusGeometry(r, 0.016, 4, 28), 0, at(0, 0.072, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      for (let k = 0; k < 4; k++) b.mesh(new THREE.BoxGeometry(0.62, 0.022, 0.03), 0, at(0, 0.077, 0, 1, 1, 1, (k * Math.PI) / 4));
      b.mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 12), 0, at(0, 0.085, 0));
    } },
  ],
  bell: [
    { name: "frame", pivot: [0, 0, 0], build: (b) => {
      for (const x of [-0.44, 0.36]) {
        b.box(x, 0, -0.06, x + 0.08, 0.95, 0.06, () => 1);
        b.box(x - 0.04, 0, -0.2, x + 0.12, 0.06, 0.2, () => 1);
      }
      b.box(-0.46, 0.88, -0.07, 0.46, 0.98, 0.07, () => 1);
      b.box(-0.03, 0.8, -0.03, 0.03, 0.88, 0.03, one);
    } },
    { name: "bell", pivot: [0, 0.84, 0], build: (b) =>
      b.profile(0, 14, [[0.24, 0.295], [0.29, 0.295], [0.29, 0.33], [0.204, 0.39], [0.145, 0.58], [0.13, 0.74], [0.085, 0.8], [0.001, 0.81]]) },
    { name: "clapper", pivot: [0, 0.84, 0], parent: "bell", build: (b) => {
      b.mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.22, 6), 0, at(0, 0.37, 0));
      b.mesh(new THREE.IcosahedronGeometry(0.052, 0), 0, at(0, 0.25, 0));
    } },
  ],
};

/**
 * D191 rare pieces: the pieces are named in the shape itself (Builder.part), so they always add up to the standing block. Each lists its
 * pieces with their hinges; "base" is everything not named. Parents come before their children.
 */
type PieceDef = { name: string; pivot: readonly [number, number, number]; parent?: string };
const ANIM_PIECES: Readonly<Record<string, readonly PieceDef[]>> = {
  scooter: [{ name: "base", pivot: [0, 0, 0] }, { name: "wheelBack", pivot: [0, 0.075, -0.36], parent: "base" }, { name: "wheelFront", pivot: [0, 0.075, 0.33], parent: "base" }],
  inkwell: [{ name: "base", pivot: [0, 0, 0] }, { name: "quill", pivot: [0.01, 0.38, 0] }],
  streetClock: [{ name: "base", pivot: [0, 0, 0] }, { name: "hour", pivot: [0, 0.77, 0] }, { name: "minute", pivot: [0, 0.77, 0] }],
  phoneBooth: [{ name: "base", pivot: [0, 0, 0] }, { name: "phone", pivot: [0, 0.525, -0.27] }],
  vending: [{ name: "base", pivot: [0, 0, 0] }],
  hourglass: [{ name: "base", pivot: [0, 0.5, 0] }],
  gramophone: [{ name: "base", pivot: [0, 0, 0] }, { name: "record", pivot: [-0.03, 0.25, 0.02] }],
  goldenKey: [{ name: "base", pivot: [0, 0, 0] }, { name: "key", pivot: [0.03, 0.29, 0] }],
  magicLamp: [{ name: "base", pivot: [0, 0, 0] }, { name: "lamp", pivot: [0, 0.12, 0] }, { name: "wisp", pivot: [0.43, 0.42, 0], parent: "lamp" }],
  piano: [{ name: "base", pivot: [0, 0, 0] }, { name: "lid", pivot: [-0.42, 0.63, 0] }],
  carousel: [
    { name: "base", pivot: [0, 0, 0] },
    ...[0, 1, 2, 3].map((k): PieceDef => {
      const a = (k * Math.PI) / 2 + Math.PI / 4;
      return { name: `horse${k}`, pivot: [Math.cos(a) * 0.32, 0.3 + (k % 2) * 0.08, Math.sin(a) * 0.32], parent: "base" };
    }),
  ],
  armillary: [{ name: "base", pivot: [0, 0, 0] }, { name: "sphere", pivot: [0, 0.62, 0] }],
  crown: [{ name: "base", pivot: [0, 0, 0] }, { name: "crown", pivot: [0, 0.16, 0] }],
  goldenRing: [{ name: "base", pivot: [0, 0, 0] }, { name: "ring", pivot: [0, 0.49, 0] }],
};

const animCache = new Map<string, AnimPart[]>();
/** the pieces of a block that plays an animation of its own parts, or undefined (see ANIM and ANIM_PIECES) */
export function animParts(t: BlockType): AnimPart[] | undefined {
  const pieces = ANIM_PIECES[t.shape];
  const defs = ANIM[t.shape];
  if (!defs && !pieces) return undefined;
  const remap = slotsOf(t);
  const key = `${t.id}|${remap.join(",")}`;
  let parts = animCache.get(key);
  if (!parts && pieces) {
    const keep: { builder?: Builder } = {};
    make(t.shape, t.glyph, remap, true, keep).dispose();
    parts = pieces.map((d) => {
      const geometry = keep.builder!.build(remap, d.name).translate(-d.pivot[0], -d.pivot[1], -d.pivot[2]);
      geometry.computeBoundingSphere();
      geometry.computeBoundingBox();
      return { name: d.name, geometry, pivot: d.pivot, parent: d.parent };
    });
    animCache.set(key, parts);
  }
  if (!parts && defs) {
    parts = defs.map((d) => {
      const b = new Builder();
      d.build(b);
      const geometry = b.build(remap).translate(-d.pivot[0], -d.pivot[1], -d.pivot[2]);
      geometry.computeBoundingSphere();
      geometry.computeBoundingBox();
      return { name: d.name, geometry, pivot: d.pivot, parent: d.parent };
    });
    animCache.set(key, parts);
  }
  return parts;
}

export function disposeShapes(): void {
  for (const g of cache.values()) g.dispose();
  cache.clear();
  for (const parts of animCache.values()) for (const part of parts) part.geometry.dispose();
  animCache.clear();
}

/** for each face slot, the first slot with the same surface: a cube with one material on all sides draws in one call, not three */
export function slotsOf(t: BlockType): number[] {
  const keys = t.faces.map((f) => `${f.p}|${f.c}|${f.a ?? ""}`);
  return keys.map((k) => keys.indexOf(k));
}
