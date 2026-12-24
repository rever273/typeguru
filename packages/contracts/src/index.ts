import { z } from "zod";

/**
 * The API of TypeGuru (Zod schemas and their types). Shapes follow the Key Builder part of the source app, without translations.
 * The server validates every request with these; the browser only uses the types.
 */

/** Key Builder: letters open one by one as the open ones reach the target speed */
export const TYPING_KEYS_RULES_VERSION = "keys-guided-v9";
/**
 * Top v2 replays historical lessons with the lower qualification threshold; the key-opening gate is independent. keys-guided-v9 takes a
 * key's speed over its latest presses (SPEED_FULL_PRESSES), so every stored state is rebuilt from the raw lessons.
 */
export const TYPING_KEYS_STATE_RULES_VERSION = "keys-guided-v9/top-v2";
/** typing-keys-xp-v2 (TG_006): per word of the text +3 without a wrong key, +1 with one, -1 with two or more; a lesson never pays less than 0. v1 rows stay in the ledger */
export const TYPING_KEYS_XP_VERSION = "typing-keys-xp-v2";
export const TYPING_KEYS_XP_VERSION_V1 = "typing-keys-xp-v1";
/** version of the compact per-lesson facts stored in the database (see migrations/0001_init.sql); 2 = the string encodings of apps/worker/src/factsCodec.ts (D99) */
export const KEY_FACTS_VERSION = 2;

export const ErrorEnvelopeSchema = z.object({ error: z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() }).strict() }).strict();
export type ErrorEnvelope = z.infer<typeof ErrorEnvelopeSchema>;

// ---------- identity and XP ----------

export const XpSchema = z.object({ total: z.number().int(), level: z.number().int(), withinLevel: z.number().int(), threshold: z.number().int() }).strict();
export type Xp = z.infer<typeof XpSchema>;

/**
 * `user` is present for a signed-in account only; the email is private (shown to its owner, never public).
 * `ownerTag` is an opaque per-owner tag (not the owner id; null = no guest yet) that the browser keeps next to results it could not save;
 * `mergedTags` are the tags of the guests this account has absorbed, whose unsaved results are now the account's.
 */
export const MeSchema = z
  .object({
    guest: z.boolean(),
    xp: XpSchema,
    /** the e-mail is private (shown to its owner, never public); `avatarSeed` is the public seed of the avatar (not the id), `country` the flag source of this account */
    user: z.object({ name: z.string(), email: z.string(), avatarSeed: z.string().nullable(), hasAvatar: z.boolean().optional(), country: z.string().nullable(), showCountry: z.boolean() }).strict().optional(),
    ownerTag: z.string().nullable(),
    mergedTags: z.array(z.string()),
  })
  .strict();
export type Me = z.infer<typeof MeSchema>;

export const PrivacyUpdateSchema = z.object({ showCountry: z.boolean() }).strict();
export type PrivacyUpdate = z.infer<typeof PrivacyUpdateSchema>;

// ---------- settings (typing only) ----------

export const DEFAULT_DAILY_GOAL_MINUTES = 15;
/** Goal speed used when no value has been saved. */
export const DEFAULT_GOAL_WPM = 75;
export const MIN_UNLOCK_WPM = 10;
export const MAX_TRAINING_WPM = 150;

/** Illustrative ranges shared by Settings help and the recommendation policy. */
export const TRAINING_SPEED_GUIDE = [
  { label: "starting", speed: [10, 20], unlock: [MIN_UNLOCK_WPM, 23], goal: [20, 35] },
  { label: "learning", speed: [20, 35], unlock: [23, 40], goal: [35, 55] },
  { label: "intermediate", speed: [35, 55], unlock: [40, 63], goal: [55, 80] },
  { label: "experienced", speed: [55, 80], unlock: [63, 92], goal: [80, 110] },
  { label: "advanced", speed: [80, MAX_TRAINING_WPM], unlock: [90, MAX_TRAINING_WPM], goal: [105, MAX_TRAINING_WPM] },
] as const;

/** the typing layouts: what is typed, independent of the interface language */
import { TYPING_LANGUAGES, type TypingLanguage } from "./typingProfiles.js";
export { TYPING_LANGUAGES, TYPING_PROFILES, layoutRecord, typingGoal, type TypingLanguage } from "./typingProfiles.js";
export const TypingLanguageSchema = z.enum(TYPING_LANGUAGES);


export const TrainingTargetsSchema = z.object({
  typingKeysTargetWpm: z.number().int().min(MIN_UNLOCK_WPM).max(MAX_TRAINING_WPM).optional(),
  typingKeysGoalWpm: z.number().int().min(20).max(MAX_TRAINING_WPM).optional(),
  typingKeysMinAccuracy: z.number().int().min(80).max(100).optional(),
}).strict();
export type TrainingTargets = z.infer<typeof TrainingTargetsSchema>;
export const TRAINING_TARGET_FIELDS = ["typingKeysTargetWpm", "typingKeysGoalWpm", "typingKeysMinAccuracy"] as const;
export type TrainingTargetField = typeof TRAINING_TARGET_FIELDS[number];

export const TypingSettingsSchema = z
  .object({
    /** Key Builder ("Target speed"): every open key must reach this speed, WPM, before the next letter opens. Missing means 40 */
    typingKeysTargetWpm: TrainingTargetsSchema.shape.typingKeysTargetWpm,
    /** Key Builder: the speed you are working towards, WPM. Missing means DEFAULT_GOAL_WPM. */
    typingKeysGoalWpm: TrainingTargetsSchema.shape.typingKeysGoalWpm,
    /** Key Builder: a key counts as reached only with at least this accuracy, percent; missing means 95 */
    typingKeysMinAccuracy: TrainingTargetsSchema.shape.typingKeysMinAccuracy,
    trainingTargets: z.partialRecord(TypingLanguageSchema, TrainingTargetsSchema).optional(),
    trainingRecommendations: z.boolean().optional(),
    /** key and completion sounds; missing means enabled */
    typingSoundsEnabled: z.boolean().optional(),
    /** the share of words (percent) with a capital letter / a punctuation character; missing means 0 */
    typingKeysCapitals: z.number().int().min(0).max(100).optional(),
    typingKeysPunctuation: z.number().int().min(0).max(100).optional(),
    /** the share of words (percent) replaced by numbers of 1-3 digits; 100 = numbers only; missing means 0 */
    typingKeysNumbers: z.number().int().min(0).max(100).optional(),
    /** null or missing uses the adaptive share. */
    typingKeysPseudoPercent: z.number().int().min(0).max(100).nullable().optional(),
    /** longer lessons, percent added to the base length (up to four times as long); missing means 0 */
    typingKeysWords: z.number().int().min(0).max(300).optional(),
    /** the practice goal of a day in minutes, 0 = none; missing means DEFAULT_DAILY_GOAL_MINUTES */
    typingDailyGoalMinutes: z.number().int().min(0).max(60).optional(),
    /** missing means "en" */
    typingLanguage: TypingLanguageSchema.optional(),
    /** A provisional layout follows the interface until the learner starts or explicitly chooses a layout. */
    typingLanguageAuto: z.boolean().optional(),
  })
  .strict();
