import { layoutRecord, TYPING_PROFILES, typingGoal, type TypingLanguage } from "@typeguru/contracts";
import { LETTER_LAYOUTS, STANDARD_LAYOUTS, type KeyStroke } from "./keyboardLetterLayouts";

/**
 * The model of the on-screen keyboard, without React: the shapes (ANSI, ISO, the ergonomic sheet), the letter layouts drawn on them, the key
 * and the fingers for each character, and the display preferences. Every layout is drawn on every shape of its kind (a staggered one,
 * and the ergonomic sheet), so a Statica or a Colemak typist can see their letters on the keyboard they have. A drawing is built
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
  /** an outline other than the usual rectangle (the L-shaped ISO Enter); x, y and w are then its upper part */
  d?: string;
}

/**
 * The main block of a standard ANSI keyboard (104-key, ISO/IEC 9995 row stagger), in key units: 1 u is the 19.05 mm key pitch.
 * Each row is 15 u wide; the letters are staggered by the widths of Tab (1.5 u), Caps Lock (1.75 u) and the left Shift (2.25 u),
 * so the rows move 0.5, 0.25 and 0.5 u to the right. Finger zones are the diagonal columns 1-Q-A-Z, 2-W-S-X ... 7-U-J-M.
 */
const ROW_FINGERS: Finger[] = ["lp", "lp", "lr", "lm", "li", "li", "ri", "ri", "rm", "rr", "rp", "rp", "rp"];
/**
 * The angle mod on a staggered board (see withAngle): the bottom-left keys move one finger over, as the Colemak community publishes it
 * (https://colemakmods.github.io/ergonomic-mods/angle.html); every other row keeps its fingers.
 */
const ANGLE_BOTTOM_FINGERS: Finger[] = ["lr", "lm", "li", "li", "li", "ri", "ri", "rm", "rr", "rp", "rp"];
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
/** "matrix" is the ergonomic view (D194; the id is kept for saved choices); the former column-staggered "split" view became it too */
export type KeyboardGeometry = "ansi" | "iso" | "matrix";
const LEGACY_KEYBOARD_VIEWS: readonly string[] = ["none", "ansi", "matrix", "split"];
/** a saved view as it is now: the old split view is the ergonomic one */
const currentView = (saved: string | null): string | null => (saved === "split" ? "matrix" : saved);

type Add = (id: string, label: string, u: number, row: number, widthU: number, finger: Finger | null) => void;
function builder(): { keys: KeyDef[]; add: Add } {
  const keys: KeyDef[] = [];
  return { keys, add: (id, label, u, row, widthU, finger) => keys.push({ id, label, x: u * PITCH, y: row * PITCH, w: widthU * PITCH - GAP, finger }) };
}

/** the ISO Enter: one L-shaped key over two rows, 1.5 u wide at the top and 1.25 u below */
function isoEnter(): KeyDef {
  const x = 13.5 * PITCH, y = PITCH, w = 1.5 * PITCH - GAP, right = x + w, inner = 13.75 * PITCH, bottom = y + PITCH + KEY, r = 5;
  const d = [
    `M${x + r} ${y}H${right - r}Q${right} ${y} ${right} ${y + r}V${bottom - r}Q${right} ${bottom} ${right - r} ${bottom}`,
    `H${inner + r}Q${inner} ${bottom} ${inner} ${bottom - r}V${y + KEY}H${x + r}Q${x} ${y + KEY} ${x} ${y + KEY - r}V${y + r}Q${x} ${y} ${x + r} ${y}Z`,
  ].join("");
  return { id: "enter", label: "Enter", x, y, w, finger: null, d };
}

