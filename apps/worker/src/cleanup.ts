import type { Env } from "./env.js";
import { eraseHistory } from "./ownerErase.js";
import { Store } from "./store.js";

/**
 * The daily clean-up (TG_008, D95; Cron Trigger in wrangler.jsonc, free): removes guests that did not practise for 30 days, and expired
 * rate-limit counters and library rows. Bounded on purpose: a run stops at about 20% of the D1 Free daily write quota (rows written, index entries
 * included) and before the 50 queries one invocation may make, and it is resumable (the next run selects the same kind of owners again), so it can
 * never starve the people who are practising. Only GUESTS that are not merged, have no pending merge and were idle are touched: accounts, merge
 * tombstones (owners.merged_into, kept for ever: tiny, and they stop an old cookie from being reused) and recent guests are never selected.
 */
export const CLEANUP = {
  /** a guest idle this long is removed (SPEC 10.2) */
  inactiveDays: 30,
  /** stop when this many rows were written: 20% of the 100,000 a day of D1 Free */
  writeBudget: 20_000,
  /** stop before this many D1 queries (a batch is one); D1 Free allows 50 per invocation */
  maxQueries: 40,
  /** guests selected per run, and guests handled together (one json parameter, a handful of queries per group) */
  ownersPerRun: 500,
  group: 50,
  /** rows per delete statement and batches per group */
  chunk: 200,
  rounds: 6,
  /** expired rate_limits / verification rows removed per statement, statements per table and run */
  sweepChunk: 200,
  sweepRounds: 2,
  /** the size the warnings are measured against (a test lowers it) */
  dbMaxBytes: 500_000_000,
};

/** warnings at 70% and 90% of the 500 MB of one D1 database (counted as 500,000,000 bytes, so they come a little early) */
export const SIZE_WARN = 0.7;
export const SIZE_ACT = 0.9;

export type CleanupTuning = typeof CLEANUP;

export interface CleanupReport {
  /** guests removed completely, and finished lessons removed with them */
  owners: number;
  lessons: number;
  rateLimits: number;
  verification: number;
  /** expired sign-in sessions */
  sessions: number;
  /** TypeWorld lag reports older than 30 days (D157) */
  perfReports: number;
  rowsWritten: number;
  rowsRead: number;
  queries: number;
  dbBytes: number | null;
  /** why the run ended: nothing left, the write budget, or the query cap */
  stop: "done" | "budget" | "queries";
  /** guests were left for the next run (the list was full, or the run stopped early) */
  more: boolean;
}

/** guests that are idle (or already marked: a half-erased guest is finished whatever its last_seen_at says), not merged and without a pending merge (a merge tombstone has merged_into; an account is kind 'user') */
const CANDIDATES_SQL = `SELECT id FROM owners WHERE kind = 'guest' AND merged_into IS NULL AND (last_seen_at < ?1 OR deleting_at IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM merges m WHERE m.guest_id = owners.id AND m.status <> 'done') LIMIT ?2`;
/** takes the guests (and only the ones still idle and free of a merge at this very moment); the ones it returns are marked for removal */
export const MARK_SQL = `UPDATE owners SET deleting_at = COALESCE(deleting_at, ?2) WHERE id IN (SELECT value FROM json_each(?1)) AND kind = 'guest' AND merged_into IS NULL AND (last_seen_at < ?3 OR deleting_at IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM merges m WHERE m.guest_id = owners.id AND m.status <> 'done') RETURNING id`;
/** a marked guest without lessons loses its derived rows and then its owner row; a guest that still has lessons is left for the next run */
const NO_LESSONS = "NOT EXISTS (SELECT 1 FROM key_lessons l WHERE l.owner_id = %)";
const gone = (table: string, col: string): string =>
  `DELETE FROM ${table} WHERE ${col} IN (SELECT value FROM json_each(?1)) AND EXISTS (SELECT 1 FROM owners o WHERE o.id = ${table}.${col} AND o.kind = 'guest' AND o.deleting_at IS NOT NULL AND o.merged_into IS NULL) AND ${NO_LESSONS.replace("%", `${table}.${col}`)}`;
const FINISH_SQL = [
  // D168: a queue run that read these guests' rows before this batch must not commit after it (its shares would be orphans)
  `UPDATE community_builds SET run = run + 1 WHERE started_at IS NOT NULL AND finished_at IS NULL AND EXISTS (SELECT 1 FROM community_queue q WHERE q.owner_id IN (SELECT value FROM json_each(?1)))`,
  gone("owner_state", "owner_id"),
  gone("owner_settings", "owner_id"),
  gone("owner_daily", "owner_id"),
  gone("world_wallet", "owner_id"),
  gone("community_queue", "owner_id"),
  gone("community_shares", "owner_id"),
  `DELETE FROM owners WHERE id IN (SELECT value FROM json_each(?1)) AND kind = 'guest' AND deleting_at IS NOT NULL AND merged_into IS NULL AND ${NO_LESSONS.replace("%", "owners.id")}
     AND NOT EXISTS (SELECT 1 FROM owner_state x WHERE x.owner_id = owners.id) AND NOT EXISTS (SELECT 1 FROM owner_settings x WHERE x.owner_id = owners.id) AND NOT EXISTS (SELECT 1 FROM owner_daily x WHERE x.owner_id = owners.id)
     AND NOT EXISTS (SELECT 1 FROM world_wallet x WHERE x.owner_id = owners.id) AND NOT EXISTS (SELECT 1 FROM typing_tests x WHERE x.owner_id = owners.id)`,
];

