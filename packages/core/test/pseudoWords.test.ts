import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { TYPING_LANGUAGES, type TypingLanguage } from "@typeguru/contracts";
import { baseLetters, emptyState, keyLessonText, MAX_PSEUDO_SHARE, maxPseudoLength, planLessonFrom, realWordPool, weakPairs } from "../src/index.js";
import { hasBadWords } from "../src/badWords/index.js";
import { isRudeWord, pseudoRoots } from "../src/badWords/roots.js";
import { cutPieces, pieceLimits } from "../../../scripts/word-pieces.js";
import { loadData, repoRoot, seeded } from "./helpers.js";

/** the only letters of the opening orders without made-up words: Spanish has k and w in a few loan words, French w in some and à in déjà, voilà */
const LOAN_LETTERS: Record<TypingLanguage, string> = { en: "", ru: "", es: "kw", de: "", fr: "àw", pt: "kwy" };

/** words of the list of name boards that are rude in German or Portuguese only; as made-up words of another language they say nothing */
const FOREIGN_ONLY: Partial<Record<TypingLanguage, readonly string[]>> = { en: ["hure"], es: ["viado"] };

/** what real words do, counted straight from the list and not from the pieces */
function attested(lang: TypingLanguage) {
  const forms = [...new Set(loadData(lang).words.map((word) => baseLetters(lang, word)))];
  const pairs = new Map<string, number>();
  const starts = new Map<string, number>();
  const ends = new Map<string, number>();
  const doubles = new Map<string, number>();
  const add = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);
  for (const word of forms) {
    add(starts, word.slice(0, 3));
    add(ends, word.slice(-3));
    for (const pair of new Set([...word].slice(1).map((ch, i) => word[i]! + ch))) add(pairs, pair);
    for (const at of doubledAt(word)) add(doubles, at);
  }
  return { real: new Set(forms), pairs, starts, ends, doubles, ...pieceLimits(forms.length) };
}
/** doubled letters with their place: at the start, inside, at the end */
const doubledAt = (word: string): string[] => [...word].flatMap((ch, i) => (i > 0 && ch === word[i - 1] ? [(i === 1 ? "^" : i === word.length - 1 ? "$" : "-") + ch] : []));

describe.each([...TYPING_LANGUAGES])("made-up words: %s", (lang) => {
  const data = loadData(lang);
  const order = data.letterOrder;
  const known = attested(lang);

  it("at every stage and for every letter in focus: open letters, 3 to 8 of them, and only what real words do", () => {
    const random = seeded(11);
    for (let count = 6; count <= order.length; count++) {
      const letters = new Set(order.slice(0, count));
      for (const focused of [...letters, null]) {
        const words = Array.from({ length: 40 }, () => data.pseudo.nextWord({ letters, focused }, random, maxPseudoLength(count)));
        if (focused && LOAN_LETTERS[lang].includes(focused)) {
          expect(words.every((word) => word === "")).toBe(true);
          continue;
        }
        for (const word of words) {
          const wrong =
            word.length < 3 || word.length > Math.min(8, maxPseudoLength(count)) ? "length"
            : [...word].some((ch) => !letters.has(ch)) ? "letters"
            : focused && !word.includes(focused) ? "focus"
            : [...word].slice(1).some((ch, i) => known.pairs.get(word[i]! + ch)! < known.pair || !known.pairs.has(word[i]! + ch)) ? "pair"
            : (known.starts.get(word.slice(0, 3)) ?? 0) < known.piece ? "start"
            : (known.ends.get(word.slice(-3)) ?? 0) < known.piece ? "end"
            : doubledAt(word).some((at) => (known.doubles.get(at) ?? 0) < known.piece) ? "doubling"
            : known.real.has(word) ? "real"
            : isRudeWord(word) || (hasBadWords(word) && !FOREIGN_ONLY[lang]?.includes(word)) ? "rude"
            : "";
          if (wrong) expect.fail(`${count} letters, focus ${focused}: "${word}" (${wrong})`);
        }
      }
    }
  });

  it("has enough different words at every stage for the newest letter", () => {
    const random = seeded(5);
    for (let count = 6; count <= order.length; count++) {
      const focused = order[count - 1]!;
      if (LOAN_LETTERS[lang].includes(focused)) continue;
      const filter = { letters: new Set(order.slice(0, count)), focused };
      const words = new Set(Array.from({ length: 400 }, () => data.pseudo.nextWord(filter, random, maxPseudoLength(count))));
      expect(words.size, `${count} letters, focus ${focused}`).toBeGreaterThan(100);
    }
  });

  it("the same seed gives the same words, and any set of letters gets an answer", () => {
    const words = (seed: number) => {
      const random = seeded(seed);
      return Array.from({ length: 300 }, (_, i) => {
        const letters = new Set(Array.from({ length: 6 + (i % 7) }, () => order[Math.floor(random() * order.length)]!));
        return data.pseudo.nextWord({ letters, focused: [...letters][0]! }, random);
      });
    };
    expect(words(3)).toEqual(words(3));
  });

  it("a lesson: no made-up word twice, never more than 35 % of them unless the learner asks", () => {
    for (let count = 6; count <= order.length; count++) for (const focused of [order[count - 1]!, order[0]!]) {
      const filter = { letters: new Set(order.slice(0, count)), focused };
      const tokens = keyLessonText(data, filter, 80, seeded(count));
      expect(tokens).toHaveLength(80);
      const made = tokens.filter((token) => token.kind === "pseudo").map((token) => token.text);
      expect(new Set(made).size).toBe(made.length);
      for (const [i, token] of tokens.entries()) {
        expect(token.kind === "word").toBe(data.wordSet.has(token.text));
        if (i) expect(token.text).not.toBe(tokens[i - 1]!.text);
        // the lesson is cut after about 150 characters, so the share holds at every length
        const share = tokens.slice(0, i + 1).filter((t) => t.kind === "pseudo").length / (i + 1);
        if (share > MAX_PSEUDO_SHARE) expect.fail(`${count} letters: ${share} after ${i + 1} words`);
      }
      const asked = keyLessonText(data, filter, 80, seeded(count), { percent: 60 }).filter((token) => token.kind === "pseudo").length;
      if (!LOAN_LETTERS[lang].includes(focused)) expect(Math.abs(asked - 48)).toBeLessThanOrEqual(3);
      expect(keyLessonText(data, filter, 80, seeded(count), { percent: 100 }).every((token) => token.kind === "pseudo")).toBe(!LOAN_LETTERS[lang].includes(focused));
    }
  });

  it("refuses the rude roots in their usual disguises and knows large dictionaries", () => {
    const rude = { en: ["fukt", "phuks", "kuntis", "niglet", "assbag", "dumass"], ru: ["нахуяр", "жидовы", "засран"], es: ["putino", "follaro", "encular", "cabronel"], de: ["fukt", "assbag"], fr: ["putino", "fukt"], pt: ["putino", "fukt"] }[lang];
    expect(rude.filter((word) => data.pseudo.refusal(word) === "")).toEqual([]);
    const real = { en: ["retinas", "resinate", "sharia", "anions"], ru: ["снесена", "тесание", "насест"], es: ["cancion", "asesina", "calina"], de: ["steinern", "rasten"], fr: ["tirais", "sentira"], pt: ["cansara", "tornaria"] }[lang];
    expect(real.filter((word) => data.pseudo.refusal(word) === "")).toEqual([]);
    expect(pseudoRoots(lang).length).toBeGreaterThan(90);
  });

  it("the shipped pieces are those of the shipped word list", () => {
    const file = readFileSync(path.join(repoRoot, "content", "typing", `pieces-${lang}.txt`), "utf8");
    expect(file.split("\n").slice(0, 3)).toEqual(cutPieces(lang, data.words));
  });
});

