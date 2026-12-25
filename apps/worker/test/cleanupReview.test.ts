import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { CLEANUP, MARK_SQL, runCleanup } from "../src/cleanup.js";
import type { Env } from "../src/env.js";
import worker from "../src/index.js";
import { eraseHistory } from "../src/ownerErase.js";
import { ensureOwnerStatement, Store } from "../src/store.js";
import { MeteredD1 } from "./d1meter.js";
import { count, resetDb } from "./helpers.js";
import { DAY0, seedLessons } from "./seed.js";

/** the review of TG_008: half-erased guests are finished, the mark is guarded, accounts are left alone, the entry point, the migrations, linear erase */
const e = env as unknown as Env;
const DAY = 86_400_000;
const NOW = new Date(DAY0 + 60 * DAY);
const OLD = new Date(DAY0).toISOString();
const quiet = () => vi.spyOn(console, "log").mockImplementation(() => {});

describe("clean-up review", () => {
  it("a marked guest is finished whatever its last_seen_at says, and a marked guest row is never touched again", async () => {
    quiet();
    const owner = "a".repeat(32);
    await seedLessons(4, "1".repeat(64), { owner, start: DAY0 });
    const recent = new Date(NOW.getTime() - DAY).toISOString();
    await env.DB.prepare("UPDATE owners SET last_seen_at = ?2, deleting_at = ?2 WHERE id = ?1").bind(owner, recent).run();
    const s = new Store(env.DB);
    await s.batch([ensureOwnerStatement(s, owner, NOW.toISOString(), "guest")]);
    expect((await env.DB.prepare("SELECT last_seen_at FROM owners WHERE id = ?1").bind(owner).first<{ last_seen_at: string }>())!.last_seen_at).toBe(recent);
    // a guest that is NOT marked still moves its last_seen_at
    await env.DB.prepare("INSERT INTO owners(id, kind, created_at, last_seen_at) VALUES ('live', 'guest', ?1, ?1)").bind(OLD).run();
    await s.batch([ensureOwnerStatement(s, "live", NOW.toISOString(), "guest")]);
    expect((await env.DB.prepare("SELECT last_seen_at FROM owners WHERE id = 'live'").first<{ last_seen_at: string }>())!.last_seen_at).toBe(NOW.toISOString());
    const report = await runCleanup(e, NOW);
    expect(report.owners).toBe(1);
    expect(await count("owners", `id = '${owner}'`)).toBe(0);
    expect(await count("key_lessons")).toBe(0);
  });

  it("the mark skips a guest whose last_seen_at moved after the candidates were chosen, and one that is not a guest or is merged", async () => {
    const cutoff = new Date(NOW.getTime() - 30 * DAY).toISOString();
    const insert = (id: string, kind: string, seen: string, merged: string | null = null) =>
      env.DB.prepare("INSERT INTO owners(id, kind, created_at, last_seen_at, merged_into) VALUES (?1, ?2, ?3, ?4, ?5)").bind(id, kind, OLD, seen, merged).run();
    await insert("moved", "guest", NOW.toISOString());
    await insert("idle", "guest", OLD);
    await insert("acct", "user", OLD);
    await insert("tomb", "guest", OLD, "acct");
    const marked = await env.DB.prepare(MARK_SQL).bind(JSON.stringify(["moved", "idle", "acct", "tomb"]), NOW.toISOString(), cutoff).all<{ id: string }>();
    expect(marked.results.map((r) => r.id)).toEqual(["idle"]);
  });

  it("an account that is being deleted is never selected or touched", async () => {
    quiet();
    await env.DB.prepare("INSERT INTO owners(id, kind, created_at, last_seen_at, deleting_at) VALUES ('u1', 'user', ?1, ?1, ?1)").bind(OLD).run();
    await seedLessons(2, "2".repeat(64), { owner: "u1", kind: "user", start: DAY0 });
    const before = await count("key_lessons");
    expect((await runCleanup(e, NOW)).owners).toBe(0);
    expect(await count("owners", "id = 'u1'")).toBe(1);
    expect(await count("key_lessons")).toBe(before);
  });

  it("stops at the query cap and says so, and the next run goes on", async () => {
    quiet();
    for (let g = 0; g < 6; g++) await seedLessons(2, String(g).repeat(64), { start: DAY0, prefix: `q${g}` });
    const r = await runCleanup(e, NOW, { ...CLEANUP, group: 2, maxQueries: 6 });
    expect(r.stop).toBe("queries");
    expect(r.more).toBe(true);
    expect(r.queries).toBeLessThanOrEqual(8);
    expect(await count("owners")).toBeGreaterThan(0);
    while ((await count("owners")) > 0) await runCleanup(e, NOW);
    expect(await count("key_lessons")).toBe(0);
  });

  it("the scheduled entry point runs the clean-up", async () => {
    const log = quiet();
    await seedLessons(3, "3".repeat(64), { start: DAY0 });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    try {
      await worker.scheduled({ cron: "17 3 * * *", scheduledTime: NOW.getTime(), type: "scheduled", noRetry() {} } as unknown as ScheduledController, e);
    } finally {
      vi.useRealTimers();
    }
    expect(await count("owners")).toBe(0);
    expect(log.mock.calls.some((c) => String(c[0]).includes('"cleanup"'))).toBe(true);
  });

  it("erasing a long history is linear in its length: 10,000 lessons cost the same rows per lesson as 1,000, through the index and without a sort", async () => {
    const perLesson: number[] = [];
    for (const n of [1000, 10_000]) {
      await resetDb();
      const owner = "b".repeat(32);
      await env.DB.prepare("INSERT INTO owners(id, kind, created_at, last_seen_at) VALUES (?1, 'guest', ?2, ?2)").bind(owner, OLD).run();
      const at = "strftime('%Y-%m-%dT%H:%M:%S.000Z', 1767600000 + i * 30, 'unixepoch')";
      await env.DB.prepare(
        `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < ${n - 1})
         INSERT INTO key_lessons(id, owner_id, status, rules_version, target_cpm, keys_json, text_json, started_at, ended_at, active_ms, chars_typed, errors, best_char_streak, facts_version, facts_json, pairs_json, local_day)
         SELECT 'l' || i, ?1, 'completed', 'keys-guided-v4', 200, '{}', '[]', ${at}, ${at}, 36000, 150, 0, 30, 2, '"e5:200"', '"et2:500"', substr(${at}, 1, 10) FROM n`,
      ).bind(owner).run();
      await env.DB.prepare("INSERT INTO xp_events(id, owner_id, lesson_id, amount, rule_version, created_at) SELECT 'x' || id, owner_id, id, 10, 'typing-keys-xp-v2', ended_at FROM key_lessons WHERE owner_id = ?1").bind(owner).run();
      // the owner is marked only now (the insert trigger refuses lessons of a marked guest)
      await env.DB.prepare("UPDATE owners SET deleting_at = ?2 WHERE id = ?1").bind(owner, OLD).run();
      const meter = new MeteredD1(env.DB);
      const s = new Store(meter.binding);
      const res = await eraseHistory(s, [owner], { chunk: 500, rounds: 1000 });
      expect(res.finished).toBe(true);
      expect(await count("key_lessons")).toBe(0);
      expect(await count("xp_events")).toBe(0);
      perLesson.push(s.rowsRead / n);
      expect(s.rowsRead / n).toBeLessThan(30);
    }
    // 10x the history, the same cost per lesson (a sort or a scan per chunk would make it grow with the length)
    expect(perLesson[1]!).toBeLessThan(perLesson[0]! * 1.2);
    console.log(`ERASE rows read per lesson: 1k ${perLesson[0]!.toFixed(1)}, 10k ${perLesson[1]!.toFixed(1)}`);
  }, 120_000);
});

