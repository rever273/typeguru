import { env } from "cloudflare:workers";
import { blockType } from "@typeguru/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CLEANUP, runCleanup, type CleanupTuning } from "../src/cleanup.js";
import { guestOwnerId } from "../src/guest.js";
import type { Env } from "../src/env.js";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { count, makeApp, typed, type App, type Clock } from "./helpers.js";

/**
 * The guest clean-up (TG_008, D95): only idle, unmerged guests go; accounts, recent guests and merge tombstones are untouched; it is bounded and
 * resumable; the append-only guards still hold for everyone else; the cookie of a cleaned guest is simply a new guest.
 */
const DAY = 86_400_000;
const start = (): Clock => ({ ms: Date.parse("2026-03-02T12:00:00Z") });
const e = env as unknown as Env;
afterEach(() => vi.restoreAllMocks());

async function guest(app: App, clock: Clock, n: number, jar = new Jar()): Promise<Jar> {
  for (let i = 0; i < n; i++) {
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    expect((await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 200 - i) })).status).toBe(200);
    clock.ms += 60_000;
  }
  expect((await raw(app, "PUT", "/api/v1/settings", { jar, body: { typingKeysTargetWpm: 50 } })).status).toBe(200);
  return jar;
}

const idOf = (jar: Jar): Promise<string> => guestOwnerId(jar.get("tg_guest")!);
const ownerRows = async (id: string): Promise<number> =>
  (await Promise.all(["owners", "owner_settings", "owner_state", "owner_daily", "key_lessons", "xp_events"].map((t) => count(t, `${t === "owners" ? "id" : "owner_id"} = '${id}'`)))).reduce((a, b) => a + b, 0);
const small = (over: Partial<CleanupTuning> = {}): CleanupTuning => ({ ...CLEANUP, ...over });

