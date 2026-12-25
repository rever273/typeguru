import type { Hono } from "hono";
import { settingsForLayout, TypingAbortRequestSchema, type TypingLanguage } from "@typeguru/contracts";
import { abortCounters, emptyState, keysOverviewFrom, planLessonFrom, trainingConfiguration } from "@typeguru/core";
import { bodyOf, checkLayoutOn, rules } from "./appRequest.js";
import { ApiError } from "../errors.js";
import { deliverAfter, eventsOn, practiceStartedStatement } from "../events.js";
import { keyData } from "../keyData.js";
import { lessonNotFound } from "./lessonComplete.js";
import { ownerTag } from "../merge.js";
import { readBatch } from "../owner.js";
import { resolveState } from "../ownerState.js";
import { writeBatch } from "./ownerWrites.js";
import { recoverReportedOpen } from "../packReport.js";
import { abortLessonStatement, activeOf, ensureOwnerStatement, insertLessonStatement, interruptActiveStatement, latestCompletedStatement, lessonStatement, newStateStatement, parseSettings, settingsStatement, stateStatement } from "../store.js";
import type { AppEnv, Deps } from "../types.js";

/** The Key Builder: its overview, the start of a lesson and a lesson given up (a finished one: lessonComplete.ts). */
export function lessonRoutes(app: Hono<AppEnv>, deps: Deps): void {
  app.get("/api/v1/keys/overview", async (c) => {
    const s = c.get("store");
    const parts = { rings: false, pairs: false, legacyReport: true };
    const { owner, results } = await readBatch(c, (o) => [settingsStatement(s, o), stateStatement(s, o, { pick: "settings" }, parts)]);
    if (!owner) return c.json(keysOverviewFrom(keyData(), {}, emptyState()));
    const [settings, stateRows] = results;
    const values = parseSettings(settings!.results);
    const lang = (stateRows!.results[0]?.lang as TypingLanguage | undefined) ?? values.typingLanguage ?? "en";
    const { state } = await resolveState(s, owner, lang, stateRows!.results[0], parts, deps.now().toISOString(), deps.rebuild);
    await recoverReportedOpen(state, stateRows!.results[0]);
    return c.json(keysOverviewFrom(keyData(lang), settingsForLayout(values, lang), state));
  });

  app.post("/api/v1/keys/start", async (c) => {
    const s = c.get("store");
    // the rings (speed samples, recent errors, lesson speeds) feed the plan's outlook, the pairs its made-up words; the same one row is read either way
    const parts = { rings: true, pairs: true, report: true };
    const now = deps.now().toISOString();
    const { owner: { id: owner, kind }, results: [settings, stateRows, latest] } = await writeBatch(c, (o) => [settingsStatement(s, o), stateStatement(s, o, { pick: "settings" }, parts), latestCompletedStatement(s, o, { pick: "settings" })]);
    const values = parseSettings(settings!.results);
    const lang = (stateRows!.results[0]?.lang as TypingLanguage | undefined) ?? values.typingLanguage ?? "en";
    checkLayoutOn(c, lang);
    const { state } = await resolveState(s, owner, lang, stateRows!.results[0], parts, now, deps.rebuild, latest!.results[0] ? String(latest!.results[0].id) : null);
    await recoverReportedOpen(state, stateRows!.results[0]);
    const effective = settingsForLayout(values, lang);
    const plan = planLessonFrom(keyData(lang), effective, state, deps.random);
    const id = deps.newId();
    // a new owner gets its (empty) state with the owner row; an existing one is left alone
    await s.batch([ensureOwnerStatement(s, owner, now, kind), newStateStatement(s, owner, lang, emptyState(), now), interruptActiveStatement(s, owner, now), insertLessonStatement(s, owner, { id, lang, targetCpm: plan.targetCpm, open: plan.open, focused: plan.focused, tokens: plan.tokens, startedAt: now, practiceConfig: trainingConfiguration(effective) }), ...(eventsOn(c.env) ? [practiceStartedStatement(s, owner, id, now)] : [])]);
    await deliverAfter(c);
    return c.json({ lessonId: id, ...plan.start, lang, ownerTag: (await ownerTag(c.env, owner)) ?? undefined }, 201);
  });

  app.post("/api/v1/keys/:id/abort", async (c) => {
    const s = c.get("store");
    const body = await bodyOf(c, TypingAbortRequestSchema, true);
    const { owner, results: [found] } = await readBatch(c, (o) => [lessonStatement(s, o, c.req.param("id"))]);
    if (!owner) throw lessonNotFound();
    const row = found!.results[0];
    if (!row) throw lessonNotFound();
    if (row.status !== "active") throw new ApiError(409, "LESSON_NOT_ACTIVE", "The lesson is already finished");
    const now = deps.now();
    const counters = rules(() => abortCounters(activeOf(row), body, now.getTime()));
    // the interruption is counted in the owner's state and day by a trigger, in the same transaction
    const [res] = await s.batch([abortLessonStatement(s, owner, c.req.param("id"), now.toISOString(), counters)]);
    if (res!.meta.changes === 0) throw new ApiError(409, "LESSON_NOT_ACTIVE", "The lesson is already finished");
    return c.json({ status: "interrupted" });
  });
}
