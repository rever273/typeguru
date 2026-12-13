import { describe, expect, it } from "vitest";
import { chooseViews, OVERVIEW_ZOOM, OVERVIEW_ZOOM_OUT, viewSwitch } from "../src/world/overview";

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
