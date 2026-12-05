import { TYPING_LANGUAGES, layoutRecord, DEFAULT_GOAL_WPM, settingsForLayout, type RecommendationAction, type TrainingRecommendation, type TrainingTargets, type TypingLanguage, type TypingSettings } from "@typeguru/contracts";
import { trainingConfiguration, TRAINING_POLICY } from "@typeguru/core";
import type { Store } from "./store.js";

type SettingsRow = Record<string, unknown> | undefined;
type Answer = "apply" | "dismiss" | "disable";
interface RecommendationState {
  offer?: TrainingRecommendation;
  revision?: string;
  at?: number;
  answer?: Answer;
  suppressed?: Partial<Record<TypingLanguage, Record<string, number>>>;
  freshAfter?: Partial<Record<TypingLanguage, string>>;
}

export const settingsRevision = (row: SettingsRow): string | null => row ? String(row.revision) : null;

function recommendationState(row: SettingsRow): RecommendationState {
  return row ? JSON.parse(String(row.recommendation_json)) as RecommendationState : {};
}

export function mergeSettings(current: TypingSettings, patch: TypingSettings): TypingSettings {
  const next = { ...current, ...patch };
  if (patch.trainingTargets) {
    next.trainingTargets = { ...current.trainingTargets };
    for (const lang of TYPING_LANGUAGES) {
      const change = patch.trainingTargets[lang];
      if (change) next.trainingTargets[lang] = { ...current.trainingTargets?.[lang], ...change };
    }
  }
  return next;
}

const OWNER_AVAILABLE = "EXISTS (SELECT 1 FROM owners WHERE id = ?1 AND deleting_at IS NULL AND merged_into IS NULL)";

export const trainingFreshAfter = (row: SettingsRow, lang: TypingLanguage): string => recommendationState(row).freshAfter?.[lang] ?? "";

export function updatePracticeSettings(s: Store, owner: string, current: TypingSettings, settings: TypingSettings, row: SettingsRow, now: string): D1PreparedStatement {
  if (!row) return s.prepare(`INSERT OR IGNORE INTO owner_settings(owner_id, json, updated_at) SELECT ?1, ?2, ?3 WHERE ${OWNER_AVAILABLE}`, owner, JSON.stringify(settings), now);
  const freshAfter = Object.fromEntries(TYPING_LANGUAGES.filter((lang) =>
    trainingConfiguration(settingsForLayout(current, lang)) !== trainingConfiguration(settingsForLayout(settings, lang))).map((lang) => [lang, now]));
  if (current.trainingRecommendations === false && settings.trainingRecommendations !== false) Object.assign(freshAfter, layoutRecord(() => now));
  return s.prepare(`UPDATE owner_settings SET json = ?2, updated_at = ?3, revision = revision + 1,
    recommendation_json = json_patch(recommendation_json, ?5) WHERE owner_id = ?1 AND revision = ?4 AND ${OWNER_AVAILABLE}`,
    owner, JSON.stringify(settings), now, Number(row.revision), JSON.stringify({ freshAfter }));
}

const qualifiedTotal = `(SELECT COALESCE(SUM(COALESCE(json_extract(state_json, '$.q'), 0)), 0) FROM owner_state WHERE owner_id = ?1 AND rebuild_cursor IS NULL)`;

function settingKey(change: TrainingRecommendation["changes"][number]): string {
  return `${change.field}:${change.current}:${change.proposed > change.current ? "higher" : "lower"}`;
}

