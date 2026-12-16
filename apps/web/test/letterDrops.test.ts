import { describe, expect, it } from "vitest";
import { FLOOR_HEIGHT } from "@typeguru/core";
import { dropSpots } from "../src/world/letterDrops";

/** a 5 by 5 plot of grass with a 3 by 3 house (walls 1..3, a roof at 4) in its middle and a paving tile at (0, 1, 0) */
function plot() {
  const cells = new Map<string, { type: string }>();
  for (let x = 0; x < 5; x++) for (let z = 0; z < 5; z++) cells.set(`${x},0,${z}`, { type: "grass" });
  for (let x = 1; x <= 3; x++) for (let z = 1; z <= 3; z++) {
    for (let y = 1; y <= 3; y++) if (x !== 2 || z !== 2) cells.set(`${x},${y},${z}`, { type: "red_brick" });
    cells.set(`${x},4,${z}`, { type: "red_brick" });
  }
  cells.set("0,1,0", { type: "sidewalk" });
  return (x: number, y: number, z: number) => cells.get(`${x},${y},${z}`);
}

describe("TG_014 letters around a home", () => {
  it("each letter stands on a column top of the plot: the yard, the paving, the roof; never inside, never on the tree; the same on every page", () => {
    const at = plot();
    const letters = Array.from({ length: 30 }, (_, i) => [i + 1, "en", "e"] as const);
    const spots = dropSpots({ key: "k", plot: [0, 0, 4, 4], tree: { x: 4, z: 4 }, letters }, at);
    // 25 columns, minus the tree's
    expect(spots).toHaveLength(24);
    expect(new Set(spots.map((s) => `${s.x},${s.z}`)).size).toBe(24);
    expect(spots.some((s) => s.x === 4 && s.z === 4)).toBe(false);
    // the house's middle column is under the roof: a letter there stands on the roof, not inside
    expect(spots.find((s) => s.x === 2 && s.z === 2)?.y).toBe(5);
    expect(spots.find((s) => s.x === 0 && s.z === 0)?.y).toBe(1 + FLOOR_HEIGHT);
    expect(spots.find((s) => s.x === 4 && s.z === 0)?.y).toBe(1);
    expect(dropSpots({ key: "k", plot: [0, 0, 4, 4], tree: { x: 4, z: 4 }, letters: [...letters].reverse() }, at)).toEqual(spots);
  });
});
