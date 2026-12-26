import type { Hono } from "hono";
import type { WorldLetterCollect, WorldLetters } from "@typeguru/contracts";
import { LETTER_ALPHABETS, LETTER_LANGS, LETTER_RULES_VERSION, LETTER_SPOTS, LETTER_TTL_MS, foldLetters, isLetterLang, type LetterLang } from "@typeguru/core";
import { ApiError } from "./errors.js";
import { decodeLetters } from "./factsCodec.js";
import { hit, LIMITS } from "./limits.js";
import { accountOf } from "./owner.js";
import { n, type Row } from "./routes/rows.js";
import type { Store } from "./store.js";
import type { AppEnv, Deps } from "./types.js";
import { ruleError } from "./world/worldRules.js";

/**
 * TG_014: the letter album (migration 0047). The cron folds the completed lessons of accounts with a finished home into per-letter carries
 * (core/letters.ts) and drops the letters earned around the home, at most LETTER_SPOTS at once. The owner of a drop, from the session only,
 * picks it up into the album. Everything is derived from the append-only lesson facts; nothing a client sends is counted.
 */

/** accounts and languages folded per cron run, and lessons per account and language (the rest waits for the next run) */
const LETTER_FOLD_ROWS = 40;
const LETTER_FOLD_LESSONS = 200;
/** lessons folded in one run in all (a backlog after an outage is worked off over several runs, the oldest cursors first) */
const LETTER_RUN_LESSONS = 300;

const drops = (rows: Array<Row>): Array<[number, LetterLang, string]> =>
  rows.flatMap((r) => (isLetterLang(r.lang) ? [[n(r.id), r.lang, String(r.letter)] as [number, LetterLang, string]] : []));

/** one run: expired drops go, then new lessons of due accounts become letters. Returns how many letters were dropped (for tests and logs) */
export async function runLetters(s: Store, now: Date): Promise<number> {
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const [, due] = await s.batch([
    s.prepare("DELETE FROM world_letter_drops WHERE id IN (SELECT id FROM world_letter_drops WHERE created_ms < ?1 LIMIT 500)", nowMs - LETTER_TTL_MS),
    // a finished home's owner whose language has a lesson newer than the folded one, or who was never seen (counting starts now)
    s.prepare(
      `SELECT h.id AS home_id, h.owner_id, st.lang, p.cursor_at, p.carry_json
       FROM world_homes h JOIN owners o ON o.id = h.owner_id JOIN owner_state st ON st.owner_id = h.owner_id
       LEFT JOIN world_letter_progress p ON p.owner_id = h.owner_id AND p.lang = st.lang
       WHERE h.status = 'completed' AND o.deleting_at IS NULL AND o.merged_into IS NULL AND st.lang IN (SELECT value FROM json_each(?2))
         AND (p.owner_id IS NULL OR st.last_ended_at > p.cursor_at)
       ORDER BY p.cursor_at NULLS FIRST
       LIMIT ?1`,
      LETTER_FOLD_ROWS, JSON.stringify(LETTER_LANGS),
    ),
  ]);
  let made = 0;
  let budget = LETTER_RUN_LESSONS;
  for (const row of due!.results) {
    if (budget <= 0) break;
    try {
      const folded = await foldOne(s, row, nowMs, nowIso, Math.min(LETTER_FOLD_LESSONS, budget));
      made += folded.made;
      budget -= folded.lessons;
    } catch {
      // one account's failure (its home deleted meanwhile) never stops the others; it is tried again next run
    }
  }
  return made;
}