export type TypingSettings = z.infer<typeof TypingSettingsSchema>;

export const SettingsViewSchema = z.object({ values: TypingSettingsSchema, revision: z.string().nullable().optional(), alphabetComplete: z.partialRecord(TypingLanguageSchema, z.boolean()).optional() }).strict();
export type SettingsView = z.infer<typeof SettingsViewSchema>;

/** `last`: a closing page sends its newest values, they are put on top of whatever revision is there */
export const PracticeSettingsUpdateSchema = z.object({ revision: z.string().nullable(), values: TypingSettingsSchema, last: z.literal(true).optional() }).strict();
export const RecommendationActionSchema = z.object({
  lessonId: z.string().min(1).max(64),
  action: z.enum(["apply", "dismiss", "disable"]),
  fields: z.array(z.enum(TRAINING_TARGET_FIELDS)).max(3).optional(),
  goalWpm: TrainingTargetsSchema.shape.typingKeysGoalWpm,
}).strict();
export type RecommendationAction = z.infer<typeof RecommendationActionSchema>;
export interface TrainingRecommendation {
  lang: TypingLanguage;
  lessonId: string;
  policy: number;
  wpm: number;
  accuracy: number;
  unlockWpm?: number;
  changes: Array<{ field: TrainingTargetField; current: number; proposed: number; options?: number[]; practiceLetters?: string[] }>;
}

/** Legacy targets remain the fallback for layouts that have not saved a separate value. */
export function settingsForLayout(settings: TypingSettings, lang: TypingLanguage): TypingSettings {
  return { ...settings, ...settings.trainingTargets?.[lang] };
}

// ---------- Key Builder ----------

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
    /** target time / smoothed time per press; 1 = at the target speed */
    confidence: z.number().nullable(),
    bestConfidence: z.number().nullable(),
    /** smoothed speed of this key, characters per minute */
    cpm: z.number().nullable(),
    lessons: z.number().int(),
    /** smoothed share of wrong presses of this key */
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
              /** 0..1: best speed against the target */
              speedProgress: z.number(),
              /** 0..1: how far the key is from the accuracy limit (1 = within it) */
              accuracyProgress: z.number(),
              /** the key's smoothed (average) speed now */
              cpm: z.number().nullable(),
              /** the best that smoothed speed ever reached: this is what is judged */
              bestCpm: z.number().nullable(),
              /** smoothed share of wrong presses, weighted by presses */
              errorRate: z.number().nullable(),
              /** its lower bound allowing for chance: what is judged against the limit */
              errorBound: z.number().nullable(),
              /** raw share of wrong presses over the key's last 10 lessons */
              recentErrorRate: z.number().nullable(),
              speedReached: z.boolean(),
              accuracyReached: z.boolean(),
              /** lessons until reached at the recent pace and accuracy; 0 = reached; null = no honest estimate */
              lessonsLeft: z.number().int().nullable(),
              /** the fewest lessons for the accuracy part: every one without a mistake on this key */
              cleanLessonsLeft: z.number().int().nullable(),
              /** this lesson only */
              lesson: z.object({ cpm: z.number().nullable(), hits: z.number().int(), misses: z.number().int() }).strict().nullable(),
            })
            .strict(),
        ),
      })
      .strict(),
    /** speed forecast of the focused key; null while the data is too thin */
    forecast: z.object({ letter: z.string(), cpmPerLesson: z.number(), remainingLessons: z.number().int().nullable(), certainty: z.number() }).strict().nullable(),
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

// ---------- statistics ----------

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
          /** smoothed speed now and the best smoothed speed ever, characters per minute */
          cpm: z.number().nullable(),
          bestCpm: z.number().nullable(),
          /** against the goal: 1 = at the goal speed */
          confidence: z.number().nullable(),
          bestConfidence: z.number().nullable(),
          hits: z.number().int(),
          misses: z.number().int(),
          errorRate: z.number().nullable(),
          readiness: z.number(),
          /** the key's learning curve: raw and smoothed speed per lesson, oldest first */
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

// ---------- Test mode (D134) ----------

/**
 * A test of about 1, 2 or 3 minutes at the person's usual speed: every letter allowed; nothing of it touches the practice progress. A start gives all of its
 * texts, common real words and passages of a book (D236, D245), so that the person switches between them without a request; only one of them is typed.
 */
export const TEST_MINUTES = [1, 2, 3] as const;
export type TestMinutes = (typeof TEST_MINUTES)[number];
/** one word of the Words kind with what each switch of the test adds to it */
export const TestWordSchema = z
  .object({ text: z.string(), capital: z.literal(true).optional(), before: z.string().optional(), after: z.string().optional(), /** stands in the place of the word */ number: z.string().optional() })
  .strict();
export type TestWord = z.infer<typeof TestWordSchema>;
const TestPassageSchema = z.object({ text: z.string(), title: z.string(), author: z.string(), chapter: z.string().optional() }).strict();
export const TestBookSchema = TestPassageSchema.extend({ /** in its place when the numbers are switched off; absent when `text` has none */ numberless: TestPassageSchema.optional() }).strict();
export type TestBook = z.infer<typeof TestBookSchema>;
export const TypingTestStartResponseSchema = z
  .object({
    testId: z.string(),
    lang: TypingLanguageSchema,
    /** three blocks of about a minute each: a test of two minutes is the first two */
    words: z.array(z.array(TestWordSchema)),
    /** passages as printed, for one, two and three minutes; absent when the layout has no books */
    books: z.array(TestBookSchema).optional(),
    /** the personal bests of this layout: of plain texts (small letters alone), and of texts with anything added: capitals, marks or numbers */
    best: z.object({ plain: z.number().nullable(), extra: z.number().nullable() }).strict(),
    /** the first block without anything added, for pages loaded before `words` existed (2026-12-24) */
    tokens: z.array(TypingKeyTokenSchema),
  })
  .strict();
export type TypingTestStartResponse = z.infer<typeof TypingTestStartResponseSchema>;

