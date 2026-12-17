import { layoutRecord, TYPING_PROFILES, type TypingLanguage } from "@typeguru/contracts";
import { LETTER_LAYOUTS } from "./keyboardLetterLayouts";

/**
 * The model of the on-screen keyboard, without React: the shapes (ANSI, ISO, matrix, split), the letter layouts drawn on them, the key
 * and the fingers for each character, and the display preferences. Every layout is drawn on every shape of its kind (a staggered one,
 * the matrix and the split board), so a Statica or a Colemak typist can see their letters on the keyboard they have. A drawing is built
 * once per language, layout and shape and kept, with an index of its keys, so a keystroke only does map lookups.
 */
export type Finger = "lp" | "lr" | "lm" | "li" | "ri" | "rm" | "rr" | "rp" | "th";

export interface KeyDef {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  /** null for the keys the lessons never ask for (Tab, Caps Lock, Enter, Ctrl...): they are drawn plain, only for the shape */
  finger: Finger | null;
  /** a second letter on the key, typed with AltGr (the Russian hard sign on the soft sign key of the Statica layout) */
  alt?: string;
}

/**
 * The main block of a standard ANSI keyboard (104-key, ISO/IEC 9995 row stagger), in key units: 1 u is the 19.05 mm key pitch.
 * Each row is 15 u wide; the letters are staggered by the widths of Tab (1.5 u), Caps Lock (1.75 u) and the left Shift (2.25 u),
 * so the rows move 0.5, 0.25 and 0.5 u to the right. Finger zones are the diagonal columns 1-Q-A-Z, 2-W-S-X ... 7-U-J-M.
 */
const ROW_FINGERS: Finger[] = ["lp", "lp", "lr", "lm", "li", "li", "ri", "ri", "rm", "rr", "rp", "rp", "rp"];
/** the angle mod (Colemak-DH on a staggered board): the bottom-left keys move one finger over, and so does the digit row */
const ANGLE_ROW_FINGERS: Finger[] = ["lp", "lp", "lr", "lm", "lm", "li", "li", "ri", "ri", "rm", "rr", "rp", "rp"];
const ANGLE_BOTTOM_FINGERS: Finger[] = ["lr", "lm", "li", "li", "li", "ri", "ri", "rm", "rr", "rp"];
/**
 * Symmetric finger zones on a staggered board: the bottom row moves one finger over as with the angle mod, and the digit row is split
 * so each hand mirrors the other (4 and 8, 3 and 9 under the middle fingers).
 */
const SYMMETRIC_ROW_FINGERS: Finger[] = ["lp", "lp", "lr", "lm", "lm", "li", "li", "ri", "rm", "rm", "rr", "rp", "rp"];
/** how the fingers share a staggered board: the usual diagonal columns, or the symmetric zones */
export type KeyZones = "standard" | "symmetric";
export const KEY_ZONES: readonly KeyZones[] = ["standard", "symmetric"];
const LETTER_FINGERS: Finger[] = ["lp", "lr", "lm", "li", "li", "ri", "ri", "rm", "rr", "rp", "rp", "rp"];
interface Rows {
  digits: string; top: string; home: string; bottom: string;
  /** the key right of the top row, backslash unless the layout puts something else there */
  backslash?: string;
}
const ROWS_EN: Rows = { digits: "`1234567890-=", top: "qwertyuiop[]", home: "asdfghjkl;'", bottom: "zxcvbnm,./" };
/** ЙЦУКЕН, the standard Russian layout */
const ROWS_RU: Rows = { digits: "ё1234567890-=", top: "йцукенгшщзхъ", home: "фывапролджэ", bottom: "ячсмитьбю." };

export const KEY = 28;
const PITCH = 31;
const GAP = PITCH - KEY;

/** what the settings offer: no keyboard, or one of the drawn shapes */
export type KeyboardView = "none" | KeyboardGeometry;
export type KeyboardGeometry = "ansi" | "iso" | "matrix" | "split";
const LEGACY_KEYBOARD_VIEWS: readonly KeyboardView[] = ["none", "ansi", "matrix", "split"];

type Add = (id: string, label: string, u: number, row: number, widthU: number, finger: Finger | null) => void;
function builder(): { keys: KeyDef[]; add: Add } {
  const keys: KeyDef[] = [];
  return { keys, add: (id, label, u, row, widthU, finger) => keys.push({ id, label, x: u * PITCH, y: row * PITCH, w: widthU * PITCH - GAP, finger }) };
}

