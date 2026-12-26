import { describe, expect, it } from "vitest";
import { communityBlocks, communityBlueprint, COMMUNITY_HOME } from "@typeguru/core";
import { communityView } from "../src/world/communityView";
import { guideView } from "../src/world/guide";
import { cellOf, NEXT_CHOICES, nextChoices } from "../src/world/nextBlocks";
import { centreOf, ideaTry } from "../src/world/homeFit";
import { IDEAS } from "../src/world/ideas";

const cell = (x: number, type: string) => ({ x, y: 1, z: 0, type });

describe("D240: another next block", () => {
  it("offers other materials first, then more cells of the same, at most five, and only what can stand", () => {
    const list = [cell(0, "a"), cell(1, "a"), cell(2, "b"), cell(3, "x"), cell(4, "c"), cell(5, "a")];
    expect(nextChoices(list, (b) => b.type !== "x").map((b) => b.x)).toEqual([0, 2, 4, 1, 5]);
    expect(nextChoices(Array.from({ length: 50 }, (_, i) => cell(i, "a")), () => true)).toHaveLength(NEXT_CHOICES);
    expect(nextChoices([], () => true)).toEqual([]);
  });

  it("in the shared building gives several different blocks, each on something that stands", () => {
    const idea = { id: "sail_tower", ...COMMUNITY_HOME.sail_tower!, total: 0, placed: 0 };
    const all = communityBlocks(communityBlueprint("sail_tower")!, idea);
    // up to level 5 everything stands but the furniture and the stairs
    const world = new Map(all.filter((b) => b.y <= 5 && !(b.y === 2 && ["sofa", "chair", "dining_table", "fireplace"].includes(b.type)) && !b.type.startsWith("stairs")).map((b) => [cellOf(b), b]));
    const v = communityView(idea, (x, y, z) => world.get(`${x},${y},${z}`), () => true, "missing", null, null, 3)!;
    expect(v.choices[0]).toBe(v.next);
    expect(v.choices).toHaveLength(NEXT_CHOICES);
    expect(new Set(v.choices.map((b) => b.type)).size).toBeGreaterThanOrEqual(4);
    for (const b of v.choices) expect(world.has(cellOf(b))).toBe(false);
    // one layer shown: the choices are of that layer
    const layer = communityView(idea, (x, y, z) => world.get(`${x},${y},${z}`), () => true, "layer", 2, null, 3)!;
    expect(new Set(layer.choices.map((b) => b.y))).toEqual(new Set([2]));
    // the last gap has nothing to choose from
    const full = new Map(all.map((b) => [cellOf(b), b]));
    full.delete(cellOf(all.at(-1)!));
    expect(communityView(idea, (x, y, z) => full.get(`${x},${y},${z}`), () => true, "missing", null, null, 3)!.choices).toHaveLength(1);
  });

  it("never offers a cell of the shared building that would hang in the air, whoever looks", () => {
    const idea = { id: "sail_tower", ...COMMUNITY_HOME.sail_tower!, total: 0, placed: 0 };
    const all = communityBlocks(communityBlueprint("sail_tower")!, idea);
    // the ground hall is ready, the floor above it is next: its middle and the balcony at (-21, 6, -38) have nothing under or beside them
    const world = new Map(all.filter((b) => b.y <= 5).map((b) => [cellOf(b), b]));
    const at = (x: number, y: number, z: number) => world.get(`${x},${y},${z}`);
    const holds = (b: { x: number; y: number; z: number }) => [[0, -1, 0], [0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]].some(([dx, dy, dz]) => at(b.x + dx!, b.y + dy!, b.z + dz!));
    for (let seed = 0; seed < 60; seed++) {
      const v = communityView(idea, at, () => true, "missing", null, null, seed)!;
      expect(v.next!.y).toBe(6);
      for (const b of v.choices) expect(holds(b), cellOf(b)).toBe(true);
    }
    // a neighbour stands: the balcony may be offered
    const balcony = all.find((b) => cellOf(b) === "-21,6,-38")!;
    const beside = all.find((b) => cellOf(b) === "-20,6,-38")!;
    for (const b of all) if (b.y === 6 && b !== balcony) world.set(cellOf(b), b);
    expect(world.has(cellOf(beside))).toBe(true);
    expect(cellOf(communityView(idea, at, () => true, "missing", null, null, 1)!.next!)).toBe(cellOf(balcony));
  });

  it("in one's own plan: the first is the guide's next step, the others are other materials", () => {
    const plan = ideaTry(IDEAS.find((i) => i.id === "lighthouse")!, 0);
    const [cx, cz] = centreOf(plan);
    // the first level stands: the next one can be placed
    const cells = new Map(plan.elements.filter((e) => e.required && e.y === 1).map((e) => [`${e.x + 40 - cx},1,${e.z + 40 - cz}`, { type: e.type, mine: true }]));
    const world = { at: (x: number, y: number, z: number) => cells.get(`${x},${y},${z}`), ground: () => true, reserved: () => false, known: () => true };
    const v = guideView(plan, { x: 40, z: 40 }, world, 0, "missing", null);
    expect(v.next.kind).toBe("block");
    expect(v.choices[0]).toEqual(v.next);
    expect(v.choices).toHaveLength(NEXT_CHOICES);
    expect(new Set(v.choices.map((b) => b.type)).size).toBeGreaterThan(1);
  });
});
