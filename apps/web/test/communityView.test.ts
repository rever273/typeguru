import { describe, expect, it } from "vitest";
import { communityBlocks, communityBlueprint } from "@typeguru/core";
import { communityHint, communityTurn, communityView, inActiveCommunity, inShared, buildOrder, restrictionOf, setActiveCommunity, setFinishedCommunity, setSharedLand } from "../src/world/communityView";

describe("communityView", () => {
  const idea = { id: "lighthouse", x: -98, z: 96, total: 0, placed: 0 };
  const bp = communityBlueprint("lighthouse")!;
  const all = communityBlocks(bp, idea);

  it("shows every block of an empty tower and points at the lowest one", () => {
    const v = communityView(idea, () => undefined, () => true, "missing", null)!;
    expect(v.total).toBe(all.length);
    expect(v.have).toBe(0);
    expect(v.ghost).toHaveLength(all.length);
    expect(v.next!.y).toBe(Math.min(...all.map((b) => b.y)));
  });

  it("counts exact blocks only and leaves a wrong turn or type as missing", () => {
    const first = all[0]!;
    const right = communityView(idea, (x, y, z) => (x === first.x && y === first.y && z === first.z ? { type: first.type, rot: first.rot } : undefined), () => true, "missing", null)!;
    expect(right.have).toBe(1);
    const wrong = communityView(idea, (x, y, z) => (x === first.x && y === first.y && z === first.z ? { type: first.type, rot: (first.rot + 1) % 4 } : undefined), () => true, "missing", null)!;
    expect(wrong.have).toBe(0);
  });

  it("draws nothing for unloaded chunks and for the hidden mode, one layer in layer mode", () => {
    expect(communityView(idea, () => undefined, () => false, "missing", null)!.loading).toBe(true);
    expect(communityView(idea, () => undefined, () => true, "hidden", null)!.ghost).toHaveLength(0);
    const layer = communityView(idea, () => undefined, () => true, "layer", 3)!;
    expect(layer.ghost.length).toBeGreaterThan(0);
    expect(new Set(layer.ghost.map((b) => b.y))).toEqual(new Set([3]));
  });

  it("knows no other blueprint", () => {
    expect(communityView({ ...idea, id: "nope" }, () => undefined, () => true, "missing", null)).toBeNull();
  });

  it("sets the blueprint's turn for the right block and names the wanted block for a wrong one", () => {
    setActiveCommunity(idea);
    try {
      const b = all.find((c) => c.rot !== 0) ?? all[0]!;
      expect(inActiveCommunity(b.x, b.z)).toBe(true);
      expect(communityTurn(b.x, b.y, b.z, b.type)).toBe(b.rot);
      expect(communityTurn(b.x, b.y, b.z, b.type === "marble" ? "limestone" : "marble")).toBeNull();
      expect(communityHint(b.x, b.y, b.z, (k) => k)).toMatchObject({ key: "world.errors.COMMUNITY_BLUEPRINT", values: { name: `worldBlocks.${b.type}` } });
      // the sea round the island is nobody's business
      expect(inActiveCommunity(idea.x + bp.area.x1 + 3, idea.z)).toBe(false);
    } finally {
      setActiveCommunity(null);
    }
  });
});

describe("next block of the person and the server's cells", () => {
  const idea = { id: "lighthouse", x: -98, z: 96, total: 0, placed: 0 };
  const all = communityBlocks(communityBlueprint("lighthouse")!, idea);

  it("picks in the lowest layer, steadily, and differently for different people", () => {
    const low = Math.min(...all.map((b) => b.y));
    const a = buildOrder(all, 1)[0]!;
    expect(a.y).toBe(low);
    expect(buildOrder(all, 1)[0]).toBe(a);
    const picks = new Set(Array.from({ length: 20 }, (_, seed) => { const b = buildOrder(all, seed)[0]!; return `${b.x},${b.y},${b.z}`; }));
    expect(picks.size).toBeGreaterThan(10);
  });

  it("never points at a filled cell and moves up when a layer is full", () => {
    const low = Math.min(...all.map((b) => b.y));
    const first = buildOrder(all, 7)[0]!;
    const rest = all.filter((b) => b !== first);
    expect(buildOrder(rest, 7)[0]).not.toBe(first);
    expect(buildOrder(all.filter((b) => b.y !== low), 7)[0]!.y).toBeGreaterThan(low);
    expect(buildOrder([], 7)).toEqual([]);
  });

  it("uses the server's cells for chunks that are not loaded: numbers and next at once", () => {
    const snapshot = new Set([0, 1, 2]);
    const v = communityView(idea, () => undefined, () => false, "missing", null, snapshot, 3)!;
    expect(v.loading).toBe(false);
    expect(v.have).toBe(all.length - 3);
    expect(v.ghost).toHaveLength(3);
    expect(v.next).not.toBeNull();
  });
});

describe("a person who left the idea", () => {
  it("keeps the rules and the plain price, and gets the refusal without the name of the block", () => {
    const idea = { id: "lighthouse", x: -98, z: 96, total: 0, placed: 0, optedOut: true };
    setActiveCommunity(idea);
    try {
      expect(inActiveCommunity(idea.x, idea.z)).toBe(true);
      expect(restrictionOf(false, { kind: "destroy", x: idea.x, y: 0, z: idea.z, type: "grass" })).toEqual({ code: "COMMUNITY_LAND" });
      expect(communityHint(idea.x, 1, idea.z, (k) => k).key).toBe("world.errors.COMMUNITY_OPTED");
    } finally {
      setActiveCommunity(null);
    }
  });

  it("D237: asks the one rule with the land route's list and the newer state of the community buildings; an administrator is not asked", () => {
    setSharedLand({ wonders: [{ id: "w", done: false, island: [[10, 10, 20]], walls: [[10, 12, 12]], ring: [] }], ideas: [{ id: "sail_tower", x: 200, z: 200, status: "waiting" }] });
    const why = (x: number, z: number, admin = false) => restrictionOf(admin, { kind: "build", x, y: 1, z, type: "red_brick" })?.code ?? null;
    try {
      expect([why(15, 10), why(15, 10, true), why(25, 10)]).toEqual(["ZONE_RESERVED", null, null]);
      expect(inShared(15, 10)).toBe(true);
      // waiting, then built, then finished, without reading the list again
      const shore = 200 + 7;
      expect(why(shore, 200)).toBe("ZONE_RESERVED");
      setActiveCommunity({ id: "sail_tower", x: 200, z: 200, total: 0, placed: 0 });
      expect(why(shore, 200)).toBe("COMMUNITY_BLUEPRINT");
      setActiveCommunity(null);
      setFinishedCommunity([{ id: "sail_tower", x: 200, z: 200 }]);
      expect(why(200, 200)).toBe("ZONE_RESERVED");
    } finally {
      setSharedLand({});
      setFinishedCommunity([]);
      setActiveCommunity(null);
    }
  });
});