function standardKeys(rows: Rows, iso = false, angle = false, symmetric = false): KeyDef[] {
  const { keys, add } = builder();
  const run = (chars: string, row: number, startU: number, fingers: Finger[]) =>
    chars.split("").forEach((ch, i) => add(ch, ch, startU + i, row, 1, fingers[i]!));
  run(rows.digits, 0, 0, symmetric ? SYMMETRIC_ROW_FINGERS : ROW_FINGERS);
  add("backspace", "⌫", 13, 0, 2, null);
  add("tab", "Tab", 0, 1, 1.5, null);
  run(rows.top, 1, 1.5, LETTER_FINGERS);
  if (!iso) add(rows.backslash ?? "\\", rows.backslash ?? "\\", 13.5, 1, 1.5, "rp");
  add("caps", "Caps", 0, 2, 1.75, null);
  run(rows.home, 2, 1.75, LETTER_FINGERS);
  if (iso) keys.push(isoEnter());
  else add("enter", "Enter", 12.75, 2, 2.25, null);
  add("shift-l", "⇧", 0, 3, iso ? 1.25 : 2.25, "lp");
  const bottom = angle || symmetric ? ANGLE_BOTTOM_FINGERS : LETTER_FINGERS;
  run(rows.bottom, 3, iso ? 1.25 : 2.25, iso ? ["lp", ...bottom] : bottom);
  // ABNT2 has one more key before the right Shift, which is shorter there
  const shiftAt = (iso ? 1.25 : 2.25) + [...rows.bottom].length;
  add("shift-r", "⇧", shiftAt, 3, 15 - shiftAt, "rp");
  // Ctrl, Win, Alt, Space 6.25 u, Alt, Win, Menu, Ctrl
  ["ctrl-l", "win-l", "alt-l"].forEach((id, i) => add(id, modLabel(id), i * 1.25, 4, 1.25, null));
  add(" ", "", 3.75, 4, 6.25, "th");
  ["alt-r", "win-r", "menu", "ctrl-r"].forEach((id, i) => add(id, modLabel(id), 10 + i * 1.25, 4, 1.25, null));
  return keys;
}

/** the finger of each column of the letter block: five per hand, the right pinky also takes the edge columns after them */
const COLUMN_FINGERS: Finger[] = ["lp", "lr", "lm", "li", "li", "ri", "ri", "rm", "rr", "rp", "rp", "rp", "rp"];

/**
 * The ergonomic view (D194): a split ortholinear sheet of the letter block. Boards with straight or staggered columns (Corne, Ferris,
 * Sofle, Planck, Moonlander...) share only the 3x5 block of each hand and a thumb key; everything else (digits, symbols, Shift, Enter)
 * sits on layers that differ from one keymap to the next, so the sheet draws the 3x5 block, the keys beyond it that the language's
 * letters need (the Russian х ъ э, the Spanish accent key), and one space key per half, both lit as one key. A character typed on a
 * layer lights nothing: where it lies depends on the person's own keymap. A key keeps the finger of its column.
 */
const ERGO_GAP = 1;
function ergoKeys(rows: Rows, needed: ReadonlySet<string>): KeyDef[] {
  const { keys, add } = builder();
  // a column of the letter block (Q is 0): the right half starts a gap further
  const at = (col: number) => (col < 5 ? col : col + ERGO_GAP);
  const run = (chars: string[], row: number) => chars.forEach((ch, i) => {
    if (i < 10 || needed.has(ch)) add(ch, ch, at(i), row, 1, COLUMN_FINGERS[i]!);
  });
  run([...rows.top, rows.backslash ?? "\\"], 0);
  run([...rows.home], 1);
  run([...rows.bottom], 2);
  add(" ", "", 2, 3, 3, "th");
  add(SPACE_RIGHT, "", at(5), 3, 3, "th");
  return keys;
}
/** the second space key of the ergonomic view, under the right thumb: it lights together with the first one, as one key */
export const SPACE_RIGHT = "space-r";
const modLabel = (id: string): string => (id.startsWith("ctrl") ? "Ctrl" : id.startsWith("alt") ? "Alt" : "");

