import { KEY_FACTS_VERSION, PRACTICE_MIN_LESSONS, PRACTICE_ORDERS, TEST_FILTERS, TEST_KINDS, TEST_TOP_MIN_ACCURACY, TYPING_KEYS_RULES_VERSION, TYPING_LANGUAGES, TYPING_KEYS_STATE_RULES_VERSION, TypingSettingsSchema, type PracticeOrder, type TestFilter, type TestScore, type TypingLanguage, type TypingSettings } from "@typeguru/contracts";
import { deserializeState, emptyState, scalarsOf, serializeState, STATE_FORMAT_VERSION, type ActiveLesson, type DailyRow, type LessonRecord, type LetterFact, type OwnerState, type PairFact } from "@typeguru/core";
import type { Env } from "./env.js";
import { decodeKeys, decodeLetters, decodePairs, encodeKeys, encodeLetters, encodePairs } from "./factsCodec.js";
import { publicSeed } from "./seed.js";

/**
 * All SQL of the Worker. Every query is scoped by owner_id, which the caller got from the server session; no function here takes an
 * owner from a request body or URL. D1 is asynchronous: each route reads what it needs in ONE batch (a single round trip) and writes
 * its changes in ONE atomic batch. The rows read and written are counted from the D1 result metadata for the measurements (TG_007).
 * The hot routes never read the lesson history: they read the owner's state row (migrations/0002_owner_state.sql); only the statistics
 * read the latest lessons, and a rebuild of the state reads them in pages.
 */

export class Store {
  rowsRead = 0;
  rowsWritten = 0;
  queries = 0;
  /** milliseconds spent waiting for batches (summed: batches run side by side count each), for the Server-Timing header */
  dbMs = 0;
  /** the database size after the latest statement (D1 result metadata), null until a statement reported it */
  dbBytes: number | null = null;

  constructor(
    private readonly db: D1Database,
    private readonly env?: Pick<Env, "BETTER_AUTH_SECRET" | "APP_ENV">,
  ) {}

  /** the public avatar seed of an account (null without a secret in production) */
  publicSeed(userId: string): Promise<string | null> {
    return publicSeed(this.env, userId);
  }

  private count(results: ReadonlyArray<D1Result<unknown>>): void {
    for (const r of results) {
      this.rowsRead += r.meta?.rows_read ?? 0;
      this.rowsWritten += r.meta?.rows_written ?? 0;
      if (typeof r.meta?.size_after === "number") this.dbBytes = r.meta.size_after;
    }
  }

  prepare(sql: string, ...params: unknown[]): D1PreparedStatement {
    return this.db.prepare(sql).bind(...params);
  }

  /** runs the statements in one round trip (reads) or one atomic transaction (writes) */
  async batch(statements: D1PreparedStatement[]): Promise<Array<D1Result<Record<string, unknown>>>> {
    this.queries++;
    const started = Date.now();
    const results = (await this.db.batch(statements)) as Array<D1Result<Record<string, unknown>>>;
    this.dbMs += Date.now() - started;
    this.count(results);
    return results;
  }
}

// ---------- reading ----------

const LESSON_COLUMNS = "id, lang, status, started_at, ended_at, target_cpm, keys_json, active_ms, chars_typed, errors, best_char_streak, facts_json, practice_config, opened_json";

/** the number of latest finished lessons the statistics read */
const STATS_LESSONS = 300;

/** the statement that reads an owner's typing settings */
export const settingsStatement = (s: Store, owner: string): D1PreparedStatement => s.prepare("SELECT json, revision, recommendation_json FROM owner_settings WHERE owner_id = ?1", owner);

// ---------- which typing language a query is about ----------

/**
 * Every state, daily row and history query is of ONE language. Routes read in one batch, so when the language is known only to the database
 * it is picked inside the query; ?1 is always the owner.
 */
type LangRef = TypingLanguage | { pick: "settings" } | { pick: "lesson"; id: string } | { pick: "practised"; wanted: TypingLanguage | null };

/** the SQL expression of a language, and the parameter it needs (bound at position `at`) */
function langSql(ref: LangRef, at: number): { sql: string; params: unknown[] } {
  if (typeof ref === "string") return { sql: `?${at}`, params: [ref] };
  if (ref.pick === "settings") return { sql: "COALESCE((SELECT json_extract(json, '$.typingLanguage') FROM owner_settings WHERE owner_id = ?1), 'en')", params: [] };
  if (ref.pick === "lesson") return { sql: `(SELECT lang FROM key_lessons WHERE id = ?${at} AND owner_id = ?1)`, params: [ref.id] };
  // what was asked for, else the language the owner practises (English when both), else English
  return { sql: `COALESCE(?${at}, (SELECT lang FROM owner_state WHERE owner_id = ?1 AND lessons_done > 0 ORDER BY lang LIMIT 1), 'en')`, params: [ref.wanted] };
}

/** the languages the owner has finished lessons in (an abandoned one does not count) */
export const practisedStatement = (s: Store, owner: string): D1PreparedStatement => s.prepare("SELECT lang FROM owner_state WHERE owner_id = ?1 AND lessons_done > 0 ORDER BY lang", owner);

/**
 * The latest finished lessons (completed and interrupted) of an owner, newest first, with their letter facts but not the pair facts
 * (the pair totals are in the state). Walks key_lessons_owner_finished: no sort, no other owner's rows.
 */
export const latestFinishedSql = (lang: string): string => `SELECT ${LESSON_COLUMNS} FROM key_lessons WHERE owner_id = ?1 AND lang = ${lang} AND status <> 'active' ORDER BY ended_at DESC, id DESC LIMIT ?2`;
export const latestFinishedStatement = (s: Store, owner: string, ref: LangRef, limit = STATS_LESSONS): D1PreparedStatement => {
  const l = langSql(ref, 3);
  return s.prepare(latestFinishedSql(l.sql), owner, limit, ...l.params);
};

/**
 * The completed lessons the chart of a Top card draws (D246): the 7 days up to the person's latest one, or the latest `least` lessons when the
 * week has fewer; `most` at the most.
 */
export const cardLessonsStatement = (s: Store, owner: string, lang: TypingLanguage, least: number, most: number): D1PreparedStatement => {
  const mine = "FROM key_lessons WHERE owner_id = ?1 AND lang = ?2 AND status = 'completed'";
  return s.prepare(`SELECT ${LESSON_COLUMNS} ${mine} AND ended_at >= MIN(
      COALESCE((SELECT ended_at ${mine} ORDER BY ended_at DESC, id DESC LIMIT 1 OFFSET ?3), ''),
      COALESCE((SELECT strftime('%Y-%m-%dT%H:%M:%fZ', ended_at, '-7 days') ${mine} ORDER BY ended_at DESC, id DESC LIMIT 1), ''))
    ORDER BY ended_at DESC, id DESC LIMIT ?4`, owner, lang, least - 1, most);
};

/**
 * The daily aggregates of the statistics window; only when the owner has more finished lessons than the latest ones read (the subquery
 * is constant, so SQLite does not touch owner_daily at all otherwise).
 */
export const dailyWindowSql = (lang: string): string => `SELECT day, lessons, interrupted, active_ms, active_seconds, chars, errors, wpm_sum, acc_sum, acc_n, max_open, last_target_cpm, best_streak FROM owner_daily
  WHERE owner_id = ?1 AND lang = ${lang} AND day >= ?2 AND (SELECT lessons_done + interrupted FROM owner_state WHERE owner_id = ?1 AND lang = ${lang}) > ?3 ORDER BY day`;
export const dailyWindowStatement = (s: Store, owner: string, ref: LangRef, fromDay: string | null): D1PreparedStatement => {
  const l = langSql(ref, 4);
  return s.prepare(dailyWindowSql(l.sql), owner, fromDay ?? "", STATS_LESSONS, ...l.params);
};

