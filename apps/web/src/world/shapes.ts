import * as THREE from "three";
import type { BlockShape, BlockType } from "@typeguru/core";

/**
 * The shapes of TypeWorld, built from a few primitives. A cell is 1×1×1 with its origin at the bottom centre: x and z from -0.5 to 0.5,
 * y from 0 to 1. Every triangle carries a material slot that indexes the block type's `faces` (cube-like shapes: 0 top, 1 side,
 * 2 bottom). Texture coordinates are projected from the position, so every shape has the same texel size as a cube. One geometry per
 * shape is shared by all block types of that shape.
 */

class Builder {
  private readonly slots = new Map<number, number[]>();
  private push(slot: number, p: THREE.Vector3[], n: THREE.Vector3): void {
    const list = this.slots.get(slot) ?? [];
    this.slots.set(slot, list);
    const ax = Math.abs(n.x);
    const ay = Math.abs(n.y);
    const az = Math.abs(n.z);
    for (const v of p) {
      // world-aligned texture coordinates: tops by x/z, sides by their horizontal axis and height
      const [u, w] = ay >= ax && ay >= az ? [v.x + 0.5, v.z + 0.5] : ax >= az ? [v.z + 0.5, v.y] : [v.x + 0.5, v.y];
      list.push(v.x, v.y, v.z, n.x, n.y, n.z, u, w);
    }
  }
  tri(slot: number, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3): void {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
    this.push(slot, [a, b, c], n);
  }
  /** an axis-aligned box; `slot` picks the material by the outward direction of a face */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, slot: (dir: "top" | "bottom" | "side", axis: "x" | "z") => number): void {
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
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
  /** any three.js geometry, flat-shaded, moved by `m` */
  mesh(geometry: THREE.BufferGeometry, slot: number, m: THREE.Matrix4): void {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const pos = g.getAttribute("position");
    for (let i = 0; i < pos.count; i += 3) {
      const a = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m);
      const b = new THREE.Vector3().fromBufferAttribute(pos, i + 1).applyMatrix4(m);
      const c = new THREE.Vector3().fromBufferAttribute(pos, i + 2).applyMatrix4(m);
      this.tri(slot, a, b, c);
    }
    geometry.dispose();
    if (g !== geometry) g.dispose();
  }
  /** `remap` joins slots that use the same material, so a block draws in as few calls as it has different surfaces */
  build(remap: readonly number[] = []): THREE.BufferGeometry {
    const data: number[] = [];
    const geometry = new THREE.BufferGeometry();
    const joined = new Map<number, number[]>();
    for (const [slot, list] of this.slots) {
      const to = remap[slot] ?? slot;
      const into = joined.get(to) ?? [];
      for (let i = 0; i < list.length; i++) into.push(list[i]!);
      joined.set(to, into);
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

const cubeSlots = (dir: "top" | "bottom" | "side"): number => (dir === "top" ? 0 : dir === "bottom" ? 2 : 1);
const one = () => 0;
const at = (x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, ry = 0, rz = 0, rx = 0): THREE.Matrix4 =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

function make(shape: BlockShape, glyph: readonly string[] = [], remap: readonly number[] = []): THREE.BufferGeometry {
  const b = new Builder();
  switch (shape) {
    case "cube":
      b.box(-0.5, 0, -0.5, 0.5, 1, 0.5, cubeSlots);
      break;
    case "slab":
      b.box(-0.5, 0, -0.5, 0.5, 0.5, 0.5, cubeSlots);
      break;
    case "floor":
      b.box(-0.5, 0, -0.5, 0.5, 0.125, 0.5, cubeSlots);
      break;
    case "stairs":
      b.box(-0.5, 0, -0.5, 0.5, 0.5, 0.5, cubeSlots);
      b.box(-0.5, 0.5, -0.5, 0.5, 1, 0, cubeSlots);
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
    case "panel":
      b.box(-0.5, 0, -0.06, 0.5, 1, 0.06, (dir, axis) => (dir === "side" && axis === "z" ? 0 : 1));
      break;
    case "door":
      b.box(-0.45, 0, -0.08, 0.45, 1, 0.08, (dir, axis) => (dir === "side" && axis === "z" ? 0 : 1));
      b.box(-0.5, 0, -0.1, -0.45, 1, 0.1, () => 1);
      b.box(0.45, 0, -0.1, 0.5, 1, 0.1, () => 1);
      break;
    case "column":
      b.box(-0.45, 0, -0.45, 0.45, 0.12, 0.45, one);
      b.mesh(new THREE.CylinderGeometry(0.3, 0.33, 0.76, 12), 0, at(0, 0.5, 0));
      b.box(-0.45, 0.88, -0.45, 0.45, 1, 0.45, one);
      break;
    case "arch":
      b.box(-0.5, 0, -0.5, -0.25, 1, 0.5, one);
      b.box(0.25, 0, -0.5, 0.5, 1, 0.5, one);
      b.box(-0.25, 0.78, -0.5, 0.25, 1, 0.5, one);
      b.box(-0.25, 0.64, -0.5, -0.13, 0.78, 0.5, one);
      b.box(0.13, 0.64, -0.5, 0.25, 0.78, 0.5, one);
      break;
    case "fence":
      b.box(-0.47, 0, -0.06, -0.33, 0.9, 0.06, one);
      b.box(0.33, 0, -0.06, 0.47, 0.9, 0.06, one);
      b.box(-0.5, 0.28, -0.04, 0.5, 0.38, 0.04, one);
      b.box(-0.5, 0.62, -0.04, 0.5, 0.72, 0.04, one);
      break;
    case "treeOak":
      b.box(-0.09, 0, -0.09, 0.09, 0.5, 0.09, one);
      b.mesh(new THREE.IcosahedronGeometry(0.42, 1), 1, at(0, 0.68, 0, 1, 0.85, 1));
      b.mesh(new THREE.IcosahedronGeometry(0.24, 0), 1, at(0.16, 0.92, -0.1));
      break;
    case "treePine":
      b.box(-0.07, 0, -0.07, 0.07, 0.3, 0.07, one);
      b.mesh(new THREE.ConeGeometry(0.44, 0.42, 8), 1, at(0, 0.42, 0));
      b.mesh(new THREE.ConeGeometry(0.34, 0.38, 8), 1, at(0, 0.66, 0));
      b.mesh(new THREE.ConeGeometry(0.22, 0.34, 8), 1, at(0, 0.88, 0));
      break;
    case "treeBirch":
      b.box(-0.06, 0, -0.06, 0.06, 0.62, 0.06, one);
      b.mesh(new THREE.IcosahedronGeometry(0.3, 1), 1, at(0, 0.72, 0, 1, 1.3, 1));
      break;
    case "treePalm":
      b.mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.86, 6), 0, at(0.04, 0.43, 0, 1, 1, 1, 0, -0.09));
      for (let k = 0; k < 6; k++) b.mesh(new THREE.BoxGeometry(0.48, 0.03, 0.13), 1, at(0.08 + Math.cos((k * Math.PI) / 3) * 0.2, 0.84, Math.sin((k * Math.PI) / 3) * 0.2, 1, 1, 1, -(k * Math.PI) / 3, -0.35));
      break;
    case "bush":
      b.mesh(new THREE.IcosahedronGeometry(0.4, 1), 0, at(0, 0.32, 0, 1.05, 0.8, 1.05));
      break;
    case "flowers": {
      const spots = [[-0.25, -0.2], [0.2, -0.25], [0, 0.05], [-0.2, 0.25], [0.25, 0.2], [0.05, -0.05]] as const;
      b.box(-0.45, 0, -0.45, 0.45, 0.04, 0.45, one);
      spots.forEach(([x, z], i) => {
        const h = 0.22 + (i % 3) * 0.06;
        b.box(x - 0.02, 0, z - 0.02, x + 0.02, h, z + 0.02, one);
        b.mesh(new THREE.IcosahedronGeometry(0.07, 0), 1, at(x, h + 0.03, z));
      });
      break;
    }
    case "boulder":
      b.mesh(new THREE.DodecahedronGeometry(0.42, 0), 0, at(0, 0.28, 0, 1.05, 0.72, 0.92, 0.4));
      break;
    case "lamp":
      b.box(-0.14, 0, -0.14, 0.14, 0.08, 0.14, one);
      b.mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.72, 8), 0, at(0, 0.44, 0));
      b.box(-0.11, 0.78, -0.11, 0.11, 0.95, 0.11, () => 1);
      b.box(-0.15, 0.95, -0.15, 0.15, 1, 0.15, one);
      break;
    case "bench":
      b.box(-0.45, 0.32, -0.18, 0.45, 0.4, 0.18, one);
      b.box(-0.45, 0.46, -0.2, 0.45, 0.76, -0.14, one);
      for (const x of [-0.38, 0.38]) {
        b.box(x - 0.03, 0, -0.16, x + 0.03, 0.32, -0.1, () => 1);
        b.box(x - 0.03, 0, 0.1, x + 0.03, 0.32, 0.16, () => 1);
      }
      break;
    case "keyboard": {
      // a pedestal (0), a tilted marble keyboard (1) with rows of keys (2): the TypeGuru monument
      // taller than one cell on purpose: the monument rises above its neighbours
      b.box(-0.5, 0, -0.5, 0.5, 0.26, 0.5, () => 0);
      b.box(-0.44, 0.26, -0.44, 0.44, 0.36, 0.44, () => 0);
      const tilt = new THREE.Matrix4().makeRotationX(0.95).setPosition(0, 0.86, 0.05);
      const keyboard = new THREE.BoxGeometry(0.96, 0.12, 0.78);
      b.mesh(keyboard, 1, tilt);
      const rows = [10, 10, 9, 8];
      rows.forEach((count, r) => {
        const w = 0.078;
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
    case "letter": {
      // a stone pedestal (slot 0) and the marble letter (slot 1) built from its 5×5 cells, standing across the cell
      b.box(-0.42, 0, -0.3, 0.42, 0.18, 0.3, () => 0);
      b.box(-0.36, 0.18, -0.24, 0.36, 0.26, 0.24, () => 0);
      const cw = 0.14;
      const ch = 0.135;
      glyph.forEach((row, r) => {
        const y1 = 0.26 + (5 - r) * ch;
        let start = -1;
        for (let c = 0; c <= 5; c++) {
          const on = row[c] === "1";
          if (on && start < 0) start = c;
          if (!on && start >= 0) {
            b.box(-0.35 + start * cw, y1 - ch, -0.08, -0.35 + c * cw, y1, 0.08, () => 1);
            start = -1;
          }
        }
      });
      break;
    }
  }
  return b.build(remap);
}

const cache = new Map<string, THREE.BufferGeometry>();
/** one geometry per shape (a letter monument per letter) */
export function shapeGeometry(t: BlockType): THREE.BufferGeometry {
  const remap = slotsOf(t);
  const key = `${t.shape === "letter" ? `letter:${t.id}` : t.shape}|${remap.join(",")}`;
  let g = cache.get(key);
  if (!g) {
    g = make(t.shape, t.glyph, remap);
    cache.set(key, g);
  }
  return g;
}

export function disposeShapes(): void {
  for (const g of cache.values()) g.dispose();
  cache.clear();
}

/** for each face slot, the first slot with the same surface: a cube with one material on all sides draws in one call, not three */
export function slotsOf(t: BlockType): number[] {
  const keys = t.faces.map((f) => `${f.p}|${f.c}|${f.a ?? ""}`);
  return keys.map((k) => keys.indexOf(k));
}
