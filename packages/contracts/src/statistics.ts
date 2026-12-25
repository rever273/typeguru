/** Contracts: statistics. */
import { z } from "zod";
import { TypingKeysGoalForecastSchema, TypingKeyStateSchema } from "./keys.js";
import { TypingLanguageSchema } from "./settings.js";

const Point = z.object({ at: z.string(), value: z.number(), status: z.string() }).strict();

/** the per-key view (derived from the raw key and letter-pair facts) */
export const TypingKeyboardAnalyticsSchema = z
  .object({
    goalCpm: z.number().int(),
    /** the accuracy a key must keep (0..1); the share of wrong presses it may have is 1 minus this */
    minAccuracy: z.number(),
    keys: z.array(
      z
        .object({
          letter: z.string(),
          lessons: z.number().int(),
          /** speed over the latest presses now and the best it ever was, characters per minute */
          cpm: z.number().nullable(),
          bestCpm: z.number().nullable(),
          /** against the goal: 1 = at the goal speed */
          confidence: z.number().nullable(),
          bestConfidence: z.number().nullable(),
          hits: z.number().int(),
          misses: z.number().int(),
          errorRate: z.number().nullable(),
          readiness: z.number(),
          /** the key's learning curve: its speed in each lesson, and over its latest presses after it (`smoothed`), oldest first */
          curve: z.array(z.object({ at: z.string(), cpm: z.number(), smoothed: z.number() }).strict()),
        })
        .strict(),
    ),
    /** straight line through the speed of the last 50 lessons, to the goal */
    forecast: TypingKeysGoalForecastSchema.nullable(),
    /** progress heatmap: the last lessons (oldest first), and for each the keys that were pressed in it */
    grid: z.array(z.object({ at: z.string(), keys: z.array(z.object({ letter: z.string(), hits: z.number().int(), misses: z.number().int(), cpm: z.number().nullable() }).strict()) }).strict()),
  })
  .strict();
export type TypingKeyboardAnalytics = z.infer<typeof TypingKeyboardAnalyticsSchema>;

export const StatsDaysSchema = z.enum(["7", "30", "90", "all"]);
export type StatsDays = z.infer<typeof StatsDaysSchema>;

export const StatsSchema = z
  .object({
    /** the typing layout these figures are of, and every layout the owner has practised */
    language: TypingLanguageSchema.optional(),
    languages: z.array(TypingLanguageSchema).optional(),
    window: z.object({ days: z.number().nullable(), timezone: z.string() }).strict(),
    /**
     * what one point of the progress charts (speed, accuracy, open keys, duration, streak) stands for: a lesson, or - when the window
     * holds more lessons than are read per request - one active day (the learner's own calendar day)
     */
    granularity: z.enum(["lesson", "day"]),
    /** the owner's derived figures are being rebuilt from the raw lessons (after a rules change): what is shown is what has been counted so far */
    rebuilding: z.boolean(),
    summary: z
      .object({
        totalActiveMs: z.number(),
        attempts: z.number().int(),
        completed: z.number().int(),
        interrupted: z.number().int(),
        avgWpm: z.number().nullable(),
        maxWpm: z.number().nullable(),
        avgAccuracy: z.number().nullable(),
        /** characters typed in all finished lessons, wrong keys included */
        totalChars: z.number().int(),
        bestCharStreak: z.number().int().nullable(),
        /** the alphabet now and the speeds it is judged by */
        keyBuilder: z.object({ openKeys: z.number().int(), focused: z.string().nullable(), targetCpm: z.number().int(), goalCpm: z.number().int(), currentCpm: z.number().int(), keys: z.array(TypingKeyStateSchema) }).strict(),
      })
      .strict(),
    /** letter pairs that are slow or often mistyped */
    keyInsights: z
      .object({
        slowPairs: z.array(z.object({ pair: z.string(), meanMs: z.number(), count: z.number().int() }).strict()),
        errorPairs: z.array(z.object({ pair: z.string(), errorRate: z.number(), count: z.number().int() }).strict()),
        typicalMs: z.number().nullable(),
      })
      .strict(),
    series: z
      .object({
        /** every day of the window, zero when nothing happened */
        daily: z.array(z.object({ date: z.string(), attempts: z.number().int(), activeSeconds: z.number().int(), chars: z.number().int(), cumulativeChars: z.number().int() }).strict()),
        duration: z.array(Point),
        charStreak: z.array(z.object({ at: z.string(), value: z.number().int().nullable(), status: z.string() }).strict()),
        /** open keys and the target speed when each lesson was made */
        keyProgress: z.array(
          z
            .object({
              at: z.string(),
              open: z.number().int(),
              targetCpm: z.number().int(),
              /** the lesson's own speed and accuracy (percent) */
              wpm: z.number(),
              accuracy: z.number().nullable(),
              /** the accuracy limit a key must keep to count as reached, percent */
              accuracyLimit: z.number(),
              /** letters that opened since the previous finished lesson */
              newKeys: z.array(z.string()),
            })
            .strict(),
        ),
      })
      .strict(),
    keyboard: TypingKeyboardAnalyticsSchema,
  })
  .strict();
export type Stats = z.infer<typeof StatsSchema>;
