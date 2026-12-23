/**
 * Key Builder lesson logic. See THIRD_PARTY_NOTICES.md for attribution.
 * The per-key figures are a running state updated one lesson at a time (foldKey); keyStats over a list of rows is the fold of the same
 * reducer. The raw per-lesson rows stay the source of truth and the state can always be rebuilt from them (see state.ts).
 */
import { polynomialRegression, r2, type Polynomial } from "./regression.js";

/**
 * The error rate fades by SMOOTHING_ALPHA per lesson with the key. Before keys-guided-v9 the key's time did as well (a plain mean of
 * the first WARMUP_LESSONS lessons, then this smoothing); the replay of recorded v4 lessons still uses that (`plainSpeed`).
 */
export const SMOOTHING_ALPHA = 0.1;
export const WARMUP_LESSONS = 10;
/**
 * The key's time (keys-guided-v9, D175) is the mean time of its latest clean presses, each press counting once, whatever lesson it was in:
 * the newest SPEED_FULL_PRESSES in full, the SPEED_FADING_PRESSES before them weighed SPEED_FADE per lesson they are older than the
 * newest of them (the lesson where the full part ends). A lesson only reports the mean of its clean presses, so each of its presses
 * counts as that mean. The same definition as characters per minute of a lesson, for one key: a rarely met key is neither faster nor
 * slower than it is typed (an average of lesson means overstates or understates it), and one hesitation moves it by its share of presses.
 */
export const SPEED_FULL_PRESSES = 100;
export const SPEED_FADING_PRESSES = 100;
export const SPEED_FADE = 0.9;
/** default: a key counts as reached only with at most 5% wrong presses */
export const DEFAULT_MIN_ACCURACY = 0.95;
/** how fast readiness falls with errors above the limit: 5 points of extra error rate cost a quarter */
const ERROR_PENALTY = 5;
/**
 * A key meets only 10-40 times in a lesson, so one wrong press moves its error rate by several points. A key is held back for
 * accuracy only when its error rate is above the limit beyond chance: the lower Wilson bound at z = 1 (about 84% one-sided) of the
 * press-weighted smoothed rate must be above the limit.
 */
export const ERROR_Z = 1;

/** lower Wilson score bound of a share p observed over n trials */
export function wilsonLower(p: number, n: number, z = ERROR_Z): number {
  if (n <= 0) return 0;
  const z2 = z * z;
  return Math.max(0, (p + z2 / (2 * n) - z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n));
}
/** letters open from the start */
export const MIN_KEYS = 6;
/** keys-guided-v8: a letter opened by progress stays the focus until it has this many timed lessons */
export const NEW_KEY_FOCUS_LESSONS = 3;
/** Minimum valid timed lessons with each open key at the current stage. */
export const minKeyLessons = (openKeys: number): number => openKeys <= 8 ? 1 : openKeys <= 10 ? 2 : 3;
/** a lesson's per-key mean outside this range says nothing (300 WPM to 1 WPM) */
export const MIN_KEY_MS = 40;
export const MAX_KEY_MS = 12000;
/** default target: 175 characters per minute = 35 WPM */
export const DEFAULT_TARGET_CPM = 175;
/** default daily goal, minutes */
export const DEFAULT_DAILY_GOAL_MIN = 30;

export const speedToTime = (cpm: number): number => 60000 / cpm;
export const timeToSpeed = (ms: number): number => 60000 / ms;
export const isKeyTiming = (ms: number): boolean => ms >= MIN_KEY_MS && ms <= MAX_KEY_MS;
export const keyTimingCpm = (ms: number): number | null => isKeyTiming(ms) ? Math.round(timeToSpeed(ms)) : null;

/** one finished lesson's facts about one key: correct presses, wrong presses, mean ms of the clean presses (0 = none timed) */
export interface KeyLessonRow {
  /** order of the lesson among all Key Builder lessons (0-based); the same for every key of one lesson */
  lessonIndex: number;
  /** lesson end, epoch ms */
  at: number;
  /** how many letters were open in that lesson (more keys = harder, so its errors weigh more); missing = weight 1 */
  openKeys?: number;
  letter: string;
  hits: number;
  misses: number;
  meanMs: number;
}

