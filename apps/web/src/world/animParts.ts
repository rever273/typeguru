// The blocks that play a click with their own parts (interactions.ts): their pieces, each with its hinge.
import * as THREE from "three";
import type { BlockType } from "@typeguru/core";
import { Builder, at, one, rodIn } from "./shapeSets/builder";
import { draw, slotsOf } from "./shapeSets/make";

/** one moving piece of an animated block: its geometry is in block coordinates moved so that `pivot` is the origin */
interface AnimPart { name: string; geometry: THREE.BufferGeometry; pivot: readonly [number, number, number]; parent?: string }
type PieceDef = { name: string; pivot: readonly [number, number, number]; parent?: string };
type PartDef = PieceDef & { build: (b: Builder) => void };
const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/**
 * The blocks that open, nod or squash when clicked (interactions.ts) are drawn in pieces while they play, with the same surfaces as the
 * whole block (the standing block is hidden meanwhile), so a piece can turn on its own hinge. The pieces together are the whole block
 * (parts that hide inside others may differ in what is not visible); parents come before their children.
 */
const ANIM: Readonly<Record<string, readonly PartDef[]>> = {
  owl: [
    { name: "body", pivot: [0, 0, 0], build: (b) => {
      b.box(-0.26, 0, -0.22, 0.26, 0.1, 0.22, one, 0.02);
      b.mesh(new THREE.IcosahedronGeometry(1, 1), 0, at(0, 0.36, 0, 0.22, 0.27, 0.19));
      for (const s of [-1, 1]) {
        b.mesh(new THREE.IcosahedronGeometry(1, 0), 0, at(s * 0.2, 0.36, -0.01, 0.06, 0.2, 0.14, 0, s * 0.15));
        b.box(s * 0.07 - 0.035, 0.1, 0.09, s * 0.07 + 0.035, 0.13, 0.17, () => 2);
      }
    } },
    { name: "head", pivot: [0, 0.7, 0.01], build: (b) => {
      b.mesh(new THREE.IcosahedronGeometry(1, 1), 0, at(0, 0.7, 0.01, 0.19, 0.15, 0.17));
      for (const s of [-1, 1]) b.mesh(new THREE.ConeGeometry(0.045, 0.12, 5), 0, at(s * 0.12, 0.85, 0, 1, 1, 1, 0, -s * 0.35));
      b.mesh(new THREE.ConeGeometry(0.025, 0.07, 4), 2, at(0, 0.66, 0.17, 1, 1, 1, 0, 0, Math.PI - 0.4));
    } },
    { name: "eyes", pivot: [0, 0.72, 0.15], parent: "head", build: (b) => {
      for (const s of [-1, 1]) {
        b.mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.02, 12), 1, at(s * 0.075, 0.72, 0.15, 1, 1, 1, 0, 0, Math.PI / 2 - 0.15));
        b.mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.012, 8), 2, at(s * 0.075, 0.72, 0.163, 1, 1, 1, 0, 0, Math.PI / 2 - 0.15));
      }
    } },
  ],
  duck: [
    { name: "body", pivot: [0, 0, 0], build: (b) => {
      b.mesh(new THREE.SphereGeometry(1, 18, 12), 0, at(0, 0.25, -0.04, 0.31, 0.24, 0.37));
      b.mesh(new THREE.ConeGeometry(0.11, 0.2, 10), 0, at(0, 0.4, -0.37, 1, 1, 1, 0, 0, -0.8));
      for (const s of [-1, 1]) b.mesh(new THREE.SphereGeometry(1, 12, 8), 0, at(s * 0.28, 0.3, -0.06, 0.06, 0.13, 0.21, 0, s * 0.2));
      b.mesh(new THREE.SphereGeometry(0.175, 16, 12), 0, at(0, 0.6, 0.14));
      for (const s of [-1, 1]) b.mesh(new THREE.SphereGeometry(0.026, 8, 6), 2, at(s * 0.085, 0.67, 0.28));
    } },
    // the upper bill is the whole bill of the standing duck; a lower jaw hides inside it until the beak opens
    { name: "bill", pivot: [0, 0.56, 0.24], parent: "body", build: (b) => b.mesh(new THREE.SphereGeometry(1, 12, 8), 1, at(0, 0.56, 0.32, 0.11, 0.045, 0.1)) },
    { name: "jaw", pivot: [0, 0.55, 0.24], parent: "body", build: (b) => b.mesh(new THREE.SphereGeometry(1, 12, 8), 1, at(0, 0.545, 0.32, 0.09, 0.02, 0.085)) },
  ],
  gift: [
    { name: "base", pivot: [0, 0, 0], build: (b) => {
      b.box(-0.3, 0, -0.3, 0.3, 0.39, 0.3, one);
      b.box(-0.317, 0, -0.06, 0.317, 0.39, 0.06, () => 1);
      b.box(-0.06, 0, -0.317, 0.06, 0.39, 0.317, () => 1);
    } },
    { name: "lid", pivot: [0, 0.39, -0.316], build: (b) => {
      b.box(-0.316, 0.39, -0.316, 0.316, 0.464, 0.316, one, 0.008);
      b.box(-0.317, 0.39, -0.06, 0.317, 0.467, 0.06, () => 1);
      b.box(-0.06, 0.39, -0.317, 0.06, 0.47, 0.317, () => 1);
      for (const s of [-1, 1]) b.mesh(new THREE.TorusGeometry(0.07, 0.02, 4, 9), 1, at(s * 0.065, 0.51, 0, 1.3, 0.68, 1, 0, s * 0.48));
    } },
  ],
  balloon: [
    { name: "basket", pivot: [0, 0, 0], build: (b) => {
      b.mesh(new THREE.CylinderGeometry(0.105, 0.085, 0.05, 10), 2, at(0, 0.25, 0));
      b.box(-0.12, 0, -0.12, 0.12, 0.14, 0.12, () => 1, -0.012);
      for (const x of [-0.1, 0.1]) for (const z of [-0.1, 0.1]) rodIn(b, 2, V3(x, 0.14, z), V3(x * 0.65, 0.24, z * 0.65), 0.008);
    } },
    { name: "envelope", pivot: [0, 0.24, 0], build: (b) =>
      b.profile(0, 16, [[0.08, 0.24], [0.16, 0.32], [0.32, 0.53], [0.365, 0.69], [0.32, 0.84], [0.205, 0.95], [0.09, 0.99], [0.001, 0.99]], true) },
  ],
  mushroom: [
    { name: "stem", pivot: [0, 0, 0], build: (b) => b.profile(0, 8, [[0.16, 0], [0.1, 0.33], [0.14, 0.54], [0.43, 0.6]]) },
    { name: "cap", pivot: [0, 0.6, 0], build: (b) => {
      b.mesh(new THREE.CylinderGeometry(0.45, 0.43, 0.04, 12), 0, at(0, 0.62, 0));
      b.mesh(new THREE.SphereGeometry(0.46, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2), 1, at(0, 0.64, 0, 1, 0.72, 1));
    } },
  ],
  cactus: [
    { name: "trunk", pivot: [0, 0, 0], build: (b) => b.profile(0, 8, [[0.13, 0], [0.15, 0.71], [0.105, 0.84], [0.001, 0.89]]) },
    { name: "armR", pivot: [0.1, 0.42, 0], build: (b) => {
      b.mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.2, 8), 0, at(0.2, 0.42, 0, 1, 1, 1, 0, Math.PI / 2));
      b.mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.26, 8), 0, at(0.28, 0.58, 0));
    } },
    { name: "armL", pivot: [-0.1, 0.56, 0], build: (b) => {
      b.mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.16, 8), 0, at(-0.18, 0.56, 0, 1, 1, 1, 0, Math.PI / 2));
      b.mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.2, 8), 0, at(-0.24, 0.68, 0));
    } },
    { name: "flower", pivot: [0, 0.89, 0], build: (b) => {
      for (const x of [-0.055, 0, 0.055]) b.mesh(new THREE.OctahedronGeometry(0.063), 1, at(x, 0.89, 0, 1, 1.4, 1, 0, -x * 10));
    } },
  ],
  manhole: [
    { name: "road", pivot: [0, 0, 0], build: (b) => b.box(-0.48, 0, -0.48, 0.48, 0.03, 0.48, () => 1) },
    { name: "cover", pivot: [-0.41, 0.03, 0], build: (b) => {
      b.mesh(new THREE.CylinderGeometry(0.4, 0.42, 0.05, 28), 0, at(0, 0.045, 0));
      for (const r of [0.33, 0.2]) b.mesh(new THREE.TorusGeometry(r, 0.016, 4, 28), 0, at(0, 0.072, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      for (let k = 0; k < 4; k++) b.mesh(new THREE.BoxGeometry(0.62, 0.022, 0.03), 0, at(0, 0.077, 0, 1, 1, 1, (k * Math.PI) / 4));
      b.mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 12), 0, at(0, 0.085, 0));
    } },
  ],
  bell: [
    { name: "frame", pivot: [0, 0, 0], build: (b) => {
      for (const x of [-0.44, 0.36]) {
        b.box(x, 0, -0.06, x + 0.08, 0.95, 0.06, () => 1);
        b.box(x - 0.04, 0, -0.2, x + 0.12, 0.06, 0.2, () => 1);
      }
      b.box(-0.46, 0.88, -0.07, 0.46, 0.98, 0.07, () => 1);
      b.box(-0.03, 0.8, -0.03, 0.03, 0.88, 0.03, one);
    } },
    { name: "bell", pivot: [0, 0.84, 0], build: (b) =>
      b.profile(0, 14, [[0.24, 0.295], [0.29, 0.295], [0.29, 0.33], [0.204, 0.39], [0.145, 0.58], [0.13, 0.74], [0.085, 0.8], [0.001, 0.81]]) },
    { name: "clapper", pivot: [0, 0.84, 0], parent: "bell", build: (b) => {
      b.mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.22, 6), 0, at(0, 0.37, 0));
      b.mesh(new THREE.IcosahedronGeometry(0.052, 0), 0, at(0, 0.25, 0));
    } },
  ],
};

