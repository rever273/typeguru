import { describe, expect, it } from "vitest";
import { keyLessonText, realWordPool, withExtras, type KeyToken } from "../src/index.js";
import { loadData, seeded } from "./helpers.js";

const data = loadData("ru");

describe("Russian lesson data", () => {
  it("has the 32 letters of the lessons and a word list of them only", () => {
    expect(data.letterOrder).toHaveLength(32);
    expect(new Set(data.letterOrder).size).toBe(32);
    expect(data.words.length).toBeGreaterThan(40_000);
    expect(data.words.every((w) => /^[а-я]+$/.test(w))).toBe(true);
  });

  it("filters words by open letters exactly, with some or with all letters open", () => {
    for (const count of [6, 15, 32]) {
      const letters = new Set(data.letterOrder.slice(0, count));
      const focused = data.letterOrder[count - 1]!;
      const pool = realWordPool(data.words, { letters, focused });
      const expected = data.words.filter((w) => w.length >= 3 && w.length <= Math.min(14, 4 + Math.floor(count / 3)) && w.includes(focused) && [...w].every((c) => letters.has(c)));
      expect(pool).toEqual(expected);
    }
  });

  it("makes a text of the open letters and gives it no apostrophe", () => {
    const letters = new Set(data.letterOrder.slice(0, 8));
    const random = seeded(3);
    const tokens: KeyToken[] = keyLessonText(data, { letters, focused: null }, 40, random);
    expect(tokens.length).toBe(40);
    expect(tokens.every((t) => [...t.text].every((c) => letters.has(c)))).toBe(true);
    for (let i = 0; i < 100; i++) expect(withExtras(tokens, { capitals: 0, punctuation: 1 }, random, "ru").some((t) => t.text.includes("'"))).toBe(false);
  });
});