/**
 * Weight of one lesson's presses in a key's error rate: the lesson's open keys over the most keys open so far. A miss made with
 * 6 keys open says less about typing all 26 than one made with 20 open, so early easy lessons fade by difficulty as well as by age.
 */
export const difficultyWeight = (openKeys: number | undefined, mostOpen: number): number =>
  openKeys && mostOpen > 0 ? Math.min(1, openKeys / mostOpen) : 1;

export interface KeySample {
  index: number;
  at: number;
  timeToType: number;
  filteredTimeToType: number;
}

export interface KeyStats {
  letter: string;
  /** the latest samples (at most SAMPLE_RING), oldest first */
  samples: KeySample[];
  /** how many lessons gave a valid timed sample for the key in all (`samples` holds only the latest of them) */
  sampleCount: number;
  /** correct and wrong presses of the key in all lessons */
  hits: number;
  misses: number;
  /** latest smoothed time per press, ms */
  timeToType: number | null;
  /** best smoothed time ever reached, ms */
  bestTimeToType: number | null;
  /**
   * smoothed share of wrong presses: wrong and all presses are each summed with the weight 0.9 per later lesson with the key times
   * difficultyWeight (open keys then / most open keys now), so a lesson counts by its number of presses (one miss in 15 presses
   * weighs less than in 40), by recency and by how many keys were in play; null before any press
   */
  errorRate: number | null;
  /** the smoothed number of presses behind errorRate (how much evidence it has) */
  errorPresses: number;
  /** the smoothed wrong presses (errorRate = errorMisses / errorPresses) */
  errorMisses: number;
  /** the lower bound of errorRate allowing for chance (wilsonLower): this is what is judged; null before any press */
  errorBound: number | null;
}

/** samples kept per key: the learning-rate fit needs 30, the learning curve of the statistics shows 60 */
export const SAMPLE_RING = 60;
/** lessons of a key kept for its recent (raw) error rate */
export const RECENT_RING = 10;

/**
 * The running state of one key: everything keyStats needs, updated one lesson at a time (foldKey). The error sums are kept UNSCALED:
 * the weight of a lesson is min(1, open / mostOpen) and no lesson has more keys open than mostOpen, so it is open / mostOpen and
 * Σ 0.9^age · (open / mostOpen) · x = (1 / mostOpen) · Σ 0.9^age · open · x. Keeping the sum with `open` and dividing by the current
 * mostOpen on read gives the same number when mostOpen grows, without touching old lessons (equal up to float rounding, about 1e-15).
 */
export interface KeyAcc {
  /** valid timed samples so far */
  n: number;
  /** the latest timed lessons of the key as [lesson index, mean ms, clean presses], oldest first, covering the presses the time is taken over */
  presses: Array<[number, number, number]>;
  filtered: number | null;
  best: number | null;
  /** unscaled smoothed wrong presses and all presses (see above) */
  um: number;
  up: number;
  hits: number;
  misses: number;
  /** the latest samples, at most SAMPLE_RING */
  samples: KeySample[];
  /** [hits, misses] of the key's latest lessons with presses, at most RECENT_RING */
  recent: Array<[number, number]>;
}

export const emptyKeyAcc = (): KeyAcc => ({ n: 0, presses: [], filtered: null, best: null, um: 0, up: 0, hits: 0, misses: 0, samples: [], recent: [] });

/** one finished lesson's facts about one key as the reducer takes them; `open` is the number of keys open in that lesson */
export interface KeyFold {
  lessonIndex: number;
  at: number;
  open: number;
  hits: number;
  misses: number;
  meanMs: number;
}

/** the clean presses of a lesson's key: the correct ones without a wrong key before them (each missed position is one of the hits) */
export const cleanPresses = (hits: number, misses: number): number => Math.max(1, hits - misses);

/**
 * The key's time from its latest lessons ([lesson index, mean ms, clean presses], oldest first; see SPEED_FULL_PRESSES): the newest
 * SPEED_FULL_PRESSES presses in full, the next SPEED_FADING_PRESSES weighed SPEED_FADE per lesson older than the lesson where the full
 * part ends. Null without presses.
 */
