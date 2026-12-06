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
    case "bridge":
      // D151: a deck at the height of a road (the land's top is 1, a road adds 0.125) over the water (0.85), running along z:
      // the deck (0, its top), beams, posts down into the water and a rail on both sides (1)
      b.box(-0.5, 0.97, -0.5, 0.5, 1.125, 0.5, (dir) => (dir === "top" ? 0 : 1));
      b.box(-0.42, 0.82, -0.5, -0.3, 0.97, 0.5, () => 1);
      b.box(0.3, 0.82, -0.5, 0.42, 0.97, 0.5, () => 1);
      b.box(-0.42, 0, -0.07, -0.28, 0.82, 0.07, () => 1);
      b.box(0.28, 0, -0.07, 0.42, 0.82, 0.07, () => 1);
      for (const x of [-0.5, 0.42]) {
        b.box(x, 1.125, -0.06, x + 0.08, 1.42, 0.06, () => 1);
        b.box(x, 1.34, -0.5, x + 0.08, 1.42, 0.5, () => 1);
      }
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
    // ---- wall decor (D143): the wall is behind the cell (z = -0.5), the piece faces +z ----
    case "wallPainting": {
      // a frame (0) of four bars around a canvas (1) whose front shows the picture
      b.box(-0.3, 0.36, -0.5, 0.3, 0.74, -0.45, (dir, axis) => (dir === "side" && axis === "z" ? 1 : 0));
      b.box(-0.36, 0.3, -0.5, 0.36, 0.36, -0.42, one);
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
      break;
    case "planter": {
      // a box (0) under the window with greenery (1) and blossoms (2)
      b.box(-0.46, 0.02, -0.5, 0.46, 0.22, -0.24, one);
      b.box(-0.48, 0, -0.5, 0.48, 0.04, -0.22, one);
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
        b.box(x0, 0, -0.5, x0 + 0.125, h, -0.465 + (i % 3) * 0.008, one);
        b.mesh(new THREE.IcosahedronGeometry(0.075, 0), 0, at(x0 + 0.06, h - 0.03, -0.46, 1, 1, 0.55, i));
        b.mesh(new THREE.IcosahedronGeometry(0.065, 0), 0, at(x0 + 0.04, h * 0.45, -0.46, 1, 1, 0.55, i * 2));
      });
      break;
    }
    case "awning": {
      // a striped canopy (0) sloping from the wall to a valance, on two thin rods (1)
      const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
      const [wl, wr, fl, fr] = [v(-0.5, 0.95, -0.5), v(0.5, 0.95, -0.5), v(-0.5, 0.68, 0.02), v(0.5, 0.68, 0.02)];
      const d = 0.03;
      const [wlb, wrb, flb, frb] = [v(-0.5, 0.95 - d, -0.5), v(0.5, 0.95 - d, -0.5), v(-0.5, 0.68 - d, 0.02), v(0.5, 0.68 - d, 0.02)];
      b.tri(0, wl, fl, fr);
      b.tri(0, wl, fr, wr);
      b.tri(0, wlb, frb, flb);
      b.tri(0, wlb, wrb, frb);
      b.tri(0, wl, wlb, flb);
      b.tri(0, wl, flb, fl);
      b.tri(0, wr, frb, wrb);
      b.tri(0, wr, fr, frb);
      b.box(-0.5, 0.56, 0.0, 0.5, 0.68, 0.03, one);
      for (const x of [-0.42, 0.42]) b.mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.6, 5), 1, at(x, 0.53, -0.24, 1, 1, 1, 0, 0, 1.05));
      break;
    }
    case "clock": {
      // a round face (0) in a dark rim (1) with twelve marks and two hands (1)
      const r = Math.PI / 2;
      b.mesh(new THREE.CylinderGeometry(0.29, 0.29, 0.05, 24), 1, at(0, 0.55, -0.475, 1, 1, 1, 0, 0, r));
      b.mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.06, 24), 0, at(0, 0.55, -0.47, 1, 1, 1, 0, 0, r));
      for (let k = 0; k < 12; k++) {
        const a = (k * Math.PI) / 6;
        const len = k % 3 ? 0.03 : 0.05;
        b.mesh(new THREE.BoxGeometry(0.018, len, 0.01), 1, at(Math.sin(a) * (0.22 - len / 2), 0.55 + Math.cos(a) * (0.22 - len / 2), -0.435, 1, 1, 1, 0, -a));
      }
      b.mesh(new THREE.BoxGeometry(0.025, 0.13, 0.012), 1, at(Math.sin(1.9) * 0.06, 0.55 + Math.cos(1.9) * 0.06, -0.432, 1, 1, 1, 0, -1.9));
      b.mesh(new THREE.BoxGeometry(0.018, 0.19, 0.012), 1, at(Math.sin(0.4) * 0.09, 0.55 + Math.cos(0.4) * 0.09, -0.428, 1, 1, 1, 0, -0.4));
      b.mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.02, 8), 1, at(0, 0.55, -0.425, 1, 1, 1, 0, 0, r));
      break;
    }
    case "banner": {
      // a swallow-tailed cloth (0) on a rod held by two brackets, with an emblem (1)
      const s = new THREE.Shape();
      s.moveTo(-0.3, 0.88);
      s.lineTo(0.3, 0.88);
      s.lineTo(0.3, 0.12);
      s.lineTo(0, 0.27);
      s.lineTo(-0.3, 0.12);
      s.closePath();
      b.mesh(new THREE.ExtrudeGeometry(s, { depth: 0.025, bevelEnabled: false }), 0, at(0, 0, -0.44));
      b.box(-0.38, 0.88, -0.44, 0.38, 0.92, -0.4, () => 1);
      for (const x of [-0.34, 0.34]) b.box(x - 0.02, 0.86, -0.5, x + 0.02, 0.94, -0.42, () => 1);
      b.mesh(new THREE.BoxGeometry(0.16, 0.16, 0.012), 1, at(0, 0.6, -0.41, 1, 1, 1, 0, Math.PI / 4));
      break;
    }
    case "acUnit": {
      // a box (0) on two brackets, a fan behind a round grille and slits (1)
      b.box(-0.34, 0.52, -0.5, 0.34, 0.88, -0.2, one);
      b.mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.02, 16), 1, at(0.12, 0.7, -0.195, 1, 1, 1, 0, 0, Math.PI / 2));
      b.mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 8), 0, at(0.12, 0.7, -0.185, 1, 1, 1, 0, 0, Math.PI / 2));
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
      break;
    }
    case "balcony": {
      // a floor (0) out from the wall with a railing (1)
      b.box(-0.5, 0, -0.5, 0.5, 0.08, 0.02, one);
      b.box(-0.5, 0.46, -0.02, 0.5, 0.5, 0.02, () => 1);
      for (const x of [-0.48, 0.48]) b.box(x - 0.02, 0.46, -0.5, x + 0.02, 0.5, 0.02, () => 1);
      for (let k = 0; k < 9; k++) b.box(-0.47 + k * 0.1175 - 0.012, 0.08, -0.012, -0.47 + k * 0.1175 + 0.012, 0.46, 0.012, () => 1);
      for (const x of [-0.48, 0.48]) for (let k = 0; k < 4; k++) b.box(x - 0.012, 0.08, -0.38 + k * 0.1 - 0.012, x + 0.012, 0.46, -0.38 + k * 0.1 + 0.012, () => 1);
      break;
    }
    case "cornice":
      // a stepped moulding (0) along the top of the wall
      b.box(-0.5, 0.86, -0.5, 0.5, 1, -0.32, one);
      b.box(-0.5, 0.78, -0.5, 0.5, 0.86, -0.38, one);
      b.box(-0.5, 0.72, -0.5, 0.5, 0.78, -0.44, one);
      break;
    case "drainpipe":
      // a pipe (0) running the full height (pipes stack into one), held by two clamps
      b.mesh(new THREE.CylinderGeometry(0.06, 0.06, 1, 10), 0, at(0.32, 0.5, -0.38));
      for (const y of [0.2, 0.72]) {
        b.box(0.24, y, -0.45, 0.4, y + 0.05, -0.3, one);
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
        b.mesh(new THREE.IcosahedronGeometry(0.035, 0), 1, at(x, sag(x) - 0.045, -0.44, 1, 1.3, 1));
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
            b.box(x, y + 0.04, -0.47, Math.min(0.4, x + w), y + 0.04 + h, -0.31, () => (k % 3 === 1 ? 2 : 1));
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
        for (let k = 0; k < 8; k++) b.box(x0 + 0.02, 0.12 + k * 0.1, -0.45, x1 - 0.02, 0.15 + k * 0.1, -0.43, one);
      }
      break;
    // ---- castles, ancient worlds, volcanoes and space (D147) ----
    case "battlement":
      // a wall (0) with a merlon at each corner: rows of them make the crenellated top of a castle wall
      b.box(-0.5, 0, -0.5, 0.5, 0.55, 0.5, one);
      for (const x of [-0.5, 0.15]) for (const z of [-0.5, 0.15]) b.box(x, 0.55, z, x + 0.35, 1, z + 0.35, one);
      break;
    case "spire":
      // a tower roof: a stone ring (1) under an eight-sided cone (0) with a finial
      b.mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.14, 8), 1, at(0, 0.07, 0, 1, 1, 1, Math.PI / 8));
      b.mesh(new THREE.ConeGeometry(0.5, 0.8, 8), 0, at(0, 0.54, 0, 1, 1, 1, Math.PI / 8));
      b.mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.14, 4), 1, at(0, 0.98, 0));
      break;
    case "pyramid":
      // a four-sided point that fills the cell at its base: the top of a pyramid, a temple or a roof
      b.mesh(new THREE.ConeGeometry(Math.SQRT1_2, 1, 4), 0, at(0, 0.5, 0, 1, 1, 1, Math.PI / 4));
      break;
    case "obelisk":
      // a plinth and a tapering shaft (0) with a golden point (1)
      b.box(-0.36, 0, -0.36, 0.36, 0.1, 0.36, one);
      b.mesh(new THREE.CylinderGeometry(0.13, 0.22, 0.78, 4), 0, at(0, 0.49, 0, 1, 1, 1, Math.PI / 4));
      b.mesh(new THREE.ConeGeometry(0.13, 0.12, 4), 1, at(0, 0.94, 0, 1, 1, 1, Math.PI / 4));
      break;
    case "torch":
      // a pole (0) with an iron bowl and a flame (1)
      b.box(-0.12, 0, -0.12, 0.12, 0.05, 0.12, one);
      b.mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.6, 6), 0, at(0, 0.35, 0));
      b.mesh(new THREE.CylinderGeometry(0.16, 0.08, 0.12, 8), 0, at(0, 0.7, 0));
      b.mesh(new THREE.IcosahedronGeometry(0.14, 1), 1, at(0, 0.84, 0, 1, 1.5, 1));
      break;
    case "crystal": {
      // glowing points (0) growing out of a rock (1)
      b.mesh(new THREE.DodecahedronGeometry(0.3, 0), 1, at(0, 0.1, 0, 1.3, 0.45, 1.2));
      const points = [[0, 0, 0.62, 0.15, 0], [0.2, 0.08, 0.42, 0.4, 0.3], [-0.2, -0.1, 0.46, -0.45, 0.2], [-0.05, 0.22, 0.34, 0.2, -0.5], [0.14, -0.2, 0.3, 0.25, 0.55]] as const;
      for (const [x, z, h, tilt, turn] of points) b.mesh(new THREE.OctahedronGeometry(0.15, 0), 0, at(x, 0.12 + h / 2, z, 0.7, h / 0.3, 0.7, turn, tilt));
      break;
    }
    case "mushroom":
      // a giant mushroom: a stem (0) under a wide cap (1)
      b.mesh(new THREE.CylinderGeometry(0.11, 0.16, 0.6, 10), 0, at(0, 0.3, 0));
      b.mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.04, 16), 0, at(0, 0.6, 0));
      b.mesh(new THREE.SphereGeometry(0.46, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2), 1, at(0, 0.6, 0, 1, 0.72, 1));
      break;
    case "deadTree": {
      // a bare, twisted trunk (0) with crooked branches
      b.mesh(new THREE.CylinderGeometry(0.07, 0.12, 0.66, 6), 0, at(0, 0.33, 0, 1, 1, 1, 0, 0.06));
      const branches = [[0.16, 0.6, 0, 0.42, 0.9, 0], [-0.15, 0.66, 0.04, 0.4, -0.85, 0.25], [0.02, 0.74, -0.15, 0.36, 0.2, -0.8], [0.02, 0.8, 0.14, 0.32, -0.15, 0.75], [0.03, 0.82, 0, 0.3, 0.1, 0]] as const;
      for (const [x, y, z, len, rz, rx] of branches) b.mesh(new THREE.CylinderGeometry(0.022, 0.045, len, 5), 0, at(x, y, z, 1, 1, 1, 0, -rz, rx));
      break;
    }
    case "cactus":
      // a ribbed trunk with two arms (0) and a flower on top (1)
      b.mesh(new THREE.CylinderGeometry(0.13, 0.14, 0.86, 8), 0, at(0, 0.43, 0));
      b.mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.2, 8), 0, at(0.2, 0.42, 0, 1, 1, 1, 0, Math.PI / 2));
      b.mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.26, 8), 0, at(0.28, 0.58, 0));
      b.mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.16, 8), 0, at(-0.18, 0.56, 0, 1, 1, 1, 0, Math.PI / 2));
      b.mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.2, 8), 0, at(-0.24, 0.68, 0));
      b.mesh(new THREE.IcosahedronGeometry(0.06, 0), 1, at(0, 0.9, 0));
      break;
    case "dome":
      // a round dome (0) on a low ring (1): a temple, an observatory or the bubble of a space station
      b.mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.14, 16), 1, at(0, 0.07, 0));
      b.mesh(new THREE.SphereGeometry(0.48, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0, at(0, 0.14, 0, 1, 1.4, 1));
      break;
    case "antenna":
      // a mast and a tilted dish (0) with a blinking light (1)
      b.box(-0.24, 0, -0.24, 0.24, 0.1, 0.24, one);
      b.mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.82, 6), 0, at(0, 0.5, 0));
      b.mesh(new THREE.CylinderGeometry(0.38, 0.08, 0.14, 16), 0, at(0, 0.48, 0.1, 1, 1, 1, 0, 0, -0.75));
      b.mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.3, 4), 0, at(0, 0.58, 0.22, 1, 1, 1, 0, 0, -0.75));
      b.mesh(new THREE.IcosahedronGeometry(0.07, 1), 1, at(0, 0.94, 0));
      break;
    case "saucer":
      // a flying saucer: a wide disc (0) on three legs, a glowing cockpit and lights round the rim (1)
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI * 2) / 3;
        b.mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.34, 5), 0, at(Math.cos(a) * 0.22, 0.17, Math.sin(a) * 0.22));
      }
      b.mesh(new THREE.CylinderGeometry(0.22, 0.5, 0.12, 20), 0, at(0, 0.46, 0));
      b.mesh(new THREE.CylinderGeometry(0.5, 0.26, 0.1, 20), 0, at(0, 0.35, 0));
      b.mesh(new THREE.SphereGeometry(0.2, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), 1, at(0, 0.52, 0, 1, 1.1, 1));
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        b.mesh(new THREE.IcosahedronGeometry(0.035, 0), 1, at(Math.cos(a) * 0.47, 0.41, Math.sin(a) * 0.47));
      }
      break;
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