/** which of the issued texts was typed */
export const TestTypedSchema = z.object({ kind: z.enum(["words", "books"]), minutes: z.union([z.literal(1), z.literal(2), z.literal(3)]), capitals: z.boolean(), punctuation: z.boolean(), numbers: z.boolean() }).strict();
export type TestTyped = z.infer<typeof TestTypedSchema>;
/** without `typed` (an older page) it is `tokens` of the start */
export const TypingTestCompleteRequestSchema = TypingKeysCompleteRequestSchema.extend({ typed: TestTypedSchema.optional() });
export type TypingTestCompleteRequest = z.infer<typeof TypingTestCompleteRequestSchema>;

/** the server's figures of a finished test */
export const TypingTestResultSchema = z
  .object({
    testId: z.string(),
    wpm: z.number(),
    cpm: z.number().int(),
    /** 0..1 */
    accuracy: z.number(),
    errors: z.number().int(),
    activeMs: z.number().int(),
    charsTyped: z.number().int(),
    bestCharStreak: z.number().int().nullable(),
    /** false: typed faster than a person does, so it is no personal best and not in Top */
    plausible: z.boolean(),
  })
  .strict();
export type TypingTestResult = z.infer<typeof TypingTestResultSchema>;

// ---------- accounts ----------

/** what the sign-in page may offer; the Turnstile site key is public by design */
/** the sign-in providers a deployment may offer, in the order the login page shows them */
export const SOCIAL_PROVIDERS = ["google", "github", "discord", "facebook", "twitter"] as const;
export const SocialProviderSchema = z.enum(SOCIAL_PROVIDERS);
export type SocialProvider = z.infer<typeof SocialProviderSchema>;
/**
 * The address of an account whose provider gave no verified e-mail: a stand-in under a reserved domain (RFC 2606), so it can never meet a
 * real address (no linking, no e-mail code into it) and is never mailed or shown.
 */
export const NO_EMAIL_DOMAIN = "no-email.invalid";
/** `google` stays for pages loaded before `providers` existed */
export const AuthConfigSchema = z.object({ google: z.boolean(), providers: z.array(SocialProviderSchema), email: z.boolean(), turnstileSiteKey: z.string().nullable() }).strict();
export type AuthConfig = z.infer<typeof AuthConfigSchema>;

