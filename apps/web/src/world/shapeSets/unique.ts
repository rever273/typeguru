import * as THREE from "three";
import { type Builder, one, at, rodIn } from "./builder";

/** shapes of unique pieces (D167): opened by learned letters; false when `shape` is not one of them */
export function uniqueShape(b: Builder, shape: string): boolean {
  switch (shape) {
    case "fountain":
      // a round basin (0) full of water (1), a pillar with an upper bowl and a jet
      b.profile(0, 14, [[0.42, 0], [0.48, 0.16], [0.48, 0.25], [0.42, 0.25], [0.42, 0.2]]);
      b.mesh(new THREE.CircleGeometry(0.424, 14), 1, at(0, 0.22, 0, 1, 1, 1, 0, 0, -Math.PI / 2));
      b.profile(0, 8, [[0.14, 0.21], [0.06, 0.32], [0.055, 0.54], [0.12, 0.61]]);
      b.mesh(new THREE.CylinderGeometry(0.22, 0.12, 0.08, 12), 0, at(0, 0.64, 0));
      b.mesh(new THREE.CircleGeometry(0.2, 12), 1, at(0, 0.683, 0, 1, 1, 1, 0, 0, -Math.PI / 2));
      b.mesh(new THREE.ConeGeometry(0.06, 0.2, 8), 1, at(0, 0.79, 0));
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3;
        const p = (r: number, y: number) => new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
        rodIn(b, 1, p(0.18, 0.68), p(0.26, 0.605), 0.019);
        rodIn(b, 1, p(0.26, 0.605), p(0.33, 0.22), 0.016);
      }
      break;
    case "windmill": {
      // a tapering tower (0) under a conical cap (1), four sails (2) turning on a hub at its front (+z)
      b.mesh(new THREE.CylinderGeometry(0.24, 0.36, 0.62, 8), 0, at(0, 0.31, 0, 1, 1, 1, Math.PI / 8));
      b.mesh(new THREE.ConeGeometry(0.3, 0.26, 8), 1, at(0, 0.75, 0, 1, 1, 1, Math.PI / 8));
      b.box(-0.04, 0.6, 0.2, 0.04, 0.68, 0.34, () => 1);
      b.box(-0.06, 0, 0.32, 0.06, 0.19, 0.37, () => 1);
      b.mesh(new THREE.CylinderGeometry(0.069, 0.069, 0.095, 8), 1, at(0, 0.64, 0.36, 1, 1, 1, 0, 0, Math.PI / 2));
      for (let k = 0; k < 4; k++) {
        const a = Math.PI / 4 + (k * Math.PI) / 2;
        b.mesh(new THREE.BoxGeometry(0.135, 0.31, 0.02), 2, at(-Math.sin(a) * 0.325, 0.64 + Math.cos(a) * 0.325, 0.36, 1, 1, 1, 0, a));
        b.mesh(new THREE.BoxGeometry(0.025, 0.48, 0.023), 1, at(-Math.sin(a) * 0.24, 0.64 + Math.cos(a) * 0.24, 0.38, 1, 1, 1, 0, a));
      }
      break;
    }
    case "balloon":
      // a striped envelope (0) narrowing to its mouth, above a wicker basket (1) on four ropes (2)
      b.profile(0, 16, [[0.08, 0.24], [0.16, 0.32], [0.32, 0.53], [0.365, 0.69], [0.32, 0.84], [0.205, 0.95], [0.09, 0.99], [0.001, 0.99]], true);
      b.mesh(new THREE.CylinderGeometry(0.105, 0.085, 0.05, 10), 2, at(0, 0.25, 0));
      b.box(-0.12, 0, -0.12, 0.12, 0.14, 0.12, () => 1, -0.012);
      for (const x of [-0.1, 0.1]) for (const z of [-0.1, 0.1]) rodIn(b, 2, new THREE.Vector3(x, 0.14, z), new THREE.Vector3(x * 0.65, 0.24, z * 0.65), 0.008);
      break;
    case "ferrisWheel": {
      // a wheel of two rims and spokes (0) on an axle, eight cabins (1) round it, on two A-frames (2)
      const hub = 0.52;
      const r = 0.4;
      for (const z of [-0.08, 0.08]) {
        b.mesh(new THREE.TorusGeometry(r, 0.018, 4, 16), 0, at(0, hub, z));
        for (let k = 0; k < 4; k++) b.mesh(new THREE.BoxGeometry(0.018, r * 2, 0.018), 0, at(0, hub, z, 1, 1, 1, 0, (k * Math.PI) / 4));
      }
      b.mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 8), 2, at(0, hub, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        b.box(Math.cos(a) * r - 0.058, hub + Math.sin(a) * r - 0.1, -0.07, Math.cos(a) * r + 0.058, hub + Math.sin(a) * r - 0.025, 0.07, () => 1, -0.012);
        b.box(Math.cos(a) * r - 0.07, hub + Math.sin(a) * r - 0.025, -0.079, Math.cos(a) * r + 0.07, hub + Math.sin(a) * r, 0.079, () => 2);
      }
      for (const z of [-0.14, 0.14]) for (const x of [-0.3, 0.3]) rodIn(b, 2, new THREE.Vector3(x, 0, z), new THREE.Vector3(0, hub, z), 0.022);
      break;
    }
    case "beacon":
      // the top of a lighthouse: a red gallery (0) with a railing (2), a glowing lantern (1) and a red cap with a finial
      b.mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.12, 12), 0, at(0, 0.06, 0));
      b.mesh(new THREE.TorusGeometry(0.44, 0.015, 4, 16), 2, at(0, 0.3, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        b.box(Math.cos(a) * 0.44 - 0.012, 0.12, Math.sin(a) * 0.44 - 0.012, Math.cos(a) * 0.44 + 0.012, 0.3, Math.sin(a) * 0.44 + 0.012, () => 2);
      }
      b.mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.4, 12), 1, at(0, 0.32, 0));
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3;
        b.mesh(new THREE.BoxGeometry(0.021, 0.4, 0.021), 2, at(0.258 * Math.cos(a), 0.32, 0.258 * Math.sin(a)));
      }
      b.mesh(new THREE.ConeGeometry(0.34, 0.3, 12), 0, at(0, 0.67, 0));
      b.mesh(new THREE.IcosahedronGeometry(0.052, 0), 2, at(0, 0.85, 0));
      break;
    case "chest":
      // a wooden chest (0) with golden bands and a lock (1), gold heaped on its lid (2)
      b.box(-0.36, 0, -0.24, 0.36, 0.34, 0.24, one);
      b.box(-0.37, 0.34, -0.25, 0.37, 0.46, 0.25, one, 0.036);
      for (const x of [-0.25, 0.19]) b.box(x, 0, -0.255, x + 0.06, 0.47, 0.255, () => 1);
      b.box(-0.05, 0.24, 0.24, 0.05, 0.38, 0.27, () => 1);
      for (const x of [-0.13, 0, 0.13]) b.mesh(new THREE.IcosahedronGeometry(0.085), 2, at(x, 0.475, 0, 1, 0.8, 1, x * 5));
      break;
    case "chestBase":
      // the chest of the case above without its lid: the body, the lower half of the bands and the lock, and a low rim round the opening
      b.box(-0.36, 0, -0.24, 0.36, 0.34, 0.24, one);
      for (const x of [-0.25, 0.19]) b.box(x, 0, -0.255, x + 0.06, 0.34, 0.255, () => 1);
      b.box(-0.05, 0.24, 0.24, 0.05, 0.38, 0.27, () => 1);
      b.box(-0.36, 0.34, -0.24, 0.36, 0.4, -0.19, one);
      b.box(-0.36, 0.34, 0.19, 0.36, 0.4, 0.24, one);
      b.box(-0.36, 0.34, -0.19, -0.31, 0.4, 0.19, one);
      b.box(0.31, 0.34, -0.19, 0.36, 0.4, 0.19, one);
      break;
    case "chestLid":
      // the lid with the upper half of the bands and the heap on it, in the same place as in the whole chest
      b.box(-0.37, 0.34, -0.25, 0.37, 0.46, 0.25, one, 0.036);
      for (const x of [-0.25, 0.19]) b.box(x, 0.34, -0.255, x + 0.06, 0.47, 0.255, () => 1);
      for (const x of [-0.13, 0, 0.13]) b.mesh(new THREE.IcosahedronGeometry(0.085), 2, at(x, 0.475, 0, 1, 0.8, 1, x * 5));
      break;
    case "sphinx":
      // a lying lion of sandstone (0), its face towards +x, with a striped headdress (1)
      b.box(-0.4, 0, -0.2, 0.46, 0.08, 0.2, one, 0.025);
      b.box(-0.3, 0.08, -0.15, 0.2, 0.32, 0.15, one, 0.048);
      for (const z of [-0.14, 0.04]) b.box(0.2, 0.08, z, 0.44, 0.15, z + 0.1, one);
      b.box(0.12, 0.08, -0.13, 0.3, 0.48, 0.13, one);
      b.box(0.16, 0.48, -0.1, 0.36, 0.7, 0.1, one);
      b.box(0.14, 0.5, -0.14, 0.3, 0.74, 0.14, () => 1, -0.04);
      for (const z of [-0.14, 0.1]) b.box(0.24, 0.3, z, 0.32, 0.52, z + 0.04, () => 1);
      b.box(-0.36, 0.08, 0.1, -0.3, 0.2, 0.18, one);
      b.box(0.36, 0.54, -0.04, 0.405, 0.625, 0.04, one, 0.013);
      for (const z of [-0.082, 0.033]) b.box(0.36, 0.623, z, 0.37, 0.649, z + 0.049, () => 1);
      break;
    case "dragonEgg":
      // a speckled egg (0) in a straw nest (1), glowing through its cracks (2)
      b.mesh(new THREE.TorusGeometry(0.28, 0.1, 5, 12), 1, at(0, 0.1, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      b.mesh(new THREE.CylinderGeometry(0.3, 0.26, 0.08, 12), 1, at(0, 0.04, 0));
      b.profile(0, 12, [[0.02, 0.12], [0.18, 0.21], [0.235, 0.37], [0.212, 0.52], [0.15, 0.65], [0.07, 0.73], [0.001, 0.75]]);
      for (const [x, y, z] of [[0.21, 0.45, 0], [-0.1, 0.56, 0.18], [0.05, 0.3, -0.2], [-0.17, 0.36, -0.08]] as const) b.mesh(new THREE.IcosahedronGeometry(0.04, 0), 2, at(x, y, z, 1, 1.6, 1));
      break;
    case "runeStone":
      // a standing stone (0) carved with glowing runes (1) on both faces
      b.box(-0.21, 0, -0.11, 0.21, 0.86, 0.11, one);
      b.box(-0.21, 0.86, -0.11, 0.21, 0.98, 0.11, one, 0.078);
      b.box(-0.28, 0, -0.18, 0.28, 0.14, 0.18, one, 0.065);
      for (const [x, y, w, h] of [[-0.08, 0.72, 0.04, 0.16], [0.06, 0.74, 0.12, 0.03], [0.06, 0.66, 0.03, 0.12], [-0.06, 0.48, 0.12, 0.03], [0.07, 0.46, 0.03, 0.18], [-0.1, 0.28, 0.03, 0.14], [0.04, 0.26, 0.14, 0.03]] as const) {
        b.box(x - w / 2, y - h / 2, 0.11, x + w / 2, y + h / 2, 0.125, () => 1);
        b.box(-x - w / 2, y - h / 2, -0.125, -x + w / 2, y + h / 2, -0.11, () => 1);
      }
      break;
    case "bell":
      // a great bronze bell (0) hung in a wooden frame (1)
      for (const x of [-0.44, 0.36]) {
        b.box(x, 0, -0.06, x + 0.08, 0.95, 0.06, () => 1);
        b.box(x - 0.04, 0, -0.2, x + 0.12, 0.06, 0.2, () => 1);
      }
      b.box(-0.46, 0.88, -0.07, 0.46, 0.98, 0.07, () => 1);
      b.box(-0.03, 0.8, -0.03, 0.03, 0.88, 0.03, one);
      b.profile(0, 14, [[0.24, 0.295], [0.29, 0.295], [0.29, 0.33], [0.204, 0.39], [0.145, 0.58], [0.13, 0.74], [0.085, 0.8], [0.001, 0.81]]);
      b.mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.22, 6), 0, at(0, 0.37, 0));

      b.mesh(new THREE.IcosahedronGeometry(0.052, 0), 0, at(0, 0.25, 0));
      break;
    case "rocket":
      // a white body (0) with a red nose and three fins (1), a window and a flame (2)
      b.mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.5, 14), 0, at(0, 0.4, 0));
      b.mesh(new THREE.ConeGeometry(0.13, 0.3, 14), 1, at(0, 0.8, 0));
      b.mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.02, 10), 2, at(0, 0.52, 0.135, 1, 1, 1, 0, 0, Math.PI / 2));
      b.mesh(new THREE.CylinderGeometry(0.135, 0.14, 0.05, 12), 1, at(0, 0.35, 0));
      b.mesh(new THREE.CylinderGeometry(0.08, 0.11, 0.06, 10), 0, at(0, 0.13, 0));
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI * 2) / 3 + Math.PI / 2;
        b.mesh(new THREE.BoxGeometry(0.13, 0.29, 0.035), 1, at(Math.cos(a) * 0.2, 0.2, -Math.sin(a) * 0.2, 1, 1, 1, a, 0.48));
      }
      b.mesh(new THREE.ConeGeometry(0.09, 0.12, 10), 2, at(0, 0.06, 0, 1, 1, 1, 0, Math.PI));
      break;
    case "satellite":
      // a golden body (0) on a pole, two solar wings (1) on an arm, a dish and an aerial (2)
      b.box(-0.18, 0, -0.18, 0.18, 0.05, 0.18, () => 2);
      b.mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 6), 2, at(0, 0.2, 0));
      b.box(-0.13, 0.35, -0.13, 0.13, 0.65, 0.13, one, 0.024);
      b.box(-0.49, 0.49, -0.015, 0.49, 0.51, 0.015, () => 2);
      for (const x of [-0.5, 0.24]) for (let i = 0; i < 3; i++)
        b.box(x + i * 0.09, 0.37, -0.023, x + i * 0.09 + 0.08, 0.63, 0.023, () => 1);
      b.mesh(new THREE.CylinderGeometry(0.16, 0.04, 0.06, 14), 2, at(0, 0.663, 0, 1, 1, 1, 0, 0.4));
      b.mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.24, 4), 2, at(0, 0.77, 0));
      break;
    case "robot":
      // a friendly robot facing +z: a body and head (0), glowing eyes, chest light and aerial bulb (1), dark limbs (2)
      for (const x of [-0.14, 0.04]) {
        b.box(x, 0.05, -0.08, x + 0.1, 0.3, 0.08, () => 2);
        b.box(x - 0.02, 0, -0.08, x + 0.12, 0.05, 0.12, () => 2);
      }
      b.box(-0.2, 0.3, -0.13, 0.2, 0.62, 0.13, one);
      b.box(-0.06, 0.44, 0.13, 0.06, 0.52, 0.14, () => 1);
      for (const x of [-0.28, 0.2]) b.box(x, 0.32, -0.05, x + 0.08, 0.6, 0.05, () => 2);
      b.box(-0.05, 0.62, -0.05, 0.05, 0.64, 0.05, () => 2);
      b.box(-0.165, 0.64, -0.125, 0.165, 0.88, 0.125, one, 0.022);
      b.box(-0.128, 0.703, 0.111, 0.128, 0.82, 0.131, () => 2);
      for (const x of [-0.1, 0.03]) b.box(x, 0.729, 0.131, x + 0.07, 0.792, 0.15, () => 1);
      b.box(-0.01, 0.86, -0.01, 0.01, 0.93, 0.01, () => 2);
      b.mesh(new THREE.IcosahedronGeometry(0.044, 0), 1, at(0, 0.95, 0));
      break;
    case "teleporter":
      // an eight-sided platform (0) with three posts, a glowing pad and rings of light (1) floating above it
      b.mesh(new THREE.CylinderGeometry(0.46, 0.48, 0.1, 8), 0, at(0, 0.05, 0, 1, 1, 1, Math.PI / 8));
      b.mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.02, 16), 1, at(0, 0.11, 0));
      for (const y of [0.35, 0.6, 0.85]) b.mesh(new THREE.TorusGeometry(0.23 + y * 0.12, 0.017, 4, 16), 1, at(0, y, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI * 2) / 3;
        const [x, z] = [Math.cos(a) * 0.4, Math.sin(a) * 0.4];
        b.box(x - 0.05, 0.1, z - 0.05, x + 0.05, 0.9, z + 0.05, one, 0.025);
        b.mesh(new THREE.IcosahedronGeometry(0.04, 0), 1, at(x, 0.93, z));
      }
      break;
    case "telescope": {
      // a brass tube (0) aimed at the sky on a dark tripod (1), a glass lens at its end (2)
      const top = new THREE.Vector3(0, 0.46, 0);
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI * 2) / 3 + 0.3;
        rodIn(b, 1, top, new THREE.Vector3(Math.cos(a) * 0.3, 0, Math.sin(a) * 0.3), 0.018);
      }
      b.mesh(new THREE.IcosahedronGeometry(0.07), 1, at(0, 0.47, 0));
      const tilt = -0.9;
      const [dx, dy] = [-Math.sin(tilt) * 0.35, Math.cos(tilt) * 0.35];
      b.mesh(new THREE.CylinderGeometry(0.095, 0.052, 0.7, 12), 0, at(0.05, 0.6, 0, 1, 1, 1, 0, tilt));
      for (const d of [-0.32, 0.85]) b.mesh(new THREE.CylinderGeometry(d < 0 ? 0.08 : 0.103, d < 0 ? 0.08 : 0.103, 0.04, 10), 1, at(0.05 + dx * d, 0.6 + dy * d, 0, 1, 1, 1, 0, tilt));
      b.mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.02, 12), 2, at(0.05 + dx, 0.6 + dy, 0, 1, 1, 1, 0, tilt));
      b.mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.08, 8), 1, at(0.05 - dx * 1.1, 0.6 - dy * 1.1, 0, 1, 1, 1, 0, tilt));
      break;
    }
    case "trophy":
      // a golden cup (0) with two handles on a black marble base (1)
      b.box(-0.2, 0, -0.2, 0.2, 0.16, 0.2, () => 1, 0.04);
      b.box(-0.15, 0.16, -0.15, 0.15, 0.22, 0.15, () => 1);
      b.mesh(new THREE.CylinderGeometry(0.04, 0.1, 0.22, 12), 0, at(0, 0.33, 0));
      b.mesh(new THREE.IcosahedronGeometry(0.065), 0, at(0, 0.44, 0));
      b.profile(0, 14, [[0.045, 0.46], [0.14, 0.51], [0.21, 0.6], [0.24, 0.8], [0.215, 0.8], [0.18, 0.61], [0.001, 0.51]]);
      b.mesh(new THREE.TorusGeometry(0.24, 0.02, 4, 14), 0, at(0, 0.81, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      b.mesh(new THREE.TorusGeometry(0.1, 0.022, 4, 10, Math.PI), 0, at(0.22, 0.66, 0, 1, 1, 1, 0, -Math.PI / 2));
      b.mesh(new THREE.TorusGeometry(0.1, 0.022, 4, 10, Math.PI), 0, at(-0.22, 0.66, 0, 1, 1, 1, 0, Math.PI / 2));
      break;
    case "globe":
      // the Earth (0), tilted on its axis inside a brass ring on a stand (1)
      b.mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.06, 14), 1, at(0, 0.03, 0));
      b.mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.2, 8), 1, at(0, 0.16, 0));
      b.mesh(new THREE.SphereGeometry(0.3, 16, 10), 0, at(0, 0.56, 0, 1, 1, 1, -0.6, 0.4), true);
      b.mesh(new THREE.TorusGeometry(0.34, 0.018, 4, 22), 1, at(0, 0.56, 0, 1, 1, 1, 0, 0.4));
      b.mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.73, 6), 1, at(0, 0.56, 0, 1, 1, 1, 0, 0.4));
      break;
    case "crystalTree": {
      // a dark twisted trunk and branches (0) bearing glowing crystals (1)
      b.mesh(new THREE.CylinderGeometry(0.06, 0.11, 0.5, 6), 0, at(0, 0.25, 0, 1, 1, 1, 0.3));
      const fork = new THREE.Vector3(0, 0.45, 0);
      for (const [x, z] of [[0.18, 0.04], [-0.16, -0.05], [0.04, 0.18], [-0.04, -0.18]] as const) rodIn(b, 0, fork, new THREE.Vector3(x, 0.62, z), 0.03);
      for (const [x, y, z, s] of [[0, 0.75, 0, 0.17], [0.2, 0.66, 0.05, 0.13], [-0.18, 0.68, -0.06, 0.14], [0.05, 0.62, 0.2, 0.12], [-0.05, 0.64, -0.2, 0.12], [0, 0.86, 0, 0.09]] as const) {
        b.mesh(new THREE.OctahedronGeometry(s, 0), 1, at(x, y, z, 0.85, 1.65, 0.85, x * 3, -x * 2, z * 2));
      }
      break;
    }
    case "meteorite":
      // a crater of dark rock (0) holding a fallen stone that still glows (1), with a few fragments
      b.mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.06, 10), 0, at(0, 0.03, 0));
      b.mesh(new THREE.TorusGeometry(0.375, 0.094, 5, 10), 0, at(0, 0.06, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      b.mesh(new THREE.DodecahedronGeometry(0.26, 0), 1, at(0, 0.28, 0, 1.03, 1.15, 0.91, 0.4, 0.52));
      for (const [x, z, s] of [[0.32, 0.12, 0.06], [-0.28, 0.2, 0.05], [0.1, -0.33, 0.05], [-0.22, -0.24, 0.04]] as const) b.mesh(new THREE.IcosahedronGeometry(s, 0), 0, at(x, 0.09, z));
      break;
    case "typewriter":
      // a vintage typewriter: a dark body and roller (0), rows of ivory keys (1) and a sheet of paper (2)
      b.box(-0.36, 0, -0.3, 0.36, 0.08, 0.3, one);
      b.box(-0.36, 0.08, -0.3, 0.36, 0.32, -0.08, one);
      for (let r = 0; r < 4; r++) {
        const y = 0.09 + r * 0.05;
        const z = 0.22 - r * 0.09;
        b.box(-0.34, 0.08, z - 0.045, 0.34, y + 0.02, z + 0.045, one);
        for (let k = 0; k < 8; k++) b.mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.02, 6), 1, at(-0.28 + k * 0.08 + (r % 2) * 0.02, y + 0.03, z));
      }
      b.mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.78, 12), 0, at(0, 0.36, -0.2, 1, 1, 1, 0, Math.PI / 2));
      for (const x of [-0.41, 0.41]) b.mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.04, 10), 0, at(x, 0.36, -0.2, 1, 1, 1, 0, Math.PI / 2));
      b.box(-0.2, 0.36, -0.215, 0.2, 0.72, -0.205, () => 2);
      for (let i = 0; i < 4; i++) b.box(-0.15, 0.49 + i * 0.05, -0.205, i ? 0.15 : 0.05, 0.503 + i * 0.05, -0.201, one);
      b.box(-0.16, 0.1, 0.26, 0.16, 0.135, 0.3, () => 1);
      b.box(-0.44, 0.38, -0.22, -0.4, 0.4, -0.1, one);
      break;
    case "quill": {
      // D172: a crystal quill (1) with a golden shaft (2) dipped in an inkwell on a round marble plinth (0) with a golden rim
      b.mesh(new THREE.CylinderGeometry(0.3, 0.33, 0.12, 14), 0, at(0, 0.06, 0));
      b.mesh(new THREE.TorusGeometry(0.3, 0.014, 4, 18), 2, at(0, 0.12, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      b.profile(0, 10, [[0.001, 0.12], [0.12, 0.12], [0.13, 0.2], [0.1, 0.27], [0.06, 0.29], [0.06, 0.32]]);
      b.mesh(new THREE.TorusGeometry(0.062, 0.012, 4, 10), 2, at(0, 0.32, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      const from = new THREE.Vector3(0, 0.22, 0);
      const to = new THREE.Vector3(0.2, 0.98, 0.06);
      rodIn(b, 2, from, to, 0.011);
      // the vane: a leaf-shaped blade along the upper part of the shaft, seen from both sides, a little curved
      const dir = to.clone().sub(from).normalize();
      const side = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0.3, 0, 1)).normalize();
      const bend = new THREE.Vector3().crossVectors(side, dir).normalize();
      const point = (u: number, s: number) => {
        const w = 0.095 * Math.pow(Math.sin((Math.PI * (u - 0.3)) / 0.72), 0.75) * (s < 0 ? 0.8 : 1);
        return from.clone().lerp(to, u).addScaledVector(side, s * w).addScaledVector(bend, 0.03 * Math.sin(Math.PI * (u - 0.3) / 0.72) * Math.abs(s));
      };
      const steps = 8;
      for (let i = 0; i < steps; i++) {
        const [u0, u1] = [0.3 + (0.7 * i) / steps, 0.3 + (0.7 * (i + 1)) / steps];
        for (const s of [-1, 1]) {
          const [a, c, d, e] = [from.clone().lerp(to, u0), from.clone().lerp(to, u1), point(u1, s), point(u0, s)];
          b.tri(1, a, c, d);
          b.tri(1, a, d, e);
          b.tri(1, a, d, c);
          b.tri(1, a, e, d);
        }
      }
      break;
    }
    case "alphabetTree": {
      // D172: a tree (bark 0, leaves 1) whose fruit are ivory keycaps (2), one for each of a few letters
      b.mesh(new THREE.CylinderGeometry(0.065, 0.1, 0.5, 7), 0, at(0, 0.25, 0, 1, 1, 1, 0.3));
      rodIn(b, 0, new THREE.Vector3(0, 0.38, 0), new THREE.Vector3(-0.17, 0.56, 0.07), 0.035);
      rodIn(b, 0, new THREE.Vector3(0, 0.42, 0), new THREE.Vector3(0.16, 0.6, -0.05), 0.032);
      const crowns = [[0, 0.7, 0, 0.3], [-0.2, 0.6, 0.08, 0.19], [0.19, 0.63, -0.06, 0.19], [0.02, 0.86, -0.04, 0.17]] as const;
      for (const [x, y, z, r] of crowns) b.mesh(new THREE.IcosahedronGeometry(r, 0), 1, at(x, y, z, 1, 0.9, 1, x * 7));
      // keycaps hanging on the crown, their tops turned outwards
      const caps = [[0.55, 0.3], [1.9, 0.1], [3.1, 0.45], [4.3, -0.05], [5.4, 0.35], [0.9, -0.35], [2.6, -0.3], [4.9, -0.4]] as const;
      for (const [turn, lift] of caps) {
        const n = new THREE.Vector3(Math.cos(turn) * Math.cos(lift), Math.sin(lift), Math.sin(turn) * Math.cos(lift));
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
        const c = new THREE.Vector3(0, 0.7, 0).addScaledVector(n, 0.29);
        b.mesh(new THREE.BoxGeometry(0.085, 0.04, 0.085), 2, new THREE.Matrix4().compose(c, q, new THREE.Vector3(1, 1, 1)));
        b.mesh(new THREE.BoxGeometry(0.065, 0.025, 0.065), 2, new THREE.Matrix4().compose(c.clone().addScaledVector(n, 0.03), q, new THREE.Vector3(1, 1, 1)));
      }
      break;
    }
    default:
      return false;
  }
  return true;
}
