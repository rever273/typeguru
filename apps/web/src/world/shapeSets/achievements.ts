import * as THREE from "three";
import { type Builder, one, at, rodIn } from "./builder";

/** shapes of D172: the second piece of every achievement; false when `shape` is not one of them */
export function achievementShape(b: Builder, shape: string): boolean {
  switch (shape) {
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
        // the hands are pieces of their own: a click winds them backwards (interactions.ts, "rewind")
        b.part("hour");
        b.mesh(new THREE.BoxGeometry(0.018, 0.17, 0.005), 2, at(Math.sin(0.9) * 0.08, hub.y + Math.cos(0.9) * 0.08, z * 1.03, 1, 1, 1, 0, -0.9));
        b.part("minute");
        b.mesh(new THREE.BoxGeometry(0.01, 0.21, 0.005), 2, at(Math.sin(-2.3) * 0.1, hub.y + Math.cos(-2.3) * 0.1, z * 1.06, 1, 1, 1, 0, 2.3));
        b.part("base");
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
    default:
      return false;
  }
  return true;
}
