import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { TYPING_LANGUAGES, type TypingLanguage } from "@typeguru/contracts";
import { hasBadWords } from "../src/badWords/index.js";
import { isRudeWord, isUnfitWord } from "../src/badWords/roots.js";
import * as de from "../../../scripts/word-lists/de.js";
import * as fr from "../../../scripts/word-lists/fr.js";
import * as pt from "../../../scripts/word-lists/pt.js";

const OWN_LISTS: Partial<Record<TypingLanguage, { kept: string }>> = { de: de.source, fr: fr.source, pt: pt.source };
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "content", "typing");
const file = (name: string) => readFileSync(path.join(dir, name));

describe("D197: rude words in practice text", () => {
  // a rebuild of a word list (scripts/build-wordlist.mjs, build-spanish-data.mjs) must not bring a listed word back
  it.each(TYPING_LANGUAGES)("the %s word list has no word of the bad-word list", (lang) => {
    const words = file(`words-${lang}.txt`).toString("utf8").split("\n").filter(Boolean);
    expect(words.length).toBeGreaterThan(10_000);
    // a word that is rude in another language only is kept by name (scripts/word-lists/<lang>.ts)
    const { kept } = OWN_LISTS[lang] ?? { kept: "" };
    const allowed = new Set(kept.split(/\s+/));
    expect(words.filter((w) => !allowed.has(w) && (hasBadWords(w) || isUnfitWord(w, lang)))).toEqual([]);
  }, 30_000); // 50,000 words: over five seconds on a busy machine

  it("refuses stretched letters and German, French and Portuguese words, but not plain numbers or ordinary look-alikes", () => {
    const refused = ["niggger", "assshole", "fagggot", "booobs", "n 1 g g 3 r", "arsch", "Schei\u00dfe", "du Fotze", "merde", "fils de pute", "encul\u00e9", "caralho", "foda-se", "meeerda", "f.o.t.z.e", "m e r d e", "nique ta m\u00e8re", "emmerdant"];
    for (const w of refused) expect(hasBadWords(w), w).toBe(true);
    const kept = ["Route 455", "7175", "455", "fodder", "putto", "saloppe", "pute", "pique-nique", "porra", "Fod\u00e9", "computer", "Hurra", "pique-nique ta famille", "Emmerdale"];
    for (const w of kept) expect(hasBadWords(w), w).toBe(false);
  });

  it("finds rude roots in generated words and leaves ordinary ones", () => {
    for (const w of ["fucked", "ashite", "пиздок", "наблядь", "ёбик", "ебарь", "culote", "putas"]) expect(isRudeWord(w), w).toBe(true);
    for (const w of ["художе", "небо", "артículo", "class", "shed", "потом", "hebra"]) expect(isRudeWord(w), w).toBe(false);
  });
});
