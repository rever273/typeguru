import * as THREE from "three";
import { talents, type Reaction } from "../reactions";
import { pick, type Fixture, type Path, type WalkArea } from "./walkways";

/** One person of the crowd: the look, the place on the way (each keeps to one side of it), a gesture and a visit to a home. */

export const gestures = ["scratch", "stretch", "bend", "read", "type", "stumble"] as const;
export type Gesture = typeof gestures[number] | "sit" | "knock" | "visit" | "wave" | "talk" | "clap" | Reaction;

export const BYPASS_OFFSET = 0.36;

/** guests: knocking, the step through the door and the time inside (seconds) */
export const VISIT_KNOCK = 1.6;
export const VISIT_STEP = 0.5;
export const VISIT_INSIDE = 3;

const outfits = [
  { style: "wizard", coats: [0x6548ad, 0x34569b], trim: 0xffcb60, legs: 0x382956 },
  { style: "ranger", coats: [0x398065, 0x827835], trim: 0xd89b55, legs: 0x523b32 },
  { style: "punk", coats: [0x383348, 0x302e31], trim: 0xf45885, legs: 0x454b69 },
  { style: "knight", coats: [0x8897ae, 0x75898a], trim: 0xcc4143, legs: 0x414e62 },
  { style: "explorer", coats: [0xc07939, 0x49888b], trim: 0xffdd8f, legs: 0x58482f },
  { style: "pilot", coats: [0xe9e5d7, 0xf18445], trim: 0x50daec, legs: 0x44516a },
  { style: "poet", coats: [0x843d5f, 0x385372], trim: 0xe6ab62, legs: 0x312b41 },
  { style: "sailor", coats: [0x25588b, 0x247675], trim: 0xffead0, legs: 0x253952 },
  { style: "chef", coats: [0xfff3dc, 0xe6e3d5], trim: 0xb53340, legs: 0x393552 },
  { style: "bard", coats: [0x537a40, 0x995b37], trim: 0xffba3e, legs: 0x563947 },
] as const;
const skins = [0xffc798, 0xc98557, 0x874e36, 0xf1aa78];
const hair = [0x352732, 0x79442c, 0xd99747, 0x413b3b];
export function spawn(from: Path, code: number) {
  const outfit = outfits[code % 10]!;
  const palette = Math.floor(code / 10);
  const shirt = new THREE.Color(outfit.coats[palette % 2]!).offsetHSL(Math.floor(palette / 2) * 0.16, 0, 0).getHex();
  return {
    code, machine: false,
    from, to: pick(from.neighbours), progress: Math.random(), speed: 0.48 + Math.random() * 0.32,
    offsetX: 0, offsetZ: 0, lane: 0.2 + Math.random() * 0.05,
    outfit, shirt, skin: skins[code % skins.length]!, hair: hair[(palette + code) % hair.length]!,
    height: 0.88 + (code * 7 % 11) * 0.02, width: 0.9 + (code * 3 % 11) * 0.02,
    gesture: null as Gesture | null, elapsed: 0, duration: 0, cooldown: 0,
    fixture: null as Fixture | null, reply: false,
    facing: 0, heading: NaN, targetX: 0, targetZ: 0, seatHeight: 0,
  };
}

