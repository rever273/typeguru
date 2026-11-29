/**
 * The encouragement shown after a lesson: which achievements it earned, and the small store the toasts are shown from. It only reads what
 * the server answered; nothing here is saved.
 */
import type { TypingKeysResult } from "@typeguru/contracts";

export type CheerKind = "key" | "record" | "accuracy" | "level" | "milestone" | "goal";

export interface Cheer {
  kind: CheerKind;
  icon: string;
  /** a key under `cheers` in the locales, with its values (numbers are formatted by the toast) */
  text: "newKey" | "speedRecord" | "flawless" | "accuracyRecord" | "faster" | "chars" | "firstLesson" | "lessons" | "today" | "level" | "dailyGoal";
  values?: Record<string, string | number>;
}

export const CHAR_MILESTONES = [1000, 2500, 5000, 10_000, 25_000, 50_000, 100_000, 250_000, 500_000, 1_000_000] as const;
const LESSON_MILESTONES = [10, 25, 50, 100, 250, 500, 1000];
const TODAY_MILESTONES = [5, 10, 20];
/** before this many lessons a "record" or a leap against the previous one says nothing */
const RECORD_FROM_LESSON = 4;
const FASTER_BY = 1.25;
/** more at once would be noise; the first ones matter most */
export const CHEERS_PER_LESSON = 3;

export function lessonCheers(r: TypingKeysResult): Cheer[] {
  const out: Cheer[] = [];
  const h = r.highlights;
  if (r.newKeys.length) out.push({ kind: "key", icon: "🔓", text: "newKey", values: { keys: r.newKeys.map((k) => k.toUpperCase()).join(", ") } });
  const settled = r.lessonNumber >= RECORD_FROM_LESSON;
  const speedRecord = settled && h?.speedRecord === true;
  if (speedRecord) out.push({ kind: "record", icon: "🚀", text: "speedRecord", values: { wpm: r.wpm } });
  if (r.errors === 0) out.push({ kind: "accuracy", icon: "🎯", text: "flawless" });
  else if (settled && h?.accuracyRecord) out.push({ kind: "accuracy", icon: "🎯", text: "accuracyRecord", values: { accuracy: Math.round(r.accuracy * 1000) / 10 } });
  if (!speedRecord && r.lessonNumber >= 3 && r.previousCpm && r.cpm >= r.previousCpm * FASTER_BY) {
    out.push({ kind: "record", icon: "⚡", text: "faster", values: { percent: Math.round((r.cpm / r.previousCpm - 1) * 100) } });
  }
  // the biggest mark this lesson went past
  const chars = h ? [...CHAR_MILESTONES].reverse().find((m) => h.charsBefore < m && h.charsTotal >= m) : undefined;
  if (chars) out.push({ kind: "milestone", icon: "⌨️", text: "chars", values: { count: chars } });
  if (r.lessonNumber === 1) out.push({ kind: "milestone", icon: "🌱", text: "firstLesson" });
  else if (LESSON_MILESTONES.includes(r.lessonNumber)) out.push({ kind: "milestone", icon: "🏅", text: "lessons", values: { count: r.lessonNumber } });
  if (TODAY_MILESTONES.includes(r.lessonsToday)) out.push({ kind: "goal", icon: "🔥", text: "today", values: { count: r.lessonsToday } });
  return out.slice(0, CHEERS_PER_LESSON);
}

/** every fifth level is worth saying; the badge in the header marks the others. Null when none was passed. */
export const levelCheer = (before: number, after: number): Cheer | null => {
  const level = Math.floor(after / 5) * 5;
  return level > before ? { kind: "level", icon: "🏆", text: "level", values: { level } } : null;
};

/** the lesson that takes today's practice past the goal (minutes; 0 = no goal) */
export const dailyGoalCheer = (secondsBefore: number | null, lessonMs: number, goalMinutes: number): Cheer | null => {
  const goal = goalMinutes * 60;
  return goal > 0 && secondsBefore !== null && secondsBefore < goal && secondsBefore + lessonMs / 1000 >= goal
    ? { kind: "goal", icon: "✅", text: "dailyGoal", values: { minutes: goalMinutes } }
    : null;
};

type Listener = (cheer: Cheer) => void;
const listeners = new Set<Listener>();
export const onCheer = (listener: Listener): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export function cheer(...items: Array<Cheer | null>): void {
  for (const item of items) if (item) for (const listener of listeners) listener(item);
}
