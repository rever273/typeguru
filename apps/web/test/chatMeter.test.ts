import { describe, expect, it } from "vitest";
import { emptyMeter, meterStep, meterWpm, type TypingMeter } from "../src/chat/logic";

/** types `text` one character at a time, `ms` apart */
function typeText(text: string, ms: number, m: TypingMeter = emptyMeter(), before = "", from = 1000): TypingMeter {
  for (let i = 1; i <= text.length; i++) m = meterStep(m, before + text.slice(0, i - 1), before + text.slice(0, i), from + i * ms);
  return m;
}

describe("typing speed of a chat message", () => {
  const text = "hello there, friend"; // 19 characters

  it("is characters ÷ 5 per minute of typing", () => {
    expect(meterWpm(typeText(text, 200), text)).toBe(60); // 5 characters a second
  });
  it("does not count a long pause", () => {
    const first = typeText(text.slice(0, 10), 200);
    const both = typeText(text.slice(10), 200, first, text.slice(0, 10), 60_000);
    expect(meterWpm(both, text)).toBe(60);
  });
  it("says nothing about short, pasted or emptied messages", () => {
    expect(meterWpm(typeText("hi", 200), "hi")).toBeUndefined();
    expect(meterWpm(meterStep(emptyMeter(), "", "a pasted sentence of some length", 1000), "a pasted sentence of some length")).toBeUndefined();
    expect(meterStep(typeText(text, 200), text, "", 9000)).toEqual(emptyMeter());
  });
  it("does not believe an impossible speed", () => {
    expect(meterWpm(typeText("x".repeat(80), 13), "x".repeat(80))).toBeUndefined();
  });
});
