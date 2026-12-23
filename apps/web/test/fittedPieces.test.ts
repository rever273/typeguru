import { describe, expect, it } from "vitest";
import { blockType, cellKey } from "@typeguru/core";
import { fitOf, fittedType, isFitted } from "../src/world/fittedPieces";
import { shapeGeometry } from "../src/world/shapes";
import { isFlatForm } from "../src/world/flatForms";
import type { Placed } from "../src/world/corners";

const world = (...blocks: Array<[number, number, number, string, number?]>) => {
  const cells = new Map(blocks.map(([x, y, z, type, rot = 0]) => [cellKey(x, y, z), { x, y, z, type, rot } as Placed]));
  return (x: number, y: number, z: number) => cells.get(cellKey(x, y, z));
};
const box = (type: string, form = "") => {
  const g = shapeGeometry(form ? fittedType(blockType(type)!, form) : blockType(type)!);
  g.computeBoundingBox();
  return g.boundingBox!;
};

describe("D225: pieces that fit the block they stand or hang on", () => {
  it("a chimney on a sloping roof goes down into it, inside the roof piece; elsewhere it is as it was", () => {
    const at = world([0, 2, 0, "roof_red", 1], [0, 3, 0, "chimney_brick"], [5, 2, 0, "roof_tiles"], [5, 3, 0, "chimney_brick"]);
    expect(fitOf(at(0, 3, 0)!, at)).toBe("slope");
    expect(fitOf(at(5, 3, 0)!, at)).toBe("");
    const [plain, sloped] = [box("chimney_brick"), box("chimney_brick", "slope")];
    expect(sloped.max.y).toBeCloseTo(plain.max.y);
    // the slope is 0.22 high under the front edge of the shaft: the shaft must begin at or below it, and above the roof's underside
    expect(sloped.min.y).toBeLessThanOrEqual(-0.78);
    expect(sloped.min.y).toBeGreaterThan(-1);
  });

  it("a balcony on a window gets a balcony door in the window's colours, over one half of it; on a wall it stays a balcony", () => {
    for (const rot of [0, 1, 2, 3]) {
      const [dx, dz] = [[0, -1], [-1, 0], [0, 1], [1, 0]][rot]!;
      const at = world([dx!, 1, dz!, "window_shutters"], [0, 1, 0, "balcony_wood", rot]);
      expect(fitOf(at(0, 1, 0)!, at)).toBe("door:window_shutters");
      const wall = world([dx!, 1, dz!, "red_brick"], [0, 1, 0, "balcony_wood", rot]);
      expect(fitOf(wall(0, 1, 0)!, wall)).toBe("");
    }
    const own = fittedType(blockType("balcony_wood")!, "door:window_shutters");
    expect(own.faces.slice(2).map((f) => f.c)).toEqual(["#3f7a5a", "#8fcbe6"]);
    expect(blockType("balcony_wood")!.faces).toHaveLength(2);
    // the door lies on the wall's face, to the right of the middle: the left panes stay
    const g = shapeGeometry(own);
    const door = g.groups.filter((s) => s.materialIndex! >= 2);
    expect(door.length).toBe(2);
    const pos = g.getAttribute("position");
    for (const s of door) for (let i = s.start; i < s.start + s.count; i++) {
      expect(pos.getX(i)).toBeGreaterThan(0);
      expect(pos.getZ(i)).toBeLessThan(-0.47);
    }
  });

  it("its forms are never taken for a road's", () => {
    for (const form of ["slope", "door:window_white"]) expect([isFitted(form), isFlatForm(form)]).toEqual([true, false]);
    for (const form of ["diag:1:1", "outer:1", "buried", ""]) expect(isFitted(form)).toBe(false);
  });
});
