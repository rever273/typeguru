import { describe, expect, it } from "vitest";
import { typingGoal, TYPING_PROFILES } from "@typeguru/contracts";
import { emptyState, keyLessonText, planLessonFrom } from "../src/index.js";
import { loadData, seeded } from "./helpers.js";

const data = loadData("pt");
const goals = (text: string) => [...text].map((ch) => typingGoal("pt", ch));

describe("Portuguese lesson data", () => {
  it("has all 27 goals and real words in Brazilian spelling, none rude", () => {
    expect([...data.letterOrder].sort()).toEqual([...TYPING_PROFILES.pt.alphabet].sort());
    for (const word of ["merda", "porra", "caralho", "puta", "bunda", "foder", "sexo", "viado", "idiota", "estupro"]) expect(data.wordSet.has(word)).toBe(false);
    for (const word of ["the", "you", "voce", "nao", "tambem", "idéia", "vôo", "pára", "facto", "telemóvel"]) expect(data.wordSet.has(word)).toBe(false);
    for (const word of ["você", "não", "também", "ideia", "voo", "fato", "ônibus", "time", "coração", "show", "yoga", "web"]) expect(data.wordSet.has(word)).toBe(true);
  });

  it("gives the first lesson in the first six letters", () => {
    const first = planLessonFrom(data, {}, emptyState(), seeded(247));
    expect(first.open).toHaveLength(6);
    expect(first.tokens.length).toBeGreaterThan(12);
    for (const word of first.tokens) for (const goal of goals(word.text)) expect(first.open).toContain(goal);
  });

  it("uses open letters only at every step of the letter order", () => {
    for (let count = 6; count <= data.letterOrder.length; count++) {
      const letters = new Set(data.letterOrder.slice(0, count));
      const tokens = keyLessonText(data, { letters, focused: data.letterOrder[count - 1]! }, 40, seeded(count));
      expect(tokens.length, `${count} letters`).toBeGreaterThan(12);
      for (const { text } of tokens) for (const goal of goals(text)) expect(letters.has(goal!), `${count} letters: ${text}`).toBe(true);
    }
  });

  it("gives text with a rare letter in focus", () => {
    const letters = new Set(data.letterOrder);
    for (const focused of "çkwyx") {
      const tokens = keyLessonText(data, { letters, focused }, 40, seeded(focused.charCodeAt(0)));
      expect(tokens.filter(({ text }) => goals(text).includes(focused)).length, focused).toBeGreaterThan(3);
    }
  });
});
