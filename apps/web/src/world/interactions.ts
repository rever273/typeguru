import * as THREE from "three";
import { sphereSpark } from "./worldLife";

/**
 * TG_013 stage 10: small local reactions of real catalog pieces to a click (or tap) while looking around. Purely visual and local: no request,
 * no write, nothing stored. Each effect is a few short-lived meshes around the clicked block, removed when it ends; a block has a cooldown,
 * at most MAX_EFFECTS play at once, and with reduced motion an effect is a brief still glow. Pieces the brief names that the catalog does not
 * have (a cat, a piano, a vending machine) get nothing: see docs/architecture.md.
 */
export type InteractionKind = "mailbox" | "lamp" | "wallLamp" | "bell" | "fountain" | "door" | "beam" | "stars" | "rocket" | "globe" | "clock";
const KINDS: Record<string, InteractionKind> = {
  mailbox: "mailbox",
  street_lamp: "lamp",
  wall_lantern: "wallLamp",
  wall_lantern_brass: "wallLamp",
  great_bell: "bell",
  fountain: "fountain",
  door_wood: "door",
  door_red: "door",
  door_glass: "door",
  lighthouse_lamp: "beam",
  telescope: "stars",
  rocket: "rocket",
  globe: "globe",
  wall_clock: "clock",
};
export const interactionOf = (type: string | undefined): InteractionKind | undefined => (type ? KINDS[type] : undefined);
export const COOLDOWN_MS = 2500;
export const MAX_EFFECTS = 6;
const LENGTH: Record<InteractionKind, number> = { mailbox: 2, lamp: 1.4, wallLamp: 1.4, bell: 2.4, fountain: 2.2, door: 1.8, beam: 5, stars: 2.5, rocket: 2.2, globe: 2.4, clock: 2 };

interface Effect {
  key: string;
  kind: InteractionKind | "buildCelebration";
  group: THREE.Group;
  t: number;
  length: number;
  still: boolean;
  parts: THREE.Mesh[];
}
type Spot = { x: number; y: number; z: number; rot: number; type: string };

export class Interactions {
  readonly group = new THREE.Group();
  private effects: Effect[] = [];
  private readonly last = new Map<string, number>();
  private readonly sparkPose = new THREE.Object3D();
  private readonly geo = new THREE.BoxGeometry(1, 1, 1);