export function windowTime(presses: ReadonlyArray<readonly [number, number, number]>): number | null {
  let sum = 0, weight = 0, seen = 0, edge: number | null = null;
  for (let i = presses.length - 1; i >= 0 && seen < SPEED_FULL_PRESSES + SPEED_FADING_PRESSES; i--) {
    const [index, ms, n] = presses[i]!;
    const take = Math.min(n, SPEED_FULL_PRESSES + SPEED_FADING_PRESSES - seen);
    const full = Math.max(0, Math.min(take, SPEED_FULL_PRESSES - seen));
    sum += full * ms;
    weight += full;
    const fading = take - full;
    if (fading > 0) {
      edge ??= index;
      const w = Math.pow(SPEED_FADE, edge - index + 1);
      sum += fading * w * ms;
      weight += fading * w;
    }
    seen += take;
  }
  return weight > 0 ? sum / weight : null;
}

/**
 * folds one lesson into a key's running state (mutates and returns it). `plainSpeed`: the rule before keys-guided-v7, where the key's time
 * is smoothed per lesson (every lesson's mean in full); only the replay of recorded v4 lessons uses it.
 */
export function foldKey(acc: KeyAcc, r: KeyFold, plainSpeed = false): KeyAcc {
  acc.hits += r.hits;
  acc.misses += r.misses;
  if (r.hits + r.misses > 0) {
    acc.um = (1 - SMOOTHING_ALPHA) * acc.um + r.open * r.misses;
    acc.up = (1 - SMOOTHING_ALPHA) * acc.up + r.open * (r.hits + r.misses);
    acc.recent.push([r.hits, r.misses]);
    if (acc.recent.length > RECENT_RING) acc.recent.shift();
  }
  if (isKeyTiming(r.meanMs)) {
    acc.n += 1;
    if (plainSpeed) {
      // a plain mean over the first lessons, then exponential smoothing: alphaAt(n)
      const a = Math.max(SMOOTHING_ALPHA, 1 / acc.n);
      acc.filtered = acc.filtered == null ? r.meanMs : a * r.meanMs + (1 - a) * acc.filtered;
    } else {
      acc.presses.push([r.lessonIndex, r.meanMs, cleanPresses(r.hits, r.misses)]);
      // keep the lessons the time is taken over: drop the oldest while the newer ones hold all the presses it counts
      let newer = 0;
      for (let i = acc.presses.length - 1; i > 0; i--) {
        newer += acc.presses[i]![2];
        if (newer >= SPEED_FULL_PRESSES + SPEED_FADING_PRESSES) {
          acc.presses.splice(0, i);
          break;
        }
      }
      acc.filtered = windowTime(acc.presses) ?? r.meanMs;
    }
    // the best counts from the third sample on, so one lucky first lesson is not the best ever
    if (acc.n >= Math.min(WARMUP_LESSONS, 3)) acc.best = Math.min(acc.best ?? Infinity, acc.filtered);
    acc.samples.push({ index: r.lessonIndex, at: r.at, timeToType: r.meanMs, filteredTimeToType: acc.filtered });
    if (acc.samples.length > SAMPLE_RING) acc.samples.shift();
  }
  return acc;
}

/** the figures of a key from its running state; `mostOpen` is the most keys open in any lesson so far (0 = unknown: every weight is 1) */
export function keyStatsOf(letter: string, acc: KeyAcc, mostOpen: number): KeyStats {
  const scale = mostOpen > 0 ? mostOpen : 1;
  const presses = acc.up / scale;
  const errorRate = acc.up > 0 ? acc.um / acc.up : null;
  return {
    letter,
    samples: acc.samples,
    sampleCount: acc.n,
    hits: acc.hits,
    misses: acc.misses,
    timeToType: acc.filtered,
    bestTimeToType: acc.best ?? acc.filtered,
    errorRate,
    errorPresses: presses,
    errorMisses: acc.um / scale,
    errorBound: errorRate == null ? null : wilsonLower(errorRate, presses),
  };
}

/**
 * The rows of every letter in lesson order, and the most keys open in any lesson, computed once per rows array (a history is asked about
 * all 26 letters, several times). The result is the same as filtering and sorting the rows for each call.
 */