/**
 * D191 rare pieces: the pieces are named in the shape itself (Builder.part), so they always add up to the standing block. Each lists its
 * pieces with their hinges; "base" is everything not named. Parents come before their children.
 */
const ANIM_PIECES: Readonly<Record<string, readonly PieceDef[]>> = {
  scooter: [{ name: "base", pivot: [0, 0, 0] }, { name: "wheelBack", pivot: [0, 0.075, -0.36], parent: "base" }, { name: "wheelFront", pivot: [0, 0.075, 0.33], parent: "base" }],
  inkwell: [{ name: "base", pivot: [0, 0, 0] }, { name: "quill", pivot: [0.01, 0.38, 0] }],
  streetClock: [{ name: "base", pivot: [0, 0, 0] }, { name: "hour", pivot: [0, 0.77, 0] }, { name: "minute", pivot: [0, 0.77, 0] }],
  stopwatch: [{ name: "base", pivot: [0, 0, 0] }, { name: "hour", pivot: [0, 0.47, 0] }, { name: "minute", pivot: [0, 0.47, 0] }],
  phoneBooth: [{ name: "base", pivot: [0, 0, 0] }, { name: "phone", pivot: [0, 0.525, -0.27] }],
  vending: [{ name: "base", pivot: [0, 0, 0] }],
  hourglass: [{ name: "base", pivot: [0, 0.5, 0] }],
  gramophone: [{ name: "base", pivot: [0, 0, 0] }, { name: "record", pivot: [-0.03, 0.25, 0.02] }],
  goldenKey: [{ name: "base", pivot: [0, 0, 0] }, { name: "key", pivot: [0.03, 0.29, 0] }],
  magicLamp: [{ name: "base", pivot: [0, 0, 0] }, { name: "lamp", pivot: [0, 0.12, 0] }, { name: "wisp", pivot: [0.43, 0.42, 0], parent: "lamp" }],
  piano: [{ name: "base", pivot: [0, 0, 0] }, { name: "lid", pivot: [-0.42, 0.63, 0] }],
  carousel: [
    { name: "base", pivot: [0, 0, 0] },
    ...[0, 1, 2, 3].map((k): PieceDef => {
      const a = (k * Math.PI) / 2 + Math.PI / 4;
      return { name: `horse${k}`, pivot: [Math.cos(a) * 0.32, 0.3 + (k % 2) * 0.08, Math.sin(a) * 0.32], parent: "base" };
    }),
  ],
  armillary: [{ name: "base", pivot: [0, 0, 0] }, { name: "sphere", pivot: [0, 0.62, 0] }],
  crown: [{ name: "base", pivot: [0, 0, 0] }, { name: "crown", pivot: [0, 0.16, 0] }],
  goldenRing: [{ name: "base", pivot: [0, 0, 0] }, { name: "ring", pivot: [0, 0.49, 0] }],
  swing: [{ name: "base", pivot: [0, 0, 0] }, { name: "seat", pivot: [0, 0.95, 0] }],
  well: [{ name: "base", pivot: [0, 0, 0] }, { name: "winch", pivot: [0, 0.74, 0] }, { name: "rope", pivot: [0, 0.74, 0] }, { name: "bucket", pivot: [0, 0.5, 0] }],
  bicycle: [{ name: "base", pivot: [0, 0, 0] }, { name: "wheelBack", pivot: [-0.27, 0.2, 0], parent: "base" }, { name: "wheelFront", pivot: [0.27, 0.2, 0], parent: "base" }],
};

