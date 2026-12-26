import { describe, expect, it } from "vitest";
import { typingGoal, TYPING_LANGUAGES, type TestTyped, type TypingLanguage } from "@typeguru/contracts";
import { planTestWords, testLength, testTokens, type KeyData } from "../src/index.js";

const rng = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const WORDS = { en: ["house", "river", "tree", "old", "small", "money", "window"], ru: ["дом", "река", "дерево", "старый", "окно", "деньги"], es: ["casa", "río", "árbol", "viejo", "niño", "ventana"],
  de: ["haus", "größe", "alt", "fluss", "geld", "fenster"], fr: ["maison", "rivière", "arbre", "leçon", "vieux", "argent"], pt: ["casa", "coração", "velho", "rio", "janela", "pão"] };
const PLAIN: TestTyped = { kind: "words", minutes: 1, capitals: false, punctuation: false, numbers: false };
const text = (words: ReturnType<typeof planTestWords>, typed: TestTyped, lang: TypingLanguage) => testTokens(words, [], typed, lang)!.map((t) => t.text).join(" ");

describe("words of the Test mode (D245)", () => {
  it("only shows or hides what the switches add; the words stay", () => {
    for (const lang of TYPING_LANGUAGES)
      for (let seed = 1; seed < 30; seed++) {
        const words = planTestWords({ words: WORDS[lang], lang } as unknown as KeyData, 200, rng(seed));
        const plain = text(words, PLAIN, lang);
        expect(plain.length).toBeGreaterThanOrEqual(200);
        expect(plain.length).toBeLessThan(215);
        expect(plain.split(" ").every((w) => WORDS[lang].includes(w))).toBe(true);
        const capitals = text(words, { ...PLAIN, capitals: true }, lang);
        expect(capitals.toLowerCase()).toBe(plain);
        expect(capitals).toMatch(/^\p{Lu}/u);
        const marked = text(words, { ...PLAIN, punctuation: true }, lang);
        expect(marked.replace(/[^\p{L} ]/gu, "")).toBe(plain);
        expect(marked).toMatch(/[.?!]$/);
        // pairs are closed, and every character has a key
        expect((marked.match(/"/g) ?? []).length % 2).toBe(0);
        for (const [a, b] of ["()", "¿?", "¡!"].map((p) => [...p])) if (a === "(" || lang === "es") expect(marked.split(a!).length, marked).toBe(marked.split(b!).length);
        expect(text(words, { ...PLAIN, numbers: true }, lang)).toMatch(/\d/);
        const all = text(words, { kind: "words", minutes: 3, capitals: true, punctuation: true, numbers: true }, lang);
        for (const ch of all.replace(/[ \d]/g, "")) expect(typingGoal(lang, ch.toLowerCase()) ?? (/[.,?!:;"()¿¡]/.test(ch) ? ch : null), ch).not.toBeNull();
        expect(all.startsWith(text(words, { ...PLAIN, capitals: true, punctuation: true, numbers: true }, lang))).toBe(true);
      }
  });

  it("adds capitals, marks and numbers about as often as ordinary writing", () => {
    const share = (typed: TestTyped, has: RegExp) => {
      const random = rng(7);
      const all = Array.from({ length: 300 }, () => text(planTestWords({ words: WORDS.en, lang: "en" } as unknown as KeyData, 200, random), { ...typed, minutes: 3 }, "en").split(" ")).flat();
      return all.filter((w) => has.test(w)).length / all.length;
    };
    const near = (value: number, low: number, high: number) => { expect(value).toBeGreaterThan(low); expect(value).toBeLessThan(high); };
    near(share({ ...PLAIN, capitals: true }, /[A-Z]/), 0.08, 0.13);
    near(share({ ...PLAIN, punctuation: true }, /[^a-z]/), 0.15, 0.22);
    near(share({ ...PLAIN, numbers: true }, /\d/), 0.03, 0.06);
  });

  it("is sized by the usual speed and the minutes, within limits", () => {
    expect([testLength(null, 1), testLength(300, 2), testLength(20, 1), testLength(5000, 3)]).toEqual([200, 600, 100, 3000]);
  });

  it("knows only the texts that were issued", () => {
    const words = planTestWords({ words: WORDS.en, lang: "en" } as unknown as KeyData, 200, rng(1));
    expect(testTokens(words, [], { ...PLAIN, kind: "books" }, "en")).toBeNull();
    expect(testTokens(words.slice(0, 1), [], { ...PLAIN, minutes: 2 }, "en")).toBeNull();
    expect(testTokens(words, ["One, two.", "Three."].map((text) => ({ text, title: "", author: "" })), { ...PLAIN, kind: "books", minutes: 2 }, "en")).toEqual([{ text: "three", kind: "word" }]);
  });
});
