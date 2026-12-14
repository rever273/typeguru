import type { TypingKeyState } from "../api";

export interface FocusReason {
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
 * Null when there is nothing to tell (no focused key, or a plan without a speed verdict).
 */
export function focusReason(key: TypingKeyState | undefined, targetCpm: number, errorLimit: number, minLessons: number): FocusReason | null {
  if (!key || key.speedReady === undefined) return null;
  const slowCpm = !key.speedReady && key.cpm !== null && key.cpm < targetCpm ? key.cpm : null;
  const moreLessons = !key.speedReady && slowCpm === null ? Math.max(0, minLessons - key.lessons) : 0;
  const errorRate = key.errorRate !== null && key.errorRate > 0 && (key.speedReady || key.errorRate > errorLimit + 1e-9) ? key.errorRate : null;
  return slowCpm === null && moreLessons === 0 && errorRate === null ? null : { slowCpm, moreLessons, errorRate };
}
