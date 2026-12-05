import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { typingGoal, TYPING_PROFILES } from "@typeguru/contracts";
import { buildKeyData, indexWords, realWordPool, validateCompletion, planLessonFrom, emptyState } from "../src/index.js";

const file = (name: string) => readFileSync(new URL(`../../../content/typing/${name}`, import.meta.url));
const data = buildKeyData(file("models/model-es.data"), JSON.parse(file("models/blacklist-es.json").toString()), file("words-es.txt").toString(),
  "es", file("obscene-es.txt").toString().trim().split(/\r?\n/));

describe("Spanish lesson data", () => {
  it("has all 27 goals and generates only eligible text while the alphabet is opening", () => {
    expect([...data.lettersByFrequency].sort()).toEqual([...TYPING_PROFILES.es.alphabet].sort());
    expect(data.words).not.toContain("gilipollas");
    expect(data.words).toContain("pingüino");
    for (const word of ["the", "you", "and", "house", "home", "yes", "time"]) expect(data.wordSet.has(word)).toBe(false);
    for (const word of ["come", "pan", "pie"]) expect(data.wordSet.has(word)).toBe(true);
    let seed = 247;
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    const first = planLessonFrom(data, {}, emptyState(), random);
    expect(first.open).toHaveLength(6);
    expect(first.tokens.length).toBeGreaterThan(12);
    for (const word of first.tokens) for (const char of word.text) expect(first.open).toContain(typingGoal("es", char));
    expect(realWordPool(data.words, { letters: new Set("apsiro"), focused: "a" })).toContain("país");
  });

  it("checks the canonical key facts for accents and preserves ñ as a distinct goal", () => {
    const tokens = [{ text: "mañá" }];
    const request = { activeMs: 1500, charsTyped: 5, errors: 1, wordErrors: [1], keys: [
      { letter: "m", hits: 1, misses: 0, meanMs: 75 }, { letter: "a", hits: 2, misses: 1, meanMs: 90 },
      { letter: "ñ", hits: 1, misses: 0, meanMs: 150 },
    ], keyStats: [{ pair: "ña", count: 1, totalMs: 150, errors: 1 }] };
    expect(() => validateCompletion(tokens, request, "es")).not.toThrow();
    expect(() => validateCompletion(tokens, { ...request, keys: request.keys.map((key) => key.letter === "ñ" ? { ...key, letter: "n" } : key) }, "es")).toThrow();
  });

  it("filters another alphabet and a composed symbol through their configuration", () => {
    const words = ["mère", "messe", "größe"];
    indexWords(words, (ch) => ({ è: "e", ö: "o" })[ch] ?? ch, "egmorsßz");
    expect(realWordPool(words, { letters: new Set("emrs"), focused: "e" })).toEqual(["mère", "messe"]);
    expect(realWordPool(words, { letters: new Set("egorßz"), focused: "ß" })).toEqual(["größe"]);
  });
});
