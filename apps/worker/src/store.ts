import { KEY_FACTS_VERSION, TEST_TOP_MIN_ACCURACY, TYPING_KEYS_RULES_VERSION, TYPING_LANGUAGES, TYPING_KEYS_STATE_RULES_VERSION, TypingSettingsSchema, type TopBoard, type TypingLanguage, type TypingSettings } from "@typeguru/contracts";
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
export const latestFinishedSql = (lang: string, completedOnly = false): string => `SELECT ${LESSON_COLUMNS} FROM key_lessons WHERE owner_id = ?1 AND lang = ${lang} AND status ${completedOnly ? "= 'completed'" : "<> 'active'"} ORDER BY ended_at DESC, id DESC LIMIT ?2`;
export const latestFinishedStatement = (s: Store, owner: string, ref: LangRef, limit = STATS_LESSONS, completedOnly = false): D1PreparedStatement => {
  const l = langSql(ref, 3);
  return s.prepare(latestFinishedSql(l.sql, completedOnly), owner, limit, ...l.params);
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

/**
 * Per board: the table it walks, the columns (renamed to one shape), the condition that is exactly the partial index of the board, and the
 * order of that index. The Level board has one row per account; its `wpm`/`acc` are the time-weighted speed and character-weighted accuracy across all languages
 * (averaged across completed lessons) and its `at` is when the XP total was reached. Speed and Accuracy have one row per account and language.
 */
const BOARDS: Record<TopBoard, { from: string; select: string; where: string; order: string }> = {
  level: { from: "leaderboard", select: "xp_total AS xp, xp_reached_at AS at, langs, speed_wpm AS wpm, speed_acc AS acc, speed_open AS open", where: "hidden = 0 AND xp_total > 0", order: "xp_total DESC, xp_reached_at ASC, seed ASC" },
  speed: { from: "leaderboard_lang", select: "xp_total AS xp, speed_at AS at, speed_wpm AS wpm, speed_acc AS acc, speed_open AS open, lang AS langs", where: "hidden = 0 AND speed_wpm IS NOT NULL", order: "speed_wpm DESC, speed_acc DESC, seed ASC" },
  accuracy: { from: "leaderboard_lang", select: "xp_total AS xp, acc_at AS at, acc_wpm AS wpm, acc_acc AS acc, acc_open AS open, lang AS langs", where: "hidden = 0 AND acc_acc IS NOT NULL", order: "acc_acc DESC, acc_wpm DESC, seed ASC" },
  // the Test board walks its own index; the XP comes from the account's Level row, and an account hidden there is hidden here too
  test: { from: "leaderboard_test", select: "COALESCE((SELECT l.xp_total FROM leaderboard l WHERE l.user_id = leaderboard_test.user_id), 0) AS xp, at, wpm, acc, NULL AS open, lang AS langs", where: "NOT EXISTS (SELECT 1 FROM leaderboard l WHERE l.user_id = leaderboard_test.user_id AND l.hidden = 1)", order: "wpm DESC, acc DESC, seed ASC" },
};

const PROFILE_JOIN = `JOIN "user" u ON u.id = t.user_id LEFT JOIN user_profile p ON p.user_id = t.user_id`;
// Seed accounts use reserved internal IDs. The public schema can run without the optional user.status column.
const PUBLIC_COLUMNS = "t.seed AS seed, t.xp AS xp, t.at AS at, t.wpm AS wpm, t.acc AS acc, t.open AS open, t.langs AS langs, u.name AS name, u.image IS NOT NULL AS has_avatar, p.country AS country, p.show_country AS show_country, COALESCE(u.id GLOB 'typeguru-temp-*', 0) AS is_demo";

/** the completed lessons of a Speed / Accuracy row's layout: one primary-key read of the stored state per row */
const LAYOUT_LESSONS = ", (SELECT s.lessons_done FROM owner_state s WHERE s.owner_id = t.user_id AND s.lang = t.langs) AS lessons";

/** the rows of `inner` (a board in its order, limited) with the names */
const joined = (inner: string, board: TopBoard): string => board === "level"
  ? `SELECT ${PUBLIC_COLUMNS}, substr(t.seed, 1, 1) = 'g' AS is_guest FROM (${inner}) t LEFT JOIN "user" u ON u.id = t.user_id LEFT JOIN user_profile p ON p.user_id = t.user_id WHERE u.id IS NOT NULL OR substr(t.seed, 1, 1) = 'g'`
  : `SELECT ${PUBLIC_COLUMNS}, 0 AS is_guest${board === "test" ? "" : LAYOUT_LESSONS} FROM (${inner}) t ${PROFILE_JOIN}`;

/** the best `limit` rows of a board in the board's order (an index walk with a LIMIT; the name and country of those rows are joined afterwards) */
export function topSql(board: TopBoard, hideGuests = false, byLayout = false): string {
  const b = BOARDS[board];
  const filter = board === "level" && hideGuests ? " AND substr(seed, 1, 1) <> 'g'" : "";
  const layout = byLayout && board !== "level" ? " AND lang = ?2" : "";
  return joined(`SELECT user_id, seed, ${b.select} FROM ${b.from} WHERE ${b.where}${filter}${layout} ORDER BY ${b.order} LIMIT ?1`, board);
}
export const topStatement = (s: Store, board: TopBoard, limit: number, hideGuests = false, lang?: TypingLanguage): D1PreparedStatement =>
  lang && board !== "level" ? s.prepare(topSql(board, hideGuests, true), limit, lang) : s.prepare(topSql(board, hideGuests), limit);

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

/** the caller's own best row on a board (none when it has no figures there or is hidden): primary-key reads, no rank is counted (TG_006b, D93) */
export function ownRowSql(board: TopBoard, byLayout = false): string {
  const b = BOARDS[board];
  // SQLite takes the other columns from the MAX row when selecting across layouts.
  const best = board === "level" || byLayout ? "" : `, MAX(${board === "speed" ? "speed_wpm" : board === "test" ? "wpm" : "acc_acc"}) AS best`;
  const layout = byLayout && board !== "level" ? " AND lang = ?2" : "";
  return joined(`SELECT user_id, seed, ${b.select}${best} FROM ${b.from} WHERE user_id = ?1 AND ${b.where}${layout}`, board);
}
export const ownRowStatement = (s: Store, board: TopBoard, userId: string, lang?: TypingLanguage): D1PreparedStatement =>
  lang && board !== "level" ? s.prepare(ownRowSql(board, true), userId, lang) : s.prepare(ownRowSql(board), userId);

/**
 * The Test board row of an account (D135): per layout its best completed test (speed, then accuracy) with at least TEST_TOP_MIN_ACCURACY.
 * After a test only that one test is compared with the row (primary-key reads); a guest merge recomputes from all the account's tests once.
 */
export const testBoardFromTestStatement = (s: Store, userId: string, seed: string, testId: string, nowIso: string): D1PreparedStatement =>
  s.prepare(
    `INSERT INTO leaderboard_test(user_id, lang, seed, wpm, acc, at, updated_at)
     SELECT ?1, lang, ?2, wpm, accuracy * 100, ended_at, ?3 FROM typing_tests
     WHERE id = ?5 AND owner_id = ?1 AND status = 'completed' AND plausible = 1 AND accuracy * 100 >= ?4
       AND EXISTS (SELECT 1 FROM owners WHERE id = ?1 AND kind = 'user' AND deleting_at IS NULL)
     ON CONFLICT(user_id, lang) DO UPDATE SET seed = excluded.seed, wpm = excluded.wpm, acc = excluded.acc, at = excluded.at, updated_at = excluded.updated_at
       WHERE excluded.wpm > leaderboard_test.wpm OR (excluded.wpm = leaderboard_test.wpm AND excluded.acc > leaderboard_test.acc)`,
    userId,
    seed,
    nowIso,
    TEST_TOP_MIN_ACCURACY,
    testId,
  );
export const upsertTestBoardStatement = (s: Store, userId: string, seed: string, nowIso: string): D1PreparedStatement =>
  s.prepare(
    `INSERT INTO leaderboard_test(user_id, lang, seed, wpm, acc, at, updated_at)
     SELECT ?1, lang, ?2, wpm, acc, ended_at, ?3 FROM (
       SELECT lang, wpm, accuracy * 100 AS acc, ended_at, ROW_NUMBER() OVER (PARTITION BY lang ORDER BY wpm DESC, accuracy DESC, ended_at ASC) AS n
       FROM typing_tests WHERE owner_id = ?1 AND status = 'completed' AND plausible = 1 AND accuracy * 100 >= ?4
     ) WHERE n = 1 AND EXISTS (SELECT 1 FROM owners WHERE id = ?1 AND kind = 'user' AND deleting_at IS NULL)
     ON CONFLICT(user_id, lang) DO UPDATE SET seed = excluded.seed, wpm = excluded.wpm, acc = excluded.acc, at = excluded.at, updated_at = excluded.updated_at
       WHERE leaderboard_test.wpm IS NOT excluded.wpm OR leaderboard_test.acc IS NOT excluded.acc OR leaderboard_test.seed IS NOT excluded.seed`,
    userId,
    seed,
    nowIso,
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
