import { describe, expect, it } from "vitest";
import { issuedTrainingTargets, isKeyLetter, lessonMarks, lessonText, mangleTokens, numberText, trainingConfiguration, validateCompletion, xpWordErrors, type KeyToken } from "../src/index.js";

const words: KeyToken[] = ["alpha", "bravo", "delta", "gamma"].map((text) => ({ text, kind: "word" }));
const seeded = (seed: number) => () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;

/** what an honest browser sends for the text typed without a wrong key */
function honest(tokens: KeyToken[]) {
  const text = lessonText(tokens);
  const counts = new Map<string, number>();
  for (const ch of text) if (isKeyLetter(ch)) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  return { activeMs: text.length * 200, charsTyped: text.length, errors: 0, wordErrors: tokens.map(() => 0), keys: [...counts].map(([letter, hits]) => ({ letter, hits, misses: 0, meanMs: 200 })) };
}

describe("capital letters and punctuation", () => {
  it("changes nothing and draws no chance at 0%", () => {
    const never = () => { throw new Error("random must not be used"); };
    expect(mangleTokens(words, 0, 0, never)).toEqual(words);
  });

  it("capitalises every word at 100%", () => {
    expect(mangleTokens(words, 1, 0, seeded(1)).map((t) => t.text)).toEqual(["Alpha", "Bravo", "Delta", "Gamma"]);
  });

  it("punctuates every token at 100%, with the supported marks only", () => {
    const random = seeded(7);
    for (let round = 0; round < 200; round++) {
      for (const t of mangleTokens(words, 0, 1, random)) {
        // a hyphen takes the next word; the last word has none to take
        expect(t.text).toMatch(/^([a-z]+[,.!?;:%*]|[@#$~^][a-z]+|'[a-z]+'|"[a-z]+"|`[a-z]+`|\([a-z]+\)|\[[a-z]+\]|\{[a-z]+\}|<[a-z]+>|[a-z]+[-/\\|_+=&][a-z]+|gamma)$/);
      }
    }
  });

  it("asks for every mark of the language's keyboard and for no other", () => {
    const seen = { en: new Set<string>(), ru: new Set<string>(), es: new Set<string>() };
    for (const [lang, text] of [["en", "alpha"], ["ru", "слово"], ["es", "señal"]] as const) {
      const tokens: KeyToken[] = Array.from({ length: 40 }, () => ({ text, kind: "word" }));
      const random = seeded(17);
      for (let round = 0; round < 200; round++) for (const t of mangleTokens(tokens, 0, 1, random, 0, lang)) for (const ch of t.text) if (!text.includes(ch)) seen[lang].add(ch);
      expect([...seen[lang]].sort()).toEqual(lessonMarks(lang).sort());
    }
    // all 32 symbols of the US keyboard; the hyphen and the quotes everywhere, but no apostrophe in Russian
    expect(seen.en.size).toBe(32);
    expect(["-", '"', "(", ")", "№", "%", "*", "/", "\\", "_", "+", "="].filter((ch) => !seen.ru.has(ch))).toEqual([]);
    expect(seen.ru.has("'") || seen.ru.has("@")).toBe(false);
    expect(["¿", "¡", "'", '"', "-", "@", "{"].filter((ch) => !seen.es.has(ch))).toEqual([]);
  });

  it("asks for a mark about as often as ordinary writing does", () => {
    const random = seeded(23);
    const counts = new Map<string, number>();
    for (let round = 0; round < 5000; round++) for (const t of mangleTokens(words, 0, 1, random)) for (const ch of new Set(t.text.replace(/[a-z]/g, ""))) counts.set(ch, (counts.get(ch) ?? 0) + 1);
    const n = (ch: string) => counts.get(ch) ?? 0;
    expect(n(",")).toBeGreaterThan(2 * n("?"));
    for (const common of ["!", "?"]) for (const rare of ["^", "#", "~", "|"]) expect(n(common)).toBeGreaterThan(5 * n(rare));
    expect(n("^")).toBeGreaterThan(0);
  });

  it("accepts an honest result of a mangled text and refuses a capital or a mark reported as a key or a pair", () => {
    const tokens: KeyToken[] = [{ text: "Alpha,", kind: "word" }, { text: '"bravo"', kind: "word" }, { text: "del-ga", kind: "word" }];
    expect(() => validateCompletion(tokens, honest(tokens))).not.toThrow();
    const base = honest(tokens);
    expect(() => validateCompletion(tokens, { ...base, keys: [...base.keys, { letter: "A", hits: 1, misses: 0, meanMs: 200 }] })).toThrow();
    expect(() => validateCompletion(tokens, { ...base, keyStats: [{ pair: "l-", count: 1, totalMs: 100, errors: 0 }] })).toThrow();
    expect(() => validateCompletion(tokens, { ...base, keyStats: [{ pair: "lp", count: 1, totalMs: 100, errors: 0 }] })).not.toThrow();
  });
});

describe("numbers", () => {
  it("draws no chance at 0% and keeps the text of the other settings", () => {
    const never = () => { throw new Error("random must not be used"); };
    expect(mangleTokens(words, 0, 0, never, 0)).toEqual(words);
    expect(mangleTokens(words, 1, 1, seeded(3), 0)).toEqual(mangleTokens(words, 1, 1, seeded(3)));
  });

  it("replaces every word with numbers of 1-3 digits at 100%, without capitals or marks", () => {
    const random = seeded(11);
    const lengths = new Set<number>();
    for (let round = 0; round < 200; round++) {
      const out = mangleTokens(words, 1, 1, random, 1);
      for (const t of out) {
        expect(t.text).toMatch(/^(\d|[1-9]\d{1,2})$/);
        lengths.add(t.text.length);
      }
      // about as many characters as the words they replace
      expect(lessonText(out).length).toBeGreaterThanOrEqual(lessonText(words).length);
      expect(lessonText(out).length).toBeLessThanOrEqual(lessonText(words).length + 3 * words.length);
    }
    expect([...lengths].sort()).toEqual([1, 2, 3]);
    expect(numberText(() => 0.999999)).toBe("999");
  });

  it("keeps the words that are not replaced, with their capitals and marks", () => {
    const random = seeded(5);
    let digits = 0, letters = 0;
    for (let round = 0; round < 400; round++) {
      for (const t of mangleTokens(words, 1, 0, random, 0.5)) {
        if (/^\d+$/.test(t.text)) digits += t.text.length + 1;
        else {
          expect(t.text).toMatch(/^[A-Z][a-z]+$/);
          letters += t.text.length + 1;
        }
      }
    }
    expect(digits / (digits + letters)).toBeGreaterThan(0.4);
    expect(digits / (digits + letters)).toBeLessThan(0.6);
  });

  it("counts numbers in a row as words of at least six characters for XP", () => {
    const tokens = ["alpha", "7", "12", "345", "9", "bravo", "4"].map((text) => ({ text }));
    // alpha | 7 12 345 (2 + 3 + 4 characters, the word fills at 6 or more) | 9 | bravo | 4
    expect(xpWordErrors(tokens, [0, 1, 0, 2, 0, 0, 3])).toEqual([0, 3, 0, 0, 3]);
    // a lesson of numbers only pays no more words than its characters allow
    const numbers = mangleTokens(words, 0, 0, seeded(2), 1);
    expect(xpWordErrors(numbers, numbers.map(() => 0)).length).toBeLessThanOrEqual(Math.ceil((lessonText(numbers).length + 1) / 6));
  });

  it("is a key of no letter: an honest result with numbers is accepted", () => {
    const tokens: KeyToken[] = [{ text: "alpha", kind: "word" }, { text: "407", kind: "word" }, { text: "bravo", kind: "word" }];
    expect(() => validateCompletion(tokens, honest(tokens))).not.toThrow();
  });

  it("leaves the configuration of lessons without numbers as it was", () => {
    expect(trainingConfiguration({}).split(":")).toHaveLength(6);
    expect(trainingConfiguration({ typingKeysNumbers: 20 }).split(":")).toHaveLength(7);
    expect(issuedTrainingTargets(trainingConfiguration({ typingKeysNumbers: 20, typingKeysMinAccuracy: 90 })).typingKeysMinAccuracy).toBe(90);
    expect(trainingConfiguration({ typingKeysPseudoPercent: null })).toBe(trainingConfiguration({}));
    expect(trainingConfiguration({ typingKeysPseudoPercent: 0 })).not.toBe(trainingConfiguration({}));
    expect(issuedTrainingTargets(trainingConfiguration({ typingKeysPseudoPercent: 50, typingKeysMinAccuracy: 90 })).typingKeysMinAccuracy).toBe(90);
  });
});
