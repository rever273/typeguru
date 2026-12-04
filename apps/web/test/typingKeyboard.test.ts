import { describe, expect, it } from "vitest";
import { thumbFor } from "../src/components/TypingKeyboard";

describe("thumb for the space bar", () => {
  it("is on the hand opposite to the previous character", () => {
    expect(thumbFor("e")).toBe("r");
    expect(thumbFor("n")).toBe("l");
    expect(thumbFor("N")).toBe("l"); // the Shift finger does not count
    expect(thumbFor(".")).toBe("l");
    expect(thumbFor("ф", "ru")).toBe("r");
    expect(thumbFor("о", "ru")).toBe("l");
    expect(thumbFor(null)).toBe("r");
  });
});
