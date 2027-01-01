import type { Context, Hono } from "hono";
import { settingsForLayout, TYPING_KEYS_XP_VERSION, TypingKeysCompleteRequestSchema, WORLD_LESSON_FIREWORK_COOLDOWN_MS, type TypingKeysResult, type TypingLanguage } from "@typeguru/contracts";
import { completeLessonFrom, dailyDelta, filterReportKeySpeeds, issuedTrainingTargets, lessonText, localDateIn, recommendTraining, TRAINING_POLICY, trainingConfiguration } from "@typeguru/core";
import { bodyOf, rules, zone } from "./appRequest.js";
import { communityQueueStatements, runCommunity } from "../community.js";
import { ApiError } from "../errors.js";
import { deliverAfter, eventsOn, lessonCompletedStatement } from "../events.js";
import { keyData } from "../keyData.js";
import { lessonFirework, WORLD_FIREWORK_INSERT_SQL } from "../lessonFirework.js";
import { accountOf, readBatch } from "../owner.js";
import { resolveState } from "../ownerState.js";
import { packReport, recoverReportedOpen, unpackReport } from "../packReport.js";
import { activeOf, addDailyStatement, completeLessonStatement, dayActiveStatement, insertXpStatement, latestCompletedStatement, lessonStatement, parseSettings, practiceBoardStatements, rebuildingReportStatement, reminderStatement, saveStateStatement, settingsStatement, stateStatement, Store, upsertGuestLevelStatement, upsertLeaderboardStatements } from "../store.js";
import { claimRecommendation, trainingFreshAfter } from "../trainingSettings.js";
import type { AppEnv, Deps } from "../types.js";
import { worldAwardStatements } from "../world/worldStatements.js";

/**
 * A finished lesson: validated against the issued one and written in ONE batch with everything that follows from it (XP, state, day, boards,
 * points of the world, the monument's queue, celebrations, a recommendation), idempotent by the lesson's id.
 */

type Resolved = Awaited<ReturnType<typeof resolveState>>;
type Done = ReturnType<typeof completeLessonFrom>;

export const lessonNotFound = (): ApiError => new ApiError(404, "LESSON_NOT_FOUND", "Unknown Key Builder lesson");

/** a lesson that is already completed returns its report again: the report of the owner's latest lesson is stored with the state */
async function replay(c: Context<AppEnv>, id: string, state: Record<string, unknown> | undefined): Promise<TypingKeysResult> {
  c.set("lessonSaveStage", "replay");
  // the lesson is the caller's own and completed, but it is not the latest one: its report is no longer stored, which is not an error for a retry
  if (state?.last_report_lesson !== id || !state.last_report_json) throw new ApiError(409, "LESSON_ALREADY_COMPLETED", "This lesson was already saved");
  return filterReportKeySpeeds(await unpackReport<TypingKeysResult>(String(state.last_report_json)));
}

/** the state of the owner after the lesson, its day and its place on the boards, with the report a repeated request gets */
async function stateStatements(c: Context<AppEnv>, owner: string, lang: TypingLanguage, id: string, resolved: Resolved, done: Done, now: string): Promise<D1PreparedStatement[]> {
  const s = c.get("store");
  const report = await packReport(JSON.stringify(done.result));
  // while the state is being rebuilt it is not written (the rebuild folds this lesson later: it ends after the cursor, so the rebuild cannot
  // finish once it is stored); only its report is kept, and a trigger refuses the batch if the rebuild finished first
  if (resolved.rebuilding) return [rebuildingReportStatement(s, owner, lang, id, report)];
  const saved = [addDailyStatement(s, owner, lang, dailyDelta(done.record, done.localDay), null), saveStateStatement(s, owner, lang, resolved.state, report, now)];
  // an ACCOUNT's row of the Top boards follows its state in the same batch (the statement itself refuses a guest)
  const seed = (await accountOf(c)) ? await s.publicSeed(owner) : null;
  const boards = seed ? upsertLeaderboardStatements(s, owner, seed, lang, resolved.state, now, resolved.state.seq) : [upsertGuestLevelStatement(s, owner, lang, resolved.state, now)];
  return [...saved, ...boards, ...practiceBoardStatements(s, owner, lang, { markAll: false, flagged: resolved.state.top.flagged })];
}

