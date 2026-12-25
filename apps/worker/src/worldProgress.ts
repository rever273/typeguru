import { unlockProgress, type UnlockProgress } from "@typeguru/core";
import { n, type Row } from "./routes/rows.js";

/**
 * D167: the learned letters (the most open in any layout: the most open in one lesson, or the letters ever opened) and the completed
 * practice lessons of all layouts, from the derived owner state (one row per layout). The Test mode keeps its own table and counts for neither.
 * While the state is being rebuilt the figures of before the rebuild ($.f, OwnerState.before) stand until the folded ones pass them: no
 * achievement closes again meanwhile.
 * D172: with the bests and the characters of each layout, for the achievements (unlockProgress folds the rows).
 */
export const PROGRESS_SQL =
  "SELECT lang, MAX(COALESCE(json_extract(state_json, '$.m'), 0), COALESCE(json_array_length(state_json, '$.o'), 0)) AS letters, MAX(lessons_done, COALESCE(json_extract(state_json, '$.f[0]'), 0)) AS lessons, MAX(COALESCE(best_wpm, 0), COALESCE(json_extract(state_json, '$.f[1]'), 0)) AS best_wpm, MAX(COALESCE(best_accuracy, 0), COALESCE(json_extract(state_json, '$.f[2]'), 0)) AS best_accuracy, MAX(COALESCE(best_streak, 0), COALESCE(json_extract(state_json, '$.f[3]'), 0)) AS best_streak, MAX(chars_total, COALESCE(json_extract(state_json, '$.f[4]'), 0)) AS chars_total FROM owner_state WHERE owner_id = ?1";
export const progressOf = (rows: Array<Row> | undefined): UnlockProgress =>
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
