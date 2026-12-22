import { describe, expect, it } from "vitest";
import { toolOf, toolPress, worldKey } from "../src/world/worldKeys";

describe("the keys of TypeWorld", () => {
  it("reads B, X and R by the letters of a Latin layout, and by the key's place in any other", () => {
    expect(worldKey({ key: "b", code: "KeyB" })).toBe("b");
    expect(worldKey({ key: "X", code: "KeyX" })).toBe("x");
    // Dvorak: the letter b is on the N key, and the B key types x
    expect(worldKey({ key: "b", code: "KeyN" })).toBe("b");
    expect(worldKey({ key: "x", code: "KeyB" })).toBe("x");
    // Russian and Hindi
    expect(worldKey({ key: "\u0438", code: "KeyB" })).toBe("b");
    expect(worldKey({ key: "\u0447", code: "KeyX" })).toBe("x");
    expect(worldKey({ key: "\u043a", code: "KeyR" })).toBe("r");
    expect(worldKey({ key: "\u0935", code: "KeyB" })).toBe("b");
    expect(worldKey({ key: "\u0444", code: "KeyA" })).toBe("\u0444");
    expect(worldKey({ key: "Escape", code: "Escape" })).toBe("escape");
  });

  it("a held key acts once", () => {
    expect([toolOf("b", false), toolOf("x", false), toolOf("r", false)]).toEqual(["build", "destroy", null]);
    expect([toolOf("b", true), toolOf("x", true)]).toEqual([null, null]);
  });

  it("the first press only switches the tool, the next one acts where the pointer is", () => {
    const now = { mode: "build", asking: false, target: "build" as string | undefined };
    expect(toolPress("destroy", now)).toBe("switch");
    expect(toolPress("build", now)).toBe("act");
    expect(toolPress("destroy", { ...now, mode: "destroy", target: "destroy" })).toBe("act");
    // nothing under the pointer, or something this tool does nothing with
    expect(toolPress("build", { ...now, target: undefined })).toBe("none");
    expect(toolPress("destroy", { ...now, mode: "destroy", target: "build" })).toBe("none");
    // the explanation of destroying is open: neither key does anything behind it
    expect(toolPress("destroy", { ...now, mode: "destroy", asking: true, target: "destroy" })).toBe("none");
    expect(toolPress("build", { ...now, mode: "destroy", asking: true })).toBe("none");
  });
});
