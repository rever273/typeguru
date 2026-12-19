import * as THREE from "three";
import { type Builder, one, at, rodIn, cloth } from "./builder";

/** shapes of the street, the harbour and winter (D161); false when `shape` is not one of them */
export function streetShape(b: Builder, shape: string): boolean {
  switch (shape) {
    case "bin":
      // a bin (0) with a domed lid and two hoops (1)
      b.mesh(new THREE.CylinderGeometry(0.2, 0.17, 0.56, 12), 0, at(0, 0.28, 0));
      b.mesh(new THREE.CylinderGeometry(0.208, 0.225, 0.05, 12), 1, at(0, 0.585, 0));
      b.profile(1, 10, [[0.19, 0.61], [0.15, 0.68], [0.135, 0.68], [0.12, 0.62]]);
      b.mesh(new THREE.CylinderGeometry(0.19, 0.185, 0.03, 10, 1, true), 1, at(0, 0.14, 0));
      b.mesh(new THREE.CylinderGeometry(0.205, 0.2, 0.03, 10, 1, true), 1, at(0, 0.42, 0));
      break;
    case "mailbox":
      // a round-topped box (0) on a post (1) with its flag up (2)
      b.box(-0.04, 0, -0.04, 0.04, 0.55, 0.04, () => 1);
      b.box(-0.13, 0.55, -0.22, 0.13, 0.72, 0.22, one);
      b.mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.44, 12, 1, false, Math.PI / 2, Math.PI), 0, at(0, 0.72, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      b.box(0.13, 0.62, 0, 0.15, 0.84, 0.035, () => 2);
      b.box(0.13, 0.76, 0.035, 0.15, 0.84, 0.14, () => 2);
      b.box(-0.09, 0.68, 0.22, 0.09, 0.715, 0.235, () => 1);
      b.box(-0.045, 0.6, 0.22, 0.045, 0.65, 0.233, () => 2);
      break;
    case "trafficLight":
      // a pole and a housing (0) with red, amber and green lights (1, 2, 3) under their visors
      b.box(-0.12, 0, -0.12, 0.12, 0.05, 0.12, one, 0.046);
      b.mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.5, 8), 0, at(0, 0.3, 0));
      b.box(-0.1, 0.52, -0.08, 0.1, 0.98, 0.08, one);
      for (const [y, slot] of [[0.89, 1], [0.75, 2], [0.61, 3]] as const) {
        b.mesh(new THREE.CylinderGeometry(0.055, 0.062, 0.04, 10), slot, at(0, y, 0.09, 1, 1, 1, 0, 0, Math.PI / 2));
        b.box(-0.07, y + 0.055, 0.08, 0.07, y + 0.07, 0.18, one);
      }
      break;
    case "roadSign":
      // a round sign (0) with a white bar (2) on a pole (1)
      b.mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 8), 1, at(0, 0.45, 0));
      b.mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.03, 16), 0, at(0, 0.72, 0.035, 1, 1, 1, 0, 0, Math.PI / 2));
      b.box(-0.13, 0.69, 0.05, 0.13, 0.75, 0.056, () => 2);
      b.mesh(new THREE.CylinderGeometry(0.052, 0.09, 0.1, 8), 1, at(0, 0.05, 0));
      break;
    case "nameBoard":
      // D196: a free-standing name board: a wide board (0) with a frame and a little roof on two posts (1); its text is drawn on both faces
      // by signLabels.ts (the board's faces are at z = ±0.04, its writing area x -0.43..0.43, y 0.37..0.71)
      for (const x of [-0.42, 0.42]) b.box(x - 0.035, 0, -0.035, x + 0.035, 0.8, 0.035, () => 1);
      b.box(-0.46, 0.34, -0.04, 0.46, 0.74, 0.04, one);
      b.box(-0.47, 0.32, -0.045, 0.47, 0.35, 0.045, () => 1);
      b.box(-0.47, 0.73, -0.045, 0.47, 0.76, 0.045, () => 1);
      b.mesh(new THREE.BoxGeometry(1.02, 0.03, 0.15), 1, at(0, 0.79, 0));
      break;
    case "busStop":
      // a shelter: a roof and posts (0), glass at the back and the side (1), a bench (2)
      b.mesh(new THREE.BoxGeometry(1, 0.065, 0.8), 0, at(0, 0.94, -0.1, 1, 1, 1, 0, 0, -0.08));
      for (const x of [-0.46, 0.46]) b.box(x - 0.03, 0, -0.47, x + 0.03, 0.9, -0.41, one);
      b.box(-0.43, 0.12, -0.46, 0.43, 0.88, -0.43, () => 1);
      b.box(-0.47, 0.12, -0.41, -0.44, 0.88, 0.1, () => 1);
      b.box(-0.4, 0.3, -0.4, 0.4, 0.35, -0.18, () => 2);
      b.box(-0.4, 0.4, -0.41, 0.4, 0.52, -0.37, () => 2);
      for (const x of [-0.34, 0.34]) b.box(x - 0.02, 0, -0.32, x + 0.02, 0.3, -0.28, () => 2);
      break;
    case "hydrant":
      // a red hydrant (0) with a white cap (1) and outlets on three sides
      b.mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.06, 12), 0, at(0, 0.03, 0));
      b.mesh(new THREE.CylinderGeometry(0.12, 0.13, 0.42, 12), 0, at(0, 0.27, 0));
      b.mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.04, 12), 0, at(0, 0.48, 0));
      b.mesh(new THREE.SphereGeometry(0.12, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2), 1, at(0, 0.5, 0));
      b.mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.06, 6), 1, at(0, 0.64, 0));
      for (const s of [-1, 1]) b.mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.1, 8), 0, at(s * 0.15, 0.33, 0, 1, 1, 1, 0, Math.PI / 2));
      for (const s of [-1, 1]) b.mesh(new THREE.CylinderGeometry(0.063, 0.063, 0.04, 6), 1, at(s * 0.21, 0.33, 0, 1, 1, 1, 0, Math.PI / 2));
      b.mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.08, 8), 1, at(0, 0.3, 0.15, 1, 1, 1, 0, 0, Math.PI / 2));
      break;
    case "cart": {
      // a food cart: a body (0) on two wheels with a handle (1) under a striped canopy (2)
      b.box(-0.4, 0.22, -0.22, 0.4, 0.58, 0.22, one);
      b.box(-0.43, 0.58, -0.25, 0.43, 0.61, 0.25, () => 1);
      for (const z of [-0.245, 0.245]) b.mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.04, 10), 1, at(-0.12, 0.13, z, 1, 1, 1, 0, 0, Math.PI / 2));
      for (const z of [-0.16, 0.13]) b.box(0.4, 0.46, z, 0.49, 0.49, z + 0.03, () => 1);
      b.box(0.46, 0.46, -0.16, 0.49, 0.49, 0.16, () => 1);
      b.box(0.33, 0, -0.03, 0.37, 0.22, 0.03, () => 1);
      for (const x of [-0.38, 0.38]) for (const z of [-0.2, 0.2]) b.box(x - 0.015, 0.61, z - 0.015, x + 0.015, 0.918, z + 0.015, () => 1);
      cloth(b, 2, 0.92, [[-0.28, 0.88], [0, 1.01], [0.28, 0.88]], 0.065);
      for (const x of [-0.22, 0, 0.22]) b.box(x - 0.085, 0.61, -0.13, x + 0.085, 0.69, 0.13, one, 0.018);
      break;
    }
    case "bicycle": {
      // two tyres, a saddle and a handlebar (0) on a coloured frame (1), along x
      const rod = (slot: number, from: THREE.Vector3, to: THREE.Vector3, r = 0.016) => {
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
        b.mesh(new THREE.CylinderGeometry(r, r, from.distanceTo(to), 5), slot, new THREE.Matrix4().compose(from.clone().add(to).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
      };
      const v = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);
      const [rear, front, crank, seat, head] = [v(-0.27, 0.2), v(0.27, 0.2), v(-0.03, 0.2), v(-0.1, 0.48), v(0.2, 0.48)];
      for (const wheel of [rear, front]) {
        // each wheel is a piece of its own, so it can roll when clicked
        b.part(wheel === rear ? "wheelBack" : "wheelFront");
        b.mesh(new THREE.TorusGeometry(0.17, 0.024, 4, 16), 0, at(wheel.x, 0.2, 0));
        for (const angle of [0, Math.PI / 3, -Math.PI / 3]) b.mesh(new THREE.BoxGeometry(0.33, 0.009, 0.009), 0, at(wheel.x, wheel.y, 0, 1, 1, 1, 0, angle));
      }
      b.part("base");
      rod(1, rear, crank);
      rod(1, rear, seat);
      rod(1, crank, seat);
      rod(1, crank, head);
      rod(1, seat, head);
      rod(1, head, front);
      rod(1, head, v(0.2, 0.57));
      rod(0, v(0.2, 0.57, -0.13), v(0.2, 0.57, 0.13), 0.018);
      b.box(-0.17, 0.5, -0.045, -0.03, 0.53, 0.045, one);
      break;
    }
    case "car":
    case "taxi":
    case "van": {
      // D164: a car along x, its front towards +x: a body (0), glass (1), tyres and bumpers (2), lights (3); a taxi sign or a van stripe (4)
      const van = shape === "van";
      b.box(-0.47, 0.1, -0.24, 0.47, 0.33, 0.24, one);
      const roof = van ? 0.6 : 0.51;
      const rear = van ? 0.1 : -0.29;
      const front = van ? 0.46 : 0.27;
      const roofRear = van ? rear : -0.19;
      const roofFront = van ? 0.39 : 0.12;
      // Slope both windscreens while keeping the belt line level.
      const cabin = new THREE.BoxGeometry();
      const pos = cabin.getAttribute("position");
      for (let i = 0; i < pos.count; i++) {
        const top = pos.getY(i) > 0;
        const right = pos.getX(i) > 0;
        const x = top ? (right ? roofFront : roofRear) : (right ? front : rear);
        pos.setXYZ(i, x, top ? roof : 0.33, pos.getZ(i) * 0.43);
      }
      b.mesh(cabin, 1, new THREE.Matrix4());
      const halfWidth = van ? 0.245 : 0.23;
      b.box(van ? -0.475 : roofRear - 0.02, roof - 0.004, -halfWidth, roofFront + 0.02, roof + 0.04, halfWidth, one);
      if (van) {
        b.box(-0.469, 0.32, -0.239, rear, roof, 0.239, one);
        b.box(-0.45, 0.36, -0.245, 0.08, 0.43, 0.245, () => 4);
      } else {
        for (const z of [-0.22, 0.21]) b.box(-0.065, 0.33, z, -0.035, roof, z + 0.01, one);
        if (shape === "taxi") b.box(-0.1, 0.55, -0.09, 0.04, 0.64, 0.09, () => 4);
      }
      for (const x of [-0.49, 0.47]) b.box(x, 0.1, -0.22, x + 0.02, 0.17, 0.22, () => 2);
      b.box(0.47, 0.19, -0.1, 0.48, 0.25, 0.1, () => 2);
      for (const z of [-0.21, 0.12]) b.box(0.47, 0.22, z, 0.485, 0.29, z + 0.09, () => 3);
      for (const x of [-0.3, 0.3]) for (const side of [-1, 1]) {
        b.mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.07, 12), 2, at(x, 0.115, side * 0.235, 1, 1, 1, 0, 0, Math.PI / 2));
        b.mesh(new THREE.CircleGeometry(0.058, 8), 0, at(x, 0.115, side * 0.271, 1, 1, 1, side < 0 ? Math.PI : 0));
      }
      break;
    }
    case "boat":
    case "sailboat": {
      // a hull (0) floating on the water (0.85) at sea level, its bow towards -z, a darker inside with seats (1); a sailboat adds a mast
      // and a boom (1) and two sails (2)
      const big = shape === "sailboat";
      const hull = (k: number) => {
        const s = new THREE.Shape();
        const pts = [[-0.2, -0.42], [0.2, -0.42], [0.26, -0.1], [0.2, 0.2], [0, 0.46], [-0.2, 0.2], [-0.26, -0.1]] as const;
        s.moveTo(pts[0][0] * k, pts[0][1] * (big ? 1.05 : 1));
        for (const [x, y] of pts.slice(1)) s.lineTo(x * k, y * (big ? 1.05 : 1));
        s.closePath();
        return s;
      };
      const y0 = 0.76;
      const top = big ? 0.99 : 0.96;
      const body = new THREE.ExtrudeGeometry(hull(big ? 1.1 : 1), { depth: top - y0, bevelEnabled: false });
      const pos = body.getAttribute("position");
      for (let i = 0; i < pos.count; i++) {
        if (pos.getZ(i) === 0) pos.setXY(i, pos.getX(i) * 0.65, pos.getY(i) * 0.8);
      }
      b.mesh(body, 0, at(0, y0, 0, 1, 1, 1, 0, 0, -Math.PI / 2));
      b.mesh(new THREE.ShapeGeometry(hull(big ? 0.9 : 0.82)), 1, at(0, top + 0.005, 0, 0.98, 0.88, 1, 0, 0, -Math.PI / 2));
      if (!big) {
        for (const z of [-0.12, 0.14]) b.box(-0.22, top, z - 0.04, 0.22, top + 0.025, z + 0.04, () => 1);
        for (const s of [-1, 1]) {
          const angle = s * 0.36;
          b.mesh(new THREE.BoxGeometry(0.023, 0.024, 0.62), 1, at(s * 0.18, top + 0.04, 0.02, 1, 1, 1, angle));
          b.mesh(new THREE.BoxGeometry(0.079, 0.023, 0.19), 1, at(s * 0.306, top + 0.04, 0.35, 1, 1, 1, angle));
        }
      } else {
        const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
        b.mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.95, 6), 1, at(0, top + 0.47, -0.08));
        b.mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.46, 5), 1, at(0, top + 0.09, 0.15, 1, 1, 1, 0, 0, Math.PI / 2));
        const sail = (p: THREE.Vector3, q: THREE.Vector3, r: THREE.Vector3) => {
          const belly = p.clone().add(q).add(r).multiplyScalar(1 / 3);
          belly.x = 0.105;
          for (const [a, c] of [[p, q], [q, r], [r, p]] as const) {
            b.tri(2, a, c, belly);
            b.tri(2, c, a, belly);
          }
        };
        sail(v(0, top + 0.12, -0.06), v(0, top + 0.88, -0.06), v(0, top + 0.09, 0.39));
        sail(v(0, top + 0.8, -0.1), v(0, top + 0.12, -0.1), v(0, top + 0.035, -0.44));
      }
      break;
    }
    case "buoy":
      // a red float (0) on the water with a white band (1) and a light on top (2)
      b.profile(0, 10, [[0.18, 0.73], [0.26, 0.87], [0.26, 0.92], [0.17, 0.92]]);
      b.mesh(new THREE.CylinderGeometry(0.12, 0.17, 0.22, 10), 1, at(0, 1.03, 0));
      b.mesh(new THREE.CylinderGeometry(0.06, 0.12, 0.16, 10), 0, at(0, 1.22, 0));
      b.mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.11, 8), 2, at(0, 1.35, 0));
      b.mesh(new THREE.ConeGeometry(0.105, 0.07, 8), 0, at(0, 1.44, 0));
      break;
    case "anchor":
      // an iron anchor (0) standing on its arms: a shank, a stock, a ring and two flukes
      b.mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.74, 8), 0, at(0, 0.45, 0));
      b.box(-0.2, 0.72, -0.03, 0.2, 0.77, 0.03, one);
      b.mesh(new THREE.TorusGeometry(0.07, 0.022, 5, 12), 0, at(0, 0.89, 0));
      b.mesh(new THREE.TorusGeometry(0.24, 0.035, 5, 14, Math.PI), 0, at(0, 0.3, 0, 1, 1, 1, 0, Math.PI));
      for (const s of [-1, 1]) b.mesh(new THREE.ConeGeometry(0.09, 0.17, 4), 0, at(s * 0.24, 0.35, 0, 1, 1, 0.6, 0, s * 0.34));
      break;
    case "barrel": {
      // a bulging wooden barrel (0) with three iron hoops (1)
      const profile = [[0.001, 0], [0.2, 0], [0.24, 0.16], [0.255, 0.3], [0.24, 0.46], [0.2, 0.62], [0.001, 0.62]].map(([r, y]) => new THREE.Vector2(r, y));
      b.mesh(new THREE.LatheGeometry(profile, 12), 0, at(0, 0, 0));
      for (const [y, r] of [[0.08, 0.225], [0.31, 0.262], [0.54, 0.225]] as const) b.mesh(new THREE.CylinderGeometry(r, r, 0.04, 12, 1, true), 1, at(0, y, 0));
      b.mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.018, 6), 1, at(0.1, 0.625, 0));
      break;
    }
    case "snowman": {
      // three snowballs (0), a carrot nose (1), coal eyes and buttons and a hat (2), facing +z
      b.mesh(new THREE.IcosahedronGeometry(0.26, 1), 0, at(0, 0.24, 0));
      b.mesh(new THREE.IcosahedronGeometry(0.19, 1), 0, at(0, 0.58, 0));
      b.mesh(new THREE.IcosahedronGeometry(0.13, 1), 0, at(0, 0.83, 0));
      b.mesh(new THREE.ConeGeometry(0.028, 0.13, 6), 1, at(0, 0.83, 0.18, 1, 1, 1, 0, 0, Math.PI / 2));
      for (const x of [-0.045, 0.045]) b.mesh(new THREE.IcosahedronGeometry(0.02, 0), 2, at(x, 0.86, 0.115));
      for (const y of [0.52, 0.62]) b.mesh(new THREE.IcosahedronGeometry(0.024, 0), 2, at(0, y, 0.18));
      b.mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.02, 12), 2, at(0, 0.95, 0));
      b.mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.12, 12), 2, at(0, 1.02, 0));
      b.mesh(new THREE.CylinderGeometry(0.145, 0.17, 0.056, 10), 1, at(0, 0.719, 0));
      b.box(-0.115, 0.55, 0.15, -0.053, 0.74, 0.195, () => 1);
      for (const side of [-1, 1]) rodIn(b, 2, new THREE.Vector3(side * 0.12, 0.56, 0), new THREE.Vector3(side * 0.36, 0.73, 0), 0.016);
      break;
    }
    case "xmasTree": {
      // a decorated fir: three tiers (0) on a trunk (1), red baubles (2) and a star (3)
      b.box(-0.06, 0, -0.06, 0.06, 0.14, 0.06, () => 1);
      const tiers = [[0.42, 0.36, 0.3], [0.33, 0.32, 0.5], [0.22, 0.28, 0.69]] as const;
      tiers.forEach(([r, h, y], i) => {
        b.mesh(new THREE.ConeGeometry(r, h, 10), 0, at(0, y, 0, 1, 1, 1, i * 0.34));
        for (let k = 0; k < 5; k++) {
          const a = (k * Math.PI * 2) / 5 + i * 0.6;
          const rr = r * 0.82;
          b.mesh(new THREE.OctahedronGeometry(0.044, 0), 2, at(Math.cos(a) * rr, y - h / 2 + 0.05, Math.sin(a) * rr));
        }
      });
      for (const a of [0, Math.PI / 4]) b.mesh(new THREE.OctahedronGeometry(0.086), 3, at(0, 0.89, 0, 1, 1.25, 0.42, 0, a));
      break;
    }
    case "gift":
      // a wrapped box (0) with a ribbon both ways and a bow (1)
      b.box(-0.3, 0, -0.3, 0.3, 0.45, 0.3, one);
      b.box(-0.316, 0.39, -0.316, 0.316, 0.464, 0.316, one, 0.008);
      b.box(-0.317, 0, -0.06, 0.317, 0.467, 0.06, () => 1);
      b.box(-0.06, 0, -0.317, 0.06, 0.47, 0.317, () => 1);
      for (const s of [-1, 1]) b.mesh(new THREE.TorusGeometry(0.07, 0.02, 4, 9), 1, at(s * 0.065, 0.51, 0, 1.3, 0.68, 1, 0, s * 0.48));
      break;
    case "drift":
      // a low heap of snow (0)
      b.mesh(new THREE.IcosahedronGeometry(0.4, 1), 0, at(-0.08, 0.1, 0.04, 1.04, 0.43, 1.0, 0, 0.09));
      b.mesh(new THREE.IcosahedronGeometry(0.28, 1), 0, at(0.2, 0.08, -0.14, 1.04, 0.62, 1.1, 0.5));
      break;
    case "iceSculpture": {
      // an ice swan (0) on a block of snow (1), its neck curving forward (-z)
      const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
      b.box(-0.3, 0, -0.3, 0.3, 0.12, 0.3, () => 1, 0.048);
      b.mesh(new THREE.IcosahedronGeometry(0.2, 1), 0, at(0, 0.3, 0.04, 1, 0.75, 1.35));
      for (const s of [-1, 1]) b.mesh(new THREE.IcosahedronGeometry(0.16, 1), 0, at(s * 0.12, 0.36, 0.08, 0.44, 0.88, 1.12, 0, -s * 0.4, -0.4));
      b.mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([v(0, 0.34, -0.14), v(0, 0.56, -0.12), v(0, 0.72, -0.18), v(0, 0.71, -0.27)]), 10, 0.035, 6), 0, at(0, 0, 0));
      b.mesh(new THREE.IcosahedronGeometry(0.064, 0), 0, at(0, 0.71, -0.28));
      b.mesh(new THREE.ConeGeometry(0.02, 0.08, 5), 0, at(0, 0.7, -0.35, 1, 1, 1, 0, 0, -Math.PI / 2));
      b.mesh(new THREE.ConeGeometry(0.07, 0.16, 5), 0, at(0, 0.42, 0.3, 1, 1, 1, 0, 0, 1));
      break;
    }
    case "sled":
      // a sled along x: seat slats (0) on struts and runners that curl up at the front (1)
      for (const z of [-0.2, 0.2]) {
        b.box(-0.42, 0, z - 0.02, 0.3, 0.035, z + 0.02, () => 1);
        b.mesh(new THREE.BoxGeometry(0.16, 0.035, 0.04), 1, at(0.36, 0.06, z, 1, 1, 1, 0, 0.8));
        for (const x of [-0.3, 0.15]) b.box(x - 0.02, 0.035, z - 0.02, x + 0.02, 0.18, z + 0.02, () => 1);
      }
      for (let k = 0; k < 4; k++) b.box(-0.4 + k * 0.18, 0.18, -0.26, -0.4 + k * 0.18 + 0.15, 0.22, 0.26, one);
      b.box(-0.38, 0.22, -0.24, -0.34, 0.32, 0.24, one);
      b.box(-0.38, 0.32, -0.24, -0.34, 0.39, 0.24, one);
      break;
    default:
      return false;
  }
  return true;
}