function standardKeys(rows: Rows, iso = false, angle = false, symmetric = false): KeyDef[] {
  const { keys, add } = builder();
  const run = (chars: string, row: number, startU: number, fingers: Finger[]) =>
    chars.split("").forEach((ch, i) => add(ch, ch, startU + i, row, 1, fingers[i]!));
  run(rows.digits, 0, 0, symmetric ? SYMMETRIC_ROW_FINGERS : angle ? ANGLE_ROW_FINGERS : ROW_FINGERS);
  add("backspace", "⌫", 13, 0, 2, null);
  add("tab", "Tab", 0, 1, 1.5, null);
  run(rows.top, 1, 1.5, LETTER_FINGERS);
  if (iso) add("enter-top", "", 13.5, 1, 1.5, null);
  else add(rows.backslash ?? "\\", rows.backslash ?? "\\", 13.5, 1, 1.5, "rp");
  add("caps", "Caps", 0, 2, 1.75, null);
  run(rows.home, 2, 1.75, LETTER_FINGERS);
  add("enter", "Enter", iso ? 13.75 : 12.75, 2, iso ? 1.25 : 2.25, null);
  add("shift-l", "⇧", 0, 3, iso ? 1.25 : 2.25, "lp");
  const bottom = angle || symmetric ? ANGLE_BOTTOM_FINGERS : LETTER_FINGERS;
  run(rows.bottom, 3, iso ? 1.25 : 2.25, iso ? ["lp", ...bottom] : bottom);
  add("shift-r", "⇧", 12.25, 3, 2.75, "rp");
  // Ctrl, Win, Alt, Space 6.25 u, Alt, Win, Menu, Ctrl
  ["ctrl-l", "win-l", "alt-l"].forEach((id, i) => add(id, modLabel(id), i * 1.25, 4, 1.25, null));
  add(" ", "", 3.75, 4, 6.25, "th");
  ["alt-r", "win-r", "menu", "ctrl-r"].forEach((id, i) => add(id, modLabel(id), 10 + i * 1.25, 4, 1.25, null));
  return keys;
}

/** the finger of each of the 14 columns of the full ANSI grid; the matrix keeps the finger of a key's ANSI zone */
const COLUMN_FINGERS: Finger[] = ["lp", "lp", "lr", "lm", "li", "li", "ri", "ri", "rm", "rr", "rp", "rp", "rp", "rp"];

/** keys moved so the leftmost one starts at 0 (a hidden edge column leaves no empty room) */
function packed(keys: KeyDef[]): KeyDef[] {
  const left = Math.min(...keys.map((k) => k.x));
  if (left !== 0) for (const k of keys) k.x -= left;
  return keys;
}

/**
 * Ortholinear (matrix): the keys in a straight grid of 1 u columns, Q right above A and A above Z, as two halves half a key apart
 * (the five columns of each hand, the right one with the edge keys after them). The edge column keeps Tab, Caps Lock and Shift as
 * landmarks; of the bottom row only a space bar under each half is left (and AltGr where the layout types letters with it). A key
 * keeps the finger of its ANSI zone.
 */
const MATRIX_GAP = 0.5;
function matrixKeys(rows: Rows, altGr: boolean): KeyDef[] {
  const { keys, add } = builder();
  // a letter column of the ANSI grid (Q is 0) on the matrix: the right half starts a gap further
  const at = (col: number) => (col < 5 ? col : col + MATRIX_GAP);
  const run = (chars: string, row: number) => chars.split("").forEach((ch, i) => add(ch, ch, at(i), row, 1, COLUMN_FINGERS[i + 1]!));
  // the digit above each letter column, the first one (` on QWERTY) over the left edge
  rows.digits.split("").forEach((ch, i) => add(ch, ch, i === 0 ? -1 : at(i - 1), 0, 1, COLUMN_FINGERS[i]!));
  add("tab", "Tab", -1, 1, 1, null);
  run(rows.top, 1);
  add(rows.backslash ?? "\\", rows.backslash ?? "\\", at(rows.top.length), 1, 1, "rp");
  add("caps", "Caps", -1, 2, 1, null);
  run(rows.home, 2);
  add("shift-l", "⇧", -1, 3, 1, "lp");
  run(rows.bottom, 3);
  add("shift-r", "⇧", at(rows.bottom.length), 3, 1, "rp");
  add(" ", "", 1, 4, 4, "th");
  add(SPACE_RIGHT, "", at(5), 4, 4, "th");
  if (altGr) add("alt-r", "AltGr", at(9), 4, 1.5, null);
  return packed(keys);
}