/** Part of the completion batch. Only the writer that claims the proposal exposes it to the browser. */
export function claimRecommendation(s: Store, owner: string, row: SettingsRow, recommendation: TrainingRecommendation, now: string) {
  const state = recommendationState(row);
  let changes = recommendation.changes.filter((change) => {
    const rejected = state.suppressed?.[recommendation.lang]?.[settingKey(change)];
    return rejected === undefined || (change.field !== "typingKeysMinAccuracy" && Math.abs(rejected - change.proposed) >= TRAINING_POLICY.minChange);
  });
  if (recommendation.unlockWpm !== undefined) {
    const originalGoal = recommendation.changes.find((change) => change.field === "typingKeysGoalWpm");
    const target = changes.find((change) => change.field === "typingKeysTargetWpm");
    if (!changes.some((change) => change.field === "typingKeysGoalWpm")) {
      if (target && originalGoal && target.proposed >= originalGoal.current) changes = changes.filter((change) => change !== target);
    } else if (!target) {
      const unlock = recommendation.unlockWpm;
      changes = changes.flatMap((change) => {
        if (change.field !== "typingKeysGoalWpm") return [change];
        const options = (change.options ?? [change.proposed]).filter((value) => value > unlock);
        return options.length ? [{ ...change, proposed: options[0]!, options }] : [];
      });
    }
  }
  if (!changes.length) return null;
  const offer = { ...recommendation, changes };
  const next: RecommendationState = { offer, revision: settingsRevision(row) ?? "0", suppressed: state.suppressed, freshAfter: state.freshAfter };
  const cooldown = state.answer === "dismiss" || state.answer === "disable" ? TRAINING_POLICY.dismissed : TRAINING_POLICY.accepted;
  const previous = state.at ?? -TRAINING_POLICY.dismissed;
  const statement = !row
    ? s.prepare(`INSERT OR IGNORE INTO owner_settings(owner_id, json, updated_at, recommendation_json)
        SELECT ?1, '{}', ?2, json_set(?3, '$.at', ${qualifiedTotal}) WHERE ${OWNER_AVAILABLE}`, owner, now, JSON.stringify(next))
    : s.prepare(`UPDATE owner_settings SET recommendation_json = json_set(?2, '$.at', ${qualifiedTotal})
        WHERE owner_id = ?1 AND revision = ?3 AND recommendation_json = ?4 AND ${qualifiedTotal} >= ?5 AND ${OWNER_AVAILABLE}`,
        owner, JSON.stringify(next), Number(row.revision), row.recommendation_json, previous + cooldown);
  return { offer, statement };
}

/** The proposal and its selected fields come from the stored claim, with a guarded update for changes made in another tab. */
export function answerRecommendation(s: Store, owner: string, row: SettingsRow, current: TypingSettings, input: RecommendationAction, now: string) {
  if (!row) return null;
  const state = recommendationState(row);
  const offer = state.offer;
  if (!offer || offer.lessonId !== input.lessonId || state.answer || state.revision !== settingsRevision(row) || offer.policy !== TRAINING_POLICY.version) return null;
  const selected = input.action === "apply" ? new Set(input.fields) : new Set<string>();
  const changes = offer.changes.filter((change) => selected.has(change.field));
  if (input.action === "apply" && (selected.size === 0 || changes.length !== selected.size || current.trainingRecommendations === false)) return null;
  const goalChange = changes.find((change) => change.field === "typingKeysGoalWpm");
  if (input.goalWpm !== undefined && !goalChange?.options?.includes(input.goalWpm)) return null;
  const patch: TrainingTargets = {};
  for (const change of changes) patch[change.field] = change.field === "typingKeysGoalWpm" ? input.goalWpm ?? change.proposed : change.proposed;
  const settings = input.action === "disable" ? { ...current, trainingRecommendations: false }
    : input.action === "apply" ? mergeSettings(current, { trainingTargets: { [offer.lang]: patch } }) : current;
  const effective = settingsForLayout(settings, offer.lang);
  if (offer.unlockWpm !== undefined && (patch.typingKeysTargetWpm !== undefined || patch.typingKeysGoalWpm !== undefined)
    && (effective.typingKeysTargetWpm ?? 40) >= (effective.typingKeysGoalWpm ?? DEFAULT_GOAL_WPM)) return null;
  const suppressed = { ...state.suppressed?.[offer.lang] };
  for (const change of offer.changes) if (!selected.has(change.field)) suppressed[settingKey(change)] = change.proposed;
  const next: RecommendationState = { ...state, answer: input.action, suppressed: { ...state.suppressed, [offer.lang]: Object.fromEntries(Object.entries(suppressed).slice(-40)) },
    ...(input.action === "apply" ? { freshAfter: { ...state.freshAfter, [offer.lang]: now } } : {}) };
  return s.prepare(`UPDATE owner_settings SET json = ?2, updated_at = ?3, revision = revision + ?4, recommendation_json = ?5
    WHERE owner_id = ?1 AND revision = ?6 AND recommendation_json = ?7 AND ${OWNER_AVAILABLE}
    AND (?8 = 0 OR (COALESCE(json_extract(json, '$.typingLanguage'), 'en') = ?9
      AND EXISTS (SELECT 1 FROM owner_state WHERE owner_id = ?1 AND lang = ?9 AND rebuild_cursor IS NULL AND last_lesson_id = ?10)
      AND NOT EXISTS (SELECT 1 FROM key_lessons WHERE owner_id = ?1 AND status = 'active')))`,
    owner, JSON.stringify(settings), now, Number(input.action !== "dismiss"), JSON.stringify(next), Number(row.revision), row.recommendation_json,
    Number(input.action === "apply"), offer.lang, offer.lessonId);
}
