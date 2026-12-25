/** Contracts: settings (typing only). */
import { z } from "zod";
import { TYPING_LANGUAGES, type TypingLanguage } from "./typingProfiles.js";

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