interface BuildOptions { angle: boolean; symmetric: boolean; needed: ReadonlySet<string> }
const BUILDERS: Record<KeyboardGeometry, (rows: Rows, options: BuildOptions) => KeyDef[]> = {
  ansi: (rows, { angle, symmetric }) => standardKeys(rows, false, angle, symmetric),
  iso: (rows, { angle, symmetric }) => standardKeys(rows, true, angle, symmetric),
  matrix: (rows, { needed }) => ergoKeys(rows, needed),
};
interface PhysicalLayout {
  rows: Rows;
  geometries: readonly [KeyboardGeometry, ...KeyboardGeometry[]];
  home: readonly string[];
  shifted?: Readonly<Record<string, string>>;
  altGraph?: Readonly<Record<string, string>>;
  /** a character typed with AltGr and Shift together */
  altGraphShifted?: Readonly<Record<string, string>>;
  /** the dead keys, by the combining mark they put on the next letter */
  dead?: Readonly<Record<string, KeyStroke>>;
  /** a letter the layout cannot type and the one that is typed for it (Swiss German has no ß) */
  standIn?: Readonly<Record<string, string>>;
  /** the keys that reach the characters of `altGraph` in place of AltGr, for the left and for the right hand (Neo) */
  third?: readonly [string, string];
  /** the rows of a flat (matrix, split) board when they differ from the staggered ones */
  flatRows?: Rows;
  /** the staggered rows are published with the angle mod (its bottom-left keys already shifted); the mod is then on by default */
  angle?: boolean;
}
const KEYBOARD_LAYOUTS: Record<TypingLanguage, PhysicalLayout> = {
  en: { rows: ROWS_EN, geometries: ["ansi", "iso", "matrix"], home: ["f", "j"], shifted: {
    "~": "`", "!": "1", "@": "2", "#": "3", "$": "4", "%": "5", "^": "6", "&": "7", "*": "8", "(": "9", ")": "0", "_": "-", "+": "=",
    "{": "[", "}": "]", "|": "\\", ":": ";", '"': "'", "<": ",", ">": ".", "?": "/",
  } },
  ru: { rows: ROWS_RU, geometries: ["ansi", "iso", "matrix"], home: ["а", "о"], shifted: {
    "!": "1", '"': "2", "№": "3", ";": "4", "%": "5", ":": "6", "?": "7", "*": "8", "(": "9", ")": "0", "_": "-", "+": "=",
    "/": "\\", ",": ".",
  } },
  es: {
    rows: { digits: "º1234567890\u0027¡", top: "qwertyuiop`+", home: "asdfghjklñ´ç", bottom: "<zxcvbnm,.-" },
    geometries: ["iso", "matrix"],
    home: ["f", "j"],
    shifted: { "!": "1", '"': "2", "·": "3", "$": "4", "%": "5", "&": "6", "/": "7", "(": "8", ")": "9", "=": "0", "?": "'", "¿": "¡", "*": "+", ";": ",", ":": ".", "_": "-", ">": "<" },
    altGraph: { "@": "2", "#": "3", "~": "4", "€": "e", "[": "`", "]": "+", "{": "´", "}": "ç", "|": "1", "\\": "º" },
    dead: { "\u0301": { key: "´", shift: false }, "\u0308": { key: "´", shift: true } },
  },
  de: { ...STANDARD_LAYOUTS.de, geometries: ["iso", "matrix"] },
  fr: { ...STANDARD_LAYOUTS.fr, geometries: ["iso", "matrix"] },
  pt: { ...STANDARD_LAYOUTS.pt, geometries: ["iso", "matrix"] },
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
  const { dead } = KEYBOARD_LAYOUTS[lang];
  const sets: Record<string, Layout> = { [STANDARD_LAYOUT]: KEYBOARD_LAYOUTS[lang] };
  for (const [id, { iso, ...layout }] of Object.entries(LETTER_LAYOUTS)) {
    // an ANSI layout is also drawn on an ISO board (most of Europe and Russia)
    if (layout.lang === lang) sets[id] = { dead, ...layout, geometries: iso ? ["iso", "matrix"] : ["ansi", "iso", "matrix"] };
  }
  return sets;
});
/** the most widespread layout of a language, when it is not its standard one (Latin American for Spanish, its speakers are mostly there) */
const WIDESPREAD: Partial<Record<TypingLanguage, string>> = { es: "latam" };
/** countries where the boards on sale are other ones; the browser names the country in its language ("fr-CA") */
const BY_COUNTRY: Partial<Record<TypingLanguage, Readonly<Record<string, string>>>> = {
  de: { CH: "de-ch", LI: "de-ch" },
  fr: { CA: "fr-ca", BE: "fr-be", CH: "fr-ch", LU: "fr-ch" },
  pt: { PT: "pt-pt", AO: "pt-pt", MZ: "pt-pt" },
};
/** the same for Macs, where Apple's own keyboard is another one; "" is no country or one that is not here (Macs in Brazil are sold with US keys) */
const BY_COUNTRY_MAC: typeof BY_COUNTRY = { fr: { "": "fr-mac", CA: "fr-csa" }, pt: { "": "us-intl" } };
/** the layout for the first language of the browser that is `lang` and names a country; the most widespread one otherwise */
export function layoutForBrowser(lang: TypingLanguage, languages: readonly string[], mac = false): string {
  const country = languages.map((tag) => tag.split("-")).find(([language, region]) => language!.toLowerCase() === lang && region?.length === 2)?.[1]?.toUpperCase();
  const onMac = mac ? BY_COUNTRY_MAC[lang] : undefined;
  return onMac?.[country ?? ""] ?? BY_COUNTRY[lang]?.[country ?? ""] ?? onMac?.[""] ?? WIDESPREAD[lang] ?? STANDARD_LAYOUT;
}
/** the layout a language starts with on this browser */
const DEFAULT_LAYOUTS: Record<TypingLanguage, string> = layoutRecord((lang) => typeof navigator === "undefined" ? layoutForBrowser(lang, []) : layoutForBrowser(lang, navigator.languages ?? [], (navigator.platform ?? "").startsWith("Mac")));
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