describe("migrations 0008 and 0009", () => {
  const migrations = (env as unknown as { TEST_MIGRATIONS: Array<{ name: string; queries: string[] }> }).TEST_MIGRATIONS;
  const norm = (sql: string) => sql.replace(/\s+/g, " ").replace(/; ?$/, "").trim();

  it("0008 keeps the XP rows that exist before it and leaves exactly the XP triggers of 0006", async () => {
    await resetDb();
    for (const t of ["world_removal_marks", "community_idea_optout", "community_ideas", "event_outbox", "tracked_owners", "chat_survey", "world_sign_texts", "world_letter_spends", "world_letter_drops", "world_letter_album", "world_letter_progress", "world_home_visits", "world_build_celebrations", "world_tower", "site_stats", "world_home_chunks", "world_homes", "community_reserved", "community_shares", "community_queue", "community_builds", "quora_conversions", "acq_events", "acq_attribution", "leaderboard_practice", "leaderboard_tests", "leaderboard_test", "typing_tests", "world_actions", "world_blocks", "world_chunks", "world_wallet", "world_blocked", "world_perf_reports", "world_presence", "world_celebrations", "world_meta", "merges", "leaderboard_lang", "leaderboard", "user_profile", "user_roles", "rate_limits", "verification", "account", "session", "user", "owner_daily", "owner_state", "xp_events", "key_lessons", "owner_settings", "owners", "top_cache_epoch", "d1_migrations"]) await env.DB.prepare(`DROP TABLE IF EXISTS ${t}`).run();
    await applyD1Migrations(env.DB, migrations.filter((m) => m.name < "0008"));
    await seedLessons(5, "4".repeat(64), { start: DAY0 });
    const sql = "SELECT id, owner_id, lesson_id, amount, rule_version, created_at FROM xp_events ORDER BY id";
    const before = (await env.DB.prepare(sql).all()).results;
    expect(before).toHaveLength(5);
    await applyD1Migrations(env.DB, migrations);
    expect((await env.DB.prepare(sql).all()).results).toEqual(before);
    const wanted = migrations.find((m) => m.name === "0006_top.sql")!.queries.filter((q) => /CREATE TRIGGER xp_events_/.test(q)).map(norm).sort();
    const have = (await env.DB.prepare("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'xp_events'").all<{ sql: string }>()).results.map((r) => norm(r.sql)).sort();
    expect(wanted).toHaveLength(3);
    expect(have).toEqual(wanted);
  });

  it("0009 lets a lesson drop its issued text when it finishes, and nothing else about a finished lesson changes", async () => {
    await resetDb();
    await env.DB.prepare("INSERT INTO owners(id, kind, created_at, last_seen_at) VALUES ('o', 'guest', 'x', 'x')").run();
    const start = (id: string) => env.DB.prepare("INSERT INTO key_lessons(id, owner_id, status, rules_version, target_cpm, keys_json, text_json, started_at) VALUES (?1, 'o', 'active', 'v', 200, '{}', '[{\"text\":\"ab\",\"kind\":\"word\"}]', 'x')").bind(id).run();
    await start("a");
    // an active lesson cannot change its text without finishing
    await expect(env.DB.prepare("UPDATE key_lessons SET text_json = '[]' WHERE id = 'a'").run()).rejects.toThrow(/identity/);
    await env.DB.prepare("UPDATE key_lessons SET status = 'completed', ended_at = 'y', facts_json = '[]', text_json = '[]' WHERE id = 'a'").run();
    await expect(env.DB.prepare("UPDATE key_lessons SET text_json = '[{\"text\":\"zz\"}]' WHERE id = 'a'").run()).rejects.toThrow();
    // a finished lesson changes in no other way
    await expect(env.DB.prepare("UPDATE key_lessons SET status = 'interrupted' WHERE id = 'a'").run()).rejects.toThrow();
    // another active lesson cannot take any other text on the way to finishing, only '[]'
    await start("b");
    await expect(env.DB.prepare("UPDATE key_lessons SET status = 'interrupted', ended_at = 'y', text_json = '[{\"text\":\"zz\"}]' WHERE id = 'b'").run()).rejects.toThrow(/identity/);
    await env.DB.prepare("UPDATE key_lessons SET status = 'interrupted', ended_at = 'y', text_json = '[]' WHERE id = 'b'").run();
    expect(await count("key_lessons", "text_json = '[]'")).toBe(2);
  });
});
