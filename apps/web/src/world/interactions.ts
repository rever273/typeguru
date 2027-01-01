import * as THREE from "three";
import { blockType } from "@typeguru/core";
import { animParts } from "./shapes";
import { motionOf } from "./sky";
import { faceMaterial } from "./textures";
import { explorer } from "./explorer";
import { chest } from "./interactionSets/chest";
import { creatureReactions } from "./interactionSets/creatures";
import { diogenes } from "./interactionSets/diogenes";
import { PartKit, type Effect, type Reaction, type Spot } from "./interactionSets/effect";
import { buildCelebration, buildWord, celebrationMovement, wordMovement } from "./interactionSets/flashes";
import { giftReactions } from "./interactionSets/gifts";
import { homeReactions } from "./interactionSets/home";
import { musicReactions } from "./interactionSets/music";
import { streetReactions } from "./interactionSets/street";
import { treasureReactions } from "./interactionSets/treasures";
import { wheelReactions } from "./interactionSets/wheels";

/**
 * TG_013 stage 10: small local reactions of real catalog pieces to a click (or tap) while looking around. Purely visual and local: no request,
 * no write, nothing stored. Each effect is a few short-lived meshes around the clicked block, removed when it ends; a block has a cooldown,
 * at most MAX_EFFECTS play at once, and with reduced motion an effect is a brief still glow. Pieces the brief names that the catalog does not
 * have (a cat, a piano, a vending machine) get nothing: see docs/architecture.md.
 */
/** what each kind builds and how it moves (interactionSets/, one file per theme) */
const REACTIONS = {
  ...streetReactions,
  ...wheelReactions,
  ...homeReactions,
  ...musicReactions,
  ...treasureReactions,
  ...creatureReactions,
  ...giftReactions,
  chest,
  diogenes,
} satisfies Record<string, Reaction>;
type InteractionKind = keyof typeof REACTIONS;
/** the catalog pieces that react, and how */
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
/** every kind of reaction (the explorer's notebook counts the ones found) */
export const REACTION_KINDS = Object.keys(REACTIONS) as InteractionKind[];

export class Interactions {
  readonly group = new THREE.Group();
  /** the engine hides the standing piece while its replica plays (suppress(spot, false) puts it back) */
  hooks: { suppress?: (b: Spot, on: boolean) => void } = {};
  private effects: Effect[] = [];
  private readonly last = new Map<string, number>();
  /** how many times each chest has been opened here: it shows its three surprises in turn */
  private readonly opens = new Map<string, number>();
  private readonly kit = new PartKit();

  /** starts the piece's reaction; false when it has none, is cooling down or too many play */
  play(b: Spot, reduced: boolean, now = performance.now()): boolean {
    const kind = interactionOf(b.type);
    if (!kind) return false;
    const key = `${b.x},${b.y},${b.z}`;
    if (now - (this.last.get(key) ?? -Infinity) < COOLDOWN_MS) return false;
    // a chest plays longer than the pause between two clicks: the closed copy would be drawn through the open one
    for (const old of [...this.effects]) if (old.key === key) this.end(old);
    if (this.effects.length >= MAX_EFFECTS) return false;
    if (this.last.size > 64) for (const [k, at] of this.last) if (now - at >= COOLDOWN_MS) this.last.delete(k);
    this.last.set(key, now);
    const group = new THREE.Group();
    group.position.set(b.x, b.y + (b.drop ?? 0), b.z);
    group.rotation.y = (b.rot * Math.PI) / 2;
    const reaction: Reaction = REACTIONS[kind];
    const e: Effect = { key, movement: reaction, group, t: 0, length: reduced ? 1.2 : reaction.seconds, still: reduced, parts: [] };
    if (kind === "chest") {
      if (this.opens.size > 64) this.opens.clear();
      const count = this.opens.get(key) ?? Math.abs(b.x + 2 * b.z + b.y);
      this.opens.set(key, count + 1);
      e.variant = count % 3;
      explorer.click(`chest:${e.variant}`);
    }
    explorer.click(kind);
    if (reaction.inParts) {
      e.spot = b;
      this.hooks.suppress?.(b, true);
      e.hidesBlock = Boolean(this.hooks.suppress);
    }
    if (reaction.inParts || reaction.copiesBlock) e.type = b.type;
    if (!reaction.ownParts) this.replicate(e);
    reaction.build?.(e, this.kit);
    return this.start(e);
  }
  private start(e: Effect): true {
    this.effects.push(e);
    this.group.add(e.group);
    this.step(e, 0);
    return true;
  }

  playBuild(x: number, y: number, z: number, reduced: boolean, daily = false): boolean {
    if (this.effects.length >= MAX_EFFECTS) return false;
    const group = new THREE.Group();
    group.position.set(x, y, z);
    const mesh = buildCelebration(group, this.kit, daily);
    return this.start({ key: "", movement: celebrationMovement(this.kit, daily), group, t: 0, length: reduced ? 1.2 : 2.4, still: reduced, parts: [mesh] });
  }

  /** the Easter egg "type what you see": the letters of a word typed at them light up one after another, hop and throw a few sparks */
  playWord(cells: readonly Spot[], reduced: boolean): boolean {
    if (this.effects.length >= MAX_EFFECTS || cells.length === 0) return false;
    const group = new THREE.Group();
    const e: Effect = { key: "", movement: wordMovement(this.kit), group, t: 0, length: reduced ? 1.4 : 1.6 + cells.length * 0.09, still: reduced, parts: [] };
    buildWord(e, this.kit, cells);
    return this.start(e);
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

  private step(e: Effect, dt: number): void {
    e.t += dt;
    if (e.still) {
      // without a pose of its own, one early moment of the movement: parts built to be moved stand where they belong, not as cubes
      if (e.movement.still) e.movement.still(e);
      else if (e.t === 0) e.movement.step(e, 0.4, 1);
      return;
    }
    const k = Math.min(1, e.t / e.length);
    e.movement.step(e, k, Math.sin(Math.PI * k));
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
    this.kit.release(e);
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
    this.kit.dispose();
  }
}
