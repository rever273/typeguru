import { describe, expect, it } from "vitest";
import { boardLines, testAverage, testCell } from "../src/components/topOrder";

const row = (seed: string, langs: string[], ranks: Record<string, number>, books: number | null = 1) => ({ seed, langs, ranks, books });
const rows = [row("a", ["ru"], { xp: 1, speed: 3 }), row("b", ["en"], { speed: 1 }), row("c", ["ru"], { xp: 2, speed: 2 }), row("d", ["en"], { xp: 3, speed: 4 }, null)];
const shown = (...args: Parameters<typeof boardLines<(typeof rows)[number]>>) => boardLines(...args).map((l) => `${l.place}${l.row.seed}${l.foot ? " foot" : ""}`);

describe("the orders of Top", () => {
  it("lists everybody with a place in the order, the first one first", () => {
    expect(shown(rows, [], "xp", null)).toEqual(["1a", "2c", "3d"]);
    expect(shown(rows, [], "speed", null)).toEqual(["1b", "2c", "3a", "4d"]);
  });

  it("turns over; who has no figure stays last with the own number", () => {
    expect(shown(rows, [], "speed", null, { ascending: true })).toEqual(["4d", "3a", "2c", "1b"]);
    expect(shown(rows, [], "speed", null, { ascending: true, hasFigure: (r) => r.books !== null })).toEqual(["3a", "2c", "1b", "4d"]);
  });

  it("groups by layout, by the order inside one, and numbers the rows anew", () => {
    expect(shown(rows, [], "speed", null, { layoutName: (l) => l })).toEqual(["1b", "2d", "3c", "4a"]);
    expect(shown(rows, [], "speed", null, { layoutName: (l) => l, ascending: true })).toEqual(["1c", "2a", "3b", "4d"]);
  });

  it("puts the caller at the foot only when the list has no row of theirs", () => {
    const me = [row("b", ["en"], {}), row("b", ["ru"], { xp: 140 })];
    expect(shown(rows, me, "xp", "b")).toEqual(["1a", "2c", "3d", "140b foot"]);
    expect(shown(rows, [me[0]!], "xp", "b")).toEqual(["1a", "2c", "3d"]);
    expect(shown(rows, me, "xp", "a")).toEqual(["1a", "2c", "3d"]);
    expect(boardLines(rows, [], "xp", "a").map((l) => l.mine)).toEqual([true, false, false]);
  });

  it("puts the caller into a list that is older than the own place, and numbers the others after it", () => {
    const me = (place: number) => [row("n", ["en"], { xp: place })];
    expect(shown(rows, me(1), "xp", "n")).toEqual(["1n", "2a", "3c", "4d"]);
    expect(shown(rows, me(3), "xp", "n", { ascending: true })).toEqual(["4d", "3n", "2c", "1a"]);
    expect(shown(rows, me(4), "xp", "n")).toEqual(["1a", "2c", "3d", "4n"]);
    const hundred = Array.from({ length: 100 }, (_, i) => row(`s${i}`, ["en"], { xp: i + 1 }));
    expect(shown(hundred, me(57), "xp", "n")).toHaveLength(100);
    expect(shown(hundred, me(57), "xp", "n")[56]).toBe("57n");
    expect(shown(hundred, me(101), "xp", "n").at(-1)).toBe("101n foot");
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
