import { describe, expect, it } from "vitest";
import { capitalized, TYPING_LANGUAGES, TYPING_PROFILES, typingGoal } from "@typeguru/contracts";
import { bookCharacters, isKeyLetter, LETTER_ALPHABETS, LETTER_ORDERS, lessonMarks } from "../src/index.js";
import { LANGUAGE_RULES } from "../src/languages/index.js";
import { loadData } from "./helpers.js";

/** what every typing language must have; a new one that forgot a table fails here (docs/typing-layouts.md) */
describe.each(TYPING_LANGUAGES)("the tables of %s", (lang) => {
  const { alphabet, aliases, noCapital, script } = TYPING_PROFILES[lang];
  const accented = Object.keys(aliases);

  it("agree on the letters", () => {
    expect(new Set(alphabet).size).toBe(alphabet.length);
    // the word index keeps one bit a letter
    expect(alphabet.length).toBeLessThanOrEqual(32);
    expect([...LETTER_ORDERS[lang]].sort()).toEqual([...alphabet].sort());
    expect(LETTER_ALPHABETS[lang]).toEqual([...alphabet]);
    for (const letter of alphabet) expect([letter, isKeyLetter(letter), typingGoal(lang, letter), script.test(letter)]).toEqual([letter, true, letter, true]);
    for (const letter of accented) expect([letter, alphabet.includes(letter), alphabet.includes(typingGoal(lang, letter)!)]).toEqual([letter, false, true]);
    for (const letter of LANGUAGE_RULES[lang].vowels) expect(alphabet).toContain(letter);
    for (const letter of noCapital) expect(alphabet + accented.join("")).toContain(letter);
  });

  it("have words for every letter, each made of letters of the language", () => {
    const { words } = loadData(lang);
    expect(words.length).toBeGreaterThan(10_000);
    expect(new Set(words).size).toBe(words.length);
    const known = new Set([...alphabet, ...accented]);
    expect(words.filter((word) => [...word].some((ch) => !known.has(ch)))).toEqual([]);
    for (const letter of alphabet) expect(words.some((word) => [...word].some((ch) => typingGoal(lang, ch) === letter)), letter).toBe(true);
  });

  it("never ask for a capital or a mark the keyboard does not have", () => {
    for (const letter of noCapital) {
      expect(capitalized(lang, `${letter}a`)).toBe(`${letter}a`);
      expect(bookCharacters(lang, { capitals: true, punctuation: true }).has(letter.toUpperCase())).toBe(false);
    }
    expect(capitalized(lang, alphabet)).toBe(alphabet[0]!.toUpperCase() + alphabet.slice(1));
    for (const mark of LANGUAGE_RULES[lang].notTyped) expect(lessonMarks(lang)).not.toContain(mark);
  });
});
