import { describe, expect, it } from "vitest";
import { HOME_FRONT_MIN, HOME_WALK_RADIUS, Walkers, homeSidewalk, residentCode, walkways } from "../src/world/walkers";
import { scanHome } from "../src/world/homeLife";

const clear = () => undefined;
const street = (n: number, z = 0) => Array.from({ length: n }, (_, x) => ({ x, y: 1, z, type: "sidewalk" }));
const withStreet = (n: number) => {
  const crowd = new Walkers();
  for (const t of street(n)) crowd.edit(t, true, clear);
  return crowd;
};
const people = (crowd: Walkers) => (crowd as unknown as { people: Array<{ home?: { key: string; x: number }; code: number; from: { x: number } }> }).people;
const KEY = "0123456789abcdef01234567";

describe("TG_013 stage 9: people at their homes", () => {
  it("needs a real sidewalk beside the home: enough joined tiles within two cells of the plot", () => {
    const paths = walkways(street(12), clear);
    expect(homeSidewalk([3, 2, 8, 8], paths)).toMatchObject({ radius: HOME_WALK_RADIUS });
    expect(homeSidewalk([3, 2, 8, 8], paths)!.anchor.z).toBe(0);
    // too far from the street, and only two street tiles close enough
    expect(homeSidewalk([3, 6, 8, 12], paths)).toBeNull();
    expect(homeSidewalk([12, 2, 16, 8], paths)).toBeNull();
    expect(HOME_FRONT_MIN).toBeGreaterThan(2);
    // a short patch is a porch, not a street: it never becomes a walkway at all
    expect(homeSidewalk([0, 0, 5, 5], walkways(street(5), clear))).toBeNull();
  });

  it("a home with a sidewalk gets one person for all of its pages, taken out of the general crowd", () => {
    const crowd = withStreet(12);
    const home = { key: KEY, plot: [3, 2, 8, 8] as const, pages: 2 };
    crowd.sync(5, clear, undefined, [home]);
    const all = people(crowd);
    expect(all).toHaveLength(4);
    expect(all.filter((p) => p.home)).toHaveLength(1);
    expect(all.find((p) => p.home)!.code).toBe(residentCode(KEY));
    // the same crowd without the home is the old behaviour: five general walkers
    const old = withStreet(12);
    old.sync(5, clear);
    expect(people(old)).toHaveLength(5);
    expect(people(old).every((p) => !p.home)).toBe(true);
    crowd.dispose();
    old.dispose();
  });

  it("without a suitable sidewalk everything stays as it was: no resident, the whole crowd walks", () => {
    for (const plot of [[30, 30, 36, 36], [12, 2, 16, 8]] as const) {
      const crowd = withStreet(12);
      crowd.sync(3, clear, [11, 22, 33], [{ key: KEY, plot, pages: 1 }]);
      expect(people(crowd)).toHaveLength(3);
      expect(people(crowd).some((p) => p.home)).toBe(false);
      expect(people(crowd).map((p) => p.code).sort()).toEqual([11, 22, 33]);
      crowd.dispose();
    }
  });

  it("removes the person when the page closes, keeps one when a second tab remains, and never places more than the cap", () => {
    const crowd = withStreet(40);
    const home = { key: KEY, plot: [18, 2, 24, 8] as const, pages: 1 };
    crowd.sync(2, clear, undefined, [home]);
    expect(people(crowd).filter((p) => p.home)).toHaveLength(1);
    const same = people(crowd).find((p) => p.home)!;
    crowd.sync(2, clear, undefined, [{ ...home, pages: 2 }]);
    expect(people(crowd).find((p) => p.home)).toBe(same);
    crowd.sync(1, clear, undefined, []);
    expect(people(crowd).some((p) => p.home)).toBe(false);
    const many = Array.from({ length: 30 }, (_, i) => ({ key: `${String(i).padStart(2, "0")}${"a".repeat(22)}`, plot: home.plot, pages: 1 }));
    crowd.sync(60, clear, undefined, many);
    expect(people(crowd).filter((p) => p.home).length).toBeLessThanOrEqual(12);
    expect(people(crowd).length).toBeLessThanOrEqual(40);
    crowd.dispose();
  });

  it("keeps its person near the home however long it walks", () => {
    const crowd = withStreet(250);
    crowd.sync(1, clear, undefined, [{ key: KEY, plot: [122, 2, 128, 8], pages: 1 }]);
    const person = people(crowd)[0]!;
    const centre = person.home!.x;
    for (let i = 0; i < 4000; i++) {
      crowd.step(0.1);
      expect(Math.abs(person.from.x - centre)).toBeLessThanOrEqual(HOME_WALK_RADIUS);
    }
    crowd.dispose();
  });
});

describe("TG_013 stage 9: the signs of a lesson", () => {
  it("finds windows and chimneys only inside the plot", () => {
    const blocks = new Map([["5,2,5", "window_white"], ["6,9,5", "chimney_brick"], ["5,3,5", "wall"], ["50,2,5", "window_wood"]]);
    const at = (x: number, y: number, z: number) => (blocks.has(`${x},${y},${z}`) ? { type: blocks.get(`${x},${y},${z}`)! } : undefined);
    const found = scanHome([0, 0, 10, 10], at);
    expect(found.windows).toEqual([[5, 2, 5]]);
    expect(found.chimneys).toEqual([[6, 9, 5]]);
  });
});
