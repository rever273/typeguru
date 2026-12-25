import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { TypingKeysStartResponse } from "@typeguru/contracts";
import { latestCompletedSql, latestFinishedSql, dailyWindowSql, LEDGER_XP_SQL, REBUILD_FINISH_SQL, REBUILD_PAGE_SQL, stateSql } from "../src/store.js";
import { call, makeApp, resetDb, typed, type Clock, type Reply } from "./helpers.js";
import { DAY0, seedLessons } from "./seed.js";

/**
 * D1 rows read and written per route (D1 result metadata) at 1, 100 and 2000 finished lessons of one owner. The lessons are written as
 * raw rows and the owner's state is built by one rebuild, as it is for data that existed before the state tables. The hot routes read the
 * owner's state row, not the history: their reads must not grow with the history. Numbers are logged for docs/internal/tg003-report.md.
 */
const vars = { LOG_DB_META: "1" };
const rows = (r: Reply): { read: number; written: number; queries: number } => {
  const m = /read=(\d+);written=(\d+);queries=(\d+)/.exec(r.headers.get("X-Db-Rows") ?? "")!;
  return { read: Number(m[1]), written: Number(m[2]), queries: Number(m[3]) };
};

interface Measured {
  [route: string]: { read: number; written: number; queries: number; ms: number };
}

async function measure(n: number): Promise<Measured> {
  await resetDb();
  const clock: Clock = { ms: DAY0 + n * 300_000 + 3_600_000 };
  // one request folds the whole history (the pages are 200 lessons; a production request folds one page, the next requests the rest)
  const app = makeApp(clock, { rebuild: { pageSize: 200, pagesPerRequest: 100 } });
  const cookie = await seedLessons(n);
  const out: Measured = {};
  const t = async (label: string, method: string, path: string, body?: unknown): Promise<Reply> => {
    const a = performance.now();
    const r = await call(app, method, path, { cookie, body, vars });
    out[label] = { ...rows(r), ms: Math.round((performance.now() - a) * 10) / 10 };
    expect(r.status).toBeLessThan(300);
    return r;
  };
  await t("rebuild (me, first call)", "GET", "/api/v1/me");
  await t("me", "GET", "/api/v1/me");
  await t("overview", "GET", "/api/v1/keys/overview");
  await t("stats 30 days", "GET", "/api/v1/stats?days=30&timezone=UTC");
  await t("stats all", "GET", "/api/v1/stats?timezone=UTC");
  const s = (await t("start", "POST", "/api/v1/keys/start", {})) as Reply<TypingKeysStartResponse>;
  const body = typed(clock, s.body, 250);
  await t("complete", "POST", `/api/v1/keys/${s.body.lessonId}/complete`, body);
  await t("complete again", "POST", `/api/v1/keys/${s.body.lessonId}/complete`, body);
  const s2 = (await t("start (2nd)", "POST", "/api/v1/keys/start", {})) as Reply<TypingKeysStartResponse>;
  await t("abort", "POST", `/api/v1/keys/${s2.body.lessonId}/abort`, {});
  return out;
}

describe("D1 rows per route", () => {
  it("hot routes read a constant number of rows whatever the history; statistics are bounded", async () => {
    const results: Record<number, Measured> = {};
    for (const n of [1, 100, 2000]) results[n] = await measure(n);
    const lines = ["D1 rows per route (r = rows read, w = rows written, q = batches, ms = wall time in the test runtime)"];
    for (const n of [1, 100, 2000]) lines.push(`${String(n).padStart(4)} lessons: ` + Object.entries(results[n]!).map(([k, v]) => `${k} r${v.read}/w${v.written}/q${v.queries}/${v.ms}ms`).join("  "));
    console.log(lines.join("\n"));

    const small = results[1]!;
    const big = results[2000]!;
    // D246, complete: the two rows of the Practice board (the layout and all layouts), +5 reads and +10 writes: each row and its entry in the four indexes, one per order of the board, all of which move with a lesson; measured 42 reads and 21 writes at most
    // completing a lesson also keeps a guest's row of the Level board (measured 18 reads); +1 read on start and complete for the events probe when an events service is bound (one primary-key miss on tracked_owners for a person who is not measured, D204; not bound here);
    // the design table (docs/internal/data-design.md section 4) with a small margin; +1 read on every guest request: the merged_into check of its owner row (TG_005, D58); +2 writes on complete: the site's day and total rows of the typing tower (D181); +1 read on complete: the world figures row tells whether a shared monument is being built (D168); about +11 reads and +1 write on complete: the shared lesson firework (cooldown check, a random ground block by index, its column height, the clock row upsert; D202); +3 reads on complete: today's row of each layout, for the daily goal and minute toasts, also read by a repeated complete (one batch, no extra round trip; D217)
    for (const [route, readMax, writeMax] of [["me", 2, 0], ["overview", 3, 0], ["start", 8, 9], ["complete", 44, 23], ["complete again", 10, 0], ["start (2nd)", 8, 13], ["abort", 8, 6]] as const) {
      for (const r of [small, big]) {
        expect(r[route]!.read, `${route} reads`).toBeLessThanOrEqual(readMax);
        expect(r[route]!.written, `${route} writes`).toBeLessThanOrEqual(writeMax);
      }
      // constant: the history length changes nothing
      expect(big[route]!.read).toBe(results[100]![route]!.read);
    }
    // statistics: at most the latest 300 lessons (a row and its index entry each) and one row per active day of a long window
    expect(big["stats 30 days"]!.read).toBeLessThanOrEqual(2 * 300 + 40);
    expect(big["stats all"]!.read).toBeLessThanOrEqual(2 * 300 + 40 + 2);
    expect(big["stats all"]!.written + big["stats 30 days"]!.written).toBe(0);
    // the number of round trips of the hot routes does not depend on the history either
    for (const route of ["start", "complete", "overview"]) expect(big[route]!.queries).toBe(small[route]!.queries);
  }, 120_000);
});

