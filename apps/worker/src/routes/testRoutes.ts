import type { Hono } from "hono";
import { TEST_MINUTES, TEST_TOP_MIN_ACCURACY, TypingLanguageSchema, TypingTestCompleteRequestSchema, type TestBook, type TestTyped, type TestWord, type TypingKeyToken, type TypingLanguage, type TypingTestResult, type TypingTestStartResponse } from "@typeguru/contracts";
import { completeTest, isPlainText, planTestWords, testLength, testTokens } from "@typeguru/core";
import { bodyOf, checkLayoutOn, rules } from "./appRequest.js";
import { randomPassages } from "../books.js";
import { ApiError } from "../errors.js";
import { keyData } from "../keyData.js";
import { accountOf, readBatch } from "../owner.js";
import { writeBatch } from "./ownerWrites.js";
import { ensureOwnerStatement, parseSettings, settingsStatement, testBoardFromTestStatement } from "../store.js";
import type { AppEnv, Deps } from "../types.js";

/** Test mode (D134): one to three minutes of real words or of a book (D236, D245), stored apart; never XP, state, statistics, Top or world points. */

/** the text of a page that does not say what was typed: a minute of plain words */
const UNTYPED_CHOICE: TestTyped = { kind: "words", minutes: 1, capitals: false, punctuation: false, numbers: false };

