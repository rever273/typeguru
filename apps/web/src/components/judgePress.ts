import type { TypingLanguage } from "@typeguru/contracts";
import { keyFor, readKeyboardLayout, resolveLayout } from "./keyboardGeometry";

/** `slip`: the right key with the wrong Shift (a capital for a small letter, "1" for "!"); a small mistake, but a mistake */
export type PressVerdict = "right" | "slip" | "wrong";

/** curly quotes for the plain ones of the lessons: BÉPO has ’ on its apostrophe key, and an iPhone turns ' and " into them by itself */
const PLAIN_QUOTES: Readonly<Record<string, string>> = { "’": "'", "‘": "'", "“": '"', "”": '"' };

/**
 * What a typed character is for the one the lesson waits for. `shift` is whether Shift was held: a capital in place of a small letter passes
 * without it (Caps Lock left on, or a phone that starts with a capital by itself).
 */
export function judgePress(typed: string, expected: string, shift: boolean, lang: TypingLanguage): PressVerdict {
  if (typed === expected || PLAIN_QUOTES[typed] === expected) return "right";
  // a letter the drawn layout cannot type, and the one the person types for it (s for ß in Switzerland; useLessonKeys passes over the second s of ss)
  const instead = resolveLayout(lang, readKeyboardLayout(lang)).layout.standIn?.[expected];
  if (instead && typed.toLowerCase() === instead) return "right";
  if (typed.toLowerCase() === expected) return shift ? "slip" : "right";
  if (typed === expected.toLowerCase()) return "slip";
  const a = keyFor(typed, lang), b = keyFor(expected, lang);
  return a && b && !a.prefix && !b.prefix && a.key === b.key && a.shift !== b.shift && !a.altGraph === !b.altGraph ? "slip" : "wrong";
}
