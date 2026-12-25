/** What lies ahead: the lessons to the next letter and to the goal, and a key's way back to accuracy. Explanations only: they never decide anything. */
import { errorsOf, RECENT_LESSONS_OF_KEY, type KeyLesson, type KeySample, type KeyTally } from "./keyStats.js";
import { withinLimit, type LessonKey } from "./lessonKeys.js";
import { BOARD_WINDOW, wilsonLower } from "./rules.js";

/** how far ahead the way back to accuracy is followed */
const OUTLOOK_LESSONS = 50;

/** a usual lesson of a key, or of the keyboard: its presses and the share of wrong ones over the latest lessons; null before any press */
export function usualLesson(lessons: readonly KeyLesson[]): { presses: number; errorRate: number } | null {
  const recent = lessons.filter(([, hits, misses]) => hits + misses > 0).slice(-RECENT_LESSONS_OF_KEY);
  const presses = recent.reduce((sum, [, hits, misses]) => sum + hits + misses, 0);
  return presses > 0 ? { presses: presses / recent.length, errorRate: recent.reduce((sum, [, , misses]) => sum + misses, 0) / presses } : null;
}

export interface AccuracyOutlook {
  /** the key's share of wrong presses over its latest RECENT_LESSONS_OF_KEY lessons, nothing weighed */
  recentErrorRate: number | null;
  /** lessons without a mistake on the key until its errors are within the limit (0 = they are now); null when it takes more than OUTLOOK_LESSONS */
  cleanLessons: number | null;
}

/** the way back to accuracy of a key: lessons as long as its usual ones, all of them clean, are added until its errors are within the limit */
export function accuracyOutlook({ lessons }: Pick<KeyTally, "lessons">, minAccuracy: number): AccuracyOutlook {
  const usual = usualLesson(lessons);
  if (!usual) return { recentErrorRate: null, cleanLessons: null };
  const ahead = [...lessons];
  const next = (lessons.at(-1)?.[0] ?? 0) + 1;
  for (let clean = 0; clean <= OUTLOOK_LESSONS; clean++) {
    const { wrong, tried } = errorsOf(ahead);
    if (withinLimit(wilsonLower(wrong / tried, tried), minAccuracy)) return { recentErrorRate: usual.errorRate, cleanLessons: clean };
    ahead.push([next + clean, usual.presses, 0, 0]);
  }
  return { recentErrorRate: usual.errorRate, cleanLessons: null };
}

/** the lessons back a key's own pace is read from, the pace assumed before there is any, and how many lessons that assumption weighs */
const PACE_LESSONS = 20;
const PRIOR_PACE = 0.0085;
const PRIOR_WEIGHT = 20;
/** the learner's error rate is taken to fall this much a lesson (a held rate would say "never" to somebody a little above the limit) */
const ERROR_DECAY = 0.985;
/** no estimate goes further than this */
export const FORECAST_LIMIT = 99;

/** how much faster a key gets in a lesson: the slope of ln(time) over its latest lessons, blended with PRIOR_PACE (0 = no gain at all) */
function keyPace(samples: readonly KeySample[], lessons: number): number {
  const own = samples.filter((s) => s.index >= lessons - PACE_LESSONS);
  if (own.length < 3) return PRIOR_PACE;
  const n = own.length;
  const mx = own.reduce((a, s) => a + s.index, 0) / n;
  const my = own.reduce((a, s) => a + Math.log(s.keyMs), 0) / n;
  let cov = 0, dev = 0;
  for (const s of own) {
    cov += (s.index - mx) * (Math.log(s.keyMs) - my);
    dev += (s.index - mx) ** 2;
  }
  return (n * Math.max(0, dev > 0 ? -cov / dev : 0) + PRIOR_WEIGHT * PRIOR_PACE) / (n + PRIOR_WEIGHT);
}

/**
 * Lessons until the next letter opens (at least 1, at most FORECAST_LIMIT, a fraction): the same three conditions lessonKeysOf opens it by, each run
 * forward, and the longest of them:
 * - speed: the slowest open key's way to the target, ln(time / target time), at its own recent pace. A key's time falls by a share of itself
 *   per lesson, so the way is measured in logarithms; the pace of a few lessons is mostly noise, hence the blend with an assumed one;
 * - lessons: the timed lessons every open key still needs at this stage;
 * - accuracy: the errors of the whole keyboard (`board`: its latest lessons), going on with usual lessons and the errors in them slowly falling.
 * It always gives an answer. Explanation only: it never decides anything.
 */
