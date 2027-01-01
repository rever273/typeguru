import { describe, expect, it } from "vitest";
import { BLOCK_TYPES, blockType } from "@typeguru/core";
import { HomeLife } from "../src/world/homeLife";
import { COOLDOWN_MS, Interactions, MAX_EFFECTS, interactionOf } from "../src/world/interactions";
import { animParts, shapeGeometry } from "../src/world/shapes";
import { MAILBOX_HOUR_MS, mailboxFactFor, mailboxFacts, resetMailboxFacts } from "../src/world/mailboxFacts";
import { mailboxBeside } from "../src/world/streetLife";

const at = (x: number, y = 1, z = 0, type = "street_lamp") => ({ x, y, z, rot: 0, type });

describe("TG_013 stage 10: pieces that react", () => {
  it("knows only real catalog pieces", () => {
    for (const id of ["mailbox", "street_lamp", "great_bell", "fountain", "door_wood", "lighthouse_lamp", "telescope", "rocket", "globe", "wall_clock", "treasure_chest", "torch", "snowman", "wise_owl", "robot", "dragon_egg", "typewriter", "gift_box", "rubber_duck", "hot_air_balloon", "mushroom_red", "cactus", "manhole_cover", "fire_hydrant"]) expect(interactionOf(id)).toBeDefined();
    for (const id of ["grass", "red_brick", "cat", "piano", undefined]) expect(interactionOf(id)).toBeUndefined();
  });

  it("plays, ends and cleans up; a block cools down; at most a few at once; a removed block's effect stops", () => {
    const fx = new Interactions();
    expect(fx.play(at(0), false, 0)).toBe(true);
    expect(fx.play(at(0), false, 100)).toBe(false);
    expect(fx.play(at(0), false, COOLDOWN_MS + 1)).toBe(true);
    for (let i = 1; i < MAX_EFFECTS + 3; i++) fx.play(at(i), false, 0);
    expect(fx.playing).toBe(MAX_EFFECTS);
    fx.removed(1, 1, 0);
    expect(fx.playing).toBe(MAX_EFFECTS - 1);
    let more = true;
    for (let i = 0; i < 100 && more; i++) more = fx.update(0.1);
    expect(more).toBe(false);
    expect(fx.group.children).toHaveLength(0);
    expect(fx.play(at(0, 1, 0, "grass"), false, 0)).toBe(false);
    // reduced motion: a short still glow, also cleaned up
    expect(fx.play(at(50, 1, 0, "great_bell"), true, 0)).toBe(true);
    for (let i = 0; i < 20; i++) fx.update(0.1);
    expect(fx.playing).toBe(0);
    fx.dispose();
  });
});

describe("small pieces", () => {
  it("each plays to its end and cleans up", () => {
    const fx = new Interactions();
    ["torch", "snowman", "wise_owl", "robot", "dragon_egg", "typewriter", "gift_box", "rubber_duck", "hot_air_balloon", "mushroom_red", "mushroom_brown", "cactus", "manhole_cover", "fire_hydrant", "great_bell"].forEach((type, x) => {
      expect(fx.play(at(x, 1, 0, type), false, 0)).toBe(true);
      for (let i = 0; i < 40; i++) fx.update(0.1);
      expect(fx.playing).toBe(0);
      expect(fx.play(at(x, 1, 0, type), true, 5000)).toBe(true);
      for (let i = 0; i < 20; i++) fx.update(0.1);
      expect(fx.playing).toBe(0);
    });
    expect(fx.group.children).toHaveLength(0);
    fx.dispose();
  });
});

describe("treasure chest", () => {
  it("opens with a different surprise each time, runs to the end and cleans up, also with reduced motion", () => {
    const fx = new Interactions();
    const chest = at(3, 1, 4, "treasure_chest");
    const seen = new Set<number>();
    let now = 0;
    for (let i = 0; i < 6; i++) {
      expect(fx.play(chest, false, now)).toBe(true);
      const variants = (fx as unknown as { effects: Array<{ variant?: number }> }).effects.map((e) => e.variant);
      seen.add(variants[variants.length - 1]!);
      for (let j = 0; j < 40; j++) fx.update(0.1);
      expect(fx.playing).toBe(0);
      now += COOLDOWN_MS + 1;
    }
    expect([...seen].sort()).toEqual([0, 1, 2]);
    expect(fx.play(chest, true, now)).toBe(true);
    for (let i = 0; i < 20; i++) fx.update(0.1);
    expect(fx.playing).toBe(0);
    expect(fx.group.children).toHaveLength(0);
    fx.dispose();
  });
});

