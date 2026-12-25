import { describe, expect, it } from "vitest";
import { keyboardOf, matches, TOUCH_QUERY } from "../src/components/phone";

const field = { matches: () => true } as unknown as Element;
const page = { matches: () => false } as unknown as Element;

describe("which keyboard a letter came from", () => {
  it("is a real one without a focused field: the on-screen keyboard cannot be open then", () => {
    expect(keyboardOf(null, 780, 780)).toBe("real");
    expect(keyboardOf(page, 780, 780)).toBe("real");
  });
  it("is the on-screen one when a field is focused and a part of the window is covered", () => {
    expect(keyboardOf(field, 780, 460)).toBe("screen");
  });
  it("cannot be told when nothing is covered (a small toolbar is not a keyboard) or the height is unknown", () => {
    expect(keyboardOf(field, 780, 780)).toBeNull();
    expect(keyboardOf(field, 780, 720)).toBeNull();
    expect(keyboardOf(field, 780, undefined)).toBeNull();
  });
  it("takes no screen for a phone where there is no window", () => {
    expect(matches(TOUCH_QUERY)).toBe(false);
  });
});
