import { describe, expect, it } from "vitest";
import { admitSound, MAX_LATE_MS, MIN_GAP_MS } from "../src/practiceSounds";
import { placementSound } from "../src/world/blockSounds";

it("selects placement sounds by material and gives unique and indoor objects a chime", () => {
  expect(placementSound("grass")).toBe("soft");
  expect(placementSound("bench")).toBe("wood");
  expect(placementSound("red_brick")).toBe("solid");
  expect(placementSound("wall_clock")).toBe("special");
  expect(placementSound("fountain")).toBe("special");
});

describe("key sounds", () => {
  it("plays one sound for a burst of keys handled at once", () => {
    const played = Array.from({ length: 40 }, (_, i) => admitSound("shoot", 1000 + i * 0.5, 1000 + i * 0.5)).filter(Boolean);
    expect(played).toHaveLength(1);
  });

  it("stays silent for keys that waited while the page was stalled, however slowly they are handled afterwards", () => {
    const pressed = 5000;
    const handled = Array.from({ length: 20 }, (_, i) => admitSound("incorrect", pressed + MAX_LATE_MS + 1 + i * 50, pressed + i));
    expect(handled).toEqual(Array(20).fill(false));
  });

  it("keeps every key of fast typing", () => {
    const at = (i: number) => 9000 + i * (MIN_GAP_MS + 20);
    expect(Array.from({ length: 10 }, (_, i) => admitSound("shoot", at(i), at(i)))).toEqual(Array(10).fill(true));
  });
});
