import * as THREE from "three";
import type { BlockType } from "@typeguru/core";
import { at, cloth, cubeSlots, one, steps, type Builder, type Shape, type ShapeSet } from "./builder";
import { CANOPY } from "./far";

const chimney: Shape = (b, shape) => {
  // on a sloping roof piece (fittedPieces.ts) the shaft goes on into the roof below, as deep as the slope is low under its front edge
  if (shape !== "chimney") b.box(-0.28, -0.8, -0.28, 0.28, 0, 0.28, one);
  b.box(-0.28, 0, -0.28, 0.28, 0.86, 0.28, one);
  b.box(-0.36, 0.86, -0.36, 0.36, 1, 0.36, () => 1);
  // 2026-12-19: four puffs of smoke (2), built a hundredth of their size inside the cap; the smoke motion (sky.ts) lets them out,
  // their number in uv.x - 10 (unseen without motion, and their shadow stays inside the cap)
  for (let k = 0; k < 4; k++) {
    const puff = new THREE.IcosahedronGeometry(1, 1);
    const pos = puff.getAttribute("position");
    for (let i = 0; i < pos.count; i += 3) {
      const v = (j: number) => new THREE.Vector3().fromBufferAttribute(pos, j).multiplyScalar(0.01).add(new THREE.Vector3(0, 0.93, 0));
      b.tri(2, v(i), v(i + 1), v(i + 2), () => [10 + k, 0]);
    }
    puff.dispose();
  }
};

const footbridge: Shape = (b, shape) => {
  // 2026-12-21: a footbridge at the height of the bridge deck, running along z: a narrow deck (0, its top) on two beams (1) over thin posts
  // into the water, and a low rail on both sides: a post at each end and a handrail (wood), or a solid parapet with a cap (stone)
  b.box(-0.34, 0.97, -0.5, 0.34, 1.125, 0.5, (dir) => (dir === "top" ? 0 : 1));
  b.box(-0.3, 0.86, -0.5, -0.22, 0.97, 0.5, () => 1);
  b.box(0.22, 0.86, -0.5, 0.3, 0.97, 0.5, () => 1);
  for (const x of [-0.26, 0.26]) b.box(x - 0.045, 0, -0.045, x + 0.045, 0.86, 0.045, () => 1);
  for (const x of [-0.34, 0.27]) {
    if (shape === "footbridgeStone") {
      b.box(x, 1.125, -0.5, x + 0.07, 1.3, 0.5, () => 1);
      b.box(x - 0.02, 1.3, -0.5, x + 0.09, 1.355, 0.5, () => 1);
    } else {
      for (const z of [-0.44, 0.44]) b.box(x, 1.125, z - 0.04, x + 0.07, 1.4, z + 0.04, () => 1, 0.01);
      b.box(x, 1.32, -0.5, x + 0.07, 1.39, 0.5, () => 1);
      b.box(x + 0.015, 1.2, -0.5, x + 0.055, 1.24, 0.5, () => 1);
    }
  }
};

