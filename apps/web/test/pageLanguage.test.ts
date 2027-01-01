import { afterEach, describe, expect, it, vi } from "vitest";

const open = async (pathname: string, stored: string | null, blocked = false) => {
  vi.resetModules();
  const store = new Map<string, string>(stored === null ? [] : [["tg_lang", stored]]);
  vi.stubGlobal("window", { location: { pathname } });
  const refuse = () => { throw new Error("blocked"); };
  vi.stubGlobal("localStorage", blocked ? { getItem: refuse, setItem: refuse } : { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
  const { default: i18n, languageReady } = await import("../src/i18n");
  await languageReady;
  return { shown: i18n.language, kept: store.get("tg_lang") ?? null };
};
afterEach(() => vi.unstubAllGlobals());

describe("a language named by the address", () => {
  it("is kept when nothing was chosen", async () => {
    expect(await open("/ru/", null)).toEqual({ shown: "ru", kept: "ru" });
    expect(await open("/de/blog/x/", "xx")).toEqual({ shown: "de", kept: "de" });
  });

  it("is shown with storage blocked, and an address without one is English", async () => {
    expect((await open("/ru/", null, true)).shown).toBe("ru");
    expect((await open("/blog", null, true)).shown).toBe("en");
    expect((await open("/", null, true)).shown).toBe("en");
  });

  it("does not replace a choice, and an address without one keeps nothing", async () => {
    expect(await open("/ru/", "de")).toEqual({ shown: "ru", kept: "de" });
    expect(await open("/blog/", null)).toEqual({ shown: "en", kept: null });
    expect(await open("/", null)).toEqual({ shown: "en", kept: null });
    expect(await open("/test", "ru")).toEqual({ shown: "ru", kept: "ru" });
  });
});