describe("statistics of a long history spread over many days", () => {
  it("read at most the latest 300 lessons and one row per active day", async () => {
    const days = 400;
    const spacing = Math.floor((days * 86_400_000) / 2000);
    const clock: Clock = { ms: DAY0 + days * 86_400_000 + 3_600_000 };
    const app = makeApp(clock, { rebuild: { pageSize: 200, pagesPerRequest: 100 } });
    const cookie = await seedLessons(2000, "b".repeat(64), { spacingMs: spacing });
    await call(app, "GET", "/api/v1/me", { cookie });
    for (const path of ["/api/v1/stats?timezone=UTC", "/api/v1/stats?days=90&timezone=UTC"]) {
      const r = await call(app, "GET", path, { cookie, vars });
      expect(r.body.granularity).toBe("day");
      const activeDays = r.body.series.daily.filter((d: { attempts: number }) => d.attempts > 0).length;
      // 300 lessons + the state, settings and the daily rows of the window (the only part that grows, with days, not lessons)
      expect(rows(r).read).toBeLessThanOrEqual(300 + 1 + 1 + activeDays + 7);
      expect(rows(r).written).toBe(0);
    }
  }, 60_000);
});

describe("XP while the state is rebuilt", () => {
  it("is the ledger's total from the first request, not the lessons folded so far", async () => {
    await resetDb();
    const clock: Clock = { ms: DAY0 + 30 * 300_000 + 3_600_000 };
    const cookie = await seedLessons(30);
    const ledger = (await env.DB.prepare("SELECT SUM(amount) AS xp FROM xp_events").first<{ xp: number }>())!.xp;
    // a page of 4 lessons a request: the rebuild takes 8 requests
    const app = makeApp(clock, { rebuild: { pageSize: 4, pagesPerRequest: 1 } });
    const seen: number[] = [];
    for (let i = 0; i < 10; i++) seen.push((await call(app, "GET", "/api/v1/me", { cookie })).body.xp.total);
    expect((await env.DB.prepare("SELECT rebuild_cursor FROM owner_state").first<{ rebuild_cursor: string | null }>())!.rebuild_cursor).toBeNull();
    expect(seen).toEqual(seen.map(() => ledger));
  });
});

describe("query plans of the hot queries", () => {
  const plan = async (sql: string, ...params: unknown[]): Promise<string[]> => {
    const r = await env.DB.prepare(`EXPLAIN QUERY PLAN ${sql}`).bind(...params).all<{ detail: string }>();
    return r.results.map((x) => x.detail);
  };
  const bad = (lines: string[]) => lines.filter((d) => /^SCAN (key_lessons|xp_events|owner_daily)\b/.test(d) || /TEMP B-TREE/.test(d));

  it("never scan key_lessons or xp_events and never sort by a temp b-tree", async () => {
    const queries: Array<[string, string, unknown[]]> = [
      ["latest finished lessons (statistics)", latestFinishedSql("'en'"), ["o", 300]],
      ["rebuild page", REBUILD_PAGE_SQL, ["o", "", "", 200, "en"]],
      ["rebuild finish (no active lesson, none after the cursor)", REBUILD_FINISH_SQL, ["o", "c", "2026-01-01T00:00:00.000Z", "x", "en"]],
      ["latest completed lesson (consistency check)", latestCompletedSql("'en'"), ["o"]],
      ["rebuild page after a cursor", REBUILD_PAGE_SQL, ["o", "2026-01-01T00:00:00.000Z", "x", 200, "en"]],
      ["daily rows of the window", dailyWindowSql("'en'"), ["o", "2026-01-01", 300]],
      ["state (all parts)", stateSql({ rings: true, pairs: true, report: true }, "'en'"), ["o"]],
      ["one lesson", "SELECT id FROM key_lessons WHERE id = ?1 AND owner_id = ?2", ["x", "o"]],
      ["the active lesson of an owner", "SELECT id FROM key_lessons WHERE owner_id = ?1 AND status = 'active'", ["o"]],
      ["xp of a lesson", "SELECT amount FROM xp_events WHERE lesson_id = ?1", ["x"]],
      ["xp of a language from the ledger (while a rebuild runs)", LEDGER_XP_SQL, ["o", "en"]],
    ];
    const seen: string[] = [];
    for (const [name, sql, params] of queries) {
      const lines = await plan(sql, ...params);
      seen.push(`${name}: ${lines.join(" | ")}`);
      expect(bad(lines), `${name}: ${lines.join(" | ")}`).toEqual([]);
    }
    // the two history queries walk the partial index by owner and time
    expect((await plan(latestFinishedSql("'en'"), "o", 300)).join(" ")).toMatch(/USING INDEX key_lessons_owner_finished/);
    expect((await plan(REBUILD_PAGE_SQL, "o", "a", "b", 200, "en")).join(" ")).toMatch(/USING INDEX key_lessons_owner_finished \(owner_id=\? AND /);
    console.log("EXPLAIN QUERY PLAN\n" + seen.join("\n"));
  });
});
