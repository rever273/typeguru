/** Contracts: Test mode (D134). */
import { z } from "zod";
import { TypingKeysCompleteRequestSchema, TypingKeyTokenSchema } from "./keys.js";
import { TypingLanguageSchema } from "./settings.js";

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
