import * as THREE from "three";
import { soundAt } from "./worldSounds";
import { explorer } from "./explorer";
import type { BlockType } from "@typeguru/core";

/**
 * 2026-12-14 (owner): now and then, rarely, a pigeon flies in and sits on a letter block for a while, pecks and looks about, then flies
 * off. One bird at most, four small meshes, drawn only while it is about. It moves with the birds (engine ambientStep).
 */

/** a place to sit: the top of a letter, facing out of its face */
export interface Perch {
  /** the letter's cell, to see it still stands */
  key: string;
  at: THREE.Vector3;
  /** the turn about y of the way it faces */
  facing: number;
}

const FLY_IN_S = 3.2;
const FLY_OFF_S = 3;
/** cells from the perch where it comes from and where it goes */
const REACH = 9;

/** the top of a letter's glyph in the shape's coordinates (see shapes.ts "letter"): the middle of its highest edge, on the bevel */
const tops = new Map<string, { x: number; y: number }>();
function glyphTop(t: BlockType): { x: number; y: number } | null {
  if (!t.glyph?.length) return null;
  let top = tops.get(t.id);
  if (!top) {
    let high = -Infinity;
    for (const row of t.glyph) for (let i = 1; i < row.length; i += 2) high = Math.max(high, row[i]!);
    // the widest edge at that height (Y has two, one on each arm: the middle between them is air); a peak has a point only
    let [x, width] = [NaN, -1];
    for (const row of t.glyph)
      for (let i = 0; i + 1 < row.length; i += 2) {
        if (row[i + 1] !== high) continue;
        const j = (i + 2) % row.length;
        const [x0, x1] = [row[i]!, row[j + 1] === high ? row[j]! : row[i]!];
        if (Math.abs(x1 - x0) > width) [x, width] = [(x0 + x1) / 2, Math.abs(x1 - x0)];
      }
    top = { x: (x - 5) * 0.071, y: 0.158 + high * 0.086 + 0.021 };
    tops.set(t.id, top);
  }
  return top;
}

/** where a pigeon sits on a letter block at (x, y, z) turned by `rot` quarter turns, `drop` lower than its cell */
export function perchOf(key: string, b: { x: number; y: number; z: number; rot: number }, t: BlockType, drop: number, back: boolean): Perch | null {
  const top = glyphTop(t);
  if (!top) return null;
  const a = (b.rot * Math.PI) / 2;
  return { key, at: new THREE.Vector3(b.x + top.x * Math.cos(a), b.y + drop + top.y, b.z - top.x * Math.sin(a)), facing: a + (back ? Math.PI : 0) };
}

type Phase = { kind: "away"; wait: number } | { kind: "in"; perch: Perch; from: THREE.Vector3; time: number } | { kind: "sit"; perch: Perch; time: number; stay: number } | { kind: "off"; perch: Perch; to: THREE.Vector3; time: number };

const ease = (u: number) => 1 - (1 - u) * (1 - u);

export class Pigeon {
  readonly group = new THREE.Group();
  private readonly bird = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly left = new THREE.Group();
  private readonly right = new THREE.Group();
  private readonly materials: THREE.Material[] = [];
  private phase: Phase = { kind: "away", wait: 40 + Math.random() * 80 };
  private readonly p = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();

