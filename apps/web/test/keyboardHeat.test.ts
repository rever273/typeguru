import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TYPING_LANGUAGES, TYPING_PROFILES } from "@typeguru/contracts";
import type { TypingKeyState } from "../src/api";
import { keyboardLayouts, keyFor, TypingKeyboard } from "../src/components/TypingKeyboard";
import { keyHeatOf } from "../src/components/keyboardHeat";

const key = (letter: string, cpm: number | null, included = true): TypingKeyState => ({ letter, included, focused: false, confidence: null, bestConfidence: null, cpm, lessons: cpm === null ? 0 : 3, errorRate: 0, readiness: 0, goalReadiness: cpm === null ? 0 : cpm / 400 });
const of = (...keys: TypingKeyState[]) => ({ keys, targetCpm: 200, goalCpm: 400 });

describe("the keyboard by the person's progress", () => {
  it("waits until half of the open letters have a speed", () => {
    expect(keyHeatOf(of(key("e", null), key("n", null)), "en")).toBeNull();
    expect(keyHeatOf(of(key("e", 100), key("n", null), key("i", null)), "en")).toBeNull();
    expect(keyHeatOf(of(key("e", 100), key("n", null)), "en")).not.toBeNull();
  });

  it("gives the open letters their share of the goal, leaves out the closed ones", () => {
    expect([...keyHeatOf(of(key("e", 100), key("n", 500), key("i", null), key("z", null, false)), "en", "standard")!]).toEqual([["e", 25], ["n", 100], ["i", null]]);
  });

  it("finds the letters on every layout; a shared key shows the letter it types by itself", () => {
    for (const lang of TYPING_LANGUAGES)
      for (const id of keyboardLayouts(lang)) {
        const letters = [...TYPING_PROFILES[lang].alphabet];
        const heat = keyHeatOf(of(...letters.map((l, i) => key(l, 4 * (i + 1)))), lang, id)!;
        letters.forEach((l, i) => {
          const stroke = keyFor(l, lang, id)!;
          expect(heat.has(stroke.key), `${lang}/${id}/${l}`).toBe(true);
          if (stroke.key === l) expect(heat.get(stroke.key), `${lang}/${id}/${l}`).toBe(i + 1);
        });
      }
  });

  it("draws the switch only when asked and with the hands, and no finger colours while it is on", () => {
    const draw = (props: object) => renderToStaticMarkup(createElement(TypingKeyboard, { next: null, hands: true, ...props }));
    const heat = keyHeatOf(of(key("e", 100)), "en");
    expect(draw({})).not.toContain("keyboard-heat");
    expect(draw({ heatSwitch: true })).toContain("keyboard-heat");
    expect(draw({ heatSwitch: true, hands: false })).not.toContain("keyboard-heat");
    expect(draw({})).toContain("#1dd1a1");
    expect(draw({ heat })).not.toContain("#1dd1a1");
  });
});
