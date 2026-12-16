import { describe, expect, it } from "vitest";
import { RECAP } from "@typeguru/core";
import { readVisit, recapDue, saveVisit } from "../src/world/recapVisit";

describe("TG_013 stage 8: the last visit", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  it("is due only after more than a day away and only when the world moved on; never on a first visit", () => {
    expect(recapDue(null, now, 100)).toBe(false);
    expect(recapDue({ at: now - RECAP.awayMs, rev: 5 }, now, 100)).toBe(false);
    expect(recapDue({ at: now - RECAP.awayMs - 1, rev: 5 }, now, 100)).toBe(true);
    expect(recapDue({ at: now - 30 * RECAP.awayMs, rev: 100 }, now, 100)).toBe(false);
  });
  it("is kept per viewer and ignores broken entries", () => {
    const mem = new Map<string, string>();
    (globalThis as unknown as { localStorage: Storage }).localStorage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
    } as Storage;
    saveVisit("a", { at: now, rev: 7 });
    expect(readVisit("a")).toEqual({ at: now, rev: 7 });
    expect(readVisit("b")).toBeNull();
    mem.set("tg_world_visit:c", "{\"at\":\"x\",\"rev\":1}");
    expect(readVisit("c")).toBeNull();
  });
});
