import { describe, expect, it } from "vitest";
import { chooseViews, columnRuns, OVERVIEW_ZOOM, OVERVIEW_ZOOM_OUT, viewSwitch } from "../src/world/overview";

const idle = { real: false, overview: false };
const band = (OVERVIEW_ZOOM + OVERVIEW_ZOOM_OUT) / 2;

describe("TypeWorld far view switch", () => {
  it("draws only the real blocks near and only the columns far once both are complete", () => {
    const state = viewSwitch();
    expect(chooseViews(0.5, state, idle)).toEqual({ real: true, columns: false, fade: 0 });
    expect(chooseViews(0.08, state, idle)).toEqual({ real: false, columns: true, fade: 0 });
    expect(chooseViews(0.5, state, idle)).toEqual({ real: true, columns: false, fade: 0 });
  });

  it("keeps the real blocks until the columns are built, and the columns until the real blocks are rebuilt", () => {
    const state = viewSwitch();
    // zoomed straight out while the columns are still being built: no hole in the world, no dissolve
    expect(chooseViews(0.08, state, { real: false, overview: true })).toEqual({ real: true, columns: true, fade: 0 });
    expect(chooseViews(0.08, state, { real: false, overview: true }).real).toBe(true);
    expect(chooseViews(0.08, state, idle)).toEqual({ real: false, columns: true, fade: 0 });
    // back near while the real meshes that waited are rebuilt in slices
    expect(chooseViews(0.5, state, { real: true, overview: false })).toEqual({ real: true, columns: true, fade: 0 });
    expect(chooseViews(0.5, state, { real: true, overview: false }).columns).toBe(true);
    expect(chooseViews(0.5, state, idle)).toEqual({ real: true, columns: false, fade: 0 });
  });

  it("dissolves the real blocks across the band only once the columns beneath are complete", () => {
    const state = viewSwitch();
    chooseViews(0.5, state, idle);
    expect(chooseViews(band, state, { real: false, overview: true })).toEqual({ real: true, columns: true, fade: 0 });
    expect(chooseViews(band, state, idle)).toEqual({ real: true, columns: true, fade: expect.closeTo(0.5, 6) });
    const near = chooseViews(OVERVIEW_ZOOM_OUT - 0.001, state, idle).fade;
    const far = chooseViews(OVERVIEW_ZOOM + 0.001, state, idle).fade;
    expect(near).toBeGreaterThan(0);
    expect(near).toBeLessThan(0.1);
    expect(far).toBeGreaterThan(0.9);
    expect(far).toBeLessThanOrEqual(1);
    // an edit while in the band rebuilds its region's columns; the dissolve goes on over the old ones meanwhile
    expect(chooseViews(band, state, { real: true, overview: true }).fade).toBeGreaterThan(0);
    // out of the band either way: no dissolve
    expect(chooseViews(0.08, state, idle).fade).toBe(0);
    expect(chooseViews(0.5, state, idle).fade).toBe(0);
  });

  it("coming back into the band from far out dissolves at once over the columns while the real blocks rebuild", () => {
    const state = viewSwitch();
    chooseViews(0.08, state, idle);
    expect(chooseViews(band, state, { real: true, overview: false })).toEqual({ real: true, columns: true, fade: expect.closeTo(0.5, 6) });
  });
});

describe("TypeWorld far view columns", () => {
  const block = (y: number, rgb: [number, number, number], height = 1) => ({ y, k: 1, s: { height, rgb, side: [1, 1, 1] as const } });
  const light: [number, number, number] = [255, 255, 255];
  const dark: [number, number, number] = [0, 0, 0];

  it("a dark block on the edge of a tower does not paint its walls", () => {
    const [run, ...rest] = columnRuns([block(3, dark), block(1, light), block(2, light)]);
    expect(rest).toEqual([]);
    expect(run).toMatchObject({ bottom: 1, top: 4, rgb: [0, 0, 0] });
    // the two light blocks share a band, so a plain wall stays one quad
    expect(run!.bands).toEqual([
      { bottom: 1, top: 3, rgb: [expect.closeTo(1), expect.closeTo(1), expect.closeTo(1)] },
      { bottom: 3, top: 4, rgb: [0, 0, 0] },
    ]);
  });

  it("the bands fill the run without gaps, also over a slab, and a gap starts a new run", () => {
    const runs = columnRuns([block(1, light, 0.5), block(2, dark), block(6, light)]);
    expect(runs.map((r) => [r.bottom, r.top])).toEqual([[1, 3], [6, 7]]);
    expect(runs[0]!.bands.map((b) => [b.bottom, b.top])).toEqual([[1, 2], [2, 3]]);
  });
});
