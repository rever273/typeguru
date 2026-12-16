import { afterEach, describe, expect, it, vi } from "vitest";
import { findVisit, visitPose, VISIT_KNOCK, VISIT_STEP, VISIT_INSIDE, Walkers } from "../src/world/walkers";

type Cell = { x: number; y: number; z: number; type: string; rot: number };
/** a street of sidewalk along x at z = 0 (on ground y = 0) and a finished home whose door at (3, 1, 2) faces the street across one free cell */
function town(extra: Cell[] = [], door: Partial<Cell> = {}) {
  const cells = new Map<string, Cell>();
  const put = (c: Cell) => cells.set(`${c.x},${c.y},${c.z}`, c);
  for (let x = -6; x <= 12; x++) for (let z = -1; z <= 8; z++) put({ x, y: 0, z, type: "grass", rot: 0 });
  const street: Cell[] = [];
  for (let x = 0; x <= 8; x++) street.push({ x, y: 1, z: 0, type: "sidewalk", rot: 0 });
  street.forEach(put);
  put({ x: 3, y: 1, z: 2, type: "door_wood", rot: 0, ...door });
  extra.forEach(put);
  const at = (x: number, y: number, z: number) => cells.get(`${x},${y},${z}`);
  return { at, street, put };
}
const home = { key: "a".repeat(24), plot: [1, 2, 6, 8] as const };

afterEach(() => vi.restoreAllMocks());

describe("guests: finding a door to visit", () => {
  it("a finished home's door beside the tile or behind one free cell, facing the street", () => {
    const { at } = town();
    expect(findVisit(3, 1, 0, at, [home])).toMatchObject({ key: home.key, dx: 0, dz: 1, door: { x: 3, z: 2 } });
    // one cell nearer: right beside the pavement
    const near = town([], { z: 1 });
    expect(findVisit(3, 1, 0, near.at, [{ ...home, plot: [1, 1, 6, 8] }])?.door).toMatchObject({ x: 3, z: 1 });
    // the walker's own home, a door of no finished home, a tile not in line with the door
    expect(findVisit(3, 1, 0, at, [home], home.key)).toBeNull();
    expect(findVisit(3, 1, 0, at, [])).toBeNull();
    expect(findVisit(3, 1, 0, at, [{ key: "b".repeat(24), plot: [10, 10, 12, 12] }])).toBeNull();
    expect(findVisit(4, 1, 0, at, [home])).toBeNull();
  });

  it("never through a wall, over a hole, under a block, sideways to the door, or two free cells away", () => {
    expect(findVisit(3, 1, 0, town([{ x: 3, y: 1, z: 1, type: "red_brick", rot: 0 }]).at, [home])).toBeNull();
    expect(findVisit(3, 1, 0, town([{ x: 3, y: 2, z: 1, type: "red_brick", rot: 0 }]).at, [home])).toBeNull();
    const hole = town();
    const ground = hole.at;
    expect(findVisit(3, 1, 0, (x, y, z) => (x === 3 && y === 0 && z === 1 ? undefined : ground(x, y, z)), [home])).toBeNull();
    expect(findVisit(3, 1, 0, town([], { rot: 1 }).at, [home])).toBeNull();
    expect(findVisit(3, 1, 0, town([], { z: 3 }).at, [home])).toBeNull();
    // a paving stone in between still lets a person through
    expect(findVisit(3, 1, 0, town([{ x: 3, y: 1, z: 1, type: "sidewalk", rot: 0 }]).at, [home])).not.toBeNull();
  });

  it("the visit walks up, knocks, is inside (hidden) for three seconds and walks back to where it started", () => {
    const v = { key: home.key, sx: 3, sz: 0.2, kx: 3, kz: 1.38, ix: 3, iz: 2.15, walk: 1.5, fired: false };
    expect(visitPose(v, 0)).toMatchObject({ x: 3, z: 0.2, hidden: false, out: false });
    expect(visitPose(v, 1.5 + 0.5).knock).toBeCloseTo(0.5);
    const inside = 1.5 + VISIT_KNOCK + VISIT_STEP;
    expect(visitPose(v, inside + 0.01).hidden).toBe(true);
    expect(visitPose(v, inside + VISIT_INSIDE - 0.01).hidden).toBe(true);
    expect(visitPose(v, inside + VISIT_INSIDE + 0.01)).toMatchObject({ hidden: false, out: true });
    const end = visitPose(v, 2 * 1.5 + VISIT_KNOCK + 2 * VISIT_STEP + VISIT_INSIDE);
    expect(end.x).toBeCloseTo(3);
    expect(end.z).toBeCloseTo(0.2);
  });
});

describe("guests: walkers going in", () => {
  const walk = (crowd: Walkers, seconds: number) => { for (let t = 0; t < seconds * 10; t++) crowd.step(0.1); };
  const setup = (self?: number) => {
    const { at, street } = town();
    const crowd = new Walkers();
    for (const tile of street) crowd.edit(tile, true, at);
    crowd.setHouses([home]);
    crowd.setSelf(self);
    const visits: string[] = [];
    crowd.onVisit = (key) => visits.push(key);
    crowd.sync(1, at, [7]);
    // the walk is a mesh: give the walkers one to draw into
    return { crowd, visits };
  };

  it("this page's own walker goes in by itself when it passes, and reports the home once a day", () => {
    const { crowd, visits } = setup(7);
    const people = crowd["people"] as Array<{ own?: boolean; visited?: Map<string, number>; gesture: string | null }>;
    expect(people).toHaveLength(1);
    expect(people[0]!.own).toBe(true);
    walk(crowd, 400);
    expect(visits).toEqual([home.key]);
    expect(people[0]!.visited?.has(home.key)).toBe(true);
    crowd.dispose();
  });

  it("another person's walker goes in too, but only this page's own walker is reported", () => {
    const { crowd, visits } = setup(undefined);
    const people = crowd["people"] as Array<{ own?: boolean; visited?: Map<string, number> }>;
    expect(people[0]!.own).toBe(false);
    walk(crowd, 400);
    expect(people[0]!.visited?.has(home.key)).toBe(true);
    expect(visits).toEqual([]);
    crowd.dispose();
  });

  it("the own walker is kept in a crowd larger than the cap", () => {
    const { at } = town();
    const crowd = new Walkers();
    for (let x = 0; x < 100; x++) crowd.edit({ x, y: 1, z: 0, type: "sidewalk" }, true, at);
    crowd.setSelf(99);
    const codes = Array.from({ length: 3000 }, (_, i) => Math.floor(i / 30) % 99);
    codes.push(99);
    crowd.sync(codes.length, () => undefined, codes);
    const people = crowd["people"] as Array<{ code: number; own?: boolean }>;
    expect(people.filter((p) => p.own).map((p) => p.code)).toEqual([99]);
    crowd.dispose();
  });
});
