import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { runCleanup } from "../src/cleanup.js";
import type { Env } from "../src/env.js";
import { guestOwnerId } from "../src/guest.js";
import { loadState } from "../src/ownerState.js";
import { Store } from "../src/store.js";
import { Jar, raw } from "./authHelpers.js";
import { makeApp, resetDb, typed, type Clock } from "./helpers.js";

/** D169: a lesson left running no longer holds a state rebuild (and the person's Top card) until its owner comes back */
const e = env as unknown as Env;
const db = env.DB;
const HOUR = 3_600_000;

beforeEach(async () => {
  await resetDb();
});

describe("stuck states (D169)", () => {
  it("the daily clean-up interrupts a lesson left running for a day and folds a stopped rebuild to its end, with nothing counted twice", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const clock: Clock = { ms: Date.parse("2026-12-02T12:00:00Z") };
    const app = makeApp(clock);
    const jar = new Jar();
    for (let i = 0; i < 3; i++) {
      const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
      expect((await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 150) })).status).toBe(200);
      clock.ms += 60_000;
    }
    const g = await guestOwnerId(jar.get("tg_guest")!);
    const before = (await db.prepare("SELECT xp_total, lessons_done, interrupted FROM owner_state WHERE owner_id = ?1 AND lang = 'en'").bind(g).first<Record<string, number>>())!;
    expect(before.lessons_done).toBe(3);
    // a lesson started and left
    expect((await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).status).toBeLessThan(300);
    // a rebuild that stopped after its first page (another rules version), as the owner went away
    await db.prepare("UPDATE owner_state SET rules_version = 'older' WHERE owner_id = ?1 AND lang = 'en'").bind(g).run();
    const partial = await loadState(new Store(db, e), g, "en", { rings: false, pairs: false }, new Date(clock.ms).toISOString(), { pageSize: 1, pagesPerRequest: 1 });
    expect(partial.rebuilding).toBe(true);
    expect((await db.prepare("SELECT rebuild_cursor FROM owner_state WHERE owner_id = ?1 AND lang = 'en'").bind(g).first<{ rebuild_cursor: string | null }>())!.rebuild_cursor).not.toBeNull();

    // a second guest with a lesson left running, already marked for removal: its lesson is not interrupted (staleLessons counts one)
    const other = new Jar();
    expect((await raw(app, "POST", "/api/v1/keys/start", { jar: other, body: {} })).status).toBeLessThan(300);
    const o = await guestOwnerId(other.get("tg_guest")!);
    await db.prepare("UPDATE owners SET deleting_at = ?2 WHERE id = ?1").bind(o, new Date(clock.ms).toISOString()).run();

    // within the day nothing is touched
    const early = await runCleanup(e, new Date(clock.ms + 2 * HOUR));
    expect(early).toMatchObject({ staleLessons: 0, statesFinished: 0 });

    const report = await runCleanup(e, new Date(clock.ms + 25 * HOUR));
    expect(report).toMatchObject({ staleLessons: 1, statesFinished: 1 });
    expect(await db.prepare("SELECT COUNT(*) AS c FROM key_lessons WHERE owner_id = ?1 AND status = 'active'").bind(g).first<{ c: number }>()).toEqual({ c: 0 });
    const after = (await db.prepare("SELECT xp_total, lessons_done, interrupted, rebuild_cursor FROM owner_state WHERE owner_id = ?1 AND lang = 'en'").bind(g).first<Record<string, unknown>>())!;
    expect(after).toEqual({ xp_total: before.xp_total, lessons_done: 3, interrupted: before.interrupted! + 1, rebuild_cursor: null });
    // (the clean-up removed that guest instead; its lesson was never turned into an interrupted one)
    expect(await db.prepare("SELECT COUNT(*) AS c FROM key_lessons WHERE owner_id = ?1 AND status = 'interrupted'").bind(o).first<{ c: number }>()).toEqual({ c: 0 });
    // a second run finds nothing more
    expect(await runCleanup(e, new Date(clock.ms + 26 * HOUR))).toMatchObject({ staleLessons: 0, statesFinished: 0 });
  });
});
