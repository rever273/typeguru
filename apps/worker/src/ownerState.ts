import type { TypingLanguage } from "@typeguru/contracts";
import { addDaily, dailyDelta, emptyState, foldInterrupted, foldLesson, interruptedDelta, lessonXpV1, type DailyRow, type OwnerState } from "@typeguru/core";
import { addDailyStatement, latestCompletedStatement, practiceBoardStatements, rebuildPageStatement, rebuildWriteStatements, recordOf, resetStateStatements, stateOfRow, stateStatement, upsertLeaderboardStatements, upsertGuestLevelStatement, type StateParts, type StateRow, type Store } from "./store.js";
import { figuresBefore, legacyOpenedLetters, openLettersOf } from "./packReport.js";

/**
 * The per-owner state is derived from the raw lessons and can always be rebuilt from them. A rebuild replays the finished lessons in
 * pages (keyset by ended_at, id) through the same reducer the Worker uses for every new lesson; the cursor in the state row makes it
 * resumable, and a rebuild that is cut short just continues on the next request. While it runs the practice keeps working from what
 * has been folded so far, and nothing but the rebuild writes the state or the daily rows.
 */

export interface RebuildOptions {
  /** lessons per page */
  pageSize: number;
  /** pages a single request may fold (the CPU of one request is limited) */
  pagesPerRequest: number;
}

export const defaultRebuild: RebuildOptions = { pageSize: 200, pagesPerRequest: 1 };

interface ResolvedState {
  state: OwnerState;
  /** the rebuild has not finished: `state` is the prefix folded so far */
  rebuilding: boolean;
  /** the row as stored when it was current and complete (the report of the latest lesson); null otherwise */
  row: StateRow | null;
  /** this call wrote the state (a rebuild step): rows the route read before are no longer in step with it */
  changed: boolean;
}

/**
 * The state of an owner from the row the route has read (undefined = none). A current, complete row is used as it is. A missing row, a
 * different state_version / rules_version or an unfinished rebuild makes this fold the next pages of lessons (and write them).
 * An owner that does not exist yet has an empty state and nothing is written for it.
 */
