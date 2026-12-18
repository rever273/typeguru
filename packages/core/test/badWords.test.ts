import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { hasBadWords } from "../src/badWords/index.js";
import { isRudeWord } from "../src/badWords/roots.js";
import { buildKeyData } from "../src/index.js";
import type { TypingLang } from "../src/index.js";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "content", "typing");
const file = (name: string) => readFileSync(path.join(dir, name));

describe("D197: rude words in practice text", () => {
  // a rebuild of a word list (scripts/build-wordlist.mjs, build-spanish-data.mjs) must not bring a listed word back
  it.each(["en", "ru", "es"])("the %s word list has no word of the bad-word list", (lang) => {
    const words = file(`words-${lang}.txt`).toString("utf8").split("\n").filter(Boolean);
    expect(words.length).toBeGreaterThan(10_000);
    expect(words.filter((w) => hasBadWords(w))).toEqual([]);
  });

  it("finds rude roots in generated words and leaves ordinary ones", () => {
    for (const w of ["fucked", "ashite", "пиздок", "наблядь", "ёбик", "ебарь", "culote", "putas"]) expect(isRudeWord(w), w).toBe(true);
    for (const w of ["художе", "небо", "артículo", "class", "shed", "потом", "hebra"]) expect(isRudeWord(w), w).toBe(false);
  });

  it.each(["en", "ru", "es"] as TypingLang[])("generated %s words never carry a rude root", (lang) => {
    const data = buildKeyData(file(`models/model-${lang}.data`), JSON.parse(file(`models/blacklist-${lang}.json`).toString("utf8")), file(`words-${lang}.txt`).toString("utf8"), lang);
    let seed = 3;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const filter = { letters: new Set(data.lettersByFrequency), focused: null };
    for (let i = 0; i < 20_000; i++) {
      const w = data.model.nextWord(filter, random);
      expect(w.length).toBeGreaterThan(0);
      if (isRudeWord(w)) expect.fail(`${lang}: ${w}`);
    }
  });
});