/** what the world shows of the lesson: a firework by its speed against the usual one before it, a burst for a newly opened letter */
function celebrationStatements(s: Store, done: Done, before: Parameters<typeof lessonFirework>[1], nowDate: Date): D1PreparedStatement[] {
  const out: D1PreparedStatement[] = [];
  const firework = lessonFirework(done.record, before);
  if (firework) {
    // D202: the public presence feed shows only a 5 s step, not the moment a lesson ended; the cooldown is then about 15 s (10-20 s)
    const seen = Math.floor(nowDate.getTime() / 5000) * 5000;
    out.push(s.prepare(WORLD_FIREWORK_INSERT_SQL, firework, seen, seen - WORLD_LESSON_FIREWORK_COOLDOWN_MS));
  }
  if (done.result.newKeys.length) {
    out.push(s.prepare(
      `INSERT INTO world_celebrations(kind, seen_ms) VALUES ('letter', ?1)
       ON CONFLICT(kind) DO UPDATE SET seen_ms = excluded.seen_ms
       WHERE excluded.seen_ms > world_celebrations.seen_ms`, Math.floor(nowDate.getTime() / 10000) * 10000,
    ));
  }
  return out;
}

/** a change of the training settings worth offering after this lesson, looked for after the first lessons with the same settings and then now and then */
function recommendationOf(c: Context<AppEnv>, id: string, lang: TypingLanguage, values: ReturnType<typeof parseSettings>, settingsRow: Parameters<typeof trainingFreshAfter>[0], resolved: Resolved, done: Done): ReturnType<typeof recommendTraining> {
  const settings = settingsForLayout(values, lang);
  const evidence = resolved.state.training;
  const configuration = trainingConfiguration(settings);
  const since = trainingFreshAfter(settingsRow, lang);
  const samples = evidence.recent.filter((sample) => (sample.startedAt ?? "") >= since);
  const sameConfiguration = samples.slice(samples.findLastIndex((sample) => sample.configuration !== configuration) + 1).length;
  return !resolved.rebuilding && !c.get("mergeBusy") && c.env.TRAINING_RECOMMENDATIONS !== "0"
    && values.trainingRecommendations !== false && (values.typingLanguage ?? "en") === lang && sameConfiguration >= TRAINING_POLICY.initial
    && (sameConfiguration <= 5 || evidence.count % TRAINING_POLICY.periodic === 0)
    ? recommendTraining(samples, settings, configuration, {
      lang, alphabet: keyData(lang).letterOrder, complete: done.result.nextKey.letter === null,
      unlockBestCpm: Object.fromEntries(done.result.nextKey.keys.map((key) => [key.letter, key.cpm])),
    }, id) : null;
}

