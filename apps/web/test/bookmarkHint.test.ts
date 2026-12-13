import { afterEach, describe, expect, it, vi } from "vitest";
import { bookmarkHintDue, markBookmarkHintShown } from "../src/components/BookmarkHint";

function storage(): Storage {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) } as unknown as Storage;
}

describe("bookmark hint", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("waits for the third lesson and then comes once", () => {
    vi.stubGlobal("localStorage", storage());
    expect([1, 2].map(bookmarkHintDue)).toEqual([false, false]);
    expect(bookmarkHintDue(3)).toBe(true);
    markBookmarkHintShown();
    expect([3, 4, 50].map(bookmarkHintDue)).toEqual([false, false, false]);
  });

  it("never comes where it could not be remembered", () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
    expect(bookmarkHintDue(5)).toBe(false);
    expect(() => markBookmarkHintShown()).not.toThrow();
  });
});