describe("guest clean-up", () => {
  it("removes only idle, unmerged guests with everything of theirs; accounts, recent guests, merged tombstones and pending merges stay", async () => {
    const clock = start();
    const app = makeApp(clock);
    const idle = await guest(app, clock, 3);
    const idle2 = await guest(app, clock, 1);
    const accountJar = await signInByEmail(app, clock, "ada@example.test");
    const accountId = (await env.DB.prepare('SELECT id FROM "user"').first<{ id: string }>())!.id;
    await guest(app, clock, 2, accountJar);
    const merged = await guest(app, clock, 2);
    await signInByEmail(app, clock, "bob@example.test", merged);
    // a guest whose merge lock exists but is not done (never deleted while it is open), and a guest of a different day
    const pending = await guest(app, clock, 1);
    const pendingId = await idOf(pending);
    await env.DB.prepare("INSERT INTO merges(guest_id, user_id, status, cursor, created_at) VALUES (?1, ?2, 'moving', '', ?3)").bind(pendingId, accountId, new Date(clock.ms).toISOString()).run();
    clock.ms += 25 * DAY;
    const recent = await guest(app, clock, 2);
    clock.ms += 6 * DAY;
    // now: idle guests are 31+ days old, `recent` is 6 days old, the merged guest is 31 days old too (a tombstone)
    const tombstones = (await env.DB.prepare("SELECT id FROM owners WHERE merged_into IS NOT NULL").all<{ id: string }>()).results.map((r) => r.id);
    expect(tombstones).toHaveLength(1);
    await env.DB.prepare("UPDATE owners SET last_seen_at = ?1 WHERE id = ?2").bind(new Date(clock.ms - 40 * DAY).toISOString(), accountId).run();

    const idleIds = [await idOf(idle), await idOf(idle2)];
    const keep = [await idOf(recent), pendingId, accountId, ...tombstones];
    const before = await Promise.all(keep.map(ownerRows));
    const lessonsBefore = await count("key_lessons");
    // owner, settings, state, one daily row, lessons, XP rows
    expect(await Promise.all(idleIds.map(ownerRows))).toEqual([10, 6]);

    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const report = await runCleanup(e, new Date(clock.ms));
    expect(report.owners).toBe(2);
    expect(report.lessons).toBe(4);
    expect(report.stop).toBe("done");
    expect(report.more).toBe(false);
    expect(await Promise.all(idleIds.map(ownerRows))).toEqual([0, 0]);
    // everything else is untouched, row for row
    expect(await Promise.all(keep.map(ownerRows))).toEqual(before);
    expect(await count("key_lessons")).toBe(lessonsBefore - 4);
    expect(await count("owners", "merged_into IS NOT NULL")).toBe(1);
    // one line per run, JSON, with the figures of the run
    const lines = log.mock.calls.map((c) => String(c[0])).filter((l) => l.includes('"cleanup"'));
    expect(lines).toHaveLength(1);
    const logged = JSON.parse(lines[0]!).cleanup;
    expect(logged).toMatchObject({ owners: 2, lessons: 4, stop: "done" });
    expect(logged.rowsWritten).toBeGreaterThan(0);
    expect(typeof logged.dbBytes === "number" || logged.dbBytes === null).toBe(true);
    // a second run has nothing to do
    expect((await runCleanup(e, new Date(clock.ms))).owners).toBe(0);
  });

  it("the cookie of a cleaned guest is simply a new guest with nothing", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = await guest(app, clock, 2);
    clock.ms += 31 * DAY;
    await runCleanup(e, new Date(clock.ms));
    expect(await count("owners")).toBe(0);
    const me = await raw(app, "GET", "/api/v1/me", { jar });
    expect(me.body.guest).toBe(true);
    expect(me.body.xp.total).toBe(0);
    expect((await raw(app, "GET", "/api/v1/settings", { jar })).body).toEqual({ values: {} });
    const plan = await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} });
    expect(plan.status).toBe(201);
    expect(await count("key_lessons")).toBe(1);
    expect(await count("owners")).toBe(1);
  });

  it("keeps a retired guest's public blocks and starts a fresh guest identity", async () => {
    const clock = start();
    await env.DB.prepare("UPDATE world_meta SET activation_at = '2026-01-01' WHERE id = 1").run();
    const app = makeApp(clock);
    const jar = await guest(app, clock, 1);
    const owner = await idOf(jar);
    const build = await raw(app, "POST", "/api/v1/world/build", {
      jar,
      body: { requestId: "cleanup-build", x: 0, y: 1, z: 0, type: "red_brick", rot: 0, price: blockType("red_brick")!.cost },
    });
    expect(build.status).toBe(201);
    const id = build.body.change[7];
    clock.ms += 31 * DAY;
    await runCleanup(e, new Date(clock.ms));
    expect(await env.DB.prepare("SELECT creator_id FROM world_blocks WHERE id = ?1").bind(id).first()).toEqual({ creator_id: null });
    expect((await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).status).toBe(201);
    expect(await idOf(jar)).not.toBe(owner);
  });

  it("is bounded per run and resumes: owners per run, the write budget, the rounds of a long history", async () => {
    const clock = start();
    const app = makeApp(clock);
    for (let i = 0; i < 7; i++) await guest(app, clock, 1, new Jar());
    const long = await guest(app, clock, 9);
    clock.ms += 31 * DAY;
    const longId = await idOf(long);
    expect(await count("owners")).toBe(8);

    // owners per run: 3, in groups of 2
    const first = await runCleanup(e, new Date(clock.ms), small({ ownersPerRun: 3, group: 2 }));
    expect(first.owners).toBeLessThanOrEqual(3);
    expect(first.more).toBe(true);
    let left = await count("owners");
    expect(left).toBeGreaterThanOrEqual(5);
    let runs = 1;
    // a tiny budget: a run stops at the write budget (plus the batch in flight) and the next run goes on
    let sawBudget = false;
    while (left > 0 && runs < 40) {
      const r = await runCleanup(e, new Date(clock.ms), small({ ownersPerRun: 3, group: 2, writeBudget: 12, chunk: 2, rounds: 2 }));
      runs++;
      if (r.stop === "budget") sawBudget = true;
      // never far above the budget: one batch of the chunk size may overshoot, nothing more
      expect(r.rowsWritten).toBeLessThan(12 + 60);
      const now = await count("owners");
      expect(now).toBeLessThanOrEqual(left);
      left = now;
      // between runs nothing is half-deleted in an invisible way: every lesson row still has its owner row
      expect(await count("key_lessons", "owner_id NOT IN (SELECT id FROM owners)")).toBe(0);
      expect(await count("xp_events", "lesson_id NOT IN (SELECT id FROM key_lessons)")).toBe(0);
    }
    expect(left).toBe(0);
    expect(sawBudget).toBe(true);
    expect(runs).toBeGreaterThan(3);
    expect(await count("key_lessons")).toBe(0);
    expect(await count("xp_events")).toBe(0);
    expect(await ownerRows(longId)).toBe(0);
  });

  it("a guest that is being removed is nobody: reads see nothing, a write starts a fresh guest, no lesson can be added, no merge starts", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = await guest(app, clock, 6);
    const id = await idOf(jar);
    clock.ms += 31 * DAY;
    // a run that stops after one round leaves the guest marked and half removed
    await runCleanup(e, new Date(clock.ms), small({ chunk: 2, rounds: 1 }));
    expect((await env.DB.prepare("SELECT deleting_at FROM owners WHERE id = ?1").bind(id).first<{ deleting_at: string | null }>())!.deleting_at).toBeTruthy();
    expect(await count("key_lessons", `owner_id = '${id}'`)).toBe(4);
    const old = new Jar();
    old.set("tg_guest", jar.get("tg_guest")!);
    expect((await raw(app, "GET", "/api/v1/me", { jar: old })).body.xp.total).toBe(0);
    expect((await raw(app, "GET", "/api/v1/keys/overview", { jar: old })).status).toBe(200);
    await expect(env.DB.prepare("INSERT INTO key_lessons(id, owner_id, status, rules_version, target_cpm, keys_json, text_json, started_at) VALUES ('late', ?1, 'active', 'v', 200, '{}', '[]', 'x')").bind(id).run()).rejects.toThrow(/removed|merged/);
    // signing in with that cookie merges nothing
    await signInByEmail(app, clock, "ada@example.test", old);
    expect(await count("merges")).toBe(0);
    // a write gets a different guest, the half-removed one is not touched by it
    const fresh = new Jar();
    fresh.set("tg_guest", jar.get("tg_guest")!);
    const started = await raw(app, "POST", "/api/v1/keys/start", { jar: fresh, body: {} });
    expect(started.status).toBe(201);
    expect(fresh.get("tg_guest")).not.toBe(jar.get("tg_guest"));
    expect(await count("key_lessons", `owner_id = '${id}'`)).toBe(4);
    // the next run finishes it
    while ((await count("owners", `id = '${id}'`)) > 0) await runCleanup(e, new Date(clock.ms), small({ chunk: 2, rounds: 1 }));
    expect(await ownerRows(id)).toBe(0);
  });

  it("the append-only guards still hold for everyone the clean-up did not mark", async () => {
    const clock = start();
    const app = makeApp(clock);
    const idle = await guest(app, clock, 2);
    clock.ms += 31 * DAY;
    const other = await guest(app, clock, 2);
    const otherId = await idOf(other);
    await runCleanup(e, new Date(clock.ms));
    expect(await count("key_lessons", `owner_id = '${otherId}'`)).toBe(2);
    await expect(env.DB.prepare("DELETE FROM xp_events WHERE owner_id = ?1").bind(otherId).run()).rejects.toThrow(/append-only/);
    await expect(env.DB.prepare("DELETE FROM key_lessons WHERE owner_id = ?1").bind(otherId).run()).rejects.toThrow(/never deleted/);
    await expect(env.DB.prepare("UPDATE key_lessons SET errors = 9 WHERE owner_id = ?1").bind(otherId).run()).rejects.toThrow();
    expect(await count("owners", `id = '${await idOf(idle)}'`)).toBe(0);
  });

  it("sweeps expired rate-limit counters and library rows in bounded batches and keeps the live ones", async () => {
    const nowMs = Date.parse("2026-03-02T12:00:00Z");
    const past = new Date(nowMs - DAY).toISOString();
    const live = new Date(nowMs + DAY).toISOString();
    const statements: D1PreparedStatement[] = [];
    for (let i = 0; i < 450; i++) {
      statements.push(env.DB.prepare("INSERT INTO rate_limits(key, window_end, count) VALUES (?1, 1000, 1)").bind(`old-${i}`));
      statements.push(env.DB.prepare("INSERT INTO verification(id, identifier, value, expiresAt, createdAt, updatedAt) VALUES (?1, ?2, 'v', ?3, ?3, ?3)").bind(`o-${i}`, `x-${i}`, past));
    }
    statements.push(env.DB.prepare("INSERT INTO rate_limits(key, window_end, count) VALUES ('live', ?1, 1)").bind(nowMs + 60_000));
    // D157: lag reports older than 30 days go, younger ones stay
    statements.push(env.DB.prepare("INSERT INTO world_perf_reports(id, created_at, report) VALUES ('old', ?1, '{}'), ('new', ?2, '{}')").bind(new Date(nowMs - 31 * DAY).toISOString(), new Date(nowMs - 29 * DAY).toISOString()));
    statements.push(env.DB.prepare("INSERT INTO verification(id, identifier, value, expiresAt, createdAt, updatedAt) VALUES ('keep', 'k', 'v', ?1, ?1, ?1)").bind(live));
    await env.DB.batch(statements);
    const first = await runCleanup(e, new Date(nowMs));
    // 2 statements of 200 per table in a run
    expect(first.rateLimits).toBe(400);
    expect(first.verification).toBe(400);
    expect(first.perfReports).toBe(1);
    const second = await runCleanup(e, new Date(nowMs));
    expect(second.rateLimits).toBe(50);
    expect(second.verification).toBe(50);
    expect(await count("rate_limits")).toBe(1);
    expect(await count("verification")).toBe(1);
    expect((await env.DB.prepare("SELECT id FROM world_perf_reports").all()).results).toEqual([{ id: "new" }]);
  });

  it("warns at 70% and 90% of the database size and stays quiet below", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    const now = new Date(start().ms);
    const size = (await runCleanup(e, now)).dbBytes;
    // the size reported by the local database (D1 result metadata); skip the thresholds if a runtime does not report it
    if (size === null) return;
    expect(warn).not.toHaveBeenCalled();
    await runCleanup(e, now, small({ dbMaxBytes: Math.floor(size / 0.8) }));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toContain("70%");
    await runCleanup(e, now, small({ dbMaxBytes: Math.floor(size / 0.95) }));
    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[1]![0])).toContain("90%");
  });
});

describe("expired sign-in sessions", () => {
  it("are removed by the clean-up; live ones stay", async () => {
    const past = "2026-01-01T00:00:00.000Z";
    const live = "2027-01-01T00:00:00.000Z";
    await env.DB.prepare('INSERT INTO "user"(id, name, email, emailVerified, createdAt, updatedAt) VALUES (\'s-user\', \'N\', \'s@example.test\', 1, ?1, ?1)').bind(past).run();
    const add = (id: string, expires: string) => env.DB.prepare("INSERT INTO session(id, expiresAt, token, createdAt, updatedAt, userId) VALUES (?1, ?2, ?1, ?3, ?3, 's-user')").bind(id, expires, past).run();
    await add("old", past);
    await add("current", live);
    const report = await runCleanup(env as unknown as Env, new Date("2026-06-01T00:00:00.000Z"));
    expect(report.sessions).toBe(1);
    expect((await env.DB.prepare("SELECT id FROM session WHERE userId = 's-user'").all()).results).toEqual([{ id: "current" }]);
  });
});
