/**
 * The encouragement shown after a lesson: which achievements it earned, and the small store the toasts are shown from. The figures are the
 * server's answer; this browser only remembers which milestones it has already said (see `Marks`).
 */
import { capital } from "./letterCase";
import type { TypingKeysResult, TypingLanguage } from "@typeguru/contracts";
import { fetchStanding } from "../api";

type CheerKind = "key" | "record" | "accuracy" | "level" | "milestone" | "goal" | "world";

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
    | "minutes"
    | "averageSpeed"
    | "averageAccuracy"
    | "standing"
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
  /** the letters just opened: the toast shows their monuments */
  letters?: readonly string[];
  /** a click on the toast opens this page */
  to?: string;
  /** how long it stays, when longer than usual */
  ms?: number;
  homeOffer?: { guest: boolean; preview?: boolean };
  /** called when this one is really shown (it may lose to a rarer one) */
  seen?: () => void;
}

const CHAR_MILESTONES = [1000, 2500, 5000, 10_000, 25_000, 50_000, 100_000, 250_000, 500_000, 1_000_000] as const;
const LESSON_MILESTONES = [10, 25, 50, 100, 250, 500, 1000];
const TODAY_MILESTONES = [5, 10, 20];
/** minutes of practice in one day, average speed (WPM) and average accuracy (%) worth a word, each once (minutes: once a day) */
const MINUTE_MARKS = [30, 60, 90, 120];
const SPEED_MARKS = [20, 30, 45, 60, 75, 90, 100, 120, 150];
const ACCURACY_MARKS = [90, 93, 95, 97, 98, 99];
/** before this many lessons a "record" or a leap against the previous one says nothing */
const RECORD_FROM_LESSON = 4;
/** an average needs a few lessons behind it */
const AVERAGE_FROM_LESSON = 5;
const FASTER_BY = 1.25;
/** the first lessons get warm words of their own: a newcomer decides in them whether to come back */
const BEGINNER_LESSONS = 3;

/** one toast at a time: the rarest of what there is to say (a smaller number is rarer) */
const RARITY: Record<Cheer["text"], number> = {
  worldInvite: 1, worldInviteGuest: 1, beginnerTypist: 5, beginnerAboveAverage: 5, beginnerStart: 5, firstLesson: 6,
  newKey: 10, level: 11, dailyGoal: 12, averageSpeed: 13, averageAccuracy: 14, minutes: 15, standing: 16, chars: 17, lessons: 18,
  beginnerHabit: 19, speedRecord: 20, today: 30, accuracyRecord: 31, beginnerFaster: 32, beginnerAccurate: 33, faster: 34, flawless: 40,
  beginnerQuick: 50,
};

/** the one to show: the rarest, the first of equals */
export function pickCheer<T extends Cheer>(list: readonly T[]): T | undefined {
  return list.reduce<T | undefined>((best, c) => (!best || RARITY[c.text] < RARITY[best.text] ? c : best), undefined);
}
const SHOWN_MS = 6000;
/** what a lesson brings arrives within this long (the new level and the invitation come with answers of their own) */
const GATHER_MS = 900;

/**
 * One toast at a time. The one on screen stays until it ends; meanwhile at most one waits, the rarest. Only a shown one is `seen`, so
 * a milestone that lost its place comes again after a later lesson.
 */
export function toastQueue<T extends Cheer>(show: (c: T | null) => void, later: (run: () => void, ms: number) => void) {
  let current: T | undefined;
  let waiting: T | undefined;
  let gathering = false;
  const next = () => {
    gathering = false;
    current = waiting;
    waiting = undefined;
    show(current ?? null);
    if (!current) return;
    const shown = current;
    shown.seen?.();
    later(() => dismiss(shown), shown.ms ?? SHOWN_MS);
  };
  const dismiss = (c: T) => {
    if (current !== c) return;
    next();
  };
  return {
    offer(c: T): void {
      waiting = pickCheer(waiting ? [waiting, c] : [c]);
      if (current || gathering) return;
      gathering = true;
      later(next, GATHER_MS);
    },
    dismiss,
    /** the next lesson is being typed: what still waits behind the toast on screen would come in the middle of it */
    typing(): void {
      if (current) waiting = undefined;
    },
  };
}

/** rough public reference points, said as such: an average typist types about 40 WPM; somebody new to touch typing far less */
export const AVERAGE_TYPIST_WPM = 40;
const BEGINNER_WPM = 20;
const ACCURATE = 0.95;
const QUICK_MS = 60_000;
/** the "quick lesson" toast: this much above the usual pace, and at least this many lessons between two of them */
const QUICK_ABOVE_USUAL = 1.1;
export const QUICK_GAP = 10;

