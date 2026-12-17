import * as THREE from "three";
import { blockType } from "@typeguru/core";
import { animParts, chestPartGeometry } from "./shapes";
import { motionOf } from "./sky";
import { faceMaterial } from "./textures";
import { sphereSpark } from "./worldLife";

/**
 * TG_013 stage 10: small local reactions of real catalog pieces to a click (or tap) while looking around. Purely visual and local: no request,
 * no write, nothing stored. Each effect is a few short-lived meshes around the clicked block, removed when it ends; a block has a cooldown,
 * at most MAX_EFFECTS play at once, and with reduced motion an effect is a brief still glow. Pieces the brief names that the catalog does not
 * have (a cat, a piano, a vending machine) get nothing: see docs/architecture.md.
 */
export type InteractionKind = "mailbox" | "lamp" | "wallLamp" | "bell" | "fountain" | "door" | "beam" | "stars" | "rocket" | "globe" | "clock" | "chest" | "torch" | "snowman" | "owl" | "robot" | "egg" | "typewriter" | "gift" | "duck" | "balloon" | "mushroom" | "cactus" | "manhole" | "hydrant";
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
  treasure_chest: "chest",
  torch: "torch",
  snowman: "snowman",
  wise_owl: "owl",
  robot: "robot",
  dragon_egg: "egg",
  typewriter: "typewriter",
  gift_box: "gift",
  rubber_duck: "duck",
  hot_air_balloon: "balloon",
  mushroom_red: "mushroom",
  mushroom_brown: "mushroom",
  cactus: "cactus",
  manhole_cover: "manhole",
  fire_hydrant: "hydrant",
};
export const interactionOf = (type: string | undefined): InteractionKind | undefined => (type ? KINDS[type] : undefined);
export const COOLDOWN_MS = 2500;
export const MAX_EFFECTS = 6;
const LENGTH: Record<InteractionKind, number> = { mailbox: 2, lamp: 1.4, wallLamp: 1.4, bell: 2.4, fountain: 2.2, door: 1.8, beam: 5, stars: 2.5, rocket: 2.2, globe: 2.4, clock: 2, chest: 3.6, torch: 1.8, snowman: 2.4, owl: 2.8, robot: 2, egg: 2.4, typewriter: 2, gift: 3.4, duck: 2.6, balloon: 3.2, mushroom: 2.2, cactus: 2.8, manhole: 2.4, hydrant: 2.4 };
/** pieces drawn in moving parts while they play: the standing block is hidden and its own pieces (same surfaces) stand in for it */
const IN_PARTS = new Set<InteractionKind>(["chest", "owl", "bell", "duck", "gift", "balloon", "mushroom", "cactus", "manhole"]);

/** the parts of an opening chest that move: the lid on its hinge, the straw lining, the thing that comes out and its small extras */
interface ChestFx {
  variant: number;
  lid: THREE.Group;
  hay: THREE.Mesh[];
  item: THREE.Group;
  head: THREE.Group;
  spring: THREE.Mesh[];
  bits: THREE.Mesh[];
}

interface Effect {
  key: string;
  kind: InteractionKind | "buildCelebration";
  group: THREE.Group;
  t: number;
  length: number;
  still: boolean;
  parts: THREE.Mesh[];
  chest?: ChestFx;
  /** the moving pieces of the block by name (animParts) */
  rep?: Record<string, THREE.Mesh>;
  variant?: number;
  /** the piece this effect stands in for (hidden while it plays) and its type */
  spot?: Spot;
  type?: string;
}
type Spot = { x: number; y: number; z: number; rot: number; type: string };

export class Interactions {
  readonly group = new THREE.Group();
  /** the engine hides the standing piece while its replica plays (suppress(spot, false) puts it back) */
  hooks: { suppress?: (b: Spot, on: boolean) => void } = {};
  private effects: Effect[] = [];
  private readonly last = new Map<string, number>();
  /** how many times each chest has been opened here: it shows its three surprises in turn */
  private readonly opens = new Map<string, number>();
  private readonly sparkPose = new THREE.Object3D();
  private readonly geo = new THREE.BoxGeometry(1, 1, 1);
  private readonly ball = new THREE.SphereGeometry(1, 12, 9);

