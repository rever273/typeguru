import { DEFAULT_GOAL_WPM, MAX_TRAINING_WPM, MIN_UNLOCK_WPM, TRAINING_SPEED_GUIDE, type TrainingRecommendation, type TrainingTargets, type TypingLanguage } from "@typeguru/contracts";
import { keyTimingCpm, MIN_KEYS } from "./guided.js";
import { implausibleKeys, TOP_MAX_WPM } from "./leaderboard.js";
import type { KeySettings, LessonRecord } from "./lessons.js";

export const TRAINING_POLICY = { version: 4, window: 24, initial: 3, chars: 400, periodic: 10, plateau: 20, accepted: 10, dismissed: 30, minChange: 5, accuracyGap: 5 } as const;

/** the settings that shape a lesson; numbers are appended only when on, so the configurations saved before them stay equal */
export function trainingConfiguration(settings: KeySettings): string {
  const parts = [settings.typingKeysTargetWpm ?? 40, settings.typingKeysGoalWpm ?? DEFAULT_GOAL_WPM, settings.typingKeysMinAccuracy ?? 95,
    settings.typingKeysWords ?? 0, settings.typingKeysCapitals ?? 0, settings.typingKeysPunctuation ?? 0];
  if (settings.typingKeysNumbers || settings.typingKeysPseudoPercent != null) parts.push(settings.typingKeysNumbers ?? 0);
  if (settings.typingKeysPseudoPercent != null) parts.push(settings.typingKeysPseudoPercent);
  return parts.join(":");
}

export function issuedTrainingTargets(configuration?: string): TrainingTargets {
  if (!configuration || !/^\d+(?::\d+){5,7}$/.test(configuration)) return {};
  const [typingKeysTargetWpm, typingKeysGoalWpm, typingKeysMinAccuracy] = configuration.split(":").map(Number);
  return { typingKeysTargetWpm, typingKeysGoalWpm, typingKeysMinAccuracy };
}

export interface TrainingSample {
  id: string;
  startedAt?: string;
  configuration: string;
  open: string;
  wpm: number;
  chars: number;
  errors: number;
  letters: Array<[letter: string, cpm: number | null]>;
}

export function trainingSample(record: LessonRecord, wpm: number): TrainingSample | null {
  const chars = record.charsTyped - record.errors;
  if (!record.practiceConfig || record.status !== "completed" || chars < 100 || wpm <= 0 || wpm > TOP_MAX_WPM || implausibleKeys(record.letters)) return null;
  return { id: record.id, startedAt: record.startedAt, configuration: record.practiceConfig, open: record.open.join(""), wpm, chars, errors: record.errors,
    letters: record.letters.filter((key) => key.hits > 0).map((key) => [key.letter, keyTimingCpm(key.meanMs)]) };
}

const median = (numbers: number[]): number => {
  const sorted = [...numbers].sort((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)]! + sorted[Math.floor(sorted.length / 2)]!) / 2;
};
const pooled = (samples: TrainingSample[]): number => {
  const chars = samples.reduce((sum, s) => sum + s.chars, 0);
  return 100 * chars / (chars + samples.reduce((sum, s) => sum + s.errors, 0));
};
const speed = (samples: TrainingSample[]): number => median(samples.map((s) => s.wpm));
const overallChars = (samples: TrainingSample[]): number => samples.reduce((sum, s) => sum + s.chars, 0);
const enough = (samples: TrainingSample[]): boolean => samples.length >= TRAINING_POLICY.initial && overallChars(samples) >= TRAINING_POLICY.chars;

function improving(samples: TrainingSample[]): boolean {
  const midpoint = Math.floor(samples.length / 2);
  const before = speed(samples.slice(0, midpoint));
  return speed(samples.slice(midpoint)) - before >= Math.max(2, before * 0.1);
}

function observations(samples: TrainingSample[], letter: string): Array<number | null> {
  return samples.flatMap((s) => s.letters.filter(([key]) => key === letter).map(([, cpm]) => cpm));
}

