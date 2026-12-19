import * as THREE from "three";
import { type Builder, one, at, rodIn } from "./builder";

/** shapes of D199: a garden and a park; false when `shape` is not one of them */
export function gardenShape(b: Builder, shape: string): boolean {
  switch (shape) {
    case "flowerBed": {
      // a wooden border (0) round leaves (1) and blossoms (2)
      b.box(-0.47, 0, -0.47, 0.47, 0.16, -0.41, one);
      b.box(-0.47, 0, 0.41, 0.47, 0.16, 0.47, one);
      b.box(-0.47, 0, -0.41, -0.41, 0.16, 0.41, one);
      b.box(0.41, 0, -0.41, 0.47, 0.16, 0.41, one);
      b.box(-0.41, 0, -0.41, 0.41, 0.14, 0.41, () => 1);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
        const [x, z] = [-0.3 + i * 0.2 + (j % 2) * 0.04, -0.3 + j * 0.2];
        b.mesh(new THREE.IcosahedronGeometry(0.1, 0), 1, at(x, 0.2, z, 1, 0.7, 1, i + j));
        b.mesh(new THREE.IcosahedronGeometry(0.05, 0), 2, at(x + 0.02, 0.3, z - 0.02, 1, 0.8, 1, i * j));
      }
      break;
    }
    case "sunflowers":
      // three tall stems with leaves (0), each with a ring of petals (1) round a dark centre (2), turned to the front
      for (const [x, z, h] of [[-0.2, -0.1, 0.82], [0.12, -0.2, 0.95], [0.18, 0.16, 0.7]] as const) {
        rodIn(b, 0, new THREE.Vector3(x, 0, z), new THREE.Vector3(x, h, z), 0.018);
        b.mesh(new THREE.OctahedronGeometry(0.08, 0), 0, at(x + 0.07, h * 0.45, z, 1, 0.3, 0.6, 0, -0.5));
        b.mesh(new THREE.OctahedronGeometry(0.08, 0), 0, at(x - 0.07, h * 0.62, z, 1, 0.3, 0.6, 0, 0.5));
        b.mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.025, 12), 1, at(x, h, z + 0.02, 1, 1, 1, 0, 0, 1.25));
        b.mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.04, 10), 2, at(x, h + 0.005, z + 0.035, 1, 1, 1, 0, 0, 1.25));
      }
      break;
    case "picnicTable":
      // a table with two benches on crossed legs, all of planks (0)
      b.box(-0.46, 0.66, -0.24, 0.46, 0.72, 0.24, one);
      for (const z of [-0.42, 0.42]) b.box(-0.46, 0.38, z - 0.07, 0.46, 0.43, z + 0.07, one);
      for (const x of [-0.34, 0.34]) {
        rodIn(b, 0, new THREE.Vector3(x, 0, -0.42), new THREE.Vector3(x, 0.66, 0.02), 0.03);
        rodIn(b, 0, new THREE.Vector3(x, 0, 0.42), new THREE.Vector3(x, 0.66, -0.02), 0.03);
        b.box(x - 0.025, 0.34, -0.48, x + 0.025, 0.38, 0.48, one);
      }
      break;
    case "swing":
      // a frame (0) of two A-shaped ends and a top bar, a seat (1) on two ropes (0)
      for (const x of [-0.45, 0.45]) {
        rodIn(b, 0, new THREE.Vector3(x, 0, -0.34), new THREE.Vector3(x * 0.95, 0.96, 0), 0.025);
        rodIn(b, 0, new THREE.Vector3(x, 0, 0.34), new THREE.Vector3(x * 0.95, 0.96, 0), 0.025);
      }
      rodIn(b, 0, new THREE.Vector3(-0.45, 0.96, 0), new THREE.Vector3(0.45, 0.96, 0), 0.028);
      b.part("seat");
      for (const x of [-0.15, 0.15]) rodIn(b, 0, new THREE.Vector3(x, 0.95, 0), new THREE.Vector3(x, 0.33, 0), 0.006);
      b.box(-0.18, 0.3, -0.07, 0.18, 0.34, 0.07, () => 1);
      b.part("base");
      break;
    case "slide": {
      // a ladder and a platform (1) at the back, a chute (0) with side rails (1) down to the front
      for (const x of [-0.15, 0.15]) rodIn(b, 1, new THREE.Vector3(x, 0, -0.46), new THREE.Vector3(x, 0.86, -0.32), 0.02);
      for (let k = 1; k < 5; k++) b.box(-0.15, k * 0.17, -0.46 + k * 0.028 - 0.012, 0.15, k * 0.17 + 0.025, -0.46 + k * 0.028 + 0.012, () => 1);
      b.box(-0.19, 0.8, -0.36, 0.19, 0.85, -0.18, () => 1);
      const chute = at(0, 0.45, 0.15, 1, 1, 1, 0, 0, 0.83);
      b.mesh(new THREE.BoxGeometry(0.32, 0.025, 1.0), 0, chute);
      for (const x of [-0.17, 0.17]) b.mesh(new THREE.BoxGeometry(0.025, 0.08, 1.0), 1, new THREE.Matrix4().multiplyMatrices(chute, new THREE.Matrix4().makeTranslation(x, 0.03, 0)));
      break;
    }
    case "bollard":
      // a short dark post (0) with a light band (1)
      b.mesh(new THREE.CylinderGeometry(0.07, 0.085, 0.5, 10), 0, at(0, 0.25, 0));
      b.mesh(new THREE.CylinderGeometry(0.074, 0.074, 0.05, 10), 1, at(0, 0.42, 0));
      b.mesh(new THREE.CylinderGeometry(0.035, 0.07, 0.05, 10), 0, at(0, 0.525, 0));
      break;
    case "well":
      // a stone ring (0), two posts, a winch and a bucket (1) under a little roof (2)
      b.profile(0, 14, [[0, 0], [0.42, 0], [0.4, 0.45], [0.31, 0.45], [0.31, 0.38], [0, 0.38]]);
      for (const x of [-0.37, 0.37]) b.box(x - 0.035, 0.38, -0.035, x + 0.035, 0.92, 0.035, () => 1);
      b.part("winch");
      b.mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.74, 6), 1, at(0, 0.74, 0, 1, 1, 1, 0, Math.PI / 2));
      b.part("rope");
      rodIn(b, 1, new THREE.Vector3(0, 0.74, 0), new THREE.Vector3(0, 0.55, 0), 0.005);
      b.part("bucket");
      b.mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.09, 8), 1, at(0, 0.5, 0));
      b.part("base");
      for (const s of [-1, 1]) b.mesh(new THREE.BoxGeometry(0.3, 0.025, 0.56), 2, at(s * 0.13, 0.98, 0, 1, 1, 1, 0, -s * 0.6));
      break;
    case "signpost":
      // a post (0) with two arrow boards (1) pointing different ways
      b.box(-0.04, 0, -0.04, 0.04, 0.96, 0.04, one);
      b.box(0.04, 0.74, -0.02, 0.36, 0.84, 0.02, () => 1);
      b.mesh(new THREE.BoxGeometry(0.07, 0.07, 0.04), 1, at(0.36, 0.79, 0, 1, 1, 1, 0, Math.PI / 4));
      b.box(-0.36, 0.56, -0.02, -0.04, 0.66, 0.02, () => 1);
      b.mesh(new THREE.BoxGeometry(0.07, 0.07, 0.04), 1, at(-0.36, 0.61, 0, 1, 1, 1, 0, Math.PI / 4));
      break;
    case "gardenLantern":
      // a short post and a cap (0) round a glowing lantern (1)
      b.box(-0.1, 0, -0.1, 0.1, 0.06, 0.1, one);
      b.mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.4, 6), 0, at(0, 0.26, 0));
      b.box(-0.1, 0.44, -0.1, 0.1, 0.46, 0.1, one);
      b.box(-0.075, 0.46, -0.075, 0.075, 0.62, 0.075, () => 1);
      for (const x of [-0.075, 0.075]) for (const z of [-0.075, 0.075]) b.box(x - 0.01, 0.46, z - 0.01, x + 0.01, 0.62, z + 0.01, one);
      b.mesh(new THREE.ConeGeometry(0.12, 0.09, 4), 0, at(0, 0.665, 0, 1, 1, 1, Math.PI / 4));
      break;
    default:
      return false;
  }
  return true;
}
