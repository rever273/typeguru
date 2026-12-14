import { afterEach, describe, expect, it, vi } from "vitest";
import { OrthographicCamera, Vector3 } from "three";
import { Walkers } from "../src/world/walkers";
import { WorldLife } from "../src/world/worldLife";
import type { Block } from "../src/world/engine";

const tiles = [[0, 0], [1, 0], [1, 1], [1, 2], [1, 3], [1, 4], [1, 5], [1, 6]].map(([x, z]) => ({ x: x!, y: 1, z: z!, type: "sidewalk" }));
const clear = () => undefined;
const crowdOf = () => {
  const crowd = new Walkers();
  for (const tile of tiles) crowd.edit(tile, true, clear);
  return crowd;
};

afterEach(() => vi.restoreAllMocks());

describe("D173 walker looks", () => {
  it("dresses each walker by its code: the last digit the kind, the tens the colours", () => {
    const crowd = crowdOf();
    crowd.sync(3, clear, [7, 17, 3]);
    const people = crowd["people"] as { code: number; outfit: { style: string }; shirt: number }[];
    expect(people.map(p => p.code).sort()).toEqual([17, 3, 7]);
    const by = (code: number) => people.find(p => p.code === code)!;
    expect(by(7).outfit.style).toBe(by(17).outfit.style);
    expect(by(7).shirt).not.toBe(by(17).shirt);
    expect(by(3).outfit.style).not.toBe(by(7).outfit.style);
    // the same codes again keep the same people; one code leaving removes only its walker
    const kept = by(3);
    crowd.sync(2, clear, [3, 7]);
    expect(crowd["people"]).toHaveLength(2);
    expect(crowd["people"]).toContain(kept);
    crowd.dispose();
  });

  it("ten kinds for the ten digits", () => {
    const crowd = crowdOf();
    crowd.sync(10, clear, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const styles = new Set((crowd["people"] as { outfit: { style: string } }[]).map(p => p.outfit.style));
    expect(styles.size).toBe(10);
    crowd.dispose();
  });

  it("a free walker claps; none claps when everybody is busy", () => {
    const crowd = crowdOf();
    crowd.sync(1, clear, [5]);
    expect(crowd.applaud()).toBe(true);
    expect(crowd["people"][0]!.gesture).toBe("clap");
    expect(crowd.applaud()).toBe(false);
    crowd.dispose();
  });
});

describe("D173 world life", () => {
  const camera = () => {
    const c = new OrthographicCamera(-10, 10, 10, -10, 0.1, 200);
    c.position.set(0, 50, 0.01);
    c.lookAt(0, 0, 0);
    c.updateMatrixWorld();
    return c;
  };

  it("applauds a new letter once and fires a burst for each new record, only when the clock moves on", () => {
    const life = new WorldLife();
    const walkers = { applaud: vi.fn(() => true) } as unknown as Walkers;
    const land = vi.fn(() => new Vector3(0, 5, 0));
    life.notify({ letter: 1000, speed: 1000, accuracy: 1000 });
    life.update(0.05, camera(), clear, walkers, land, false);
    expect(walkers.applaud).toHaveBeenCalledTimes(1);
    expect(life["sparks"].visible).toBe(true);
    expect(life["ring"]).toBe(false);
    for (let i = 0; i < 50; i++) life.update(0.05, camera(), clear, walkers, land, false);
    // the second record (accuracy) gets the ring burst after the first ends
    expect(life["ring"]).toBe(true);
    for (let i = 0; i < 80; i++) life.update(0.05, camera(), clear, walkers, land, false);
    expect(life["sparks"].visible).toBe(false);
    expect(land).toHaveBeenCalledTimes(2);
    // the same clocks again: nothing new
    life.notify({ letter: 1000, speed: 1000, accuracy: 1000 });
    for (let i = 0; i < 40; i++) life.update(0.05, camera(), clear, walkers, land, false);
    expect(walkers.applaud).toHaveBeenCalledTimes(1);
    expect(land).toHaveBeenCalledTimes(2);
    life.dispose();
  });

  it("a cat comes onto an open roof in view and leaves when something is built on it", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const life = new WorldLife();
    const roof: Block = { id: 1, x: 0, y: 1, z: 0, rot: 0, type: "roof_red" } as unknown as Block;
    const walkers = { applaud: () => false } as unknown as Walkers;
    let above: Block | undefined;
    const at = (x: number, y: number, z: number) => x === 0 && y === 2 && z === 0 ? above : y === 1 && x === 0 && z === 0 ? roof : undefined;
    life.edit(roof, true);
    expect(life["roofs"].size).toBe(1);
    life.update(15, camera(), at, walkers, () => undefined);
    // not yet: the first wait
    expect(life["cat"].visible).toBe(false);
    life.update(6, camera(), at, walkers, () => undefined);
    expect(life["cat"].visible).toBe(true);
    // a far view sends the cat away
    life.update(0.1, camera(), at, walkers, () => undefined, false);
    expect(life["cat"].visible).toBe(false);
    life["catTime"] = 0;
    life.update(0.1, camera(), at, walkers, () => undefined);
    expect(life["cat"].visible).toBe(true);
    above = { id: 2, x: 0, y: 2, z: 0, rot: 0, type: "stone" } as unknown as Block;
    life.update(0.1, camera(), at, walkers, () => undefined);
    expect(life["cat"].visible).toBe(false);
    life.dispose();
  });
});

describe("D173 walker cap", () => {
  it("never puts more walkers than the cap, sampling every kind", async () => {
    const { MAX_WALKERS } = await import("../src/world/walkers");
    const crowd = new Walkers();
    for (let x = 0; x < 100; x++) crowd.edit({ x, y: 1, z: 0, type: "sidewalk" }, true, clear);
    const codes = Array.from({ length: 3000 }, (_, i) => Math.floor(i / 30));
    crowd.sync(3000, clear, codes);
    const people = crowd["people"] as { code: number }[];
    expect(people).toHaveLength(MAX_WALKERS);
    expect(new Set(people.map(p => p.code % 10)).size).toBe(10);
    crowd.dispose();
  });
});
