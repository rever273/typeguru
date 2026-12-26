import { layoutRecord, TYPING_LANGUAGES, type TypingLanguage } from "@typeguru/contracts";
import { emptyState } from "@typeguru/core";
import { isDevEnv, type Env } from "./env.js";
import { hmacHex } from "./guest.js";
import { loadState, type RebuildOptions } from "./ownerState.js";
import { resetStateStatements, stateStatement, upsertTestBoardStatement, type Store } from "./store.js";
import { figuresBefore, legacyOpenedLetters, openLettersOf } from "./packReport.js";
import { worldMergeStatements } from "./world.js";

/**
 * Guest -> account merge (TG_005, migration 0005, D56-D66). The raw facts of the guest owner G (finished lessons and their XP rows) are MOVED to
 * the account owner U in pages; then U's state is rebuilt from all of U's raw facts in ended_at order (the existing resumable rebuild). Never
 * copied, never two states added together. The row in `merges` is the lock; every step is a guarded, idempotent batch, so a merge that is cut
 * short (a failure, a second callback, two parallel requests) is simply continued by the next request of U.
 */

export interface MergeTuning {
  /** lessons moved per page (one atomic batch) */
  pageSize: number;
  /** pages a single request may move (D1 Free: 50 queries per invocation) */
  pages: number;
  /** test hook: called after page n (1-based) was committed; throwing simulates a failure between pages */
  afterPage?: (page: number) => void | Promise<void>;
}

export const defaultMerge: MergeTuning = { pageSize: 200, pages: 4 };

/** a per-isolate random key for development and tests that run without a secret (never used in production) */
let devKey: string | null = null;

/**
 * The opaque tag the browser keeps next to an unsaved result: not the owner id, and not derivable from it without the server secret.
 * Without a secret only development and test get a tag (from a random per-isolate key); production gets null, so no queue key is ever guessable.
 */
export async function ownerTag(env: Env, ownerId: string): Promise<string | null> {
  let key = env.BETTER_AUTH_SECRET;
  if (!key) {
    if (!isDevEnv(env)) return null;
    devKey ??= Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
    key = devKey;
  }
  return (await hmacHex(key, `owner-tag|${ownerId}`)).slice(0, 24);
}

/**
 * Takes the lock for the merge of guest `guestId` into account `userId` (idempotent). True when the guest is bound to a merge (this one, an
 * earlier call of it, or another account's): its cookie is then of no further use. A guest without data, a guest that is not a guest, or an
 * account that does not exist / is being deleted creates no row. The active lesson of the guest is interrupted in the same batch.
 */
export async function beginMerge(s: Store, guestId: string, userId: string, nowIso: string): Promise<boolean> {
  if (guestId === userId) return false;
  const results = await s.batch([
    s.prepare(
      `INSERT INTO merges(guest_id, user_id, status, cursor, created_at)
       SELECT ?1, ?2, 'moving', '', ?3
       WHERE EXISTS (SELECT 1 FROM owners g WHERE g.id = ?1 AND g.kind = 'guest' AND g.merged_into IS NULL AND g.deleting_at IS NULL)
         AND EXISTS (SELECT 1 FROM owners u WHERE u.id = ?2 AND u.kind = 'user' AND u.deleting_at IS NULL)
         AND (EXISTS (SELECT 1 FROM key_lessons WHERE owner_id = ?1) OR EXISTS (SELECT 1 FROM owner_settings WHERE owner_id = ?1) OR EXISTS (SELECT 1 FROM typing_tests WHERE owner_id = ?1 AND status = 'completed'))
       ON CONFLICT(guest_id) DO NOTHING`,
      guestId,
      userId,
      nowIso,
    ),
    s.prepare("UPDATE owners SET merged_into = ?2 WHERE id = ?1 AND merged_into IS NULL AND EXISTS (SELECT 1 FROM merges WHERE guest_id = ?1 AND user_id = ?2)", guestId, userId),
    // the guest's active lesson ends through the normal interrupt path (nothing new can start for it: key_lessons_no_merged_insert)
    s.prepare(
      "UPDATE key_lessons SET status = 'interrupted', ended_at = ?3, local_day = substr(?3, 1, 10), text_json = '[]' WHERE owner_id = ?1 AND status = 'active' AND EXISTS (SELECT 1 FROM merges WHERE guest_id = ?1 AND user_id = ?2 AND status = 'moving')",
      guestId,
      userId,
      nowIso,
    ),
    s.prepare("SELECT user_id FROM merges WHERE guest_id = ?1", guestId),
    // D209: a stopped guest is stopped as the account from this moment (the merge may take several requests): the ban is copied now, the guest's own row goes with the merge
    s.prepare("INSERT OR IGNORE INTO world_blocked(owner_id, created_at) SELECT ?2, created_at FROM world_blocked WHERE owner_id = ?1 AND NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id = ?2 AND role = 'admin') AND EXISTS (SELECT 1 FROM merges WHERE guest_id = ?1 AND user_id = ?2)", guestId, userId),
  ]);
  return results[3]!.results.length > 0;
}