function timedLetters(samples: TrainingSample[], letters: Iterable<string>): Array<{ letter: string; wpm: number }> {
  return [...letters].flatMap((letter) => {
    const times = observations(samples, letter).filter((time): time is number => time !== null);
    return times.length >= 2 ? [{ letter, wpm: median(times) / 5 }] : [];
  });
}

function higherUnlock(keys: ReturnType<typeof timedLetters>, current: number, observed: number, bestCpm?: Record<string, number | null>) {
  const lowerQuartile = keys[Math.floor((keys.length - 1) * 0.25)]!.wpm;
  const best = bestCpm && keys.flatMap(({ letter }) => bestCpm[letter] == null ? [] : [bestCpm[letter]! / 5]);
  if (bestCpm && !best?.length) return undefined;
  const firstBlocker = best?.length ? Math.floor(Math.min(...best)) + 1 : 0;
  const minimum = Math.max(Math.floor(lowerQuartile) + 1, current + TRAINING_POLICY.minChange, firstBlocker);
  const ceiling = Math.min(Math.floor(observed * 1.15), MAX_TRAINING_WPM);
  const manageable = (value: number) => value <= ceiling
    && (keys.filter(({ wpm }) => wpm < value).length <= Math.ceil(keys.length / 2) || value <= median(keys.map(({ wpm }) => wpm)) + 2);
  const rounded = Math.max((Math.floor(lowerQuartile / 5) + 1) * 5, minimum);
  const proposed = manageable(rounded) ? rounded : manageable(minimum) ? minimum : null;
  return proposed === null ? undefined : { proposed, practiceLetters: keys.filter(({ wpm }) => wpm < proposed).slice(0, 4).map(({ letter }) => letter) };
}

/** Adjacent expansion still gives repeated observations of the preceding open letters. */
function adjacent(previous: string, next: string): boolean {
  return next.length - previous.length <= 1 && [...previous].every((letter) => next.includes(letter));
}

function goalOptions(reference: number, current: number, unlock: number, direction: "raise" | "lower"): number[] {
  const band = TRAINING_SPEED_GUIDE.findLast((row) => row.unlock[0] <= reference) ?? TRAINING_SPEED_GUIDE[0];
  const [lower, upper] = band.goal;
  if (direction === "lower" && current - upper < TRAINING_POLICY.minChange) return [];
  const limit = direction === "raise" && band.label === "advanced" ? Math.min(upper, Math.ceil((reference + 20) / 5) * 5) : upper;
  const viable = Array.from({ length: (limit - lower) / 5 + 1 }, (_, i) => lower + i * 5).filter((value) =>
    value > unlock && (direction === "raise" ? value - current : current - value) >= TRAINING_POLICY.minChange);
  return viable.slice(direction === "raise" ? -2 : -3);
}

