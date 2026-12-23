import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WORLD } from "@typeguru/core";
import { chunksWithin, nearestFirst } from "../src/world/viewChunks";
import { ViewLoader } from "../src/world/viewLoader";
import { EDGE_S, Growth, GROW_S, growing } from "../src/world/growth";

const names = (chunks: ReadonlyArray<readonly [number, number]>) => new Set(chunks.map((c) => c.join()));

describe("TypeWorld: the chunks of a view", () => {
  // a view turned by an eighth, wide and flat, as at zoom 0.21
  const turned = ([[-127, -115], [127, -115], [127, 115], [-127, 115]] as const).map(([x, z]): [number, number] => [(x - z) * Math.SQRT1_2 + 30, (x + z) * Math.SQRT1_2 - 70]);
  const inside = (x: number, z: number, room: number) => {
    const [dx, dz] = [(x - 30) * Math.SQRT1_2 + (z + 70) * Math.SQRT1_2, -(x - 30) * Math.SQRT1_2 + (z + 70) * Math.SQRT1_2];
    return Math.abs(dx) <= 127 + room && Math.abs(dz) <= 115 + room;
  };

  it("takes every chunk with a cell on the screen, corners too, and little else", () => {
    const got = names(chunksWithin(turned, 8));
    for (let x = -250; x <= 250; x++)
      for (let z = -330; z <= 200; z++) if (inside(x, z, 0)) expect(got.has(`${Math.floor(x / WORLD.chunk)},${Math.floor(z / WORLD.chunk)}`)).toBe(true);
    // the square round it had 23 x 23 chunks
    expect(got.size).toBeLessThan(330);
  });

  it("a view inside one chunk, a line and no points at all", () => {
    expect(chunksWithin([[4, 4], [5, 4], [5, 5], [4, 5]], 0)).toEqual([[0, 0]]);
    expect(names(chunksWithin([[4, 4], [40, 4]], 0))).toEqual(new Set(["0,0", "1,0", "2,0"]));
    expect(chunksWithin([], 8)).toEqual([]);
  });

  it("the nearest come first and the farthest are left out", () => {
    expect(nearestFirst([[5, 0], [0, 0], [-2, 0], [1, 0]], 8, 8, 3)).toEqual([[0, 0], [1, 0], [-2, 0]]);
  });
});

describe("TypeWorld: when the map is asked for", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const setup = (load: () => Promise<unknown> = () => Promise.resolve()) => {
    const log: string[] = [];
    let at = 0;
    const loader = new ViewLoader({
      view: () => [[at, 0]],
      load: (chunks) => (log.push(`load ${chunks.map((c) => c.join(":")).join(" ")}`), load()),
      ahead: () => [[at, 0], [at, 1]],
      still: () => void log.push("still"),
      loaded: () => {},
    });
    return { log, loader, go: (x: number) => ((at = x), loader.moved()) };
  };

  it("asks while the view goes on moving, not only once it stands", async () => {
    const { log, go } = setup();
    for (let i = 1; i <= 20; i++) {
      go(i);
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(log.filter((l) => l.startsWith("load")).length).toBeGreaterThanOrEqual(6);
    expect(log).not.toContain("still");
    await vi.advanceTimersByTimeAsync(300);
    // the last place is asked for in any case
    expect(log).toContain("load 20:0");
    expect(log.at(-1)).toBe("still");
  });

  it("reads ahead once, after a second of rest", async () => {
    const { log, go } = setup();
    go(3);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(log).toEqual(["still", "load 3:0", "load 3:0 3:1"]);
  });

  it("a slow network gets no pile of requests, and the screen comes before what lies ahead", async () => {
    const waiting: Array<() => void> = [];
    const { log, go } = setup(() => new Promise<void>((done) => waiting.push(done)));
    for (let i = 1; i <= 30; i++) {
      go(i);
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(log).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(log.filter((l) => l.startsWith("load"))).toHaveLength(2);
    waiting.shift()!();
    await vi.advanceTimersByTimeAsync(0);
    expect(log.at(-1)).toBe("load 30:0");
    for (const done of waiting.splice(0)) done();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(log.at(-1)).toBe("load 30:0 30:1");
  });

  it("asks for nothing more once the page is closed", async () => {
    const { log, loader, go } = setup();
    go(1);
    loader.stop();
    go(2);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(log).toEqual([]);
  });
});

describe("TypeWorld: a loaded chunk builds itself", () => {
  it("is not shown before its meshes are there, then grows, then costs nothing", () => {
    const growth = new Growth();
    // the sea round it is known: nothing to wait for along its edges
    for (let cx = -4; cx <= -2; cx++) for (let cz = 69; cz <= 71; cz++) growth.settle(cx, cz);
    growth.arrive(-3, 70, 100);
    expect(growth.step(100.1, () => false)).toBe(true);
    expect(growth.waiting).toBe(true);
    expect(growth.step(100.2, () => true)).toBe(true);
    expect(growth.waiting).toBe(false);
    expect(growing.value).toBe(1);
    expect(growth.step(100.2 + GROW_S - 0.05, () => true)).toBe(true);
    expect(growth.step(100.2 + GROW_S + 0.05, () => true)).toBe(false);
    expect(growing.value).toBe(0);
    growth.dispose();
  });

  it("keeps an edge on the screen open while the ground beside it is on its way, not for ever, and without holding back the shadows", () => {
    const growth = new Growth();
    growth.arrive(5, 5, 100);
    growth.step(100, () => true);
    growth.look(100, true);
    expect(growth.rising(100 + GROW_S - 0.05)).toBe(true);
    expect(growth.rising(100 + GROW_S + 0.05)).toBe(false);
    expect(growth.step(100 + GROW_S + 0.05, () => true)).toBe(true);
    expect(growth.step(100 + EDGE_S + 0.05, () => true)).toBe(false);
    // the ground beside it comes: no edge is left on the screen
    growth.look(200, false);
    expect(growth.step(200, () => true)).toBe(false);
    growth.dispose();
  });

  it("is shown in the end even if its meshes never come, and a forgotten one is not waited for", () => {
    const growth = new Growth();
    growth.arrive(0, 0, 10);
    growth.arrive(1, 0, 10);
    growth.settle(1, 0);
    expect(growth.step(12, () => false)).toBe(true);
    expect(growth.step(13.5, () => false)).toBe(true);
    expect(growth.waiting).toBe(false);
    growth.arrive(2, 0, 14);
    growth.settleAll();
    expect(growth.step(14, () => false)).toBe(false);
    growth.dispose();
  });
});
