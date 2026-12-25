import * as THREE from "three";
import type { BlockShape } from "@typeguru/core";
import { Builder, steps } from "./builder";

/** D162: a roof piece or stairs turned into an outer (hip) or inner (valley) corner; `s` is where the second slope rises (local ±x) */
export function makeCorner(shape: BlockShape, kind: "outer" | "inner", s: 1 | -1, remap: readonly number[]): THREE.BufferGeometry {
  const b = new Builder();
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  /** a flat polygon, wound so its normal points along `out` */
  const face = (slot: number, pts: THREE.Vector3[], out: THREE.Vector3, uv?: (v: THREE.Vector3) => readonly [number, number]) => {
    for (let i = 1; i + 1 < pts.length; i++) {
      const [a, c, d] = [pts[0]!, pts[i]!, pts[i + 1]!];
      const n = new THREE.Vector3().subVectors(c, a).cross(new THREE.Vector3().subVectors(d, a));
      if (n.dot(out) >= 0) b.tri(slot, a, c, d, uv);
      else b.tri(slot, a, d, c, uv);
    }
  };
  // D163: the slope rising towards s·x carries the roof's surface turned a quarter, so its rows of tiles run along its eave like those of
  // the slope rising towards -z (whose texture runs from the ridge, v = 0, down to the eave, v = 1) and meet them on the hip or valley
  const across = (p: THREE.Vector3) => [s * p.z + 0.5, 0.5 - s * p.x] as const;
  if (shape === "stairs") {
    steps(b, kind, s);
    return b.build(remap);
  }
  // a roof: the slope (0) rises towards -z and towards s·x; the lower of the two (outer) or the higher (inner); the rest (1)
  const h = s * 0.5;
  const [q0, a0, c0, d0] = [v(h, 0, -0.5), v(-h, 0, -0.5), v(h, 0, 0.5), v(-h, 0, 0.5)];
  const [q1, a1, c1] = [v(h, 1, -0.5), v(-h, 1, -0.5), v(h, 1, 0.5)];
  if (kind === "outer") {
    face(0, [q1, a0, d0], v(-s, 1, 0), across);
    face(0, [q1, d0, c0], v(0, 1, 1));
    face(1, [a0, q0, q1], v(0, 0, -1));
    face(1, [q0, c0, q1], v(s, 0, 0));
  } else {
    face(0, [d0, a1, q1], v(0, 1, 1));
    face(0, [d0, q1, c1], v(-s, 1, 0), across);
    face(1, [a0, q0, q1, a1], v(0, 0, -1));
    face(1, [q0, c0, c1, q1], v(s, 0, 0));
    face(1, [a0, a1, d0], v(-s, 0, 0));
    face(1, [c0, c1, d0], v(0, 0, 1));
  }
  face(1, [a0, d0, c0, q0], v(0, -1, 0));
  return b.build(remap);
}
