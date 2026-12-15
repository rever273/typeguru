import { unlockProgress, type UnlockProgress } from "@typeguru/core";

const n = (v: unknown): number => Number(v ?? 0);

/**
 * D167: the learned letters (the most open in any layout: the most open in one lesson, or the letters ever opened) and the completed
 * practice lessons of all layouts, from the derived owner state (one row per layout). The Test mode keeps its own table and counts for neither.
 * D172: with the bests and the characters of each layout, for the achievements (unlockProgress folds the rows).
 */
export const PROGRESS_SQL =
  "SELECT lang, MAX(COALESCE(json_extract(state_json, '$.m'), 0), COALESCE(json_array_length(state_json, '$.o'), 0)) AS letters, lessons_done AS lessons, best_wpm, best_accuracy, best_streak, chars_total FROM owner_state WHERE owner_id = ?1";
export const progressOf = (rows: Array<Record<string, unknown>> | undefined): UnlockProgress =>
  unlockProgress(
    (rows ?? []).map((r) => ({
      lang: String(r.lang ?? ""),
      letters: n(r.letters),
      lessons: n(r.lessons),
      bestWpm: n(r.best_wpm),
      bestAccuracy: n(r.best_accuracy),
      bestStreak: n(r.best_streak),
      chars: n(r.chars_total),
    })),
  );