/**
 * Column-staggered split, in the manner of the Corne, Lily58 and Sofle boards: the columns of each half are in a straight line and
 * shifted down by the length of the finger that uses them (the middle finger's column highest, the pinky's lowest), with a space bar
 * under each thumb. There is no standard: the offsets are the usual Corne-like ones, and the right half has a seventh column for the
 * keys a 6-column board puts on layers ([ ] ' and the Russian х ъ э). Like the matrix it keeps Tab, Caps Lock and Shift as landmarks.
 */
const SPLIT_LEFT_DROP = [0.375, 0.375, 0.125, 0, 0.125, 0.25];
const SPLIT_RIGHT_DROP = [0.25, 0.125, 0, 0.125, 0.375, 0.375, 0.375];
const SPLIT_LEFT_FINGERS: Finger[] = ["lp", "lp", "lr", "lm", "li", "li"];
const SPLIT_RIGHT_FINGERS: Finger[] = ["ri", "ri", "rm", "rr", "rp", "rp", "rp"];
/** where the right half starts, in u: 6 columns of the left half and the gap between the halves */
const SPLIT_RIGHT = 7.25;
const SPLIT_THUMB_ROW = 4.5;

function splitKeys(rows: Rows, altGr: boolean): KeyDef[] {
  const keys: KeyDef[] = [];
  const put = (id: string, label: string, side: "l" | "r", col: number, row: number, finger: Finger | null) => {
    const drop = (side === "l" ? SPLIT_LEFT_DROP : SPLIT_RIGHT_DROP)[col]!;
    const u = side === "l" ? col : SPLIT_RIGHT + col;
    keys.push({ id, label, x: u * PITCH, y: (row + drop) * PITCH, w: KEY, finger });
  };
  // the left half takes column 0 (an edge key or the first digit) and the five keys after it, the right half the rest
  rows.digits.split("").forEach((ch, i) => (i < 6 ? put(ch, ch, "l", i, 0, SPLIT_LEFT_FINGERS[i]!) : put(ch, ch, "r", i - 6, 0, SPLIT_RIGHT_FINGERS[i - 6]!)));
  const letters = (chars: string, row: number) =>
    chars.split("").forEach((ch, i) => (i < 5 ? put(ch, ch, "l", i + 1, row, SPLIT_LEFT_FINGERS[i + 1]!) : put(ch, ch, "r", i - 5, row, SPLIT_RIGHT_FINGERS[i - 5]!)));
  put("tab", "Tab", "l", 0, 1, null);
  letters(rows.top, 1);
  put("caps", "Caps", "l", 0, 2, null);
  letters(rows.home, 2);
  put("shift-l", "⇧", "l", 0, 3, "lp");
  letters(rows.bottom, 3);
  put(rows.backslash ?? "\\", rows.backslash ?? "\\", "r", 5, 3, "rp");
  put("shift-r", "⇧", "r", 6, 3, "rp");
  const thumb = (id: string, label: string, u: number, widthU: number, finger: Finger | null) =>
    keys.push({ id, label, x: u * PITCH, y: SPLIT_THUMB_ROW * PITCH, w: widthU * PITCH - GAP, finger });
  thumb(" ", "", 4.5, 1.5, "th");
  thumb(SPACE_RIGHT, "", SPLIT_RIGHT, 1.5, "th");
  if (altGr) thumb("alt-r", "AltGr", SPLIT_RIGHT + 1.5, 1.25, null);
  return packed(keys);
}
/** the second space bar of a flat board, under the right thumb: it lights together with the first one, as one key */
export const SPACE_RIGHT = "space-r";
const modLabel = (id: string): string => (id.startsWith("ctrl") ? "Ctrl" : id.startsWith("alt") ? "Alt" : "");

