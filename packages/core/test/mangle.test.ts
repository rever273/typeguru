import { describe, expect, it } from "vitest";
import { isKeyLetter, lessonText, mangleTokens, validateCompletion, type KeyToken } from "../src/index.js";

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
