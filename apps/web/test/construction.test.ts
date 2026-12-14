import { describe, expect, it } from "vitest";
import { Construction, MACHINES, type Cell } from "../src/world/construction";

const beside = (b: Cell): Cell => ({ x: b.x + 1, y: b.y, z: b.z });
/** runs the fades to their end (a second at most) */
const settle = (c: Construction, now: number): number => {
  for (let i = 0; i < 40; i++) c.step((now += 50), 0.05);
  return now;
};
const standing = (c: Construction) =>
  c.group.children.filter((g) => g.visible).map((g) => ({ x: g.position.x, y: g.position.y, z: g.position.z, kind: g.name }));

describe("TypeWorld monument machines", () => {
  it("stand beside the newest blocks, a few cells apart, at most three, and fade in", () => {
    const c = new Construction(beside);
    const cells: Cell[] = [];
    for (let i = 0; i < 40; i++) cells.push({ x: i, y: 5, z: 0 });
    c.arrive(cells, 0);
    expect(c.active).toBe(true);
    expect(c.step(0, 0)).toBe(33);
    const now = settle(c, 0);
    const at = standing(c);
    expect(at).toHaveLength(MACHINES);
    // the newest first (cells are oldest first), each beside its block, at least seven cells apart
    expect(at.map((m) => m.x).sort((a, b) => b - a)).toEqual([40, 33, 26]);
    // standing still: the next wake-up is when the first is due to leave, not every frame
    expect(c.step(now, 0)).toBeGreaterThan(1000);
  });

  it("an ox cart by a block near the ground, a crane higher up; a machine moves by fading out and in", () => {
    const c = new Construction(beside);
    c.arrive([{ x: 0, y: 1, z: 0 }], 0);
    let now = settle(c, 0);
    const low = standing(c);
    expect(low).toHaveLength(1);
    expect(low[0]!.kind).toBe("cart");
    // blocks far away: the machine fades out, then stands by them as a crane
    c.arrive([{ x: 50, y: 9, z: 0 }], now);
    c.step((now += 300), 0.3);
    expect(c.group.children).toHaveLength(1);
    now = settle(c, now);
    const high = standing(c);
    expect(high).toEqual([expect.objectContaining({ x: 51, y: 9, z: 0 })]);
    expect(high[0]!.kind).toBe("crane");
    // a block next to a working machine keeps it there
    c.arrive([{ x: 52, y: 9, z: 1 }], now);
    expect(c.step(now, 0)).not.toBe(33);
    expect(standing(c)[0]).toMatchObject({ x: 51 });
  });

  it("with no new blocks for a while they fade away", () => {
    const c = new Construction(beside);
    c.arrive([{ x: 0, y: 4, z: 0 }], 0);
    let now = settle(c, 0);
    const wait = c.step(now, 0)!;
    now = settle(c, now + wait);
    expect(c.active).toBe(false);
    expect(c.group.children).toHaveLength(0);
    expect(c.step(now, 0)).toBeNull();
  });
});
