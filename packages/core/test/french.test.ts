import { describe, expect, it } from "vitest";
import { typingGoal, TYPING_PROFILES } from "@typeguru/contracts";
import { bookTokens, emptyState, keyLessonText, planLessonFrom, realWordPool, withExtras } from "../src/index.js";
import { loadData, seeded } from "./helpers.js";

const data = loadData("fr");
const order = data.letterOrder;
const goals = (word: string) => [...word].map((ch) => typingGoal("fr", ch)!);
const RUDE = ["merde", "putain", "cul", "con", "connard", "salope", "bite", "couilles", "baiser", "viol", "seins", "nègre", "pédé", "enculé", "foutre", "sexe"];

describe("French lesson data", () => {
  it("has all 30 goals in the order and no rude word in the list", () => {
    expect(order).toHaveLength(30);
    expect([...order].sort()).toEqual([...TYPING_PROFILES.fr.alphabet].sort());
    for (const word of RUDE) expect(data.wordSet.has(word)).toBe(false);
    for (const word of ["de", "école", "être", "garçon", "déjà", "violon", "chut"]) expect(data.wordSet.has(word)).toBe(true);
    for (const word of ["soeur", "coeur", "voila", "the", "jusqu"]) expect(data.wordSet.has(word)).toBe(false);
  });

  it("generates only open letters at every step of the order", () => {
    const random = seeded(22);
    const first = planLessonFrom(data, {}, emptyState(), random);
    expect(first.open).toEqual([...order.slice(0, 6)]);
    for (let count = 6; count <= order.length; count++) {
      const letters = new Set(order.slice(0, count));
      const tokens = keyLessonText(data, { letters, focused: order[count - 1]! }, 30, random);
      expect(tokens.length).toBe(30);
      for (const token of tokens) for (const goal of goals(token.text)) expect(letters.has(goal)).toBe(true);
    }
  });

  it("gives a text with each rare letter in focus, when it opens and later", () => {
    for (const focused of ["é", "è", "ç", "à", "k", "w"]) {
      for (const count of [order.indexOf(focused) + 1, order.length]) {
        const filter = { letters: new Set(order.slice(0, count)), focused };
        const tokens = keyLessonText(data, filter, 30, seeded(count));
        expect(tokens.filter((t) => t.text.includes(focused)).length).toBeGreaterThan(5);
      }
    }
    expect(realWordPool(data.words, { letters: new Set(order), focused: "à" })).toContain("déjà");
  });

  it("never asks for a capital of a letter with an accent or cedilla", () => {
    const words = ["été", "à", "ça", "être", "école"].map((text) => ({ text, kind: "word" as const }));
    const random = seeded(5);
    for (let i = 0; i < 50; i++) {
      for (const token of withExtras(words, { capitals: 1, punctuation: 1 }, random, "fr")) expect(token.text).not.toMatch(/[ÉÈÀÇÊ]/u);
    }
    expect(bookTokens("Été comme hiver.", "fr", { capitals: true, punctuation: true })).toBeNull();
  });

  it("keeps a space for the apostrophe when the marks are off", () => {
    const tokens = bookTokens("Voici l'homme.", "fr", { capitals: false, punctuation: false });
    expect(tokens?.map((t) => t.text)).toEqual(["voici", "l", "homme"]);
  });
});
