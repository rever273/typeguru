import { describe, expect, it } from "vitest";
import { issuedTrainingTargets, isKeyLetter, lessonText, mangleTokens, numberText, trainingConfiguration, validateCompletion, type KeyToken } from "../src/index.js";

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

  it("punctuates every token at 100%, with keybr's marks only", () => {
    const random = seeded(7);
    for (let round = 0; round < 200; round++) {
      for (const t of mangleTokens(words, 0, 1, random)) {
        // a hyphen takes the next word; the last word has none to take
        expect(t.text).toMatch(/^([a-z]+[,.!?;:]|'[a-z]+'|"[a-z]+"|[a-z]+-[a-z]+|gamma)$/);
      }
    }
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

  it("follows every word with a number of 1-3 digits at 100%", () => {
    const random = seeded(11);
    const lengths = new Set<number>();
    for (let round = 0; round < 200; round++) {
      const out = mangleTokens(words, 0, 0, random, 1);
      expect(out.filter((_, i) => i % 2 === 0)).toEqual(words);
      for (const t of out.filter((_, i) => i % 2 === 1)) {
        expect(t.text).toMatch(/^(\d|[1-9]\d{1,2})$/);
        lengths.add(t.text.length);
      }
    }
    expect([...lengths].sort()).toEqual([1, 2, 3]);
    expect(numberText(() => 0.999999)).toBe("999");
  });

  it("is a key of no letter: an honest result with numbers is accepted", () => {
    const tokens: KeyToken[] = [{ text: "alpha", kind: "word" }, { text: "407", kind: "word" }, { text: "bravo", kind: "word" }];
    expect(() => validateCompletion(tokens, honest(tokens))).not.toThrow();
  });

  it("leaves the configuration of lessons without numbers as it was", () => {
    expect(trainingConfiguration({}).split(":")).toHaveLength(6);
    expect(trainingConfiguration({ typingKeysNumbers: 20 }).split(":")).toHaveLength(7);
    expect(issuedTrainingTargets(trainingConfiguration({ typingKeysNumbers: 20, typingKeysMinAccuracy: 90 })).typingKeysMinAccuracy).toBe(90);
  });
});
