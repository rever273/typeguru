import * as THREE from "three";
import { type Builder, one, at, rodIn } from "./builder";

/** shapes of castles, ancient worlds, volcanoes and space (D147); false when `shape` is not one of them */
export function ancientShape(b: Builder, shape: string): boolean {
  switch (shape) {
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
    default:
      return false;
  }
  return true;
}
