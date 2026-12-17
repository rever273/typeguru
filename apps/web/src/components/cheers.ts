/**
 * The encouragement shown after a lesson: which achievements it earned, and the small store the toasts are shown from. It only reads what
 * the server answered; nothing here is saved.
 */
import type { TypingKeysResult } from "@typeguru/contracts";

export type CheerKind = "key" | "record" | "accuracy" | "level" | "milestone" | "goal" | "world";

export interface Cheer {
  kind: CheerKind;
  icon: string;
  /** a key under `cheers` in the locales, with its values (numbers are formatted by the toast) */
  text:
    | "newKey"
    | "speedRecord"
    | "flawless"
    | "accuracyRecord"
    | "faster"
    | "chars"
    | "firstLesson"
    | "lessons"
    | "today"
    | "level"
    | "dailyGoal"
    | "beginnerTypist"
    | "beginnerAboveAverage"
    | "beginnerStart"
    | "beginnerAccurate"
    | "beginnerQuick"
    | "beginnerFaster"
    | "beginnerHabit"
    | "worldInvite"
    | "worldInviteGuest";
  values?: Record<string, string | number>;
  /** a click on the toast opens this page */
  to?: string;
  /** how long it stays, when longer than usual */
  ms?: number;
  homeOffer?: { guest: boolean; preview?: boolean };
}

export const CHAR_MILESTONES = [1000, 2500, 5000, 10_000, 25_000, 50_000, 100_000, 250_000, 500_000, 1_000_000] as const;
const LESSON_MILESTONES = [10, 25, 50, 100, 250, 500, 1000];
const TODAY_MILESTONES = [5, 10, 20];
/** before this many lessons a "record" or a leap against the previous one says nothing */
const RECORD_FROM_LESSON = 4;
const FASTER_BY = 1.25;
/** the first lessons get warm words of their own: a newcomer decides in them whether to come back */
export const BEGINNER_LESSONS = 3;

/**
 * How much a cheer matters: 1 is news about the learner's progress (a new letter, a record, a level, the first lesson), 2 is nice to know,
 * 3 is a small extra. Only a few are shown at once, the most important first: two, and a third only when all three are of the first rank.
 */
export type Importance = 1 | 2 | 3;
const IMPORTANCE: Record<Cheer["text"], Importance> = {
  newKey: 1, speedRecord: 1, level: 1, dailyGoal: 1, firstLesson: 1, worldInvite: 1, worldInviteGuest: 1,
  beginnerTypist: 1, beginnerAboveAverage: 1, beginnerStart: 1,
  flawless: 2, accuracyRecord: 2, faster: 2, chars: 2, lessons: 2, today: 2, beginnerAccurate: 2, beginnerFaster: 2, beginnerHabit: 2,
  beginnerQuick: 3,
};
export const importanceOf = (c: Cheer): Importance => IMPORTANCE[c.text];
export const CHEERS_AT_ONCE = 2;
export const MOST_CHEERS_AT_ONCE = 3;

/** the cheers to show out of these: the most important first (the order among equals is kept), two, or three when all three are of rank 1 */
export function pickCheers<T extends Cheer>(list: readonly T[]): T[] {
  const sorted = list.map((c, i) => [c, i] as const).sort(([a, i], [b, j]) => importanceOf(a) - importanceOf(b) || i - j).map(([c]) => c);
  const all = sorted.slice(0, MOST_CHEERS_AT_ONCE);
  return all.length === MOST_CHEERS_AT_ONCE && all.every((c) => importanceOf(c) === 1) ? all : sorted.slice(0, CHEERS_AT_ONCE);
}
/** rough public reference points, said as such: an average typist types about 40 WPM; somebody new to touch typing far less */
export const AVERAGE_TYPIST_WPM = 40;
const BEGINNER_WPM = 20;
const ACCURATE = 0.95;
const QUICK_MS = 60_000;
/** the "quick lesson" toast: this much above the usual pace, and at least this many lessons between two of them */
export const QUICK_ABOVE_USUAL = 1.1;
export const QUICK_GAP = 10;

/** the warm words for the first lessons: something true about this lesson is always worth saying */
function beginnerCheers(r: TypingKeysResult): Cheer[] {
  const out: Cheer[] = [];
  const wpm = Math.round(r.wpm);
  if (wpm >= AVERAGE_TYPIST_WPM) out.push({ kind: "record", icon: "pi-speedometer", text: "beginnerTypist", values: { wpm } });
  else if (wpm >= BEGINNER_WPM) out.push({ kind: "record", icon: "pi-rocket", text: "beginnerAboveAverage", values: { wpm } });
  else out.push({ kind: "record", icon: "pi-learning-path", text: "beginnerStart", values: { wpm } });
  if (r.errors > 0 && r.accuracy >= ACCURATE) out.push({ kind: "accuracy", icon: "pi-bullseye", text: "beginnerAccurate", values: { accuracy: Math.round(r.accuracy * 1000) / 10 } });
  if (r.lessonNumber > 1 && r.previousCpm && r.cpm > r.previousCpm && r.cpm < r.previousCpm * FASTER_BY) {
    out.push({ kind: "record", icon: "pi-trend-up", text: "beginnerFaster", values: { percent: Math.max(1, Math.round((r.cpm / r.previousCpm - 1) * 100)) } });
  }
  if (r.lessonNumber === BEGINNER_LESSONS) out.push({ kind: "milestone", icon: "pi-leaf", text: "beginnerHabit", values: { count: r.lessonNumber } });
  return out;
}

