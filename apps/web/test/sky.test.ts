import { describe, expect, it } from "vitest";
import { Color, SRGBColorSpace } from "three";
import { BLOCK_TYPES } from "@typeguru/core";
import { daylight, motionOf } from "../src/world/sky";

const light = (hex: number) => {
  const hsl = { h: 0, s: 0, l: 0 };
  new Color(hex).getHSL(hsl, SRGBColorSpace);
  return hsl.l;
};

describe("TypeWorld sky: daylight, wind and boats", () => {
  it("is a bright day at every hour, a little different with the hour and by chance", () => {
    for (let h = 0; h < 24; h += 0.25)
      for (const chance of [0, 0.5, 1]) {
        const d = daylight(h, chance);
        // never a night: a bright, warm-to-white sun of about the same strength, a light sky
        expect(light(d.sun), `${h} ${chance}`).toBeGreaterThan(0.8);
        expect(d.sunScale).toBeGreaterThan(0.95);
        expect(d.sunScale).toBeLessThan(1.06);
        expect(light(d.background)).toBeGreaterThan(0.75);
        expect(Math.abs(d.turn)).toBeLessThan(0.7);
      }
    // midday is the light the world was designed in
    expect(daylight(12, 0.5)).toMatchObject({ sun: 0xfff3dc, background: 0xa9dcf2, turn: 0 });
    // morning, afternoon and evening differ from midday and from each other
    const turns = [7, 12, 17, 22].map((h) => daylight(h, 0.5).turn);
    expect(new Set(turns).size).toBe(4);
    // after midnight it is still the evening's light, eased into the morning's over the hour before 5
    expect(daylight(2, 0.5)).toEqual(daylight(22, 0.5));
    expect(daylight(4.5, 0.5).turn).toBeLessThan(daylight(3, 0.5).turn);
    // two openings at the same hour differ slightly
    expect(daylight(12, 0.1)).not.toEqual(daylight(12, 0.9));
  });

  it("sways the plants and rocks the boats, nothing else", () => {
    const moving = BLOCK_TYPES.filter((t) => motionOf(t.shape)).map((t) => `${t.shape}:${motionOf(t.shape)}`);
    expect(moving.some((m) => m === "treeOak:sway")).toBe(true);
    expect(moving.some((m) => m === "boat:bob")).toBe(true);
    expect(moving.some((m) => m === "buoy:bob")).toBe(true);
    expect(motionOf("cube")).toBeUndefined();
    expect(motionOf("roof")).toBeUndefined();
  });

  it("moves single parts on the faces they belong to", () => {
    const parts = BLOCK_TYPES.flatMap((t) => t.faces.map((f, i) => ({ id: t.id, motion: motionOf(t.shape, i, f.p), p: f.p }))).filter((x) => x.motion);
    const of = (id: string) => parts.filter((x) => x.id === id).map((x) => `${x.motion}:${x.p}`);
    expect(of("torch")).toEqual(["flame:flame"]);
    expect(of("teleporter")).toEqual(["rings:light"]);
    expect(of("magic_portal")).toEqual(["swirl:portal"]);
    for (const shape of ["windmill", "ferrisWheel", "globe"]) expect(BLOCK_TYPES.some((t) => t.shape === shape)).toBe(true);
    // a motion that only changes brightness belongs to a glowing face; the others turn lit parts
    expect(of("traffic_light")).toEqual(["stop:light", "ready:light", "go:light"]);
    expect(of("banner_red")).toEqual(["flag:plain", "flag:metal"]);
    expect(of("window_white")).toEqual(["windows:window"]);
    // the lights that only change brightness belong to glowing faces
    const brightness = new Set(["flame", "rings", "glow", "blink", "swirl", "stop", "ready", "go", "flicker", "twinkle", "baubles", "neon"]);
    for (const x of parts) {
      if (brightness.has(x.motion!)) expect(["flame", "light", "portal"].includes(x.p), `${x.id} ${x.motion} on ${x.p}`).toBe(true);
    }
    // the owner's list of 2026-12-19: water, smoke, fans, awnings, sails, lava and car paint move too
    expect(of("fountain")).toEqual(["water:glass"]);
    expect(of("chimney_brick")).toContain("smoke:plain");
    expect(of("car")).toContain("paint:plain");
    expect(parts.some((x) => x.motion === "lava")).toBe(true);
  });
});
