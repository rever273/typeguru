/** Contracts: Top (TG_006). */
import { z } from "zod";
import { TypingLanguageSchema } from "./settings.js";
import { StatsSchema } from "./statistics.js";

/** the Test board (D135) and the personal best (D236): a test counts only at this accuracy or more (percent) */
export const TEST_TOP_MIN_ACCURACY = 85;
/** rows of a board in each of its orders */
export const TOP_ROWS = 100;
/** the Practice board lists people from this many completed lessons (of the layout asked for) */
export const TOP_MIN_LESSONS = 4;
/** the comparison with other people needs this many completed lessons */
export const PRACTICE_MIN_LESSONS = 10;
/** a share of people is told only against at least this many others */
export const STANDING_MIN_PEOPLE = 20;

/** what every row of Top says about its person; `seed` is the public avatar seed (an HMAC of the user id), the only key a row has */
const topPerson = {
  seed: z.string(),
  hasAvatar: z.boolean(),
  guest: z.boolean(),
  demo: z.boolean(),
  name: z.string(),
  /** ISO 3166-1 alpha-2, upper case; null = no flag (unknown, or the account hides it) */
  country: z.string().nullable(),
  /** the level and XP of the person over all layouts */
  level: z.number().int(),
  totalXp: z.number().int(),
  /** the layouts of the row: every one the person practises, or the one asked for */
  langs: z.array(TypingLanguageSchema),
};

/** the orders of the Practice board; each numbers its own first TOP_ROWS */
export const PRACTICE_ORDERS = ["xp", "time", "speed", "accuracy", "lessons"] as const;
export type PracticeOrder = (typeof PRACTICE_ORDERS)[number];
/** totals over all completed lessons (of the layout asked for) */
export const PracticeRowSchema = z
  .object({
    ...topPerson,
    xp: z.number().int(),
    activeMs: z.number().int(),
    lessons: z.number().int(),
    wpm: z.number().nullable(),
    accuracy: z.number().nullable(),
    /** the place in each order; absent = not among the first TOP_ROWS of that order (`me` has only those `rows` lacks) */
    ranks: z.partialRecord(z.enum(PRACTICE_ORDERS), z.number().int()),
  })
  .strict();
export type PracticeRow = z.infer<typeof PracticeRowSchema>;
export const PracticeBoardSchema = z
  .object({
    /** everybody who is among the first TOP_ROWS of any order, in no particular order */
    rows: z.array(PracticeRowSchema),
    /** the caller's own row with its real places, when `rows` lacks it or one of its places */
    me: PracticeRowSchema.nullable(),
    /** the seed of the caller (to highlight the own row), null when there is none */
    mySeed: z.string().nullable(),
  })
  .strict();
export type PracticeBoard = z.infer<typeof PracticeBoardSchema>;

export const TEST_KINDS = ["words", "books"] as const;
export type TestKind = (typeof TEST_KINDS)[number];
/** which tests count: any, small letters alone, or texts with capitals, marks or numbers */
export const TEST_FILTERS = ["all", "plain", "extra"] as const;
export type TestFilter = (typeof TEST_FILTERS)[number];
/** what the board can be ordered by: the speed (the best words and the best books weighed by the number of tests of each, or one kind), the accuracy of the best test of a kind, or the number of tests */
export const TEST_SCORES = ["average", ...TEST_KINDS, "wordsAccuracy", "booksAccuracy", "tests"] as const;
export type TestScore = (typeof TEST_SCORES)[number];
export type TestOrder = `${TestScore}-${TestFilter}`;
const TestCellSchema = z.object({ wpm: z.number(), accuracy: z.number(), /** the tests of this kind and group that count */ tests: z.number().int() }).strict().nullable();
const TestCellsSchema = z.object({ plain: TestCellSchema, extra: TestCellSchema }).strict();
/** the best tests of an account on one layout */
export const TestRowSchema = z
  .object({ ...topPerson, tests: z.object({ words: TestCellsSchema, books: TestCellsSchema }).strict(), ranks: z.partialRecord(z.templateLiteral([z.enum(TEST_SCORES), "-", z.enum(TEST_FILTERS)]), z.number().int()) })
  .strict();
export type TestRow = z.infer<typeof TestRowSchema>;
export const TestBoardSchema = z
  .object({
    rows: z.array(TestRowSchema),
    /** the caller's own rows (one per layout) with the real place of its best test in each order, for the orders `rows` has no own place in */
    me: z.array(TestRowSchema),
    mySeed: z.string().nullable(),
  })
  .strict();
export type TestBoard = z.infer<typeof TestBoardSchema>;

/** the shares (percent) of the other people on a layout whom the caller is ahead of; null = too few people or lessons */
export const StandingSchema = z
  .object({ faster: z.number().int(), percent: z.object({ speed: z.number().int(), accuracy: z.number().int(), time: z.number().int() }).strict().nullable() })
  .strict();
export type Standing = z.infer<typeof StandingSchema>;

/** TypeWorld builders (the second table of Top): one row per person, the blocks they placed first */
export const BUILDERS_MIN_GAPS = 5;
/** the orders of the Builders board; each numbers its own first TOP_ROWS */
export const BUILDER_ORDERS = ["blocks", "time"] as const;
export type BuilderOrder = (typeof BUILDER_ORDERS)[number];
export const BuilderRowSchema = z
  .object({
    /** the place in each order; absent = not among the first TOP_ROWS of that order (`me` has only those `rows` lacks) */
    ranks: z.partialRecord(z.enum(BUILDER_ORDERS), z.number().int()),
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
    /** everybody who is among the first TOP_ROWS of any order, in no particular order */
    rows: z.array(BuilderRowSchema),
    /** the caller's own row with its real places, when `rows` lacks it or one of its places */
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