describe("letters without made-up words", () => {
  it.each(["k", "w"])("Spanish %s: real words with it, and other words, never one word again and again", (focused) => {
    const data = loadData("es");
    const letters = new Set(data.letterOrder);
    const tokens = keyLessonText(data, { letters, focused }, 80, seeded(4));
    const pool = realWordPool(data.words, { letters, focused });
    const carriers = tokens.filter((token) => token.text.includes(focused));
    expect(carriers.length).toBeGreaterThan(20);
    expect(carriers.every((token) => token.kind === "word" && pool.includes(token.text))).toBe(true);
    expect(tokens.filter((token) => token.kind === "pseudo").length / 80).toBeLessThanOrEqual(MAX_PSEUDO_SHARE);
  });
});

describe("weak pairs", () => {
  const data = loadData("en");
  const letters = new Set(data.letterOrder.slice(0, 15));

  it("a slow or mistyped pair weighs more, at most three times; the usual ones and rare facts do not count", () => {
    const factors = weakPairs({ th: [100, 20_000, 0], ro: [100, 40_000, 0], sh: [100, 22_000, 40], ou: [3, 9000, 0], qu: [50, 50_000, 0], he: [100, 20_000, 0] }, "en", letters);
    expect(factors.get("ro")).toBeGreaterThan(2);
    expect(factors.get("sh")).toBeGreaterThan(1.15);
    expect(Math.max(...factors.values())).toBeLessThanOrEqual(3);
    for (const pair of ["th", "he", "ou", "qu"]) expect(factors.has(pair)).toBe(false);
  });

  it("brings the pair up more often, and the words stay varied", () => {
    const words = (weak?: Map<string, number>) => {
      const random = seeded(8);
      const filter = { letters, focused: "e", weakPairs: weak };
      return Array.from({ length: 1000 }, () => data.pseudo.nextWord(filter, random, 8));
    };
    const plain = words();
    const steered = words(new Map([["ro", 3]]));
    const share = (list: string[]) => list.filter((word) => word.includes("ro")).length;
    expect(share(steered)).toBeGreaterThan(share(plain) * 1.8);
    expect(new Set(steered).size).toBeGreaterThan(850);
  });

  it("the pairs of the owner's state reach the lesson; without them the text is the usual one", () => {
    const state = emptyState();
    const text = () => planLessonFrom(data, { typingKeysPseudoPercent: 100 }, state, seeded(2)).tokens.map((token) => token.text).join(" ");
    const usual = text();
    state.pairs = { et: [50, 10_000, 0], in: [50, 10_000, 0], he: [50, 60_000, 10] };
    expect(text()).not.toBe(usual);
    state.pairs = {};
    expect(text()).toBe(usual);
  });
});

describe("made-up words and accents", () => {
  it("refuses a real or rude word also when it is spelled without or with accents", () => {
    // metre, konig, comeca: real words without their accents
    for (const [lang, word] of [["fr", "metre"], ["de", "konig"], ["pt", "comeca"]] as const) expect(loadData(lang).pseudo.refusal(word), word).toBe("real");
    // a rude root under an accent
    for (const word of ["p\u00e9dez", "n\u00e9grez"]) expect(loadData("fr").pseudo.refusal(word), word).not.toBe("");
  });
});