/** The display name: Unicode letters, digits, spaces and basic punctuation, 2-24 characters after trim and NFC. Not unique. */
export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 24;
const RESERVED_NAMES = new Set(["admin", "administrator", "moderator", "mod", "typeguru", "system", "support", "staff", "root", "owner", "official", "guest", "anonymous", "deleted"]);
const NAME_PATTERN = /^[\p{L}\p{N}](?:[\p{L}\p{N} ._'’-]*[\p{L}\p{N}.])?$/u;

/** the cleaned name, or the reason it was refused (the same function runs in the browser for the hint and on the server for the truth) */
export function checkDisplayName(raw: string): { ok: true; name: string } | { ok: false; reason: "control" | "length" | "chars" | "reserved"; message: string } {
  // zero-width and other invisible format characters (Cf) and control characters are removed from the check by refusing them
  if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(raw)) return { ok: false, reason: "control", message: "The name contains invisible or control characters." };
  const name = raw.normalize("NFC").trim().replace(/ {2,}/g, " ");
  const length = [...name].length;
  if (length < DISPLAY_NAME_MIN || length > DISPLAY_NAME_MAX) return { ok: false, reason: "length", message: `The name must be ${DISPLAY_NAME_MIN} to ${DISPLAY_NAME_MAX} characters.` };
  if (!NAME_PATTERN.test(name)) return { ok: false, reason: "chars", message: "Use letters, digits, spaces and . _ ' - only." };
  if (RESERVED_NAMES.has(name.toLowerCase().replace(/[ ._'’-]/g, ""))) return { ok: false, reason: "reserved", message: "This name is reserved." };
  return { ok: true, name };
}

export const ProfileUpdateSchema = z.object({ name: z.string().max(200) }).strict();
export type ProfileUpdate = z.infer<typeof ProfileUpdateSchema>;
export const DeleteAccountRequestSchema = z.object({ confirm: z.literal("DELETE") }).strict();
export const DeleteAccountResponseSchema = z.object({ done: z.boolean() }).strict();

// ---------- Top (TG_006) ----------

export const TopBoardSchema = z.enum(["level", "speed", "accuracy", "test"]);
/** the Test board (D135) and the personal best (D236): a test counts only at this accuracy or more (percent) */
export const TEST_TOP_MIN_ACCURACY = 85;
export type TopBoard = z.infer<typeof TopBoardSchema>;
/** rows of a board; the caller outside them gets only its own row and the value of the last row (TG_006b, D93: no rank is counted) */
export const TOP_ROWS = 100;

/** one row; `seed` is the public avatar seed (an HMAC of the user id), the only key a row has. `wpm`, `accuracy` and `open` belong to the Speed or Accuracy window (the Level board shows overall speed and accuracy across completed lessons) */
export const TopRowSchema = z
  .object({
    rank: z.number().int(),
    seed: z.string(),
    hasAvatar: z.boolean().optional(),
    guest: z.boolean().optional(),
    demo: z.boolean().optional(),
    name: z.string(),
    /** ISO 3166-1 alpha-2, upper case; null = no flag (unknown, or the account hides it) */
    country: z.string().nullable(),
    level: z.number().int(),
    xp: z.number().int(),
    wpm: z.number().nullable(),
    accuracy: z.number().nullable(),
    open: z.number().int().nullable(),
    /** completed lessons on this row's layout (Speed and Accuracy boards) */
    lessons: z.number().int().nullable().optional(),
    /** ISO time of the result: the end of the window's last lesson (Level board: when the XP total was reached) */
    at: z.string(),
    /** the typing layout of a Speed / Accuracy row; on the Level board every layout the account has practised */
    langs: z.array(TypingLanguageSchema),
  })
  .strict();
export type TopRow = z.infer<typeof TopRowSchema>;

export const TopResponseSchema = z
  .object({
    board: TopBoardSchema,
    rows: z.array(TopRowSchema),
    /**
     * the signed-in caller's row when it is not among `rows` (its `rank` is 0: no rank is counted); `entryRequirement` is the figure of the last row
     * of the board (XP on Level, WPM on Speed, accuracy % on Accuracy), null while the board has fewer than TOP_ROWS rows
     */
    me: z.object({ row: TopRowSchema, entryRequirement: z.number().nullable() }).strict().nullable(),
    /** the seed of the signed-in caller (to highlight the own row), null for a guest */
    mySeed: z.string().nullable(),
  })
  .strict();
export type TopResponse = z.infer<typeof TopResponseSchema>;

/** TypeWorld builders (the second table of Top): one row per person, the blocks they placed first */
export const BUILDERS_MIN_GAPS = 5;
export const BuilderRowSchema = z
  .object({
    rank: z.number().int(),
    seed: z.string(),
    hasAvatar: z.boolean().optional(),
    guest: z.boolean().optional(),
    demo: z.boolean().optional(),
    name: z.string(),
    country: z.string().nullable(),
    level: z.number().int(),
    /** every layout the person practises */
    langs: z.array(TypingLanguageSchema),
    /** blocks placed (an undone block is not counted) */
    blocks: z.number().int(),
    /** time spent building: the gaps between consecutive builds, pauses of more than 3 minutes left out */
    buildMs: z.number().int(),
    /** blocks per minute while building; null until BUILDERS_MIN_GAPS gaps were measured */
    pace: z.number().nullable(),
  })
  .strict();
export type BuilderRow = z.infer<typeof BuilderRowSchema>;
export const BuildersResponseSchema = z
  .object({
    rows: z.array(BuilderRowSchema),
    /** the caller's own row when it is not among `rows` (rank 0: no rank is counted) */
    me: BuilderRowSchema.nullable(),
    mySeed: z.string().nullable(),
  })
  .strict();
export type BuildersResponse = z.infer<typeof BuildersResponseSchema>;

/** the short public card of a Top row: the totals of its Statistics page, never a letter-level detail; keyed by the public seed only */
export const TopProfileSchema = z
  .object({
    language: TypingLanguageSchema,
    /** every layout the person practises (a switch is offered when there are two) */
    languages: z.array(TypingLanguageSchema),
    attempts: z.number().int(),
    completed: z.number().int(),
    /** the days (the person's own calendar days) with at least one completed lesson in this layout */
    activeDays: z.number().int(),
    totalActiveMs: z.number(),
    totalChars: z.number().int(),
    bestCharStreak: z.number().int().nullable(),
    avgWpm: z.number().nullable(),
    maxWpm: z.number().nullable(),
    avgAccuracy: z.number().nullable(),
    openKeys: z.number().int(),
    totalKeys: z.number().int(),
    /** speed in characters per minute: where it is now and the goal */
    currentCpm: z.number(),
    goalCpm: z.number(),
    /** the open keys, target and speed of the latest lessons (the "Speed, target and open keys" chart) */
    keyProgress: StatsSchema.shape.series.shape.keyProgress,
  })
  .strict();
export type TopProfile = z.infer<typeof TopProfileSchema>;

// ---------- chat (TG_007) ----------

/** the limits of the one global chat room; the server enforces them, the page only shows them */
export const CHAT_MAX_CHARS = 300;
export const CHAT_PAGE = 50;

/** a message as everybody sees it: the public avatar seed and the name and level of the moment it was sent; never an id, e-mail or address */
export const ChatMessageSchema = z.object({ id: z.number().int(), seed: z.string(), name: z.string(), level: z.number().int(), text: z.string(), at: z.number(), /** the speed the writer's browser measured while this message was typed; absent when it could not be measured */ wpm: z.number().int().optional() }).strict();
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

export const ChatRoleSchema = z.enum(["moderator", "admin"]);
export type ChatRole = z.infer<typeof ChatRoleSchema>;

/** a faster "typing speed" of a message is not believed */
export const CHAT_MAX_WPM = 300;
/** shorter messages have no meaningful speed */
export const CHAT_WPM_MIN_CHARS = 10;

/** what the browser may send over the socket (the server validates every field again) */
export const ChatClientEventSchema = z.discriminatedUnion("t", [
  z.object({ t: z.literal("send"), text: z.string().max(2000), wpm: z.number().int().min(1).max(CHAT_MAX_WPM).optional() }).strict(),
  z.object({ t: z.literal("report"), id: z.number().int() }).strict(),
  z.object({ t: z.literal("delete"), id: z.number().int() }).strict(),
  z.object({ t: z.literal("mute"), seed: z.string().max(64), minutes: z.union([z.literal(10), z.literal(1440)]) }).strict(),
  z.object({ t: z.literal("ban"), seed: z.string().max(64) }).strict(),
  z.object({ t: z.literal("unban"), seed: z.string().max(64) }).strict(),
  z.object({ t: z.literal("reports") }).strict(),
  z.object({ t: z.literal("sanctions") }).strict(),
  z.object({ t: z.literal("dismiss"), id: z.number().int() }).strict(),
]);
export type ChatClientEvent = z.infer<typeof ChatClientEventSchema>;

export interface ChatSanction {
  kind: "mute" | "ban" | "cooldown";
  /** epoch ms; null = until a moderator lifts it */
  until: number | null;
}
export interface ChatReport {
  id: number;
  seed: string;
  name: string;
  text: string;
  at: number;
  reports: number;
}
/** a mute or ban in force, as a moderator sees it (the name is the latest one the person wrote under, if any message is left) */
export interface ChatSanctionRow {
  seed: string;
  name: string;
  kind: "mute" | "ban";
  until: number | null;
}
/** what the server sends over the socket */
export type ChatServerEvent =
  | { t: "hello"; /** canSend is the permission of the identity (signed in, confirmed address); a mute or ban in force is `sanction`, which the page combines with it */
  you: { seed: string | null; name: string; level: number; role: ChatRole | null; canSend: boolean; sanction: ChatSanction | null }; messages: ChatMessage[]; more: boolean }
  | { t: "msg"; m: ChatMessage }
  | { t: "del"; id: number }
  | { t: "error"; code: string; message: string; retryAfterSec?: number }
  | { t: "sanction"; sanction: ChatSanction | null }
  /** a moderator removed this person's picture */
  | { t: "avatarRemoved"; seed: string }
  | { t: "reported"; id: number }
  | { t: "reports"; items: ChatReport[] }
  | { t: "sanctions"; items: ChatSanctionRow[] }
  | { t: "ok"; action: string };

export interface ChatHistory {
  messages: ChatMessage[];
  more: boolean;
}

/** close codes of the socket (4000-4999 are ours) */
export const CHAT_CLOSE = { full: 4001, reauth: 4002, signedOut: 4003, replaced: 4004, badMessage: 1009 } as const;

// ---------- TypeWorld (D126) ----------

const Coord = z.number().int().min(-100_000).max(100_000);
const Level = z.number().int().min(0).max(63); // blocks above 25 (D129) are refused by the rules but older ones can still be destroyed
/** a random id the page makes per click; a retry sends the same one */
const RequestId = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);

export const WorldBuildRequestSchema = z.object({ requestId: RequestId, x: Coord, y: Level, z: Coord, type: z.string().regex(/^[a-z0-9_]{1,40}$/), rot: z.number().int().min(0).max(3), price: z.number().int().min(1).max(1_000_000), admin: z.boolean().optional() }).strict();
export type WorldBuildRequest = z.infer<typeof WorldBuildRequestSchema>;
export const WorldDestroyRequestSchema = z.object({ requestId: RequestId, blockId: z.number().int().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER), x: Coord, y: Level, z: Coord, price: z.number().int().min(1).max(1_000_000), admin: z.boolean().optional() }).strict();
export type WorldDestroyRequest = z.infer<typeof WorldDestroyRequestSchema>;
/** TG_013 stage 4: a home recipe as the page sends it (the Worker validates it against the family and material rules and rebuilds the plan itself) */
export const HomeRecipeSchema = z
  .object({
    v: z.number().int().min(1).max(100),
    family: z.enum(["cottage", "modern", "nordic", "townhouse", "mediterranean", "japanese", "castle", "beach"]),
    w: z.number().int().min(1).max(30),
    d: z.number().int().min(1).max(30),
    floors: z.number().int().min(1).max(10),
    roofKind: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
    porch: z.boolean(),
    wing: z.boolean(),
    chimney: z.boolean(),
    entry: z.union([z.literal(0), z.literal(1), z.literal(2)]),
    spacing: z.union([z.literal(2), z.literal(3)]),
    rot: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
    wall: z.string().regex(/^[a-z0-9_]{1,40}$/),
    trim: z.string().regex(/^[a-z0-9_]{1,40}$/),
    roof: z.string().regex(/^[a-z0-9_]{1,40}$/),
    window: z.string().regex(/^[a-z0-9_]{1,40}$/),
    door: z.string().regex(/^[a-z0-9_]{1,40}$/),
    chim: z.string().regex(/^[a-z0-9_]{1,40}$/),
    floor: z.string().regex(/^[a-z0-9_]{1,40}$/).optional(),
  })
  .strict();
export type HomeRecipeDto = z.infer<typeof HomeRecipeSchema>;
/** chooses a design and a place (x, z: the world cell of the plan's own corner); protection starts with the first paid build in its footprint, not here */
export const WorldHomeCancelSchema = z.object({ key: z.string().regex(/^[a-f0-9]{24}$/) }).strict();
export const WorldHomeStartSchema = z.object({ requestId: RequestId, recipe: HomeRecipeSchema, x: Coord, z: Coord }).strict();
export type WorldHomeStart = z.infer<typeof WorldHomeStartSchema>;
/** TG_013 stage 6: plant the personal tree (completes the home); the cell is a world cell inside the yard, the revision the one the client saw */
export const WorldHomePlantSchema = z
  .object({ requestId: RequestId, expectedKey: z.string().regex(/^[a-f0-9]{24}$/).optional(), species: z.enum(["oak", "cherry", "maple", "pine"]), x: Coord, z: Coord, expectedRevision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER) })
  .strict();
export type WorldHomePlant = z.infer<typeof WorldHomePlantSchema>;
/** TG_013 stage 7: the owner's home settings (each field optional, at least one); cosmetics are validated against the owner's progress */
export const WorldHomeSettingsSchema = z
  .object({
    showStats: z.boolean().optional(),
    plaqueStyle: z.enum(["starter", "keyboard", "speed", "accuracy"]).optional(),
    mailboxFinish: z.enum(["plain", "bronze", "silver", "gold", "crystal"]).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Nothing to change");
export type WorldHomeSettings = z.infer<typeof WorldHomeSettingsSchema>;
export interface WorldHomeCosmeticOption {
  id: string;
  earned: boolean;
  have: number;
  need: number;
}
/** the owner's saved choices and what each cosmetic asks for */
export interface WorldHomeOwnSettings {
  showStats: boolean;
  plaqueStyle: "starter" | "keyboard" | "speed" | "accuracy";
  mailboxFinish: "plain" | "bronze" | "silver" | "gold" | "crystal";
  plaqueOptions: WorldHomeCosmeticOption[];
  mailboxOptions: WorldHomeCosmeticOption[];
}
/** a home's public plaque: a display name only when the leaderboard would show it, never an id or e-mail; highlights only with the owner's consent */
export interface WorldHomePlaque {
  key: string;
  /** null = anonymous or unavailable: the page shows a generic plaque */
  name: string | null;
  completedAt: string;
  style: "starter" | "keyboard" | "speed" | "accuracy";
  plot: [number, number, number, number];
  tree?: WorldHomeTree;
  stats?: { chars: number; wpm: number | null; accuracy: number | null; level: number | null };
  /** walkers of open pages who knocked and went in: distinct visitors today (UTC) and all visits so far (one per visitor and day) */
  guests: { today: number; total: number };
  /** TG_014: letters the owner has picked up so far (those in the album plus those spent on rare pieces) */
  letters: number;
}
/** TG_014: the caller's letter album. A guest or an account without a finished home has an empty album and no letters around */
export interface WorldLetters {
  home: "none" | "building" | "completed";
  /** every typing language: its lifetime practised characters (pages open at the most practised one) and the picked-up count per letter */
  pages: Array<{ lang: "en" | "ru" | "es"; practised: number; letters: Record<string, number> }>;
  total: number;
  /** the caller's own letters lying around their home: [id, language, letter] */
  waiting: Array<[number, "en" | "ru" | "es", string]>;
}
/** TG_014: a letter picked up (or null when it is gone: already picked up or expired) and the album total */
export interface WorldLetterCollect {
  picked: { lang: "en" | "ru" | "es"; letter: string; count: number } | null;
  total: number;
}
/** the answer to a page's report that its own walker went into a home: whether it counted (false: already today, own home, or not allowed) */
export interface WorldHomeVisitResult {
  counted: boolean;
}
/** TG_013 stage 11: the typing tower: its fixed footprint (null = not shown) and the site-wide practice figures (UTC day), both public */
/** TG_013 stage 8: "While you were away": surviving hand builds of other people since a revision, as at most five stops */
export interface WorldRecap {
  revision: number;
  stops: Array<{ x: number; z: number; box: [number, number, number, number]; land: number; builds: number; home: boolean; cells: Array<[number, number, number]> }>;
  /** the read was cut short at the newest builds (a long absence) */
  sampled: boolean;
}
export interface WorldTower {
  site: { x0: number; z0: number; x1: number; z1: number } | null;
  summary: { day: string; charsToday: number; charsTotal: number; lessonsToday: number; asOf: string } | null;
}
/** a planted tree as everybody sees it: species, cell and growth stage 0..4, nothing about its owner */
export interface WorldHomeTree {
  species: "oak" | "cherry" | "maple" | "pine";
  x: number;
  z: number;
  stage: 0 | 1 | 2 | 3 | 4;
}
/** the caller's own home: state, plot and progress derived by the server from the blocks that stand */
export interface WorldHomeState {
  status: "none" | "pending" | "building" | "completed";
  /** the choice or the protection has lapsed (the row stays; a new start may resume the same place after a recheck) */
  expired: boolean;
  key?: string;
  recipe?: HomeRecipeDto;
  /** the protected rectangle [x0, z0, x1, z1] and the footprint inside it */
  plot?: [number, number, number, number];
  core?: [number, number, number, number];
  expiresAt?: string | null;
  revision?: number;
  /** columns of land and blocks of the structure that stand, of what the design needs (only the owner's own blocks count) */
  progress?: { land: { done: number; total: number }; structure: { done: number; total: number } };
  /** the planted tree (a completed home has exactly one) */
  tree?: WorldHomeTree;
  /** the name plaque's cell and turn (a completed home) */
  plaque?: { x: number; y: number; z: number; rot: number } | null;
  /** a completed home: the saved choices and what each cosmetic asks for */
  settings?: WorldHomeOwnSettings;
}
/** a plot as everybody sees it: a key and a rectangle, nothing about its owner */
export interface WorldHomePlot {
  hideOutline?: true;
  key: string;
  plot: [number, number, number, number];
  status: "building" | "completed";
  tree?: WorldHomeTree;
  plaque?: { x: number; y: number; z: number; rot: number; style: "starter" | "keyboard" | "speed" | "accuracy" };
  /** TG_013 stage 9, only for a finished home whose owner is visible: open pages of the owner (people at home) */
  residents?: number;
  /** seconds since the owner's last finished lesson, only when it was within 15 minutes (warm windows, chimney smoke, plaque glow) */
  practisedAgo?: number;
  /** TG_013 stage 10: the finish of the home's mailboxes, when the owner chose an earned one */
  mailbox?: "bronze" | "silver" | "gold" | "crystal";
  /** TG_014, only for a finished home whose owner is visible: letters lying around it as [id, language, letter] (never who practised) */
  letters?: Array<[number, "en" | "ru" | "es", string]>;
}
export interface WorldHomePlots {
  plots: WorldHomePlot[];
}
/** takes back one's own build of the last seconds (D127), refunded; actionId is the build's revision (= its block id) */
export const WorldUndoRequestSchema = z.object({ requestId: RequestId, actionId: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER) }).strict();
export type WorldUndoRequest = z.infer<typeof WorldUndoRequestSchema>;
/** the changes a closing page still had to send, in their order: the server applies them one by one, each as its own route would */
export const WORLD_LEAVE_MAX = 40;
export const WorldChangeRequestSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("build"), body: WorldBuildRequestSchema }).strict(),
  z.object({ kind: z.literal("destroy"), body: WorldDestroyRequestSchema }).strict(),
  z.object({ kind: z.literal("undo"), body: WorldUndoRequestSchema }).strict(),
  // a build whose answer the page has not seen is named by its request
  z.object({ kind: z.literal("undo-of"), body: z.object({ requestId: RequestId, build: RequestId }).strict() }).strict(),
]);
export type WorldChangeRequest = z.infer<typeof WorldChangeRequestSchema>;
export const WorldLeaveRequestSchema = z.object({ changes: z.array(WorldChangeRequestSchema).min(1).max(WORLD_LEAVE_MAX) }).strict();
export type WorldLeaveRequest = z.infer<typeof WorldLeaveRequestSchema>;
/** D151: an administrator stops (or lets again) an account's edits of the world */
/**
 * D196: the text of a name board. `text` is what the board says (null: nobody has written on it), `author` the writer's public display name
 * (null when there is no text or the account has none), `mine` whether the session's account wrote it, `canWrite` whether the session may
 * write (or change) it now, `canErase` whether it may erase it (its author, or an administrator).
 */
