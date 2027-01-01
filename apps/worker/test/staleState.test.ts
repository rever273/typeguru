import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { runCleanup } from "../src/cleanup.js";
import type { Env } from "../src/env.js";
import { guestOwnerId } from "../src/guest.js";
import { loadState } from "../src/ownerState.js";
import { Store } from "../src/store.js";
import { Jar, raw } from "./authHelpers.js";
import { makeApp, resetDb, typed, type Clock } from "./helpers.js";

/** D169, D277: a lesson left running does not hold a state rebuild (and the person's Top card), and the daily clean-up leaves the lesson alone */
const e = env as unknown as Env;
const db = env.DB;
const HOUR = 3_600_000;

beforeEach(async () => {
  await resetDb();
});

describe("stuck states (D169)", () => {
  it("the daily clean-up folds a stopped rebuild to its end while a lesson is left running, and that lesson can still be completed", async () => {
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
    const left = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    // a rebuild that stopped after its first page (another rules version), as the owner went away
    await db.prepare("UPDATE owner_state SET rules_version = 'older' WHERE owner_id = ?1 AND lang = 'en'").bind(g).run();
    const partial = await loadState(new Store(db, e), g, "en", { rings: false, pairs: false }, new Date(clock.ms).toISOString(), { pageSize: 1, pagesPerRequest: 1 });
    expect(partial.rebuilding).toBe(true);
    expect((await db.prepare("SELECT rebuild_cursor FROM owner_state WHERE owner_id = ?1 AND lang = 'en'").bind(g).first<{ rebuild_cursor: string | null }>())!.rebuild_cursor).not.toBeNull();

    // before a rebuild has been idle for an hour nothing is touched
    expect(await runCleanup(e, new Date(clock.ms + HOUR / 2))).toMatchObject({ statesFinished: 0 });

    const report = await runCleanup(e, new Date(clock.ms + 25 * HOUR));
    expect(report).toMatchObject({ statesFinished: 1 });
    const active = () => db.prepare("SELECT COUNT(*) AS c FROM key_lessons WHERE owner_id = ?1 AND status = 'active'").bind(g).first<{ c: number }>();
    expect(await active()).toEqual({ c: 1 });
    const figures = () => db.prepare("SELECT xp_total, lessons_done, interrupted, rebuild_cursor FROM owner_state WHERE owner_id = ?1 AND lang = 'en'").bind(g).first<Record<string, unknown>>();
    expect(await figures()).toEqual({ xp_total: before.xp_total, lessons_done: 3, interrupted: before.interrupted, rebuild_cursor: null });
    // a second run finds nothing more
    expect(await runCleanup(e, new Date(clock.ms + 26 * HOUR))).toMatchObject({ statesFinished: 0 });

    // the tab that was left open two days ago
    clock.ms += 48 * HOUR;
    await runCleanup(e, new Date(clock.ms));
    expect((await raw(app, "POST", `/api/v1/keys/${left.lessonId}/complete`, { jar, body: typed(clock, left, 150) })).status).toBe(200);
    expect(await figures()).toMatchObject({ lessons_done: 4, rebuild_cursor: null });
    expect(await active()).toEqual({ c: 0 });
  });
});