const groups = new WeakMap<readonly KeyLessonRow[], { mostOpen: number; byLetter: (letter: string) => KeyLessonRow[] }>();
function grouped(rows: readonly KeyLessonRow[]): { mostOpen: number; byLetter: (letter: string) => KeyLessonRow[] } {
  let g = groups.get(rows);
  if (g) return g;
  const map = new Map<string, KeyLessonRow[]>();
  let mostOpen = 0;
  for (const r of rows) {
    mostOpen = Math.max(mostOpen, r.openKeys ?? 0);
    (map.get(r.letter) ?? map.set(r.letter, []).get(r.letter)!).push(r);
  }
  const sorted = new Set<string>();
  g = {
    mostOpen,
    byLetter: (letter) => {
      const own = map.get(letter) ?? [];
      if (!sorted.has(letter)) {
        own.sort((a, b) => a.lessonIndex - b.lessonIndex);
        sorted.add(letter);
      }
      return own;
    },
  };
  groups.set(rows, g);
  return g;
}

/** the rows of one letter, in lesson order */
export const rowsOfLetter = (rows: readonly KeyLessonRow[], letter: string): readonly KeyLessonRow[] => grouped(rows).byLetter(letter);

/** the running state of one letter folded over rows (a row without openKeys weighs as a lesson with the most keys open) */
export function keyAccOf(letter: string, rows: readonly KeyLessonRow[], plainSpeed = false): { acc: KeyAcc; mostOpen: number } {
  const { mostOpen, byLetter } = grouped(rows);
  const acc = emptyKeyAcc();
  for (const r of byLetter(letter)) foldKey(acc, { lessonIndex: r.lessonIndex, at: r.at, open: r.openKeys || (mostOpen > 0 ? mostOpen : 1), hits: r.hits, misses: r.misses, meanMs: r.meanMs }, plainSpeed);
  return { acc, mostOpen };
}

/** keyStats over rows is the fold of the same reducer the owner state uses (foldKey): there is one implementation */
export function keyStats(letter: string, rows: readonly KeyLessonRow[], plainSpeed = false): KeyStats {
  const { acc, mostOpen } = keyAccOf(letter, rows, plainSpeed);
  return keyStatsOf(letter, acc, mostOpen);
}

/** target time / key time: 1 or more means the key is at or above the target speed */
export const confidence = (timeToType: number | null, targetCpm: number): number | null => (timeToType == null ? null : speedToTime(targetCpm) / timeToType);

export interface LessonKey {
  letter: string;
  stats: KeyStats;
  confidence: number | null;
  bestConfidence: number | null;
  /** speed (best, or current with recoverKeys) and accuracy together: 1 or more = the key has reached the target */
  readiness: number;
  included: boolean;
  focused: boolean;
}

/**
 * The accuracy gate: the wrong presses of all open keys together (each key's smoothed wrong and all presses summed) must not be above
 * the limit beyond chance (lower Wilson bound). One unlucky key is carried by the others; a keyboard that is sloppy overall is not.
 */
export function overallAccuracy(stats: readonly KeyStats[], minAccuracy: number): { errorRate: number | null; errorBound: number | null; presses: number; reached: boolean } {
  const presses = stats.reduce((a, k) => a + k.errorPresses, 0);
  const misses = stats.reduce((a, k) => a + k.errorMisses, 0);
  if (presses <= 0) return { errorRate: null, errorBound: null, presses: 0, reached: true };
  const errorRate = misses / presses;
  const errorBound = wilsonLower(errorRate, presses);
  return { errorRate, errorBound, presses, reached: errorBound <= 1 - minAccuracy + 1e-9 };
}

/** accuracy part of readiness (pass KeyStats.errorBound): 1 at or below the allowed error rate, falling by a quarter per 5 extra points of errors */
export function accuracyScore(errorRate: number | null, minAccuracy: number): number {
  if (errorRate == null) return 1;
  return Math.min(1.5, 1 - ERROR_PENALTY * (errorRate - (1 - minAccuracy)));
}

