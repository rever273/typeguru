import * as THREE from "three";
import { type Builder, one, at, rodIn, cloth } from "./builder";

/** shapes of wall decor (D143): the wall is behind the cell (z = -0.5), the piece faces +z; false when `shape` is not one of them */
export function wallDecorShape(b: Builder, shape: string): boolean {
  switch (shape) {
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
    case "balcony":
    case "balconyDoor": {
      if (shape === "balconyDoor") {
        // a balcony on a window (fittedPieces.ts): a glazed door over the window's right half, its frame (2), two panes (3) and a handle (1)
        b.box(0.015, 0.09, -0.5, 0.47, 0.94, -0.482, () => 2);
        b.box(0.075, 0.4, -0.49, 0.41, 0.88, -0.477, () => 3);
        b.box(0.075, 0.15, -0.49, 0.41, 0.34, -0.477, () => 3);
        b.box(0.035, 0.44, -0.485, 0.055, 0.54, -0.462, () => 1);
      }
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
    default:
      return false;
  }
  return true;
}
