import { describe, expect, it } from "vitest";
import { monument, MONUMENTS, monumentCells, packCells, unpackCells, withBoard } from "../src/community/index.js";
import { drawnCells } from "../src/community/designs.js";

describe("shared monuments: the kept lists of cells (none without the private folder)", () => {
  // the queue places a cell by its number in the list: one cell more, less or moved would shift every later one on production
  it.each(MONUMENTS.map((m) => m.slug))("%s: the kept list is the drawn design, cell by cell (else: npm run community:land)", (slug) => {
    const drawn = withBoard(monument(slug)!, drawnCells(slug));
    const kept = monumentCells(slug);
    expect(kept.length).toBe(drawn.length);
    expect(kept.findIndex((c, i) => JSON.stringify([c.x, c.y, c.z, c.type, c.rot]) !== JSON.stringify([drawn[i]!.x, drawn[i]!.y, drawn[i]!.z, drawn[i]!.type, drawn[i]!.rot]))).toBe(-1);
  }, 60_000);

  it("packs corners, turns and empty levels, and refuses what the form cannot hold", () => {
    const zone = { x0: -5, z0: 100, x1: 250, z1: 355 };
    const cells = [
      { x: 250, y: 0, z: 355, type: "stone", rot: 0 },
      { x: -5, y: 0, z: 100, type: "grass", rot: 3 },
      { x: 0, y: 4, z: 200, type: "stone", rot: 2 },
    ];
    expect(unpackCells(zone, packCells(zone, cells))).toEqual(cells);
    expect(() => packCells(zone, [...cells].reverse())).toThrow();
    expect(() => packCells({ ...zone, x1: 251 }, cells)).toThrow();
  });
});