  constructor() {
    const grey = this.material(0x8e939c);
    const dark = this.material(0x5d626c);
    const neck = this.material(0x5f7d74);
    const beak = this.material(0xd9b08c);
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, rx = 0) => {
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y, z);
      o.scale.set(sx, sy, sz);
      o.rotation.x = rx;
      return o;
    };
    // the body, about 0.3 cells long, its feet at y 0, facing +z
    this.bird.add(mesh(new THREE.IcosahedronGeometry(1, 1), grey, 0, 0.075, 0, 0.075, 0.07, 0.125));
    this.bird.add(mesh(new THREE.BoxGeometry(0.07, 0.016, 0.12), dark, 0, 0.07, -0.15, 1, 1, 1, -0.25));
    this.head.position.set(0, 0.11, 0.09);
    this.head.add(mesh(new THREE.IcosahedronGeometry(1, 1), neck, 0, 0.0, 0.0, 0.042, 0.05, 0.042));
    this.head.add(mesh(new THREE.IcosahedronGeometry(1, 1), dark, 0, 0.04, 0.025, 0.04, 0.038, 0.042));
    this.head.add(mesh(new THREE.ConeGeometry(0.012, 0.04, 5), beak, 0, 0.035, 0.075, 1, 1, 1, Math.PI / 2));
    this.bird.add(this.head);
    const wing = (s: number) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0.08, 0, 0, -0.1, s * 0.24, 0, -0.08, 0, 0, 0.08, s * 0.24, 0, -0.08, s * 0.2, 0, 0.03], 3));
      g.computeVertexNormals();
      return new THREE.Mesh(g, this.material(0x7d838d, true));
    };
    this.left.position.set(-0.05, 0.11, 0);
    this.right.position.set(0.05, 0.11, 0);
    this.left.add(wing(-1));
    this.right.add(wing(1));
    this.bird.add(this.left, this.right);
    this.bird.traverse((o) => (o.frustumCulled = false));
    this.group.add(this.bird);
    this.bird.visible = false;
  }

  private material(colour: number, double = false): THREE.Material {
    const m = new THREE.MeshLambertMaterial({ color: colour, side: double ? THREE.DoubleSide : THREE.FrontSide });
    this.materials.push(m);
    return m;
  }

  get state(): Phase["kind"] {
    return this.phase.kind;
  }

  /** moves it on by `dt` seconds; `perches()` gives the free letter tops in view, `stands(key)` whether a letter still stands */
  update(dt: number, time: number, perches: () => Perch[], stands: (key: string) => boolean): void {
    const ph = this.phase;
    if (ph.kind === "away") {
      ph.wait -= dt;
      if (ph.wait > 0) return;
      const all = perches();
      if (all.length === 0) {
        ph.wait = 15;
        return;
      }
      const perch = all[Math.floor(Math.random() * all.length)]!;
      this.phase = { kind: "in", perch, from: this.far(perch.at), time: 0 };
      explorer.see("pigeon");
      this.bird.visible = true;
    } else if (ph.kind !== "off" && !stands(ph.perch.key)) {
      // its letter was taken away: off it goes
      this.phase = { kind: "off", perch: { ...ph.perch, at: this.bird.position.clone() }, to: this.far(this.bird.position), time: 0 };
    }
    const now = this.phase;
    if (now.kind === "away") return;
    now.time += dt;
    if (now.kind === "in") {
      const u = Math.min(1, now.time / FLY_IN_S);
      this.along(now.from, now.perch.at, ease(u), ease(Math.min(1, u + 0.02)));
      // the last bit of the way it turns to the way the perch faces and spreads its wings to land
      if (u > 0.8) this.bird.rotation.y = blendAngle(this.bird.rotation.y, now.perch.facing, (u - 0.8) / 0.2);
      this.flap(time, u > 0.82 ? 0.9 : null);
      if (u >= 1) {
        this.phase = { kind: "sit", perch: now.perch, time: 0, stay: 10 + Math.random() * 14 };
        soundAt("coo", now.perch.at.x, now.perch.at.z);
      }
    } else if (now.kind === "sit") {
      this.bird.position.copy(now.perch.at);
      this.bird.rotation.y = now.perch.facing;
      // its wings folded into the body
      this.left.visible = this.right.visible = false;
      // now a peck, now a look to one side
      const beat = (now.time + 0.7) % 3.1;
      // it coos now and then while it sits
      if (Math.floor(now.time / 6.2) !== Math.floor((now.time - dt) / 6.2)) soundAt("coo", now.perch.at.x, now.perch.at.z);
      this.head.rotation.x = beat < 0.35 ? Math.sin((beat / 0.35) * Math.PI) * 0.9 : 0;
      this.head.rotation.y = Math.sin(Math.floor(now.time / 2.3) * 2.7) * 0.7;
      this.head.position.z = 0.09 + 0.012 * Math.sin(time * 6) * (beat > 1.5 && beat < 2.4 ? 1 : 0);
      if (now.time >= now.stay) this.phase = { kind: "off", perch: now.perch, to: this.far(now.perch.at), time: 0 };
    } else {
      this.head.rotation.set(0, 0, 0);
      const u = Math.min(1, now.time / FLY_OFF_S);
      this.along(now.perch.at, now.to, u * u, Math.min(1, (u + 0.02) * (u + 0.02)));
      this.flap(time, null);
      if (u >= 1) {
        this.bird.visible = false;
        this.phase = { kind: "away", wait: 90 + Math.random() * 150 };
      }
    }
  }

  /** gone at once (the look changed) */
  clear(): void {
    this.bird.visible = false;
    if (this.phase.kind !== "away") this.phase = { kind: "away", wait: 60 + Math.random() * 60 };
  }

  dispose(): void {
    this.bird.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    for (const m of this.materials) m.dispose();
  }

  /** a point some way off and above: where it comes from or goes to */
  private far(from: THREE.Vector3): THREE.Vector3 {
    const a = Math.random() * Math.PI * 2;
    return new THREE.Vector3(from.x + Math.cos(a) * REACH, from.y + 5 + Math.random() * 2, from.z + Math.sin(a) * REACH);
  }

  /** on a gentle arc from `a` to `b` (higher in the middle), facing the way it flies */
  private along(a: THREE.Vector3, b: THREE.Vector3, u: number, next: number): void {
    const at = (k: number, out: THREE.Vector3) => out.lerpVectors(a, b, k).setY(a.y + (b.y - a.y) * k + Math.sin(k * Math.PI) * 0.8);
    at(u, this.p);
    at(next, this.ahead);
    this.bird.position.copy(this.p);
    const dx = this.ahead.x - this.p.x;
    const dz = this.ahead.z - this.p.z;
    if (dx * dx + dz * dz > 1e-8) this.bird.rotation.y = Math.atan2(dx, dz);
  }

  /** the wings: beating (null), or held at `spread` (0 folded, 1 out) */
  private flap(time: number, spread: number | null): void {
    this.left.visible = this.right.visible = true;
    const lift = spread === null ? 0.25 + 0.75 * Math.sin(time * 14) : spread;
    this.left.rotation.z = -lift;
    this.right.rotation.z = lift;
  }
}

/** from angle `a` towards `b` by `k`, the short way round */
function blendAngle(a: number, b: number, k: number): number {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * Math.min(1, Math.max(0, k));
}