export interface GuidedOptions {
  targetCpm: number;
  /** Judge by current speed; defaults to true. False is retained for historical replay. */
  recoverKeys?: boolean;
  /** keys opened by earlier lessons stay open even when the target has risen since (the target here follows the learner's speed) */
  alreadyOpen?: ReadonlySet<string>;
  /** a key reaches the target only with at least this accuracy (0..1); missing means DEFAULT_MIN_ACCURACY */
  minAccuracy?: number;
  /** Historical replay only; missing uses the current stage-based rule. */
  legacyMinimum?: boolean;
  /** During full-layout practice, sustained problems on one well-observed key can attract focus. */
  focusLetterAccuracy?: boolean;
  /**
   * keys-guided-v8 focus: a newly opened letter is the focus for its first NEW_KEY_FOCUS_LESSONS lessons, and the accuracy part of the choice
   * reads the error rate allowing for chance (errorBound) instead of the measured share, so one slip on a rarely met key does not take the focus.
   */
  focusV8?: boolean;
}

/**
 * Letters open in frequency order; the first MIN_KEYS are open from the start, every key that was ever
 * at the target stays open, and the next letter opens only when every open key has reached the target with enough timed lessons for the current stage. Focus combines speed and
 * smoothed accuracy, with speed weighted more heavily. The next letter also needs the open keys' wrong presses taken together to be within the
 * limit (overallAccuracy); a single key's accuracy does not hold it back.
 */
export function lessonKeys(lettersByFrequency: readonly string[], rows: readonly KeyLessonRow[], opts: GuidedOptions): LessonKey[] {
  return lessonKeysOf(lettersByFrequency, (letter) => keyStats(letter, rows), opts);
}

/** the same from the figures of each key (rows or the owner state give them) */
export function lessonKeysOf(lettersByFrequency: readonly string[], statsOf: (letter: string) => KeyStats, opts: GuidedOptions): LessonKey[] {
  const keys: LessonKey[] = lettersByFrequency.map((letter) => {
    const stats = statsOf(letter);
    const conf = confidence(stats.timeToType, opts.targetCpm);
    const best = confidence(stats.bestTimeToType, opts.targetCpm);
    const raw = opts.recoverKeys !== false ? (conf ?? 0) : (best ?? 0);
    const speed = raw;
    // a key's own readiness is its speed: a few wrong presses on a rarely met key say little (10-40 presses a lesson); accuracy is judged over all open keys together
    return { letter, stats, confidence: conf, bestConfidence: best, readiness: speed, included: false, focused: false };
  });
  const accuracyOk = (open: readonly LessonKey[]): boolean => overallAccuracy(open.map((k) => k.stats), opts.minAccuracy ?? DEFAULT_MIN_ACCURACY).reached;
  const judgedAt = (k: LessonKey, openCount: number): number =>
    k.stats.sampleCount < (opts.legacyMinimum ? 3 : minKeyLessons(openCount)) ? Math.min(k.readiness, 0.99) : k.readiness;
  for (const key of keys) {
    const included = keys.filter((k) => k.included);
    if (included.length < MIN_KEYS || opts.alreadyOpen?.has(key.letter) || judgedAt(key, included.length) >= 1 || (included.every((k) => judgedAt(k, included.length) >= 1) && accuracyOk(included))) key.included = true;
  }
  const open = keys.filter((k) => k.included);
  for (const key of keys) key.readiness = judgedAt(key, open.length);
  const judged = (k: LessonKey): number => k.readiness;
  // Focus is separate from the opening gate: 80% judged speed against target, 20% smoothed accuracy.
  // Cap speed at the target so exceptional speed cannot hide poor accuracy; unknown accuracy is neutral.
  const focusScore = (k: LessonKey): number => 0.8 * Math.min(1, judged(k)) + 0.2 * (1 - ((opts.focusV8 ? k.stats.errorBound : k.stats.errorRate) ?? 0));
  const accuracyProblem = (k: LessonKey): boolean => opts.focusLetterAccuracy === true && k.stats.sampleCount >= 2
    && (k.stats.errorBound ?? 0) > 1 - (opts.minAccuracy ?? DEFAULT_MIN_ACCURACY) + 1e-9;
  const needsPractice = open.some((k) => judged(k) < 1 || accuracyProblem(k)) || !accuracyOk(open);
  // the latest letter opened by progress (not one of the first MIN_KEYS) that has not had its first lessons yet
  const fresh = opts.focusV8 ? open.slice(MIN_KEYS).reverse().find((k) => k.stats.sampleCount < NEW_KEY_FOCUS_LESSONS) : undefined;
  const weakest = fresh ?? (needsPractice ? [...open].sort((a, b) => focusScore(a) - focusScore(b))[0] : undefined);
  if (weakest) weakest.focused = true;
  return keys;
}