interface BuildOptions { angle: boolean; altGr: boolean; symmetric: boolean }
const BUILDERS: Record<KeyboardGeometry, (rows: Rows, options: BuildOptions) => KeyDef[]> = {
  ansi: (rows, { angle, symmetric }) => standardKeys(rows, false, angle, symmetric),
  iso: (rows, { symmetric }) => standardKeys(rows, true, false, symmetric),
  matrix: (rows, { altGr }) => matrixKeys(rows, altGr),
  split: (rows, { altGr }) => splitKeys(rows, altGr),
};
export interface KeyStroke { key: string; shift: boolean; altGraph?: boolean }
interface PhysicalLayout {
  rows: Rows;
  geometries: readonly [KeyboardGeometry, ...KeyboardGeometry[]];
  home: readonly string[];
  shifted?: Readonly<Record<string, string>>;
  altGraph?: Readonly<Record<string, string>>;
  /** a character typed with AltGr and Shift together */
  altGraphShifted?: Readonly<Record<string, string>>;
  deadKeys?: Readonly<Record<string, KeyStroke>>;
  /** the rows of a flat (matrix, split) board when they differ from the staggered ones */
  flatRows?: Rows;
  angle?: boolean;
}
const KEYBOARD_LAYOUTS: Record<TypingLanguage, PhysicalLayout> = {
  en: { rows: ROWS_EN, geometries: ["ansi", "matrix", "split"], home: ["f", "j"], shifted: {
    "~": "`", "!": "1", "@": "2", "#": "3", "$": "4", "%": "5", "^": "6", "&": "7", "*": "8", "(": "9", ")": "0", "_": "-", "+": "=",
    "{": "[", "}": "]", "|": "\\", ":": ";", '"': "'", "<": ",", ">": ".", "?": "/",
  } },
  ru: { rows: ROWS_RU, geometries: ["ansi", "matrix", "split"], home: ["а", "о"], shifted: {
    "!": "1", '"': "2", "№": "3", ";": "4", "%": "5", ":": "6", "?": "7", "*": "8", "(": "9", ")": "0", "_": "-", "+": "=",
    "/": "\\", ",": ".",
  } },
  es: {
    rows: { digits: "º1234567890\u0027¡", top: "qwertyuiop`+", home: "asdfghjklñ´ç", bottom: "<zxcvbnm,.-" },
    geometries: ["iso", "matrix", "split"],
    home: ["f", "j"],
    shifted: { "!": "1", '"': "2", "·": "3", "$": "4", "%": "5", "&": "6", "/": "7", "(": "8", ")": "9", "=": "0", "?": "'", "¿": "¡", ";": ",", ":": ".", "_": "-", ">": "<" },
    altGraph: { "@": "2", "#": "3", "~": "4", "€": "e", "[": "`", "]": "+", "{": "´", "}": "ç", "|": "1", "\\": "º" },
    deadKeys: { á: { key: "´", shift: false }, é: { key: "´", shift: false }, í: { key: "´", shift: false }, ó: { key: "´", shift: false }, ú: { key: "´", shift: false }, ü: { key: "´", shift: true } },
  },
};

/**
 * The letter layouts a language offers on the drawn keyboard: its own standard one (the table above) and the alternatives
 * (keyboardLetterLayouts.ts, generated by scripts/keyboard-layouts.mjs). The choice only changes the drawing and the finger
 * hints: the lessons, the progress and the statistics are by character and do not depend on it.
 */
export const STANDARD_LAYOUT = "standard";
type Layout = PhysicalLayout & { group?: "popular" | "more" };
const LAYOUT_SETS = layoutRecord((lang) => {
  // the Spanish layouts all put the acute and the diaeresis on the same dead key
  const { deadKeys } = KEYBOARD_LAYOUTS[lang];
  const sets: Record<string, Layout> = { [STANDARD_LAYOUT]: KEYBOARD_LAYOUTS[lang] };
  for (const [id, { iso, ...layout }] of Object.entries(LETTER_LAYOUTS)) {
    if (layout.lang === lang) sets[id] = { ...layout, deadKeys, geometries: [iso ? "iso" : "ansi", "matrix", "split"] };
  }
  return sets;
});
/** the layout a language starts with: the most widespread one (Latin American for Spanish, its speakers are mostly there) */
const DEFAULT_LAYOUTS: Record<TypingLanguage, string> = { en: STANDARD_LAYOUT, ru: STANDARD_LAYOUT, es: "latam" };
export const defaultKeyboardLayout = (lang: TypingLanguage): string => DEFAULT_LAYOUTS[lang];
export const keyboardLayouts = (lang: TypingLanguage): readonly string[] => Object.keys(LAYOUT_SETS[lang]);
const hasLayout = (lang: TypingLanguage, id: string): boolean => Object.hasOwn(LAYOUT_SETS[lang], id);
/** the other layouts of a language in two groups: the ones with a real user base (a standard layout that is not the default is one), then the enthusiast designs */
export const keyboardLayoutGroups = (lang: TypingLanguage): { popular: string[]; more: string[] } => {
  const ids = keyboardLayouts(lang).filter((id) => id !== DEFAULT_LAYOUTS[lang]);
  const group = (id: string) => LAYOUT_SETS[lang][id]!.group ?? "popular";
  return { popular: ids.filter((id) => group(id) === "popular"), more: ids.filter((id) => group(id) === "more") };
};
export const keyboardViews = (lang: TypingLanguage, layoutId: string = readKeyboardLayout(lang)): readonly KeyboardView[] => ["none", ...resolveLayout(lang, layoutId).layout.geometries];
export const resolveLayout = (lang: TypingLanguage, layoutId: string): { id: string; layout: PhysicalLayout } => {
  const id = hasLayout(lang, layoutId) ? layoutId : DEFAULT_LAYOUTS[lang];
  return { id, layout: LAYOUT_SETS[lang][id]! };
};