const animCache = new Map<string, AnimPart[]>();
/** the pieces of a block that plays an animation of its own parts, or undefined (see ANIM and ANIM_PIECES) */
export function animParts(t: BlockType): AnimPart[] | undefined {
  const pieces = ANIM_PIECES[t.shape];
  const defs = ANIM[t.shape];
  if (!defs && !pieces) return undefined;
  const remap = slotsOf(t);
  const key = `${t.id}|${remap.join(",")}`;
  let parts = animCache.get(key);
  if (!parts) {
    const piece = (d: PieceDef, geometry: THREE.BufferGeometry): AnimPart => {
      geometry.translate(-d.pivot[0], -d.pivot[1], -d.pivot[2]);
      geometry.computeBoundingSphere();
      geometry.computeBoundingBox();
      return { name: d.name, geometry, pivot: d.pivot, parent: d.parent };
    };
    if (pieces) {
      const whole = draw(t.shape, t.glyph);
      // not needed by itself: it keeps the sequence of random numbers (each geometry takes some for its id)
      whole.build(remap).dispose();
      parts = pieces.map((d) => piece(d, whole.build(remap, d.name)));
    } else {
      parts = defs!.map((d) => {
        const b = new Builder();
        d.build(b);
        return piece(d, b.build(remap));
      });
    }
    animCache.set(key, parts);
  }
  return parts;
}

export function disposeAnimParts(): void {
  for (const parts of animCache.values()) for (const part of parts) part.geometry.dispose();
  animCache.clear();
}