  /** each part gets its own material (its opacity is animated); it is disposed with the part when the effect ends */
  private mat(color: number, opacity = 1): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });
  }
  private part(e: Effect, color: number, w: number, h: number, d: number, x: number, y: number, z: number, opacity = 1, into: THREE.Object3D = e.group): THREE.Mesh {
    const m = new THREE.Mesh(this.geo, this.mat(color, opacity));
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    into.add(m);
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
    if (kind === "chest") {
      if (this.opens.size > 64) this.opens.clear();
      const count = this.opens.get(key) ?? Math.abs(b.x + 2 * b.z + b.y);
      this.opens.set(key, count + 1);
      e.variant = count % 3;
    }
    if (IN_PARTS.has(kind)) {
      e.type = b.type;
      e.spot = b;
      this.hooks.suppress?.(b, true);
    }
    if (kind !== "chest") this.replicate(e);
    this.build(e);
    this.effects.push(e);
    this.group.add(group);
    this.step(e, 0);
    return true;
  }

  playBuild(x: number, y: number, z: number, reduced: boolean, daily = false): boolean {
    if (this.effects.length >= MAX_EFFECTS) return false;
    const group = new THREE.Group();
    group.position.set(x, y, z);
    const mesh = new THREE.InstancedMesh(this.geo, this.mat(0xffffff), 40);
    mesh.frustumCulled = false;
    const color = new THREE.Color();
    for (let i = 0; i < mesh.count; i++) {
      mesh.setColorAt(i, daily ? color.setHSL(i / mesh.count, 0.9, 0.63) : color.setHex(i % 3 === 0 ? 0xffd45e : i % 3 === 1 ? 0x70ffdb : 0xbb9dff));
    }
    group.add(mesh);
    const e: Effect = { key: "", kind: "buildCelebration", group, variant: daily ? 1 : 0, t: 0, length: reduced ? 1.2 : 2.4, still: reduced, parts: [mesh] };
    this.effects.push(e);
    this.group.add(group);
    this.step(e, 0);
    return true;
  }

  /** the standing block's own pieces, joined by their hinges, in the block's place */
  private replicate(e: Effect): void {
    const type = e.type ? blockType(e.type) : undefined;
    const parts = type && this.hooks.suppress ? animParts(type) : undefined;
    if (!type || !parts) return;
    const materials = type.faces.map((f, i) => faceMaterial(f, false, motionOf(type.shape, i, f.p)));
    const rep: Record<string, THREE.Mesh> = {};
    const pivots: Record<string, readonly [number, number, number]> = {};
    for (const part of parts) {
      const mesh = new THREE.Mesh(part.geometry, materials);
      mesh.castShadow = mesh.receiveShadow = true;
      pivots[part.name] = part.pivot;
      const from = part.parent ? pivots[part.parent]! : [0, 0, 0];
      mesh.position.set(part.pivot[0] - from[0], part.pivot[1] - from[1], part.pivot[2] - from[2]);
      (part.parent ? rep[part.parent]! : e.group).add(mesh);
      rep[part.name] = mesh;
    }
    e.rep = rep;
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
      case "chest":
        this.buildChest(e, e.variant ?? 0);
        break;
      case "gift": {
        // tissue paper in the box, three balloons on strings and a burst of confetti
        this.part(e, 0xffc8dc, 0.54, 0.03, 0.54, 0, 0.395, 0);
        const colours = [0xff5a7a, 0x5ad8ff, 0xffd23a];
        for (let i = 0; i < 3; i++) {
          const g = new THREE.Group();
          e.group.add(g);
          const m = new THREE.Mesh(this.ball, this.mat(colours[i]!));
          m.scale.set(0.1, 0.12, 0.1);
          m.position.y = 0.14;
          g.add(m);
          e.parts.push(m);
          this.part(e, 0xe9e6e0, 0.008, 0.36, 0.008, 0, -0.06, 0, 1, g);
          this.part(e, colours[i]!, 0.03, 0.02, 0.03, 0, 0.012, 0, 1, g);
          m.userData.balloon = g;
        }
        for (let i = 0; i < 14; i++) this.part(e, [0xff5a7a, 0x5ad8ff, 0xffd23a, 0x7bdc6b, 0xc08cff][i % 5]!, 0.045, 0.02, 0.03, 0, -5, 0);
        break;
      }
      case "duck":
        // three bars of sound spread from the beak
        for (let i = 0; i < 3; i++) this.part(e, 0xffffff, 0.025, 0.16, 0.025, 0, 0.56, 0.5, 0.8);
        break;
      case "balloon":
        // the burner: a flame that roars under the envelope and a glow inside it
        this.part(e, 0xffa030, 0.07, 0.1, 0.07, 0, 0.33, 0, 0.95);
        this.part(e, 0xfff2a0, 0.035, 0.07, 0.035, 0, 0.32, 0);
        this.part(e, 0xffc060, 0.5, 0.5, 0.5, 0, 0.7, 0, 0.18);
        break;
      case "mushroom":
        // spores puff out of the cap
        for (let i = 0; i < 9; i++) this.part(e, e.type === "mushroom_brown" ? 0xe8d3a0 : 0xfff3d0, 0.04, 0.04, 0.04, 0, 0.7, 0, 0.9);
        break;
      case "cactus":
        // pink petals drift off the flower
        for (let i = 0; i < 7; i++) this.part(e, 0xf29bb8, 0.035, 0.012, 0.035, 0, 0.9, 0, 0.95);
        break;
      case "manhole": {
        // a dark hole under the cover, and steam coming out
        const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.37, 0.004, 20), this.mat(0x101114));
        hole.position.set(0, 0.032, 0);
        e.group.add(hole);
        e.parts.push(hole);
        for (let i = 0; i < 6; i++) this.part(e, 0xe4e6ea, 0.2, 0.2, 0.2, 0, 0.1, 0, 0.5);
        break;
      }
      case "hydrant":
        // water jets out of both side outlets and rises over the cap
        for (let i = 0; i < 16; i++) this.part(e, i % 3 ? 0x8fd4ff : 0xdff4ff, 0.05, 0.05, 0.05, 0, 0.33, 0, 0.9);
        break;
      case "torch":
        // a warm flare round the flame and sparks that fly up from it
        this.part(e, 0xffb347, 0.3, 0.34, 0.3, 0, 0.78, 0, 0.5);
        for (let i = 0; i < 7; i++) this.part(e, i % 2 ? 0xffd45e : 0xff7a1f, 0.04, 0.04, 0.04, 0, 0.8, 0);
        break;
      case "snowman":
        // snowflakes tumbling down round it
        for (let i = 0; i < 12; i++) this.part(e, 0xffffff, 0.05, 0.05, 0.05, 0, 1.4, 0, 0.9);
        break;
      case "owl":
        // two "hoo" notes float up
        for (let i = 0; i < 2; i++) this.part(e, 0xffd36a, 0.07, 0.07, 0.07, 0, 1, 0, 0.9);
        break;
      case "robot":
        // the chest light flashes and rings of signal spread from the aerial
        this.part(e, 0xbffcff, 0.14, 0.12, 0.03, 0, 0.48, 0.14);
        for (let i = 0; i < 3; i++) this.part(e, 0x8af4ff, 1, 1, 1, 0, 0.7, 0, 0.6);
        break;
      case "egg":
        // the egg glows warm through its cracks and puffs of smoke rise from it
        this.part(e, 0xff8a3a, 0.62, 0.9, 0.62, 0, 0.4, 0, 0.35);
        for (let i = 0; i < 5; i++) this.part(e, 0xb9b0b8, 0.1, 0.1, 0.1, 0, 0.8, 0, 0.5);
        break;
      case "typewriter":
        // keys jump up one after another, and the bell rings
        for (let i = 0; i < 6; i++) this.part(e, 0xf8f8f4, 0.06, 0.04, 0.06, -0.25 + i * 0.1, 0.16, 0.1);
        this.part(e, 0xffd966, 1, 1, 1, 0.3, 0.4, -0.2, 0.5);
        break;
    }
  }

  /**
   * The chest has no gold in it. It is replaced by its own two halves: the lid swings up on the back hinge, a lining of straw rises to
   * the rim, and one of three surprises comes out: a rubber duck with bubbles, a jack-in-the-box with confetti, or a cat with hearts.
   */
  private buildChest(e: Effect, variant: number): void {
    const lid = new THREE.Group();
    lid.position.set(0, 0.34, -0.25);
    const item = new THREE.Group();
    const head = new THREE.Group();
    e.group.add(lid, item);
    const fx: ChestFx = { variant, lid, hay: [], item, head, spring: [], bits: [] };
    e.chest = fx;
    // the standing chest is taken out of the scene while this plays, and its own two halves (same geometry and surfaces) stand in for it
    const type = blockType(e.type ?? "treasure_chest");
    if (type && this.hooks.suppress) {
      const materials = type.faces.map((f) => faceMaterial(f));
      const base = new THREE.Mesh(chestPartGeometry(type, "base"), materials);
      const top = new THREE.Mesh(chestPartGeometry(type, "lid"), materials);
      for (const m of [base, top]) m.castShadow = m.receiveShadow = true;
      e.group.add(base);
      lid.add(top);
    }
    for (const [x, w, h, d, c] of [[0, 0.6, 0.27, 0.36, 0xd9b45a], [-0.17, 0.24, 0.31, 0.3, 0xc99f45], [0.19, 0.22, 0.29, 0.28, 0xe6c46c]] as const) {
      const m = this.part(e, c, w, h, d, x, 0.36, 0);
      m.userData.h = h;
      fx.hay.push(m);
    }
    const into = (c: number, w: number, h: number, d: number, x: number, y: number, z: number, parent: THREE.Object3D = item, o = 1) =>
      this.part(e, c, w, h, d, x, y, z, o, parent);
    const extras = (n: number, c: (i: number) => number, o = 1) => {
      for (let i = 0; i < n; i++) fx.bits.push(into(c(i), 0.05, 0.05, 0.05, 0, -5, 0, e.group, o));
    };
    if (variant === 0) {
      // a rubber duck
      into(0xffd83a, 0.27, 0.16, 0.21, 0, 0.08, 0);
      into(0xf2c01e, 0.05, 0.1, 0.13, -0.15, 0.1, -0.01);
      into(0xf2c01e, 0.05, 0.1, 0.13, 0.15, 0.1, -0.01);
      into(0xffd83a, 0.09, 0.07, 0.07, 0, 0.17, -0.12);
      into(0xffd83a, 0.15, 0.15, 0.15, 0, 0.23, 0.05);
      into(0xff8a2a, 0.11, 0.045, 0.07, 0, 0.215, 0.16);
      for (const x of [-0.055, 0.055]) into(0x1c1c28, 0.03, 0.03, 0.02, x, 0.265, 0.13);
      extras(6, () => 0xbfeaff, 0.75);
    } else if (variant === 1) {
      // a jack-in-the-box on a spring, with confetti
      for (let i = 0; i < 7; i++) fx.spring.push(into(0xaeb4be, 0.1, 0.022, 0.1, 0, 0, 0));
      item.add(head);
      into(0xffd9b0, 0.27, 0.25, 0.25, 0, 0.125, 0, head);
      into(0xd63a3a, 0.2, 0.1, 0.2, 0, 0.3, 0, head);
      into(0xd63a3a, 0.12, 0.08, 0.12, 0, 0.38, 0, head);
      into(0xffd23a, 0.06, 0.06, 0.06, 0, 0.44, 0, head);
      into(0xe0382e, 0.06, 0.06, 0.05, 0, 0.115, 0.14, head);
      for (const x of [-0.06, 0.06]) into(0x1c1c28, 0.04, 0.05, 0.02, x, 0.17, 0.13, head);
      into(0x1c1c28, 0.14, 0.025, 0.02, 0, 0.055, 0.13, head);
      const palette = [0xff5a7a, 0x5ad8ff, 0xffd23a, 0x7bdc6b, 0xc08cff];
      extras(10, i => palette[i % palette.length]!);
    } else {
      // a cat peeking over the rim, with hearts
      item.add(head);
      into(0xf0a04b, 0.3, 0.22, 0.2, 0, 0.11, 0, head);
      for (const x of [-0.1, 0.1]) {
        into(0xf0a04b, 0.08, 0.11, 0.06, x, 0.27, 0, head);
        into(0xff9eb4, 0.04, 0.07, 0.02, x, 0.265, 0.03, head);
      }
      for (const x of [-0.07, 0.07]) {
        into(0x7bdc6b, 0.065, 0.065, 0.02, x, 0.14, 0.1, head);
        into(0x1c1c28, 0.02, 0.05, 0.02, x, 0.14, 0.11, head);
      }
      into(0xff7d9c, 0.04, 0.03, 0.02, 0, 0.09, 0.105, head);
      for (const s of [-1, 1]) for (const dy of [-0.012, 0.014]) into(0xfff6e8, 0.12, 0.008, 0.008, s * 0.2, 0.085 + dy, 0.1, head);
      for (const x of [-0.1, 0.1]) into(0xffe1b8, 0.09, 0.06, 0.09, x, -0.02, 0.15, item);
      extras(3, () => 0xff5a7a);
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
        if (e.variant === 1) {
          const angle = i * 2.4;
          this.sparkPose.position.set(Math.cos(angle) * radius * .7, radius * (1 + i % 4 * .2) - 3 * t * t, Math.sin(angle) * radius * .7);
        } else sphereSpark(this.sparkPose.position, i, mesh.count, i % 2 ? radius : radius * 0.66, t * t);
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
      if (e.kind === "chest") this.stepChest(e, 0.5);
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
        if (e.kind === "bell" && e.rep?.bell) {
          // the bell swings on its beam, the clapper a little behind it, and the swing dies away
          const swing = (1 - k) ** 1.4 * 0.55;
          e.rep.bell.rotation.x = swing * Math.sin(2 * Math.PI * 3 * k);
          if (e.rep.clapper) e.rep.clapper.rotation.x = 0.7 * swing * Math.sin(2 * Math.PI * 3 * k - 0.9);
        }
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
      case "chest":
        this.stepChest(e, k);
        break;
      case "gift": {
        const R = e.rep ?? {};
        const sm = THREE.MathUtils.smoothstep;
        // the lid springs open past upright, rocks a little, and closes at the end
        const open = 2.0 * sm(k, 0.02, 0.14) * (1 - sm(k, 0.84, 0.97));
        if (R.lid) R.lid.rotation.x = -open * (1 + 0.06 * Math.sin(k * 40) * (1 - sm(k, 0.14, 0.4)));
        const balloons = p.filter((m) => m.userData.balloon);
        balloons.forEach((m, i) => {
          const g = m.userData.balloon as THREE.Group;
          const rise = sm(k, 0.12 + i * 0.05, 0.62 + i * 0.03);
          const away = sm(k, 0.72, 0.95);
          g.visible = rise > 0 && away < 1;
          g.position.set((i - 1) * 0.2 * rise + 0.03 * Math.sin(e.t * 3 + i), 0.4 + rise * (0.5 + i * 0.12) + away * 1.2, 0.04 * Math.cos(e.t * 2.4 + i));
          g.rotation.z = 0.12 * Math.sin(e.t * 2.6 + i * 2);
          g.scale.setScalar(0.4 + 0.6 * Math.min(1, rise * 3));
        });
        const bits = p.slice(-14);
        bits.forEach((m, i) => {
          const s = Math.min(1, Math.max(0, (k - 0.1) / 0.55));
          const a = i * 2.4;
          const out = 0.12 + 0.55 * (1 - (1 - s) ** 2);
          m.visible = s > 0 && s < 1;
          m.position.set(Math.cos(a) * out, 0.45 + 1.1 * Math.sin(Math.PI * s * 0.75) * (0.5 + (i % 4) * 0.2) - 0.5 * s * s, Math.sin(a) * out);
          m.rotation.set(e.t * 6 + i, e.t * 5, 0);
          m.scale.setScalar(1 - s * 0.6);
        });
        const tissue = p[0]!;
        tissue.visible = open > 0.05;
        break;
      }
      case "duck": {
        const R = e.rep ?? {};
        // three quacks: the bill opens and snaps shut, the duck squashes on each one
        const beat = k * 3;
        const q = Math.max(0, Math.sin(Math.PI * Math.min(1, (beat % 1) / 0.7))) * (k < 0.95 ? 1 : 0);
        if (R.bill) R.bill.rotation.x = -0.42 * q;
        if (R.jaw) R.jaw.rotation.x = 0.5 * q;
        if (R.body) {
          R.body.scale.set(1 - 0.03 * q, 1 + 0.06 * q, 1 - 0.03 * q);
          R.body.rotation.x = -0.05 * q;
        }
        p.forEach((m, i) => {
          const phase = Math.min(1, Math.max(0, ((beat % 1) - 0.2) / 0.8));
          const active = k < 0.95 && phase > 0;
          m.visible = active;
          const spread = (i - 1) * 0.5;
          const r = 0.12 + phase * 0.5;
          m.position.set(Math.sin(spread) * r, 0.58 + 0.22 * Math.sin(spread) * r * 0.5, 0.36 + Math.cos(spread) * r);
          m.rotation.y = spread;
          opacity(m, 0.8 * (1 - phase));
        });
        break;
      }
      case "balloon": {
        const R = e.rep ?? {};
        // the burner roars three times; the envelope swells with each burst and sways on its ropes
        const burst = Math.max(0, Math.sin(2 * Math.PI * 3 * k)) ** 2 * Math.sin(Math.PI * k);
        if (R.envelope) {
          R.envelope.scale.set(1 + 0.025 * burst, 1 + 0.055 * burst, 1 + 0.025 * burst);
          R.envelope.rotation.z = 0.035 * Math.sin(2 * Math.PI * 1.5 * k) * Math.sin(Math.PI * k);
        }
        p[0]!.scale.set(0.07, 0.04 + 0.2 * burst, 0.07);
        p[0]!.position.y = 0.3 + 0.1 * burst;
        opacity(p[0]!, 0.95 * Math.min(1, burst * 4));
        p[1]!.scale.set(0.035, 0.03 + 0.12 * burst, 0.035);
        p[1]!.position.y = 0.29 + 0.07 * burst;
        p[1]!.visible = burst > 0.05;
        p[2]!.scale.setScalar(0.5 + 0.12 * burst);
        opacity(p[2]!, 0.22 * burst);
        break;
      }
      case "mushroom": {
        const R = e.rep ?? {};
        // the cap bounces like a spring: squash, stretch, squash, and the spores puff out on each squash
        const wave = Math.sin(2 * Math.PI * 3 * k) * Math.exp(-2.6 * k);
        if (R.stem) R.stem.scale.set(1 + 0.07 * wave, 1 - 0.1 * wave, 1 + 0.07 * wave);
        if (R.cap) {
          R.cap.position.y = 0.6 * (1 - 0.1 * wave);
          R.cap.scale.set(1 + 0.08 * wave, 1 - 0.2 * wave, 1 + 0.08 * wave);
          R.cap.rotation.y = 0.12 * wave;
        }
        p.forEach((m, i) => {
          const s = (k * 1.5 + i / p.length) % 1;
          const a = i * 2.4;
          const out = 0.15 + s * 0.5;
          m.position.set(Math.cos(a) * out, 0.75 + s * 0.8 - 0.2 * s * s, Math.sin(a) * out);
          m.scale.setScalar(0.04 + 0.05 * Math.sin(Math.PI * s));
          m.visible = k < 0.8;
          opacity(m, 0.9 * Math.sin(Math.PI * s) * Math.min(1, fade * 4));
        });
        break;
      }
      case "cactus": {
        const R = e.rep ?? {};
        // it waves with both arms and its flower opens wide and turns
        const env = Math.sin(Math.PI * k) ** 0.6;
        const wave = Math.sin(2 * Math.PI * 3.5 * k);
        if (R.armR) R.armR.rotation.z = (0.2 + 0.55 * wave) * env;
        if (R.armL) R.armL.rotation.z = -(0.2 + 0.55 * Math.sin(2 * Math.PI * 3.5 * k + 1.6)) * env;
        if (R.flower) {
          R.flower.scale.setScalar(1 + 0.6 * Math.sin(Math.PI * k) ** 2);
          R.flower.rotation.y = 2 * Math.PI * k * 2 * env;
        }
        if (R.trunk) R.trunk.rotation.z = 0.025 * wave * env;
        p.forEach((m, i) => {
          const s = Math.min(1, Math.max(0, (k * 1.2 - 0.18 - i * 0.08) / 0.6));
          const a = i * 1.9;
          m.visible = s > 0 && s < 1;
          m.position.set(Math.cos(a) * s * 0.3, 0.92 + s * 0.2 - 0.85 * s * s, Math.sin(a) * s * 0.3);
          m.rotation.set(e.t * 4 + i, e.t * 3, 0);
          opacity(m, 0.95 * (1 - s));
        });
        break;
      }
      case "manhole": {
        const R = e.rep ?? {};
        const sm = THREE.MathUtils.smoothstep;
        // the cover is pushed up on one edge, falls back with a clang and rattles
        const up = sm(k, 0.0, 0.12) * (1 - sm(k, 0.62, 0.7));
        const rattle = k > 0.68 ? Math.exp(-14 * (k - 0.68)) * Math.sin(70 * (k - 0.68)) * 0.07 : 0;
        if (R.cover) R.cover.rotation.z = 1.05 * up + rattle;
        const hole = p[0]!;
        hole.visible = up > 0.05;
        p.slice(1).forEach((m, i) => {
          const s = (k * 1.3 + i / 6) % 1;
          m.visible = k > 0.04 && k < 0.85;
          m.position.set(Math.sin(i * 2.5 + s * 3) * 0.25, 0.1 + s * 1.0, Math.cos(i * 1.7) * 0.2);
          m.scale.setScalar(0.12 + 0.35 * s);
          opacity(m, 0.5 * (1 - s) * Math.min(1, up * 3) * Math.min(1, fade * 4));
        });
        break;
      }
      case "hydrant":
        p.forEach((m, i) => {
          const side = i % 2 ? 1 : -1;
          const s = ((k * 3 + (i >> 1) / 8) % 1);
          // the side jets arc out and down; the last ones leap straight up over the cap
          if (i >= 12) {
            m.position.set(Math.sin(i * 3.1) * 0.05, 0.66 + s * 0.55 - 0.45 * s * s, Math.cos(i * 2.3) * 0.05);
          } else {
            m.position.set(side * (0.22 + s * 0.5), 0.33 + 0.35 * Math.sin(Math.PI * s * 0.6) - 0.5 * s * s * 0.5, (i % 3 - 1) * 0.04 * s);
          }
          m.scale.setScalar(0.06 * (1 - s * 0.4));
          opacity(m, 0.9 * Math.min(1, fade * 4));
        });
        break;
      case "torch": {
        const flicker = 0.5 + 0.5 * Math.sin(e.t * 40);
        p[0]!.scale.set(0.3 + 0.12 * flicker, 0.34 + 0.2 * flicker, 0.3 + 0.12 * flicker);
        opacity(p[0]!, 0.55 * fade);
        p.slice(1).forEach((m, i) => {
          const s = (k * 2.2 + i / 6) % 1;
          const a = i * 2.4;
          m.position.set(Math.cos(a) * s * 0.18, 0.8 + s * 0.75, Math.sin(a) * s * 0.18);
          m.scale.setScalar(0.05 * (1 - s) * Math.min(1, fade * 3));
        });
        break;
      }
      case "snowman":
        p.forEach((m, i) => {
          const s = (k * 1.6 + i / p.length) % 1;
          const a = i * 2.1 + e.t;
          m.position.set(Math.cos(a) * (0.25 + 0.2 * (i % 3) / 2), 1.5 - s * 1.45, Math.sin(a) * (0.25 + 0.2 * (i % 3) / 2));
          m.rotation.set(e.t * 3 + i, e.t * 2, 0);
          opacity(m, 0.9 * Math.min(1, fade * 3));
        });
        break;
      case "owl": {
        // it looks left, then right, blinks twice and tilts its head, then settles; the notes float up after the second blink
        const R = e.rep ?? {};
        const env = Math.sin(Math.PI * k) ** 0.6;
        const bump = (c: number, w: number) => Math.max(0, 1 - Math.abs(k - c) / w);
        if (R.head) {
          R.head.rotation.y = 0.75 * Math.sin(2 * Math.PI * 1.5 * k) * env;
          R.head.rotation.z = 0.14 * Math.sin(2 * Math.PI * 1.5 * k + 1.2) * env;
        }
        if (R.eyes) R.eyes.scale.y = 1 - 0.94 * Math.max(bump(0.33, 0.05), bump(0.45, 0.05));
        if (R.body) R.body.scale.y = 1 + 0.025 * Math.sin(k * Math.PI * 6) * env;
        p.forEach((m, i) => {
          const s = Math.min(1, Math.max(0, (k - 0.5 - i * 0.16) / 0.4));
          m.visible = s > 0 && s < 1;
          m.position.set((i ? 0.18 : -0.15) + 0.06 * Math.sin(s * 9), 1.05 + s * 0.5, 0.05);
          m.rotation.z = Math.PI / 4;
          opacity(m, 0.9 * Math.sin(Math.PI * s));
        });
        break;
      }
      case "robot": {
        const on = Math.floor(e.t * 6) % 2 === 0 && k < 0.8;
        p[0]!.visible = on;
        p.slice(1).forEach((m, i) => {
          const r = (k * 2 + i / 3) % 1;
          m.scale.set(0.2 + r * 1.1, 0.03, 0.2 + r * 1.1);
          opacity(m, 0.5 * (1 - r) * fade);
        });
        break;
      }
      case "egg": {
        const pulse = 0.5 + 0.5 * Math.sin(e.t * 7);
        p[0]!.scale.set(0.58 + 0.1 * pulse, 0.86 + 0.1 * pulse, 0.58 + 0.1 * pulse);
        opacity(p[0]!, (0.18 + 0.3 * pulse) * fade);
        p.slice(1).forEach((m, i) => {
          const s = (k * 1.7 + i / 5) % 1;
          m.position.set(Math.sin(i * 2.7 + s * 4) * 0.12, 0.8 + s * 0.7, Math.cos(i * 1.9) * 0.1);
          m.scale.setScalar(0.08 + 0.18 * s);
          opacity(m, 0.5 * (1 - s) * Math.min(1, fade * 3));
        });
        break;
      }
      case "typewriter": {
        p.slice(0, 6).forEach((m, i) => {
          const s = Math.min(1, Math.max(0, (k * 2 - i * 0.08) % 1));
          m.position.y = 0.16 + 0.32 * Math.sin(Math.PI * s);
        });
        const ring = p[6]!;
        const r = Math.max(0, (k - 0.55) / 0.45);
        ring.scale.set(0.15 + r * 0.9, 0.15 + r * 0.9, 0.02);
        opacity(ring, 0.5 * (1 - r) * (k > 0.55 ? 1 : 0));
        break;
      }
    }
  }

  private stepChest(e: Effect, k: number): void {
    const fx = e.chest;
    if (!fx) return;
    const sm = THREE.MathUtils.smoothstep;
    const t = e.t;
    const angle = 1.95 * sm(k, 0, 0.12) * (1 - sm(k, 0.86, 0.96));
    fx.lid.rotation.x = -angle;
    const lining = sm(angle, 0.05, 0.6);
    for (const m of fx.hay) {
      const h = m.userData.h as number;
      m.visible = lining > 0.01;
      m.scale.y = Math.max(0.001, h * lining);
      m.position.y = 0.36 + 0.5 * h * lining;
    }
    const r = sm(k, 0.14, 0.42) * (1 - sm(k, 0.78, 0.9));
    const { item, head, spring, bits } = fx;
    item.visible = r > 0.001;
    for (const m of bits) m.visible = false;
    if (fx.variant === 0) {
      // the duck bobs up and hops; bubbles rise out of the chest
      item.position.set(0, 0.45 + 0.2 * r + 0.08 * r * Math.abs(Math.sin(t * 7)), 0);
      item.rotation.z = Math.sin(t * 7) * 0.12 * r;
      bits.forEach((m, i) => {
        const s = (t * 0.75 + i / bits.length) % 1;
        m.visible = r > 0.2;
        m.position.set(Math.sin(i * 2.1) * 0.28, 0.6 + s * 1.0, Math.cos(i * 1.7) * 0.14);
        m.scale.setScalar(0.05 + 0.04 * (i % 3));
        (m.material as THREE.MeshBasicMaterial).opacity = 0.75 * Math.sin(Math.PI * s) * r;
      });
    } else if (fx.variant === 1) {
      // the spring shoots out and the head rocks on it; confetti bursts
      const stretch = r * 0.62 + 0.05 * r * Math.sin(t * 13);
      item.position.set(0, 0.5, 0);
      spring.forEach((m, i) => m.position.set(0, (i / (spring.length - 1)) * stretch, 0));
      head.position.y = stretch + 0.01;
      head.rotation.set(Math.sin(t * 6) * 0.1 * r, 0, Math.sin(t * 9) * 0.2 * r);
      const burst = sm(k, 0.3, 0.34) * (1 - sm(k, 0.7, 0.86));
      bits.forEach((m, i) => {
        const s = Math.min(1, Math.max(0, (k - 0.3) / 0.4));
        const a = i * 2.4;
        const out = 0.15 + 0.5 * (1 - (1 - s) ** 2);
        m.visible = burst > 0.01;
        m.position.set(Math.cos(a) * out, 0.9 + 0.45 * Math.sin(Math.PI * s * 0.8) * (0.5 + (i % 3) * 0.3) - 0.6 * s * s, Math.sin(a) * out);
        m.scale.setScalar(0.06 * burst);
        m.rotation.set(t * 5 + i, t * 4, 0);
      });
    } else {
      // the cat looks up, wiggles its ears, and hearts float away
      item.position.set(0, 0.4 + 0.24 * r, 0.02);
      head.rotation.set(0, Math.sin(t * 3.2) * 0.35 * r, Math.sin(t * 5) * 0.08 * r);
      bits.forEach((m, i) => {
        const s = (t * 0.6 + i / bits.length) % 1;
        m.visible = r > 0.5;
        m.position.set(Math.sin(i * 2.3 + t) * 0.12 + (i - 1) * 0.14, 0.95 + s * 0.6, 0.05);
        m.scale.setScalar(0.07 + 0.05 * Math.sin(Math.PI * s));
        m.rotation.z = Math.PI / 4;
        (m.material as THREE.MeshBasicMaterial).opacity = 1;
      });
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
    if (e.spot) this.hooks.suppress?.(e.spot, false);
    for (const m of e.parts) {
      if (m instanceof THREE.InstancedMesh) m.dispose();
      (m.material as THREE.Material).dispose();
      if (m.geometry !== this.geo && m.geometry !== this.ball) m.geometry.dispose();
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
    this.ball.dispose();
  }
}
