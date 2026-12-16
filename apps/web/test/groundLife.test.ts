import { BLOCK_TYPES } from "@typeguru/core";
import { describe, expect, it, vi } from "vitest";
import { animalOn, GroundLife, wildlifePatch, type GroundLifeSpot } from "../src/world/groundLife";

const square = wildlifePatch(0, 0, "sand", (x, z) => Math.abs(x) <= 1 && Math.abs(z) <= 1 ? "sand" : undefined)!;

describe("TypeWorld ground wildlife", () => {
  it("has an animal for every terrain and uses the requested animals on the four habitats", () => {
    for (const block of BLOCK_TYPES.filter(block => block.cat === "terrain")) {
      expect(animalOn(block.id), block.id).toBeDefined();
    }
    expect(["grass", "snow", "sand", "mud"].map(terrain => animalOn(terrain)?.shape))
      .toEqual(["mole", "hare", "crab", "frog"]);
    expect(animalOn("red_brick")).toBeUndefined();
  });

  it("accepts a 3×3 square and an irregular patch across a chunk border", () => {
    expect(square).toHaveLength(9);
    const bent = new Set(["15,0", "16,0", "17,0", "17,1", "17,2", "16,2", "15,2", "15,3", "16,3"]);
    const bare = (x: number, z: number) => bent.has(`${x},${z}`) ? "snow" : "ice";
    expect(wildlifePatch(15, 0, "snow", bare)).toHaveLength(9);
    bent.delete("17,1"); // Occupied or unknown ground cannot connect the two parts.
    bent.add("18,3");
    expect(wildlifePatch(15, 0, "snow", bare)).toBeUndefined();
  });

  it("shows at most one animal, removes it on an edit in its patch, and waits before another sighting", () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    const life = new GroundLife();
    const pick = vi.fn(() => [{ x: 0, z: 0, terrain: "sand", patch: square }]);
    try {
      for (let i = 0; i < 4; i++) life.update(1, pick, () => true);
      expect(life.group.children).toHaveLength(1);
      life.invalidate(2, 1);
      expect(life.group.children).toHaveLength(1);
      life.invalidate(1, 1);
      expect(life.group.children).toHaveLength(0);
      life.update(1, pick, () => true);
      expect(pick).toHaveBeenCalledTimes(1);
    } finally {
      life.dispose();
      random.mockRestore();
    }
  });

  it("quickly tries again if the first view has no eligible ground", () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    const life = new GroundLife();
    const pick = vi.fn<() => GroundLifeSpot[]>()
      .mockReturnValueOnce([])
      .mockReturnValue([{ x: 0, z: 0, terrain: "sand", patch: square }]);
    try {
      life.update(4, pick, () => true);
      expect(life.group.children).toHaveLength(0);
      life.update(4, pick, () => true);
      expect(pick).toHaveBeenCalledTimes(2);
      expect(life.group.children).toHaveLength(1);
    } finally {
      life.dispose();
      random.mockRestore();
    }
  });

  it("gives each eligible terrain a turn before repeating the first terrain", () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    const life = new GroundLife();
    const terrains = ["meadow", "sand", "mud"];
    const candidates = () => terrains.map(terrain => ({ x: 0, z: 0, terrain, patch: square }));
    const seen: string[] = [];
    const visible = (spot: GroundLifeSpot) => {
      seen.push(spot.terrain);
      return false;
    };
    try {
      life.update(4, candidates, visible);
      for (let i = 0; i < 120; i++) life.update(.5, candidates, visible);
      expect(seen).toEqual(["meadow", "sand", "mud", "meadow"]);
    } finally {
      life.dispose();
      random.mockRestore();
    }
  });
});
