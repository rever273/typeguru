import { describe, expect, it } from "vitest";
import { typingGoal, TYPING_PROFILES } from "@typeguru/contracts";
import { source } from "../../../scripts/word-lists/de.js";
import { emptyState, offlineLessonTokens, planLessonFrom } from "../src/index.js";
import { hasBadWords } from "../src/badWords/index.js";
import { isUnfitWord } from "../src/badWords/roots.js";
import { loadData, seeded } from "./helpers.js";

const data = loadData("de");
const rude = ["scheiße", "arsch", "ficken", "fick", "hure", "nutte", "schlampe", "wichser", "fotze", "sex", "porno", "neger", "nazi", "idiot", "verdammt"];
const onlyOf = (words: readonly { text: string }[], open: Iterable<string>) => {
  const letters = new Set(open);
  return words.every((word) => [...word.text].every((char) => letters.has(typingGoal("de", char)!)));
};

describe("German lesson data", () => {
  it("has all 30 goals in the order and no rude word or name", () => {
    expect([...data.letterOrder].sort()).toEqual([...TYPING_PROFILES.de.alphabet].sort());
    for (const word of rude) expect(data.wordSet.has(word), word).toBe(false);
    expect(data.words.filter((word) => word !== "dick" && (hasBadWords(word) || isUnfitWord(word, "de")))).toEqual([]);
    for (const word of ["dass", "muss", "straße", "nachbarschaft", "marsch"]) expect(data.wordSet.has(word), word).toBe(true);
    for (const word of ["daß", "muß", "london", "peter", "hey", "the"]) expect(data.wordSet.has(word), word).toBe(false);
    const leftOut = new Set(source.leftOut.split(/\s+/u));
    expect(data.words.slice(0, 1000).filter((word) => leftOut.has(word))).toEqual([]);
  });

  it("starts with six letters and holds to the open ones at every step", () => {
    const random = seeded(22);
    const first = planLessonFrom(data, {}, emptyState(), random);
    expect(first.open).toHaveLength(6);
    expect(first.tokens.length).toBeGreaterThan(12);
    expect(onlyOf(first.tokens, first.open)).toBe(true);
    for (let count = 6; count <= data.letterOrder.length; count++) {
      const open = data.letterOrder.slice(0, count);
      const tokens = offlineLessonTokens(data, open, open.at(-1)!, random);
      expect(tokens.length, open.join("")).toBeGreaterThan(5);
      expect(onlyOf(tokens, open), open.join("")).toBe(true);
    }
  });

  it("gives a text with each of the rare letters when it is in focus", () => {
    const random = seeded(30);
    for (const letter of ["ß", "q", "x", "y", "ö"]) {
      const tokens = offlineLessonTokens(data, data.letterOrder, letter, random);
      expect(tokens.some((token) => token.text.includes(letter)), letter).toBe(true);
    }
  });
});
