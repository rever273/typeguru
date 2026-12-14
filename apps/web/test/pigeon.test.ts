import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BLOCK_TYPES } from "@typeguru/core";
import { perchOf, Pigeon, type Perch } from "../src/world/pigeon";

const letter = (c: string) => BLOCK_TYPES.find((t) => t.shape === "letter" && t.id.endsWith(c))!;
const perch: Perch = { key: "0|1|0", at: new THREE.Vector3(0, 2, 0), facing: 0 };

function run(p: Pigeon, seconds: number, stands = () => true, perches = () => [perch]): string[] {
  const seen: string[] = [];
  for (let t = 0; t < seconds; t += 0.1) {
    p.update(0.1, t, perches, stands);
    if (seen.at(-1) !== p.state) seen.push(p.state);
  }
  return seen;
}

describe("pigeon", () => {
  it("sits on the top of a letter, over its highest edge", () => {
    const t = letter("t");
    const at = perchOf("k", { x: 4, y: 1, z: 7, rot: 0 }, t, 0, false)!;
    expect(at.at.y).toBeGreaterThan(1.8);
    expect(at.at.y).toBeLessThan(2.1);
    expect(at.at.x).toBeCloseTo(4, 1);
    expect(at.at.z).toBe(7);
    // turned a quarter, the top's offset along x turns too
    const turned = perchOf("k", { x: 0, y: 0, z: 0, rot: 1 }, letter("p"), 0, true)!;
    const straight = perchOf("k", { x: 0, y: 0, z: 0, rot: 0 }, letter("p"), 0, true)!;
    expect(turned.at.z).toBeCloseTo(-straight.at.x, 6);
    expect(turned.facing).toBeCloseTo(Math.PI / 2 + Math.PI, 6);
  });

  it("comes rarely, flies in, sits a while and flies off", () => {
    const p = new Pigeon();
    expect(run(p, 30)).toEqual(["away"]);
    expect(run(p, 200).slice(0, 5)).toEqual(["away", "in", "sit", "off", "away"]);
    p.dispose();
  });

  it("leaves when its letter is taken away, and waits while no letter is in view", () => {
    const p = new Pigeon();
    expect(run(p, 200, () => true, () => [])).toEqual(["away"]);
    for (let t = 0; t < 30 && p.state !== "sit"; t += 0.1) p.update(0.1, t, () => [perch], () => true);
    expect(p.state).toBe("sit");
    expect(run(p, 4, () => false)).toEqual(["off", "away"]);
    p.dispose();
  });
});
