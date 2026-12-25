import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { hasBadWords } from "../src/badWords/index.js";
import { isRudeWord, isUnfitWord } from "../src/badWords/roots.js";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "content", "typing");
const file = (name: string) => readFileSync(path.join(dir, name));

describe("D197: rude words in practice text", () => {
  // a rebuild of a word list (scripts/build-wordlist.mjs, build-spanish-data.mjs) must not bring a listed word back
  it.each(["en", "ru", "es"])("the %s word list has no word of the bad-word list", (lang) => {
    const words = file(`words-${lang}.txt`).toString("utf8").split("\n").filter(Boolean);
    expect(words.length).toBeGreaterThan(10_000);
    expect(words.filter((w) => hasBadWords(w) || isUnfitWord(w))).toEqual([]);
  }, 30_000); // 50,000 words: over five seconds on a busy machine

  it("finds rude roots in generated words and leaves ordinary ones", () => {
    for (const w of ["fucked", "ashite", "пиздок", "наблядь", "ёбик", "ебарь", "culote", "putas"]) expect(isRudeWord(w), w).toBe(true);
    for (const w of ["художе", "небо", "артículo", "class", "shed", "потом", "hebra"]) expect(isRudeWord(w), w).toBe(false);
  });
});