/** one day's active time over all layouts: a primary-key read per layout */
export const dayActiveStatement = (s: Store, owner: string, day: string): D1PreparedStatement =>
  s.prepare(`SELECT COALESCE(SUM(active_ms), 0) AS ms FROM owner_daily WHERE owner_id = ?1 AND lang IN (${TYPING_LANGUAGES.map((_, i) => `?${i + 3}`).join(", ")}) AND day = ?2`, owner, day, ...TYPING_LANGUAGES);

export function dailyOf(row: Record<string, unknown>): DailyRow {
  return {
    day: String(row.day),
    lessons: Number(row.lessons),
    interrupted: Number(row.interrupted),
    activeMs: Number(row.active_ms),
    activeSeconds: Number(row.active_seconds),
    chars: Number(row.chars),
    errors: Number(row.errors),
    wpmSum: Number(row.wpm_sum),
    accSum: Number(row.acc_sum),
    accN: Number(row.acc_n),
    maxOpen: Number(row.max_open),
    lastTargetCpm: Number(row.last_target_cpm),
    bestStreak: row.best_streak == null ? null : Number(row.best_streak),
  };
}

/** (the issued text, text_json, is read only while the lesson is active: a finished lesson keeps '[]', D99) */
/** the statement that reads one lesson of an owner (any status); another owner's lesson is simply not found */
export const lessonStatement = (s: Store, owner: string, id: string): D1PreparedStatement =>
  s.prepare(`SELECT ${LESSON_COLUMNS}, text_json FROM key_lessons WHERE id = ?1 AND owner_id = ?2`, id, owner);

