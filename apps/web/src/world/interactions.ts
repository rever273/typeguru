import * as THREE from "three";
import { blockType } from "@typeguru/core";
import { animParts, chestPartGeometry, shapeGeometry } from "./shapes";
import { motionOf } from "./sky";
import { faceMaterial } from "./textures";
import { sphereSpark } from "./worldLife";
import { explorer } from "./explorer";

/**
 * TG_013 stage 10: small local reactions of real catalog pieces to a click (or tap) while looking around. Purely visual and local: no request,
 * no write, nothing stored. Each effect is a few short-lived meshes around the clicked block, removed when it ends; a block has a cooldown,
 * at most MAX_EFFECTS play at once, and with reduced motion an effect is a brief still glow. Pieces the brief names that the catalog does not
 * have (a cat, a piano, a vending machine) get nothing: see docs/architecture.md.
 */
type InteractionKind = "mailbox" | "lamp" | "wallLamp" | "bell" | "fountain" | "door" | "beam" | "stars" | "rocket" | "globe" | "clock" | "chest" | "torch" | "snowman" | "owl" | "robot" | "egg" | "typewriter" | "gift" | "duck" | "balloon" | "mushroom" | "cactus" | "manhole" | "hydrant"
  | "scooter" | "inkwell" | "streetClock" | "phone" | "vending" | "hourglass" | "gramophone" | "key" | "genie" | "piano" | "carousel" | "armillary" | "crown" | "ring" | "crystal"
  | "swing" | "well" | "fireplace" | "tv" | "honk" | "bicycle" | "birdhouse" | "guitar" | "buoy" | "bed" | "dish" | "cart" | "chimney" | "diogenes" | "rewind";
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
  // D191: every rare piece plays something of its own
  kick_scooter: "scooter",
  inkwell: "inkwell",
  street_clock: "streetClock",
  phone_booth: "phone",
  vending_machine: "vending",
  hourglass: "hourglass",
  gramophone: "gramophone",
  golden_key: "key",
  magic_lamp: "genie",
  grand_piano: "piano",
  carousel: "carousel",
  armillary_sphere: "armillary",
  royal_crown: "crown",
  golden_ring: "ring",
  // D201: a crystal flares up brightly in its own colour
  crystal_purple: "crystal",
  crystal_blue: "crystal",
  crystal_green: "crystal",
  // 2026-12-19 (owner's list): more pieces answer a click
  swing: "swing",
  water_well: "well",
  fireplace: "fireplace",
  wall_tv: "tv",
  car: "honk",
  taxi: "honk",
  van: "honk",
  bicycle: "bicycle",
  birdhouse: "birdhouse",
  wall_guitar: "guitar",
  buoy: "buoy",
  bed: "bed",
  satellite_dish: "dish",
  food_cart: "cart",
  chimney_brick: "chimney",
  chimney_stone: "chimney",
  chimney_dark: "chimney",
  // 2026-12-20 (owner): Diogenes lives in the barrel
  barrel: "diogenes",
  // 2026-12-21 (owner): the bronze stopwatch turns time back
  bronze_stopwatch: "rewind",
};
export const interactionOf = (type: string | undefined): InteractionKind | undefined => (type ? KINDS[type] : undefined);
export const COOLDOWN_MS = 2500;
export const MAX_EFFECTS = 6;
const LENGTH: Record<InteractionKind, number> = { mailbox: 2, lamp: 1.4, wallLamp: 1.4, bell: 2.4, fountain: 2.2, door: 1.8, beam: 5, stars: 2.5, rocket: 2.2, globe: 2.4, clock: 2, chest: 3.6, torch: 1.8, snowman: 2.4, owl: 2.8, robot: 2, egg: 2.4, typewriter: 2, gift: 3.4, duck: 2.6, balloon: 3.2, mushroom: 2.2, cactus: 2.8, manhole: 2.4, hydrant: 2.4,
  scooter: 2.6, inkwell: 3, streetClock: 2.8, phone: 2.6, vending: 2.8, hourglass: 3.2, gramophone: 3.2, key: 3, genie: 3.4, piano: 3, carousel: 3.6, armillary: 3, crown: 3, ring: 3, crystal: 3.4,
  swing: 3.2, well: 3.2, fireplace: 2.6, tv: 2.6, honk: 1.8, bicycle: 2.4, birdhouse: 3.2, guitar: 2.6, buoy: 2.4, bed: 3.2, dish: 2.4, cart: 2.6, chimney: 2.4, diogenes: 4.6, rewind: 5.5 };
