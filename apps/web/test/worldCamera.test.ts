import { describe, expect, it } from "vitest";
import type { WorldState } from "@typeguru/contracts";
import type { WorldEngine } from "../src/world/engine";
import type { WorldSync } from "../src/world/sync";
import { earlyOpening, goCoast, homeAnswer, nextBuild, openingView, openingZoom, savedTurn } from "../src/world/worldCamera";

describe("2026-12-22 the opening view", () => {
  it("is the middle of the range on a tall screen, closer on a low one", () => {
    expect(openingZoom(900)).toBe(0.5);
    expect(openingZoom(2000)).toBe(0.5);
    expect(openingZoom(500)).toBeCloseTo(0.72, 6);
    expect(openingZoom(300)).toBe(1);
    expect(openingZoom(0)).toBe(1);
  });
  it("keeps a remembered place, turn and zoom; only a view farther out than the middle comes back to it", () => {
    const saved = { x: 5, z: -7, zoom: 0.1, azimuth: 1, polar: 0.5 };
    expect(openingView(saved, 900)).toEqual({ ...saved, zoom: 0.5 });
    expect(openingView({ ...saved, zoom: 0.55 }, 900).zoom).toBe(0.55);
    expect(openingView({ ...saved, zoom: 2.5 }, 900).zoom).toBe(2.5);
  });
  it("gives the remembered turn for a page that opens at the home, and nothing without one", () => {
    expect(savedTurn({ x: 5, z: -7, zoom: 0.1, azimuth: 1, polar: 0.5 })).toEqual({ azimuth: 1, polar: 0.5 });
    expect(savedTurn(null)).toEqual({});
  });
});

describe("2026-12-22 what a page opens at before the server answers", () => {
  const saved = { x: 5, z: -7, zoom: 0.1, azimuth: 1, polar: 0.5 };
  const page = { search: "", offer: false, homeWanted: false, homeAt: null, saved, height: 900 };
  it("the remembered view; with \"always return home\" the home, turned as the view was", () => {
    expect(earlyOpening(page)).toEqual({ at: "saved", view: { ...saved, zoom: 0.5 } });
    expect(earlyOpening({ ...page, homeWanted: true, homeAt: [30, 40] })).toEqual({ at: "home", view: { x: 30, z: 40, zoom: 1.4, azimuth: 1, polar: 0.5 } });
    expect(earlyOpening({ ...page, homeWanted: true, homeAt: [30, 40], saved: null })).toEqual({ at: "home", view: { x: 30, z: 40, zoom: 1.4 } });
  });
  it("waits on a first visit, for a home it does not know yet, with a link to a place and with an offer", () => {
    expect(earlyOpening({ ...page, saved: null })).toBeNull();
    expect(earlyOpening({ ...page, saved: { ...saved, x: Number.NaN } })).toBeNull();
    expect(earlyOpening({ ...page, homeWanted: true })).toBeNull();
    for (const search of ["?x=1&z=2", "?home=abc", "?goal=1"]) expect(earlyOpening({ ...page, search, homeWanted: true, homeAt: [30, 40] }), search).toBeNull();
    expect(earlyOpening({ ...page, offer: true })).toBeNull();
    expect(earlyOpening({ ...page, search: "?utm_source=x" })?.at).toBe("saved");
  });
  it("follows a home that moved, forgets one that is gone, and stays where it is when the server does not answer", () => {
    const own = { status: "completed", plot: [10, 20, 20, 30], expired: false } as unknown as Parameters<typeof homeAnswer>[0];
    expect(homeAnswer(own, "home", [30, 40])).toEqual({ target: [15, 25], remember: [15, 25] });
    expect(homeAnswer({ ...own!, expired: true }, "home", [30, 40])).toEqual({ target: null, remember: null });
    expect(homeAnswer({ status: "none" } as never, "home", [30, 40])).toEqual({ target: null, remember: null });
    expect(homeAnswer(null, "home", [30, 40])).toEqual({ target: [30, 40] });
    expect(homeAnswer(null, null, null)).toEqual({ target: null });
  });
});

describe("a first visit over a weak network", () => {
  it("goes to the coast though a part of the ground did not come", async () => {
    const views: unknown[] = [];
    const engine = { setView: (v: unknown) => void views.push(v), blockAt: () => undefined, has: () => false } as unknown as WorldEngine;
    const sync = { ensure: () => Promise.reject(new Error("offline")) } as unknown as WorldSync;
    await goCoast(engine, sync, { landChunks: [[0, 0, 100]] } as unknown as WorldState, 1);
    expect(views).toHaveLength(1);
  });
});

describe("the latest builds", () => {
  const [a, b, c, fresh] = [1, 2, 3, 4].map((x) => ({ x, z: 0 }));
  it("go round and round, from the newest when none was shown or the one shown is no longer among them", () => {
    expect(nextBuild([a!, b!, c!], null)).toBe(a);
    expect(nextBuild([a!, b!, c!], { ...a! })).toBe(b);
    expect(nextBuild([a!, b!, c!], c!)).toBe(a);
    expect(nextBuild([fresh!, a!, b!], c!)).toBe(fresh);
    expect(nextBuild([a!], a!)).toBe(a);
    expect(nextBuild([], a!)).toBeUndefined();
  });
});