export function testRoutes(app: Hono<AppEnv>, deps: Deps): void {
  app.post("/api/v1/tests/start", async (c) => {
    const s = c.get("store");
    const now = deps.now().toISOString();
    const lang = "COALESCE((SELECT json_extract(json, '$.typingLanguage') FROM owner_settings WHERE owner_id = ?1), 'en')";
    // the fastest test accurate enough, of the texts with something added to small letters (1) and of plain ones (0): the index walks from the fastest
    const best = (o: string, extra: 0 | 1) =>
      s.prepare(`SELECT wpm FROM typing_tests WHERE owner_id = ?1 AND lang = ${lang} AND has_extra = ?2 AND status = 'completed' AND plausible = 1 AND accuracy * 100 >= ?3 ORDER BY wpm DESC LIMIT 1`, o, extra, TEST_TOP_MIN_ACCURACY);
    const { owner: { id: owner, kind }, results: [settings, speed, bestPlain, bestExtra] } = await writeBatch(c, (o) => [
      settingsStatement(s, o),
      s.prepare(`SELECT chars_correct_total, active_ms_total FROM owner_state WHERE owner_id = ?1 AND lang = ${lang}`, o),
      best(o, 0),
      best(o, 1),
    ]);
    const values = parseSettings(settings!.results);
    const language: TypingLanguage = values.typingLanguage ?? "en";
    checkLayoutOn(c, language);
    const sp = speed!.results[0];
    // the owner's average practice speed sizes the texts, about a minute each step; nothing else of the progress is read
    const avgCpm = sp && Number(sp.active_ms_total) > 0 ? (60000 * Number(sp.chars_correct_total)) / Number(sp.active_ms_total) : null;
    // all texts go out with one start: the person switches the kind, the length, the capitals, marks and numbers without a request
    const words = planTestWords(keyData(language), avgCpm, deps.random);
    const books = await randomPassages(deps.books, c.env, language, TEST_MINUTES.map((minutes) => testLength(avgCpm, minutes)), deps.random);
    const id = deps.newId();
    const written = await s.batch([
      ensureOwnerStatement(s, owner, now, kind),
      // an unfinished test has no value: the new one replaces it
      s.prepare("DELETE FROM typing_tests WHERE owner_id = ?1 AND status = 'active'", owner),
      s.prepare("INSERT INTO typing_tests(id, owner_id, lang, status, started_at, text_json, passage_json) SELECT ?1, ?2, ?3, 'active', ?4, ?5, ?6 WHERE EXISTS (SELECT 1 FROM owners WHERE id = ?2 AND deleting_at IS NULL AND merged_into IS NULL)", id, owner, language, now, JSON.stringify(words), books ? JSON.stringify(books) : null),
    ]);
    // the owner is being deleted or merged at this very moment: no test row was written
    if (!written[2]!.meta.changes) throw new ApiError(409, "OWNER_UNAVAILABLE", "Try again in a moment");
    const wpm = (rows: typeof bestExtra) => (rows!.results[0] ? Number(rows!.results[0].wpm) : null);
    return c.json({ testId: id, lang: language, words, ...(books ? { books } : {}), best: { plain: wpm(bestPlain), extra: wpm(bestExtra) }, tokens: testTokens(words, [], UNTYPED_CHOICE, language)! } satisfies TypingTestStartResponse, 201);
  });

  app.post("/api/v1/tests/:id/complete", async (c) => {
    const s = c.get("store");
    const id = c.req.param("id");
    const { typed = UNTYPED_CHOICE, ...req } = await bodyOf(c, TypingTestCompleteRequestSchema);
    const read = (o: string) => s.prepare("SELECT lang, status, started_at, text_json, passage_json, active_ms, chars_typed, errors, best_char_streak, cpm, wpm, accuracy, plausible FROM typing_tests WHERE id = ?1 AND owner_id = ?2", id, o);
    const stored = (row: Record<string, unknown>): TypingTestResult => ({ testId: id, wpm: Number(row.wpm), cpm: Number(row.cpm), accuracy: Number(row.accuracy), errors: Number(row.errors), activeMs: Number(row.active_ms), charsTyped: Number(row.chars_typed), bestCharStreak: row.best_char_streak == null ? null : Number(row.best_char_streak), plausible: row.plausible === 1 });
    // the owner comes from the session only; another owner's test is simply not found
    const { owner, results: [found] } = await readBatch(c, (o) => [read(o)]);
    const row = found?.results[0];
    if (!owner || !row) throw new ApiError(404, "TEST_NOT_FOUND", "Unknown test");
    // a repeated request (a retry after a lost answer) gets the same result
    if (row.status === "completed") return c.json(stored(row));
    const nowDate = deps.now();
    const lang = TypingLanguageSchema.parse(row.lang);
    // the issued text that was typed, in the form the person chose; a test started by the Worker before D245 has its only text ready
    const words = JSON.parse(String(row.text_json)) as TestWord[][] | TypingKeyToken[];
    const ready = (list: typeof words): list is TypingKeyToken[] => !Array.isArray(list[0]);
    const tokens = ready(words) ? words : testTokens(words, JSON.parse(String(row.passage_json ?? "[]")) as TestBook[], typed, lang);
    if (!tokens) throw new ApiError(400, "LESSON_INVALID", "This test has no such text");
    const done = rules(() => completeTest(tokens, String(row.started_at), req, nowDate.getTime(), lang));
    // an ACCOUNT's best test goes to the Test board in the same batch (a guest is not on it)
    const seed = (await accountOf(c)) ? await s.publicSeed(owner) : null;
    const [res] = await s.batch([
      s.prepare(
        "UPDATE typing_tests SET status = 'completed', ended_at = ?3, active_ms = ?4, chars_typed = ?5, errors = ?6, best_char_streak = ?7, cpm = ?8, wpm = ?9, accuracy = ?10, keys_json = ?11, plausible = ?12, text_json = ?13, kind = ?14, has_extra = ?15, passage_json = NULL WHERE id = ?1 AND owner_id = ?2 AND status = 'active'",
        id, owner, nowDate.toISOString(), done.activeMs, done.charsTyped, done.errors, done.bestCharStreak, done.cpm, done.wpm, done.accuracy, JSON.stringify(done.letters), done.plausible ? 1 : 0,
        JSON.stringify(tokens), typed.kind, isPlainText(tokens) ? 0 : 1,
      ),
      ...(seed ? [testBoardFromTestStatement(s, owner, seed, id)] : []),
    ]);
    if (!res!.meta.changes) {
      // finished meanwhile by a concurrent request, or replaced by a newer test
      const again = (await s.batch([read(owner)]))[0]!.results[0];
      if (again?.status === "completed") return c.json(stored(again));
      throw new ApiError(404, "TEST_NOT_FOUND", "Unknown test");
    }
    const result: TypingTestResult = { testId: id, wpm: done.wpm, cpm: done.cpm, accuracy: done.accuracy, errors: done.errors, activeMs: done.activeMs, charsTyped: done.charsTyped, bestCharStreak: done.bestCharStreak, plausible: done.plausible };
    return c.json(result);
  });
}
