import type { Context, Hono } from "hono";
import { settingsForLayout, StatsDaysSchema, TypingLanguageSchema, type TypingLanguage } from "@typeguru/contracts";
import { emptyState, STATS_LESSONS, statsFrom, windowStart } from "@typeguru/core";
import { zone } from "./appRequest.js";
import { ApiError } from "../errors.js";
import { keyData } from "../keyData.js";
import { readBatch } from "../owner.js";
import { resolveState } from "../ownerState.js";
import { recoverReportedOpen } from "../packReport.js";
import { englishFirst, dailyOf, dailyWindowStatement, latestFinishedStatement, parseSettings, practisedStatement, recordOf, settingsStatement, stateStatement } from "../store.js";
import type { AppEnv, Deps } from "../types.js";

/** The statistics page of an owner, for one layout and a window of days. */

function statsQuery(c: Context<AppEnv>): { days: number | null; timezone: string } {
  const raw = c.req.query("days");
  const parsed = raw === undefined ? ({ success: true, data: "all" } as const) : StatsDaysSchema.safeParse(raw);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Query is invalid");
  return { days: parsed.data === "all" ? null : Number(parsed.data), timezone: zone(c.req.query("timezone")) };
}

export function statsRoutes(app: Hono<AppEnv>, deps: Deps): void {
  app.get("/api/v1/stats", async (c) => {
    const s = c.get("store");
    const q = statsQuery(c);
    const now = deps.now();
    const input = { days: q.days, timezone: q.timezone, now };
    const parts = { rings: true, pairs: true, legacyReport: true };
    const from = windowStart(q.days, q.timezone, now);
    const asked = TypingLanguageSchema.safeParse(c.req.query("lang"));
    const wanted = asked.success ? asked.data : null;
    const ref = { pick: "practised", wanted } as const;
    const { owner, results: [settings, stateRows, latest, dailyRows, used] } = await readBatch(c, (o) => [settingsStatement(s, o), stateStatement(s, o, ref, parts), latestFinishedStatement(s, o, ref), dailyWindowStatement(s, o, ref, from), practisedStatement(s, o)]);
    if (!owner) return c.json({ ...statsFrom(keyData(wanted ?? "en"), {}, { state: emptyState(), recent: [], daily: null, rebuilding: false }, input), language: wanted ?? "en", languages: [] });
    // English first, as in the queries
    const languages = used!.results.map((r) => r.lang as TypingLanguage).sort(englishFirst);
    // the same choice as the queries made: what was asked, else what is practised (English first), else English
    const language: TypingLanguage = wanted ?? languages[0] ?? "en";
    const resolved = await resolveState(s, owner, language, stateRows!.results[0], parts, now.toISOString(), deps.rebuild);
    const { state } = resolved;
    await recoverReportedOpen(state, stateRows!.results[0]);
    let daily: Array<Record<string, unknown>> | null = state.lessonsDone + state.interrupted > STATS_LESSONS ? dailyRows!.results : null;
    // the state was rebuilt a step further just now: the daily rows read before are not in step with it
    if (resolved.changed && daily) daily = (await s.batch([dailyWindowStatement(s, owner, language, from)]))[0]!.results;
    const recent = latest!.results.map(recordOf).reverse();
    return c.json({ ...statsFrom(keyData(language), settingsForLayout(parseSettings(settings!.results), language), { state, recent, daily: daily ? daily.map(dailyOf) : null, rebuilding: resolved.rebuilding || c.get("mergeBusy") === true }, input), language, languages });
  });
}