export function lessonsToOpen(open: readonly LessonKey[], o: { minAccuracy: number; minimumLessons: number; lessons: number; board: readonly KeyLesson[] }): number {
  let most = 1;
  // a key never timed is taken as a third slower than the learner's middle key: a fast typist has a new letter ready in a few lessons
  const known = open.flatMap((k) => (k.speed == null ? [] : [Math.log(k.speed)])).sort((a, b) => a - b);
  const unknown = Math.log(4 / 3) - (known[known.length >> 1] ?? 0);
  for (const k of open) {
    most = Math.max(most, o.minimumLessons - k.stats.timedLessons);
    const way = k.speed == null ? unknown : -Math.log(k.speed);
    if (way > 0) most = Math.max(most, way / keyPace(k.stats.samples, o.lessons));
  }
  return Math.min(FORECAST_LIMIT, Math.max(most, lessonsToAccuracy(o.board, o.minAccuracy)));
}

/** the accuracy part of lessonsToOpen; 0 = accurate enough now */
function lessonsToAccuracy(board: readonly KeyLesson[], minAccuracy: number): number {
  const usual = usualLesson(board);
  if (!usual) return 0;
  const ahead = [...board];
  const next = board.at(-1)![0] + 1;
  let { errorRate } = usual;
  for (let lesson = 0; lesson < FORECAST_LIMIT; lesson++) {
    const { wrong, tried } = errorsOf(ahead, BOARD_WINDOW);
    if (withinLimit(wilsonLower(wrong / tried, tried), minAccuracy)) return lesson;
    errorRate *= ERROR_DECAY;
    ahead.push([next + lesson, usual.presses * (1 - errorRate), usual.presses * errorRate, 0]);
  }
  return FORECAST_LIMIT;
}

/**
 * How full the bar to the next letter is, 0..1: it depends on the lessons left alone, so it moves back when the letter gets farther. Half
 * at 10 lessons, 0.9 at one, a tenth at 90: every distance learners really have keeps a visible part of the bar.
 */
export const openingProgress = (lessons: number): number => 10 / (10 + Math.max(0, lessons));

export interface GoalForecast {
  /** CPM gained per lesson by the linear trend of recent lessons */
  cpmPerLesson: number;
  /** lessons until the trend reaches the goal; null when the trend is flat or falling */
  lessonsToGoal: number | null;
  /** the same in hours of typing, from the mean active time of recent lessons */
  hoursToGoal: number | null;
}

/**
 * Long-range forecast to the learner's goal: a straight
 * line through the speed of the last FORECAST_LESSONS lessons (a curve would be wild far ahead).
 */
export const FORECAST_LESSONS = 50;

/** the steady gain per lesson that fits the speeds best (least squares), and the speed that line gives for the latest lesson */
function steadyGain(speeds: readonly number[]): { slope: number; latest: number } {
  const middle = (speeds.length - 1) / 2;
  const mean = speeds.reduce((sum, speed) => sum + speed, 0) / speeds.length;
  let together = 0;
  let spread = 0;
  speeds.forEach((speed, i) => {
    together += (i - middle) * (speed - mean);
    spread += (i - middle) ** 2;
  });
  const slope = together / spread;
  return { slope, latest: mean + slope * middle };
}

export function goalForecast(lessons: ReadonlyArray<{ cpm: number; activeMs: number }>, goalCpm: number): GoalForecast | null {
  const recent = lessons.slice(-FORECAST_LESSONS);
  if (recent.length < 10) return null;
  const { slope, latest: now } = steadyGain(recent.map((l) => l.cpm));
  const meanMs = recent.reduce((a, l) => a + l.activeMs, 0) / recent.length;
  if (now >= goalCpm) return { cpmPerLesson: Math.round(slope * 100) / 100, lessonsToGoal: 0, hoursToGoal: 0 };
  if (!(slope > 0)) return { cpmPerLesson: Math.round(slope * 100) / 100, lessonsToGoal: null, hoursToGoal: null };
  const lessonsToGoal = Math.ceil((goalCpm - now) / slope);
  return { cpmPerLesson: Math.round(slope * 100) / 100, lessonsToGoal, hoursToGoal: Math.round(((lessonsToGoal * meanMs) / 3600000) * 10) / 10 };
}
