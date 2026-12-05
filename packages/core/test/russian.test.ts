import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildKeyData, keyLessonText, mangleTokens, realWordPool, type KeyToken } from "../src/index.js";

const file = (name: string) => readFileSync(new URL(`../../../content/typing/${name}`, import.meta.url));
const data = buildKeyData(new Uint8Array(file("models/model-ru.data")), JSON.parse(file("models/blacklist-ru.json").toString("utf8")), file("words-ru.txt").toString("utf8"), "ru", file("obscene-ru.txt").toString("utf8").split(/\r?\n/));
const seeded = (seed: number) => () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;

describe("Russian lesson data", () => {
  it("has the 32 letters of the lessons, most frequent first, and a word list of them only", () => {
    expect(data.lettersByFrequency).toHaveLength(32);
    expect(new Set(data.lettersByFrequency).size).toBe(32);
    expect(data.words.length).toBeGreaterThan(40_000);
    expect(data.words.every((w) => /^[а-я]+$/.test(w))).toBe(true);
  });

  it("filters words by open letters exactly, with some or with all letters open", () => {
    for (const count of [6, 15, 32]) {
      const letters = new Set(data.lettersByFrequency.slice(0, count));
      const focused = data.lettersByFrequency[count - 1]!;
      const pool = realWordPool(data.words, { letters, focused });
      const expected = data.words.filter((w) => w.length >= 3 && w.length <= Math.min(14, 4 + Math.floor(count / 3)) && w.includes(focused) && [...w].every((c) => letters.has(c)));
      expect(pool).toEqual(expected);
    }
  });

  it("makes a text of the open letters and gives it no apostrophe", () => {
    const letters = new Set(data.lettersByFrequency.slice(0, 8));
    const random = seeded(3);
    const tokens: KeyToken[] = keyLessonText(data.words, data.wordSet, data.model, { letters, focused: null }, 40, random);
    expect(tokens.length).toBe(40);
    expect(tokens.every((t) => [...t.text].every((c) => letters.has(c)))).toBe(true);
    for (let i = 0; i < 100; i++) expect(mangleTokens(tokens, 0, 1, random).some((t) => t.text.includes("'"))).toBe(false);
  });
});