/**
 * `lessonsSinceQuick`: the lessons finished in this browser since the last "quick lesson" toast (see `cheerLesson`); without it the
 * toast is never due.
 */
export function lessonCheers(r: TypingKeysResult, lessonsSinceQuick = 0): Cheer[] {
  const out: Cheer[] = [];
  const h = r.highlights;
  if (r.newKeys.length) out.push({ kind: "key", icon: "pi-unlock", text: "newKey", values: { keys: r.newKeys.map((k) => k.toUpperCase()).join(", ") } });
  const settled = r.lessonNumber >= RECORD_FROM_LESSON;
  const speedRecord = settled && h?.speedRecord === true;
  if (speedRecord) out.push({ kind: "record", icon: "pi-rocket", text: "speedRecord", values: { wpm: r.wpm } });
  if (r.errors === 0) out.push({ kind: "accuracy", icon: "pi-bullseye", text: "flawless" });
  else if (settled && h?.accuracyRecord) out.push({ kind: "accuracy", icon: "pi-bullseye", text: "accuracyRecord", values: { accuracy: Math.round(r.accuracy * 1000) / 10 } });
  if (!speedRecord && r.lessonNumber >= 3 && r.previousCpm && r.cpm >= r.previousCpm * FASTER_BY) {
    out.push({ kind: "record", icon: "pi-bolt", text: "faster", values: { percent: Math.round((r.cpm / r.previousCpm - 1) * 100) } });
  }
  // the biggest mark this lesson went past
  const chars = h ? [...CHAR_MILESTONES].reverse().find((m) => h.charsBefore < m && h.charsTotal >= m) : undefined;
  if (chars) out.push({ kind: "milestone", icon: "pi-keyboard", text: "chars", values: { count: chars } });
  if (r.lessonNumber === 1) out.push({ kind: "milestone", icon: "pi-leaf", text: "firstLesson" });
  else if (LESSON_MILESTONES.includes(r.lessonNumber)) out.push({ kind: "milestone", icon: "pi-medal", text: "lessons", values: { count: r.lessonNumber } });
  if (TODAY_MILESTONES.includes(r.lessonsToday)) out.push({ kind: "goal", icon: "pi-streak", text: "today", values: { count: r.lessonsToday } });
  // a quick lesson is worth a word only when it is clearly above the typist's own usual pace (the median of the recent lessons), and
  // only now and then: a run of good lessons would otherwise bring the same toast after each of them
  if (settled && lessonsSinceQuick >= QUICK_GAP && r.activeMs > 0 && r.activeMs < QUICK_MS && r.currentCpm > 0 && r.cpm >= r.currentCpm * QUICK_ABOVE_USUAL) {
    out.push({ kind: "milestone", icon: "pi-stopwatch", text: "beginnerQuick", values: { seconds: Math.max(1, Math.round(r.activeMs / 1000)) } });
  }
  if (r.lessonNumber <= BEGINNER_LESSONS) {
    // they never repeat the ones above: "beginnerAccurate" needs a mistake ("flawless" none), "beginnerFaster" a smaller step than "faster"
    out.push(...beginnerCheers(r));
  }
  return pickCheers(out);
}

/** every new level is said, with its title; every fifth one gets the cup. Null when no level was passed. */
export const levelCheer = (before: number, after: number, rank: string): Cheer | null =>
  after > before ? { kind: "level", icon: after % 5 === 0 ? "pi-trophy" : "pi-star-fill", text: "level", values: { level: after, rank } } : null;

/** the lesson that takes today's practice past the goal (minutes; 0 = no goal) */
export const dailyGoalCheer = (secondsBefore: number | null, lessonMs: number, goalMinutes: number): Cheer | null => {
  const goal = goalMinutes * 60;
  return goal > 0 && secondsBefore !== null && secondsBefore < goal && secondsBefore + lessonMs / 1000 >= goal
    ? { kind: "goal", icon: "pi-daily-goal", text: "dailyGoal", values: { minutes: goalMinutes } }
    : null;
};

const QUICK_KEY = "tg_quick_gap";
/** lessons since the last "quick lesson" toast in this browser; a browser that has never shown one may show it */
function readQuickGap(): number {
  try {
    const raw = localStorage.getItem(QUICK_KEY);
    const n = raw === null ? QUICK_GAP : Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : QUICK_GAP;
  } catch {
    return 0; // no storage: never, rather than after every good lesson
  }
}

/** the cheers of a finished lesson, shown, with the pause between "quick lesson" toasts kept in this browser */
export function cheerLesson(r: TypingKeysResult): void {
  const gap = readQuickGap();
  const list = lessonCheers(r, gap);
  const next = list.some((c) => c.text === "beginnerQuick") ? 0 : Math.min(gap + 1, QUICK_GAP);
  try { localStorage.setItem(QUICK_KEY, String(next)); } catch { /* unavailable */ }
  cheer(...list);
}

const TOASTS_KEY = "tg_show_toasts";
/** A display preference on this browser: the notifications in the corner are shown unless switched off. */
export const readShowToasts = (): boolean => { try { return localStorage.getItem(TOASTS_KEY) !== "0"; } catch { return true; } };
export const saveShowToasts = (show: boolean): void => { try { localStorage.setItem(TOASTS_KEY, show ? "1" : "0"); } catch { /* unavailable */ } };

type Listener = (cheer: Cheer) => void;
const listeners = new Set<Listener>();
export const onCheer = (listener: Listener): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export function cheer(...items: Array<Cheer | null>): void {
  if (!readShowToasts()) return;
  for (const item of items) if (item) for (const listener of listeners) listener(item);
}
