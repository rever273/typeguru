import { TYPING_PROFILES, type TypingLanguage } from "@typeguru/contracts";

/**
 * How the two kinds of words of a lesson look: the colour, bold and italic of real words and of pseudo-words. Kept in this browser only
 * (like the text size). A colour that is null follows the theme; an italic that is null follows the typing language.
 * `markPseudo: false` is the old "do not mark pseudo-words" choice: it is honoured until the person changes the pseudo-word look.
 */
export interface WordLook { color: string | null; bold: boolean; italic: boolean | null }
/** how the place of the next letter is shown: a tinted box under it (the default), a thin bar before it, or a line under it */
type CursorStyle = "block" | "bar" | "underline";
export const CURSOR_STYLES: readonly CursorStyle[] = ["block", "bar", "underline"];
export interface WordStyle { real: WordLook; pseudo: WordLook; markPseudo: boolean; cursor: CursorStyle }

const KEY = "tg_typing_word_style";
export const DEFAULT_WORD_STYLE: WordStyle = {
  real: { color: null, bold: true, italic: false },
  pseudo: { color: null, bold: false, italic: null },
  markPseudo: true,
  cursor: "block",
};
/** slanted Cyrillic letters change shape (т, и, д), so Russian pseudo-words are upright unless italic was chosen */
export const italicOf = (look: WordLook, lang: TypingLanguage): boolean => look.italic ?? TYPING_PROFILES[lang].script.test("a");

/** what each theme paints a word with while the colour is not chosen (the colour picker needs some value to show) */
export const THEME_COLORS = {
  dark: { real: "#2e9e6b", pseudo: "#7a6cf0" },
  light: { real: "#176a3b", pseudo: "#2f6fd8" },
} as const;

const look = (v: unknown, fallback: WordLook): WordLook => {
  const o = (v ?? {}) as Record<string, unknown>;
  return {
    color: typeof o.color === "string" && /^#[0-9a-f]{6}$/i.test(o.color) ? o.color : null,
    bold: typeof o.bold === "boolean" ? o.bold : fallback.bold,
    italic: typeof o.italic === "boolean" ? o.italic : fallback.italic,
  };
};

export function readWordStyle(): WordStyle {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Record<string, unknown> | null;
    if (!raw) return DEFAULT_WORD_STYLE;
    const pseudo = look(raw.pseudo, DEFAULT_WORD_STYLE.pseudo);
    // saved before italic could follow the language: `true` was the default, not a choice
    if (raw.v !== 2 && pseudo.italic) pseudo.italic = null;
    return { real: look(raw.real, DEFAULT_WORD_STYLE.real), pseudo, markPseudo: raw.markPseudo !== false, cursor: CURSOR_STYLES.find((c) => c === raw.cursor) ?? "block" };
  } catch {
    return DEFAULT_WORD_STYLE;
  }
}

const PERCENT_KEY = "tg_pseudo_percent";
/** the pseudo-word share from before the words were switched off (null = Auto), kept on the device */
export function readPseudoPercent(): number | null {
  try {
    const n = Number(localStorage.getItem(PERCENT_KEY));
    return Number.isInteger(n) && n > 0 && n <= 100 ? n : null;
  } catch {
    return null;
  }
}
export function savePseudoPercent(percent: number | null): void {
  try {
    localStorage.setItem(PERCENT_KEY, String(percent));
  } catch {
    /* unavailable */
  }
}

export function saveWordStyle(style: WordStyle): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...style, v: 2 }));
  } catch {
    /* unavailable */
  }
}

/** CSS custom properties for the lesson text; an unset one leaves the stylesheet's own value */
export function wordStyleVars(style: WordStyle, lang: TypingLanguage): Record<string, string> {
  const vars: Record<string, string> = {};
  const apply = (name: string, l: WordLook) => {
    if (l.color) vars[`--word-${name}-color`] = l.color;
    vars[`--word-${name}-weight`] = l.bold ? "600" : "400";
    vars[`--word-${name}-style`] = italicOf(l, lang) ? "italic" : "normal";
  };
  apply("real", style.real);
  // pseudo-words that are not marked look exactly like real ones
  apply("pseudo", style.markPseudo ? style.pseudo : { ...style.real, italic: style.real.italic ?? false });
  if (!style.markPseudo && !style.real.color) vars["--word-pseudo-color"] = "var(--ok-fg, var(--ok))";
  return vars;
}