export interface WorldSign {
  id: number;
  text: string | null;
  author: string | null;
  mine: boolean;
  canWrite: boolean;
  canErase: boolean;
  /** why the session cannot write: a guest, an unconfirmed address, stopped by an administrator, or somebody else wrote it */
  reason?: "SIGN_IN_REQUIRED" | "EMAIL_NOT_VERIFIED" | "WORLD_BLOCKED" | "SIGN_TAKEN";
}
/** D196: the texts of the boards in view, for drawing: [block id, text] for the boards that have one */
export interface WorldSignTexts {
  signs: Array<[number, string]>;
}
/** D196: write (or change) a board's text; an empty text erases it */
export const WorldSignRequestSchema = z.object({ id: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER), text: z.string().max(200) }).strict();
export type WorldSignRequest = z.infer<typeof WorldSignRequestSchema>;
export const WorldBanRequestSchema = z.object({ userId: z.string().min(1).max(64), banned: z.boolean() }).strict();
export type WorldBanRequest = z.infer<typeof WorldBanRequestSchema>;
/** D151: an account as an administrator sees it in the ban window */
export interface WorldAdminUser {
  id: string;
  name: string;
  /** blocks built (0 when the account never built) */
  built: number;
  banned: boolean;
  /** banned since (ISO), when banned */
  since?: string;
  /** a guest (named "Guest-" and the first ten characters of its public seed) rather than an account */
  guest?: boolean;
  /** D226: authors put their buildings back after this person: it may not remove other people's blocks until an administrator allows it */
  paused?: boolean;
  /** an administrator: cannot be banned, nor have all blocks deleted */
  admin?: boolean;
}
/** D226: somebody who removed other people's blocks near a place, as an administrator sees it (id null: the account is deleted) */
export interface WorldAdminRemover {
  id: string | null;
  name: string;
  built: number;
  banned: boolean;
  paused: boolean;
  /** an administrator: cannot be banned */
  admin?: boolean;
  /** blocks of others removed near the place, and how many of them are still missing */
  removed: number;
  holes: number;
  first: string;
  last: string;
}
/** what one person removed of others' blocks is put back: everywhere, or near `at` ([x, z]); `before`: where the last step ended */
export const WorldPlaceRestoreRequestSchema = z
  .object({
    userId: z.string().min(1).max(64).nullable(),
    at: z.tuple([z.number().int().min(-1_000_000).max(1_000_000), z.number().int().min(-1_000_000).max(1_000_000)]).optional(),
    before: z.number().int().positive().optional(),
  })
  .strict();
