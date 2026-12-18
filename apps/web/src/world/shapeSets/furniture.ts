import * as THREE from "three";
import { type Builder, one, at } from "./builder";

/** shapes of D199: furniture for a room (the front faces +z); false when `shape` is not one of them */
export function furnitureShape(b: Builder, shape: string): boolean {
  switch (shape) {
    case "sofa":
    case "armchair": {
      // a frame of cushions (0) on four short legs (1)
      const w = shape === "sofa" ? 0.47 : 0.33;
      for (const x of [-w + 0.06, w - 0.06]) for (const z of [-0.28, 0.28]) b.box(x - 0.03, 0, z - 0.03, x + 0.03, 0.08, z + 0.03, () => 1);
      b.box(-w, 0.08, -0.32, w, 0.28, 0.33, one, 0.02);
      b.box(-w, 0.28, -0.34, w, 0.68, -0.14, one, 0.04);
      for (const x0 of [-w, w - 0.1]) b.box(x0, 0.28, -0.32, x0 + 0.1, 0.47, 0.33, one, 0.03);
      const seats = shape === "sofa" ? [[-w + 0.1, -0.01], [0.01, w - 0.1]] : [[-w + 0.1, w - 0.1]];
      for (const [x0, x1] of seats) b.box(x0!, 0.28, -0.14, x1!, 0.37, 0.31, one, 0.025);
      break;
    }
    case "table":
      // a top (0) on four legs (1)
      b.box(-0.46, 0.66, -0.33, 0.46, 0.72, 0.33, one, 0.01);
      for (const x of [-0.39, 0.39]) for (const z of [-0.26, 0.26]) b.box(x - 0.03, 0, z - 0.03, x + 0.03, 0.66, z + 0.03, () => 1);
      b.box(-0.39, 0.6, -0.25, 0.39, 0.66, -0.23, () => 1);
      b.box(-0.39, 0.6, 0.23, 0.39, 0.66, 0.25, () => 1);
      break;
    case "chair":
      // a wooden frame (0) with a cushioned seat (1)
      for (const x of [-0.17, 0.17]) for (const z of [-0.17, 0.17]) b.box(x - 0.025, 0, z - 0.025, x + 0.025, 0.42, z + 0.025, one);
      b.box(-0.21, 0.42, -0.2, 0.21, 0.49, 0.2, () => 1, 0.01);
      for (const x of [-0.17, 0.17]) b.box(x - 0.025, 0.49, -0.2, x + 0.025, 0.95, -0.15, one);
      b.box(-0.17, 0.64, -0.2, 0.17, 0.9, -0.16, one);
      break;
    case "bed":
      // a frame and a headboard (0), a mattress and a pillow (1), a blanket (2)
      b.box(-0.42, 0.08, -0.48, 0.42, 0.25, 0.48, one);
      for (const x of [-0.38, 0.38]) for (const z of [-0.44, 0.44]) b.box(x - 0.03, 0, z - 0.03, x + 0.03, 0.08, z + 0.03, one);
      b.box(-0.45, 0.08, -0.5, 0.45, 0.72, -0.42, one, 0.02);
      b.box(-0.4, 0.25, -0.42, 0.4, 0.37, 0.46, () => 1, 0.02);
      b.box(-0.3, 0.37, -0.4, 0.3, 0.46, -0.2, () => 1, 0.03);
      b.box(-0.41, 0.3, -0.12, 0.41, 0.41, 0.47, () => 2, 0.015);
      break;
    case "wardrobe":
      // a tall cupboard (0) with two doors, their handles and the seam between them (1)
      b.box(-0.44, 0, -0.45, 0.44, 0.06, 0.3, one);
      b.box(-0.45, 0.06, -0.46, 0.45, 0.94, 0.3, one);
      b.box(-0.47, 0.94, -0.48, 0.47, 0.99, 0.33, one);
      b.box(-0.004, 0.09, 0.3, 0.004, 0.91, 0.306, () => 1);
      for (const x of [-0.05, 0.05]) b.box(x - 0.012, 0.44, 0.3, x + 0.012, 0.6, 0.33, () => 1);
      break;
    case "fireplace": {
      // a brick surround and a mantel shelf (0), the dark hearth (1) with logs (1) and a fire (2); it stands against a wall behind it
      b.box(-0.46, 0, -0.5, -0.24, 0.8, 0.05, one);
      b.box(0.24, 0, -0.5, 0.46, 0.8, 0.05, one);
      b.box(-0.24, 0.5, -0.5, 0.24, 0.8, 0.05, one);
      b.box(-0.5, 0.8, -0.5, 0.5, 0.86, 0.12, one);
      b.box(-0.24, 0, -0.5, 0.24, 0.5, -0.3, () => 1);
      b.box(-0.3, 0, -0.3, 0.3, 0.04, 0.14, () => 1);
      b.mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.36, 6), 1, at(0, 0.08, -0.15, 1, 1, 1, 0.3, Math.PI / 2));
      b.mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.36, 6), 1, at(0, 0.08, -0.2, 1, 1, 1, -0.3, Math.PI / 2));
      b.mesh(new THREE.ConeGeometry(0.09, 0.26, 5), 2, at(0, 0.24, -0.17));
      b.mesh(new THREE.ConeGeometry(0.06, 0.18, 5), 2, at(-0.09, 0.2, -0.16, 1, 1, 1, 0.5));
      b.mesh(new THREE.ConeGeometry(0.06, 0.16, 5), 2, at(0.09, 0.19, -0.18, 1, 1, 1, 1));
      break;
    }
    case "floorLamp":
      // a stand (0) carrying a glowing shade (1)
      b.mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.04, 12), 0, at(0, 0.02, 0));
      b.mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.8, 6), 0, at(0, 0.44, 0));
      b.mesh(new THREE.CylinderGeometry(0.12, 0.2, 0.22, 12, 1, true), 1, at(0, 0.88, 0));
      b.mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.004, 12), 1, at(0, 0.77, 0));
      break;
    case "houseplant": {
      // a pot (0) with a bush of broad leaves (1)
      b.profile(0, 12, [[0, 0], [0.12, 0], [0.16, 0.24], [0.18, 0.27], [0.18, 0.3], [0, 0.3]]);
      b.mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.25, 5), 1, at(0, 0.42, 0));
      for (let k = 0; k < 9; k++) {
        const a = k * 2.4;
        const h = 0.4 + (k % 3) * 0.12;
        b.mesh(new THREE.OctahedronGeometry(0.11, 0), 1, at(Math.cos(a) * 0.13, h, Math.sin(a) * 0.13, 0.7, 0.35, 1.5, -a, 0, 0.5));
      }
      b.mesh(new THREE.IcosahedronGeometry(0.1, 0), 1, at(0, 0.72, 0, 1, 1.2, 1));
      break;
    }
    default:
      return false;
  }
  return true;
}