/**
 * An ANSI layout on an ISO board: the backslash key (or what the layout puts there) moves down beside the tall Enter, and the extra key
 * left of Z types the same character, as the system layouts do on such a board.
 */
const isoOf = (rows: Rows): Rows => {
  const backslash = rows.backslash ?? "\\";
  return { digits: rows.digits, top: rows.top, home: rows.home + backslash, bottom: backslash + rows.bottom };
};

/**
 * The angle mod (colemakmods.github.io/ergonomic-mods/angle.html) on a staggered board: the bottom-left keys move one key to the left
 * and keep their usual fingers, so each left-hand column runs as straight as the right-hand ones. On ANSI the first of them (Z on
 * QWERTY) goes round to the freed B key; on ISO they move onto the extra key beside Shift, and what that key had goes to B.
 */
const ANGLE_KEYS = 5;
const rotate = (bottom: string, n: number, back: boolean): string => {
  const keys = [...bottom], left = keys.slice(0, n);
  return [...(back ? [left[n - 1]!, ...left.slice(0, -1)] : [...left.slice(1), left[0]!]), ...keys.slice(n)].join("");
};
const withAngle = (rows: Rows, iso: boolean): Rows => ({ ...rows, bottom: rotate(rows.bottom, iso ? ANGLE_KEYS + 1 : ANGLE_KEYS, false) });
/** a layout published with the angle mod, as it is without it (its ANSI rows turned back) */
const withoutAngle = (rows: Rows): Rows => ({ ...rows, bottom: rotate(rows.bottom, ANGLE_KEYS, true) });