export type WorldPlaceRestoreRequest = z.infer<typeof WorldPlaceRestoreRequestSchema>;
export const WorldLostRestoreRequestSchema = z.object({ before: z.number().int().positive().optional() }).strict();
export const WorldAllowRequestSchema = z.object({ userId: z.string().min(1).max(64) }).strict();
/** `left`: blocks of this step that cannot stand now (the cell is taken, nothing holds them); `next`: there may be more, ask again with it */
export interface WorldRestoreResult {
  restored: number;
  left: number;
  next?: number;
}
/** D226: blocks of the signed-in person that others removed in the last 30 days and nothing replaced (at most 100 counted); the newest one's place */
export interface WorldLost {
  count: number;
  last?: number;
  x?: number;
  z?: number;
}
/** D209: an administrator removes every block a person (an account or a guest) placed, only on an explicit confirmation */
export const WorldClearBlocksRequestSchema = z.object({ userId: z.string().min(1).max(64), count: z.boolean().optional(), after: z.object({ y: z.number().int(), id: z.number().int() }).strict().optional() }).strict();
export type WorldClearBlocksRequest = z.infer<typeof WorldClearBlocksRequestSchema>;
/** `blocks`: what the person still has standing; `removed` and `kept` of this step (kept: something of others rests on it) */
export interface WorldClearBlocksResult {
  blocks: number;
  removed: number;
  kept: number;
  /** where the next step goes on (the blocks are taken from the highest down); null: the last step */
  next: { y: number; id: number } | null;
}