/** one page: the XP rows first, then the lessons they belong to, both chosen by the same subquery (so they always match) */
const MOVE_XP_SQL = "UPDATE xp_events SET owner_id = ?2 WHERE owner_id = ?1 AND lesson_id IN (SELECT id FROM key_lessons WHERE owner_id = ?1 AND status <> 'active' ORDER BY lang DESC, ended_at, id LIMIT ?3)";
const MOVE_LESSONS_SQL = "UPDATE key_lessons SET owner_id = ?2 WHERE id IN (SELECT id FROM key_lessons WHERE owner_id = ?1 AND status <> 'active' ORDER BY lang DESC, ended_at, id LIMIT ?3)";
const MOVE_COUNT_SQL = "UPDATE merges SET cursor = CAST(COALESCE(NULLIF(cursor, ''), 0) + changes() AS TEXT) WHERE guest_id = ?1 AND status = 'moving'";

/** true while the merge of guest ?G is 'moving' and the guest has no finished lesson left to move */
const STILL_MOVING = "EXISTS (SELECT 1 FROM merges WHERE guest_id = ?G AND status = 'moving' AND NOT EXISTS (SELECT 1 FROM key_lessons WHERE owner_id = ?G AND status <> 'active'))";

interface MergeProgress {
  /** a merge of this account is not finished: its statistics are still being put together */
  busy: boolean;
}

/**
 * Advances every unfinished merge of the account within this request's budget: moves pages, then starts and continues the rebuild of the
 * account's state, then finishes in one batch. Safe to call at any time from any number of requests: each step is guarded by the merge row.
 */
