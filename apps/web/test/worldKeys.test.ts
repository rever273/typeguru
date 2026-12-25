import { describe, expect, it } from "vitest";
import { toolPress } from "../src/world/worldKeys";

describe("the keys of TypeWorld", () => {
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