async function foldOne(s: Store, row: Row, nowMs: number, nowIso: string, limit: number): Promise<{ made: number; lessons: number }> {
  const owner = String(row.owner_id);
  const lang = row.lang as LetterLang;
  if (row.cursor_at == null) {
    await s.prepare("INSERT OR IGNORE INTO world_letter_progress(owner_id, lang, cursor_at, rules_version) VALUES (?1, ?2, ?3, ?4)", owner, lang, nowIso, LETTER_RULES_VERSION).run();
    return { made: 0, lessons: 0 };
  }
  const cursor = String(row.cursor_at);
  const lessons = await s
    .prepare(
      "SELECT ended_at, facts_json FROM key_lessons WHERE owner_id = ?1 AND lang = ?2 AND ended_at > ?3 AND status = 'completed' ORDER BY ended_at LIMIT ?4",
      owner, lang, cursor, limit,
    )
    .all<Row>();
  if (!lessons.results.length) return { made: 0, lessons: 0 };
  let carry: Record<string, number> = {};
  try {
    const parsed = JSON.parse(String(row.carry_json)) as unknown;
    if (parsed && typeof parsed === "object") carry = parsed as Record<string, number>;
  } catch {
    /* a broken carry starts again from zero */
  }
  const earned: string[] = [];
  for (const lesson of lessons.results) {
    let facts: unknown = null;
    try {
      facts = lesson.facts_json == null ? null : JSON.parse(String(lesson.facts_json));
    } catch {
      facts = null;
    }
    const folded = foldLetters(carry, decodeLetters(facts), lang);
    carry = folded.carry;
    earned.push(...folded.earned);
  }
  const last = String(lessons.results[lessons.results.length - 1]!.ended_at);
  // one transaction: the drops are written only while the cursor is still the one read (a second, overlapping run writes nothing), and
  // never more than the free spots around the home; letters beyond them are not kept
  const [inserted] = await s.batch([
    s.prepare(
      `INSERT INTO world_letter_drops(owner_id, home_id, lang, letter, created_ms)
       SELECT ?1, ?2, ?3, value, ?4 FROM json_each(?5)
       WHERE EXISTS (SELECT 1 FROM world_letter_progress WHERE owner_id = ?1 AND lang = ?3 AND cursor_at = ?6)
       LIMIT MAX(0, ?7 - (SELECT COUNT(*) FROM world_letter_drops WHERE owner_id = ?1 AND created_ms >= ?8))`,
      owner, n(row.home_id), lang, nowMs, JSON.stringify(earned), cursor, LETTER_SPOTS, nowMs - LETTER_TTL_MS,
    ),
    s.prepare("UPDATE world_letter_progress SET cursor_at = ?3, carry_json = ?4, rules_version = ?6 WHERE owner_id = ?1 AND lang = ?2 AND cursor_at = ?5", owner, lang, last, JSON.stringify(carry), cursor, LETTER_RULES_VERSION),
  ]);
  return { made: n(inserted!.meta.changes), lessons: lessons.results.length };
}

/** the account's album, its own letters waiting around its home and the state of its home (a guest: an empty album) */
async function albumOf(s: Store, owner: string | null, nowMs: number): Promise<WorldLetters> {
  const empty = (): WorldLetters["pages"] => LETTER_LANGS.map((lang) => ({ lang, practised: 0, letters: {} }));
  if (!owner) return { home: "none", pages: empty(), total: 0, waiting: [] };
  const [homeRes, practisedRes, albumRes, waitingRes] = await s.batch([
    s.prepare("SELECT status FROM world_homes WHERE owner_id = ?1", owner),
    s.prepare("SELECT lang, chars_total FROM owner_state WHERE owner_id = ?1", owner),
    s.prepare("SELECT lang, letter, count FROM world_letter_album WHERE owner_id = ?1 AND count > 0", owner),
    s.prepare("SELECT id, lang, letter FROM world_letter_drops WHERE owner_id = ?1 AND created_ms >= ?2 ORDER BY id LIMIT ?3", owner, nowMs - LETTER_TTL_MS, LETTER_SPOTS),
  ]);
  const status = homeRes!.results[0]?.status;
  const pages = empty();
  for (const r of practisedRes!.results) {
    const page = pages.find((p) => p.lang === r.lang);
    if (page) page.practised = n(r.chars_total);
  }
  let total = 0;
  for (const r of albumRes!.results) {
    const page = pages.find((p) => p.lang === r.lang);
    if (!page || !LETTER_ALPHABETS[page.lang].includes(String(r.letter))) continue;
    page.letters[String(r.letter)] = n(r.count);
    total += n(r.count);
  }
  return { home: status === "completed" || status === "building" ? status : "none", pages, total, waiting: drops(waitingRes!.results) };
}

/**
 * D191: a rare piece's letters leave the album in the build's own batch, after the action insert. A letter the album no longer has is
 * written as -1 and an overdraft goes below zero: either breaks `CHECK (count >= 0)` and the whole build is rolled back. What was paid is
 * kept for an undo. `paid` is "lang:letter" -> count (letterPayment).
 */
