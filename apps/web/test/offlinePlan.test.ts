import { afterEach, expect, it, vi } from "vitest";
import type { TypingKeyState } from "@typeguru/contracts";
import { makeOfflinePlan } from "../src/offline/offlinePlan";

vi.mock("../src/offline/keyData", async () => {
  const { loadData } = await import("../../../packages/core/test/helpers");
  return { default: loadData() };
});

afterEach(() => vi.unstubAllGlobals());

it("recovers the weakest open key from an older cached plan", async () => {
  const base = { included: true, focused: false, confidence: 1.25, bestConfidence: 1.5, cpm: 250, lessons: 12, errorRate: 0, readiness: 1.5, goalReadiness: 1 };
  const open = ["e", "n", "i", "a", "r", "l"];
  const keys: TypingKeyState[] = open.map((letter) => ({ ...base, letter }));
  keys[0] = { ...keys[0]!, cpm: 140, confidence: 0.7 };
  keys[1] = { ...keys[1]!, focused: true };
  vi.stubGlobal("localStorage", {
    getItem: () => JSON.stringify({ open, focused: "n", lessonNumber: 13, targetCpm: 200, goalCpm: 375, keys }),
  });

  const plan = await makeOfflinePlan();
  expect(plan.keys.filter((key) => key.included).map((key) => key.letter)).toEqual(open);
  expect(plan.keys.filter((key) => key.focused).map((key) => key.letter)).toEqual(["e"]);
  // three words in four carry the focus; every word is made of the open letters
  expect(plan.tokens.filter((token) => token.text.includes("e")).length).toBeGreaterThanOrEqual(plan.tokens.length * 0.6);
  expect(plan.tokens.every((token) => [...token.text].every((ch) => open.includes(ch)))).toBe(true);
});

it("a first visit to a language page practises offline in that language", async () => {
  vi.stubGlobal("localStorage", { getItem: () => null });
  const plan = await makeOfflinePlan("de");
  expect(plan.lang).toBe("de");
});
