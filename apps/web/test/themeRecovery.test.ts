import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const SCRIPT = readFileSync(new URL("../public/theme.js", import.meta.url), "utf8");
const ORIGIN = "https://example.test";

/** public/theme.js in a page of its own: the entry script and the style sheet of a build, a session store and a network */
function openPage({ kept = new Map<string, string>(), blocked = false, offline = false } = {}) {
  const page = new EventTarget();
  const reload = vi.fn();
  const fetch = vi.fn((_url: string, _init: RequestInit) => (offline ? Promise.reject(new TypeError("offline")) : Promise.resolve({ ok: true })));
  const refuse = () => {
    if (blocked) throw new Error("blocked");
  };
  const files = [{ src: `${ORIGIN}/assets/index-1.js` }, { href: `${ORIGIN}/assets/index-1.css` }];
  runInNewContext(SCRIPT, {
    addEventListener: page.addEventListener.bind(page),
    // Node 22 does not take a bare `true` as "capture" when it removes a listener; browsers do
    removeEventListener: (type: string, listener: EventListener, capture?: boolean) => page.removeEventListener(type, listener, { capture: capture === true }),
    document: { documentElement: { dataset: {} }, querySelectorAll: () => files },
    location: { origin: ORIGIN, reload },
    localStorage: { getItem: () => (refuse(), null) },
    sessionStorage: { getItem: (k: string) => (refuse(), kept.get(k) ?? null), setItem: (k: string, v: string) => (refuse(), void kept.set(k, v)) },
    fetch,
  });
  /** an element that failed to load: the event's target is set by hand, as a file's error comes to the window in the capture phase */
  const fail = async (tagName: string, url: string) => {
    const event = new Event("error");
    Object.defineProperty(event, "target", { value: { tagName, ...(tagName === "LINK" ? { href: url } : { src: url }) } });
    page.dispatchEvent(event);
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return { page, reload, fetch, fail, kept };
}

describe("a built file that fails to load while the page opens", () => {
  it("is asked for past the cache with the page's other files, and the page is reloaded", async () => {
    const p = openPage();
    await p.fail("LINK", `${ORIGIN}/assets/index-1.css`);
    expect(p.fetch.mock.calls).toEqual([[`${ORIGIN}/assets/index-1.css`, { cache: "reload" }], [`${ORIGIN}/assets/index-1.js`, { cache: "reload" }]]);
    expect(p.reload).toHaveBeenCalledTimes(1);
  });

  it("does not reload again within a minute", async () => {
    const kept = new Map<string, string>();
    await openPage({ kept }).fail("SCRIPT", `${ORIGIN}/assets/index-1.js`);
    const again = openPage({ kept });
    await again.fail("SCRIPT", `${ORIGIN}/assets/index-1.js`);
    expect(again.fetch).toHaveBeenCalled();
    expect(again.reload).not.toHaveBeenCalled();
    kept.set("tg.chunkReloadAt", String(Date.now() - 61_000));
    const later = openPage({ kept });
    await later.fail("SCRIPT", `${ORIGIN}/assets/index-1.js`);
    expect(later.reload).toHaveBeenCalledTimes(1);
  });

  it("does not reload with storage blocked or without a connection", async () => {
    for (const options of [{ blocked: true }, { offline: true }]) {
      const p = openPage(options);
      await p.fail("SCRIPT", `${ORIGIN}/assets/index-1.js`);
      expect(p.fetch).toHaveBeenCalled();
      expect(p.reload).not.toHaveBeenCalled();
    }
  });

  it("leaves alone pictures, other addresses and everything after the page has loaded (a lesson may be running)", async () => {
    const p = openPage();
    await p.fail("IMG", `${ORIGIN}/assets/picture.webp`);
    await p.fail("SCRIPT", "https://elsewhere.test/assets/x.js");
    await p.fail("SCRIPT", `${ORIGIN}/theme.js`);
    p.page.dispatchEvent(new Event("load"));
    await p.fail("LINK", `${ORIGIN}/assets/Top-1.css`);
    expect(p.fetch).not.toHaveBeenCalled();
    expect(p.reload).not.toHaveBeenCalled();
  });
});

describe("once the person has begun", () => {
  it("a key press or a touch: nothing is asked for and the page is not reloaded, also when the files were already on their way", async () => {
    for (const type of ["keydown", "pointerdown"]) {
      const p = openPage();
      p.page.dispatchEvent(new Event(type));
      await p.fail("LINK", `${ORIGIN}/assets/index-1.css`);
      expect(p.fetch).not.toHaveBeenCalled();
      const late = openPage();
      const failing = late.fail("LINK", `${ORIGIN}/assets/index-1.css`);
      late.page.dispatchEvent(new Event(type));
      await failing;
      expect(late.fetch).toHaveBeenCalled();
      expect(late.reload).not.toHaveBeenCalled();
    }
  });
});