/** every kind of reaction (the explorer's notebook counts the ones found) */
export const REACTION_KINDS = Object.keys(LENGTH) as InteractionKind[];
/** pieces drawn in moving parts while they play: the standing block is hidden and its own pieces (same surfaces) stand in for it */
/** the armillary sphere's axis, tilted as in its shape (shapes.ts) */
const ARMILLARY_AXIS = new THREE.Vector3(-Math.sin(0.41), Math.cos(0.41), 0);
const IN_PARTS = new Set<InteractionKind>(["chest", "owl", "bell", "duck", "gift", "balloon", "mushroom", "cactus", "manhole", ...(["scooter", "inkwell", "streetClock", "phone", "vending", "hourglass", "gramophone", "key", "genie", "piano", "carousel", "armillary", "crown", "ring", "swing", "well", "bicycle", "rewind"] as const)]);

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
  kind: InteractionKind | "buildCelebration" | "word";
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

  /** a thin ring (a chime, a ring of sound); its own geometry is disposed with it */
  private ring(e: Effect, color: number, radius: number, x: number, y: number, z: number, opacity = 0.7): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.012, 4, 28), this.mat(color, opacity));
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
    if (kind === "chest") {
      if (this.opens.size > 64) this.opens.clear();
      const count = this.opens.get(key) ?? Math.abs(b.x + 2 * b.z + b.y);
      this.opens.set(key, count + 1);
      e.variant = count % 3;
      explorer.click(`chest:${e.variant}`);
    }
    explorer.click(kind);
    if (IN_PARTS.has(kind)) {
      e.type = b.type;
      e.spot = b;
      this.hooks.suppress?.(b, true);
    }
    if (kind === "crystal") e.type = b.type;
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

  /**
   * the Easter egg "type what you see": the letters of a word typed at them light up one after another, hop and throw a few sparks.
   * Bright copies of the letters over the standing ones (their shared glyph geometry) and one instanced mesh of sparks.
   */
  playWord(cells: readonly Spot[], reduced: boolean): boolean {
    if (this.effects.length >= MAX_EFFECTS || cells.length === 0) return false;
    const group = new THREE.Group();
    const e: Effect = { key: "", kind: "word", group, t: 0, length: reduced ? 1.4 : 1.6 + cells.length * 0.09, still: reduced, parts: [] };
    cells.forEach((c, i) => {
      const t = blockType(c.type);
      if (!t) return;
      const glow = this.mat(new THREE.Color().setHSL((i / cells.length) * 0.8, 1, 0.62).getHex(), 0);
      glow.blending = THREE.AdditiveBlending;
      glow.depthWrite = false;
      glow.transparent = true;
      const m = new THREE.Mesh(shapeGeometry(t), [glow, glow]);
      m.userData.shared = true;
      m.userData.delay = i * 0.09;
      m.position.set(c.x, c.y, c.z);
      m.rotation.y = (c.rot * Math.PI) / 2;
      group.add(m);
      e.parts.push(m);
    });
    const sparks = new THREE.InstancedMesh(this.geo, this.mat(0xfff3b0), Math.min(48, cells.length * 6));
    sparks.frustumCulled = false;
    sparks.visible = !reduced;
    group.add(sparks);
    e.parts.push(sparks);
    this.effects.push(e);
    this.group.add(group);
    this.step(e, 0);
    return true;
  }
  private stepWord(e: Effect): void {
    const sparks = e.parts[e.parts.length - 1] as THREE.InstancedMesh;
    const letters = e.parts.slice(0, -1);
    letters.forEach((m) => {
      const u = e.still ? 0.5 : Math.max(0, Math.min(1, (e.t - (m.userData.delay as number)) / 0.9));
      const hop = e.still ? 0 : Math.sin(Math.PI * Math.min(1, u * 1.6)) * 0.35;
      m.userData.baseY ??= m.position.y;
      m.position.y = (m.userData.baseY as number) + hop;
      m.scale.setScalar(1.02 + hop * 0.15);
      ((m.material as THREE.MeshBasicMaterial[])[0]!).opacity = 0.85 * Math.sin(Math.PI * u) * Math.min(1, (e.length - e.t) / 0.4);
    });
    if (!sparks.visible) return;
    const k = e.t / e.length;
    for (let i = 0; i < sparks.count; i++) {
      const from = letters[i % Math.max(1, letters.length)];
      if (!from) break;
      const a = i * 2.39996;
      const r = 0.25 + k * 1.1;
      this.sparkPose.position.set(from.position.x + Math.cos(a) * r, ((from.userData.baseY as number | undefined) ?? from.position.y) + 0.6 + k * 1.6 * (0.6 + (i % 3) * 0.3), from.position.z + Math.sin(a) * r);
      this.sparkPose.scale.setScalar(0.07 * (1 - k));
      this.sparkPose.updateMatrix();
      sparks.setMatrixAt(i, this.sparkPose.matrix);
    }
    sparks.instanceMatrix.needsUpdate = true;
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
      case "diogenes": {
        // Diogenes of Sinope rises out of his barrel to the waist, bare-chested, a cloth over one shoulder, and holds up his lantern
        // ("I am looking for a man"); everything below the lid stays inside the barrel, hidden by it
        const SKIN = 0xd8a079, SHADE = 0xbf855f, GREY = 0xd9d6cf, CLOTH = 0xe9dfc6;
        const man = new THREE.Group();
        const head = new THREE.Group();
        const arm = new THREE.Group();
        e.group.add(man);
        man.add(head, arm);
        this.part(e, SKIN, 0.27, 0.3, 0.16, 0, 0.15, 0, 1, man);
        this.part(e, SHADE, 0.2, 0.012, 0.005, 0, 0.2, 0.081, 1, man);
        this.part(e, SHADE, 0.012, 0.1, 0.005, 0, 0.09, 0.081, 1, man);
        const cloth = this.part(e, CLOTH, 0.07, 0.4, 0.172, 0.04, 0.15, 0, 1, man);
        cloth.rotation.z = 0.62;
        this.part(e, CLOTH, 0.29, 0.06, 0.175, 0, 0.02, 0, 1, man);
        // the right arm rests on the rim; the left (in `arm`, turning at the shoulder) holds the lantern
        const rest = this.part(e, SKIN, 0.07, 0.2, 0.07, -0.17, 0.12, 0.04, 1, man);
        rest.rotation.z = -0.35;
        arm.position.set(0.17, 0.27, 0);
        this.part(e, SKIN, 0.07, 0.22, 0.07, 0, -0.1, 0, 1, arm);
        this.part(e, SKIN, 0.07, 0.07, 0.2, 0, -0.2, 0.1, 1, arm);
        this.part(e, 0x3a2c1e, 0.012, 0.06, 0.012, 0, -0.18, 0.2, 1, arm);
        this.part(e, 0x5a4632, 0.085, 0.012, 0.085, 0, -0.215, 0.2, 1, arm);
        this.part(e, 0x5a4632, 0.085, 0.012, 0.085, 0, -0.32, 0.2, 1, arm);
        this.part(e, 0xffd36a, 0.07, 0.09, 0.07, 0, -0.268, 0.2, 0.95, arm);
        const glow = this.part(e, 0xffc45a, 0.2, 0.2, 0.2, 0, -0.268, 0.2, 0.3, arm);
        (glow.material as THREE.MeshBasicMaterial).blending = THREE.AdditiveBlending;
        (glow.material as THREE.MeshBasicMaterial).depthWrite = false;
        // the head: bald on top with a grey fringe, bushy brows, a long grey beard
        head.position.set(0, 0.3, 0);
        this.part(e, SKIN, 0.17, 0.18, 0.17, 0, 0.1, 0, 1, head);
        this.part(e, GREY, 0.18, 0.08, 0.04, 0, 0.12, -0.075, 1, head);
        for (const x of [-0.085, 0.085]) this.part(e, GREY, 0.02, 0.07, 0.14, x, 0.11, -0.01, 1, head);
        for (const x of [-0.04, 0.04]) {
          this.part(e, 0x2a2420, 0.025, 0.025, 0.01, x, 0.12, 0.086, 1, head);
          this.part(e, GREY, 0.05, 0.016, 0.012, x, 0.145, 0.088, 1, head);
        }
        this.part(e, SHADE, 0.03, 0.04, 0.03, 0, 0.09, 0.095, 1, head);
        this.part(e, GREY, 0.16, 0.09, 0.05, 0, 0.03, 0.08, 1, head);
        this.part(e, GREY, 0.12, 0.1, 0.045, 0, -0.04, 0.085, 1, head);
        this.part(e, GREY, 0.07, 0.06, 0.04, 0, -0.1, 0.09, 1, head);
        man.position.y = e.still ? 0.62 : -0.1;
        e.group.userData.diogenes = { man, head, arm, glow };
        break;
      }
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
      case "scooter":
        // the bell on the handlebar rings, and dust puffs from the wheels as it rolls
        for (let i = 0; i < 2; i++) this.ring(e, 0xffe28a, 0.06, 0.2, 0.9, 0.25);
        for (let i = 0; i < 4; i++) this.part(e, 0xd9cfbf, 0.07, 0.07, 0.07, 0, 0.05, 0, 0.6);
        break;
      case "inkwell":
        // the quill writes in the air: a trail of ink dots follows its tip
        for (let i = 0; i < 12; i++) this.part(e, 0x26305a, 0.03, 0.03, 0.03, 0, -5, 0, 0.9);
        break;
      case "rewind":
        // time runs backwards: ripples close in on the hub instead of spreading, and pale sparks spiral back into it, on both faces
        for (let i = 0; i < 4; i++) this.ring(e, 0x6fc3ff, 0.25, 0, 0.47, (i % 2 ? -1 : 1) * 0.075, 0);
        for (let i = 0; i < 12; i++) this.part(e, i % 3 ? 0x8fd0ff : 0xffd36a, 0.035, 0.035, 0.012, 0, 0.47, 0, 0.9);
        break;
      case "streetClock":
        // it chimes when the hands come round
        for (let i = 0; i < 3; i++) this.ring(e, 0xffd966, 0.2, 0, 0.77, 0);
        break;
      case "phone":
        // the signs flash and rings of sound spread from the roof
        for (const [w, d, x, z] of [[0.54, 0.03, 0, 0.33], [0.54, 0.03, 0, -0.33], [0.03, 0.54, 0.33, 0], [0.03, 0.54, -0.33, 0]] as const)
          this.part(e, 0xfff3b0, w, 0.09, d, x, 0.84, z, 0.6);
        for (let i = 0; i < 3; i++) this.ring(e, 0xffffff, 0.3, 0, 1.02, 0);
        break;
      case "vending": {
        // the window lights up, a can drops to the tray and pops out
        this.part(e, 0xfff6d0, 0.43, 0.59, 0.01, -0.09, 0.61, 0.285, 0.4);
        const can = this.part(e, 0xd8343a, 0.07, 0.12, 0.07, 0, -5, 0);
        this.part(e, 0xf4f4f4, 1.04, 0.2, 1.04, 0, 0.45, 0, 1, can);
        break;
      }
      case "hourglass":
        // sand motes spin round it as it turns over
        for (let i = 0; i < 10; i++) this.part(e, i % 2 ? 0xe8cf8a : 0xfff0b8, 0.035, 0.035, 0.035, 0, -5, 0);
        break;
      case "gramophone":
      case "piano":
      case "carousel":
      case "guitar":
        // notes float up from the horn, the lid, the canopy or the strings
        for (let i = 0; i < 6; i++) {
          // a note head and its stem (the stem is sized in the head's units)
          const note = this.part(e, i % 4 ? 0x1e1e22 : 0xd9a520, 0.06, 0.05, 0.02, 0, -5, 0, 0.95);
          this.part(e, i % 4 ? 0x1e1e22 : 0xd9a520, 0.15, 1.8, 0.6, 0.42, 0.95, 0, 0.95, note);
        }
        break;
      case "key":
      case "crown":
      case "ring":
        // golden sparkles
        for (let i = 0; i < 10; i++) this.part(e, i % 3 ? 0xffe27a : 0xffffff, 0.04, 0.04, 0.04, 0, -5, 0);
        break;
      case "genie":
        // magic sparkles spiral out of the spout, and a puff of smoke
        for (let i = 0; i < 12; i++) this.part(e, i % 2 ? 0xd8b8ff : 0x8af4ff, 0.04, 0.04, 0.04, 0, -5, 0);
        {
          const puff = new THREE.Mesh(this.ball, this.mat(0xb48aff, 0.35));
          puff.position.set(0.38, 0.95, 0);
          e.group.add(puff);
          e.parts.push(puff);
        }
        break;
      case "armillary":
        // little stars circle the sphere
        for (let i = 0; i < 6; i++) this.part(e, 0xfff3a8, 0.04, 0.04, 0.04, 0, -5, 0);
        break;
      case "torch":
        // a warm flare round the flame and sparks that fly up from it
        this.part(e, 0xffb347, 0.3, 0.34, 0.3, 0, 0.78, 0, 0.5);
        for (let i = 0; i < 7; i++) this.part(e, i % 2 ? 0xffd45e : 0xff7a1f, 0.04, 0.04, 0.04, 0, 0.8, 0);
        break;
      case "crystal": {
        // D201: the shards themselves light up (a bright copy over them), a glow and a halo round them, a pool of light on the ground and
        // sparkles that spiral up, all in the crystal's own colour
        const t = e.type ? blockType(e.type) : undefined;
        // the catalog colours are pale, and pale light added to a sunny ground turns white: the glow uses the same hue at full saturation,
        // and only the small bright parts add light; the halo and the pool tint what is behind them instead
        const hsl = { h: 0, s: 0, l: 0 };
        new THREE.Color(t?.faces[0]?.c ?? "#c08aff").getHSL(hsl);
        const colour = new THREE.Color().setHSL(hsl.h, 1, 0.5);
        const bright = new THREE.Color().setHSL(hsl.h, 1, 0.68).getHex();
        const glow = (m: THREE.Mesh, opacity: number, add = true) => {
          const mat = m.material as THREE.MeshBasicMaterial;
          mat.transparent = true;
          mat.depthWrite = false;
          if (add) mat.blending = THREE.AdditiveBlending;
          mat.opacity = opacity;
          return m;
        };
        if (t) {
          const shards = new THREE.Mesh(shapeGeometry(t), [this.mat(bright, 0.9), this.mat(0x000000, 0)]);
          for (const m of shards.material as THREE.MeshBasicMaterial[]) {
            m.transparent = true;
            m.depthWrite = false;
          }
          (shards.material as THREE.MeshBasicMaterial[])[1]!.visible = false;
          shards.userData.shared = true;
          e.group.add(shards);
          e.parts.push(shards);
        }
        for (const [r, o, add] of [[0.28, 0.3, true], [0.6, 0.16, false]] as const) {
          const m = glow(new THREE.Mesh(this.ball, this.mat(colour.getHex())), o, add);
          m.scale.setScalar(r);
          m.position.set(0, 0.42, 0);
          e.group.add(m);
          e.parts.push(m);
        }
        const pool = glow(new THREE.Mesh(new THREE.CircleGeometry(0.9, 24).rotateX(-Math.PI / 2), this.mat(colour.getHex())), 0.35, false);
        pool.position.y = 0.02;
        e.group.add(pool);
        e.parts.push(pool);
        for (let i = 0; i < 14; i++) glow(this.part(e, i % 3 ? bright : 0xffffff, 0.045, 0.045, 0.045, 0, 0.5, 0), 0.95);
        break;
      }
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
      case "well":
        // drops fall from the bucket as it comes up
        for (let i = 0; i < 8; i++) this.part(e, i % 2 ? 0x8fd4ff : 0xdff4ff, 0.03, 0.03, 0.03, 0, -5, 0, 0.9);
        break;
      case "fireplace":
        // the fire flares up, sparks fly up the chimney and a puff of smoke rolls out under the mantel
        this.part(e, 0xffb347, 0.42, 0.34, 0.26, 0, 0.2, -0.17, 0.45);
        for (let i = 0; i < 8; i++) this.part(e, i % 2 ? 0xffd45e : 0xff7a1f, 0.03, 0.03, 0.03, 0, -5, 0);
        for (let i = 0; i < 2; i++) this.part(e, 0x8a8580, 0.12, 0.12, 0.12, 0, -5, 0, 0.5);
        break;
      case "tv": {
        // the screen flashes white, then shows colour bars that roll, then a bright line closes it
        this.part(e, 0xffffff, 0.78, 0.42, 0.004, 0, 0.55, -0.441, 0.9);
        const bars = [0xffffff, 0xf2e94a, 0x4ae8f2, 0x4ad86a, 0xe84ad8, 0xe84a4a];
        bars.forEach((c, i) => this.part(e, c, 0.13, 0.42, 0.004, -0.325 + i * 0.13, 0.55, -0.44, 0.95));
        break;
      }
      case "honk":
        // the headlights flash, rings of the horn spread ahead and a puff of exhaust comes out behind
        for (const z of [-0.165, 0.165]) this.part(e, 0xfff6c8, 0.08, 0.09, 0.12, 0.5, 0.255, z, 0.8);
        for (let i = 0; i < 3; i++) this.ring(e, 0xffffff, 0.16, 0.55, 0.3, 0, 0.7);
        for (let i = 0; i < 3; i++) this.part(e, 0xd8d6d2, 0.08, 0.08, 0.08, -0.5, 0.14, 0.15, 0.6);
        break;
      case "bicycle":
        // the bell on the handlebar rings
        for (let i = 0; i < 2; i++) this.ring(e, 0xffe28a, 0.06, 0.2, 0.6, 0.13);
        break;
      case "birdhouse": {
        // a little bird hops out of the round door, flies a loop in front of the house and slips back in
        const bird = new THREE.Group();
        e.group.add(bird);
        this.part(e, 0x5a8fd6, 0.07, 0.06, 0.1, 0, 0, 0, 1, bird);
        this.part(e, 0x5a8fd6, 0.055, 0.055, 0.055, 0, 0.04, 0.05, 1, bird);
        this.part(e, 0xff9a2a, 0.02, 0.02, 0.035, 0, 0.035, 0.09, 1, bird);
        this.part(e, 0xf2e8d8, 0.05, 0.03, 0.06, 0, -0.012, 0.01, 1, bird);
        for (const s of [-1, 1]) this.part(e, 0x3f6fb6, 0.09, 0.01, 0.06, s * 0.07, 0.01, 0, 1, bird).userData.wing = s;
        for (let i = 0; i < 2; i++) this.part(e, 0xffd36a, 0.05, 0.05, 0.05, 0, -5, 0, 0.9);
        break;
      }
      case "buoy":
        // its light flashes and the rings of its bell spread over the water
        this.part(e, 0xfff1b8, 0.24, 0.2, 0.24, 0, 1.35, 0, 0.6);
        for (let i = 0; i < 3; i++) this.ring(e, 0xffffff, 0.3, 0, 0.88, 0, 0.6);
        break;
      case "bed":
        // three Zs float up from the pillow
        for (let i = 0; i < 3; i++) {
          const z = new THREE.Group();
          e.group.add(z);
          this.part(e, 0x5b6fd6, 1, 0.18, 0.18, 0, 0.5, 0, 1, z);
          this.part(e, 0x5b6fd6, 1, 0.18, 0.18, 0, -0.5, 0, 1, z);
          this.part(e, 0x5b6fd6, 1.2, 0.18, 0.18, 0, 0, 0, 1, z).rotation.z = Math.atan2(1, 1);
        }
        break;
      case "dish": {
        // rings of signal leave the dish along its axis
        const axis = new THREE.Vector3(-Math.sin(0.9), Math.cos(0.9), 0);
        for (let i = 0; i < 4; i++) this.ring(e, 0x8af4ff, 0.2, 0, 0.58, -0.25, 0.7).quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis);
        break;
      }
      case "cart":
        // steam rises from the food under the canopy
        for (let i = 0; i < 5; i++) this.part(e, 0xf4f4f0, 0.1, 0.1, 0.1, 0, -5, 0, 0.5);
        break;
      case "chimney":
        // a big burst of smoke
        for (let i = 0; i < 6; i++) this.part(e, 0xdcdad6, 0.2, 0.2, 0.2, 0, -5, 0, 0.6);
        break;
      case "typewriter":
        // keys jump up one after another, and the bell rings
        for (let i = 0; i < 6; i++) this.part(e, 0xf8f8f4, 0.06, 0.04, 0.06, -0.25 + i * 0.1, 0.16, 0.1);
        this.part(e, 0xffd966, 1, 1, 1, 0.3, 0.4, -0.2, 0.5);
        break;
      // these are drawn where they start: the swing by the block's own parts, a celebration and a word by their methods
      case "swing":
      case "buildCelebration":
      case "word":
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
    if (e.kind === "word") {
      this.stepWord(e);
      return;
    }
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
      if (e.kind === "crystal") p.slice(4).forEach((m) => (m.visible = false));
      return;
    }
    switch (e.kind) {
      case "diogenes": {
        const D = e.group.userData.diogenes as { man: THREE.Group; head: THREE.Group; arm: THREE.Group; glow: THREE.Mesh };
        // out (ease) in the first sixth, looking about with the lantern raised, back down in the last sixth
        const up = k < 0.17 ? 1 - (1 - k / 0.17) ** 3 : k > 0.83 ? 1 - ((k - 0.83) / 0.17) ** 2 : 1;
        D.man.position.y = -0.1 + 0.72 * up + Math.sin(e.t * 3) * 0.006 * up;
        const look = k > 0.17 && k < 0.83 ? (k - 0.17) / 0.66 : 0;
        D.head.rotation.y = Math.sin(look * Math.PI * 2) * 0.6;
        D.head.rotation.x = -0.12 * Math.sin(look * Math.PI);
        D.arm.rotation.x = -1.1 * Math.min(1, look * 5) * Math.min(1, (1 - look) * 5);
        D.arm.rotation.y = Math.sin(look * Math.PI * 2) * 0.4;
        const flame = 0.3 + 0.08 * Math.sin(e.t * 17) + 0.05 * Math.sin(e.t * 29);
        opacity(D.glow, flame * Math.min(1, look * 6));
        D.glow.scale.setScalar(0.2 + 0.03 * Math.sin(e.t * 13));
        break;
      }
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
      case "scooter": {
        const R = e.rep ?? {};
        // it rolls forward and back, its wheels turning with it; the bell rings at the start
        const d = 0.2 * Math.sin(2 * Math.PI * k) * (1 - 0.3 * k);
        if (R.base) {
          R.base.position.z = d;
          R.base.rotation.x = -0.03 * Math.cos(2 * Math.PI * k) * Math.sin(Math.PI * k);
        }
        for (const w of [R.wheelBack, R.wheelFront]) if (w) w.rotation.x = d / 0.075;
        const rings = p.slice(0, 2);
        rings.forEach((m, i) => {
          const r = Math.min(1, Math.max(0, (k - i * 0.08) / 0.3));
          m.visible = r > 0 && r < 1;
          m.position.z = 0.25 + d;
          m.scale.setScalar(1 + r * 2.5);
          m.rotation.y = Math.PI / 2;
          opacity(m, 0.7 * (1 - r));
        });
        p.slice(2).forEach((m, i) => {
          const s = (k * 2 + i / 4) % 1;
          m.position.set((i % 2 ? 1 : -1) * (0.05 + s * 0.12), 0.04 + s * 0.12, (i < 2 ? -0.36 : 0.33) + d - Math.sign(Math.cos(2 * Math.PI * k)) * s * 0.1);
          m.scale.setScalar(0.05 + s * 0.08);
          opacity(m, 0.5 * (1 - s) * Math.min(1, fade * 3));
        });
        break;
      }
      case "inkwell": {
        const R = e.rep ?? {};
        const sm = THREE.MathUtils.smoothstep;
        // the quill rises out of the ink, writes a few loops in the air and dips back
        const up = sm(k, 0, 0.15) * (1 - sm(k, 0.82, 0.96));
        const write = sm(k, 0.18, 0.28) * (1 - sm(k, 0.7, 0.8));
        const tip = (t: number) => [0.01 + 0.1 * Math.sin(t * 7) * write, 0.38 + 0.32 * up + 0.05 * Math.sin(t * 14) * write, 0.12 * up] as const;
        if (R.quill) {
          const [x, y, z] = tip(e.t);
          R.quill.position.set(x, y, z);
          R.quill.rotation.z = -0.35 * up + 0.15 * Math.sin(e.t * 7) * write;
        }
        p.forEach((m, i) => {
          const [x, y, z] = tip(e.t - i * 0.05);
          m.visible = write > 0.3;
          m.position.set(x, y - 0.02, z);
          opacity(m, 0.9 * (1 - i / p.length) * write);
        });
        break;
      }
      case "rewind": {
        const R = e.rep ?? {};
        // the hands go back exactly 24 hours (anticlockwise: the minute hand 24 turns, the hour hand 2), slowly at first, then fast,
        // and end where they started, so the standing piece takes over with no jump
        const back = 2 * Math.PI * 24 * THREE.MathUtils.smootherstep(k, 0.04, 0.92);
        if (R.minute) R.minute.rotation.z = back;
        if (R.hour) R.hour.rotation.z = back / 12;
        // the stopwatch trembles a little while time flows the wrong way
        if (R.base) R.base.rotation.z = 0.025 * Math.sin(e.t * 40) * Math.sin(Math.PI * k);
        const flow = Math.sin(Math.PI * k);
        p.slice(0, 4).forEach((m, i) => {
          const r = 1 - ((k * 2.5 + i / 4) % 1);
          m.scale.setScalar(0.25 + r * 2.4);
          opacity(m, 0.85 * (1 - r) * flow);
        });
        p.slice(4).forEach((m, i) => {
          const u = (k * 1.6 + i / 12) % 1;
          const a = i * 0.52 + u * 5;
          const r = 0.62 * (1 - u);
          m.position.set(Math.sin(a) * r, 0.47 + Math.cos(a) * r, (i % 2 ? -1 : 1) * 0.085);
          m.rotation.z = -a;
          opacity(m, 0.9 * u * flow);
        });
        break;
      }
      case "streetClock": {
        const R = e.rep ?? {};
        // the hands race round three hours and the clock chimes as they stop
        const spin = THREE.MathUtils.smoothstep(k, 0, 0.7);
        if (R.minute) R.minute.rotation.z = -2 * Math.PI * 3 * spin;
        if (R.hour) R.hour.rotation.z = (-2 * Math.PI * 3 * spin) / 12;
        p.forEach((m, i) => {
          const r = Math.min(1, Math.max(0, (k - 0.66 - i * 0.08) / 0.3));
          m.visible = r > 0 && r < 1;
          m.scale.setScalar(1 + r * 2.2);
          opacity(m, 0.7 * (1 - r));
        });
        break;
      }
      case "phone": {
        const R = e.rep ?? {};
        // the telephone rings three times: it rattles, the signs flash and rings of sound spread
        const ringing = Math.sin(2 * Math.PI * 3 * k) > 0 && k < 0.92;
        if (R.phone) {
          R.phone.rotation.z = ringing ? 0.2 * Math.sin(e.t * 60) : 0;
          R.phone.position.y = 0.525 + (ringing ? 0.008 * Math.abs(Math.sin(e.t * 60)) : 0);
        }
        p.slice(0, 4).forEach((m) => opacity(m, ringing ? 0.65 : 0.12));
        p.slice(4).forEach((m, i) => {
          const r = (k * 3 + i / 3) % 1;
          m.rotation.x = Math.PI / 2;
          m.scale.setScalar(1 + r * 2);
          opacity(m, 0.6 * (1 - r) * fade);
        });
        break;
      }
      case "vending": {
        const R = e.rep ?? {};
        const sm = THREE.MathUtils.smoothstep;
        // a thump, the window lights up, a can drops to the tray, then pops out onto the ground
        if (R.base) R.base.rotation.z = k < 0.3 ? 0.03 * Math.sin(k * 60) * Math.exp(-10 * k) : 0;
        opacity(p[0]!, (0.25 + 0.25 * Math.sin(e.t * 12)) * fade);
        const can = p[1]!;
        const drop = sm(k, 0.12, 0.34);
        const out = sm(k, 0.42, 0.7);
        can.visible = k > 0.1 && k < 0.95;
        if (out <= 0) can.position.set(-0.1, 0.62 - 0.46 * drop * drop, 0.3);
        else can.position.set(-0.1 + 0.1 * out, 0.16 + 0.35 * Math.sin(Math.PI * out) - 0.1 * out, 0.3 + 0.32 * out);
        can.rotation.set(out * Math.PI * 3, 0, out * 0.6);
        break;
      }
      case "hourglass": {
        const R = e.rep ?? {};
        // it hops and turns over once; sand motes spin round it
        const flip = THREE.MathUtils.smoothstep(k, 0.05, 0.45);
        if (R.base) {
          R.base.rotation.x = 2 * Math.PI * flip;
          R.base.position.y = 0.5 + 0.18 * Math.sin(Math.PI * flip);
        }
        p.forEach((m, i) => {
          const s = (k * 1.2 + i / p.length) % 1;
          const a = i * 2.4 + e.t * 3;
          m.visible = k > 0.15 && k < 0.95;
          m.position.set(Math.cos(a) * (0.32 + 0.1 * s), 0.1 + s * 0.9, Math.sin(a) * (0.32 + 0.1 * s));
          m.scale.setScalar(0.035 * Math.sin(Math.PI * s));
        });
        break;
      }
      case "gramophone":
      case "piano":
      case "carousel":
      case "guitar": {
        const R = e.rep ?? {};
        const env = Math.sin(Math.PI * k) ** 0.5;
        if (e.kind === "gramophone") {
          // the record turns and the box bobs to the beat
          if (R.record) R.record.rotation.y = -e.t * 9 * Math.min(1, k * 6);
          if (R.base) R.base.scale.y = 1 + 0.02 * Math.abs(Math.sin(e.t * 8)) * env;
        } else if (e.kind === "piano") {
          // the lid bounces to the music
          if (R.lid) R.lid.rotation.z = 0.1 * Math.abs(Math.sin(e.t * 7)) * env;
        } else if (e.kind === "carousel") {
          // the ride turns one and a half times, the horses going up and down their poles
          const spin = THREE.MathUtils.smoothstep(k, 0, 1);
          if (R.base) R.base.rotation.y = 2 * Math.PI * 1.5 * spin;
          for (let i = 0; i < 4; i++) {
            const h = R[`horse${i}`];
            if (h) h.position.y = 0.3 + (i % 2) * 0.08 + 0.06 * Math.sin(e.t * 7 + (i * Math.PI) / 2) * env;
          }
        }
        // the notes rise from the horn's mouth, over the lid or round the canopy
        const from = e.kind === "gramophone" ? [0.07, 0.72, 0.16] : e.kind === "piano" ? [0, 0.8, 0] : e.kind === "guitar" ? [0, 0.4, -0.36] : [0, 0.95, 0];
        p.forEach((m, i) => {
          if (i % 2) return;
          const n = i / 2;
          const s = Math.min(1, Math.max(0, (k * 1.3 - n * 0.12)));
          const a = n * 2.1 + (e.kind === "carousel" ? e.t : 0);
          const spread = e.kind === "carousel" ? 0.5 : 0.15;
          m.visible = s > 0 && s < 1;
          m.position.set(from[0]! + Math.cos(a) * spread * (0.5 + s) + 0.05 * Math.sin(s * 10), from[1]! + s * 0.7, from[2]! + Math.sin(a) * spread * (0.5 + s));
          m.rotation.z = 0.3 * Math.sin(s * 8);
          opacity(m, Math.sin(Math.PI * s));
          opacity(p[i + 1]!, Math.sin(Math.PI * s));
        });
        break;
      }
      case "key":
      case "crown":
      case "ring": {
        const R = e.rep ?? {};
        const sm = THREE.MathUtils.smoothstep;
        let centre: readonly [number, number, number] = [0, 0.9, 0];
        if (e.kind === "key") {
          // the key rises off its cushion and turns four quarter turns, as in a lock, with a sparkle at each click
          const lift = sm(k, 0, 0.18) * (1 - sm(k, 0.8, 0.97));
          let turn = 0;
          for (let i = 0; i < 4; i++) turn += sm(k, 0.2 + i * 0.13, 0.27 + i * 0.13);
          if (R.key) {
            R.key.position.y = 0.29 + 0.25 * lift;
            R.key.rotation.x = (Math.PI / 2) * turn;
          }
          centre = [0.24, 0.29 + 0.25 * lift, 0];
        } else if (e.kind === "crown") {
          // the crown rises off its cushion, turns round once and settles back
          const lift = sm(k, 0, 0.2) * (1 - sm(k, 0.75, 0.95));
          if (R.crown) {
            R.crown.position.y = 0.16 + 0.3 * lift;
            R.crown.rotation.y = 2 * Math.PI * sm(k, 0.15, 0.8);
          }
          centre = [0, 0.5 + 0.3 * lift, 0];
        } else {
          // the ring spins twice on its stand and its diamond flashes
          if (R.ring) {
            R.ring.rotation.y = 2 * Math.PI * 2 * sm(k, 0, 0.9);
            R.ring.position.y = 0.49 + 0.06 * Math.sin(Math.PI * k);
          }
          centre = [0, 0.97 + 0.06 * Math.sin(Math.PI * k), 0];
        }
        p.forEach((m, i) => {
          const s = (k * 2 + i / p.length) % 1;
          const a = i * 2.4;
          const r = 0.08 + 0.3 * s;
          m.visible = k > 0.12 && k < 0.92;
          m.position.set(centre[0] + Math.cos(a) * r, centre[1] + 0.25 * s - 0.1, centre[2] + Math.sin(a) * r);
          m.rotation.set(0, 0, Math.PI / 4);
          m.scale.setScalar(0.05 * Math.sin(Math.PI * s));
        });
        break;
      }
      case "genie": {
        const R = e.rep ?? {};
        const sm = THREE.MathUtils.smoothstep;
        // the lamp is rubbed (it wobbles), the wisp swells and sways, sparkles spiral up and a puff of smoke rises
        if (R.lamp) R.lamp.rotation.z = 0.12 * Math.sin(e.t * 16) * (1 - sm(k, 0.25, 0.35));
        const grow = sm(k, 0.25, 0.5) * (1 - sm(k, 0.82, 0.98));
        if (R.wisp) {
          R.wisp.scale.setScalar(1 + 1.1 * grow);
          R.wisp.rotation.z = 0.25 * Math.sin(e.t * 3) * grow;
        }
        p.slice(0, 12).forEach((m, i) => {
          const s = (k * 1.4 + i / 12) % 1;
          const a = s * 9 + i;
          m.visible = grow > 0.05;
          m.position.set(0.4 + Math.cos(a) * 0.18 * s, 0.45 + s * 0.9, Math.sin(a) * 0.18 * s);
          m.rotation.z = Math.PI / 4;
          m.scale.setScalar(0.045 * Math.sin(Math.PI * s) * grow);
        });
        const puff = p[12]!;
        puff.scale.setScalar(0.05 + 0.25 * grow);
        puff.position.y = 0.95 + 0.25 * grow;
        opacity(puff, 0.35 * grow);
        break;
      }
      case "armillary": {
        const R = e.rep ?? {};
        // the rings turn twice about the tilted axis; little stars circle them
        const angle = 2 * Math.PI * 2 * THREE.MathUtils.smoothstep(k, 0, 0.95);
        if (R.sphere) R.sphere.quaternion.setFromAxisAngle(ARMILLARY_AXIS, angle);
        p.forEach((m, i) => {
          const a = e.t * 2 + (i * Math.PI) / 3;
          m.position.set(Math.cos(a) * 0.45, 0.62 + 0.12 * Math.sin(a * 2 + i), Math.sin(a) * 0.45);
          m.rotation.z = Math.PI / 4;
          m.scale.setScalar(0.045 * (0.6 + 0.4 * Math.sin(e.t * 9 + i)) * Math.min(1, fade * 3));
        });
        break;
      }
      case "crystal": {
        // a quick flare, a bright shimmer while it lasts, then a slow fade
        const rise = Math.min(1, k / 0.12);
        const glowing = rise * (k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3);
        const shimmer = 0.85 + 0.15 * Math.sin(e.t * 9);
        const [shards, core, halo, pool, ...sparks] = p;
        if (shards && Array.isArray(shards.material)) for (const m of shards.material) m.opacity = 0.9 * glowing * shimmer;
        if (core) {
          core.scale.setScalar(0.28 + 0.05 * Math.sin(e.t * 7));
          opacity(core, 0.32 * glowing * shimmer);
        }
        if (halo) {
          halo.scale.setScalar(0.45 + 0.3 * rise + 0.05 * Math.sin(e.t * 4));
          opacity(halo, 0.3 * glowing);
        }
        if (pool) {
          pool.scale.setScalar(0.6 + 0.4 * rise);
          opacity(pool, 0.4 * glowing);
        }
        sparks.forEach((m, i) => {
          const s = (k * 1.8 + i / sparks.length) % 1;
          const a = i * 2.4 + e.t * 2.2;
          const r = 0.18 + 0.3 * s;
          m.position.set(Math.cos(a) * r, 0.3 + s * 1.1, Math.sin(a) * r);
          m.scale.setScalar(0.05 * (1 - s) * Math.min(1, glowing * 3));
        });
        break;
      }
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
      case "swing": {
        // the seat swings out high and the swing dies away
        const R = e.rep ?? {};
        if (R.seat) R.seat.rotation.x = 0.75 * Math.sin(2 * Math.PI * 1.6 * k) * (1 - k) ** 1.2 * Math.min(1, k * 8);
        break;
      }
      case "well": {
        // the winch turns, the bucket comes up full and goes back down, dripping
        const R = e.rep ?? {};
        const up = 0.16 * Math.sin(Math.PI * THREE.MathUtils.smoothstep(k, 0.05, 0.95));
        if (R.winch) R.winch.rotation.x = up / 0.03;
        if (R.bucket) R.bucket.position.y = 0.5 + up;
        if (R.rope) R.rope.scale.y = Math.max(0.05, (0.19 - up) / 0.19);
        p.forEach((m, i) => {
          const s = (k * 3 + i / p.length) % 1;
          m.visible = up > 0.05;
          m.position.set(Math.sin(i * 2.3) * 0.04, 0.46 + up - s * (0.08 + up), Math.cos(i * 1.9) * 0.04);
          opacity(m, 0.9 * (1 - s));
        });
        break;
      }
      case "fireplace": {
        opacity(p[0]!, (0.3 + 0.2 * Math.sin(e.t * 17) * Math.sin(e.t * 7)) * fade);
        p[0]!.scale.y = 0.34 * (1 + 0.25 * Math.sin(e.t * 13));
        p.slice(1, 9).forEach((m, i) => {
          const s = (k * 2.2 + i / 8) % 1;
          m.position.set(Math.sin(i * 2.7 + s * 4) * 0.12, 0.2 + s * 0.32, -0.2 + Math.cos(i * 1.3) * 0.05);
          m.visible = k < 0.9;
          m.scale.setScalar(0.03 * (1 - s));
        });
        p.slice(9).forEach((m, i) => {
          const s = Math.min(1, Math.max(0, (k - 0.2 - i * 0.15) / 0.6));
          m.visible = s > 0 && s < 1;
          m.position.set((i - 0.5) * 0.15, 0.5 + s * 0.15, 0.05 + s * 0.35);
          m.scale.setScalar(0.1 + 0.2 * s);
          opacity(m, 0.45 * (1 - s));
        });
        break;
      }
      case "tv": {
        const on = THREE.MathUtils.smoothstep(k, 0.05, 0.15);
        opacity(p[0]!, 0.9 * (1 - on) * (k < 0.15 ? 1 : 0) + (k > 0.9 ? 0.9 * Math.sin(Math.PI * (k - 0.9) / 0.1) : 0));
        p[0]!.scale.y = k > 0.9 ? 0.42 * (1 - (k - 0.9) / 0.1) + 0.01 : 0.42;
        p.slice(1).forEach((m, i) => {
          m.visible = k > 0.12 && k < 0.9;
          // the bars roll sideways once, slowly
          const x = (((-0.325 + i * 0.13 + 0.39 + k * 0.4) % 0.78) + 0.78) % 0.78 - 0.39;
          m.position.x = x;
          opacity(m, 0.9);
        });
        break;
      }
      case "honk": {
        const flash = (Math.sin(2 * Math.PI * 2 * k) > 0 && k < 0.7) ? 1 : 0;
        p.slice(0, 2).forEach((m) => opacity(m, 0.85 * flash));
        p.slice(2, 5).forEach((m, i) => {
          const r = Math.min(1, Math.max(0, (k - i * 0.12) / 0.5));
          m.visible = r > 0 && r < 1;
          m.rotation.y = Math.PI / 2;
          m.position.x = 0.55 + r * 0.3;
          m.scale.setScalar(1 + r * 2);
          opacity(m, 0.7 * (1 - r));
        });
        p.slice(5).forEach((m, i) => {
          const s = Math.min(1, Math.max(0, (k - i * 0.1) / 0.7));
          m.visible = s > 0 && s < 1;
          m.position.set(-0.52 - s * 0.35, 0.14 + s * 0.2, 0.15 + Math.sin(i * 2) * 0.05);
          m.scale.setScalar(0.06 + 0.16 * s);
          opacity(m, 0.55 * (1 - s));
        });
        break;
      }
      case "bicycle": {
        // it rolls ahead and back, its wheels turning; the bell rings at the start
        const R = e.rep ?? {};
        const d = 0.18 * Math.sin(2 * Math.PI * k) * (1 - 0.3 * k);
        if (R.base) R.base.position.x = d;
        for (const w of [R.wheelBack, R.wheelFront]) if (w) w.rotation.z = -d / 0.19;
        p.forEach((m, i) => {
          const r = Math.min(1, Math.max(0, (k - i * 0.08) / 0.3));
          m.visible = r > 0 && r < 1;
          m.position.x = 0.2 + d;
          m.scale.setScalar(1 + r * 2.5);
          opacity(m, 0.7 * (1 - r));
        });
        break;
      }
      case "birdhouse": {
        // out of the door, a loop ahead of the house, back in
        const sm = THREE.MathUtils.smoothstep;
        const out = sm(k, 0.05, 0.25) * (1 - sm(k, 0.8, 0.97));
        const a = 2 * Math.PI * sm(k, 0.25, 0.8);
        const bird = p[0]!.parent!;
        bird.visible = k > 0.04 && k < 0.97;
        bird.position.set(0.22 * Math.sin(a) * out, 0.58 + 0.12 * (1 - Math.cos(a)) * out * 0.5 + 0.05 * out, -0.1 + 0.32 * out);
        bird.rotation.y = a > 0 && a < 2 * Math.PI ? Math.cos(a) * 0.9 : 0;
        const flap = Math.sin(e.t * 40) * 0.8 * out;
        p.slice(4, 6).forEach((m) => (m.rotation.z = (m.userData.wing as number) * flap));
        p.slice(6).forEach((m, i) => {
          const s = Math.min(1, Math.max(0, (k - 0.3 - i * 0.2) / 0.4));
          m.visible = s > 0 && s < 1;
          m.position.set(0.1 + 0.1 * i, 0.8 + s * 0.3, 0.1);
          m.scale.setScalar(0.05 * Math.sin(Math.PI * s));
        });
        break;
      }
      case "buoy": {
        opacity(p[0]!, (Math.sin(2 * Math.PI * 3 * k) > 0 ? 0.7 : 0.1) * fade);
        p.slice(1).forEach((m, i) => {
          const r = (k * 1.5 + i / 3) % 1;
          m.rotation.x = Math.PI / 2;
          m.scale.setScalar(1 + r * 3);
          opacity(m, 0.55 * (1 - r) * fade);
        });
        break;
      }
      case "bed":
        p.forEach((m, i) => {
          if (i % 3) return;
          const z = m.parent!;
          const s = Math.min(1, Math.max(0, (k - (i / 3) * 0.22) / 0.6));
          z.visible = s > 0 && s < 1;
          z.position.set(0.1 + 0.15 * s + 0.04 * Math.sin(s * 9), 0.5 + s * 0.6, -0.3 + 0.1 * s);
          z.scale.setScalar(0.05 + 0.06 * s);
          z.rotation.y = -0.3;
          for (const part of z.children) opacity(part as THREE.Mesh, Math.sin(Math.PI * s));
        });
        break;
      case "dish":
        p.forEach((m, i) => {
          const r = Math.min(1, Math.max(0, (k * 1.4 - i * 0.18)));
          m.visible = r > 0 && r < 1;
          m.position.set(-Math.sin(0.9) * r * 0.9, 0.58 + Math.cos(0.9) * r * 0.9, -0.25);
          m.scale.setScalar(1 + r * 1.5);
          opacity(m, 0.7 * (1 - r));
        });
        break;
      case "cart":
      case "chimney":
        p.forEach((m, i) => {
          const s = Math.min(1, Math.max(0, (k * 1.3 - i * (e.kind === "cart" ? 0.12 : 0.07))));
          m.visible = s > 0 && s < 1;
          if (e.kind === "cart") m.position.set((i - 2) * 0.12 + Math.sin(s * 6 + i) * 0.04, 0.68 + s * 0.6, Math.cos(i * 1.7) * 0.08);
          else m.position.set(Math.sin(i * 2.4) * 0.15 * s, 1.05 + s * 1.3, Math.cos(i * 2.4) * 0.15 * s);
          m.scale.setScalar((e.kind === "cart" ? 0.06 + 0.12 * s : 0.15 + 0.3 * s));
          opacity(m, (e.kind === "cart" ? 0.5 : 0.65) * (1 - s));
        });
        break;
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
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.dispose();
      // a shape's own geometry (D201: a crystal's glowing copy) is shared with the map and stays
      if (m.geometry !== this.geo && m.geometry !== this.ball && !m.userData.shared) m.geometry.dispose();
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
