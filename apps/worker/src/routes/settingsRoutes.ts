import type { Hono } from "hono";
import { layoutRecord, PracticeSettingsUpdateSchema, type SettingsView, RecommendationActionSchema, settingsForLayout, TypingLanguageSchema, TypingSettingsSchema } from "@typeguru/contracts";
import { currentKeysOf, keyState } from "@typeguru/core";
import { bodyOf } from "./appRequest.js";
import { ApiError } from "../errors.js";
import { keyData } from "../keyData.js";
import { readBatch } from "../owner.js";
import { writeBatch, writeOwner } from "./ownerWrites.js";
import { recoverReportedOpen } from "../packReport.js";
import { ensureOwnerStatement, ownerStatesStatement, parseSettings, saveSettingsStatement, settingsStatement, stateOfRow } from "../store.js";
import { answerRecommendation, mergeSettings, settingsRevision, updatePracticeSettings } from "../trainingSettings.js";
import type { AppEnv, Deps } from "../types.js";

/** The settings of an owner: all of them, the practice ones with their revision, and the answer to a training recommendation. */
export function settingsRoutes(app: Hono<AppEnv>, deps: Deps): void {
  app.get("/api/v1/settings", async (c) => {
    const s = c.get("store");
    const { owner, results } = await readBatch(c, (o) => [settingsStatement(s, o)]);
    return c.json({ values: owner ? parseSettings(results[0]!.results) : {} });
  });

  app.put("/api/v1/settings", async (c) => {
    const s = c.get("store");
    const values = await bodyOf(c, TypingSettingsSchema);
    const owner = await writeOwner(c);
    const now = deps.now().toISOString();
    await s.batch([ensureOwnerStatement(s, owner.id, now, owner.kind), saveSettingsStatement(s, owner.id, values, now)]);
    return c.json({ values });
  });

  app.get("/api/v1/settings/practice", async (c) => {
    const s = c.get("store");
    const parts = { rings: false, pairs: false, report: true };
    const { results } = await readBatch(c, (o) => [settingsStatement(s, o), ownerStatesStatement(s, o, parts)]);
    const values = parseSettings(results[0]?.results ?? []);
    const alphabetComplete = layoutRecord<boolean>(() => false);
    // the keys of every layout practised so far, for the drawn keyboard of the settings: from the states read here anyway
    const progress: NonNullable<SettingsView["progress"]> = {};
    await Promise.all((results[1]?.results ?? []).map(async (row) => {
      const lang = TypingLanguageSchema.safeParse(row.lang);
      if (!lang.success) return;
      const resolved = stateOfRow(row, parts);
      await recoverReportedOpen(resolved.state, row);
      if (!resolved.current || resolved.rebuildCursor !== null) return;
      const { keys, target, goal, minAccuracy } = currentKeysOf(keyData(lang.data), settingsForLayout(values, lang.data), resolved.state);
      alphabetComplete[lang.data] = keys.every((key) => key.open);
      progress[lang.data] = { keys: keys.map((key) => keyState(key, goal, minAccuracy)), targetCpm: target, goalCpm: goal };
    }));
    return c.json({ values, revision: settingsRevision(results[0]?.results[0]), alphabetComplete, progress });
  });

  app.put("/api/v1/settings/practice", async (c) => {
    const s = c.get("store");
    const patch = await bodyOf(c, PracticeSettingsUpdateSchema);
    const { owner: { id, kind }, results: [found] } = await writeBatch(c, (o) => [settingsStatement(s, o)]);
    const write = async (rows: typeof found): Promise<Response | null> => {
      const row = rows!.results[0];
      if (!patch.last && settingsRevision(row) !== patch.revision) return null;
      const now = deps.now().toISOString();
      const current = parseSettings(rows!.results);
      const values = mergeSettings(current, patch.values);
      const [, written] = await s.batch([ensureOwnerStatement(s, id, now, kind), updatePracticeSettings(s, id, current, values, row, now)]);
      return written!.meta.changes ? c.json({ values, revision: String(row ? Number(row.revision) + 1 : 0) }) : null;
    };
    // the change before the last one of a closing page may be written at this very moment: once more on top of it
    const done = (await write(found)) ?? (patch.last ? await write((await s.batch([settingsStatement(s, id)]))[0]) : null);
    if (!done) throw new ApiError(409, "SETTINGS_CHANGED", "Settings changed in another tab");
    return done;
  });

  app.post("/api/v1/settings/recommendation", async (c) => {
    const request = await bodyOf(c, RecommendationActionSchema);
    if (request.action === "apply" && c.env.TRAINING_RECOMMENDATIONS === "0") throw new ApiError(409, "SETTINGS_CHANGED", "This recommendation no longer applies");
    const s = c.get("store");
    const { owner, results: [found] } = await readBatch(c, (o) => [settingsStatement(s, o)]);
    const statement = owner && answerRecommendation(s, owner, found!.results[0], parseSettings(found!.results), request, deps.now().toISOString());
    if (!statement || !(await s.batch([statement]))[0]!.meta.changes) throw new ApiError(409, "SETTINGS_CHANGED", "This recommendation no longer applies");
    return c.json({ applied: true });
  });
}