  /** each part gets its own material (its opacity is animated); it is disposed with the part when the effect ends */
  private mat(color: number, opacity = 1): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });
  }
  private part(e: Effect, color: number, w: number, h: number, d: number, x: number, y: number, z: number, opacity = 1): THREE.Mesh {
    const m = new THREE.Mesh(this.geo, this.mat(color, opacity));
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    e.group.add(m);
    e.parts.push(m);
    return m;
  }

  /** starts the piece's reaction; false when it has none, is cooling down or too many play */
  play(b: Spot, reduced: boolean, now = performance.now()): boolean {
    const kind = interactionOf(b.type);
    if (!kind) return false;
    const key = `${b.x},${b.y},${b.z}`;
    if (now - (this.last.get(key) ?? -Infinity) < COOLDOWN_MS || this.effects.length >= MAX_EFFECTS) return false;
    if (this.last.size > 64) for (const [k, at] of this.last) if (now - at >= COOLDOWN_MS) this.last.delete(k);
    this.last.set(key, now);
    const group = new THREE.Group();
    group.position.set(b.x, b.y, b.z);
    group.rotation.y = (b.rot * Math.PI) / 2;
    const e: Effect = { key, kind, group, t: 0, length: reduced ? 1.2 : LENGTH[kind], still: reduced, parts: [] };
    this.build(e);
    this.effects.push(e);
    this.group.add(group);
    this.step(e, 0);
    return true;
  }

  playBuild(x: number, y: number, z: number, reduced: boolean): boolean {
    if (this.effects.length >= MAX_EFFECTS) return false;
    const group = new THREE.Group();
    group.position.set(x, y, z);
    const mesh = new THREE.InstancedMesh(this.geo, this.mat(0xffffff), 40);
    mesh.frustumCulled = false;
    const color = new THREE.Color();
    for (let i = 0; i < mesh.count; i++) {
      mesh.setColorAt(i, color.setHex(i % 3 === 0 ? 0xffd45e : i % 3 === 1 ? 0x70ffdb : 0xbb9dff));
    }
    group.add(mesh);
    const e: Effect = { key: "", kind: "buildCelebration", group, t: 0, length: reduced ? 1.2 : 2.4, still: reduced, parts: [mesh] };
    this.effects.push(e);
    this.group.add(group);
    this.step(e, 0);
    return true;
  }

  private build(e: Effect): void {
    switch (e.kind) {
      case "mailbox":
        // the front door of the box drops open and a letter peeks out
        this.part(e, 0x3a4a5c, 0.2, 0.16, 0.02, 0, 0.63, 0.24);
        this.part(e, 0xfffdf6, 0.15, 0.1, 0.015, 0, 0.66, 0.2);
        break;
      case "lamp":
        this.part(e, 0xffe28a, 0.34, 0.34, 0.34, 0, 0.9, 0, 0.6);
        break;
      case "wallLamp":
        this.part(e, 0xffe28a, 0.26, 0.3, 0.26, 0, 0.575, -0.25, 0.6);
        break;
      case "bell":
      case "clock":
        for (let i = 0; i < 3; i++) this.part(e, 0xffd966, 1, 1, 1, 0, e.kind === "bell" ? 0.55 : 0.55, e.kind === "bell" ? 0 : -0.44, 0.5);
        break;
      case "fountain":
        for (let i = 0; i < 10; i++) this.part(e, 0x8fd4ff, 0.06, 0.06, 0.06, 0, 0.8, 0, 0.85);
        break;
      case "door":
        // the dark doorway behind and the door leaf turning about its hinge
        this.part(e, 0x1c1712, 0.86, 0.9, 0.02, 0, 0.46, 0.09);
        this.part(e, 0x7a5434, 0.88, 0.9, 0.06, 0, 0.46, 0.1);
        break;
      case "beam": {
        const m = new THREE.Mesh(new THREE.ConeGeometry(0.9, 7, 12, 1, true).rotateZ(Math.PI / 2).translate(3.6, 0, 0), this.mat(0xfff2b0, 0.28));
        (m.material as THREE.MeshBasicMaterial).side = THREE.DoubleSide;
        m.position.set(0, 0.32, 0);
        e.group.add(m);
        e.parts.push(m);
        break;
      }
      case "stars":
        for (let i = 0; i < 4; i++) this.part(e, 0xfff3a8, 0.08, 0.08, 0.08, 0.5 + i * 0.45, 1.1 + i * 0.5, 0);
        break;
      case "rocket":
        this.part(e, 0xff8a2a, 0.12, 0.18, 0.12, 0, 0.0, 0, 0.9);
        for (let i = 0; i < 5; i++) this.part(e, 0xe9e6e0, 0.14, 0.14, 0.14, 0, 0.05, 0, 0.6);
        break;
      case "globe": {
        const m = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.02, 4, 24), this.mat(0xffd966, 0.9));
        m.position.set(0, 0.56, 0);
        e.group.add(m);
        e.parts.push(m);
        break;
      }
    }
  }

  private step(e: Effect, dt: number): void {
    e.t += dt;
    const k = Math.min(1, e.t / e.length);
    const fade = e.still ? 1 : Math.sin(Math.PI * k);
    const p = e.parts;
    const opacity = (m: THREE.Mesh, v: number) => ((m.material as THREE.MeshBasicMaterial).opacity = v);
    if (e.kind === "buildCelebration") {
      const mesh = p[0] as THREE.InstancedMesh;
      const t = e.still ? 0.38 : k;
      const radius = 2.8 * (1 - (1 - t) ** 3);
      for (let i = 0; i < mesh.count; i++) {
        sphereSpark(this.sparkPose.position, i, mesh.count, i % 2 ? radius : radius * 0.66, t * t);
        this.sparkPose.scale.setScalar(0.14 * (1 - t));
        this.sparkPose.updateMatrix();
        mesh.setMatrixAt(i, this.sparkPose.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      return;
    }
    if (e.still) {
      // reduced motion: everything stays in its first pose and glows a moment
      if (e.kind === "door") p[1]!.visible = false;
      return;
    }
    switch (e.kind) {
      case "mailbox": {
        const open = Math.sin(Math.PI * k) * 1.3;
        p[0]!.rotation.x = open;
        p[0]!.position.set(0, 0.55 + 0.08 * Math.cos(open), 0.24 + 0.08 * Math.sin(open));
        p[1]!.position.y = 0.62 + 0.12 * Math.sin(Math.PI * k);
        break;
      }
      case "lamp":
      case "wallLamp":
        opacity(p[0]!, [0.7, 0, 0.6, 0.15, 0.7, 0, 0.5, 0.6][Math.floor(k * 8)] ?? 0);
        break;
      case "bell":
      case "clock":
        p.forEach((m, i) => {
          const r = ((k * 3 + i / 3) % 1) * (e.kind === "bell" ? 1.6 : 1.1);
          if (e.kind === "bell") m.scale.set(0.3 + r, 0.04, 0.3 + r);
          else m.scale.set(0.3 + r, 0.3 + r, 0.02);
          opacity(m, 0.5 * (1 - r / 1.7) * fade);
        });
        break;
      case "fountain":
        p.forEach((m, i) => {
          const a = (i / p.length) * Math.PI * 2;
          const s = (k * 2 + i / p.length) % 1;
          m.position.set(Math.cos(a) * s * 0.35, 0.8 + s * 1.4 - s * s * 1.6, Math.sin(a) * s * 0.35);
          opacity(m, 0.85 * fade);
        });
        break;
      case "door": {
        const a = Math.sin(Math.PI * k) * 1.25;
        p[1]!.rotation.y = -a;
        p[1]!.position.set(-0.45 + 0.44 * Math.cos(a), 0.46, 0.1 + 0.44 * Math.sin(a));
        opacity(p[0]!, 1);
        break;
      }
      case "beam":
        p[0]!.rotation.y = k * Math.PI * 4;
        opacity(p[0]!, 0.28 * fade);
        break;
      case "stars":
        p.forEach((m, i) => {
          const tw = Math.max(0, Math.sin(Math.PI * (k * 4 + i * 0.4)));
          m.scale.setScalar(0.04 + 0.1 * tw);
          m.rotation.z = Math.PI / 4;
        });
        break;
      case "rocket":
        p[0]!.scale.y = 0.12 + 0.12 * Math.abs(Math.sin(e.t * 30));
        p[0]!.position.y = 0.02;
        p.slice(1).forEach((m, i) => {
          const s = (k * 2 + i / 5) % 1;
          const a = i * 1.3;
          m.position.set(Math.cos(a) * s * 0.5, 0.05 + s * 0.3, Math.sin(a) * s * 0.5);
          m.scale.setScalar(0.1 + s * 0.25);
          opacity(m, 0.6 * (1 - s) * fade);
        });
        break;
      case "globe":
        p[0]!.rotation.set(Math.PI / 2 + 0.4, 0, k * Math.PI * 6);
        opacity(p[0]!, 0.9 * fade);
        break;
    }
  }

  /** advances every effect; true while any plays (the engine keeps drawing frames only then) */
  update(dt: number): boolean {
    for (const e of [...this.effects]) {
      this.step(e, dt);
      if (e.t >= e.length) this.end(e);
    }
    return this.effects.length > 0;
  }
  /** a removed block's effect ends at once */
  removed(x: number, y: number, z: number): void {
    for (const e of [...this.effects]) if (e.key === `${x},${y},${z}`) this.end(e);
  }
  private end(e: Effect): void {
    this.group.remove(e.group);
    for (const m of e.parts) {
      if (m instanceof THREE.InstancedMesh) m.dispose();
      (m.material as THREE.Material).dispose();
      if (m.geometry !== this.geo) m.geometry.dispose();
    }
    this.effects = this.effects.filter((x) => x !== e);
  }
  get playing(): number {
    return this.effects.length;
  }
  clear(): void {
    for (const e of [...this.effects]) this.end(e);
  }
  dispose(): void {
    this.clear();
    this.geo.dispose();
  }
}
