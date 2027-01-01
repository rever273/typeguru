import { afterEach, describe, expect, it, vi } from "vitest";
import { lazyPage, reloadForNewVersion } from "../src/lazyPage";

describe("a page in its own file", () => {
  afterEach(() => vi.unstubAllGlobals());
  const browser = (answer: () => Promise<{ ok: boolean }>) => {
    const kept = new Map<string, string>();
    const reload = vi.fn();
    vi.stubGlobal("sessionStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
    vi.stubGlobal("window", { location: { reload } });
    vi.stubGlobal("fetch", vi.fn(answer));
    return reload;
  };

  it("reloads for a new version once, and only when the site answers", async () => {
    let reload = browser(() => Promise.reject(new TypeError("offline")));
    expect(await reloadForNewVersion()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    reload = browser(() => Promise.resolve({ ok: false }));
    expect(await reloadForNewVersion()).toBe(false);
    reload = browser(() => Promise.resolve({ ok: true }));
    expect(await reloadForNewVersion()).toBe(true);
    // the file is missing for another reason: no loop
    expect(await reloadForNewVersion()).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not reload when it is no longer wanted by the time the site has answered", async () => {
    const reload = browser(() => Promise.resolve({ ok: true }));
    expect(await reloadForNewVersion(() => true)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it("does not reload when the session store cannot keep the stamp", async () => {
    const reload = browser(() => Promise.resolve({ ok: true }));
    vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: () => { throw new Error("no"); } });
    expect(await reloadForNewVersion()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it("fetching ahead never reloads; the missing file is asked for again past the cache, and the next try fetches it anew", async () => {
    const reload = browser(() => Promise.resolve({ ok: true }));
    const load = vi.fn<() => Promise<() => null>>().mockRejectedValueOnce(new TypeError("Failed to fetch dynamically imported module: https://example.test/assets/Top-1.js")).mockResolvedValue(() => null);
    const Page = lazyPage(load);
    await expect(Page.preload()).rejects.toThrow();
    expect(fetch).toHaveBeenCalledWith("https://example.test/assets/Top-1.js", { cache: "reload" });
    await Page.preload();
    await Page.preload();
    expect(load).toHaveBeenCalledTimes(2);
    expect(reload).not.toHaveBeenCalled();
  });
});
