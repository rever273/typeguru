import { describe, expect, it } from "vitest";
import { appended } from "../src/components/touchTyping";

describe("on-screen keyboard", () => {
  it("takes what was added at the end of the field", () => {
    expect(appended("", "a")).toBe("a");
    expect(appended("ca", "cat")).toBe("t");
    expect(appended("cat", "cat ")).toBe(" ");
  });

  it("takes an accent put on the last letter, or a letter put under an accent, as a new character", () => {
    expect(appended("ca", "c\u00e3")).toBe("\u00e3");
    expect(appended("c\u00b4", "c\u00e1")).toBe("\u00e1");
    expect(appended("ca", "ca\u0303")).toBe("\u00e3");
    expect(appended("", "\u00e4")).toBe("\u00e4");
    // another letter in its place is a correction
    expect(appended("ca", "co")).toBe("");
    expect(appended("ce", "c\u00e3")).toBe("");
  });

  it("counts nothing for a deletion or a rewrite of earlier letters", () => {
    expect(appended("cat", "ca")).toBe("");
    expect(appended("teh", "the")).toBe("");
    expect(appended("teh", "the ")).toBe(" ");
  });
});