export const letterDebit = (s: Store, owner: string, requestId: string, paid: Record<string, number>, nowMs: number): D1PreparedStatement[] => {
  const json = JSON.stringify(paid);
  return [
    s.prepare(
      `INSERT INTO world_letter_album(owner_id, lang, letter, count)
       SELECT ?1, substr(j.key, 1, 2), substr(j.key, 4), -1 FROM json_each(?2) j
       WHERE NOT EXISTS (SELECT 1 FROM world_letter_album a WHERE a.owner_id = ?1 AND a.lang = substr(j.key, 1, 2) AND a.letter = substr(j.key, 4))`,
      owner, json,
    ),
    s.prepare(
      `UPDATE world_letter_album SET count = count - (SELECT j.value FROM json_each(?2) j WHERE j.key = world_letter_album.lang || ':' || world_letter_album.letter)
       WHERE owner_id = ?1 AND lang || ':' || letter IN (SELECT key FROM json_each(?2))`,
      owner, json,
    ),
    s.prepare("INSERT INTO world_letter_spends(action_id, owner_id, paid_json, created_ms) SELECT id, owner_id, ?3, ?4 FROM world_actions WHERE owner_id = ?1 AND request_id = ?2", owner, requestId, json, nowMs),
  ];
};
/** D191: an undo of a rare piece's build gives its letters back to whoever paid them (nothing for any other build) */
export const letterRefund = (s: Store, actionId: number): D1PreparedStatement[] => [
  s.prepare(
    `UPDATE world_letter_album SET count = count + (SELECT j.value FROM world_letter_spends p, json_each(p.paid_json) j WHERE p.action_id = ?1 AND j.key = world_letter_album.lang || ':' || world_letter_album.letter)
     WHERE owner_id = (SELECT owner_id FROM world_letter_spends WHERE action_id = ?1)
       AND lang || ':' || letter IN (SELECT j.key FROM world_letter_spends p, json_each(p.paid_json) j WHERE p.action_id = ?1)`,
    actionId,
  ),
  s.prepare("DELETE FROM world_letter_spends WHERE action_id = ?1", actionId),
];
/** the album's own CHECK (count >= 0) broken by a debit; any other constraint failure stays an error */
export const isOverdraft = (e: unknown): boolean => /CHECK constraint failed: count >= 0/i.test(e instanceof Error ? e.message : String(e));

export function letterRoutes(app: Hono<AppEnv>, deps: Deps): void {
  app.get("/api/v1/world/letters", async (c) => {
    const account = await accountOf(c);
    return c.json(await albumOf(c.get("store"), account?.id ?? null, deps.now().getTime()), 200, { "Cache-Control": "no-store" });
  });

  // picking up a letter lying around one's own home: the drop moves into the album in one transaction, so a repeat adds nothing
  app.post("/api/v1/world/letters/:id/collect", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isSafeInteger(id) || id < 1) throw new ApiError(404, "NOT_FOUND", "There is no such letter");
    const account = await accountOf(c);
    if (!account) throw new ApiError(401, "SIGN_IN_REQUIRED", "Log in to collect letters");
    const s = c.get("store");
    const nowMs = deps.now().getTime();
    if (!(await hit(s, LIMITS.worldLetterPerOwner, account.id, nowMs, c.env.BETTER_AUTH_SECRET))) throw ruleError("WORLD_RATE_LIMITED");
    const [drop, , , total] = await s.batch([
      s.prepare("SELECT lang, letter FROM world_letter_drops WHERE id = ?1 AND owner_id = ?2 AND created_ms >= ?3", id, account.id, nowMs - LETTER_TTL_MS),
      s.prepare(
        `INSERT INTO world_letter_album(owner_id, lang, letter, count)
         SELECT owner_id, lang, letter, 1 FROM world_letter_drops WHERE id = ?1 AND owner_id = ?2 AND created_ms >= ?3
         ON CONFLICT(owner_id, lang, letter) DO UPDATE SET count = count + 1`,
        id, account.id, nowMs - LETTER_TTL_MS,
      ),
      s.prepare("DELETE FROM world_letter_drops WHERE id = ?1 AND owner_id = ?2", id, account.id),
      s.prepare("SELECT COALESCE(SUM(count), 0) AS total FROM world_letter_album WHERE owner_id = ?1", account.id),
    ]);
    const r = drop!.results[0];
    let picked: WorldLetterCollect["picked"] = null;
    if (r && isLetterLang(r.lang)) {
      const row = await s.prepare("SELECT count FROM world_letter_album WHERE owner_id = ?1 AND lang = ?2 AND letter = ?3", account.id, r.lang, r.letter).first<Row>();
      picked = { lang: r.lang, letter: String(r.letter), count: n(row?.count) };
    }
    return c.json({ picked, total: n(total!.results[0]?.total) } satisfies WorldLetterCollect);
  });
}
