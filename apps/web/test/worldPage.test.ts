import { describe, expect, it, vi } from "vitest";
import { keepTabInside } from "../src/world/LetterAlbum";
import { tipLeft } from "../src/world/page/useBlockTip";
import { readProjects } from "../src/world/page/useGuideProjects";
import { useWorldKeys } from "../src/world/page/useWorldKeys";
import { openPracticeWindow } from "../src/world/page/useWorldPractice";
import { signLines } from "../src/world/signLabels";
import { voxel } from "../src/world/towerScreen";

/** React's effects run at once; a page hook is then a plain function */
vi.hoisted(() => { Object.assign(globalThis, { location: { origin: "http://localhost", hostname: "localhost", pathname: "/", search: "" } }); });
vi.mock("react", async (original) => ({ ...(await original<object>()), useRef: (current: unknown) => ({ current }), useEffect: (run: () => unknown) => void run() }));

describe("the tip of the block under a finger", () => {
  it("stays whole inside a narrow map, and stands where it did on a wide one", () => {
    // a 9-15rem tip on a 344 px map: a tap at 100 or 172 px put it off the left edge
    for (const x of [100, 172]) {
      expect(tipLeft(x, 344, 240)).toBeGreaterThanOrEqual(4);
      expect(tipLeft(x, 344, 240) + 240).toBeLessThanOrEqual(340);
    }
    expect(tipLeft(300, 1200, 240)).toBe(316);
    expect(tipLeft(1100, 1200, 240)).toBe(850);
  });
});

describe("Shift released in another window (D20)", () => {
  it("the page forgets it when the window loses the focus, and hovers again", () => {
    const listeners = new Map<string, (e: unknown) => void>();
    vi.stubGlobal("window", { // the first of each kind: the Shift listeners come before the hotkeys
      addEventListener: (type: string, f: (e: unknown) => void) => listeners.has(type) || listeners.set(type, f), removeEventListener() {} });
    const shiftRef = { current: false };
    const hover = vi.fn();
    const none = { current: null };
    useWorldKeys({ shiftRef, onHover: { current: hover }, lastHover: none, typingRef: { current: false }, onPractice() {} } as never);
    listeners.get("keydown")!({ type: "keydown", key: "Shift", code: "ShiftLeft", target: null });
    expect(shiftRef.current).toBe(true);
    listeners.get("blur")!({});
    expect(shiftRef.current).toBe(false);
    expect(hover).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });
});

describe("a name board's writing", () => {
  it("a text with no space is split in the middle; one with spaces at the evenest of them", () => {
    const width = (l: string) => l.length * 24;
    const chinese = "打字世界欢迎大家来这里建造房子种树养花过好每一天啊啊";
    expect(signLines(chinese, width).join("")).toBe(chinese);
    expect(signLines(chinese, width).map((l) => l.length)).toEqual([13, 13]);
    expect(signLines("a long name of a house", width)).toEqual(["a long name", "of a house"]);
  });
});

describe("the tower's screen", () => {
  it("a cell of two pixels is painted in its colour, not only in the dark edge", () => {
    const painted: Array<[string, number, number]> = [];
    const ctx = { fillStyle: "", fillRect(_x: number, _y: number, w: number, h: number) { painted.push([this.fillStyle, w, h]); } };
    voxel(ctx as never, 0, 0, 2, "base", "light", "dark");
    expect(painted).toEqual([["base", 2, 2]]);
  });
});

describe("the letter album keeps the Tab key (LetterAlbum)", () => {
  it("goes round its buttons both ways", () => {
    const focused: number[] = [];
    const stops = [0, 1, 2].map((i) => ({ focus: () => void focused.push(i) }));
    const box = { querySelectorAll: () => stops } as never;
    const tab = (from: number, shiftKey: boolean) => keepTabInside({ shiftKey, preventDefault() {} }, box, (stops[from] ?? null) as never);
    tab(2, false);
    tab(0, true);
    tab(-1, false);
    tab(1, false);
    expect(focused).toEqual([0, 2, 0, 2]);
  });
});

describe("saved buildings are kept for one account (useGuideProjects)", () => {
  it("another account of the browser sees none of them; the list kept before goes to the first that reads it", () => {
    const kept = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
    const project = { id: "lighthouse", rot: 0, anchor: { x: 1, z: 1 }, palette: {}, mode: "missing", layer: null, collapsed: false };
    kept.set("tg_world_guide_acct", JSON.stringify({ items: [project], active: 0 }));
    expect(readProjects("first").items).toHaveLength(1);
    expect(readProjects("second").items).toEqual([]);
    expect(readProjects("first").items).toHaveLength(1);
    expect([...kept.keys()]).toEqual(["tg_world_guide_acct.first"]);
    vi.unstubAllGlobals();
  });
});

describe("the lesson's window that cannot be fetched (D12)", () => {
  const run = async (left: boolean, reloads: boolean, ok = false) => {
    const done = { open: vi.fn(), reload: vi.fn(async () => reloads), failed: vi.fn() };
    openPracticeWindow(() => (ok ? Promise.resolve() : Promise.reject(new Error("gone"))), done.reload, () => left, done.open, done.failed);
    await new Promise((r) => setTimeout(r));
    return [done.open.mock.calls.length, done.reload.mock.calls.length, done.failed.mock.calls.length];
  };

  it("opens it, else reloads for the new version or says so; never reloads a page the person went on to", async () => {
    expect(await run(false, false, true)).toEqual([1, 0, 0]);
    expect(await run(false, true)).toEqual([0, 1, 0]);
    expect(await run(false, false)).toEqual([0, 1, 1]);
    expect(await run(true, true)).toEqual([0, 0, 0]);
  });
});

describe("the lesson's window that did not come", () => {
  it("asks its file again past the cache, and does not reload once the person has left, also while the site was being asked", async () => {
    const fetched = vi.fn(() => Promise.resolve({ ok: true }));
    vi.stubGlobal("fetch", fetched);
    let gone = false;
    const reload = vi.fn(async (left: () => boolean) => {
      gone = true;
      return !left();
    });
    const failed = vi.fn();
    openPracticeWindow(() => Promise.reject(new TypeError("Failed to fetch dynamically imported module: https://example.test/assets/WorldPractice-1.js")), reload, () => gone, () => {}, failed);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetched).toHaveBeenCalledWith("https://example.test/assets/WorldPractice-1.js", { cache: "reload" });
    expect(reload).toHaveBeenCalledTimes(1);
    expect(failed).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