export interface LearningRate {
  /** fit quality (r²), at least 0.5 */
  certainty: number;
  /** CPM gained per lesson at the latest lesson */
  cpmPerLesson: number;
  /** lessons until the target is predicted, null when not within 50 */
  remainingLessons: number | null;
}

/** the latest run of lessons without an hour's break (or a slowdown after 5+ lessons) */
function latestSession(samples: readonly KeySample[]): KeySample[] {
  for (let i = samples.length - 1; i > 0; i--) {
    const a = samples[i - 1]!;
    const b = samples[i]!;
    if (b.at - a.at > 3600000) return samples.slice(i);
    if (b.filteredTimeToType > a.filteredTimeToType && samples.length - i + 1 >= 5) return samples.slice(i);
  }
  return samples.slice(0);
}

/** a polynomial fit of the key's speed over its last 30 lessons; null when there is too little data or the fit is poor */
export function learningRate(samples: readonly KeySample[], targetCpm: number): LearningRate | null {
  let recent = samples.slice(-30);
  if (recent.length < 5) return null;
  const session = latestSession(recent);
  if (session.length >= 5) recent = session;
  const xs = recent.map((s) => s.index + 1);
  const ys = recent.map((s) => timeToSpeed(s.filteredTimeToType));
  const degree = recent.length > 20 ? 3 : recent.length > 10 ? 2 : 1;
  const model: Polynomial = polynomialRegression(xs, ys, degree);
  const certainty = r2(xs, ys, model);
  if (!(certainty >= 0.5)) return null;
  const last = xs[xs.length - 1]!;
  let remainingLessons: number | null = null;
  for (let i = 1; i <= 50; i++) {
    if (model.eval(last + i) >= targetCpm) {
      remainingLessons = i;
      break;
    }
  }
  return { certainty, cpmPerLesson: model.derivative().eval(last), remainingLessons };
}

/** lessons whose raw error rate stands for a key's usual accuracy */
export const RECENT_ERROR_LESSONS = 10;
/** how far ahead an outlook looks */
const OUTLOOK_LESSONS = 50;

export interface AccuracyOutlook {
  /** raw share of wrong presses of the key over its last RECENT_ERROR_LESSONS lessons */
  recentErrorRate: number | null;
  /** lessons until the key passes the accuracy check if none of them has a mistake on it (0 = passes now) */
  cleanLessons: number | null;
  /** the same at the key's recent error rate; null when it would not pass within OUTLOOK_LESSONS lessons at that rate */
  usualLessons: number | null;
}

/**
 * How many more lessons the accuracy part of readiness needs: the same smoothing as keyStats, run forward with the key's recent
 * presses per lesson and an assumed error rate. Derived on read, an explanation only; it never decides anything.
 */
export function accuracyOutlook(letter: string, rows: readonly KeyLessonRow[], minAccuracy: number): AccuracyOutlook {
  const { acc, mostOpen } = keyAccOf(letter, rows);
  return accuracyOutlookOf(acc, keyStatsOf(letter, acc, mostOpen), minAccuracy);
}

