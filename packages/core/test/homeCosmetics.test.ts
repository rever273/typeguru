import { describe, expect, it } from "vitest";
import { MAILBOX_CHARS, MAILBOX_FINISHES, mailboxOptions, plaqueOptions } from "../src/homeCosmetics.js";

describe("TG_013 stage 7: home cosmetics", () => {
  it("the starter plaque is always there; the others follow the existing achievements exactly", () => {
    const none = plaqueOptions({ letters: 0, lessons: 0 });
    expect(none.map((o) => [o.id, o.earned])).toEqual([["starter", true], ["keyboard", false], ["speed", false], ["accuracy", false]]);
    const some = plaqueOptions({ letters: 0, lessons: 0, alphabet: 1, bestWpm: 50, bestAccuracy: 99.99 });
    expect(some.map((o) => [o.id, o.earned])).toEqual([["starter", true], ["keyboard", true], ["speed", true], ["accuracy", false]]);
    expect(plaqueOptions({ letters: 0, lessons: 0, bestWpm: 49.9 }).find((o) => o.id === "speed")).toMatchObject({ earned: false, have: 49.9, need: 50 });
    expect(plaqueOptions({ letters: 0, lessons: 0, bestAccuracy: 100 }).find((o) => o.id === "accuracy")!.earned).toBe(true);
  });
  it("mailbox finishes open at exact lifetime character milestones", () => {
    const earned = (chars: number) => mailboxOptions({ letters: 0, lessons: 0, chars }).filter((o) => o.earned).map((o) => o.id);
    expect(earned(0)).toEqual(["plain"]);
    expect(earned(9_999)).toEqual(["plain"]);
    expect(earned(10_000)).toEqual(["plain", "bronze"]);
    expect(earned(249_999)).toEqual(["plain", "bronze", "silver"]);
    expect(earned(1_000_000)).toEqual([...MAILBOX_FINISHES]);
    expect(Object.values(MAILBOX_CHARS)).toEqual([0, 10_000, 50_000, 250_000, 1_000_000]);
  });
});

import { TOWER, pickTowerSite, towerClearance } from "../src/tower.js";

describe("TG_013 stage 11: the site search", () => {
  it("takes the nearest free spot, keeps the margin, and gives up (null) when nothing is free", () => {
    const wall = { x0: -4, z0: -4, x1: 4, z1: 4 };
    const hits = (c: { x0: number; z0: number; x1: number; z1: number }) => c.x0 <= wall.x1 && c.x1 >= wall.x0 && c.z0 <= wall.z1 && c.z1 >= wall.z0;
    const site = pickTowerSite([0, 0], hits)!;
    expect(site.x1 - site.x0 + 1).toBe(TOWER.w);
    expect(site.z1 - site.z0 + 1).toBe(TOWER.d);
    const c = towerClearance(site);
    expect(hits(c)).toBe(false);
    expect(c.x1 - c.x0 + 1).toBe(TOWER.w + 2 * TOWER.margin);
    expect(pickTowerSite([0, 0], () => true)).toBeNull();
    expect(pickTowerSite([0, 0], () => false)).toEqual({ x0: -2, z0: -3, x1: 2, z1: 3 });
  });
});
