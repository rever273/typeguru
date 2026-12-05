import { TypingLanguageSchema, type TypingKeysStartResponse, type TypingKeyState, type TypingLanguage } from "@typeguru/contracts";

/**
 * The last open keys the server told this browser about, kept so that "Practise offline" can make a lesson from them when the server cannot be
 * reached. Only letters and numbers of the lesson plan, nothing personal; a convenience, so every access is guarded.
 */
const KEY = "tg.lastKeys";

export interface LastKeys {
  /** absent in what an older version remembered */
  lang?: TypingLanguage;
  open: string[];
  focused: string | null;
  lessonNumber: number;
  targetCpm: number;
  goalCpm: number;
  keys: TypingKeyState[];
}

export function rememberKeys(plan: TypingKeysStartResponse): void {
  try {
    const last: LastKeys = {
      lang: plan.lang,
      open: plan.keys.filter((k) => k.included).map((k) => k.letter),
      focused: plan.keys.find((k) => k.focused)?.letter ?? null,
      lessonNumber: plan.lessonNumber,
      targetCpm: plan.targetCpm,
      goalCpm: plan.goalCpm,
      keys: plan.keys,
    };
    localStorage.setItem(KEY, JSON.stringify(last));
  } catch {
    // storage unavailable: offline practice then starts from the first keys
  }
}

export function lastKeys(): LastKeys | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as LastKeys | null;
    return v && Array.isArray(v.open) && v.open.length >= 2 && Array.isArray(v.keys) && (!v.lang || TypingLanguageSchema.safeParse(v.lang).success) ? v : null;
  } catch {
    return null;
  }
}