/** the outlook from a key's running state: its ring of the latest lessons with presses and its figures */
export function accuracyOutlookOf(acc: Pick<KeyAcc, "recent">, st: KeyStats, minAccuracy: number): AccuracyOutlook {
  if (acc.recent.length === 0 || st.errorRate == null) return { recentErrorRate: null, cleanLessons: null, usualLessons: null };
  const recent = acc.recent.slice(-RECENT_ERROR_LESSONS);
  const presses = recent.reduce((a, r) => a + r[0] + r[1], 0);
  const recentErrorRate = recent.reduce((a, r) => a + r[1], 0) / presses;
  const perLesson = presses / recent.length;
  const limit = 1 - minAccuracy + 1e-9;
  const lessonsAt = (rate: number): number | null => {
    let m = st.errorMisses;
    let p = st.errorPresses;
    for (let i = 0; i <= OUTLOOK_LESSONS; i++) {
      if (wilsonLower(m / p, p) <= limit) return i;
      m = (1 - SMOOTHING_ALPHA) * m + rate * perLesson;
      p = (1 - SMOOTHING_ALPHA) * p + perLesson;
    }
    return null;
  };
  return { recentErrorRate, cleanLessons: lessonsAt(0), usualLessons: lessonsAt(recentErrorRate) };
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
  const my = own.reduce((a, s) => a + Math.log(s.filteredTimeToType), 0) / n;
  let cov = 0, dev = 0;
  for (const s of own) {
    cov += (s.index - mx) * (Math.log(s.filteredTimeToType) - my);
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
 * - accuracy: the errors of all open keys together (overallAccuracy), smoothed on with the recent error rate slowly falling.
 * Unlike a polynomial fit of the speed it always gives an answer. Explanation only: it never decides anything.
 */
export function lessonsToOpen(open: readonly LessonKey[], o: { targetCpm: number; minAccuracy: number; minimumLessons: number; lessons: number; recent: (letter: string) => ReadonlyArray<readonly [number, number]> }): number {
  let most = 1;
  let [hits, misses, seen] = [0, 0, 0];
  // a key never timed is taken as a third slower than the learner's middle key: a fast typist has a new letter ready in a few lessons
  const known = open.flatMap((k) => (k.confidence == null ? [] : [Math.log(k.confidence)])).sort((a, b) => a - b);
  const unknown = Math.log(4 / 3) - (known[known.length >> 1] ?? 0);
  for (const k of open) {
    most = Math.max(most, o.minimumLessons - k.stats.sampleCount);
    const way = k.confidence == null ? unknown : -Math.log(k.confidence);
    if (way > 0) most = Math.max(most, way / keyPace(k.stats.samples, o.lessons));
    const recent = o.recent(k.letter);
    seen = Math.max(seen, recent.length);
    for (const [h, m] of recent) {
      hits += h;
      misses += m;
    }
  }
  const stats = open.map((k) => k.stats);
  if (seen > 0 && !overallAccuracy(stats, o.minAccuracy).reached) {
    const perLesson = (hits + misses) / seen;
    let rate = misses / (hits + misses);
    let m = stats.reduce((a, k) => a + k.errorMisses, 0);
    let p = stats.reduce((a, k) => a + k.errorPresses, 0);
    let lessons = 0;
    while (lessons < FORECAST_LIMIT && wilsonLower(m / p, p) > 1 - o.minAccuracy + 1e-9) {
      lessons++;
      rate *= ERROR_DECAY;
      m = (1 - SMOOTHING_ALPHA) * m + rate * perLesson;
      p = (1 - SMOOTHING_ALPHA) * p + perLesson;
    }
    most = Math.max(most, lessons);
  }
  return Math.min(FORECAST_LIMIT, most);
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
 * line through the speed of the last FORECAST_LESSONS lessons. A cubic fit is fine for the next few lessons but wild far ahead.
 */
export const FORECAST_LESSONS = 50;
export function goalForecast(lessons: ReadonlyArray<{ cpm: number; activeMs: number }>, goalCpm: number): GoalForecast | null {
  const recent = lessons.slice(-FORECAST_LESSONS);
  if (recent.length < 10) return null;
  const xs = recent.map((_, i) => i + 1);
  const model = polynomialRegression(xs, recent.map((l) => l.cpm), 1);
  const slope = model.derivative().eval(0);
  const now = model.eval(xs.length);
  const meanMs = recent.reduce((a, l) => a + l.activeMs, 0) / recent.length;
  if (now >= goalCpm) return { cpmPerLesson: Math.round(slope * 100) / 100, lessonsToGoal: 0, hoursToGoal: 0 };
  if (!(slope > 0)) return { cpmPerLesson: Math.round(slope * 100) / 100, lessonsToGoal: null, hoursToGoal: null };
  const lessonsToGoal = Math.ceil((goalCpm - now) / slope);
  return { cpmPerLesson: Math.round(slope * 100) / 100, lessonsToGoal, hoursToGoal: Math.round(((lessonsToGoal * meanMs) / 3600000) * 10) / 10 };
}

/** share of the daily goal reached by today's typing time (can exceed 1) */
export const dailyGoalProgress = (todayMs: number, goalMinutes: number): number => (goalMinutes > 0 ? todayMs / 60000 / goalMinutes : 0);