/** what this browser has already said to one person */
export interface Marks {
  /** the person's owner tag: another person on the same browser starts afresh */
  owner: string;
  /** the calendar day of `goal` and `minutes` */
  day: string;
  goal: boolean;
  minutes: number;
  wpm: Partial<Record<TypingLanguage, number>>;
  accuracy: Partial<Record<TypingLanguage, number>>;
  /** when the place among the typists was last asked for and last said (ms) */
  standingAsked: number;
  standingShown: number;
}

export interface CheerContext {
  marks: Marks;
  lang: TypingLanguage;
  /** minutes from Settings; 0 = no daily goal */
  dailyGoal: number;
  /** lessons finished in this browser since the last "quick lesson" toast; without it that toast is never due */
  sinceQuick: number;
}

export const emptyMarks = (owner = "", day = ""): Marks => ({ owner, day, goal: false, minutes: 0, wpm: {}, accuracy: {}, standingAsked: 0, standingShown: 0 });

const reached = (marks: readonly number[], value: number): number | undefined => [...marks].reverse().find((m) => value >= m);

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

/** a cheer and what to remember once it is shown */
type LessonCheer = Cheer & { remember?: (m: Marks) => void };

/** the milestones of today's practice and of the averages: each waits until it has been shown once */
function milestoneCheers(r: TypingKeysResult, { marks, lang, dailyGoal }: CheerContext): LessonCheer[] {
  const out: LessonCheer[] = [];
  const h = r.highlights;
  if (!h) return out;
  if (h.todayActiveMs !== undefined) {
    const minutes = Math.floor(h.todayActiveMs / 60_000);
    if (dailyGoal > 0 && !marks.goal && minutes >= dailyGoal) {
      out.push({
        kind: "goal", icon: "pi-daily-goal", text: "dailyGoal", values: { minutes: dailyGoal },
        // the same minutes are not said a second time as a mark of their own
        remember: (m) => { m.goal = true; m.minutes = Math.max(m.minutes, reached(MINUTE_MARKS, dailyGoal) ?? 0); },
      });
    }
    const mark = reached(MINUTE_MARKS, minutes);
    if (mark !== undefined && mark > marks.minutes) out.push({ kind: "goal", icon: "pi-stopwatch", text: "minutes", values: { minutes: mark }, remember: (m) => { m.minutes = mark; } });
  }
  if (r.lessonNumber < AVERAGE_FROM_LESSON) return out;
  const speed = h.averageWpm === undefined ? undefined : reached(SPEED_MARKS, h.averageWpm);
  if (speed !== undefined && speed > (marks.wpm[lang] ?? 0)) out.push({ kind: "record", icon: "pi-speedometer", text: "averageSpeed", values: { wpm: speed }, remember: (m) => { m.wpm[lang] = speed; } });
  const accuracy = h.averageAccuracy === undefined ? undefined : reached(ACCURACY_MARKS, h.averageAccuracy);
  if (accuracy !== undefined && accuracy > (marks.accuracy[lang] ?? 0)) out.push({ kind: "accuracy", icon: "pi-bullseye", text: "averageAccuracy", values: { accuracy }, remember: (m) => { m.accuracy[lang] = accuracy; } });
  return out;
}

/** everything there is to say about a finished lesson, the rarest first; only the first is shown */
export function lessonCheers(r: TypingKeysResult, context?: CheerContext): LessonCheer[] {
  const out: LessonCheer[] = [];
  const h = r.highlights;
  if (r.newKeys.length) out.push({ kind: "key", icon: "pi-unlock", text: "newKey", values: { keys: r.newKeys.map((k) => capital(k)).join(", ") }, letters: r.newKeys });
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
  if (settled && (context?.sinceQuick ?? 0) >= QUICK_GAP && r.activeMs > 0 && r.activeMs < QUICK_MS && r.currentCpm > 0 && r.cpm >= r.currentCpm * QUICK_ABOVE_USUAL) {
    out.push({ kind: "milestone", icon: "pi-stopwatch", text: "beginnerQuick", values: { seconds: Math.max(1, Math.round(r.activeMs / 1000)) } });
  }
  if (r.lessonNumber <= BEGINNER_LESSONS) {
    // they never repeat the ones above: "beginnerAccurate" needs a mistake ("flawless" none), "beginnerFaster" a smaller step than "faster"
    out.push(...beginnerCheers(r));
  }
  if (context) out.push(...milestoneCheers(r, context));
  return out.sort((a, b) => RARITY[a.text] - RARITY[b.text]);
}

