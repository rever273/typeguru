import { describe, expect, it } from "vitest";
import { emptyTally, foldKey, lessonKeysOf, keyFiguresOf, MIN_KEYS, MOST_LESSONS_KEPT } from "../src/index.js";

describe("limits of the stored state", () => {
  it("does not grow with lessons that have no usable time, and still finds the key's time again", () => {
    const tally = emptyTally();
    for (let index = 0; index < 2000; index++) foldKey(tally, { index, at: index, hits: 1, misses: 0, meanMs: 0 });
    expect(tally.lessons.length).toBeLessThanOrEqual(MOST_LESSONS_KEPT);
    expect(tally.hits).toBe(2000);
    expect(tally.pressMs).toBeNull();
    foldKey(tally, { index: 2000, at: 2000, hits: 10, misses: 0, meanMs: 250 });
    expect(tally.pressMs).toBe(250);
  });

  it("opens nothing beyond the known letters while the history is not complete", () => {
    const tally = emptyTally();
    for (let index = 0; index < 10; index++) foldKey(tally, { index, at: index, hits: 30, misses: 0, meanMs: 100 });
    const order = [..."etinsharou"];
    const open = (settled: boolean) => lessonKeysOf(order, (letter) => keyFiguresOf(letter, tally), { targetCpm: 200, everOpen: new Set([...order.slice(0, MIN_KEYS), "r"]), settled }).filter((key) => key.open).map((key) => key.letter);
    expect(open(false)).toEqual(order);
    expect(open(true)).toEqual([...order.slice(0, MIN_KEYS), "r"].sort((a, b) => order.indexOf(a) - order.indexOf(b)));
  });
});