describe("TG_013 stage 10: the mailbox's facts", () => {
  const figures = { land: 10, blocks: 20, typed: 0, builders: 3, builtTotal: 0, destroyedTotal: 0 };
  const tower = { site: null, summary: { day: "2026-12-16", charsToday: 5, charsTotal: 50, lessonsToday: 1, asOf: "" } };
  it("uses only figures the page has and leaves stale ones out", () => {
    expect(mailboxFacts({ data: null, stale: false }, null)).toEqual([]);
    expect(mailboxFactFor(1, [])).toBeNull();
    expect(mailboxFacts({ data: tower, stale: true }, figures).map((f) => f.key)).toEqual(["blocks", "land", "builders"]);
    expect(mailboxFacts({ data: tower, stale: false }, figures)).toHaveLength(6);
  });
  it("one mailbox tells the same random fact for an hour, then may tell another; mailboxes are independent", () => {
    resetMailboxFacts();
    const all = mailboxFacts({ data: tower, stale: false }, figures);
    const t0 = 1_000_000;
    const first = mailboxFactFor(7, all, t0, () => 0.5)!;
    for (let i = 1; i <= 20; i++) expect(mailboxFactFor(7, all, t0 + i * 100_000, () => Math.random())!.key).toBe(first.key);
    // the figure stays current while the kind is kept
    const fresh = all.map((f) => (f.key === first.key ? { ...f, value: f.value + 1 } : f));
    expect(mailboxFactFor(7, fresh, t0 + 5, () => 0)!.value).toBe(first.value + 1);
    // another mailbox picks for itself
    expect(mailboxFactFor(8, all, t0, () => 0)!.key).toBe(all[0]!.key);
    // after the hour a new pick
    expect(mailboxFactFor(7, all, t0 + MAILBOX_HOUR_MS, () => 0)!.key).toBe(all[0]!.key);
    resetMailboxFacts();
  });
});

describe("TG_013 stage 10: the postal van's stop", () => {
  it("finds a mailbox beside the lane, across it, within two cells", () => {
    const blocks = new Map<string, { x: number; y: number; z: number; type: string; rot: number; id: number }>();
    const put = (x: number, y: number, z: number, type: string) => blocks.set(`${x},${y},${z}`, { x, y, z, type, rot: 0, id: blocks.size + 1 });
    const look = (x: number, y: number, z: number) => blocks.get(`${x},${y},${z}`) as never;
    const tile = { x: 0, y: 0, z: 0, type: "asphalt", rot: 0, id: 99 } as never;
    const lane = { tile, dx: 1, dz: 0, x: 0, z: 0, width: 1 };
    expect(mailboxBeside(lane, look)).toBeUndefined();
    put(0, 1, 2, "mailbox");
    expect(mailboxBeside(lane, look)).toMatchObject({ x: 0, z: 2 });
    blocks.clear();
    put(3, 1, 1, "mailbox");
    expect(mailboxBeside(lane, look)).toBeUndefined();
  });
});

it("plays a build celebration at its world position and disposes it when it ends", () => {
  const interactions = new Interactions();
  expect(interactions.playBuild(21, 4, 3, false)).toBe(true);
  expect(interactions.group.children[0]!.position.toArray()).toEqual([21, 4, 3]);
  expect(interactions.update(1)).toBe(true);
  expect(interactions.update(2)).toBe(false);
  expect(interactions.group.children).toHaveLength(0);
  expect(interactions.playBuild(21, 4, 3, true)).toBe(true);
  expect(interactions.update(1.3)).toBe(false);
  interactions.dispose();
});

const RARE = BLOCK_TYPES.filter((t) => t.cat === "rare").map((t) => t.id);

describe("D191 rare pieces", () => {
  it("every rare piece plays something, in pieces that add up to the standing block", () => {
    expect(RARE.length).toBeGreaterThanOrEqual(16);
    for (const id of RARE) {
      expect(interactionOf(id), id).toBeDefined();
      const t = blockType(id)!;
      const parts = animParts(t);
      expect(parts, id).toBeDefined();
      // the duck and the manhole have pieces of their own drawing (a jaw hidden in the bill); the rest are cut out of the shape itself
      if (id === "rubber_duck" || id === "manhole_cover") continue;
      const count = parts!.reduce((n, part) => n + part.geometry.getAttribute("position").count, 0);
      expect(count, id).toBe(shapeGeometry(t).getAttribute("position").count);
    }
  });
});

