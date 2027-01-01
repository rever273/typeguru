/** Contracts: settings (typing only). */
import { z } from "zod";
import { MAX_TRAINING_WPM, MIN_UNLOCK_WPM, TRAINING_TARGET_FIELDS } from "./values.js";
import { TYPING_LANGUAGES, type TypingLanguage } from "./typingProfiles.js";

/** the typing layouts: what is typed, independent of the interface language */
export const TypingLanguageSchema = z.enum(TYPING_LANGUAGES);


export const TrainingTargetsSchema = z.object({
  typingKeysTargetWpm: z.number().int().min(MIN_UNLOCK_WPM).max(MAX_TRAINING_WPM).optional(),
  typingKeysGoalWpm: z.number().int().min(20).max(MAX_TRAINING_WPM).optional(),
  typingKeysMinAccuracy: z.number().int().min(80).max(100).optional(),
}).strict();
export type TrainingTargets = z.infer<typeof TrainingTargetsSchema>;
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

/** `last`: a closing page sends its newest values, they are put on top of whatever revision is there */
export const PracticeSettingsUpdateSchema = z.object({ revision: z.string().nullable(), values: TypingSettingsSchema, last: z.literal(true).optional() }).strict();
export const RecommendationActionSchema = z.object({
  lessonId: z.string().min(1).max(64),
  action: z.enum(["apply", "dismiss", "disable"]),
  fields: z.array(z.enum(TRAINING_TARGET_FIELDS)).max(3).optional(),
  goalWpm: TrainingTargetsSchema.shape.typingKeysGoalWpm,
}).strict();
/** D276: an administrator switches the banner of the owner's game for everybody */
export const GameBannerSwitchSchema = z.object({ on: z.boolean() }).strict();
export type GameBannerSwitch = z.infer<typeof GameBannerSwitchSchema>;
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
