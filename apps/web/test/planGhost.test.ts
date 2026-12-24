import { describe, expect, it } from "vitest";
import { communityBlocks, communityBlueprint, COMMUNITY_HOME, FLOOR_HEIGHT } from "@typeguru/core";
import { planDrop } from "../src/world/planGhost";

const none = () => undefined;

describe("D239: the see-through plan of a building", () => {
  it("draws furniture resting on its floor tile, like the block that will stand there", () => {
    const tile = { x: 0, y: 1, z: 0, type: "slate_floor" };
    const sofa = { x: 0, y: 2, z: 0, type: "sofa" };
    const rest = FLOOR_HEIGHT - 1;
    // the tile is in the plan, stands in the world, or belongs to a layer of the plan that is not drawn
    expect(planDrop([tile, sofa], none)(sofa)).toBe(rest);
    expect(planDrop([sofa], (x, y, z) => (x === 0 && y === 1 && z === 0 ? "slate_floor" : undefined))(sofa)).toBe(rest);
    expect(planDrop([sofa], none, (_x, y) => (y === 1 ? "slate_floor" : null))(sofa)).toBe(rest);
    // on a full block, or for a piece that does not rest on tiles, nothing changes
    expect(planDrop([{ ...tile, type: "oak_planks" }, sofa], none)(sofa)).toBe(0);
    expect(planDrop([tile, { ...sofa, type: "red_brick" }], none)({ ...sofa, type: "red_brick" })).toBe(0);
  });

  it("puts the furniture of the unfinished tower's hall on its slate floor", () => {
    const all = communityBlocks(communityBlueprint("sail_tower")!, COMMUNITY_HOME.sail_tower!);
    const drop = planDrop(all, none);
    const hall = all.filter((b) => b.y === 2 && ["sofa", "dining_table", "chair", "fireplace", "houseplant", "floor_lamp", "armchair"].includes(b.type));
    expect(hall).toHaveLength(9);
    for (const b of hall) expect(b.y + drop(b)).toBeCloseTo(1 + FLOOR_HEIGHT, 9);
  });
});
