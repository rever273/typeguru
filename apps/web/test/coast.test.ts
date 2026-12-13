import { describe, expect, it } from "vitest";
import { COAST_SIZE, CoastMask, FAR_SIZE, FAR_STEP, isCoastLand } from "../src/world/coast";

function sample(mask: CoastMask, x: number, z: number): number[] {
  const i = ((z - mask.z) * COAST_SIZE + x - mask.x) * 4;
  return Array.from(mask.data.subarray(i, i + 2));
}

describe("TypeWorld coast", () => {
  it("forms shorelines from terrain at sea level, excluding bridges and floating objects", () => {
    expect(isCoastLand(0, "sand")).toBe(true);
    expect(isCoastLand(0, "grass")).toBe(true);
    expect(isCoastLand(1, "grass")).toBe(false);
    for (const type of ["bridge_wood", "bridge_stone", "rowboat", "sailboat", "buoy"]) {
      expect(isCoastLand(0, type)).toBe(false);
    }
  });
  it("waits for neighbouring water, blends across a negative chunk seam and removes stale shore", () => {
    const mask = new CoastMask();
    mask.setKnown(-1, 0, true);
    mask.setLand(-1, 8, true);
    mask.update(Infinity);
    expect(sample(mask, 0, 8)).toEqual([0, 0]);

    mask.setKnown(0, 0, true);
    mask.update(Infinity);
    const [edge, surf] = sample(mask, 0, 8);
    expect(edge).toBeGreaterThan(sample(mask, 1, 8)[0]!);
    expect(surf).toBeGreaterThan(0);
    expect(sample(mask, 3, 8)).toEqual([0, 0]);
    expect(mask.update()).toEqual({ changed: false, pending: false });

    mask.setKnown(0, 0, false);
    mask.update(Infinity);
    expect(sample(mask, 0, 8)).toEqual([0, 0]);
    mask.setKnown(0, 0, true);
    mask.setLand(-1, 8, false);
    mask.update(Infinity);
    expect(sample(mask, 0, 8)).toEqual([0, 0]);
  });

  it("keeps shallows in a narrow channel and suppresses surf between opposing banks", () => {
    const mask = new CoastMask();
    mask.setKnown(-1, 0, true);
    mask.setKnown(0, 0, true);
    for (let z = 0; z < 16; z++) for (const x of [5, 7]) mask.setLand(x, z, true);
    mask.update(Infinity);
    expect(sample(mask, 6, 8)[0]).toBeGreaterThan(180);
    expect(sample(mask, 6, 8)[1]).toBe(0);
    expect(sample(mask, 4, 8)[1]).toBeGreaterThan(180);
  });

  it("anchors coast colours in world space when the camera window moves", () => {
    const mask = new CoastMask();
    mask.setKnown(1, 0, true);
    mask.setLand(20, 8, true);
    mask.update(Infinity);
    const before = sample(mask, 21, 8);
    for (const [x, z] of [[65, 0], [65, -70], [-64, 36]]) {
      mask.center(x!, z!);
      expect(mask.update(0).changed).toBe(true); // the far sea may wait (FAR_EVERY_MS); the cell mask needs no repaint
      expect(sample(mask, 21, 8)).toEqual(before);
    }
    expect(before[0]).toBeGreaterThan(180);
  });

  it("D165: fades the nearness to land over the open sea and finds open sea for sea life", () => {
    const mask = new CoastMask();
    for (let cz = -2; cz <= 2; cz++) for (let cx = -2; cx <= 2; cx++) mask.setKnown(cx, cz, true);
    mask.setLand(0, 0, true);
    mask.update(Infinity);
    const near = (x: number, z: number) => mask.data[((z - mask.z) * COAST_SIZE + x - mask.x) * 4 + 2]!;
    expect(near(0, 0)).toBe(255);
    expect(near(4, 0)).toBeGreaterThan(near(8, 0));
    expect(near(8, 0)).toBeGreaterThan(0);
    expect(near(20, 0)).toBeGreaterThan(near(28, 0));
    expect(near(33, 0)).toBe(0);
    expect(mask.isOpenSea(0, 12, 10)).toBe(true);
    expect(mask.isOpenSea(0, 9, 10)).toBe(false);
    expect(mask.isOpenSea(0, 60, 10)).toBe(false); // not loaded
  });

  it("D165: measures the far sea by chunks and remembers land that went out of the view", () => {
    const mask = new CoastMask();
    mask.setKnown(0, 0, true);
    mask.setLand(8, 8, true);
    mask.update(Infinity);
    const far = (cx: number, cz: number) => mask.far[(cz - mask.farZ / 16) * FAR_SIZE + cx - mask.farX / 16]! * FAR_STEP;
    expect(far(0, 0)).toBe(0);
    expect(far(10, 0)).toBeGreaterThan(140);
    expect(far(10, 0)).toBeLessThan(160);
    // a true distance on the diagonal too (a chamfer one leaves creases)
    expect(Math.abs(far(7, 7) - (Math.hypot(7, 7) * 16 - 8))).toBeLessThanOrEqual(2);
    expect(Math.abs(far(9, 4) - (Math.hypot(9, 4) * 16 - 8))).toBeLessThanOrEqual(2);
    // unloaded with its land: still land for the far sea
    mask.setLand(8, 8, false);
    mask.setKnown(0, 0, false);
    mask.setLand(200, 8, true); // another chunk changes, so the far field is painted again
    mask.update(Infinity);
    expect(far(0, 0)).toBe(0);
    // destroyed while loaded: forgotten
    mask.setKnown(0, 0, true);
    mask.setLand(8, 8, true);
    mask.update(Infinity);
    mask.setLand(8, 8, false);
    mask.update(Infinity);
    expect(far(0, 0)).toBeGreaterThan(0);
  });
  it("keeps the far field's origin with its data and marks painted cells, so panning far out shows no jump", () => {
    const mask = new CoastMask();
    mask.setKnown(0, 0, true);
    mask.setLand(8, 8, true);
    mask.update(Infinity);
    const alpha = (x: number, z: number) => mask.data[((z - mask.z) * COAST_SIZE + x - mask.x) * 4 + 3]!;
    expect(alpha(8, 8)).toBe(255);
    expect([mask.farDataX, mask.farDataZ]).toEqual([mask.farX, mask.farZ]);
    const farAt = (x: number, z: number) =>
      mask.far[Math.floor((z - mask.farDataZ) / 16) * FAR_SIZE + Math.floor((x - mask.farDataX) / 16)]!;
    const before = farAt(200, 8);

    // a pan past the far field's step: the field is repainted later (FAR_EVERY_MS), its data still lies where it was painted
    mask.update(Infinity); // farAt is now recent
    mask.center(160, 0);
    expect(mask.farX).not.toBe(mask.farDataX);
    const strip = mask.x + COAST_SIZE - 1; // a column the window just moved over
    expect(alpha(strip, 8)).toBe(0); // not painted: the water uses the far field there
    expect(alpha(8, 8)).toBe(255); // shifted with the window, still painted
    mask.update(0);
    expect(farAt(200, 8)).toBe(before); // the same world place reads the same distance while the repaint waits

    mask.update(Infinity);
    expect([mask.farDataX, mask.farDataZ]).toEqual([mask.farX, mask.farZ]);
    expect(farAt(200, 8)).toBe(before);
  });
});