export function parseSettings(rows: ReadonlyArray<Record<string, unknown>>): TypingSettings {
  const row = rows[0];
  if (!row) return {};
  try {
    // reading ignores a field this version does not know (a rollback after a newer one saved it); writing stays strict
    const parsed = TypingSettingsSchema.strip().safeParse(JSON.parse(String(row.json)));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

const parseJson = <T>(text: unknown, fallback: T): T => {
  try {
    return JSON.parse(String(text)) as T;
  } catch {
    return fallback;
  }
};

/** letter and pair facts of facts_version 1 (arrays) and 2 (strings): factsCodec.ts */
const lettersOf = (text: unknown): LetterFact[] => (text == null ? [] : decodeLetters(parseJson<unknown>(text, null)));
const pairsOf = (text: unknown): PairFact[] => (text == null ? [] : decodePairs(parseJson<unknown>(text, null)));
const keysOf = (text: unknown): { open: string[]; focused: string | null } => decodeKeys(parseJson<unknown>(text, null));

export function recordOf(row: Record<string, unknown>): LessonRecord {
  const keys = keysOf(row.keys_json);
  return {
    id: String(row.id),
    status: row.status === "completed" ? "completed" : "interrupted",
    startedAt: String(row.started_at),
    endedAt: String(row.ended_at),
    targetCpm: Number(row.target_cpm),
    open: keys.open,
    focused: keys.focused,
    activeMs: Number(row.active_ms),
    charsTyped: Number(row.chars_typed),
    errors: Number(row.errors),
    bestCharStreak: row.best_char_streak == null ? null : Number(row.best_char_streak),
    letters: lettersOf(row.facts_json),
    pairs: pairsOf(row.pairs_json),
    ...(typeof row.practice_config === "string" ? { practiceConfig: row.practice_config } : {}),
    ...(row.opened_json != null ? { opened: parseJson<string[]>(row.opened_json, []) } : {}),
  };
}

export function activeOf(row: Record<string, unknown>): ActiveLesson {
  const keys = keysOf(row.keys_json);
  return {
    id: String(row.id),
    targetCpm: Number(row.target_cpm),
    open: keys.open,
    focused: keys.focused,
    tokens: parseJson<ActiveLesson["tokens"]>(row.text_json, []),
    startedAt: String(row.started_at),
    activeMs: Number(row.active_ms),
    charsTyped: Number(row.chars_typed),
    errors: Number(row.errors),
    ...(typeof row.practice_config === "string" ? { practiceConfig: row.practice_config } : {}),
  };
}

// ---------- the owner state ----------

/** which stored parts of the state a route needs */
export interface StateParts {
  rings: boolean;
  pairs: boolean;
  /** the stored report of the latest completed lesson (only a repeated `complete` wants it) */
  report?: boolean;
  /** Load the report only for a pre-training-history state that may need legacy open keys. */
  legacyReport?: boolean;
}

const STATE_HEAD = "lang, state_version, rules_version, rebuild_cursor, seq, last_lesson_id, last_ended_at, xp_total, lessons_done, interrupted, active_ms_total, chars_total, chars_correct_total, errors_total, best_wpm, best_accuracy, best_streak, state_json, legacy_open";

export const stateSql = (parts: StateParts, lang?: string): string => `SELECT ${STATE_HEAD}${parts.rings ? ", rings_json" : ""}${parts.pairs ? ", pairs_json" : ""}${parts.report ? ", last_report_lesson, last_report_json" : parts.legacyReport ? ", last_report_lesson, CASE WHEN json_type(state_json, '$.q') IS NULL THEN last_report_json END AS last_report_json" : ""} FROM owner_state WHERE owner_id = ?1${lang ? " AND lang = " + lang : ""}`;
export const ownerStatesStatement = (s: Store, owner: string, parts: StateParts): D1PreparedStatement => s.prepare(stateSql(parts), owner);
export const stateStatement = (s: Store, owner: string, ref: LangRef, parts: StateParts): D1PreparedStatement => {
  const l = langSql(ref, 2);
  return s.prepare(stateSql(parts, l.sql), owner, ...l.params);
};

/** the XP totals and the version heads only (what `me` needs): one row per language, the account's XP is their sum */
export const xpStatement = (s: Store, owner: string): D1PreparedStatement => s.prepare("SELECT lang, xp_total, state_version, rules_version, rebuild_cursor FROM owner_state WHERE owner_id = ?1", owner);
/** the XP the ledger paid for one language's lessons: what the state's total is once complete, so it is shown while a rebuild is under way */
export const LEDGER_XP_SQL = "SELECT COALESCE(SUM(x.amount), 0) AS xp FROM key_lessons l JOIN xp_events x ON x.lesson_id = l.id WHERE l.owner_id = ?1 AND l.lang = ?2 AND l.status = 'completed'";
export const ledgerXpStatement = (s: Store, owner: string, lang: TypingLanguage): D1PreparedStatement => s.prepare(LEDGER_XP_SQL, owner, lang);

export interface StateRow {
  /** the state is of the current format and rules */
  current: boolean;
  /** a rebuild from the raw lessons has not finished: the cursor is the last lesson folded in ('' = none yet) */
  rebuildCursor: string | null;
  state: OwnerState;
  reportLesson: string | null;
  reportJson: string | null;
}

/** the state from a row of stateStatement */
export function stateOfRow(row: Record<string, unknown>, parts: StateParts): StateRow {
  const same = Number(row.state_version) === STATE_FORMAT_VERSION && row.rules_version === TYPING_KEYS_STATE_RULES_VERSION;
  const rest = { rebuildCursor: row.rebuild_cursor == null ? null : String(row.rebuild_cursor), reportLesson: row.last_report_lesson == null ? null : String(row.last_report_lesson), reportJson: row.last_report_json == null ? null : String(row.last_report_json) };
  // another format is never read (its JSON may not parse); a row that does not parse is as good as another format: both are rebuilt
  if (!same) return { current: false, ...rest, state: emptyState() };
  try {
    return { current: true, ...rest, state: readState(row, parts) };
  } catch {
    return { current: false, ...rest, state: emptyState() };
  }
}

function readState(row: Record<string, unknown>, parts: StateParts): OwnerState {
  return deserializeState(
    {
      seq: Number(row.seq),
      lessonsDone: Number(row.lessons_done),
      interrupted: Number(row.interrupted),
      xpTotal: Number(row.xp_total),
      activeMsTotal: Number(row.active_ms_total),
      charsTotal: Number(row.chars_total),
      charsCorrectTotal: Number(row.chars_correct_total),
      errorsTotal: Number(row.errors_total),
      bestWpm: row.best_wpm == null ? null : Number(row.best_wpm),
      bestAccuracy: row.best_accuracy == null ? null : Number(row.best_accuracy),
      bestStreak: row.best_streak == null ? null : Number(row.best_streak),
      lastLessonId: row.last_lesson_id == null ? null : String(row.last_lesson_id),
      lastEndedAt: row.last_ended_at == null ? null : String(row.last_ended_at),
    },
    { core: String(row.state_json), rings: parts.rings ? String(row.rings_json) : null, pairs: parts.pairs ? String(row.pairs_json) : null },
  );
}

/** the columns written for a state (all of them: the parts are re-serialised whole) */
const stateValues = (state: OwnerState) => {
  const sc = scalarsOf(state);
  const parts = serializeState(state);
  return [sc.seq, sc.lastLessonId, sc.lastEndedAt, sc.xpTotal, sc.lessonsDone, sc.interrupted, sc.activeMsTotal, sc.charsTotal, sc.charsCorrectTotal, sc.errorsTotal, sc.bestWpm, sc.bestAccuracy, sc.bestStreak, parts.core, parts.rings, parts.pairs] as const;
};

/**
 * Starts (or restarts) the rebuild of an owner's state: an empty state with the cursor at the beginning, and no daily rows (they are
 * counted again while the lessons are folded). Does nothing for an owner that does not exist yet (no row to attach to).
 */
export function resetStateStatements(s: Store, owner: string, lang: TypingLanguage, empty: OwnerState, nowIso: string, guard?: { sql: string; param: string }, expected?: Record<string, unknown> | null): D1PreparedStatement[] {
  const v = stateValues(empty);
  // An ordinary rebuild keeps the report of the actual latest completion. A merge resets both layouts' reports.
  const report = (column: "last_report_lesson" | "last_report_json") => expected !== undefined
    ? `CASE WHEN owner_state.last_report_lesson = (${latestCompletedSql("?21")}) THEN owner_state.${column} END`
    : "NULL";
  const head = ["state_version", "rules_version", "seq", "rebuild_cursor", "last_lesson_id"];
  const headParams = expected === undefined ? [] : head.map((key) => expected?.[key] ?? null);
  const compareHead = expected === undefined ? "" : ` WHERE ${head.map((key, i) => `owner_state.${key} IS ?${22 + Number(Boolean(guard)) + i}`).join(" AND ")}`;
  return [
    s.prepare(
      `INSERT INTO owner_state(owner_id, state_version, rules_version, seq, last_lesson_id, last_ended_at, xp_total, lessons_done, interrupted, active_ms_total, chars_total, chars_correct_total, errors_total, best_wpm, best_accuracy, best_streak, state_json, rings_json, pairs_json, rebuild_cursor, last_report_lesson, last_report_json, updated_at, lang)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, '', NULL, NULL, ?20, ?21 WHERE EXISTS (SELECT 1 FROM owners WHERE id = ?1)${guard ? ` AND ${guard.sql.replaceAll("?G", "?22")}` : ""}
       ON CONFLICT(owner_id, lang) DO UPDATE SET state_version = excluded.state_version, rules_version = excluded.rules_version, seq = excluded.seq, last_lesson_id = excluded.last_lesson_id, last_ended_at = excluded.last_ended_at,
         xp_total = excluded.xp_total, lessons_done = excluded.lessons_done, interrupted = excluded.interrupted, active_ms_total = excluded.active_ms_total, chars_total = excluded.chars_total,
         chars_correct_total = excluded.chars_correct_total, errors_total = excluded.errors_total, best_wpm = excluded.best_wpm, best_accuracy = excluded.best_accuracy, best_streak = excluded.best_streak,
         state_json = excluded.state_json, rings_json = excluded.rings_json, pairs_json = excluded.pairs_json, rebuild_cursor = '', last_report_lesson = ${report("last_report_lesson")}, last_report_json = ${report("last_report_json")}, updated_at = excluded.updated_at${compareHead}`,
      owner,
      STATE_FORMAT_VERSION,
      TYPING_KEYS_STATE_RULES_VERSION,
      ...v,
      nowIso,
      lang,
      ...(guard ? [guard.param] : []),
      ...headParams,
    ),
    guard ? s.prepare(`DELETE FROM owner_daily WHERE owner_id = ?1 AND lang = ?3 AND ${guard.sql.replaceAll("?G", "?2")}`, owner, guard.param, lang) : s.prepare("DELETE FROM owner_daily WHERE owner_id = ?1 AND lang = ?2 AND changes() > 0", owner, lang),
  ];
}

/** an empty, complete state for a new owner (a no-op when the owner already has one) */
export function newStateStatement(s: Store, owner: string, lang: TypingLanguage, empty: OwnerState, nowIso: string): D1PreparedStatement {
  const v = stateValues(empty);
  return s.prepare(
    `INSERT OR IGNORE INTO owner_state(owner_id, state_version, rules_version, seq, last_lesson_id, last_ended_at, xp_total, lessons_done, interrupted, active_ms_total, chars_total, chars_correct_total, errors_total, best_wpm, best_accuracy, best_streak, state_json, rings_json, pairs_json, rebuild_cursor, updated_at, lang)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, NULL, ?20, ?21)`,
    owner,
    STATE_FORMAT_VERSION,
    TYPING_KEYS_STATE_RULES_VERSION,
    ...v,
    nowIso,
    lang,
  );
}

/** a page of finished lessons after the cursor, oldest first, with what the fold needs (pair facts, the learner's day, the XP paid) */
export const REBUILD_PAGE_SQL = `SELECT ${LESSON_COLUMNS}, pairs_json, local_day, (SELECT x.amount FROM xp_events x WHERE x.lesson_id = l.id) AS xp
  FROM key_lessons l WHERE l.owner_id = ?1 AND l.lang = ?5 AND l.status <> 'active' AND (l.ended_at, l.id) > (?2, ?3) ORDER BY l.ended_at, l.id LIMIT ?4`;
export const rebuildPageStatement = (s: Store, owner: string, lang: TypingLanguage, cursor: string, size: number): D1PreparedStatement => {
  const at = cursor.indexOf("|");
  return s.prepare(REBUILD_PAGE_SQL, owner, at < 0 ? "" : cursor.slice(0, at), at < 0 ? "" : cursor.slice(at + 1), size, lang);
};

/**
 * Adds a day's figures to owner_daily; `cursor` is the rebuild cursor the owner's state must have (NULL for a normal write): a rebuild
 * page that lost a race to an identical one, or a write that meets a rebuild, adds nothing.
 */
export function addDailyStatement(s: Store, owner: string, lang: TypingLanguage, d: DailyRow, cursor: string | null): D1PreparedStatement {
  return s.prepare(
    `INSERT INTO owner_daily(owner_id, day, lessons, interrupted, active_ms, active_seconds, chars, errors, wpm_sum, acc_sum, acc_n, max_open, last_target_cpm, best_streak, lang)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?16 WHERE EXISTS (SELECT 1 FROM owner_state WHERE owner_id = ?1 AND lang = ?16 AND rebuild_cursor IS ?15)
     ON CONFLICT(owner_id, lang, day) DO UPDATE SET lessons = lessons + excluded.lessons, interrupted = interrupted + excluded.interrupted, active_ms = active_ms + excluded.active_ms,
       active_seconds = active_seconds + excluded.active_seconds, chars = chars + excluded.chars, errors = errors + excluded.errors, wpm_sum = wpm_sum + excluded.wpm_sum,
       acc_sum = acc_sum + excluded.acc_sum, acc_n = acc_n + excluded.acc_n, max_open = MAX(max_open, excluded.max_open),
       last_target_cpm = CASE WHEN excluded.lessons > 0 THEN excluded.last_target_cpm ELSE last_target_cpm END,
       best_streak = CASE WHEN excluded.best_streak IS NULL THEN best_streak WHEN best_streak IS NULL THEN excluded.best_streak ELSE MAX(best_streak, excluded.best_streak) END`,
    owner,
    d.day,
    d.lessons,
    d.interrupted,
    d.activeMs,
    d.activeSeconds,
    d.chars,
    d.errors,
    d.wpmSum,
    d.accSum,
    d.accN,
    d.maxOpen,
    d.lastTargetCpm,
    d.bestStreak,
    cursor,
    lang,
  );
}

/** writes the state after a rebuild page (only if nobody moved the cursor meanwhile), and finishes the rebuild when no newer lesson exists */
export function rebuildWriteStatements(s: Store, owner: string, lang: TypingLanguage, state: OwnerState, from: string, to: string, last: boolean, nowIso: string): D1PreparedStatement[] {
  const v = stateValues(state);
  const out = [
    s.prepare(
      `UPDATE owner_state SET seq = ?2, last_lesson_id = ?3, last_ended_at = ?4, xp_total = ?5, lessons_done = ?6, interrupted = ?7, active_ms_total = ?8, chars_total = ?9, chars_correct_total = ?10, errors_total = ?11,
         best_wpm = ?12, best_accuracy = ?13, best_streak = ?14, state_json = ?15, rings_json = ?16, pairs_json = ?17, rebuild_cursor = ?18, updated_at = ?19 WHERE owner_id = ?1 AND lang = ?21 AND rebuild_cursor IS ?20`,
      owner,
      ...v,
      to,
      nowIso,
      from,
      lang,
    ),
  ];
  if (last) {
    const at = to.indexOf("|");
    out.push(
      s.prepare(
        REBUILD_FINISH_SQL,
        owner,
        to,
        at < 0 ? "" : to.slice(0, at),
        at < 0 ? "" : to.slice(at + 1),
        lang,
      ),
    );
  }
  return out;
}

/** the rebuild may only finish when no lesson of the owner is active (an active one may complete without being folded) and none ended after the cursor */
export const REBUILD_FINISH_SQL = "UPDATE owner_state SET rebuild_cursor = NULL WHERE owner_id = ?1 AND lang = ?5 AND rebuild_cursor IS ?2 AND NOT EXISTS (SELECT 1 FROM key_lessons WHERE owner_id = ?1 AND lang = ?5 AND (status = 'active' OR (status <> 'active' AND (ended_at, id) > (?3, ?4))))";

/** the id of the owner's latest completed lesson: what the state's last_lesson_id must be */
export const latestCompletedSql = (lang: string): string => `SELECT id FROM key_lessons WHERE owner_id = ?1 AND lang = ${lang} AND status <> 'active' AND status = 'completed' ORDER BY ended_at DESC, id DESC LIMIT 1`;
export const latestCompletedStatement = (s: Store, owner: string, ref: LangRef): D1PreparedStatement => {
  const l = langSql(ref, 2);
  return s.prepare(latestCompletedSql(l.sql), owner, ...l.params);
};

/** during a rebuild a completed lesson is not folded, but its report is kept (a retry gets it); refused by a trigger if the rebuild has finished */
export const rebuildingReportStatement = (s: Store, owner: string, lang: TypingLanguage, lessonId: string, reportJson: string): D1PreparedStatement =>
  s.prepare("UPDATE owner_state SET last_report_lesson = ?2, last_report_json = ?3 WHERE owner_id = ?1 AND lang = ?4", owner, lessonId, reportJson, lang);

/** after a completed lesson: the new state and its report, guarded by the seq the writer read and by "no rebuild running" */
export function saveStateStatement(s: Store, owner: string, lang: TypingLanguage, state: OwnerState, reportJson: string, nowIso: string): D1PreparedStatement {
  const v = stateValues(state);
  return s.prepare(
    // `interrupted` is not written: a trigger counts interruptions in the same database, relative to what is stored
    `UPDATE owner_state SET seq = ?2, last_lesson_id = ?3, last_ended_at = ?4, xp_total = ?5, lessons_done = ?6, active_ms_total = ?7, chars_total = ?8, chars_correct_total = ?9, errors_total = ?10,
       best_wpm = ?11, best_accuracy = ?12, best_streak = ?13, state_json = ?14, rings_json = ?15, pairs_json = ?16, last_report_lesson = ?3, last_report_json = ?17, updated_at = ?18
     WHERE owner_id = ?1 AND lang = ?19 AND rebuild_cursor IS NULL`,
    owner,
    v[0],
    v[1],
    v[2],
    v[3],
    v[4],
    v[6],
    v[7],
    v[8],
    v[9],
    v[10],
    v[11],
    v[12],
    v[13],
    v[14],
    v[15],
    reportJson,
    nowIso,
    lang,
  );
}

// ---------- writing ----------

/** the owner row is created on the first write only; later writes just move last_seen_at */
export const ensureOwnerStatement = (s: Store, owner: string, nowIso: string, kind: "guest" | "user" = "guest"): D1PreparedStatement =>
  // an account owner is inserted only while its auth user exists: a write that raced a finished account deletion cannot bring the owner back
  s.prepare(
    `INSERT INTO owners(id, kind, created_at, last_seen_at) SELECT ?1, ?3, ?2, ?2 WHERE ?3 = 'guest' OR EXISTS (SELECT 1 FROM "user" WHERE id = ?1)
     ON CONFLICT(id) DO UPDATE SET last_seen_at = excluded.last_seen_at WHERE owners.deleting_at IS NULL`,
    owner,
    nowIso,
    kind,
  );

/**
 * Marks a sign-in reminder (bit 1 = the 5th completed lesson, bit 2 = the 10th) as shown to a GUEST; changes = 1 only the first time, so the
 * answer carries the reminder once. An account never matches (kind = 'user').
 */
export const reminderStatement = (s: Store, owner: string, bit: 1 | 2): D1PreparedStatement =>
  s.prepare("UPDATE owners SET reminders_shown = reminders_shown | ?2 WHERE id = ?1 AND kind = 'guest' AND reminders_shown & ?2 = 0", owner, bit);

export const saveSettingsStatement = (s: Store, owner: string, settings: TypingSettings, nowIso: string): D1PreparedStatement =>
  s.prepare(`INSERT INTO owner_settings(owner_id, json, updated_at) VALUES (?1, ?2, ?3)
    ON CONFLICT(owner_id) DO UPDATE SET json = json_patch(owner_settings.json, excluded.json), updated_at = excluded.updated_at, revision = owner_settings.revision + 1`, owner, JSON.stringify(settings), nowIso);

/** an unfinished lesson is left as interrupted: its counters stay, its keys are never counted (a trigger counts it in the state and the day) */
export const interruptActiveStatement = (s: Store, owner: string, nowIso: string): D1PreparedStatement =>
  s.prepare("UPDATE key_lessons SET status = 'interrupted', ended_at = ?2, local_day = substr(?2, 1, 10), text_json = '[]' WHERE owner_id = ?1 AND status = 'active'", owner, nowIso);

export const insertLessonStatement = (s: Store, owner: string, lesson: { id: string; lang: TypingLanguage; targetCpm: number; open: string[]; focused: string | null; tokens: unknown[]; startedAt: string; practiceConfig?: string }): D1PreparedStatement =>
  s.prepare(
    "INSERT INTO key_lessons(id, owner_id, status, rules_version, target_cpm, keys_json, text_json, started_at, facts_version, lang, practice_config) VALUES (?1, ?2, 'active', ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
    lesson.id,
    owner,
    TYPING_KEYS_RULES_VERSION,
    lesson.targetCpm,
    encodeKeys(lesson.open, lesson.focused),
    JSON.stringify(lesson.tokens),
    lesson.startedAt,
    KEY_FACTS_VERSION,
    lesson.lang,
    lesson.practiceConfig ?? null,
  );

export const abortLessonStatement = (s: Store, owner: string, id: string, endedAt: string, c: { activeMs: number; charsTyped: number; errors: number }): D1PreparedStatement =>
  s.prepare("UPDATE key_lessons SET status = 'interrupted', ended_at = ?3, local_day = substr(?3, 1, 10), text_json = '[]', active_ms = ?4, chars_typed = ?5, errors = ?6 WHERE id = ?1 AND owner_id = ?2 AND status = 'active'", id, owner, endedAt, c.activeMs, c.charsTyped, c.errors);

export const completeLessonStatement = (s: Store, owner: string, r: LessonRecord, localDay: string): D1PreparedStatement =>
  s.prepare(
    "UPDATE key_lessons SET status = 'completed', ended_at = ?3, active_ms = ?4, chars_typed = ?5, errors = ?6, best_char_streak = ?7, facts_version = ?8, facts_json = ?9, pairs_json = ?10, local_day = ?11, text_json = '[]', opened_json = ?12 WHERE id = ?1 AND owner_id = ?2 AND status = 'active'",
    r.id,
    owner,
    r.endedAt,
    r.activeMs,
    r.charsTyped,
    r.errors,
    r.bestCharStreak,
    KEY_FACTS_VERSION,
    encodeLetters(r.letters),
    encodePairs(r.pairs),
    localDay,
    r.opened?.length ? JSON.stringify(r.opened) : null,
  );

/** one row per lesson (UNIQUE lesson_id): a second insert fails and rolls the whole batch back, so XP is never paid twice */
export const insertXpStatement = (s: Store, owner: string, id: string, lessonId: string, amount: number, nowIso: string, ruleVersion: string): D1PreparedStatement =>
  s.prepare("INSERT INTO xp_events(id, owner_id, lesson_id, amount, rule_version, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)", id, owner, lessonId, amount, ruleVersion, nowIso);

// ---------- the Top boards (TG_006) ----------

/**
 * The XP and the marks of the account are sums over its languages: they are not written while a language that has completed lessons is
 * still being rebuilt (its sum is partial). The rebuild that finishes last writes them.
 */
const NO_PARTIAL_STATE = `NOT EXISTS (SELECT 1 FROM owner_state p WHERE p.owner_id = ?1 AND p.rebuild_cursor IS NOT NULL
  AND EXISTS (SELECT 1 FROM key_lessons k WHERE k.owner_id = ?1 AND k.lang = p.lang AND k.status = 'completed'))`;

/**
 * Writes the account's rows of the boards from the owner state of one language (a projection: nothing here is an extra source of truth): the
 * Speed / Accuracy row of that language, then the Level row, whose XP, languages and hidden mark are read from what is stored for ALL
 * languages (so the order of the two statements matters). Only an ACCOUNT that is not being deleted gets rows. `seq` (a rebuild)
 * additionally requires the stored state to be complete and at exactly that point, so a rebuild that lost a race writes nothing; a normal
 * write goes in the same atomic batch as the state itself.
 */
export function upsertLeaderboardStatements(s: Store, userId: string, seed: string, lang: TypingLanguage, state: OwnerState, nowIso: string, seq?: number): D1PreparedStatement[] {
  const t = state.top;
  const guard = (langAt: number, seqAt: number): string =>
    `EXISTS (SELECT 1 FROM owners o WHERE o.id = ?1 AND o.kind = 'user' AND o.deleting_at IS NULL)${seq === undefined ? "" : ` AND EXISTS (SELECT 1 FROM owner_state WHERE owner_id = ?1 AND lang = ?${langAt} AND rebuild_cursor IS NULL AND seq = ?${seqAt})`}`;
  return [
    s.prepare(
      `INSERT INTO leaderboard_lang(user_id, lang, seed, speed_wpm, speed_acc, speed_open, speed_at, acc_acc, acc_wpm, acc_open, acc_at, hidden, updated_at, own_hidden)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?12 WHERE ${guard(2, 14)}
       ON CONFLICT(user_id, lang) DO UPDATE SET seed = excluded.seed, speed_wpm = excluded.speed_wpm, speed_acc = excluded.speed_acc, speed_open = excluded.speed_open, speed_at = excluded.speed_at,
         acc_acc = excluded.acc_acc, acc_wpm = excluded.acc_wpm, acc_open = excluded.acc_open, acc_at = excluded.acc_at, hidden = excluded.hidden, own_hidden = excluded.own_hidden, updated_at = excluded.updated_at`,
      userId,
      lang,
      seed,
      t.speed?.wpm ?? null,
      t.speed?.acc ?? null,
      t.speed?.open ?? null,
      t.speed?.at ?? null,
      t.accuracy?.acc ?? null,
      t.accuracy?.wpm ?? null,
      t.accuracy?.open ?? null,
      t.accuracy?.at ?? null,
      t.flagged ? 1 : 0,
      nowIso,
      ...(seq === undefined ? [] : [seq]),
    ),
    s.prepare(
      `INSERT INTO leaderboard(user_id, seed, xp_total, xp_reached_at, hidden, updated_at, langs, speed_wpm, speed_acc, speed_open)
       SELECT ?1, ?2, COALESCE((SELECT SUM(xp_total) FROM owner_state WHERE owner_id = ?1), 0), ?3,
         COALESCE((SELECT MAX(own_hidden) FROM leaderboard_lang WHERE user_id = ?1), 0), ?4,
         COALESCE((SELECT group_concat(lang) FROM (SELECT lang FROM owner_state WHERE owner_id = ?1 AND lessons_done > 0 ORDER BY lang)), ?5),
         CASE WHEN SUM(active_ms_total) > 0 THEN 12000.0 * SUM(chars_correct_total) / SUM(active_ms_total) END,
         CASE WHEN SUM(chars_total) > 0 THEN 100.0 * SUM(chars_correct_total) / SUM(chars_total) END, NULL
       FROM owner_state WHERE owner_id = ?1
       AND ${guard(5, 6)} AND ${NO_PARTIAL_STATE}
       HAVING COUNT(*) > 0
       ON CONFLICT(user_id) DO UPDATE SET seed = excluded.seed, xp_total = excluded.xp_total,
         xp_reached_at = CASE WHEN leaderboard.xp_reached_at IS NULL OR excluded.xp_reached_at > leaderboard.xp_reached_at THEN excluded.xp_reached_at ELSE leaderboard.xp_reached_at END,
         hidden = excluded.hidden, updated_at = excluded.updated_at, langs = excluded.langs, speed_wpm = excluded.speed_wpm, speed_acc = excluded.speed_acc, speed_open = excluded.speed_open`,
      userId,
      seed,
      t.xpReachedAt,
      nowIso,
      lang,
      ...(seq === undefined ? [] : [seq]),
    ),
    // the XP total and the anomaly mark are the account's: every language's row carries them
    s.prepare(`UPDATE leaderboard_lang SET xp_total = b.xp_total, hidden = b.hidden FROM leaderboard b WHERE b.user_id = ?1 AND leaderboard_lang.user_id = ?1 AND ${NO_PARTIAL_STATE} AND (leaderboard_lang.xp_total <> b.xp_total OR leaderboard_lang.hidden <> b.hidden)`, userId),
  ];
}

/**
 * The Practice board rows of an owner (D246): the totals of one layout and of all layouts, read from the stored states. Goes AFTER the Level row
 * in the same batch: seed and hidden mark are its, and without one (an owner being deleted, a guest merged) nothing is written. A state still
 * being rebuilt is left out; the rebuild that finishes writes it. `markAll`: the hidden mark of the person may have changed (a lesson can only set
 * it, a rebuild can also lift it), so the rows of the other layouts take it too; an ordinary lesson does not pay for that. It also writes every
 * complete layout: after a merge the first ones finish before the account has its Level row. `flagged`: the lesson has set the mark of its layout:
 * the person is hidden at once, even while another layout is being rebuilt and the Level row has to wait.
 */
export function practiceBoardStatements(s: Store, owner: string, lang: TypingLanguage, { markAll, flagged }: { markAll: boolean; flagged: boolean }): D1PreparedStatement[] {
  const columns = (sum: (column: string) => string) => `${sum("lessons_done")}, ${sum("active_ms_total")},
      CASE WHEN ${sum("active_ms_total")} > 0 THEN 12000.0 * ${sum("chars_correct_total")} / ${sum("active_ms_total")} END,
      CASE WHEN ${sum("chars_total")} > 0 THEN 100.0 * ${sum("chars_correct_total")} / ${sum("chars_total")} END`;
  return [
    ...(flagged ? [s.prepare("UPDATE leaderboard SET hidden = 1 WHERE user_id = ?1 AND hidden = 0", owner)] : []),
    s.prepare(`INSERT INTO leaderboard_practice(user_id, lang, seed, xp, at, lessons, active_ms, wpm, acc, hidden)
      SELECT l.user_id, s.lang, l.seed, s.xp_total, COALESCE(json_extract(s.state_json, '$.l.xpReachedAt'), ''), ${columns((c) => `s.${c}`)}, MAX(l.hidden, COALESCE(json_extract(s.state_json, '$.l.flagged'), 0))
      FROM owner_state s JOIN leaderboard l ON l.user_id = s.owner_id WHERE s.owner_id = ?1 AND (s.lang = ?2${markAll ? " OR TRUE" : ""}) AND s.lessons_done > 0 AND s.rebuild_cursor IS NULL
      UNION ALL
      SELECT l.user_id, '', l.seed, SUM(s.xp_total), COALESCE(l.xp_reached_at, ''), ${columns((c) => `SUM(s.${c})`)}, l.hidden
      FROM owner_state s JOIN leaderboard l ON l.user_id = s.owner_id WHERE s.owner_id = ?1 AND s.lessons_done > 0 AND ${NO_PARTIAL_STATE} GROUP BY l.user_id
      ON CONFLICT(user_id, lang) DO UPDATE SET seed = excluded.seed, xp = excluded.xp, at = excluded.at, lessons = excluded.lessons,
        active_ms = excluded.active_ms, wpm = excluded.wpm, acc = excluded.acc, hidden = excluded.hidden`, owner, lang),
    ...(markAll || flagged ? [s.prepare("UPDATE leaderboard_practice SET hidden = l.hidden FROM leaderboard l WHERE l.user_id = ?1 AND leaderboard_practice.user_id = ?1 AND leaderboard_practice.hidden <> l.hidden", owner)] : []),
  ];
}

/** A guest has a random public seed and only a Level projection. */
export function upsertGuestLevelStatement(s: Store, owner: string, lang: TypingLanguage, state: OwnerState, nowIso: string): D1PreparedStatement {
  return s.prepare(`INSERT INTO leaderboard(user_id, seed, xp_total, xp_reached_at, hidden, updated_at, langs, speed_wpm, speed_acc, speed_open)
    SELECT ?1, 'g' || lower(hex(randomblob(12))), COALESCE(SUM(xp_total), 0), MAX(json_extract(state_json, '$.l.xpReachedAt')),
      COALESCE(MAX(json_extract(state_json, '$.l.flagged')), 0), ?4, group_concat(lang),
      CASE WHEN SUM(active_ms_total) > 0 THEN 12000.0 * SUM(chars_correct_total) / SUM(active_ms_total) END,
      CASE WHEN SUM(chars_total) > 0 THEN 100.0 * SUM(chars_correct_total) / SUM(chars_total) END, NULL
    FROM owner_state WHERE owner_id = ?1 AND lessons_done > 0
      AND EXISTS (SELECT 1 FROM owners WHERE id = ?1 AND kind = 'guest' AND merged_into IS NULL AND deleting_at IS NULL)
      AND EXISTS (SELECT 1 FROM owner_state WHERE owner_id = ?1 AND lang = ?2 AND rebuild_cursor IS NULL AND seq = ?3)
      AND ${NO_PARTIAL_STATE}
    HAVING COUNT(*) > 0
    ON CONFLICT(user_id) DO UPDATE SET xp_total = excluded.xp_total, xp_reached_at = excluded.xp_reached_at,
      hidden = excluded.hidden, updated_at = excluded.updated_at, langs = excluded.langs,
      speed_wpm = excluded.speed_wpm, speed_acc = excluded.speed_acc, speed_open = NULL`, owner, lang, state.seq, nowIso);
}

// ---------- Top (D246) ----------

/** what a row shows of its person, joined to `r` (user_id): no id or e-mail is selected. Seed accounts use reserved internal ids. */
const PERSON_COLUMNS = `u.name AS name, u.image IS NOT NULL AS has_avatar, p.country AS country, p.show_country AS show_country,
  COALESCE(u.id GLOB 'typeguru-temp-*', 0) AS is_demo, substr(r.seed, 1, 1) = 'g' AS is_guest`;
const PERSON_JOIN = `LEFT JOIN "user" u ON u.id = r.user_id LEFT JOIN user_profile p ON p.user_id = r.user_id`;
const PERSON_KNOWN = `(u.id IS NOT NULL OR substr(r.seed, 1, 1) = 'g')`;
/** guests have a seed that begins with g */
const NO_GUESTS = " AND substr(seed, 1, 1) <> 'g'";

/**
 * The orders of the Practice board: the condition and the order of the partial index each one walks, and who is ahead of given figures
 * (`>=` on the first column keeps the count inside the index range). `lang` is '' for all layouts together.
 */
const PRACTICE: Record<PracticeOrder, { where: string; order: string; ahead: string }> = {
  xp: { where: "", order: "xp DESC, at ASC, seed ASC", ahead: "xp >= ?2 AND (xp > ?2 OR at < ?3 OR (at = ?3 AND seed < ?4))" },
  time: { where: "", order: "active_ms DESC, seed ASC", ahead: "active_ms >= ?2 AND (active_ms > ?2 OR seed < ?3)" },
  speed: { where: ` AND lessons >= ${PRACTICE_MIN_LESSONS}`, order: "wpm DESC, acc DESC, seed ASC", ahead: "wpm >= ?2 AND (wpm > ?2 OR acc > ?3 OR (acc = ?3 AND seed < ?4))" },
  accuracy: { where: ` AND lessons >= ${PRACTICE_MIN_LESSONS}`, order: "acc DESC, wpm DESC, seed ASC", ahead: "acc >= ?2 AND (acc > ?2 OR wpm > ?3 OR (wpm = ?3 AND seed < ?4))" },
};
const PRACTICE_SHOWN = "lang = ?1 AND hidden = 0 AND xp > 0";
/** the index is named: `xp > 0` would draw the planner to the XP one for every order */
const practiceBy = (order: PracticeOrder): string => `leaderboard_practice INDEXED BY leaderboard_practice_${order}`;
const PRACTICE_COLUMNS = "r.seed, r.xp, r.at, r.lessons, r.active_ms, r.wpm, r.acc, l.xp_total, l.langs";

/** everybody among the first `limit` of any order, once: four index walks, then the names of those people */
export const practiceSql = (hideGuests: boolean): string =>
  `WITH ids AS (${PRACTICE_ORDERS.map((o) => `SELECT user_id FROM (SELECT user_id FROM ${practiceBy(o)} WHERE ${PRACTICE_SHOWN}${PRACTICE[o].where}${hideGuests ? NO_GUESTS : ""} ORDER BY ${PRACTICE[o].order} LIMIT ?2)`).join(" UNION ")})
  SELECT ${PRACTICE_COLUMNS}, ${PERSON_COLUMNS} FROM ids JOIN leaderboard_practice r ON r.user_id = ids.user_id AND r.lang = ?1 JOIN leaderboard l ON l.user_id = r.user_id ${PERSON_JOIN} WHERE ${PERSON_KNOWN}`;
export const practiceStatement = (s: Store, lang: TypingLanguage | undefined, hideGuests: boolean, limit: number): D1PreparedStatement => s.prepare(practiceSql(hideGuests), lang ?? "", limit);

export const practiceOwnStatement = (s: Store, owner: string, lang: TypingLanguage | undefined): D1PreparedStatement =>
  s.prepare(`SELECT ${PRACTICE_COLUMNS}, ${PERSON_COLUMNS} FROM leaderboard_practice r JOIN leaderboard l ON l.user_id = r.user_id ${PERSON_JOIN} WHERE r.user_id = ?2 AND r.lang = ?1 AND r.hidden = 0 AND r.xp > 0`, lang ?? "", owner);

/** how many are ahead of a person in an order: `row` is what practiceOwnStatement gave. Reads one index entry per person ahead. */
export const practiceAheadSql = (order: PracticeOrder, hideGuests: boolean): string =>
  `SELECT COUNT(*) AS n FROM ${practiceBy(order)} WHERE ${PRACTICE_SHOWN}${PRACTICE[order].where} AND ${PRACTICE[order].ahead}${hideGuests ? NO_GUESTS : ""}`;
export function practiceAheadStatement(s: Store, order: PracticeOrder, lang: TypingLanguage | undefined, hideGuests: boolean, row: Record<string, unknown>): D1PreparedStatement {
  const figures = order === "xp" ? [row.xp, row.at] : order === "time" ? [row.active_ms] : order === "speed" ? [row.wpm, row.acc] : [row.acc, row.wpm];
  return s.prepare(practiceAheadSql(order, hideGuests), lang ?? "", ...figures, row.seed);
}

/** the figures of everybody a person is compared with on a layout, the fastest `limit` */
export const peopleStatement = (s: Store, lang: TypingLanguage, limit: number): D1PreparedStatement =>
  s.prepare(`SELECT wpm, acc, active_ms, seed FROM ${practiceBy("speed")} WHERE ${PRACTICE_SHOWN}${PRACTICE.speed.where} ORDER BY ${PRACTICE.speed.order} LIMIT ?2`, lang, limit);

/** an account hidden on the Practice board is hidden on the Test board too */
const TEST_SHOWN = "NOT EXISTS (SELECT 1 FROM leaderboard h WHERE h.user_id = leaderboard_tests.user_id AND h.hidden = 1)";
const TEST_COLUMNS = `r.user_id, r.lang, r.kind, r.has_extra, r.seed, r.wpm, r.acc, r.tests, COALESCE(l.xp_total, 0) AS xp_total, ${PERSON_COLUMNS}`;

/** the tests of a filter */
const testGroup = (filter: TestFilter): string => (filter === "all" ? "" : ` AND has_extra = ${filter === "plain" ? 0 : 1}`);
/**
 * The best words and the best books of every row, weighed by the number of tests of each kind, or the one there is. No index can hold it, so it reads the whole board: one row per
 * account, layout, kind and group, a small table, for a list that is kept for a minute and for the place of a person outside the first hundred.
 */
const testAverages = (filter: TestFilter, lang: string | null): string =>
  `SELECT user_id, lang, MIN(seed) AS seed, SUM(wpm * tests) / SUM(tests) AS wpm, SUM(acc * tests) / SUM(tests) AS acc FROM (SELECT user_id, lang, seed, MAX(wpm) AS wpm, acc, SUM(tests) AS tests FROM leaderboard_tests
    WHERE ${lang ? `lang = ${lang} AND ` : ""}${TEST_SHOWN}${testGroup(filter)} GROUP BY user_id, lang, kind) GROUP BY user_id, lang`;

/**
 * Every test cell of the rows (person and layout) that are among the first `limit` of any order. The best of both groups of a kind needs no walk of
 * its own: whoever is among the first by it is among the first of the group that test belongs to. In two parts: D1 takes five terms in a UNION.
 */
export const testBoardSql = (byLayout: boolean): string =>
  `WITH kinds AS (${TEST_KINDS.flatMap((kind) => [0, 1].map((extra) => `SELECT user_id, lang FROM (SELECT user_id, lang FROM leaderboard_tests WHERE ${byLayout ? "lang = ?2 AND " : ""}kind = '${kind}' AND has_extra = ${extra} AND ${TEST_SHOWN} ORDER BY wpm DESC, acc DESC, seed ASC LIMIT ?1)`)).join(" UNION ")}),
  averages AS (${TEST_FILTERS.map((filter) => `SELECT user_id, lang FROM (SELECT user_id, lang FROM (${testAverages(filter, byLayout ? "?2" : null)}) ORDER BY wpm DESC, acc DESC, seed ASC LIMIT ?1)`).join(" UNION ")}),
  ids AS (SELECT user_id, lang FROM kinds UNION SELECT user_id, lang FROM averages)
  SELECT ${TEST_COLUMNS} FROM ids JOIN leaderboard_tests r ON r.user_id = ids.user_id AND r.lang = ids.lang LEFT JOIN leaderboard l ON l.user_id = r.user_id ${PERSON_JOIN} WHERE u.id IS NOT NULL`;
export const testBoardStatement = (s: Store, lang: TypingLanguage | undefined, limit: number): D1PreparedStatement => s.prepare(testBoardSql(lang !== undefined), limit, ...(lang ? [lang] : []));

export const testOwnStatement = (s: Store, user: string, lang: TypingLanguage | undefined): D1PreparedStatement =>
  s.prepare(`SELECT ${TEST_COLUMNS} FROM leaderboard_tests r LEFT JOIN leaderboard l ON l.user_id = r.user_id ${PERSON_JOIN} WHERE r.user_id = ?1${lang ? " AND r.lang = ?2" : ""} AND COALESCE(l.hidden, 0) = 0 AND u.id IS NOT NULL`, user, ...(lang ? [lang] : []));

/** how many rows (person and layout) are ahead of a result: an index range per group, or the averages of the whole board */
export const testAheadSql = (score: TestScore, filter: TestFilter, byLayout: boolean): string => score === "average"
  ? `SELECT COUNT(*) AS n FROM (${testAverages(filter, byLayout ? "?4" : null)}) WHERE seed <> ?3 AND (wpm > ?1 OR (wpm = ?1 AND (acc > ?2 OR (acc = ?2 AND seed < ?3))))`
  : `SELECT COUNT(DISTINCT user_id || '|' || lang) AS n FROM leaderboard_tests WHERE ${byLayout ? "lang = ?4 AND " : ""}kind = '${score}' AND has_extra ${filter === "all" ? "IN (0, 1)" : filter === "plain" ? "= 0" : "= 1"}
    AND wpm >= ?1 AND (wpm > ?1 OR acc > ?2 OR (acc = ?2 AND seed < ?3)) AND ${TEST_SHOWN}`;
export const testAheadStatement = (s: Store, score: TestScore, filter: TestFilter, lang: TypingLanguage | undefined, best: { wpm: number; acc: number; seed: string }): D1PreparedStatement =>
  s.prepare(testAheadSql(score, filter, lang !== undefined), best.wpm, best.acc, best.seed, ...(lang ? [lang] : []));

/**
 * The builders board (second table of Top): blocks placed, from the wallet's own index (built DESC), joined to the Level row that holds the
 * person's public seed, XP and layouts. A hidden or deleted person is left out like on the Level board. `owner` reads one person instead.
 */
export const buildersStatement = (s: Store, limit: number, owner?: string): D1PreparedStatement => {
  const inner = `SELECT l.user_id, l.seed, l.xp_total AS xp, l.langs, w.built, w.active_ms, w.gaps FROM world_wallet w JOIN leaderboard l ON l.user_id = w.owner_id
    WHERE ${owner ? "w.owner_id = ?2 AND" : ""} w.built > 0 AND l.hidden = 0 ORDER BY w.built DESC, w.owner_id LIMIT ?1`;
  const sql = `SELECT t.seed AS seed, t.xp AS xp, t.langs AS langs, t.built AS built, t.active_ms AS active_ms, t.gaps AS gaps, u.name AS name, u.image IS NOT NULL AS has_avatar, p.country AS country, p.show_country AS show_country,
    COALESCE(u.id GLOB 'typeguru-temp-*', 0) AS is_demo, substr(t.seed, 1, 1) = 'g' AS is_guest FROM (${inner}) t LEFT JOIN "user" u ON u.id = t.user_id LEFT JOIN user_profile p ON p.user_id = t.user_id
    WHERE u.id IS NOT NULL OR substr(t.seed, 1, 1) = 'g'`;
  return owner ? s.prepare(sql, limit, owner) : s.prepare(sql, limit);
};
/** how many shown builders are ahead of an owner, in the order of buildersStatement; no row when the owner has built nothing */
export const buildersAheadStatement = (s: Store, owner: string): D1PreparedStatement =>
  s.prepare(`SELECT (SELECT COUNT(*) FROM world_wallet w JOIN leaderboard l ON l.user_id = w.owner_id
    WHERE w.built >= m.built AND w.built > 0 AND (w.built > m.built OR w.owner_id < m.owner_id) AND l.hidden = 0) AS n FROM world_wallet m WHERE m.owner_id = ?1`, owner);

/**
 * The Test board rows of an account (D135, D246): its best completed test (speed, then accuracy) with at least TEST_TOP_MIN_ACCURACY, per layout,
 * kind of text and group. After a test only that one test is compared with its row (primary-key reads); a guest merge recomputes from all the
 * account's tests once.
 */
export const testBoardFromTestStatement = (s: Store, userId: string, seed: string, testId: string): D1PreparedStatement =>
  s.prepare(
    // the tests are counted anew, not added up: a repeated request changes nothing
    `INSERT INTO leaderboard_tests(user_id, lang, kind, has_extra, seed, wpm, acc, at, tests)
     SELECT ?1, t.lang, t.kind, t.has_extra, ?2, t.wpm, t.accuracy * 100, t.ended_at, (SELECT COUNT(*) FROM typing_tests c
         WHERE c.owner_id = ?1 AND c.lang = t.lang AND c.has_extra = t.has_extra AND c.kind = t.kind AND c.status = 'completed' AND c.plausible = 1 AND c.accuracy * 100 >= ?3)
     FROM typing_tests t WHERE t.id = ?4 AND t.owner_id = ?1 AND t.status = 'completed' AND t.plausible = 1 AND t.accuracy * 100 >= ?3
       AND EXISTS (SELECT 1 FROM owners WHERE id = ?1 AND kind = 'user' AND deleting_at IS NULL)
     ON CONFLICT(user_id, lang, kind, has_extra) DO UPDATE SET seed = excluded.seed, tests = excluded.tests,
       (wpm, acc, at) = (SELECT excluded.wpm, excluded.acc, excluded.at WHERE excluded.wpm > leaderboard_tests.wpm OR (excluded.wpm = leaderboard_tests.wpm AND excluded.acc > leaderboard_tests.acc)
         UNION ALL SELECT leaderboard_tests.wpm, leaderboard_tests.acc, leaderboard_tests.at LIMIT 1)`,
    userId,
    seed,
    TEST_TOP_MIN_ACCURACY,
    testId,
  );
export const upsertTestBoardStatement = (s: Store, userId: string, seed: string): D1PreparedStatement =>
  s.prepare(
    `INSERT INTO leaderboard_tests(user_id, lang, kind, has_extra, seed, wpm, acc, at, tests)
     SELECT ?1, lang, kind, has_extra, ?2, wpm, acc, ended_at, tests FROM (
       SELECT lang, kind, has_extra, wpm, accuracy * 100 AS acc, ended_at, ROW_NUMBER() OVER (PARTITION BY lang, kind, has_extra ORDER BY wpm DESC, accuracy DESC, ended_at ASC) AS n,
         COUNT(*) OVER (PARTITION BY lang, kind, has_extra) AS tests
       FROM typing_tests WHERE owner_id = ?1 AND status = 'completed' AND plausible = 1 AND accuracy * 100 >= ?3
     ) WHERE n = 1 AND EXISTS (SELECT 1 FROM owners WHERE id = ?1 AND kind = 'user' AND deleting_at IS NULL)
     ON CONFLICT(user_id, lang, kind, has_extra) DO UPDATE SET seed = excluded.seed, wpm = excluded.wpm, acc = excluded.acc, at = excluded.at, tests = excluded.tests
       WHERE leaderboard_tests.tests IS NOT excluded.tests OR leaderboard_tests.wpm IS NOT excluded.wpm OR leaderboard_tests.acc IS NOT excluded.acc OR leaderboard_tests.seed IS NOT excluded.seed`,
    userId,
    seed,
    TEST_TOP_MIN_ACCURACY,
  );

/** the profile settings of an account (the country of its latest sign-in and whether Top shows it) */
export const profileStatement = (s: Store, userId: string): D1PreparedStatement => s.prepare("SELECT country, show_country FROM user_profile WHERE user_id = ?1", userId);

export const saveCountryStatement = (s: Store, userId: string, country: string | null, nowIso: string): D1PreparedStatement =>
  s.prepare(
    'INSERT INTO user_profile(user_id, country, show_country, updated_at) SELECT ?1, ?2, 1, ?3 WHERE EXISTS (SELECT 1 FROM "user" WHERE id = ?1) ON CONFLICT(user_id) DO UPDATE SET country = excluded.country, updated_at = excluded.updated_at',
    userId,
    country,
    nowIso,
  );

export const saveShowCountryStatement = (s: Store, userId: string, show: boolean, nowIso: string): D1PreparedStatement =>
  s.prepare(
    'INSERT INTO user_profile(user_id, country, show_country, updated_at) SELECT ?1, NULL, ?2, ?3 WHERE EXISTS (SELECT 1 FROM "user" WHERE id = ?1) ON CONFLICT(user_id) DO UPDATE SET show_country = excluded.show_country, updated_at = excluded.updated_at',
    userId,
    show ? 1 : 0,
    nowIso,
  );