export function completeRoute(app: Hono<AppEnv>, deps: Deps): void {
  app.post("/api/v1/keys/:id/complete", async (c) => {
    const s = c.get("store");
    const id = c.req.param("id");
    c.set("lessonSaveStage", "body");
    const req = await bodyOf(c, TypingKeysCompleteRequestSchema);
    c.set("lessonSaveStage", "timezone");
    const timeZone = zone(req.timezone);
    const parts = { rings: true, pairs: true, report: true };
    // a second attempt only when the first was refused because a rebuild of the state finished meanwhile (the lesson is still active): one this
    // request saw, or one that began and finished (a merge) between its read and its write
    for (let attempt = 0; ; attempt++) {
      c.set("lessonSaveStage", "lookup");
      // one round trip: the lesson (of this owner only), the settings, the owner's state and the latest completed lesson (consistency check)
      // today's active time over all layouts, for the daily goal and the minute marks after the lesson
      const today = localDateIn(timeZone, deps.now());
      const { owner, results: [found, settingsRows, stateRows, latest, todayRows] } = await readBatch(c, (o) => [lessonStatement(s, o, id), settingsStatement(s, o), stateStatement(s, o, { pick: "lesson", id }, parts), latestCompletedStatement(s, o, { pick: "lesson", id }), dayActiveStatement(s, o, today)]);
      if (!owner) throw lessonNotFound();
      const row = found!.results[0];
      if (!row) throw lessonNotFound();
      if (row.status === "completed") return c.json(await replay(c, id, stateRows!.results[0]));
      if (row.status !== "active") throw new ApiError(409, "LESSON_NOT_ACTIVE", "The lesson is already finished");
      const nowDate = deps.now();
      const now = nowDate.toISOString();
      // the lesson's own language, whatever the settings say by now
      const lang = row.lang as TypingLanguage;
      c.set("lessonSaveStage", "rebuild");
      const resolved = await resolveState(s, owner, lang, stateRows!.results[0], parts, now, deps.rebuild, latest!.results[0] ? String(latest!.results[0].id) : null);
      const active = activeOf(row);
      c.set("lessonSaveStage", "validation");
      const values = parseSettings(settingsRows!.results);
      const settings = settingsForLayout(values, lang);
      await recoverReportedOpen(resolved.state, stateRows!.results[0]);
      const issued = { ...settings, ...issuedTrainingTargets(active.practiceConfig) };
      const previousPractice = resolved.rebuilding ? null : {
        charsCorrectTotal: resolved.state.charsCorrectTotal,
        activeMsTotal: resolved.state.activeMsTotal,
      };
      const done = rules(() => completeLessonFrom(keyData(lang), issued, resolved.state, active, req, nowDate.getTime(), timeZone));
      c.set("lessonSaveStage", "report");
      // TypeWorld points (D126): the issued text's length, in the same atomic batch as the XP row, so a replay never pays twice
      const statements = [completeLessonStatement(s, owner, done.record, done.localDay), insertXpStatement(s, owner, deps.newId(), id, done.xp, done.record.endedAt, TYPING_KEYS_XP_VERSION), ...worldAwardStatements(s, owner, lessonText(active.tokens).length, now), ...communityQueueStatements(s, owner, lessonText(active.tokens).length, now)];
      // totals of a state still being rebuilt are partial: no records or milestones from them
      if (resolved.rebuilding) delete done.result.highlights;
      else if (done.result.highlights && done.localDay === today) done.result.highlights.todayActiveMs = Number(todayRows!.results[0]?.ms ?? 0) + done.record.activeMs;
      statements.push(...(await stateStatements(c, owner, lang, id, resolved, done, now)));
      // the sign-in reminder (SPEC 6.2): a GUEST reaching its 5th or 10th completed lesson, once; the shown bit is set in the same batch and
      // only the batch that changed it carries "remind" (an account never matches, a rebuild under way counts nothing, a replay returns the stored report)
      // the event of a tracked owner (D204), after the lesson and the state in this batch
      if (eventsOn(c.env)) statements.push(lessonCompletedStatement(s, owner, id, done.localDay, now));
      const bit = resolved.rebuilding ? null : resolved.state.lessonsDone === 5 ? 1 : resolved.state.lessonsDone === 10 ? 2 : null;
      const reminderIndex = statements.length;
      if (bit) statements.push(reminderStatement(s, owner, bit));
      const candidate = recommendationOf(c, id, lang, values, settingsRows!.results[0], resolved, done);
      statements.push(...celebrationStatements(s, done, previousPractice, nowDate));
      const claimed = candidate ? claimRecommendation(s, owner, settingsRows!.results[0], candidate, now) : null;
      if (claimed) statements.push(claimed.statement);
      let results: Awaited<ReturnType<Store["batch"]>>;
      try {
        c.set("lessonSaveStage", "write");
        results = await s.batch(statements);
      } catch (e) {
        // Read back to tell a concurrent finish from a failed write while the lesson is still active.
        c.set("lessonSaveStage", "write-readback");
        const [again, st] = await s.batch([lessonStatement(s, owner, id), stateStatement(s, owner, { pick: "lesson", id }, { rings: false, pairs: false, report: true })]);
        const status = again!.results[0]?.status;
        if (status === "active" && attempt === 0 && (resolved.rebuilding || /owner_state:/.test(String(e)))) continue;
        c.set("lessonSaveStage", "write");
        if (status === "active") throw e;
        if (status !== "completed") throw new ApiError(409, "LESSON_NOT_ACTIVE", "The lesson is already finished");
        return c.json(await replay(c, id, st!.results[0]));
      }
      // the events go out after the response (waitUntil); a failure stays in the outbox
      await deliverAfter(c);
      // D168: on a developer's machine no Cron Trigger runs, so the shared monument takes the lesson right away (never in production or tests)
      if (c.env.APP_ENV === "development") {
        try {
          c.executionCtx.waitUntil(runCommunity(new Store(c.env.DB, c.env), new Date()).catch(() => undefined));
        } catch {
          // no execution context
        }
      }
      const remind = bit && results[reminderIndex]!.meta.changes === 1 ? (bit === 1 ? 5 : 10) : undefined;
      return c.json({ ...done.result, ...(remind ? { remind } : {}), ...(claimed && results.at(-1)!.meta.changes ? { recommendation: claimed.offer } : {}) });
    }
  });
}
