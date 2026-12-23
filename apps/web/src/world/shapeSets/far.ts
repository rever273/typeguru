import * as THREE from "three";
import type { BlockType } from "@typeguru/core";
import { type Builder, cloth, one } from "./builder";

/**
 * 2026-12-23: the heaviest pieces drawn small. Their folds, petals and round edges are finer than a pixel when a cell is only a few pixels
 * wide, and there are thousands of them in view then: a monument's awning alone was half of all the triangles. The outline, the colours and
 * the material slots are those of the full shape (shapes.ts), so the change is not seen.
 */

/** the flowers of a bed: where each stands and leans, how high, and its kind (0 a tulip, 1 a daisy, 2 a round bloom) */
export const FLOWERS = ([[-0.27, -0.22], [0.19, -0.29], [-0.02, 0.0], [-0.25, 0.23], [0.28, 0.15], [0.09, -0.1], [0.04, 0.3]] as const).map(([x, z], i) => {
  const h = 0.17 + 0.2 * ((i * 0.618) % 1);
  const lean = 0.05 * Math.sin(i * 2.4);
  return { x, z, h, top: new THREE.Vector3(x + lean * Math.cos(i), h, z + lean * Math.sin(i)), kind: [0, 1, 2, 1, 0, 2, 1][i]! };
});

/** the canvas awning's cross-section, back to front: [z, y] */
export const CANOPY = [[-0.5, 0.24], [-0.26, 0.32], [0, 0.48], [0.26, 0.32], [0.5, 0.24]] as const;

/** draws the light form of a piece; false: it has none (it is light enough as it is) */
export function farShape(b: Builder, t: BlockType): boolean {
  if (t.id === "canvas") {
    // one flat strip instead of sixteen folds, without the pegs under it
    cloth(b, 0, 1, CANOPY, 0.1, true, 1);
    return true;
  }
  if (t.shape === "flowers") {
    b.box(-0.45, 0, -0.45, 0.45, 0.04, 0.45, one);
    for (const { x, z, h, top, kind } of FLOWERS) {
      const v = (a: number, r: number, y: number) => new THREE.Vector3(x + Math.cos(a) * r, y, z + Math.sin(a) * r);
      // the stem and its leaf: a narrow blade of three sides
      const tip = new THREE.Vector3(top.x, h, top.z);
      for (let k = 0; k < 3; k++) b.tri(0, v(((k + 1) * 2 * Math.PI) / 3, 0.028, 0.03), v((k * 2 * Math.PI) / 3, 0.028, 0.03), tip);
      // the bloom: as wide and as high as the full one
      const [r, y0, y1] = [[0.056, h - 0.01, h + 0.08], [0.062, h, h + 0.034], [0.044, h - 0.015, h + 0.085]][kind]!;
      b.box(top.x - r!, y0!, top.z - r!, top.x + r!, y1!, top.z + r!, () => 1);
    }
    return true;
  }
  if (t.shape === "column") {
    b.box(-0.44, 0, -0.44, 0.44, 0.11, 0.44, one, 0.035);
    b.profile(0, 6, [[0.36, 0.11], [0.26, 0.24], [0.25, 0.82], [0.37, 0.9]]);
    b.box(-0.4, 0.9, -0.4, 0.4, 1, 0.4, one, -0.04);
    return true;
  }
  return false;
}