/** the building blocks: cubes, slabs, stairs, roofs, doors, bridges, and the lamp, the bench and the keyboard monument */
export const basicShapes = {
  cube(b) {
    b.box(-0.5, 0, -0.5, 0.5, 1, 0.5, cubeSlots);
  },
  canopy(b) {
    cloth(b, 0, 1, CANOPY, 0.1);
    for (const x of [-0.465, 0.465]) for (const z of [-0.46, 0.46])
      b.box(x - 0.02, 0, z - 0.02, x + 0.02, 0.26, z + 0.02, () => 2);
  },
  slab(b) {
    b.box(-0.5, 0, -0.5, 0.5, 0.5, 0.5, cubeSlots);
  },
  floor(b) {
    b.box(-0.5, 0, -0.5, 0.5, 0.125, 0.5, cubeSlots);
  },
  stairs(b) {
    steps(b);
  },
  roof(b) {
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
  },
  portal(b) {
    b.box(-0.43, 0.07, -0.036, 0.43, 0.93, 0.036, one);
    for (const x of [-0.5, 0.42]) b.box(x, 0.08, -0.09, x + 0.08, 0.92, 0.09, () => 1);
    for (const y of [0, 0.92]) b.box(-0.5, y, -0.105, 0.5, y + 0.08, 0.105, () => 1);
  },
  panel(b) {
    b.box(-0.5, 0, -0.06, 0.5, 1, 0.06, (dir, axis) => (dir === "side" && axis === "z" ? 0 : 1));
    for (const y of [0, 0.955]) b.box(-0.5, y, -0.068, 0.5, y + 0.045, 0.068, () => 1);
  },
  door(b) {
    b.box(-0.45, 0, -0.08, 0.45, 1, 0.08, (dir, axis) => (dir === "side" && axis === "z" ? 0 : 1));
    b.box(-0.5, 0, -0.1, -0.45, 1, 0.1, () => 1);
    b.box(0.45, 0, -0.1, 0.5, 1, 0.1, () => 1);
    b.box(-0.5, 0.92, -0.115, 0.5, 1, 0.115, () => 1);
    // D199: a mat (2) over the ground of the doorway
    b.box(-0.49, 0, -0.49, 0.49, 0.03, 0.49, () => 2);
  },
  column(b) {
    b.box(-0.44, 0, -0.44, 0.44, 0.11, 0.44, one, 0.035);
    b.profile(0, 10, [[0.38, 0.11], [0.29, 0.19], [0.235, 0.82], [0.38, 0.9]]);
    b.box(-0.4, 0.9, -0.4, 0.4, 1, 0.4, one, -0.04);
  },
  chimney,
  chimneySlope: chimney,
  arch(b) {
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
  },
  fence(b) {
    b.box(-0.47, 0, -0.06, -0.33, 0.9, 0.06, one);
    b.box(0.33, 0, -0.06, 0.47, 0.9, 0.06, one);
    b.box(-0.5, 0.28, -0.04, 0.5, 0.38, 0.04, one);
    b.box(-0.5, 0.62, -0.04, 0.5, 0.72, 0.04, one);
    for (const x of [-0.4, 0.4]) b.box(x - 0.09, 0.9, -0.09, x + 0.09, 0.99, 0.09, one, 0.065);
  },
  bridge(b) {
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
  },
  footbridgeWood: footbridge,
  footbridgeStone: footbridge,
  lamp(b) {
    b.mesh(new THREE.CylinderGeometry(0.095, 0.15, 0.14, 8), 0, at(0, 0.07, 0));
    b.mesh(new THREE.CylinderGeometry(0.034, 0.05, 0.59, 8), 0, at(0, 0.435, 0));
    b.mesh(new THREE.CylinderGeometry(0.15, 0.055, 0.075, 4), 0, at(0, 0.755, 0, 1, 1, 1, Math.PI / 4));
    b.box(-0.1, 0.792, -0.1, 0.1, 1.02, 0.1, () => 1);
    for (const x of [-0.1, 0.1]) for (const z of [-0.1, 0.1])
      b.box(x - 0.013, 0.79, z - 0.013, x + 0.013, 1.02, z + 0.013, one);
    b.mesh(new THREE.CylinderGeometry(0.035, 0.225, 0.12, 4), 0, at(0, 1.08, 0, 1, 1, 1, Math.PI / 4));
  },
  bench(b) {
    for (const z of [-0.13, 0, 0.13]) b.box(-0.46, 0.33, z - 0.058, 0.46, 0.39, z + 0.058, one);
    for (const y of [0.51, 0.67]) b.box(-0.46, y - 0.066, -0.2, 0.46, y + 0.066, -0.145, one);
    for (const x of [-0.35, 0.35]) {
      b.box(x - 0.03, 0, -0.245, x + 0.03, 0.71, -0.195, () => 1);
      b.box(x - 0.03, 0, 0.1, x + 0.03, 0.33, 0.16, () => 1);
      b.box(x - 0.033, 0.27, -0.22, x + 0.033, 0.33, 0.17, () => 1);
    }
  },
  keyboard(b) {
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
  },
} satisfies ShapeSet;

/** a letter monument: the glyph cut out of stone, with or without its pedestal */
export function letterShape(b: Builder, glyph: NonNullable<BlockType["glyph"]>, letterPedestal: boolean): void {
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
}
