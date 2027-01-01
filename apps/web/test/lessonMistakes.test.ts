import { describe, expect, it, vi } from "vitest";
import { MAX_ERRORS_PER_CHAR, validateCompletion } from "@typeguru/core";
import { acceptKey, completeBody, countMistake, newEngine, readPress, textOf, tokenIndexes, type Engine } from "../src/pages/lesson/typingEngine";

vi.mock("../src/arrival", () => ({ sendFirstArrival: async () => undefined, arrivalSettled: async () => undefined }));

const tokens = [{ text: "ran", kind: "word" as const }, { text: "Ant", kind: "word" as const }];
const text = textOf(tokens);
const tokenAt = tokenIndexes(tokens);
let at = 0;
const read = (e: Engine, key: string) => readPress(e, text, key, { at: (at += 400), fromEvent: true }, key !== key.toLowerCase(), "en", false);
const press = (e: Engine, key: string) => {
  const taken = read(e, key);
  if (taken.verdict === "right") acceptKey(e, taken);
  else countMistake(e, taken, tokenAt);
};

describe("far too many wrong keys on one word", () => {
  it("are counted up to what the server takes, so the honest lesson is still saved", () => {
    const e = newEngine();
    press(e, "r");
    for (let i = 0; i < 200; i++) press(e, "x");
    for (const key of text.slice(1)) press(e, key);
    const body = completeBody(e, tokens, "en");
    expect(() => validateCompletion(tokens, body, "en")).not.toThrow();
    expect(body.errors).toBe(MAX_ERRORS_PER_CHAR * 3);
    expect(body.charsTyped - body.errors).toBe(text.length);
    expect(body.keyStats.reduce((sum, p) => sum + p.errors, 0)).toBeLessThanOrEqual(body.errors);
  });

  it("the presses of an accented letter are kept with its key, for the chart of that key", () => {
    // Spanish: a-acute is typed on the key of "a"
    const words = [{ text: "p\u00e1pa", kind: "word" as const }];
    const line = textOf(words);
    const e = newEngine();
    for (const key of line) acceptKey(e, readPress(e, line, key, { at: (at += 400), fromEvent: true }, false, "es", false));
    expect([...e.presses.keys()].sort()).toEqual(["a", "p"]);
    expect(e.presses.get("a")).toHaveLength(2);
  });
});
