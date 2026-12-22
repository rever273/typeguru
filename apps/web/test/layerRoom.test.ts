import { describe, expect, it } from "vitest";
import { LayerRoom } from "../src/world/layerRoom";

describe("2026-12-22 places of the shared texture array", () => {
  it("never passes the card's limit, and the cubes keep their places whatever loads first", () => {
    const cubes = new Set(["a", "b", "c"]);
    const room = new LayerRoom(() => cubes);
    room.max = 8;
    const shapes = Array.from({ length: 20 }, (_, i) => room.take(`shape${i}`));
    expect(shapes.filter(Boolean)).toHaveLength(5);
    // a surface a cube shares with a shape is within the reserve
    expect([...cubes].every((key) => room.take(key))).toBe(true);
    room.clear();
    expect(room.take("shape")).toBe(true);
  });
});