export async function resolveState(s: Store, owner: string, lang: TypingLanguage, row: Record<string, unknown> | undefined, parts: StateParts, nowIso: string, opts: RebuildOptions = defaultRebuild, latestCompleted?: string | null): Promise<ResolvedState> {
  const current = row ? stateOfRow(row, parts) : null;
  // a complete state must end at the owner's latest completed lesson; if it does not (an old Worker wrote lessons without it, a bug), it is not trusted
  const agrees = latestCompleted === undefined || (current?.state.lastLessonId ?? null) === latestCompleted;
  if (current && current.current && current.rebuildCursor === null && agrees) return { state: current.state, rebuilding: false, row: current, changed: false };
  let cursor: string;
  let state: OwnerState;
  if (current && current.current && current.rebuildCursor !== null) {
    // a rebuild in progress: continue it from the cursor with the whole stored state
    cursor = current.rebuildCursor!;
    state = parts.rings && parts.pairs ? current.state : stateOfRow((await s.batch([stateStatement(s, owner, lang, { rings: true, pairs: true })]))[0]!.results[0] ?? row!, { rings: true, pairs: true }).state;
  } else {
    // missing, or another format / rules version: start again from nothing (the old derived rows are not trusted)
    state = emptyState();
    const inherited = typeof row?.legacy_open === "string" ? [...row.legacy_open] : [];
    // the letters come first: a long history is folded over several requests, and no open key may be missing meanwhile
    state.openEver = [...new Set([...inherited, ...openLettersOf(row), ...await legacyOpenedLetters(row)])];
    state.before = figuresBefore(row);
    cursor = "";
    const written = await s.batch(resetStateStatements(s, owner, lang, state, nowIso, undefined, row ?? null));
    if ((written[0]!.meta?.changes ?? 0) === 0) {
      // The first request for a new owner has no previous state to rebuild.
      if (!row) return { state: emptyState(), rebuilding: false, row: null, changed: false };
      // A newer request already changed the state we read.
      const [head, newest] = await s.batch([stateStatement(s, owner, lang, parts), latestCompletedStatement(s, owner, lang)]);
      const fresh = head!.results[0];
      if (!fresh) return { state, rebuilding: false, row: null, changed: false };
      return resolveState(s, owner, lang, fresh, parts, nowIso, opts, newest!.results[0] ? String(newest!.results[0].id) : null);
    }
  }
  for (let page = 0; page < opts.pagesPerRequest; page++) {
    const rows = (await s.batch([rebuildPageStatement(s, owner, lang, cursor, opts.pageSize)]))[0]!.results;
    const days = new Map<string, DailyRow>();
    const bump = (d: DailyRow) => days.set(d.day, addDaily(days.get(d.day), d));
    for (const r of rows) {
      const rec = recordOf(r);
      const day = r.local_day == null ? rec.endedAt.slice(0, 10) : String(r.local_day);
      if (rec.status === "completed") {
        // the ledger is the truth for the XP paid; a lesson without a row (never happens) is worth what its rule says
        foldLesson(state, rec, day, r.xp == null ? lessonXpV1(rec.charsTyped - rec.errors) : Number(r.xp));
        bump(dailyDelta(rec, day));
      } else {
        foldInterrupted(state);
        bump(interruptedDelta(day));
      }
    }
    const last = rows[rows.length - 1];
    const next = last ? `${String(last.ended_at)}|${String(last.id)}` : cursor;
    const finished = rows.length < opts.pageSize;
    const carried = state.before !== undefined;
    if (finished) delete state.before;
    // the daily rows go first, guarded by the cursor the page started from, so a page folded twice by two requests counts once
    const statements = [...[...days.values()].map((d) => addDailyStatement(s, owner, lang, d, cursor)), ...rebuildWriteStatements(s, owner, lang, state, cursor, next, finished, nowIso)];
    // a finished rebuild of an ACCOUNT also writes its row of the Top boards (guarded: the state must be complete and at exactly this point)
    const seed = finished && state.lessonsDone > 0 ? await s.publicSeed(owner) : null;
    const boards = seed ? [...upsertLeaderboardStatements(s, owner, seed, lang, state, nowIso, state.seq), upsertGuestLevelStatement(s, owner, lang, state, nowIso), ...practiceBoardStatements(s, owner, lang, { markAll: true, flagged: state.top.flagged })] : [];
    statements.push(...boards);
    // an empty page changes nothing but the end of the rebuild (and takes the figures of before it out of the state)
    await s.batch(rows.length === 0 && !carried ? statements.slice(statements.length - 1 - boards.length) : statements);
    cursor = next;
    if (finished) {
      const [again] = await s.batch([stateStatement(s, owner, lang, { rings: parts.rings, pairs: parts.pairs, report: parts.report })]);
      const fresh = again!.results[0] ? stateOfRow(again!.results[0], parts) : null;
      // finished, unless a lesson ended meanwhile (the cursor stays and the next request continues)
      if (fresh && fresh.rebuildCursor === null) return { state: fresh.state, rebuilding: false, row: fresh, changed: true };
      return { state: fresh?.state ?? state, rebuilding: true, row: null, changed: true };
    }
  }
  return { state, rebuilding: true, row: null, changed: true };
}

/** reads the owner's state and resolves it (for routes that did not read it in their first batch) */
export async function loadState(s: Store, owner: string, lang: TypingLanguage, parts: StateParts, nowIso: string, opts?: RebuildOptions): Promise<ResolvedState> {
  const [r] = await s.batch([stateStatement(s, owner, lang, parts)]);
  return resolveState(s, owner, lang, r!.results[0], parts, nowIso, opts);
}