export function recommendTraining(recent: TrainingSample[], settings: TrainingTargets, configuration: string,
  layout: { lang: TypingLanguage; alphabet: readonly string[]; complete: boolean; unlockBestCpm?: Record<string, number | null> }, lessonId: string): TrainingRecommendation | null {
  const last = recent.at(-1);
  if (!last || last.configuration !== configuration || last.id !== lessonId) return null;
  const compatible = recent.slice(recent.findLastIndex((s) => s.configuration !== configuration) + 1);
  const stable = compatible.slice(compatible.findLastIndex((s) => s.open !== last.open) + 1);
  let comparable = [last];
  for (let i = compatible.length - 2; i >= 0 && comparable.length < TRAINING_POLICY.periodic; i--) {
    const sample = compatible[i]!;
    if (!adjacent(sample.open, comparable[0]!.open)) break;
    comparable.unshift(sample);
  }
  const samples = layout.complete ? stable : comparable;
  if (!enough(samples)) return null;
  const unlock = settings.typingKeysTargetWpm ?? 40;
  const goal = settings.typingKeysGoalWpm ?? DEFAULT_GOAL_WPM;
  const accuracy = settings.typingKeysMinAccuracy ?? 95;
  const observedAccuracy = pooled(samples);
  const observedSpeed = speed(samples);
  const changes: TrainingRecommendation["changes"] = [];
  let unlockProposal: number | undefined;
  let practiceLetters: string[] | undefined;
  let goalDirection: "raise" | "lower" | undefined;
  const plateau = stable.length >= TRAINING_POLICY.plateau && !improving(stable);

  if (!layout.complete) {
    const fastToUnlock = observedSpeed >= unlock * 1.25
      && samples.filter((sample) => sample.wpm >= unlock * 1.2).length >= Math.ceil(samples.length * 0.75);
    const fastToGoal = observedSpeed >= goal * 1.1
      && samples.filter((sample) => sample.wpm >= goal).length >= Math.ceil(samples.length * 0.75);
    if (fastToUnlock || fastToGoal) {
      const firstOpen = samples[0]!.open;
      const keys = timedLetters(samples, firstOpen).sort((a, b) => a.wpm - b.wpm);
      if (keys.length >= Math.ceil(firstOpen.length * 0.75)) {
        const increase = fastToUnlock ? higherUnlock(keys, unlock, observedSpeed, layout.unlockBestCpm) : undefined;
        unlockProposal = increase?.proposed;
        practiceLetters = increase?.practiceLetters;
        if (fastToGoal) goalDirection = "raise";
      }
    }
    if (!fastToUnlock && enough(stable)) {
      const early = last.open.length === MIN_KEYS && speed(stable) <= unlock * 0.4;
      if ((early || (plateau && speed(stable) < unlock * 0.8)) && !improving(stable)) {
        const keys = timedLetters(stable, last.open);
        if (keys.length === last.open.length) {
          const reachable = Math.round(Math.min(speed(stable) * 1.15, Math.min(...keys.map(({ wpm }) => wpm)) * 1.08));
          if (reachable >= MIN_UNLOCK_WPM && unlock - reachable >= TRAINING_POLICY.minChange) {
            unlockProposal = reachable;
            if (early && speed(stable) <= goal * 0.4) goalDirection = "lower";
          }
        }
      }
    }
  } else if (samples.length >= TRAINING_POLICY.periodic && last.open.length === layout.alphabet.length) {
    const coverage = layout.alphabet.map((letter) => observations(samples, letter).length);
    const atGoal = samples.filter((sample) => sample.wpm >= goal).length;
    if (coverage.every((count) => count > 0) && coverage.filter((count) => count >= 2).length >= Math.ceil(coverage.length * 0.9)
      && atGoal >= Math.ceil(samples.length * 0.8)) {
      goalDirection = "raise";
    }
  }
  if (plateau && speed(stable) <= goal * 0.65) goalDirection = "lower";
  const optionFloor = layout.complete ? 0 : unlockProposal ?? unlock;
  const options = goalDirection ? goalOptions(unlockProposal ?? observedSpeed * 1.1, goal, optionFloor, goalDirection) : [];
  if (unlockProposal !== undefined && (unlockProposal < goal || options.length > 0)) {
    changes.push({ field: "typingKeysTargetWpm", current: unlock, proposed: unlockProposal, ...(practiceLetters?.length ? { practiceLetters } : {}) });
  }
  if (options.length) changes.push({ field: "typingKeysGoalWpm", current: goal, proposed: options[0]!, options });
  if (accuracy < 95 && observedAccuracy >= 95 && observedAccuracy - accuracy >= TRAINING_POLICY.accuracyGap) {
    changes.push({ field: "typingKeysMinAccuracy", current: accuracy, proposed: 95 });
  }
  else if (stable.length >= TRAINING_POLICY.plateau) {
    const sustained = pooled(stable);
    if (sustained >= 89 && accuracy - sustained >= TRAINING_POLICY.accuracyGap
      && pooled(stable.slice(-10)) - pooled(stable.slice(0, 10)) < 0.5) {
      const proposed = Math.max(90, Math.min(97, Math.floor(sustained) + 1));
      changes.push({ field: "typingKeysMinAccuracy", current: accuracy, proposed });
    }
  }
  return changes.length ? { lang: layout.lang, lessonId, policy: TRAINING_POLICY.version, ...(layout.complete ? {} : { unlockWpm: unlock }), wpm: Math.round(observedSpeed * 10) / 10,
    accuracy: Math.round(observedAccuracy * 10) / 10, changes } : null;
}