/** D210: a community build everybody sees as a shared idea (a blueprint at a fixed place, built by anybody, exact blocks only) */
export interface CommunityIdeaState {
  id: string;
  /** the centre column of the blueprint */
  x: number;
  z: number;
  total: number;
  /** blocks of the blueprint standing now, counted by the server from the world */
  placed: number;
  /** this person declined it: no ghosts and no hint, but the Ideas window still offers it back */
  optedOut: boolean;
}
export const CommunityOptOutRequestSchema = z.object({ id: z.string().regex(/^[a-z0-9_-]{1,40}$/) }).strict();
export type CommunityOptOutRequest = z.infer<typeof CommunityOptOutRequestSchema>;

/**
 * D157: a lag report, sent only when a person presses "Lag report" in TypeWorld. Numbers the browser measured, plus the graphics card
 * name and the browser's user agent (printable ASCII, cut short); nothing typed by the person. Times are milliseconds.
 */
const PerfMs = z.number().finite().min(0).max(600_000);
const PerfCount = z.number().int().min(0).max(1_000_000_000);
const PerfText = (max: number) => z.string().max(max).regex(/^[\x20-\x7e]*$/);
export const WORLD_PERF_ROUTES = ["state", "chunks", "changes", "tiles", "tile", "build", "destroy", "undo", "block"] as const;
export const WorldPerfRequestSchema = z
  .object({ route: z.enum(WORLD_PERF_ROUTES), ms: PerfMs, app: PerfMs.optional(), db: PerfMs.optional(), cached: z.boolean(), ago: PerfMs })
  .strict();
export type WorldPerfRequest = z.infer<typeof WorldPerfRequestSchema>;
/** the heartbeat of an open world page: a random id made by the page, counted while fresh */
export const WorldPresenceSchema = z.object({ viewer: z.string().regex(/^[0-9a-f]{16,32}$/) }).strict();
export type WorldPresence = z.infer<typeof WorldPresenceSchema>;

export const WORLD_LESSON_FIREWORKS = ["small", "medium", "colorful"] as const;
export const WORLD_LESSON_FIREWORK_COOLDOWN_MS = 15_000;
export type WorldLessonFirework = (typeof WORLD_LESSON_FIREWORKS)[number];
export interface WorldLessonFireworkEvent {
  kind: WorldLessonFirework;
  at: number;
  x: number;
  y: number;
  z: number;
}

export const WorldBuildCelebrationSchema = z.object({
  actionId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  x: Coord,
  y: Level,
  z: Coord,
}).strict();
export type WorldBuildCelebrationInput = z.infer<typeof WorldBuildCelebrationSchema>;
export interface WorldBuildCelebration {
  id: string;
  x: number;
  y: number;
  z: number;
}

export const WorldPerfReportSchema = z
  .object({
    v: z.literal(1),
    /** seconds the world page has been open */
    seconds: PerfCount,
    /** gaps between frames while the view moved (the last few hundred): median, 90th percentile, worst; and how many */
    frameP50: PerfMs,
    frameP90: PerfMs,
    frameMax: PerfMs,
    movingFrames: PerfCount,
    /** the browser's own time to issue one frame (median, 90th percentile) */
    renderP50: PerfMs,
    renderP90: PerfMs,
    /** map rebuilds after new blocks: how many, the last and the worst */
    rebuilds: PerfCount,
    rebuildLast: PerfMs,
    rebuildMax: PerfMs,
    /** times the page lowered the resolution or switched to the simple look because it was slow */
    slowSteps: PerfCount,
    drawCalls: PerfCount,
    triangles: PerfCount,
    meshes: PerfCount,
    blocks: PerfCount,
    drawn: PerfCount,
    quality: z.enum(["beautiful", "simple"]),
    shadows: z.boolean(),
    pixelRatio: z.number().finite().min(0).max(16),
    devicePixelRatio: z.number().finite().min(0).max(16),
    width: PerfCount,
    height: PerfCount,
    gpu: PerfText(160),
    software: z.boolean(),
    cores: PerfCount.optional(),
    memoryGb: z.number().finite().min(0).max(4096).optional(),
    netType: PerfText(16).optional(),
    netRtt: PerfMs.optional(),
    chunks: PerfCount,
    chunkRequests: PerfCount,
    /** the latest world requests (newest last) */
    requests: z.array(WorldPerfRequestSchema).max(24),
    ua: PerfText(240),
  })
  .strict();
export type WorldPerfReport = z.infer<typeof WorldPerfReportSchema>;
/** D157: a stored lag report as an administrator sees it */
export interface WorldPerfReportRow {
  id: string;
  at: string;
  /** account name, or "" for a guest or a visitor without a cookie */
  name: string;
  kind: "user" | "guest" | "none";
  country: string | null;
  colo: string | null;
  report: WorldPerfReport | null;
}

/** a block as the page draws it: [id, x, y, z, type, rot] */
export type WorldBlockTuple = [number, number, number, number, string, number];
/** one change after a revision: [revision (= action id), kind, x, y, z, type, rot, block id] (a build's block id is its revision) */
export type WorldChangeTuple = [number, "build" | "destroy", number, number, number, string, number, number];

