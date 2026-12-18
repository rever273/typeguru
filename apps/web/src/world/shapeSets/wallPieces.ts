import * as THREE from "three";
import { type Builder, one, at, rodIn } from "./builder";

/** shapes of D199: wall pieces (the wall is behind the cell, z = -0.5); false when `shape` is not one of them */
export function wallPieceShape(b: Builder, shape: string): boolean {
  switch (shape) {
    case "wallRug":
      // an ornamental carpet (0) with a fringe (1) at the top and the bottom
      b.box(-0.46, 0.06, -0.5, 0.46, 0.94, -0.475, (dir, axis) => (dir === "side" && axis === "z" ? 0 : 1));
      for (let x = -0.43; x < 0.44; x += 0.06) {
        b.box(x - 0.008, 0.02, -0.49, x + 0.008, 0.06, -0.48, () => 1);
        b.box(x - 0.008, 0.94, -0.49, x + 0.008, 0.98, -0.48, () => 1);
      }
      break;
    case "wallRifle": {
      // a rifle hung aslant on two brass hooks (2): a wooden stock (0) and a metal barrel (1)
      const base = at(0, 0.56, -0.44, 1.28, 1.28, 1, 0, 0.35);
      const on = (x: number, y: number) => new THREE.Matrix4().multiplyMatrices(base, new THREE.Matrix4().makeTranslation(x, y, 0));
      b.mesh(new THREE.BoxGeometry(0.5, 0.028, 0.028), 1, on(0.17, 0.02));
      b.mesh(new THREE.BoxGeometry(0.3, 0.06, 0.04), 0, on(-0.2, 0));
      b.mesh(new THREE.BoxGeometry(0.1, 0.12, 0.045), 0, on(-0.37, -0.025));
      b.mesh(new THREE.BoxGeometry(0.22, 0.035, 0.035), 0, on(0.07, -0.006));
      b.mesh(new THREE.BoxGeometry(0.04, 0.035, 0.015), 1, on(-0.1, -0.045));
      for (const lx of [-0.2, 0.15]) {
        const p = new THREE.Vector3(lx, -0.03, 0).applyMatrix4(base);
        b.box(p.x - 0.02, p.y - 0.045, -0.5, p.x + 0.02, p.y - 0.01, -0.41, () => 2);
      }
      break;
    }
    case "wallTv":
      // a dark flat television (0) with a lit screen (1)
      b.box(-0.43, 0.3, -0.5, 0.43, 0.8, -0.45, one);
      b.box(-0.39, 0.34, -0.5, 0.39, 0.76, -0.445, (dir, axis) => (dir === "side" && axis === "z" ? 1 : 0));
      b.box(-0.03, 0.31, -0.45, 0.03, 0.325, -0.444, () => 1);
      break;
    case "mirror": {
      // an oval mirror (1) in a brass frame (0)
      const r = Math.PI / 2;
      b.mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.03, 20), 0, at(0, 0.56, -0.485, 1, 1, 1.45, 0, 0, r));
      b.mesh(new THREE.CylinderGeometry(0.215, 0.215, 0.035, 20), 1, at(0, 0.56, -0.478, 1, 1, 1.45, 0, 0, r));
      break;
    }
    case "wallGuitar": {
      // a guitar hung by its neck: the body (0), the neck, the head and the sound hole (1), the strings (2)
      const r = Math.PI / 2;
      b.mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.07, 16), 0, at(0, 0.27, -0.45, 1, 1, 1, 0, 0, r));
      b.mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.07, 16), 0, at(0, 0.48, -0.45, 1, 1, 1, 0, 0, r));
      b.mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.01, 12), 1, at(0, 0.36, -0.412, 1, 1, 1, 0, 0, r));
      b.box(-0.03, 0.58, -0.47, 0.03, 0.88, -0.425, () => 1);
      b.box(-0.045, 0.88, -0.48, 0.045, 0.98, -0.43, () => 1);
      b.box(-0.05, 0.19, -0.42, 0.05, 0.215, -0.405, () => 1);
      b.box(-0.016, 0.2, -0.41, 0.016, 0.88, -0.404, () => 2);
      b.box(-0.01, 0.9, -0.5, 0.01, 0.93, -0.48, () => 2);
      break;
    }
    case "photoFrames":
      // family photos (1) in dark frames (0) on light mounts (2)
      for (const [cx, cy, w, h] of [[-0.22, 0.64, 0.26, 0.32], [0.14, 0.68, 0.3, 0.22], [0.08, 0.38, 0.22, 0.2], [-0.24, 0.3, 0.16, 0.18]] as const) {
        b.box(cx - w / 2, cy - h / 2, -0.5, cx + w / 2, cy + h / 2, -0.47, one);
        b.box(cx - w / 2 + 0.02, cy - h / 2 + 0.02, -0.5, cx + w / 2 - 0.02, cy + h / 2 - 0.02, -0.465, () => 2);
        b.box(cx - w / 2 + 0.045, cy - h / 2 + 0.045, -0.5, cx + w / 2 - 0.045, cy + h / 2 - 0.045, -0.462, (dir, axis) => (dir === "side" && axis === "z" ? 1 : 2));
      }
      break;
    case "sconce":
      // a brass plate, an arm and a cup (0) under a glowing shade (1)
      b.box(-0.06, 0.48, -0.5, 0.06, 0.7, -0.47, one);
      b.box(-0.015, 0.56, -0.47, 0.015, 0.59, -0.3, one);
      b.mesh(new THREE.CylinderGeometry(0.05, 0.03, 0.05, 8), 0, at(0, 0.6, -0.3));
      b.mesh(new THREE.CylinderGeometry(0.07, 0.11, 0.16, 10), 1, at(0, 0.7, -0.3));
      break;
    case "neonSign":
      // a dark board (0) with a glowing frame (2) and a wave of neon (1)
      b.box(-0.42, 0.34, -0.5, 0.42, 0.76, -0.47, one);
      for (const [x0, y0, x1, y1] of [[-0.38, 0.38, 0.38, 0.4], [-0.38, 0.7, 0.38, 0.72], [-0.38, 0.4, -0.36, 0.7], [0.36, 0.4, 0.38, 0.7]] as const)
        b.box(x0, y0, -0.47, x1, y1, -0.45, () => 2);
      {
        const wave = [[-0.3, 0.48], [-0.18, 0.62], [-0.06, 0.48], [0.06, 0.62], [0.18, 0.48], [0.3, 0.62]] as const;
        for (let k = 1; k < wave.length; k++) rodIn(b, 1, new THREE.Vector3(wave[k - 1]![0], wave[k - 1]![1], -0.455), new THREE.Vector3(wave[k]![0], wave[k]![1], -0.455), 0.014);
      }
      break;
    case "dish":
      // a white dish (0) on a dark bracket with its receiver (1)
      b.box(-0.03, 0.42, -0.5, 0.03, 0.48, -0.3, () => 1);
      b.mesh(new THREE.CylinderGeometry(0.33, 0.06, 0.11, 18), 0, at(0, 0.58, -0.25, 1, 1, 1, 0, 0, 0.9));
      rodIn(b, 1, new THREE.Vector3(0, 0.54, -0.22), new THREE.Vector3(0, 0.74, 0.04), 0.012);
      b.box(-0.03, 0.72, 0.01, 0.03, 0.79, 0.07, () => 1);
      break;
    case "birdhouse":
      // a little house (0) on a bracket with a gable roof (1) and a round door (2)
      b.box(-0.03, 0.34, -0.5, 0.03, 0.42, -0.32, one);
      b.box(-0.13, 0.42, -0.38, 0.13, 0.68, -0.14, one);
      for (const s of [-1, 1]) b.mesh(new THREE.BoxGeometry(0.2, 0.025, 0.3), 1, at(s * 0.075, 0.73, -0.26, 1, 1, 1, 0, -s * 0.62));
      b.mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.012, 10), 2, at(0, 0.58, -0.136, 1, 1, 1, 0, 0, Math.PI / 2));
      b.box(-0.008, 0.48, -0.14, 0.008, 0.5, -0.08, one);
      break;
    default:
      return false;
  }
  return true;
}