export async function advanceMerges(s: Store, userId: string, nowIso: string, tuning: MergeTuning, rebuild: RebuildOptions): Promise<MergeProgress> {
  const open = (await s.batch([s.prepare("SELECT m.guest_id AS guest_id, m.status AS status, o.deleting_at AS deleting_at FROM merges m LEFT JOIN owners o ON o.id = m.user_id WHERE m.user_id = ?1 AND m.status <> 'done' ORDER BY m.created_at, m.guest_id LIMIT 5", userId)]))[0]!.results;
  let busy = false;
  let pages = tuning.pages;
  for (const row of open) {
    // an account that is being deleted takes no more rows (the deletion cancels its merge)
    if (row.deleting_at != null) continue;
    const guestId = String(row.guest_id);
    let status = String(row.status);
    if (status === "moving") {
      let finishedMoving = false;
      while (pages > 0) {
        const page = tuning.pages - pages + 1;
        pages--;
        const res = await s.batch([s.prepare(MOVE_XP_SQL, guestId, userId, tuning.pageSize), s.prepare(MOVE_LESSONS_SQL, guestId, userId, tuning.pageSize), s.prepare(MOVE_COUNT_SQL, guestId)]);
        const moved = res[1]!.meta.changes ?? 0;
        await tuning.afterPage?.(page);
        if (moved < tuning.pageSize) {
          finishedMoving = true;
          break;
        }
      }
      if (!finishedMoving) {
        busy = true;
        continue;
      }
      // everything is the account's: its settings (the guest's only when it has none), and a state rebuild from the cursor at the start
      // every statement is guarded by the merge still being 'moving' with nothing left to move, and the status flips last: a stale or parallel
      // request that arrives after the transition (or after 'done') changes nothing, so it can never reset a finished account state (D59)
      const guard = { sql: STILL_MOVING, param: guestId };
      const [typed, ...reports] = await s.batch([
        s.prepare("SELECT value AS lang FROM json_each(?2) WHERE EXISTS (SELECT 1 FROM key_lessons WHERE owner_id = ?1 AND lang = value AND status <> 'active')", userId, JSON.stringify(TYPING_LANGUAGES)),
        ...TYPING_LANGUAGES.flatMap((lang) => [userId, guestId].map((owner) => stateStatement(s, owner, lang, { rings: false, pairs: false, report: true }))),
      ]);
      const withLessons = new Set(typed!.results.map((r) => r.lang));
      // only the languages one of the two has typed in: the others have nothing to put together
      const pairs = TYPING_LANGUAGES.map((lang, index) => ({ lang, rows: [reports[index * 2]?.results[0], reports[index * 2 + 1]?.results[0]] })).filter(({ lang, rows }) => withLessons.has(lang) || rows.some(Boolean));
      const preserved = await Promise.all(pairs.map(async ({ lang, rows }) => {
        const recovered = await Promise.all(rows.map(legacyOpenedLetters));
        const open = [...new Set([...recovered.flat(), ...rows.flatMap(openLettersOf), ...rows.flatMap((row) => typeof row?.legacy_open === "string" ? [...row.legacy_open] : [])])];
        return { lang, open, before: figuresBefore(rows[0]) };
      }));
      await s.batch([
        s.prepare(`INSERT INTO owner_settings(owner_id, json, updated_at, recommendation_json) SELECT ?2, json, updated_at, json_remove(recommendation_json, '$.offer', '$.revision') FROM owner_settings WHERE owner_id = ?1 AND ${STILL_MOVING.replaceAll("?G", "?1")}
          ON CONFLICT(owner_id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at, revision = owner_settings.revision + 1
          WHERE owner_settings.json = '{}' AND excluded.json <> '{}'`, guestId, userId),
        s.prepare(`UPDATE owner_settings SET recommendation_json = json_set(json_remove(recommendation_json, '$.offer', '$.revision'), '$.freshAfter', json(?3)) WHERE owner_id = ?2 AND ${STILL_MOVING.replaceAll("?G", "?1")}`, guestId, userId, JSON.stringify(layoutRecord(() => nowIso))),
        ...preserved.flatMap(({ lang, open, before }) => {
          const state = emptyState();
          state.openEver = open;
          state.before = before;
          return [...resetStateStatements(s, userId, lang, state, nowIso, guard), ...(open.length ? [s.prepare(`UPDATE owner_state SET legacy_open = ?4 WHERE owner_id = ?2 AND lang = ?3 AND ${STILL_MOVING.replaceAll("?G", "?1")}`, guestId, userId, lang, open.join(""))] : [])];
        }),
        s.prepare("UPDATE merges SET status = 'rebuilding' WHERE guest_id = ?1 AND status = 'moving' AND NOT EXISTS (SELECT 1 FROM key_lessons WHERE owner_id = ?1 AND status <> 'active')", guestId),
      ]);
      status = "rebuilding";
    }
    if (status === "rebuilding") {
      if (pages <= 0) {
        busy = true;
        continue;
      }
      pages--;
      // one language after the other; the merge is done only when all of them are complete
      let rebuilding = false;
      const [unfinished] = await s.batch([s.prepare("SELECT lang FROM owner_state WHERE owner_id = ?1 AND rebuild_cursor IS NOT NULL", userId)]);
      for (const lang of unfinished!.results.map((r) => r.lang as TypingLanguage)) {
        rebuilding = (await loadState(s, userId, lang, { rings: true, pairs: true }, nowIso, rebuild)).rebuilding;
        // a long history takes this request's page budget; the next language waits for the next request (the CPU limit)
        if (rebuilding) break;
      }
      if (rebuilding) {
        busy = true;
        continue;
      }
      // the final batch: the merge is done only when the account's state is complete; the guest's derived rows go, its owner row stays as the tombstone
      const done = "EXISTS (SELECT 1 FROM merges WHERE guest_id = ?1 AND status = 'done')";
      const seed = await s.publicSeed(userId);
      await s.batch([
        s.prepare("UPDATE merges SET status = 'done', finished_at = ?3 WHERE guest_id = ?1 AND user_id = ?2 AND status = 'rebuilding' AND NOT EXISTS (SELECT 1 FROM owner_state WHERE owner_id = ?2 AND rebuild_cursor IS NOT NULL)", guestId, userId, nowIso),
        s.prepare(`DELETE FROM owner_state WHERE owner_id = ?1 AND ${done}`, guestId),
        s.prepare(`DELETE FROM owner_daily WHERE owner_id = ?1 AND ${done}`, guestId),
        s.prepare(`DELETE FROM owner_settings WHERE owner_id = ?1 AND ${done}`, guestId),
        // TypeWorld points (D126): the guest's wallet joins the account's, once (the guest row is gone after the first run)
        ...worldMergeStatements(s, guestId, userId, nowIso, done),
        // Test mode results (D134) follow the person; an unfinished test of the guest has no value
        s.prepare(`UPDATE typing_tests SET owner_id = ?2 WHERE owner_id = ?1 AND status = 'completed' AND ${done}`, guestId, userId),
        s.prepare(`DELETE FROM typing_tests WHERE owner_id = ?1 AND ${done}`, guestId),
        ...(seed ? [upsertTestBoardStatement(s, userId, seed)] : []),
        s.prepare(`UPDATE owners SET merged_at = ?2 WHERE id = ?1 AND merged_at IS NULL AND ${done}`, guestId, nowIso),
      ]);
    }
  }
  return { busy };
}
