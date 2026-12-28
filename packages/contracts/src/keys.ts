/** Contracts: Key Builder. */
import { z } from "zod";
import { TypingLanguageSchema, TypingSettingsSchema } from "./settings.js";
import { TRAINING_TARGET_FIELDS } from "./values.js";

const Counters = { activeMs: z.number().int().min(0).max(3_600_000), charsTyped: z.number().int().min(0).max(100_000), errors: z.number().int().min(0).max(100_000) };

/** letter-pair facts of a lesson: "th" typed correctly `count` times in `totalMs` of key intervals, `errors` wrong keys when the second letter was expected */
export const KeyStatSchema = z.object({ pair: z.string().regex(/^[\p{Ll}-]{2}$/u), count: z.number().int().min(0).max(100000), totalMs: z.number().int().min(0).max(100_000_000), errors: z.number().int().min(0).max(100000) }).strict();
export type KeyStatPayload = z.infer<typeof KeyStatSchema>;
const KeyStats = z.array(KeyStatSchema).max(1200).optional();

export const TypingAbortRequestSchema = z.object({ activeMs: Counters.activeMs.optional(), charsTyped: Counters.charsTyped.optional(), errors: Counters.errors.optional() }).strict();
export type TypingAbortRequest = z.infer<typeof TypingAbortRequestSchema>;

export const TypingKeyStateSchema = z
  .object({
    letter: z.string(),
    included: z.boolean(),
    focused: z.boolean(),
    /** the key's speed over its latest presses against the target; 1 = at the target speed */
    confidence: z.number().nullable(),
    bestConfidence: z.number().nullable(),
    /** speed of this key over its latest presses, characters per minute */
    cpm: z.number().nullable(),
    lessons: z.number().int(),
    /** share of wrong presses among the latest ones of this key */
    errorRate: z.number().nullable(),
    /** speed and accuracy together: 1 or more = the key has reached the target */
    readiness: z.number(),
    /** Whether the unrounded speed meets the target with enough timed lessons. */
    speedReady: z.boolean().optional(),
    /** Same goal-speed and accuracy readiness as the analytics heatmap; absent in older cached plans. */
    goalReadiness: z.number().optional(),
  })
  .strict();
export type TypingKeyState = z.infer<typeof TypingKeyStateSchema>;

/** `progress`: the keys of every practised layout as they stand now, for the drawn keyboard of the settings page */
export const SettingsViewSchema = z
  .object({
    values: TypingSettingsSchema,
    revision: z.string().nullable().optional(),
    alphabetComplete: z.partialRecord(TypingLanguageSchema, z.boolean()).optional(),
    progress: z.partialRecord(TypingLanguageSchema, z.object({ keys: z.array(TypingKeyStateSchema), targetCpm: z.number().int(), goalCpm: z.number().int() }).strict()).optional(),
  })
  .strict();
export type SettingsView = z.infer<typeof SettingsViewSchema>;

/** `word` = a real English word, `pseudo` = an invented letter sequence that trains the open keys */
export const TypingKeyTokenSchema = z.object({ text: z.string(), kind: z.enum(["word", "pseudo"]) }).strict();
export type TypingKeyToken = z.infer<typeof TypingKeyTokenSchema>;