/**
 * An ISO layout on a flat board: the key left of Enter (Ç, the UK #) moves to where ANSI has backslash, and the extra key left of Z is
 * not there (a split board has it on a layer).
 */
const flatOf = (rows: Rows): Rows => {
  const home = [...rows.home];
  return { ...rows, home: home.slice(0, 11).join(""), bottom: [...rows.bottom].slice(1).join(""), backslash: home[11] };
};

const DRAWN = new Map<string, KeyDef[]>();
const INDEX = new WeakMap<KeyDef[], Map<string, KeyDef>>();
/** the key with this id on a drawing */
export const keyOn = (keys: KeyDef[], id: string): KeyDef | undefined => INDEX.get(keys)?.get(id);
export function drawn(lang: TypingLanguage, layoutId: string, geometry: KeyboardGeometry, zones: KeyZones = readKeyZones()): KeyDef[] {
  const { id, layout } = resolveLayout(lang, layoutId);
  const at = layout.geometries.includes(geometry) ? geometry : layout.geometries[0];
  // the zones only change a staggered board: the columns of a flat one already belong to one finger each
  const symmetric = zones === "symmetric" && (at === "ansi" || at === "iso");
  const cacheKey = `${lang}/${id}/${at}${symmetric ? "/symmetric" : ""}`;
  let keys = DRAWN.get(cacheKey);
  if (!keys) {
    const flat = at === "matrix" || at === "split";
    const iso = layout.geometries.includes("iso");
    const rows = !flat ? layout.rows : layout.flatRows ?? (iso ? flatOf(layout.rows) : layout.rows);
    keys = BUILDERS[at](rows, { angle: !!layout.angle, symmetric, altGr: !!layout.altGraph });
    // a character on two keys (the full stop of Statica): the first one is the key the hints use, the other one gets its own id
    const index = new Map<string, KeyDef>();
    for (const key of keys) {
      let n = 1;
      const base = key.id;
      while (index.has(key.id)) key.id = `${base}#${n++}`;
      index.set(key.id, key);
    }
    const altRight = index.get("alt-r");
    if (layout.altGraph && altRight) altRight.label = "AltGr";
    for (const [letter, base] of extraLetters(lang, layout)) {
      const key = index.get(base);
      if (key && !key.alt) key.alt = letter;
    }
    DRAWN.set(cacheKey, keys);
    INDEX.set(keys, index);
  }
  return keys;
}
export const firstGeometry = (lang: TypingLanguage, layoutId: string = DEFAULT_LAYOUTS[lang]): KeyboardGeometry => resolveLayout(lang, layoutId).layout.geometries[0];

/** the letters of the alphabet without a key of their own, with the key they share (under AltGr, or under Shift: the hard sign of Statica, of the phonetic layout and of Diktor) */
function extraLetters(lang: TypingLanguage, layout: PhysicalLayout): [string, string][] {
  const alphabet = TYPING_PROFILES[lang].alphabet;
  return [...Object.entries(layout.altGraph ?? {}), ...Object.entries(layout.shifted ?? {})].filter(([letter]) => alphabet.includes(letter));
}