type Visit = { key: string; sx: number; sz: number; kx: number; kz: number; ix: number; iz: number; walk: number; fired: boolean };
export type Person = ReturnType<typeof spawn> & {
  partner?: Person | null;
  home?: WalkArea & { key: string };
  route?: Path[];
  recent?: string[];
  /** this page's own walker: only its visits are reported */
  own?: boolean;
  visit?: Visit;
  /** a U-turn at a dead end: the walker circles the end of the path on its lane instead of side-stepping across it */
  turn?: { lx: number; lz: number; s: number; a: number };
  /** D225: seconds out of the view (somebody without a home then comes back into it), and seconds since such a return (it grows in) */
  away?: number;
  age?: number;
  /** out of the view and not drawn */
  unseen?: boolean;
  /** home key -> UTC day of this walker's last visit there */
  visited?: Map<string, number>;
};
export const laneX = (p: Person) => (p.to.z - p.from.z) * p.lane;
export const laneZ = (p: Person) => (p.from.x - p.to.x) * p.lane;
export const arriveX = (p: Person) => p.to.bypass ? BYPASS_OFFSET : laneX(p);
export const arriveZ = (p: Person) => p.to.bypass ? BYPASS_OFFSET : laneZ(p);
export const turnAt = (p: Person) => {
  const t = p.turn!, c = Math.cos(t.s * t.a), n = Math.sin(t.s * t.a);
  return { x: t.lx * c - t.lz * n, z: t.lx * n + t.lz * c };
};
// At a narrow fixture the edge port is off-centre. The two halves of
// the segment join at that port instead of cutting diagonally through the post.
function bypassAxis(p: Person, axis: "x" | "z", startOffset: number, endOffset: number) {
  const from = p.from[axis], to = p.to[axis];
  const start = from + (p.from.bypass ? BYPASS_OFFSET : startOffset);
  const end = to + endOffset;
  const edge = from === to ? from + BYPASS_OFFSET : (from + to) / 2;
  return p.progress < 0.5 ? THREE.MathUtils.lerp(start, edge, p.progress * 2)
    : THREE.MathUtils.lerp(edge, end, p.progress * 2 - 1);
}
export const worldX = (p: Person) => p.turn ? p.from.x + turnAt(p).x
  : p.from.bypass || p.to.bypass ? bypassAxis(p, "x", p.offsetX, arriveX(p)) : p.from.x + (p.to.x - p.from.x) * p.progress +
  THREE.MathUtils.lerp(p.offsetX, laneX(p), THREE.MathUtils.smoothstep(p.progress, 0, 0.36));
export const worldZ = (p: Person) => p.turn ? p.from.z + turnAt(p).z
  : p.from.bypass || p.to.bypass ? bypassAxis(p, "z", p.offsetZ, arriveZ(p)) : p.from.z + (p.to.z - p.from.z) * p.progress +
  THREE.MathUtils.lerp(p.offsetZ, laneZ(p), THREE.MathUtils.smoothstep(p.progress, 0, 0.36));

export function pause(p: Person, gesture: Gesture, duration: number, facing: number) {
  p.gesture = gesture;
  p.duration = duration;
  p.elapsed = 0;
  p.facing = facing;
  p.targetX = worldX(p);
  p.targetZ = worldZ(p);
}

export function resume(p: Person) {
  const other = p.partner;
  p.partner = null;
  p.fixture = null;
  p.visit = undefined;
  p.gesture = null;
  p.cooldown = 8 + Math.random() * 6;
  if (other?.partner === p) resume(other);
}

/** where a visiting walker is at time t of the visit, which way it faces and whether it is inside (hidden), walking or knocking */
export function visitPose(v: Visit, t: number) {
  const lerp = THREE.MathUtils.lerp;
  const knockAt = v.walk, stepIn = knockAt + VISIT_KNOCK, inside = stepIn + VISIT_STEP, stepOut = inside + VISIT_INSIDE, back = stepOut + VISIT_STEP;
  const along = (ax: number, az: number, bx: number, bz: number, f: number) => ({ x: lerp(ax, bx, f), z: lerp(az, bz, f) });
  if (t < knockAt) return { ...along(v.sx, v.sz, v.kx, v.kz, THREE.MathUtils.smootherstep(t / v.walk, 0, 1)), moving: true, out: false, hidden: false, knock: -1 };
  if (t < stepIn) return { x: v.kx, z: v.kz, moving: false, out: false, hidden: false, knock: t - knockAt };
  if (t < inside) return { ...along(v.kx, v.kz, v.ix, v.iz, (t - stepIn) / VISIT_STEP), moving: true, out: false, hidden: false, knock: -1 };
  if (t < stepOut) return { x: v.ix, z: v.iz, moving: false, out: false, hidden: true, knock: -1 };
  if (t < back) return { ...along(v.ix, v.iz, v.kx, v.kz, (t - stepOut) / VISIT_STEP), moving: true, out: true, hidden: false, knock: -1 };
  return { ...along(v.kx, v.kz, v.sx, v.sz, THREE.MathUtils.smootherstep((t - back) / v.walk, 0, 1)), moving: true, out: true, hidden: false, knock: -1 };
}
export const visitLength = (walk: number) => 2 * walk + VISIT_KNOCK + 2 * VISIT_STEP + VISIT_INSIDE;

/** the person has a talent of the outfit's own to show with this gesture */
export const isTalent = (p: Person): boolean => talents[p.outfit.style].some(g => g === p.gesture);
