import * as THREE from "three";
import { type Builder, one, at, rodIn } from "./builder";

/** shapes of D191: rare pieces paid with album letters (their front faces +z); false when `shape` is not one of them */
export function rareShape(b: Builder, shape: string): boolean {
  switch (shape) {
    case "manhole": {
      // a cast-iron cover (0) with raised rings and bars, set in a square of asphalt (1)
      b.box(-0.48, 0, -0.48, 0.48, 0.03, 0.48, () => 1);
      b.mesh(new THREE.CylinderGeometry(0.4, 0.42, 0.05, 28), 0, at(0, 0.045, 0));
      for (const r of [0.33, 0.2]) b.mesh(new THREE.TorusGeometry(r, 0.016, 4, 28), 0, at(0, 0.072, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      for (let k = 0; k < 4; k++) b.mesh(new THREE.BoxGeometry(0.62, 0.022, 0.03), 0, at(0, 0.077, 0, 1, 1, 1, (k * Math.PI) / 4));
      b.mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 12), 0, at(0, 0.085, 0));
      break;
    }
    case "duck": {
      // a giant rubber duck (0) with an orange beak (1) and dark eyes (2)
      b.mesh(new THREE.SphereGeometry(1, 18, 12), 0, at(0, 0.25, -0.04, 0.31, 0.24, 0.37));
      b.mesh(new THREE.ConeGeometry(0.11, 0.2, 10), 0, at(0, 0.4, -0.37, 1, 1, 1, 0, 0, -0.8));
      for (const s of [-1, 1]) b.mesh(new THREE.SphereGeometry(1, 12, 8), 0, at(s * 0.28, 0.3, -0.06, 0.06, 0.13, 0.21, 0, s * 0.2));
      b.mesh(new THREE.SphereGeometry(0.175, 16, 12), 0, at(0, 0.6, 0.14));
      b.mesh(new THREE.SphereGeometry(1, 12, 8), 1, at(0, 0.56, 0.32, 0.11, 0.045, 0.1));
      for (const s of [-1, 1]) b.mesh(new THREE.SphereGeometry(0.026, 8, 6), 2, at(s * 0.085, 0.67, 0.28));
      break;
    }
    case "scooter": {
      // a kick scooter: a blue deck and stem (0), black wheels (1), red grips (2)
      b.box(-0.07, 0.07, -0.36, 0.07, 0.11, 0.26, one, 0.01);
      for (const z of [-0.36, 0.33]) {
        b.part(z < 0 ? "wheelBack" : "wheelFront");
        b.mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.05, 14), 1, at(0, 0.075, z, 1, 1, 1, 0, Math.PI / 2));
      }
      b.part("base");
      b.box(-0.02, 0.06, -0.44, 0.02, 0.15, -0.3, one);
      rodIn(b, 0, new THREE.Vector3(0, 0.08, 0.33), new THREE.Vector3(0, 0.88, 0.25), 0.025);
      rodIn(b, 0, new THREE.Vector3(-0.2, 0.88, 0.25), new THREE.Vector3(0.2, 0.88, 0.25), 0.02);
      for (const s of [-1, 1]) rodIn(b, 2, new THREE.Vector3(s * 0.2, 0.88, 0.25), new THREE.Vector3(s * 0.29, 0.88, 0.25), 0.03);
      break;
    }
    case "inkwell": {
      // a dark glass inkwell (0) with a golden collar on a golden tray (2), a white quill (1) dipped in it
      b.box(-0.3, 0, -0.3, 0.3, 0.04, 0.3, () => 2, 0.012);
      b.profile(0, 14, [[0.001, 0.04], [0.2, 0.04], [0.25, 0.1], [0.25, 0.27], [0.17, 0.36], [0.09, 0.4], [0.09, 0.46], [0.001, 0.46]]);
      b.mesh(new THREE.TorusGeometry(0.095, 0.018, 4, 14), 2, at(0, 0.44, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      const from = new THREE.Vector3(0.01, 0.38, 0), to = new THREE.Vector3(0.24, 0.98, -0.08);
      b.part("quill");
      rodIn(b, 1, from, to, 0.01);
      const dir = to.clone().sub(from).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      b.mesh(new THREE.SphereGeometry(1, 10, 6), 1, new THREE.Matrix4().compose(from.clone().addScaledVector(dir, 0.43), q, new THREE.Vector3(0.075, 0.24, 0.014)));
      break;
    }
    case "streetClock": {
      // a green iron street clock (0): a base, a post and a round head with ivory dials (1), dark hands and ticks (2), a golden finial (3)
      b.profile(0, 12, [[0.16, 0], [0.16, 0.06], [0.1, 0.1], [0.06, 0.13], [0.001, 0.13]]);
      b.mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.56, 10), 0, at(0, 0.4, 0));
      const hub = 0.77;
      b.mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.11, 22), 0, at(0, hub, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      for (const s of [1, -1]) {
        const z = s * 0.056;
        b.mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.004, 22), 1, at(0, hub, z, 1, 1, 1, 0, 0, Math.PI / 2));
        for (let k = 0; k < 12; k++) {
          const a = (k * Math.PI) / 6;
          b.mesh(new THREE.BoxGeometry(0.012, k % 3 ? 0.022 : 0.04, 0.004), 2, at(Math.sin(a) * 0.125, hub + Math.cos(a) * 0.125, z * 1.04, 1, 1, 1, 0, -a));
        }
        b.part("hour");
        b.mesh(new THREE.BoxGeometry(0.016, 0.08, 0.005), 2, at(Math.sin(1.4) * 0.04, hub + Math.cos(1.4) * 0.04, z * 1.08, 1, 1, 1, 0, -1.4));
        b.part("minute");
        b.mesh(new THREE.BoxGeometry(0.011, 0.11, 0.005), 2, at(0, hub + 0.055, z * 1.1));
        b.part("base");
      }
      b.mesh(new THREE.IcosahedronGeometry(0.035, 0), 3, at(0, 0.98, 0));
      break;
    }
    case "phoneBooth": {
      // a red telephone booth (0): glass panes (1) with glazing bars, lit signs under the roof (2), a dark telephone inside (3)
      b.box(-0.34, 0, -0.34, 0.34, 0.04, 0.34, one);
      for (const x of [-0.31, 0.31]) for (const z of [-0.31, 0.31]) b.box(x - 0.035, 0.04, z - 0.035, x + 0.035, 0.9, z + 0.035, one);
      b.box(-0.36, 0.9, -0.36, 0.36, 0.96, 0.36, one, 0.02);
      b.box(-0.3, 0.96, -0.3, 0.3, 1, 0.3, one, 0.05);
      for (const s of [-1, 1]) {
        b.box(-0.27, 0.8, s * 0.33 - 0.012, 0.27, 0.88, s * 0.33 + 0.012, () => 2);
        b.box(s * 0.33 - 0.012, 0.8, -0.27, s * 0.33 + 0.012, 0.88, 0.27, () => 2);
      }
      // the panes on four sides (the front one is the door) and their bars
      for (const s of [-1, 1]) {
        b.box(-0.28, 0.08, s * 0.31 - 0.008, 0.28, 0.78, s * 0.31 + 0.008, () => 1);
        b.box(s * 0.31 - 0.008, 0.08, -0.28, s * 0.31 + 0.008, 0.78, 0.28, () => 1);
        for (const y of [0.3, 0.55]) {
          b.box(-0.28, y - 0.012, s * 0.31 - 0.014, 0.28, y + 0.012, s * 0.31 + 0.014, one);
          b.box(s * 0.31 - 0.014, y - 0.012, -0.28, s * 0.31 + 0.014, y + 0.012, 0.28, one);
        }
        b.box(-0.012, 0.08, s * 0.31 - 0.014, 0.012, 0.78, s * 0.31 + 0.014, one);
        b.box(s * 0.31 - 0.014, 0.08, -0.012, s * 0.31 + 0.014, 0.78, 0.012, one);
      }
      b.box(-0.08, 0.04, -0.34, 0.08, 0.08, -0.3, one);
      b.part("phone");
      b.box(-0.07, 0.45, -0.3, 0.07, 0.6, -0.24, () => 3);
      break;
    }
    case "vending": {
      // a blue vending machine (0): a glass window (1) with rows of lit goods (2), a dark coin panel and tray (3)
      b.box(-0.36, 0, -0.27, 0.36, 0.96, 0.27, one, 0.015);
      // (the glass is opaque: the goods stand just in front of it, as if seen through)
      b.box(-0.3, 0.32, 0.27, 0.12, 0.9, 0.275, () => 1);
      for (let row = 0; row < 4; row++) {
        const y = 0.36 + row * 0.14;
        b.box(-0.3, y - 0.01, 0.275, 0.12, y, 0.3, () => 3);
        for (let col = 0; col < 4; col++) {
          const x = -0.25 + col * 0.1;
          b.box(x - 0.035, y, 0.275, x + 0.035, y + 0.09, 0.295, () => 2);
        }
      }
      b.box(0.16, 0.55, 0.27, 0.32, 0.88, 0.29, () => 3);
      for (let k = 0; k < 3; k++) b.box(0.19 + k * 0.045, 0.78, 0.29, 0.22 + k * 0.045, 0.81, 0.3, () => 2);
      b.box(-0.3, 0.08, 0.27, 0.12, 0.24, 0.29, () => 3);
      break;
    }
    case "hourglass": {
      // an hourglass: wooden plates and posts (0), a glass body (1), sand in the lower bulb (2)
      for (const y of [0.035, 0.935]) b.mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.07, 6), 0, at(0, y, 0));
      for (let k = 0; k < 3; k++) {
        const a = (k * 2 * Math.PI) / 3;
        rodIn(b, 0, new THREE.Vector3(Math.cos(a) * 0.23, 0.07, Math.sin(a) * 0.23), new THREE.Vector3(Math.cos(a) * 0.23, 0.9, Math.sin(a) * 0.23), 0.024);
      }
      b.profile(2, 16, [[0.001, 0.07], [0.17, 0.08], [0.21, 0.18], [0.2, 0.27], [0.001, 0.27]]);
      b.profile(1, 16, [[0.2, 0.27], [0.13, 0.4], [0.03, 0.48], [0.03, 0.52], [0.13, 0.6], [0.21, 0.74], [0.17, 0.86], [0.001, 0.87]]);
      b.profile(2, 12, [[0.001, 0.62], [0.12, 0.62], [0.001, 0.69]]);
      break;
    }
    case "gramophone": {
      // a gramophone: a wooden box (0), a black record (2) on the turntable, a golden arm and a big golden horn (1)
      b.box(-0.27, 0, -0.24, 0.27, 0.22, 0.24, one, 0.02);
      b.box(-0.24, 0.22, -0.21, 0.24, 0.24, 0.21, one);
      b.part("record");
      b.mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.015, 24), 2, at(-0.03, 0.25, 0.02));
      b.mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 10), 1, at(-0.03, 0.262, 0.02));
      b.part("base");
      b.mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.08, 10), 1, at(0.2, 0.28, -0.16));
      rodIn(b, 1, new THREE.Vector3(0.2, 0.32, -0.16), new THREE.Vector3(0.05, 0.3, 0.12), 0.012);
      // the crank on the side
      rodIn(b, 1, new THREE.Vector3(0.27, 0.12, 0), new THREE.Vector3(0.34, 0.12, 0), 0.012);
      rodIn(b, 1, new THREE.Vector3(0.34, 0.12, 0), new THREE.Vector3(0.34, 0.04, 0.05), 0.012);
      // the horn: a flared trumpet rising from the arm's post towards the front; drawn on both sides so its inside shows
      const horn = [new THREE.Vector2(0.025, 0), new THREE.Vector2(0.03, 0.15), new THREE.Vector2(0.05, 0.3), new THREE.Vector2(0.1, 0.42), new THREE.Vector2(0.2, 0.5), new THREE.Vector2(0.27, 0.53)];
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-0.25, 0.75, 0.6).normalize());
      const base = new THREE.Vector3(0.2, 0.32, -0.16);
      b.mesh(new THREE.LatheGeometry(horn, 18), 1, new THREE.Matrix4().compose(base, q, new THREE.Vector3(1, 1, 1)));
      b.mesh(new THREE.LatheGeometry(horn, 18), 1, new THREE.Matrix4().compose(base, q, new THREE.Vector3(-0.97, 1, 0.97)));
      break;
    }
    case "goldenKey": {
      // a large golden key (0) on a red velvet cushion (2) on a dark marble pedestal (1)
      b.box(-0.3, 0, -0.24, 0.3, 0.12, 0.24, () => 1, 0.03);
      b.box(-0.25, 0.12, -0.19, 0.25, 0.16, 0.19, () => 1);
      b.mesh(new THREE.SphereGeometry(1, 14, 8), 2, at(0, 0.2, 0, 0.42, 0.07, 0.3));
      const y = 0.29;
      b.part("key");
      b.mesh(new THREE.TorusGeometry(0.1, 0.032, 6, 18), 0, at(-0.24, y, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      b.mesh(new THREE.TorusGeometry(0.045, 0.014, 4, 12), 0, at(-0.24, y + 0.005, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      b.mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.46, 10), 0, at(0.08, y, 0, 1, 1, 1, 0, Math.PI / 2));
      for (const x of [-0.11, -0.08]) b.mesh(new THREE.TorusGeometry(0.036, 0.012, 4, 10), 0, at(x, y, 0, 1, 1, 1, Math.PI / 2));
      b.box(0.18, y - 0.022, 0.02, 0.24, y + 0.022, 0.14, () => 0);
      b.box(0.26, y - 0.022, 0.02, 0.3, y + 0.022, 0.11, () => 0);
      b.box(0.2, y - 0.022, 0.1, 0.27, y + 0.022, 0.14, () => 0);
      break;
    }
    case "magicLamp": {
      // a golden genie lamp (0) on a purple cushion (1), a wisp of magic (2) curling out of its spout
      b.box(-0.3, 0, -0.26, 0.3, 0.12, 0.26, () => 1, 0.04);
      for (const [x, z] of [[-0.28, -0.24], [0.28, -0.24], [-0.28, 0.24], [0.28, 0.24]] as const) b.mesh(new THREE.ConeGeometry(0.025, 0.08, 6), 0, at(x, 0.07, z, 1, 1, 1, 0, Math.PI));
      b.part("lamp");
      b.profile(0, 12, [[0.08, 0.12], [0.1, 0.15], [0.05, 0.18]]);
      b.mesh(new THREE.SphereGeometry(1, 16, 10), 0, at(0, 0.25, 0, 0.2, 0.1, 0.15));
      b.mesh(new THREE.ConeGeometry(0.045, 0.32, 10), 0, at(0.27, 0.3, 0, 1, 1, 1, 0, -1.15));
      b.mesh(new THREE.TorusGeometry(0.075, 0.018, 4, 12, Math.PI * 1.3), 0, at(-0.21, 0.27, 0, 1, 1, 1, 0, Math.PI * 0.35));
      b.profile(0, 12, [[0.001, 0.34], [0.09, 0.34], [0.06, 0.38], [0.02, 0.42], [0.001, 0.45]]);
      b.mesh(new THREE.IcosahedronGeometry(0.025, 0), 0, at(0, 0.46, 0));
      b.part("wisp");
      for (const [x, y, z, r] of [[0.43, 0.42, 0, 0.05], [0.46, 0.55, 0.04, 0.065], [0.38, 0.68, -0.02, 0.075], [0.3, 0.8, 0.05, 0.07], [0.36, 0.92, 0, 0.05]] as const)
        b.mesh(new THREE.IcosahedronGeometry(r, 1), 2, at(x, y, z));
      break;
    }
    case "piano": {
      // a black grand piano (0) with its lid propped open, white keys (1) and golden pedals and prop (2); it faces +z
      const outline = () => {
        const s = new THREE.Shape();
        s.moveTo(-0.42, -0.36);
        s.lineTo(0.42, -0.36);
        s.lineTo(0.42, -0.08);
        s.bezierCurveTo(0.42, 0.12, 0.08, 0.06, 0.02, 0.3);
        s.quadraticCurveTo(-0.04, 0.47, -0.24, 0.47);
        s.lineTo(-0.42, 0.47);
        s.closePath();
        return s;
      };
      // the shape is drawn in x and -z, then stood up: its depth becomes the height
      const body = new THREE.ExtrudeGeometry(outline(), { depth: 0.17, bevelEnabled: false, curveSegments: 10 });
      b.mesh(body, 0, at(0, 0.46, 0, 1, 1, 1, 0, 0, -Math.PI / 2));
      b.part("lid");
      const lid = new THREE.ExtrudeGeometry(outline(), { depth: 0.02, bevelEnabled: false, curveSegments: 10 });
      // hinged along the straight bass side (x = -0.42) and lifted on the curved side
      const hinge = new THREE.Matrix4().makeTranslation(-0.42, 0.63, 0).multiply(new THREE.Matrix4().makeRotationZ(0.42)).multiply(new THREE.Matrix4().makeTranslation(0.42, 0, 0));
      b.mesh(lid, 0, hinge.multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)));
      rodIn(b, 2, new THREE.Vector3(0.3, 0.63, 0.1), new THREE.Vector3(0.24, 0.9, 0.1), 0.01);
      b.part("base");
      for (const [x, z] of [[-0.36, 0.3], [0.36, 0.3], [-0.3, -0.38]] as const) b.mesh(new THREE.CylinderGeometry(0.035, 0.028, 0.46, 8), 0, at(x, 0.23, z));
      b.box(-0.08, 0, 0.18, 0.08, 0.04, 0.24, () => 0);
      for (const x of [-0.04, 0, 0.04]) b.box(x - 0.012, 0.04, 0.22, x + 0.012, 0.05, 0.27, () => 2);
      rodIn(b, 0, new THREE.Vector3(0, 0.04, 0.21), new THREE.Vector3(0, 0.46, 0.3), 0.015);
      // the keyboard in front: white keys and the black ones over them
      b.box(-0.4, 0.52, 0.36, 0.4, 0.58, 0.48, () => 0);
      b.box(-0.37, 0.58, 0.36, 0.37, 0.6, 0.47, () => 1);
      for (let k = 0; k < 14; k++) if (k % 7 !== 2 && k % 7 !== 6) b.box(-0.36 + k * 0.052, 0.6, 0.36, -0.336 + k * 0.052, 0.615, 0.42, () => 0);
      break;
    }
    case "carousel": {
      // a little carousel: a blue wooden platform (3), golden poles and finial (1), white horses (2), a striped canopy (0)
      b.mesh(new THREE.CylinderGeometry(0.46, 0.47, 0.08, 24), 3, at(0, 0.04, 0));
      b.mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.74, 10), 1, at(0, 0.45, 0));
      b.profile(0, 16, [[0.48, 0.76], [0.48, 0.8], [0.26, 0.9], [0.001, 0.98]]);
      for (let k = 0; k < 16; k++) {
        const a = (k * Math.PI) / 8;
        b.mesh(new THREE.SphereGeometry(0.03, 6, 4), 1, at(Math.cos(a) * 0.48, 0.75, Math.sin(a) * 0.48));
      }
      b.mesh(new THREE.IcosahedronGeometry(0.035, 0), 1, at(0, 0.99, 0));
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2 + Math.PI / 4;
        const [x, z] = [Math.cos(a) * 0.32, Math.sin(a) * 0.32];
        b.mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.7, 6), 1, at(x, 0.43, z));
        // a horse facing along the ride (the tangent (-sin a, cos a): a box turned by -a), raised on its pole; `along` is along the ride
        const y = 0.3 + (k % 2) * 0.08;
        b.part(`horse${k}`);
        const m = (up: number, along: number, w: number, h: number, d: number) =>
          b.mesh(new THREE.BoxGeometry(w, h, d), 2, at(x - Math.sin(a) * along, y + up, z + Math.cos(a) * along, 1, 1, 1, -a));
        m(0, 0, 0.07, 0.09, 0.2);
        m(0.08, 0.1, 0.06, 0.12, 0.06);
        m(0.13, 0.14, 0.05, 0.05, 0.08);
        for (const s of [-0.07, 0.07]) m(-0.08, s, 0.05, 0.1, 0.03);
        b.part("base");
      }
      break;
    }
    case "armillary": {
      // an armillary sphere: golden rings (1) about a small globe, on a bronze stand (0) and a marble foot (2)
      b.profile(2, 14, [[0.22, 0], [0.22, 0.06], [0.15, 0.1], [0.1, 0.14], [0.001, 0.14]]);
      b.mesh(new THREE.CylinderGeometry(0.03, 0.045, 0.2, 10), 0, at(0, 0.24, 0));
      const c = new THREE.Vector3(0, 0.62, 0);
      // the meridian holding it, the axis tilted, the equator and the ecliptic about it
      b.mesh(new THREE.TorusGeometry(0.33, 0.016, 4, 32), 0, at(c.x, c.y, c.z));
      b.part("sphere");
      const tilt = new THREE.Euler(0, 0, 0.41);
      const rot = (ry: number, rx: number) => new THREE.Matrix4().makeTranslation(c.x, c.y, c.z).multiply(new THREE.Matrix4().makeRotationFromEuler(tilt)).multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, 0)));
      b.mesh(new THREE.TorusGeometry(0.29, 0.014, 4, 32), 1, rot(0, Math.PI / 2));
      b.mesh(new THREE.TorusGeometry(0.29, 0.014, 4, 32), 1, rot(0, Math.PI / 2 + 0.41));
      b.mesh(new THREE.TorusGeometry(0.29, 0.012, 4, 32), 1, rot(0, 0));
      b.mesh(new THREE.TorusGeometry(0.29, 0.012, 4, 32), 1, rot(Math.PI / 2, 0));
      // the two tropics, smaller rings either side of the equator along the axis
      for (const d of [0.21, -0.21]) b.mesh(new THREE.TorusGeometry(0.2, 0.01, 4, 24), 1, rot(0, Math.PI / 2).multiply(new THREE.Matrix4().makeTranslation(0, 0, d)));
      b.mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.72, 6), 1, rot(0, 0));
      b.mesh(new THREE.SphereGeometry(0.07, 14, 10), 1, at(c.x, c.y, c.z));
      break;
    }
    case "crown": {
      // a royal crown (0) set with red gems (1), on a blue velvet cushion (2) with golden tassels
      b.box(-0.32, 0, -0.32, 0.32, 0.16, 0.32, () => 2, 0.05);
      for (const x of [-0.31, 0.31]) for (const z of [-0.31, 0.31]) b.mesh(new THREE.ConeGeometry(0.03, 0.1, 6), 0, at(x, 0.08, z, 1, 1, 1, 0, Math.PI));
      b.part("crown");
      b.profile(0, 24, [[0.2, 0.16], [0.21, 0.2], [0.2, 0.32], [0.215, 0.34]]);
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        const [x, z] = [Math.cos(a) * 0.2, Math.sin(a) * 0.2];
        b.mesh(new THREE.ConeGeometry(0.045, 0.16, 4), 0, at(x * 1.02, 0.41, z * 1.02, 1, 1, 1, -a));
        b.mesh(new THREE.SphereGeometry(0.025, 8, 6), 0, at(x * 1.02, 0.5, z * 1.02));
        b.mesh(new THREE.OctahedronGeometry(0.03, 0), 1, at(Math.cos(a + Math.PI / 8) * 0.215, 0.255, Math.sin(a + Math.PI / 8) * 0.215));
      }
      // two arches over the top, the orb and its cross
      for (const ry of [0, Math.PI / 2]) b.mesh(new THREE.TorusGeometry(0.19, 0.018, 4, 16, Math.PI), 0, at(0, 0.33, 0, 1, 0.9, 1, ry));
      b.mesh(new THREE.SphereGeometry(0.045, 10, 8), 0, at(0, 0.55, 0));
      b.box(-0.012, 0.58, -0.012, 0.012, 0.68, 0.012, () => 0);
      b.box(-0.04, 0.625, -0.012, 0.04, 0.65, 0.012, () => 0);
      b.mesh(new THREE.OctahedronGeometry(0.04, 0), 1, at(0, 0.27, 0.215));
      break;
    }
    case "goldenRing": {
      // a great golden ring (0) standing in a stone base (2), a diamond (1) in its setting on top
      b.box(-0.3, 0, -0.18, 0.3, 0.1, 0.18, () => 2, 0.025);
      b.box(-0.18, 0.1, -0.12, 0.18, 0.14, 0.12, () => 2);
      const c = 0.49;
      b.part("ring");
      b.mesh(new THREE.TorusGeometry(0.31, 0.055, 10, 36), 0, at(0, c, 0, 1, 1, 1, 0.3));
      const top = c + 0.31 + 0.04;
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2 + Math.PI / 4;
        rodIn(b, 0, new THREE.Vector3(0, top - 0.02, 0), new THREE.Vector3(Math.cos(a) * 0.05, top + 0.07, Math.sin(a) * 0.05), 0.01);
      }
      b.mesh(new THREE.CylinderGeometry(0.05, 0.035, 0.04, 10), 0, at(0, top, 0));
      b.mesh(new THREE.LatheGeometry([new THREE.Vector2(0.001, top + 0.01), new THREE.Vector2(0.075, top + 0.08), new THREE.Vector2(0.05, top + 0.12), new THREE.Vector2(0.001, top + 0.12)], 8), 1, at(0, 0, 0, 1, 1, 1, Math.PI / 8));
      break;
    }
    default:
      return false;
  }
  return true;
}
