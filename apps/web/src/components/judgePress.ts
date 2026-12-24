import type { TypingLanguage } from "@typeguru/contracts";
import { keyFor } from "./keyboardGeometry";

/** `slip`: the right key with the wrong Shift (a capital for a small letter, "1" for "!"); a small mistake, but a mistake */
export type PressVerdict = "right" | "slip" | "wrong";

/**
 * What a typed character is for the one the lesson waits for. `shift` is whether Shift was held: a capital in place of a small letter passes
 * without it (Caps Lock left on, or a phone that starts with a capital by itself).
 */
export function judgePress(typed: string, expected: string, shift: boolean, lang: TypingLanguage): PressVerdict {
  if (typed === expected) return "right";
  if (typed.toLowerCase() === expected) return shift ? "slip" : "right";
  if (typed === expected.toLowerCase()) return "slip";
  const a = keyFor(typed, lang), b = keyFor(expected, lang);
  return a && b && !a.prefix && !b.prefix && a.key === b.key && a.shift !== b.shift && !a.altGraph === !b.altGraph ? "slip" : "wrong";
}
