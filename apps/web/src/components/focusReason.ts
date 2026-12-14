import { MIN_KEYS, NEW_KEY_FOCUS_LESSONS } from "@typeguru/core";
import type { TypingKeyState } from "../api";

export interface FocusReason {
  /** a letter opened by progress, in its first lessons: it is the focus for that alone (keys-guided-v8) */
  newLetter: boolean;
  /** the focused key is below the target speed: its own speed, CPM */
  slowCpm: number | null;
  /** lessons the key still needs before its speed counts (fast enough, but seen too rarely) */
  moreLessons: number;
  /** the key's share of wrong presses, when it is why the key is focused */
  errorRate: number | null;
}

/**
 * Why a key is in focus, from the server's figures: speed below the target, errors above the limit, or both. A key that has reached
 * the speed and is still focused was picked for its errors, also when they are within the limit (the limit judges all keys together).
 * `index` is the key's place in the order letters open (a new letter is one past the first MIN_KEYS).
 * Null when there is nothing to tell (no focused key, or a plan without a speed verdict).
 */
export function focusReason(key: TypingKeyState | undefined, targetCpm: number, errorLimit: number, minLessons: number, index = -1): FocusReason | null {
  if (!key || key.speedReady === undefined) return null;
  const newLetter = index >= MIN_KEYS && key.lessons < NEW_KEY_FOCUS_LESSONS;
  const slowCpm = !key.speedReady && key.cpm !== null && key.cpm < targetCpm ? key.cpm : null;
  const moreLessons = !newLetter && !key.speedReady && slowCpm === null ? Math.max(0, minLessons - key.lessons) : 0;
  const errorRate = key.errorRate !== null && key.errorRate > 0 && ((key.speedReady && !newLetter) || key.errorRate > errorLimit + 1e-9) ? key.errorRate : null;
  return !newLetter && slowCpm === null && moreLessons === 0 && errorRate === null ? null : { newLetter, slowCpm, moreLessons, errorRate };
}