const DRAWN = new Map<string, KeyDef[]>();
const INDEX = new WeakMap<KeyDef[], Map<string, KeyDef>>();
/** the key with this id on a drawing */
export const keyOn = (keys: KeyDef[], id: string): KeyDef | undefined => INDEX.get(keys)?.get(id);
export function drawn(lang: TypingLanguage, layoutId: string, geometry: KeyboardGeometry, zones: KeyZones = readKeyZones(), angleMod: boolean = readAngleMod(lang, layoutId)): KeyDef[] {
  const { id, layout } = resolveLayout(lang, layoutId);
  const at = layout.geometries.includes(geometry) ? geometry : layout.geometries[0];
  // the zones and the angle mod only change a staggered board: the columns of a flat one already belong to one finger each
  const staggered = at === "ansi" || at === "iso";
  const symmetric = zones === "symmetric" && staggered;
  const angle = angleMod && staggered;
  const cacheKey = `${lang}/${id}/${at}${symmetric ? "/symmetric" : ""}${angle ? "/angle" : ""}`;
  let keys = DRAWN.get(cacheKey);
  if (!keys) {
    const flat = at === "matrix";
    const iso = layout.geometries[0] === "iso";
    const plain = layout.angle ? withoutAngle(layout.rows) : layout.rows;
    const staggeredRows = at === "iso" && !iso ? isoOf(plain) : plain;
    const rows = flat ? layout.flatRows ?? (iso ? flatOf(layout.rows) : layout.rows) : angle ? withAngle(staggeredRows, at === "iso") : staggeredRows;
    keys = BUILDERS[at](rows, { angle, symmetric, needed: flat ? alphabetKeys(lang, id) : new Set() });
    // a character on two keys (the full stop of Statica): the first one is the key the hints use, the other one gets its own id
    const index = new Map<string, KeyDef>();
    for (const key of keys) {
      let n = 1;
      const base = key.id;
      while (index.has(key.id)) key.id = `${base}#${n++}`;
      index.set(key.id, key);
    }
    const altRight = index.get("alt-r");
    if (layout.altGraph && !layout.third && altRight) altRight.label = "AltGr";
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

/** the keys the alphabet of a language is typed with on a layout (a letter's own key, the key it shares, an accent's dead key) */
function alphabetKeys(lang: TypingLanguage, layoutId: string): Set<string> {
  const keys = new Set<string>();
  for (const letter of [...TYPING_PROFILES[lang].alphabet, ...Object.keys(TYPING_PROFILES[lang].aliases)]) {
    const hit = keyFor(letter, lang, layoutId);
    // a letter under AltGr of a key is on a layer of a flat board
    if (hit) keys.add(hit.key);
    if (hit?.prefix) keys.add(hit.prefix.key);
  }
  return keys;
}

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
  const stroke = plainStroke(ch, lang, layout, keys);
  if (!isMark(ch) || !layout.dead) return stroke;
  // a mark on a dead key comes with the space after it, and so does one that has no other key (~ on the Swiss boards)
  const dead = Object.values(layout.dead);
  const prefix = stroke ? dead.find((d) => d.key === stroke.key && d.shift === stroke.shift && !d.altGraph === !stroke.altGraph) : layout.dead[SPACING_ACCENTS[ch] ?? ""];
  return prefix ? { key: " ", shift: false, prefix } : stroke;
}
/** the accents as characters of their own, and the combining marks that put them on a letter */
const SPACING_ACCENTS: Readonly<Record<string, string>> = { "`": "\u0300", "´": "\u0301", "^": "\u0302", "~": "\u0303", "¨": "\u0308", "¸": "\u0327" };
/** whether the character is only the accent of the letter the lesson waits for: some phone keyboards send it first and the whole letter after it */
export const isAccentOf = (typed: string, expected: string | null | undefined): boolean => typed in SPACING_ACCENTS && !!expected && expected.normalize("NFD").slice(1) === SPACING_ACCENTS[typed];
/** a letter that can be made of an accent and a letter */
const isComposed = (ch: string): boolean => /^\p{L}\p{M}+$/u.test(ch.normalize("NFD"));

function plainStroke(ch: string, lang: TypingLanguage, layout: PhysicalLayout, keys: KeyDef[]): Stroke {
  const lower = ch.toLowerCase();
  const { alphabet, aliases } = TYPING_PROFILES[lang];
  if (alphabet.includes(lower) || Object.hasOwn(aliases, lower)) {
    const instead = layout.standIn?.[lower];
    if (instead) return { key: instead, shift: ch !== lower };
    // a letter some layouts put under Shift of another key (the hard sign of the phonetic and the Diktor layouts, è of the Swiss one)
    const shiftedLetter = layout.shifted?.[ch];
    if (shiftedLetter) return { key: shiftedLetter, shift: true };
    // Shift may give something else on its key: on the Swiss German board à is Shift+ä, and Ä is made with the dead key
    const otherOnShift = ch !== lower && Object.values(layout.shifted ?? {}).includes(lower);
    if (keyOn(keys, lower) && !otherOnShift) return { key: lower, shift: ch !== lower };
    // a letter made of two presses, the accent and then the letter
    const [base, mark] = lower.normalize("NFD");
    const prefix = mark ? layout.dead?.[mark] : undefined;
    // a letter on another key under AltGr (the Russian hard sign on the Statica layout); a dead key goes first unless it is under AltGr itself
    const under = layout.altGraph?.[lower];
    if (under && (!prefix || prefix.altGraph)) return { key: under, shift: ch !== lower, altGraph: true };
    return prefix && keyOn(keys, base!) ? { key: base!, shift: ch !== lower, prefix } : null;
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

/** the keys to hold for the third level, with a character of the key `finger` types: AltGr, or the layout's own key of the other hand */
export function thirdLevelKey(lang: TypingLanguage, layoutId: string, finger: Finger | null | undefined): string {
  const { third } = resolveLayout(lang, layoutId).layout;
  return third ? third[finger?.startsWith("l") ? 1 : 0] : "alt-r";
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

/** a punctuation character or a symbol: anything but a letter, a digit or a space */
export const isMark = (ch: string): boolean => /^[^\p{L}\p{N}\s]$/u.test(ch);

/**
 * Whether a press with AltGr (Option on a Mac) held is typing. The very character the lesson waits for always is, whatever keyboard is drawn (ù on
 * BÉPO, Option+s for ß on an American Mac), but a plain letter with Alt alone is a shortcut. With AltGr a mark always is: the learner's own layout may keep @ or { there (German,
 * French, Polish...) whatever keyboard is drawn. With Alt alone, which also opens menus, only the very mark the lesson waits for counts.
 * A dead key ("Dead": ~ on Spanish and French Windows, ~ on a German Mac) may be the start of the mark the lesson waits for.
 */
export const typedWithModifier = (key: string, expected: string | null, altGraph: boolean, lang: TypingLanguage): boolean =>
  (key === expected && (altGraph || isMark(key) || /^(?![a-z])\p{Script=Latin}$/iu.test(key))) || (key === "Dead" && expected !== null && (isMark(expected) || isComposed(expected))) || (altGraph && (isMark(key) || typedWithAltGraph(key, lang)));

/**
 * Option on a Mac types letters of the language whatever is drawn (ç on American keys): one that comes before its turn is a wrong key, not a
 * shortcut of the menu. In a pause every such press stays a shortcut.
 */
export const optionLetter = (key: string, altKey: boolean, paused: boolean, lang: TypingLanguage, mac: boolean): boolean =>
  mac && altKey && !paused && key.length === 1 && !/^[a-z]$/i.test(key) && typingGoal(lang, key.toLowerCase()) !== null && /\p{L}/u.test(key);

/** Whether a dead key pressed by itself is the start of what the lesson waits for, or of a letter of a language with accents (typed by mistake, it counts as one). */
export const takesDeadKey = (expected: string | null, lang: TypingLanguage): boolean =>
  Object.keys(TYPING_PROFILES[lang].aliases).length > 0 || (expected !== null && (isMark(expected) || isComposed(expected)));

/**
 * The marks to show on the digit keys instead of the digits (by key id), as Shift types them: for a text that asks for some of them and has
 * no digits. Null when the digits stay.
 */
export function digitKeyMarks(text: string, lang: TypingLanguage, layoutId: string = readKeyboardLayout(lang)): ReadonlyMap<string, string> | null {
  if (/\d/.test(text)) return null;
  const marks = new Map<string, string>();
  for (const [ch, key] of Object.entries(resolveLayout(lang, layoutId).layout.shifted ?? {})) if (/^\d$/.test(key) && isMark(ch) && !marks.has(key)) marks.set(key, ch);
  return [...marks.values()].some((mark) => text.includes(mark)) ? marks : null;
}

export function fingersFor(ch: string | null, lang: TypingLanguage = "en", layoutId: string = readKeyboardLayout(lang), geometry: KeyboardGeometry = firstGeometry(lang, layoutId), zones: KeyZones = readKeyZones(), angleMod: boolean = readAngleMod(lang, layoutId)): Finger[] {
  const hit = keyFor(ch, lang, layoutId);
  if (!hit) return [];
  const keys = drawn(lang, layoutId, geometry, zones, angleMod);
  const fingers = new Set<Finger>();
  for (const stroke of hit.prefix ? [hit.prefix, hit] : [hit]) {
    const finger = keyOn(keys, stroke.key)?.finger;
    if (!finger) continue;
    fingers.add(finger);
    // the ergonomic view does not know where Shift and AltGr are: they are on the person's own layers
    if (geometry === "matrix") continue;
    if (stroke.shift) fingers.add(finger.startsWith("l") ? "rp" : "lp");
    if (stroke.altGraph) fingers.add(resolveLayout(lang, layoutId).layout.third ? (finger.startsWith("l") ? "rp" : "lp") : "th");
  }
  return [...fingers];
}

/** the space bar takes the thumb of the hand that did not type the character before it; the right one when that is unknown */
export function thumbFor(prev: string | null, lang: TypingLanguage = "en", layoutId: string = readKeyboardLayout(lang)): "l" | "r" {
  const hit = keyFor(prev, lang, layoutId);
  if (!hit) return "r";
  // the key of the character itself, not of the dead key before it (unless the character is made with the space bar)
  const id = hit.key === " " && hit.prefix ? hit.prefix.key : hit.key;
  const finger = keyOn(drawn(lang, layoutId, firstGeometry(lang, layoutId), readKeyZones(), readAngleMod(lang, layoutId)), id)?.finger;
  return finger?.startsWith("r") ? "l" : "r";
}

const KEYBOARD_VIEW_KEY = "tg_typing_keyboard";
/** the older on/off preference: "0" hid the keyboard */
const KEYBOARD_VISIBILITY_KEY = "tg_show_typing_keyboard";
/** A display preference on this browser; the standard keyboard by default, and none for those who had switched it off. */
export const readKeyboardView = (lang: TypingLanguage = "en"): KeyboardView => {
  try {
    const isLegacy = KEYBOARD_LAYOUTS[lang].geometries.includes("ansi");
    if (!isLegacy) {
      const own = currentView(localStorage.getItem(KEYBOARD_VIEW_KEY + "." + lang)) as KeyboardView | null;
      if (own && keyboardViews(lang).includes(own)) return own;
    }
    const raw = localStorage.getItem(KEYBOARD_VIEW_KEY);
    const saved = currentView(raw) as KeyboardView | null;
    if (saved && raw && (LEGACY_KEYBOARD_VIEWS.includes(raw) || raw === "iso")) return keyboardViews(lang).includes(saved) ? saved : firstGeometry(lang, readKeyboardLayout(lang));
    return localStorage.getItem(KEYBOARD_VISIBILITY_KEY) === "0" ? "none" : firstGeometry(lang, readKeyboardLayout(lang));
  } catch { return firstGeometry(lang, readKeyboardLayout(lang)); }
};

// a choice made in another tab reaches this one at once
if (typeof window !== "undefined") window.addEventListener("storage", (event) => {
  if (event.key === null || event.key === KEY_ZONES_KEY) chosenZones = null;
  if (event.key === null || event.key?.startsWith(ANGLE_MOD_KEY + ".")) chosenAngles.clear();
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

const ANGLE_MOD_KEY = "tg_keyboard_angle";
const chosenAngles = new Map<string, boolean>();
/** whether the layout's authors publish it with the angle mod: the mod is then on until the person switches it off */
export const defaultAngleMod = (lang: TypingLanguage, layoutId: string): boolean => !!resolveLayout(lang, layoutId).layout.angle;
/** The angle mod on a staggered keyboard, one choice per language and layout on this browser; the layout's own default otherwise. */
export const readAngleMod = (lang: TypingLanguage, layoutId: string = readKeyboardLayout(lang)): boolean => {
  const { id } = resolveLayout(lang, layoutId);
  const key = `${ANGLE_MOD_KEY}.${lang}.${id}`;
  const known = chosenAngles.get(key);
  if (known !== undefined) return known;
  let on = defaultAngleMod(lang, id);
  try {
    const saved = localStorage.getItem(key);
    if (saved === "1" || saved === "0") on = saved === "1";
  } catch { /* unavailable */ }
  chosenAngles.set(key, on);
  return on;
};
export const saveAngleMod = (on: boolean, lang: TypingLanguage, layoutId: string = readKeyboardLayout(lang)): void => {
  const { id } = resolveLayout(lang, layoutId);
  const key = `${ANGLE_MOD_KEY}.${lang}.${id}`;
  chosenAngles.set(key, on);
  try { localStorage.setItem(key, on ? "1" : "0"); } catch { /* unavailable */ }
};

const KEYBOARD_LAYOUT_KEY = "tg_typing_layout";
/** a layout that became another one with the angle mod set: a saved choice of it is turned into that */
export const RENAMED_LAYOUTS: Readonly<Record<string, { id: string; angle: boolean }>> = { "graphite-angle-kp": { id: "graphite", angle: true } };
const chosenLayouts: Partial<Record<TypingLanguage, string>> = {};
/** The letter layout drawn on the keyboard, one per language on this browser; the language's most widespread one by default. */
export const readKeyboardLayout = (lang: TypingLanguage = "en"): string => {
  const known = chosenLayouts[lang];
  if (known) return known;
  let id = DEFAULT_LAYOUTS[lang];
  try {
    const own = localStorage.getItem(KEYBOARD_LAYOUT_KEY + "." + lang);
    const renamed = own && Object.hasOwn(RENAMED_LAYOUTS, own) ? RENAMED_LAYOUTS[own]! : null;
    if (renamed && hasLayout(lang, renamed.id)) {
      id = renamed.id;
      localStorage.setItem(KEYBOARD_LAYOUT_KEY + "." + lang, id);
      if (localStorage.getItem(`${ANGLE_MOD_KEY}.${lang}.${id}`) === null) saveAngleMod(renamed.angle, lang, id);
    } else if (own && hasLayout(lang, own)) id = own;
  } catch { /* unavailable */ }
  return (chosenLayouts[lang] = id);
};
export const saveKeyboardLayout = (id: string, lang: TypingLanguage = "en"): void => {
  if (!hasLayout(lang, id)) return;
  chosenLayouts[lang] = id;
  try { localStorage.setItem(KEYBOARD_LAYOUT_KEY + "." + lang, id); } catch { /* unavailable */ }
};
/** the languages with a standard ANSI keyboard share one view, any other language has its own */
const viewKey = (key: string, lang: TypingLanguage): string => (KEYBOARD_LAYOUTS[lang].geometries.includes("ansi") ? key : key + "." + lang);
/** the keyboard that was drawn before "none" was chosen, here or in the settings */
const SHOWN_VIEW_KEY = "tg_typing_keyboard_shown";
export const saveKeyboardView = (view: KeyboardView, lang: TypingLanguage = "en"): void => {
  try {
    const before = readKeyboardView(lang);
    if (view === "none" && before !== "none") localStorage.setItem(viewKey(SHOWN_VIEW_KEY, lang), before);
    localStorage.setItem(viewKey(KEYBOARD_VIEW_KEY, lang), view);
  } catch { /* unavailable */ }
};

/** the keyboard that is drawn, or while it is hidden the one that comes back */
export function shownKeyboardView(lang: TypingLanguage, view: KeyboardView = readKeyboardView(lang)): KeyboardGeometry {
  if (view !== "none") return view;
  try {
    const shown = localStorage.getItem(viewKey(SHOWN_VIEW_KEY, lang)) as KeyboardView | null;
    if (shown && shown !== "none" && keyboardViews(lang).includes(shown)) return shown;
  } catch { /* unavailable */ }
  return firstGeometry(lang, readKeyboardLayout(lang));
}

/**
 * Hides the drawn keyboard, or brings back the one hidden last: the same choice as in the settings. `view` is what the page shows now (without
 * storage only the page knows it). Returns the view that is now chosen.
 */
export function toggleKeyboardView(lang: TypingLanguage, view: KeyboardView = readKeyboardView(lang)): KeyboardView {
  const next: KeyboardView = view === "none" ? shownKeyboardView(lang, view) : "none";
  saveKeyboardView(next, lang);
  return next;
}
