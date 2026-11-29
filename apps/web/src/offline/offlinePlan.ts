import type { TypingKeysStartResponse } from "@typeguru/contracts";
import { lastKeys } from "./lastKeys";

/** the prefix of an offline lesson id: the server never sees one, and it is never queued */
export const OFFLINE_PREFIX = "offline-";

/**
 * A practice lesson made in the browser from the last known open keys (packages/core, loaded lazily). Without known keys it is the first
 * lesson of a new learner. It is marked offline: not saved, no XP, never enters the unsaved-results queue.
 */
export async function makeOfflinePlan(): Promise<TypingKeysStartResponse> {
  const last = lastKeys();
  const lang = last?.lang ?? "en";
  const [{ default: data }, { offlineLessonTokens, emptyState, planLessonFrom }] = await Promise.all([lang === "ru" ? import("./keyDataRu") : import("./keyData"), import("@typeguru/core")]);
  const id = `${OFFLINE_PREFIX}${Date.now().toString(36)}`;
  if (!last) {
    const plan = planLessonFrom(data, {}, emptyState(), Math.random);
    return { lessonId: id, ...plan.start, lang };
  }
  return {
    lessonId: id,
    lang,
    lessonNumber: last.lessonNumber,
    targetCpm: last.targetCpm,
    goalCpm: last.goalCpm,
    keys: last.keys,
    tokens: offlineLessonTokens(data, last.open, last.focused, Math.random),
  };
}

export const isOfflineLesson = (lessonId: string): boolean => lessonId.startsWith(OFFLINE_PREFIX);
