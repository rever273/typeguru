import { describe, expect, it } from "vitest";
import { COMMUNITY_BLUEPRINTS, COMMUNITY_HOME, columnsOf, communityBlueprint, communityBuilding, buildingParts, placeIn, sharedRule, touchesShared, type SharedBuilding } from "../src/index.js";
import { COMMUNITY_PARTS } from "../src/communityDesigns/islands.data.js";
import { MONUMENTS, WONDER_PARTS } from "../src/community/index.js";

/** an island of 7x7 with one wall in the middle, and a wall on its east shore */
const parts = buildingParts(columnsOf(Array.from({ length: 7 }, (_, z) => [z, 0, 6] as const)), [
  { x: 2, y: 1, z: 3, type: "stone_bricks" },
  { x: 2, y: 2, z: 3, type: "stone_bricks" },
  { x: 6, y: 1, z: 3, type: "stone_bricks" },
  { x: 0, y: 1, z: 0, type: "palm_tree" },
]);
const make = (done: boolean): SharedBuilding => ({ id: "t", done, ...parts });
const ask = (b: SharedBuilding, kind: "build" | "destroy", x: number, y: number, z: number, type = "red_brick") => sharedRule([b], { kind, x, y, z, type })?.code ?? "open";

describe("the one rule of the shared buildings (D237)", () => {
  it("while it is built or waits: nothing is built or taken on its island", () => {
    const b = make(false);
    for (const [x, z] of [[2, 3], [0, 0], [5, 6], [3, 3]] as const) {
      expect(ask(b, "build", x, 1, z)).toBe("ZONE_RESERVED");
      expect(ask(b, "destroy", x, 0, z, "grass")).toBe("ZONE_RESERVED");
      expect(ask(b, "destroy", x, 1, z)).toBe("ZONE_RESERVED");
    }
  });

  it("once it is finished: the island opens with its plants, the walls and one row round them stay", () => {
    const b = make(true);
    expect([ask(b, "build", 0, 1, 6), ask(b, "destroy", 0, 1, 0, "palm_tree"), ask(b, "destroy", 0, 0, 0, "grass")]).toEqual(["open", "open", "open"]);
    for (const x of [1, 2, 3]) for (const z of [2, 3, 4]) for (const y of [1, 9]) expect(ask(b, "build", x, y, z), `${x},${y},${z}`).toBe("ZONE_RESERVED");
    expect(ask(b, "destroy", 1, 0, 2, "grass")).toBe("ZONE_RESERVED");
    expect(ask(b, "destroy", 2, 2, 3, "stone_bricks")).toBe("ZONE_RESERVED");
  });

  it("the sea beside it is everybody's: land joins the island anywhere, and where a wall is beside it nothing but land", () => {
    for (const b of [make(false), make(true)]) {
      // beside the shore, no wall near: land and anything on it
      expect([ask(b, "build", -1, 0, 5, "meadow"), ask(b, "build", -1, 1, 5, "meadow"), ask(b, "destroy", -1, 0, 5, "meadow")]).toEqual(["open", "open", "open"]);
      // beside the wall on the shore: land only, and it stays
      expect(ask(b, "build", 7, 0, 3, "meadow")).toBe("open");
      expect([ask(b, "build", 7, 1, 3, "meadow"), ask(b, "build", 7, 5, 3), ask(b, "build", 7, 0, 3, "rowboat"), ask(b, "destroy", 7, 0, 3, "meadow")]).toEqual(Array(4).fill("ZONE_RESERVED"));
    }
  });

  it("a community building in progress takes its own block of a cell and nothing else; only what is not its own may be cleared", () => {
    const o = COMMUNITY_HOME.lighthouse!;
    const bp = communityBlueprint("lighthouse")!;
    const own = bp.blocks.find((b) => b.x === -5 && b.y === 1 && b.z === -5)!;
    const [x, z] = [o.x + own.x, o.z + own.z];
    const b = communityBuilding("lighthouse", o, "active")!;
    expect(ask(b, "build", x, 1, z, own.type)).toBe("open");
    expect(sharedRule([b], { kind: "build", x, y: 1, z, type: "red_brick" })).toEqual({ code: "COMMUNITY_BLUEPRINT", wanted: own.type });
    expect(ask(b, "destroy", x, 0, z, "grass")).toBe("COMMUNITY_LAND");
    expect(ask(b, "destroy", x, 1, z, own.type)).toBe("ZONE_RESERVED");
    expect(ask(b, "destroy", x, 1, z, "red_brick")).toBe("open");
    // its own block standing with a wrong turn does not count as built: it must be possible to take it away
    expect(sharedRule([b], { kind: "destroy", x, y: 1, z, type: own.type, rot: own.rot })).toEqual({ code: "ZONE_RESERVED" });
    expect(sharedRule([b], { kind: "destroy", x, y: 1, z, type: own.type, rot: (own.rot + 1) & 3 })).toBeNull();
    // the same place waiting for its turn, and finished
    expect(ask(communityBuilding("lighthouse", o, "waiting")!, "build", x, 1, z, own.type)).toBe("ZONE_RESERVED");
    expect(ask(communityBuilding("lighthouse", o, "done")!, "destroy", x, 1, z, "red_brick")).toBe("ZONE_RESERVED");
    // the owner's example of 2026-12-24: the lighthouse's wall at -100, 101
    expect(ask(communityBuilding("lighthouse", { x: -98, z: 96 }, "done")!, "build", -100, 14, 102)).toBe("ZONE_RESERVED");
  });

  it("every shared building has its walls and a whole row round them, but for the cells that carry on its road; the generated copy is current", () => {
    const all = [...Object.entries(WONDER_PARTS), ...Object.entries(COMMUNITY_PARTS)];
    expect(all).toHaveLength(10 + MONUMENTS.length);
    const open: Record<string, number> = {};
    for (const [id, p] of all) {
      const b: SharedBuilding = { id, done: true, ...p };
      expect(p.walls.length, id).toBeGreaterThan(0);
      const gaps = new Set<string>();
      for (const [x, z] of columnsOf(p.walls)) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if (!placeIn(b, x + dx, z + dz)) gaps.add(`${x + dx},${z + dz}`);
      if (gaps.size) open[id] = gaps.size;
    }
    expect(Object.keys(open)).toEqual(["tower_bridge"]);
    for (const bp of COMMUNITY_BLUEPRINTS) expect(COMMUNITY_PARTS[bp.id], `${bp.id}: run npm run community:land`).toEqual(buildingParts(bp.island.map((l) => [l.x, l.z] as const), bp.blocks));
    // the road of the bridge ends at 53, 32
    expect(placeIn(communityBuilding("tower_bridge", COMMUNITY_HOME.tower_bridge!, "done")!, 52, 32)).toBeNull();
  });

  it("a home keeps off all of it", () => {
    expect(touchesShared([make(true)], { x0: 3, z0: 4, x1: 9, z1: 9 })).toBe(true);
    expect(touchesShared([make(true)], { x0: 4, z0: 5, x1: 9, z1: 9 })).toBe(false);
    expect(touchesShared([make(false)], { x0: 4, z0: 5, x1: 9, z1: 9 })).toBe(true);
  });
});