export interface WorldWallet {
  balance: number;
  earned: number;
  buildSpent: number;
  destroySpent: number;
  built: number;
  destroyed: number;
}
export interface WorldFigures {
  land: number;
  blocks: number;
  typed: number;
  builders: number;
  builtTotal: number;
  destroyedTotal: number;
}
export type WorldMode = "open" | "no_destroy" | "read_only";
export interface WorldState {
  revision: number;
  figures: WorldFigures;
  wallet: WorldWallet;
  /** Opaque account key for the one-time album hint, present before any saved typing or world edits. */
  albumHintKey?: string;
  /** a signed-in account (guests see the world and earn points; building needs an account) */
  signedIn: boolean;
  /** the account may edit now (signed in, not blocked, world not read-only) */
  canEdit: boolean;
  /** D151: an administrator stopped this account's edits; it still sees the world */
  blocked: boolean;
  /** D151: an administrator (user_roles 'admin'): may build and remove without points, anywhere */
  admin: boolean;
  /** D167: the most Key Builder letters open in any layout and the completed practice lessons: which special pieces are open */
  progress: {
    letters: number;
    lessons: number;
    /** D172: the achievements' measures (best speed, accuracy and run of one practice lesson, practice characters, a whole alphabet = 1) */
    bestWpm?: number;
    bestAccuracy?: number;
    bestStreak?: number;
    chars?: number;
    alphabet?: number;
  };
  /** D151, with ?coast=1 for an account: the cell of its newest standing block, where the first view opens */
  home?: [number, number];
  mode: WorldMode;
  catalogVersion: string;
  foreignDestroyLimit: number;
  /** D226: the same for blocks that are part of somebody's building (counted apart) */
  solidDestroyLimit: number;
  /** with ?coast=1: chunks that have land, as [cx, cz, land] (capped) */
  landChunks?: Array<[number, number, number]>;
}
export interface WorldChunk {
  cx: number;
  cz: number;
  /** the world revision this snapshot is complete up to */
  revision: number;
  /** the chunk's block types (a palette) */
  types: string[];
  /** 5 numbers per block, by id: id step, x and z inside the chunk, y, palette index × 4 + turn (see packChunk in core) */
  data: number[];
}
export interface WorldChunks {
  revision: number;
  chunks: WorldChunk[];
  /** D151: ids of the blocks in these chunks that the signed-in person built (for the prices that depend on it) */
  mine?: number[];
}
/**
 * 2026-12-07: the cacheable way to read the map. A tile is TILE_CHUNKS × TILE_CHUNKS chunks; its key changes with every change inside it,
 * so a tile answer under its key never changes and is cached by the browser and the edge (typeworld-performance-plan.md, Phase 2).
 */
export const WORLD_TILE_CHUNKS = 4;
export interface WorldTileIndex {
  /** the world revision the keys were read at */
  revision: number;
  /** the asked tiles that hold anything, as [tx, tz, key]; a tile not listed is empty sea up to `revision` */
  tiles: Array<[number, number, string]>;
  /** the signed-in person's own blocks in the asked tiles (for the prices that depend on it) */
  mine?: number[];
}
export interface WorldTile {
  tx: number;
  tz: number;
  key: string;
  /** the world revision when this answer was made (every chunk is complete up to it) */
  revision: number;
  /** all chunks of the tile, empty ones included */
  chunks: WorldChunk[];
}
export interface WorldChanges {
  revision: number;
  changes: WorldChangeTuple[];
  /** more changes than one answer carries: reload the chunks in view */
  more: boolean;
  figures: WorldFigures;
  wallet: WorldWallet;
  /**
   * builds by other people in `changes`, for a short highlight with their name: [revision, display name] (null for an administrator's
   * build). Left out when there are none; the caller's own and the community build's blocks are never in it.
   */
  who?: Array<[number, string | null]>;
}
/**
 * The newest block a person placed that still stands among others placed by people (`GET /world/last-build`): where the page's "Last build"
 * button goes. null: there is none yet.
 */
export type WorldLastBuild = { x: number; z: number } | null;

/** who put a block there and when (shown when pointing at it; the display name is public like the leaderboard's) */
export interface WorldBlockInfo {
  id: number;
  type: string;
  createdAt: string;
  /** null: a block of the starting island, a guest without a Top-board name, or its author deleted the account */
  creatorName: string | null;
  /** built by a guest (no account): creatorName is then its Top-board guest name, when it has one */
  guest?: boolean;
  island: boolean;
  /** D151: built by an administrator in admin mode: shown as "admin", without the account's name */
  admin?: boolean;
  /** the signed-in person built it: removing it costs half its price (D140) */
  mine: boolean;
  /** D226: its author left it, so anybody may finish the building: the plain price to remove a block or to add one on top */
  open?: boolean;
  /** D168: a block of a shared monument, paid by a lesson (by its author's, or by a guest's when there is no name) */
  community?: boolean;
}
/** D168: the shared monument being built now, or null (the campaign is over or has not started) */
/** columns as runs along x: [z, x0, x1], inclusive */
export type ColumnRuns = Array<[number, number, number]>;
/** the buildings everybody shares and what the page needs for the one rule about them (core sharedBuildings.ts, D237) */
export interface CommunityLand {
  /** the outline drawn in the world: the wonders, the buildings kept by hand, the waiting community buildings */
  runs: ColumnRuns;
  /** the wonders and the buildings kept by hand; `done`: the island is open, only the walls and the row round them stay closed */
  wonders: Array<{ id: string; done: boolean; island: ColumnRuns; walls: ColumnRuns; ring: ColumnRuns }>;
  /** the community buildings: their parts are in core, by id */
  ideas: Array<{ id: string; x: number; z: number; status: "waiting" | "active" | "done" }>;
}

export interface CommunityStatus {
  active: {
    slug: string;
    /** its place in the campaign (1-based) and how many monuments the campaign has */
    ord: number;
    count: number;
    placed: number;
    total: number;
    /** the blocks this person's lessons placed in it */
    mine: number;
    charsToNext: number;
    /** the cell at the middle of its zone, where "Look" opens the world for someone with no block in it yet */
    centre: [number, number];
    /** the bounds of its zone, inclusive: the building machines work there only (absent from an older server) */
    zone?: { x0: number; z0: number; x1: number; z1: number };
    /** the newest block placed with this person's characters [x, y, z], or null */
    last: [number, number, number] | null;
  } | null;
}
export interface WorldActionResult {
  /** the stored outcome of an earlier identical request */
  replayed: boolean;
  change: WorldChangeTuple;
  wallet: WorldWallet;
  figures: WorldFigures;
}

// ---------- Arrivals (D204): how a visitor reached the site, only while statistics are allowed ----------

/** one arrival as the page saw it: its query string and the outside page it came from (validated again by whatever reads it) */
export const ArrivalTouchSchema = z
  .object({
    query: z.string().max(500).optional(),
    referrer: z.string().max(300).optional(),
  })
  .strict();
export type ArrivalTouch = z.infer<typeof ArrivalTouchSchema>;

/** the first arrival this browser saw (kept for good) and, when this visit came through a link, the latest one */
export const ArrivalSchema = z.object({ first: ArrivalTouchSchema, last: ArrivalTouchSchema.optional() }).strict();
export type Arrival = z.infer<typeof ArrivalSchema>;
export * from "./chatSurvey.js";
