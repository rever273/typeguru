import { describe, expect, it } from "vitest";
import { appended } from "../src/components/touchTyping";

describe("on-screen keyboard", () => {
  it("takes what was added at the end of the field", () => {
    expect(appended("", "a")).toBe("a");
    expect(appended("ca", "cat")).toBe("t");
    expect(appended("cat", "cat ")).toBe(" ");
  });

  it("counts nothing for a deletion or a rewrite of earlier letters", () => {
    expect(appended("cat", "ca")).toBe("");
    expect(appended("teh", "the")).toBe("");
    expect(appended("teh", "the ")).toBe(" ");
  });
});
