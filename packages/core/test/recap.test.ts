import { describe, expect, it } from "vitest";
import { RECAP, recapStops, type RecapBlock } from "../src/recap.js";

const row = (x0: number, x1: number, z: number, y = 1): RecapBlock[] => Array.from({ length: x1 - x0 + 1 }, (_, i) => ({ x: x0 + i, y, z }));

describe("TG_013 stage 8: recap stops", () => {
  it("is empty for an empty world and drops lone blocks", () => {
    expect(recapStops([])).toEqual([]);
    expect(recapStops([{ x: 0, y: 1, z: 0 }, { x: 100, y: 1, z: 100 }])).toEqual([]);
  });

  it("joins one build across a chunk border into a single stop and counts ground and buildings", () => {
    const blocks = [...row(12, 20, 5, 0), ...row(12, 20, 6, 1)];
    const stops = recapStops(blocks);
    expect(stops).toHaveLength(1);
    expect(stops[0]).toMatchObject({ box: [12, 5, 20, 6], land: 9, builds: 9, home: false, x: 16, z: 6 });
  });

  it("puts the viewer's home area first, then the biggest, at most five stops and a bounded number of cells", () => {
    const far = (i: number, n: number) => row(i * 100, i * 100 + n - 1, 0);
    const blocks = [...far(1, 10), ...far(2, 50), ...far(3, 5), ...far(4, 20), ...far(5, 30), ...far(6, 40), ...row(1000, 1001, 1000)];
    const stops = recapStops(blocks, [995, 995, 1005, 1005]);
    expect(stops).toHaveLength(RECAP.stops);
    expect(stops[0]!.home).toBe(true);
    expect(stops.slice(1).map((s) => s.builds)).toEqual([50, 40, 30, 20]);
    const big = recapStops(row(0, 999, 0));
    expect(big[0]!.cells.length).toBeLessThanOrEqual(RECAP.cellsPerStop);
  });
});
