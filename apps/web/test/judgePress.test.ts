import { describe, expect, it } from "vitest";
import { judgePress } from "../src/components/judgePress";

describe("a press", () => {
  it("with the wrong Shift is a small mistake, on letters and on marks", () => {
    expect(judgePress("A", "a", true, "en")).toBe("slip");
    expect(judgePress("a", "A", false, "en")).toBe("slip");
    expect(judgePress("1", "!", false, "en")).toBe("slip");
    expect(judgePress("!", "1", true, "en")).toBe("slip");
    expect(judgePress('"', "'", true, "en")).toBe("slip");
    expect(judgePress("Ж", "ж", true, "ru")).toBe("slip");
    expect(judgePress(",", ".", true, "ru")).toBe("slip"); // one key of the Russian layout
  });

  it("of another key is a wrong key, with Shift or without", () => {
    expect(judgePress("s", "a", false, "en")).toBe("wrong");
    expect(judgePress("S", "a", true, "en")).toBe("wrong");
    expect(judgePress("@", "!", true, "en")).toBe("wrong");
    expect(judgePress(",", ".", false, "en")).toBe("wrong");
    expect(judgePress(" ", "a", false, "en")).toBe("wrong");
  });

  it("is right when the character is, and with Caps Lock left on", () => {
    expect(judgePress("a", "a", false, "en")).toBe("right");
    expect(judgePress("A", "A", true, "en")).toBe("right");
    expect(judgePress("!", "!", true, "en")).toBe("right");
    expect(judgePress("A", "a", false, "en")).toBe("right");
  });
});