export function typingKeyboardRows(lang: TypingLanguage, layoutId: string = readKeyboardLayout(lang)): string[] {
  const { layout } = resolveLayout(lang, layoutId);
  const { top, home, bottom } = layout.rows;
  const alphabet = TYPING_PROFILES[lang].alphabet;
  // a letter on another key follows that key; one on a digit or edge key goes at the end of the top row
  const extra = extraLetters(lang, layout);
  const rows = [top, home, bottom].map((row) => [...row].filter((key) => alphabet.includes(key)).flatMap((key) => [key, ...extra.filter(([, base]) => base === key).map(([letter]) => letter)]).join(""));
  const placed = rows.join("");
  rows[0] += [...alphabet].filter((letter) => !placed.includes(letter)).join("");
  return rows;
}
export const sizeOf = (keys: KeyDef[]) => ({ w: Math.max(...keys.map((k) => k.x + k.w)), h: Math.max(...keys.map((k) => k.y)) + KEY });

type Stroke = (KeyStroke & { prefix?: KeyStroke }) | null;
const STROKES = new Map<string, Stroke>();
/** Physical key sequence for the character produced by the operating system. */
export function keyFor(ch: string | null, lang: TypingLanguage = "en", layoutId: string = readKeyboardLayout(lang)): Stroke {
  if (!ch) return null;
  const { id, layout } = resolveLayout(lang, layoutId);
  const cacheKey = `${lang}/${id}/${ch}`;
  if (STROKES.has(cacheKey)) return STROKES.get(cacheKey)!;
  const stroke = strokeFor(ch, lang, layout, drawn(lang, id, layout.geometries[0]));
  STROKES.set(cacheKey, stroke);
  return stroke;
}
function strokeFor(ch: string, lang: TypingLanguage, layout: PhysicalLayout, keys: KeyDef[]): Stroke {
  if (ch === " ") return { key: " ", shift: false };
  const lower = ch.toLowerCase();
  const prefix = layout.deadKeys?.[lower];
  if (prefix) {
    const aliases: Readonly<Record<string, string>> = TYPING_PROFILES[lang].aliases;
    return { key: aliases[lower]!, shift: ch !== lower, prefix };
  }
  if (TYPING_PROFILES[lang].alphabet.includes(lower)) {
    // a letter some layouts put under Shift of another key (the hard sign of the phonetic and the Diktor layouts)
    const shiftedLetter = layout.shifted?.[ch];
    if (shiftedLetter) return { key: shiftedLetter, shift: true };
    if (keyOn(keys, lower)) return { key: lower, shift: ch !== lower };
    // a letter that is not on a key of its own is on another key under AltGr (the Russian hard sign on the Statica layout)
    const base = layout.altGraph?.[lower];
    return base ? { key: base, shift: ch !== lower, altGraph: true } : null;
  }
  const shifted = layout.shifted?.[ch];
  if (shifted) return { key: shifted, shift: true };
  const altGraph = layout.altGraph?.[ch];
  if (altGraph) return { key: altGraph, shift: false, altGraph: true };
  const altGraphShifted = layout.altGraphShifted?.[ch];
  if (altGraphShifted) return { key: altGraphShifted, shift: true, altGraph: true };
  if (keyOn(keys, ch)) return { key: ch, shift: false };
  return null;
}

/**
 * Whether the character comes with AltGr on a layout the learner may type on. The lesson accepts a key press with AltGr held only for
 * such a character; it does not go by the drawn layout alone, since what is typed depends on the system layout, not on the drawing.
 */
export function typedWithAltGraph(ch: string, lang: TypingLanguage): boolean {
  // the layouts a learner is likely to type on: the drawn one, the standard one and the default one (not every enthusiast design)
  const likely = new Set([readKeyboardLayout(lang), STANDARD_LAYOUT, DEFAULT_LAYOUTS[lang]]);
  return [...likely].some((id) => !!keyFor(ch, lang, id)?.altGraph);
}

export function fingersFor(ch: string | null, lang: TypingLanguage = "en", layoutId: string = readKeyboardLayout(lang), geometry: KeyboardGeometry = firstGeometry(lang, layoutId)): Finger[] {
  const hit = keyFor(ch, lang, layoutId);
  if (!hit) return [];
  const keys = drawn(lang, layoutId, geometry);
  const fingers = new Set<Finger>();
  for (const stroke of hit.prefix ? [hit.prefix, hit] : [hit]) {
    const finger = keyOn(keys, stroke.key)?.finger;
    if (!finger) continue;
    fingers.add(finger);
    if (stroke.shift) fingers.add(finger.startsWith("l") ? "rp" : "lp");
    if (stroke.altGraph) fingers.add("th");
  }
  return [...fingers];
}