/** every new level is said, with its title; every fifth one gets the cup. Null when no level was passed. */
export const levelCheer = (before: number, after: number, rank: string): Cheer | null =>
  after > before ? { kind: "level", icon: after % 5 === 0 ? "pi-trophy" : "pi-star-fill", text: "level", values: { level: after, rank } } : null;

/** the place among the typists: from this lesson on, asked at most once a day and said at most once a week */
const STANDING_FROM_LESSON = 10;
const STANDING_ASK_MS = 24 * 3600_000;
const STANDING_GAP_MS = 7 * 24 * 3600_000;
/** fewer slower typists than this say nothing */
const STANDING_MIN_FASTER = 5;
export const standingDue = (lessonNumber: number, marks: Marks, now: number): boolean =>
  lessonNumber >= STANDING_FROM_LESSON && now - marks.standingAsked >= STANDING_ASK_MS && now - marks.standingShown >= STANDING_GAP_MS;

const QUICK_KEY = "tg_quick_gap";
const MARKS_KEY = "tg_cheer_marks";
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
const save = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* unavailable */ } };

/** the people this browser remembers, the latest first (an account and a guest, two people at one computer); older versions kept one */
const MARKS_KEPT = 3;
function allMarks(): Marks[] {
  const raw = JSON.parse(localStorage.getItem(MARKS_KEY) ?? "null") as Marks | Marks[] | null;
  return (Array.isArray(raw) ? raw : [raw]).filter((m): m is Marks => typeof m?.owner === "string");
}
const saveMarks = (marks: Marks, rest: readonly Marks[]): void => save(MARKS_KEY, JSON.stringify([marks, ...rest.filter((m) => m.owner !== marks.owner)].slice(0, MARKS_KEPT)));

/** a guest who signed in: what was said to the guest was said to the account */
export function adoptMarks(owner: string | null, guests: readonly string[]): void {
  if (!owner || !guests.length) return;
  try {
    const all = allMarks();
    const guest = all.find((m) => guests.includes(m.owner));
    if (guest && !all.some((m) => m.owner === owner)) saveMarks({ ...guest, owner }, all.filter((m) => m !== guest));
  } catch { /* unavailable */ }
}

/** the marks of this person today; null without storage: nothing that must be said once is said then */
function readMarks(owner: string, day: string): Marks | null {
  try {
    const raw = allMarks().find((m) => m.owner === owner);
    if (!raw) return emptyMarks(owner, day);
    const marks = { ...emptyMarks(owner, day), ...raw, wpm: { ...raw.wpm }, accuracy: { ...raw.accuracy } };
    return marks.day === day ? marks : { ...marks, day, goal: false, minutes: 0 };
  } catch {
    return null;
  }
}

/** the cheers of a finished lesson; the toasts show the rarest one and only that one is remembered as said */
export async function cheerLesson(r: TypingKeysResult, { lang, owner, dailyGoal }: { lang: TypingLanguage; owner: string; dailyGoal: number }): Promise<void> {
  if (!readShowToasts()) return;
  const day = new Date().toDateString();
  const gap = readQuickGap();
  const marks = readMarks(owner, day);
  const context: CheerContext | undefined = marks ? { marks, lang, dailyGoal, sinceQuick: gap } : undefined;
  const remember = (change: (m: Marks) => void) => () => {
    const now = readMarks(owner, day);
    if (!now) return;
    change(now);
    try { saveMarks(now, allMarks()); } catch { /* unavailable */ }
  };
  const list: Cheer[] = lessonCheers(r, context).map(({ remember: change, ...c }) => ({
    ...c,
    ...(change ? { seen: remember(change) } : {}),
    ...(c.text === "beginnerQuick" ? { seen: () => save(QUICK_KEY, "0") } : {}),
  }));
  save(QUICK_KEY, String(Math.min(gap + 1, QUICK_GAP)));
  // asked of the server only when nothing rarer is waiting
  const first = list[0];
  if (marks && standingDue(r.lessonNumber, marks, Date.now()) && (!first || RARITY[first.text] > RARITY.standing)) {
    remember((m) => { m.standingAsked = Date.now(); })();
    const standing = await fetchStanding(lang).catch(() => null);
    if (standing && standing.faster >= STANDING_MIN_FASTER) {
      list.unshift({ kind: "record", icon: "pi-trend-up", text: "standing", values: { typists: standing.faster }, to: "/top", seen: remember((m) => { m.standingShown = Date.now(); }) });
    }
  }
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
