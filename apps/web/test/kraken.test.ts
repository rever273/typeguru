import { afterEach, describe, expect, it } from "vitest";
import { InstancedMesh, Matrix4, Ray, Vector3 } from "three";
import { Kraken } from "../src/world/kraken";
import { setWorldSoundSink } from "../src/world/worldSounds";

describe("D230: the kraken", () => {
  afterEach(() => setWorldSoundSink(null));
  const down = (x: number, z: number) => new Ray(new Vector3(x, 20, z), new Vector3(0, -1, 0));
  const setup = () => {
    const heard: string[] = [];
    setWorldSoundSink((kind) => heard.push(kind));
    const k = new Kraken(-0.2);
    let time = 0;
    const run = (s: number, place: () => Vector3 | null = () => new Vector3(10, -0.2, -4)) => { for (let t = 0; t < s - 1e-9; t += 0.05) k.update(0.05, (time += 0.05), place, 0.8); };
    /** the highest point of the arms above the water */
    const top = () => {
      const arms = k.group.children[0] as InstancedMesh, m = new Matrix4();
      return Math.max(...Array.from({ length: arms.count }, (_, i) => { arms.getMatrixAt(i, m); return m.elements[13]!; }));
    };
    return { k, heard, run, top };
  };

  it("is rare, waits for open sea in view, growls before it is seen, and sinks away by itself", () => {
    const { k, heard, run, top } = setup();
    expect(k["wait"]).toBeGreaterThanOrEqual(600);
    expect(k.group.visible).toBe(false);
    k["wait"] = 0;
    run(0.05, () => null);
    expect(k.awake).toBe(false);
    expect(k["wait"]).toBeGreaterThan(5);
    k["wait"] = 0;
    run(2);
    expect(heard).toEqual(["kraken"]);
    expect(top()).toBeLessThan(0);
    run(8);
    expect(top()).toBeGreaterThan(1.5);
    expect(k["head"].position.y).toBeGreaterThan(-0.2);
    // ships keep clear of it
    expect(k.near(12, -4)).toBe(true);
    expect(k.near(18, -4)).toBe(false);
    run(19);
    expect(k.awake).toBe(false);
    expect(k.group.visible).toBe(false);
    expect(k.near(12, -4)).toBe(false);
    expect(k["wait"]).toBeGreaterThan(1400);
    expect(heard.filter((s) => s === "kraken")).toHaveLength(2);
    k.dispose();
  });

  it("answers a click on it with a growl, once at a time", () => {
    const { k, heard, run } = setup();
    expect(k.poke(down(10, -4), Infinity)).toBe(false);
    k["wait"] = 0;
    run(8);
    const before = heard.length;
    expect(k.poke(down(20, -4), Infinity)).toBe(false);
    expect(k.poke(down(10, -4), 5)).toBe(false);
    expect(k.poke(down(10, -4), Infinity)).toBe(true);
    expect(k.poke(down(10, -4), Infinity)).toBe(false);
    expect(heard.slice(before)).toEqual(["kraken"]);
    run(2.3);
    expect(k.poke(down(10, -4), Infinity)).toBe(true);
    k.clear();
    expect(k.awake).toBe(false);
    k.dispose();
  });
});

describe("D27f: a click does not make the arms jump", () => {
  it("their wave goes on from where it was, long after the page opened", () => {
    const k = new Kraken(-0.2);
    let time = 900;
    const step = () => k.update(0.016, (time += 0.016), () => new Vector3(10, -0.2, -4), 0.8);
    k["wait"] = 0;
    for (let i = 0; i < 500; i++) step();
    expect(k.poke(new Ray(new Vector3(10, 20, -4), new Vector3(0, -1, 0)), Infinity)).toBe(true);
    const arms = k.group.children[0] as InstancedMesh;
    let last: Float32Array | undefined;
    for (let i = 0; i < 80; i++) {
      step();
      const now = Float32Array.from(arms.instanceMatrix.array);
      if (last) for (let n = 0; n < arms.count; n++) expect(Math.abs(now[n * 16 + 13]! - last[n * 16 + 13]!)).toBeLessThan(0.3);
      last = now;
    }
    k.dispose();
  });
});
