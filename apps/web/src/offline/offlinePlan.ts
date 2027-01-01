import type { TypingKeysStartResponse, TypingLanguage } from "@typeguru/contracts";
import { lastKeys } from "./lastKeys";

/** the prefix of an offline lesson id: the server never sees one, and it is never queued */
const OFFLINE_PREFIX = "offline-";
const loadData = {
  en: () => import("./keyData"),
  ru: () => import("./keyDataRu"),
  es: () => import("./keyDataEs"),
  de: () => import("./keyDataDe"),
  fr: () => import("./keyDataFr"),
  pt: () => import("./keyDataPt"),
} satisfies Record<TypingLanguage, () => Promise<{ default: import("@typeguru/core").KeyData }>>;

/**
 * A practice lesson made in the browser from the last known open keys (packages/core, loaded lazily). Without known keys it is the first
 * lesson of a new learner, in the language of the page it began on (/ru/). It is marked offline: not saved, no XP, never enters the
 * unsaved-results queue.
 */
export async function makeOfflinePlan(pageLang: TypingLanguage | null = null): Promise<TypingKeysStartResponse> {
  const last = lastKeys();
  const lang = last?.lang ?? pageLang ?? "en";
  const [{ default: data }, { offlineLessonTokens, emptyState, minKeyLessons, planLessonFrom }] = await Promise.all([(loadData[lang] ?? loadData.en)(), import("./offlineCore")]);
  const id = `${OFFLINE_PREFIX}${Date.now().toString(36)}`;
  if (!last) {
    const plan = planLessonFrom(data, {}, emptyState(), Math.random);
    return { lessonId: id, ...plan.start, lang };
  }
  let { keys, focused } = last;
  if (keys.some((key) => key.speedReady === undefined)) {
    const open = new Set(last.open);
    const minimum = minKeyLessons(open.size);
    const pace = (key: (typeof keys)[number]) => {
      const ratio = (key.cpm ?? 0) / last.targetCpm;
      return Math.min(ratio, key.lessons < minimum ? 0.99 : 1);
    };
    const score = (key: (typeof keys)[number]) => 0.8 * pace(key) + 0.2 * (1 - (key.errorRate ?? 0));
    const available = keys.filter((key) => open.has(key.letter));
    if (available.some((key) => pace(key) < 1)) {
      focused = available.sort((a, b) => score(a) - score(b))[0]?.letter ?? null;
    }
    // Older plans have rounded speeds and no exact verdict. Drop the old best-based colour.
    keys = keys.map((key) => ({ ...key, focused: key.letter === focused, goalReadiness: undefined }));
  }
  return {
    lessonId: id,
    lang,
    lessonNumber: last.lessonNumber,
    targetCpm: last.targetCpm,
    goalCpm: last.goalCpm,
    keys,
    tokens: offlineLessonTokens(data, last.open, focused, Math.random),
  };
}

