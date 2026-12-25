import * as THREE from "three";
import { at, one, rodIn, type Shape, type ShapeSet } from "./builder";
import { FLOWERS } from "./far";

const leafTree: Shape = (b, shape) => {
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
};

/** trees, bushes, flowers and boulders */
export const plantShapes = {
  treeOak: leafTree,
  treeBirch: leafTree,
  treePine(b) {
    b.mesh(new THREE.CylinderGeometry(0.055, 0.085, 0.4, 6), 0, at(0, 0.2, 0));
    for (let i = 0; i < 4; i++) {
      const radius = 0.45 - i * 0.085;
      b.mesh(new THREE.ConeGeometry(radius, 0.44 - i * 0.025, 7), 1, at(0, 0.46 + i * 0.18, 0, 1, 1, 1, i * 0.45));
    }
  },
  treePalm(b) {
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
  },
  bush(b) {
    for (const x of [-0.23, 0, 0.23]) {
      b.mesh(new THREE.IcosahedronGeometry(x ? 0.25 : 0.33, 0), 0, at(x, x ? 0.2 : 0.28, x ? 0.06 : -0.06, 1, 1, 1.3, x * 4));
    }
  },
  flowers(b) {
    // 2026-12-14 (owner: "vary the flowers' form"): a bed (0) of seven flowers of three kinds on leaning stems of uneven height:
    // tulip cups, open daisies and round blooms (1); the engine also turns each bed a quarter turn and stretches it by its place
    b.box(-0.45, 0, -0.45, 0.45, 0.04, 0.45, one);
    FLOWERS.forEach(({ x, z, h, top, kind }, i) => {
      rodIn(b, 0, new THREE.Vector3(x, 0.03, z), top, 0.016);
      if (i % 2 === 0) b.mesh(new THREE.BoxGeometry(0.12, 0.022, 0.05), 0, at(x, h * 0.45, z, 1, 1, 1, i, 0.38));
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
  },
  boulder(b) {
    b.mesh(new THREE.DodecahedronGeometry(0.42, 0), 0, at(-0.075, 0.27, -0.06, 1.02, 0.75, 0.94, 0.4, -0.16));
    b.mesh(new THREE.IcosahedronGeometry(0.21, 0), 0, at(0.29, 0.125, 0.23, 1, 0.81, 1.15, 0.7));
  },
} satisfies ShapeSet;