describe("pieces drawn in moving parts", () => {
  it("hides the standing block, plays with its own pieces and puts the block back", async () => {
    const { vi } = await import("vitest");
    vi.resetModules();
    vi.doMock("../src/world/textures", async () => {
      const THREE = await import("three");
      return { faceMaterial: () => new THREE.MeshBasicMaterial() };
    });
    const mod = await import("../src/world/interactions");
    const fx = new mod.Interactions();
    const log: string[] = [];
    fx.hooks.suppress = (b, on) => log.push(`${b.type}:${on}`);
    const types = ["wise_owl", "great_bell", "rubber_duck", "gift_box", "mushroom_red", "cactus", "manhole_cover", "treasure_chest", ...RARE];
    types.forEach((type, x) => {
      expect(fx.play(at(x, 1, 0, type), false, 0)).toBe(true);
      const effect = (fx as unknown as { effects: Array<{ rep?: Record<string, unknown>; chest?: unknown }> }).effects.at(-1)!;
      expect(effect.rep !== undefined || effect.chest !== undefined).toBe(true);
      for (let i = 0; i < 45; i++) fx.update(0.1);
      expect(fx.playing).toBe(0);
    });
    expect(log.filter((l) => l.endsWith(":true"))).toHaveLength(types.length);
    expect(log.filter((l) => l.endsWith(":false"))).toHaveLength(types.length);
    fx.dispose();
    vi.doUnmock("../src/world/textures");
  });
});

describe("D27: reactions drawn over the standing piece", () => {
  type Inside = { effects: Array<{ group: import("three").Group; parts: import("three").Mesh[] }> };
  const effects = (fx: Interactions) => (fx as unknown as Inside).effects;

  it("a piece resting on a floor tile reacts where it is drawn", () => {
    const fx = new Interactions();
    expect(fx.play({ ...at(2, 2, 0, "treasure_chest"), drop: -0.875 }, false, 0)).toBe(true);
    expect(effects(fx)[0]!.group.position.toArray()).toEqual([2, 1.125, 0]);
    fx.dispose();
  });

  it("a second click ends what still plays there", () => {
    const fx = new Interactions();
    const chest = at(3, 1, 4, "treasure_chest");
    expect(fx.play(chest, false, 0)).toBe(true);
    expect(fx.play(chest, false, COOLDOWN_MS + 1)).toBe(true);
    expect(fx.playing).toBe(1);
    fx.dispose();
  });

  it("confetti stays small and flat as it flies", () => {
    const fx = new Interactions();
    fx.play(at(0, 1, 0, "gift_box"), false, 0);
    for (let i = 0; i < 12; i++) fx.update(0.1);
    for (const bit of effects(fx)[0]!.parts.slice(-14)) expect(Math.max(...bit.scale.toArray())).toBeLessThanOrEqual(0.045);
    fx.dispose();
  });

  it("with reduced motion leaves no part as a block the size of the cell", () => {
    for (const type of ["great_bell", "wall_clock", "bed", "robot", "typewriter", "street_lamp"]) {
      const fx = new Interactions();
      expect(fx.play(at(0, 1, 0, type), true, 0)).toBe(true);
      // a clock keeps one large part of its own
      const cubes = effects(fx)[0]!.parts.filter((m) => m.scale.x === 1 && m.scale.y === 1 && m.scale.z === 1);
      expect(`${type}: ${cubes.length}`).toBe(`${type}: 0`);
      fx.dispose();
    }
  });
});

describe("D27a: what is drawn over a piece resting on a floor tile", () => {
  it("the glow of a typed word and a mailbox's finish stand as low as the piece", () => {
    const fx = new Interactions();
    fx.playWord([{ ...at(1, 2, 0, "treasure_chest"), drop: -0.875 }], false);
    expect((fx as unknown as { effects: Array<{ parts: import("three").Mesh[] }> }).effects[0]!.parts[0]!.position.y).toBeCloseTo(1.125, 1);
    fx.dispose();
    const life = new HomeLife();
    const cells: Record<string, string> = { "0,1,0": "oak_parquet", "0,2,0": "mailbox" };
    life.setFinishes([{ plot: [0, 0, 0, 0], finish: "gold" }], (x, y, z) => (cells[`${x},${y},${z}`] ? { type: cells[`${x},${y},${z}`]! } : undefined));
    expect(life.group.children[0]!.children[0]!.position.y).toBe(1.125);
  });
});