/** the space bar takes the thumb of the hand that did not type the character before it; the right one when that is unknown */
export function thumbFor(prev: string | null, lang: TypingLanguage = "en", layoutId?: string): "l" | "r" {
  return fingersFor(prev, lang, layoutId)[0]?.startsWith("r") ? "l" : "r";
}

const KEYBOARD_VIEW_KEY = "tg_typing_keyboard";
/** the older on/off preference: "0" hid the keyboard */
const KEYBOARD_VISIBILITY_KEY = "tg_show_typing_keyboard";
/** A display preference on this browser; the standard keyboard by default, and none for those who had switched it off. */
export const readKeyboardView = (lang: TypingLanguage = "en"): KeyboardView => {
  try {
    const isLegacy = KEYBOARD_LAYOUTS[lang].geometries.includes("ansi");
    if (!isLegacy) {
      const own = localStorage.getItem(KEYBOARD_VIEW_KEY + "." + lang) as KeyboardView | null;
      if (own && keyboardViews(lang).includes(own)) return own;
    }
    const saved = localStorage.getItem(KEYBOARD_VIEW_KEY) as KeyboardView | null;
    if (saved && (LEGACY_KEYBOARD_VIEWS.includes(saved) || saved === "iso")) return keyboardViews(lang).includes(saved) ? saved : firstGeometry(lang, readKeyboardLayout(lang));
    return localStorage.getItem(KEYBOARD_VISIBILITY_KEY) === "0" ? "none" : firstGeometry(lang, readKeyboardLayout(lang));
  } catch { return firstGeometry(lang, readKeyboardLayout(lang)); }
};

// a choice made in another tab reaches this one at once
if (typeof window !== "undefined") window.addEventListener("storage", (event) => {
  if (event.key === null || event.key === KEY_ZONES_KEY) chosenZones = null;
  if (event.key === null || event.key?.startsWith(KEYBOARD_LAYOUT_KEY + ".")) for (const lang of Object.keys(chosenLayouts) as TypingLanguage[]) delete chosenLayouts[lang];
});
const KEY_ZONES_KEY = "tg_keyboard_zones";
let chosenZones: KeyZones | null = null;
/** The finger zones drawn on a staggered keyboard, for every language on this browser; the standard ones by default. */
export const readKeyZones = (): KeyZones => {
  if (chosenZones) return chosenZones;
  try { chosenZones = localStorage.getItem(KEY_ZONES_KEY) === "symmetric" ? "symmetric" : "standard"; } catch { chosenZones = "standard"; }
  return chosenZones;
};
export const saveKeyZones = (zones: KeyZones): void => {
  chosenZones = zones;
  try { localStorage.setItem(KEY_ZONES_KEY, zones); } catch { /* unavailable */ }
};

const KEYBOARD_LAYOUT_KEY = "tg_typing_layout";
const chosenLayouts: Partial<Record<TypingLanguage, string>> = {};
/** The letter layout drawn on the keyboard, one per language on this browser; the language's most widespread one by default. */
export const readKeyboardLayout = (lang: TypingLanguage = "en"): string => {
  const known = chosenLayouts[lang];
  if (known) return known;
  let id = DEFAULT_LAYOUTS[lang];
  try {
    const own = localStorage.getItem(KEYBOARD_LAYOUT_KEY + "." + lang);
    if (own && hasLayout(lang, own)) id = own;
  } catch { /* unavailable */ }
  return (chosenLayouts[lang] = id);
};
export const saveKeyboardLayout = (id: string, lang: TypingLanguage = "en"): void => {
  if (!hasLayout(lang, id)) return;
  chosenLayouts[lang] = id;
  try { localStorage.setItem(KEYBOARD_LAYOUT_KEY + "." + lang, id); } catch { /* unavailable */ }
};
export const saveKeyboardView = (view: KeyboardView, lang: TypingLanguage = "en"): void => { try { localStorage.setItem(KEYBOARD_LAYOUTS[lang].geometries.includes("ansi") ? KEYBOARD_VIEW_KEY : KEYBOARD_VIEW_KEY + "." + lang, view); } catch { /* unavailable */ } };
