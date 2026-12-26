import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { MONUMENTS, monumentCells } from "../src/community/index.js";

/** FNV-1a over the cells' fields: a short fingerprint of a list of cells */
const fingerprint = (cells: ReadonlyArray<{ x: number; y: number; z: number; type: string; rot: number }>): string => {
  let h = 0x811c9dc5;
  for (const c of cells)
    for (const ch of `${c.x},${c.y},${c.z},${c.type},${c.rot};`) {
      h ^= ch.charCodeAt(0);
      h = Math.imul(h, 0x01000193);
    }
  return (h >>> 0).toString(16);
};

describe("community monuments (D168)", () => {
  it("the wonders of the private folder are found where it is present (D263): a build that misses them would stop the campaign", () => {
    expect(MONUMENTS.length > 0).toBe(existsSync(new URL("../../../private/designs/queue/index.ts", import.meta.url)));
  });

  it.skipIf(MONUMENTS.length === 0)("the first one keeps, number by number, the cells production built: its land and levels 1-6 as deployed on 2026-12-15", () => {
    // production had placed 14 436 of them on 2026-12-15 (the first hall, levels 4-5, with its first furnishing); the queue places cells by their number in the list, so these may never move
    const cells = monumentCells("babel");
    const frozen = cells.findIndex((c) => c.y > 6);
    expect(frozen).toBe(17_011);
    expect(fingerprint(cells.slice(0, frozen))).toBe("20d2305");
  });
});
