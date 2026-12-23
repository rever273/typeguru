import { describe, expect, it } from "vitest";
import { CARE, isAbandoned, isLandBump, isPassing, isSolid, removalAllowance } from "../src/index.js";

const DAY = 86_400_000;
describe("the world looks after itself (D226)", () => {
  it("a block is part of a building by its neighbours, its age or its author; never the ground, never when the author left", () => {
    const b = { y: 3, near: CARE.solidNear, ageMs: 0, authorIsBuilder: true, open: false };
    expect(isSolid(b)).toBe(true);
    expect(isSolid({ ...b, near: CARE.solidNear - 1 })).toBe(false);
    expect(isSolid({ ...b, y: 0 })).toBe(false);
    expect(isSolid({ ...b, open: true })).toBe(false);
    // a newcomer's fresh heap is not a building; after three days it is
    expect(isSolid({ ...b, authorIsBuilder: false })).toBe(false);
    expect(isSolid({ ...b, authorIsBuilder: false, ageMs: CARE.matureDays * DAY })).toBe(true);
  });
  it("a few blocks are given up after 3 days, a building after 7", () => {
    expect([isAbandoned({ idleMs: 3 * DAY, blocks: 10 }), isAbandoned({ idleMs: 2.9 * DAY, blocks: 10 })]).toEqual([true, false]);
    expect([isAbandoned({ idleMs: 7 * DAY, blocks: 31 }), isAbandoned({ idleMs: 6.9 * DAY, blocks: 31 })]).toEqual([true, false]);
  });
  it("the allowance follows what the person built that still stands", () => {
    expect(removalAllowance(49)).toEqual({ loose: 5, solid: 1 });
    expect(removalAllowance(50)).toEqual({ loose: 15, solid: 5 });
  });
  it("land on land is a bump for a newcomer only; the shore never is", () => {
    expect([isLandBump("grass", 1, 0), isLandBump("grass", 0, 0), isLandBump("grass", 1, 50), isLandBump("red_brick", 1, 0)]).toEqual([true, false, false, false]);
  });
  it("walls and bumps of land pass; roads, the shore, plants, furniture and rare pieces stay", () => {
    for (const id of ["red_brick", "granite", "oak_planks", "grass"]) expect(isPassing(id, 1), id).toBe(true);
    for (const id of ["asphalt", "sidewalk", "oak_tree", "flowers_red", "bench", "letter_a", "wall_lantern", "rubber_duck", "fountain", "sofa", "name_board", "wood_bridge"]) expect(isPassing(id, 1), id).toBe(false);
    expect(isPassing("grass", 0)).toBe(false);
  });
});
