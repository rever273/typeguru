import { describe, expect, it } from "vitest";
import { inOrder, ownLast, testAverage, testCell } from "../src/components/topOrder";

const row = (seed: string, langs: string[], ranks: Record<string, number>) => ({ seed, langs, ranks });
const rows = [row("a", ["ru"], { xp: 1, speed: 3 }), row("b", ["en"], { speed: 1 }), row("c", ["ru"], { xp: 2, speed: 2 }), row("d", ["en"], { xp: 3 })];

describe("the orders of Top", () => {
  it("lists only the people with a place in the order, the first one first", () => {
    expect(inOrder(rows, "xp").map((r) => r.seed)).toEqual(["a", "c", "d"]);
    expect(inOrder(rows, "speed").map((r) => r.seed)).toEqual(["b", "c", "a"]);
  });

  it("groups by layout, by speed inside one", () => {
    expect(inOrder(rows, "speed", { layoutName: (l) => l }).map((r) => r.seed)).toEqual(["b", "c", "a"]);
    expect(inOrder(rows, "speed", { layoutName: (l) => (l === "ru" ? "1" : "2") }).map((r) => r.seed)).toEqual(["c", "a", "b"]);
  });

  it("turns over, the layouts by name with the first place still first inside one", () => {
    expect(inOrder(rows, "xp", { ascending: true }).map((r) => r.seed)).toEqual(["d", "c", "a"]);
    expect(inOrder(rows, "speed", { ascending: true, layoutName: (l) => l }).map((r) => r.seed)).toEqual(["c", "a", "b"]);
  });

  it("puts the caller at the foot only when the list has no row of theirs", () => {
    const listed = inOrder(rows, "xp");
    const me = [row("b", ["en"], {}), row("b", ["ru"], { xp: 140 })];
    expect(ownLast(listed, me, "xp", "b")).toBe(me[1]);
    expect(ownLast(listed, [me[0]!], "xp", "b")).toBe(me[0]);
    expect(ownLast(listed, me, "xp", "a")).toBeNull();
    expect(ownLast(listed, [], "xp", null)).toBeNull();
  });

  it("takes the best test the filter lets through, with the number of tests there", () => {
    const cells = { plain: { wpm: 50, accuracy: 90, tests: 3 }, extra: { wpm: 50, accuracy: 95, tests: 2 } };
    expect(testCell(cells, "all")).toEqual({ wpm: 50, accuracy: 95, tests: 5, extra: true });
    expect(testCell(cells, "plain")).toEqual({ wpm: 50, accuracy: 90, tests: 3, extra: false });
    expect(testCell({ plain: cells.plain, extra: null }, "extra")).toBeNull();
    expect(testCell({ plain: cells.plain, extra: null }, "all")?.extra).toBe(false);
  });

  it("weighs words and books by the number of tests, or takes the one there is", () => {
    const words = { plain: { wpm: 60, accuracy: 90, tests: 2 }, extra: { wpm: 50, accuracy: 95, tests: 1 } };
    const books = { plain: null, extra: { wpm: 40, accuracy: 98, tests: 1 } };
    expect(testAverage({ words, books }, "all")).toEqual({ wpm: 55, accuracy: 92, tests: 4 });
    expect(testAverage({ words, books }, "plain")).toEqual({ wpm: 60, accuracy: 90, tests: 2 });
    expect(testAverage({ words, books }, "extra")?.wpm).toBe(45);
    expect(testAverage({ words: { plain: null, extra: null }, books }, "plain")).toBeNull();
  });
});