export async function runCleanup(env: Env, now: Date, tuning: CleanupTuning = CLEANUP): Promise<CleanupReport> {
  const s = new Store(env.DB, env);
  const report: CleanupReport = { owners: 0, lessons: 0, rateLimits: 0, verification: 0, sessions: 0, perfReports: 0, rowsWritten: 0, rowsRead: 0, queries: 0, dbBytes: null, stop: "done", more: false };
  const full = (): boolean => s.rowsWritten >= tuning.writeBudget || s.queries >= tuning.maxQueries;
  const stopFor = (): CleanupReport["stop"] => (s.rowsWritten >= tuning.writeBudget ? "budget" : "queries");
  try {
    // expired counters and library rows first: small, and they should never wait behind a long list of guests
    const sweeps: Array<[string, unknown, "rateLimits" | "verification" | "sessions" | "perfReports"]> = [
      ["DELETE FROM rate_limits WHERE key IN (SELECT key FROM rate_limits WHERE window_end < ?1 LIMIT ?2)", now.getTime(), "rateLimits"],
      ["DELETE FROM verification WHERE id IN (SELECT id FROM verification WHERE expiresAt < ?1 LIMIT ?2)", now.toISOString(), "verification"],
      ["DELETE FROM session WHERE id IN (SELECT id FROM session WHERE expiresAt < ?1 LIMIT ?2)", now.toISOString(), "sessions"],
      ["DELETE FROM world_perf_reports WHERE id IN (SELECT id FROM world_perf_reports WHERE created_at < ?1 LIMIT ?2)", new Date(now.getTime() - 30 * 86_400_000).toISOString(), "perfReports"],
    ];
    for (const [sql, cutoff, field] of sweeps) {
      for (let i = 0; i < tuning.sweepRounds && !full(); i++) {
        const [res] = await s.batch([s.prepare(sql, cutoff, tuning.sweepChunk)]);
        const removed = res!.meta.changes ?? 0;
        report[field] += removed;
        if (removed < tuning.sweepChunk) break;
      }
    }

    const cutoff = new Date(now.getTime() - tuning.inactiveDays * 86_400_000).toISOString();
    if (!full()) {
      const candidates = (await s.batch([s.prepare(CANDIDATES_SQL, cutoff, tuning.ownersPerRun)]))[0]!.results.map((r) => String(r.id));
      report.more = candidates.length >= tuning.ownersPerRun;
      for (let at = 0; at < candidates.length; at += tuning.group) {
        if (full()) {
          report.stop = stopFor();
          report.more = true;
          break;
        }
        const marked = (await s.batch([s.prepare(MARK_SQL, JSON.stringify(candidates.slice(at, at + tuning.group)), now.toISOString(), cutoff)]))[0]!.results.map((r) => String(r.id));
        if (marked.length === 0) continue;
        const erased = await eraseHistory(s, marked, tuning, () => !full());
        report.lessons += erased.lessons;
        // a group that used up its rounds (a very long history) keeps its marked guests for the next run; the ones already empty are finished below
        if (!erased.finished) report.more = true;
        const ids = JSON.stringify(marked);
        const res = await s.batch(FINISH_SQL.map((sql) => s.prepare(sql, ids)));
        report.owners += res[res.length - 1]!.meta.changes ?? 0;
      }
    }
  } catch (e) {
    // a failed statement rolls back with its batch and nothing is lost: the guests are selected again by the next run
    console.error(JSON.stringify({ cleanup: "failed", error: e instanceof Error ? e.message : String(e) }));
  }
  if (report.more && full()) report.stop = stopFor();
  report.rowsWritten = s.rowsWritten;
  report.rowsRead = s.rowsRead;
  report.queries = s.queries;
  report.dbBytes = s.dbBytes;
  // one line per run (Workers Logs are free); the warnings are the owner's cue to read docs/deployment.md
  console.log(JSON.stringify({ cleanup: report }));
  if (report.dbBytes !== null) {
    const share = report.dbBytes / tuning.dbMaxBytes;
    if (share >= SIZE_ACT) console.warn(JSON.stringify({ cleanup: "database over 90% of 500 MB: act now (docs/deployment.md)", dbBytes: report.dbBytes }));
    else if (share >= SIZE_WARN) console.warn(JSON.stringify({ cleanup: "database over 70% of 500 MB: plan the next step (docs/deployment.md)", dbBytes: report.dbBytes }));
  }
  return report;
}