export const TypingKeysStartResponseSchema = z
  .object({
    lessonId: z.string(),
    lessonNumber: z.number().int().positive(),
    /** the target of the current stage, characters per minute */
    targetCpm: z.number().int(),
    goalCpm: z.number().int(),
    keys: z.array(TypingKeyStateSchema),
    tokens: z.array(TypingKeyTokenSchema),
    /** the typing layout of the lesson; absent in plans cached before there were two */
    lang: TypingLanguageSchema.optional(),
    /** the opaque tag of the owner this lesson belongs to (see Me.ownerTag) */
    ownerTag: z.string().optional(),
    /** where the learner stands before this lesson, for the bar over it (derived, read only); absent in older cached plans */
    outlook: z
      .object({
        /** median speed of the recent lessons; null before the first */
        currentCpm: z.number().int().nullable(),
        minAccuracy: z.number(),
        /** all open keys together as the unlock rule judges them (`nextKey.accuracy.errorBound`); null without presses */
        errorRate: z.number().nullable(),
        accuracyReached: z.boolean(),
        /** lessons until the next letter opens at the learner's own pace (a forecast, one decimal); null when all are open and before the first lesson */
        lessonsToNext: z.number().nullable(),
        /** rough lessons until the goal speed (0 = reached); null without a trend */
        lessonsToGoal: z.number().int().nullable(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type TypingKeysStartResponse = z.infer<typeof TypingKeysStartResponseSchema>;

const KeyFact = z.object({ letter: z.string().regex(/^\p{Ll}$/u), hits: z.number().int().min(0).max(10000), misses: z.number().int().min(0).max(10000), meanMs: z.number().int().min(0).max(60000) }).strict();
/** at most 64 KB; `timezone` (an IANA name) only decides which calendar day "lessons today" counts; it is never stored */
export const TypingKeysCompleteRequestSchema = z
  .object({ ...Counters, keys: z.array(KeyFact).max(32), keyStats: KeyStats, wordErrors: z.array(z.number().int().min(0).max(100_000)).max(1000), bestCharStreak: z.number().int().min(0).max(100000).optional(), timezone: z.string().min(1).max(64).optional() })
  .strict();
export type TypingKeysCompleteRequest = z.infer<typeof TypingKeysCompleteRequestSchema>;

export const TypingKeysGoalForecastSchema = z.object({ cpmPerLesson: z.number(), lessonsToGoal: z.number().int().nullable(), hoursToGoal: z.number().nullable() }).strict();

export const TypingKeysResultSchema = z
  .object({
    /** Absent in historical reports that used the previous opening policy. */
    progressPolicy: z.literal("recover-current-v1").optional(),
    lessonId: z.string(),
    lessonNumber: z.number().int(),
    targetCpm: z.number().int(),
    goalCpm: z.number().int(),
    /** median speed of the recent lessons */
    currentCpm: z.number().int(),
    goalForecast: TypingKeysGoalForecastSchema.nullable(),
    cpm: z.number(),
    wpm: z.number(),
    accuracy: z.number(),
    activeMs: z.number().int(),
    errors: z.number().int(),
    /** speed of the previous completed lesson, for comparison */
    previousCpm: z.number().nullable(),
    xpAwarded: z.number().int(),
    /** the words of the lesson by wrong keys (XP rule v2): without one, with one, with two or more; absent on a lesson paid by v1 */
    xpWords: z.object({ clean: z.number().int(), one: z.number().int(), many: z.number().int() }).strict().optional(),
    keys: z.array(TypingKeyStateSchema),
    /** letters this lesson opened */
    newKeys: z.array(z.string()),
    /** what the next letter waits for: every open key against the stage target, with this lesson's numbers and a rough outlook */
    nextKey: z
      .object({
        /** the letter that opens next; null when the whole alphabet is open */
        letter: z.string().nullable(),
        targetCpm: z.number().int(),
        minAccuracy: z.number(),
        /** 0..1: how close every open key is to the target (mean of each key's weaker part, speed or accuracy); 1 opens the next letter */
        progress: z.number(),
        /** lessons until it opens at the learner's own pace, as `outlook.lessonsToNext`; absent on older reports */
        lessonsToNext: z.number().nullable().optional(),
        /** all open keys together: this is what is judged for accuracy (a single key is not) */
        accuracy: z.object({ errorRate: z.number().nullable(), errorBound: z.number().nullable(), reached: z.boolean(), progress: z.number() }).strict(),
        keys: z.array(
          z
            .object({
              letter: z.string(),
              /** lessons this key has facts from */
              lessons: z.number().int(),
              /** lessons with the key still needed before it can count as reached at the current stage; 0 = enough */
              lessonsNeeded: z.number().int(),
              /** 0..1: speed against the target */
              speedProgress: z.number(),
              /** 0..1: how far the key is from the accuracy limit (1 = within it) */
              accuracyProgress: z.number(),
              /** the key's speed over its latest presses: this is what is judged */
              cpm: z.number().nullable(),
              /** the best that speed ever was */
              bestCpm: z.number().nullable(),
              /** share of wrong presses among the latest ones */
              errorRate: z.number().nullable(),
              /** its lower bound allowing for chance: what is judged against the limit */
              errorBound: z.number().nullable(),
              /** raw share of wrong presses over the key's last 10 lessons */
              recentErrorRate: z.number().nullable(),
              speedReached: z.boolean(),
              accuracyReached: z.boolean(),
              /** the fewest lessons for the accuracy part: every one without a mistake on this key */
              cleanLessonsLeft: z.number().int().nullable(),
              /** this lesson only */
              lesson: z.object({ cpm: z.number().nullable(), hits: z.number().int(), misses: z.number().int() }).strict().nullable(),
            })
            .strict(),
        ),
      })
      .strict(),
    lessonsToday: z.number().int(),
    /** what this lesson changed in the totals of its layout, for the encouragement after it; absent on older reports and during a rebuild */
    highlights: z
      .object({
        speedRecord: z.boolean(), accuracyRecord: z.boolean(), charsBefore: z.number().int(), charsTotal: z.number().int(),
        /** the layout's average speed (WPM) and accuracy (%) over all its lessons, this one included */
        averageWpm: z.number().optional(), averageAccuracy: z.number().optional(),
        /** active typing on the learner's calendar day of this lesson, all layouts, this lesson included */
        todayActiveMs: z.number().int().optional(),
      })
      .strict()
      .optional(),
    /** a guest after the 5th or 10th completed lesson: show the sign-in notice once (never set for accounts or on a repeated request) */
    remind: z.union([z.literal(5), z.literal(10)]).optional(),
    recommendation: z.object({ lang: TypingLanguageSchema, lessonId: z.string(), policy: z.number(), wpm: z.number(), accuracy: z.number(), unlockWpm: z.number().optional(),
      changes: z.array(z.object({ field: z.enum(TRAINING_TARGET_FIELDS), current: z.number(), proposed: z.number(), options: z.array(z.number().int()).min(1).max(3).optional(), practiceLetters: z.array(z.string()).max(4).optional() }).strict()) }).strict().optional(),
  })
  .strict();
export type TypingKeysResult = z.infer<typeof TypingKeysResultSchema>;

export const KeysOverviewSchema = z.object({ nextLesson: z.number().int(), openKeys: z.number().int(), focused: z.string().nullable() }).strict();
export type KeysOverview = z.infer<typeof KeysOverviewSchema>;
