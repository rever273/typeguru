/**
 * The figures of the Top boards (TG_006, D68-D72) kept in the owner's state, so a finished lesson updates them without reading history:
 * a ring of the owner's last TOP_WINDOW qualifying lessons (completed, at least TOP_MIN_OPEN keys open), and the best Speed window and the best
 * Accuracy window seen so far. A window is the mean of the ring when it is full. Pure: the same reducer runs for every new lesson and for a rebuild.
 */

/** lessons in a window, keys that must be open for a lesson to qualify, and the speed a window needs for the Accuracy board */
export const TOP_WINDOW = 10;
export const TOP_MIN_OPEN = 13;
export const TOP_ACCURACY_MIN_WPM = 30;
/** the anomaly guard (D72): a window above this mean speed, or a lesson whose keys are mostly faster than this many ms on average, hides the row */
export const TOP_MAX_WPM = 200;
export const TOP_MIN_KEY_MS = 40;
/** the version of these rules, stored in the state's rules through STATE_FORMAT_VERSION */
export const TOP_RULES_VERSION = "top-v1";

export interface TopSample {
  wpm: number;
  /** percent */
  acc: number;
  open: number;
  /** ISO time the lesson ended */
  at: string;
}

/** a window: mean speed and accuracy of its lessons; open keys and time of the LAST lesson of the window */
export type TopWindow = TopSample;

export interface TopState {
  ring: TopSample[];
  speed: TopWindow | null;
  accuracy: TopWindow | null;
  /** when the XP total reached its current value (the end of the latest lesson that paid XP) */
  xpReachedAt: string | null;
  /** an anomaly was seen: the row is hidden from the boards (practice is never blocked) */
  flagged: boolean;
}

export const emptyTop = (): TopState => ({ ring: [], speed: null, accuracy: null, xpReachedAt: null, flagged: false });

/** Speed board order: speed, then accuracy; strictly better only (an equal window keeps the earlier one) */
export const betterSpeed = (a: TopWindow, b: TopWindow | null): boolean => b === null || a.wpm > b.wpm || (a.wpm === b.wpm && a.acc > b.acc);
/** Accuracy board order: accuracy, then speed */
export const betterAccuracy = (a: TopWindow, b: TopWindow | null): boolean => b === null || a.acc > b.acc || (a.acc === b.acc && a.wpm > b.wpm);

export const windowOf = (ring: readonly TopSample[]): TopWindow => {
  let w = 0, a = 0;
  for (const s of ring) {
    w += s.wpm;
    a += s.acc;
  }
  const last = ring[ring.length - 1]!;
  return { wpm: w / ring.length, acc: a / ring.length, open: last.open, at: last.at };
};

/** a lesson whose keys are mostly (more than half, at least five timed keys) faster on average than TOP_MIN_KEY_MS is not human typing */
export function implausibleKeys(letters: ReadonlyArray<{ meanMs: number }>): boolean {
  const timed = letters.filter((l) => l.meanMs > 0);
  return timed.length >= 5 && timed.filter((l) => l.meanMs < TOP_MIN_KEY_MS).length * 2 > timed.length;
}

/** folds one COMPLETED lesson in (mutates `top`); `xp` is what it paid */
export function foldTop(top: TopState, lesson: { wpm: number; acc: number | null; open: number; at: string; xp: number; letters: ReadonlyArray<{ meanMs: number }> }): TopState {
  if (lesson.xp > 0) top.xpReachedAt = lesson.at;
  if (implausibleKeys(lesson.letters)) top.flagged = true;
  if (lesson.open < TOP_MIN_OPEN || lesson.acc === null) return top;
  top.ring.push({ wpm: lesson.wpm, acc: lesson.acc, open: lesson.open, at: lesson.at });
  if (top.ring.length > TOP_WINDOW) top.ring.shift();
  if (top.ring.length < TOP_WINDOW) return top;
  const w = windowOf(top.ring);
  if (w.wpm > TOP_MAX_WPM) top.flagged = true;
  if (betterSpeed(w, top.speed)) top.speed = w;
  if (w.wpm >= TOP_ACCURACY_MIN_WPM && betterAccuracy(w, top.accuracy)) top.accuracy = w;
  return top;
}
