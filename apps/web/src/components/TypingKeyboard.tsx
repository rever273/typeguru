import { useId, useState } from "react";
import { readKeyboardSize } from "./keyboardSize";
import { layoutRecord, TYPING_PROFILES, type TypingLanguage } from "@typeguru/contracts";
/**
 * Compact QWERTY hint for touch typing: the key to press next lights up and so does the finger that should press it.
 * It only reads the next character; it never takes input and has no effect on the games.
 * The finger zones and their colours follow the standard touch-typing scheme used by vkeyboardhand (MIT,
 * https://github.com/ayuday/vkeyboardhand); the keyboard and hands are drawn here as plain SVG so nothing else is shipped.
 */

type Finger = "lp" | "lr" | "lm" | "li" | "ri" | "rm" | "rr" | "rp" | "th";

const COLORS: Record<Finger, string> = {
  lp: "#ff9f43",
  lr: "#f368e0",
  lm: "#17c0eb",
  li: "#1dd1a1",
  ri: "#0abde3",
  rm: "#a29bfe",
  rr: "#fd79a8",
  rp: "#fdcb6e",
  th: "#9b8cff",
};

interface KeyDef {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  /** null for the keys the lessons never ask for (Tab, Caps Lock, Enter, Ctrl...): they are drawn plain, only for the shape */
  finger: Finger | null;
}

/**
 * The main block of a standard ANSI keyboard (104-key, ISO/IEC 9995 row stagger), in key units: 1 u is the 19.05 mm key pitch.
 * Each row is 15 u wide; the letters are staggered by the widths of Tab (1.5 u), Caps Lock (1.75 u) and the left Shift (2.25 u),
 * so the rows move 0.5, 0.25 and 0.5 u to the right. Finger zones are the diagonal columns 1-Q-A-Z, 2-W-S-X ... 7-U-J-M.
 */
const ROW_FINGERS: Finger[] = ["lp", "lp", "lr", "lm", "li", "li", "ri", "ri", "rm", "rr", "rp", "rp", "rp"];
const LETTER_FINGERS: Finger[] = ["lp", "lr", "lm", "li", "li", "ri", "ri", "rm", "rr", "rp", "rp", "rp"];
interface Rows { digits: string; top: string; home: string; bottom: string }
const ROWS_EN: Rows = { digits: "`1234567890-=", top: "qwertyuiop[]", home: "asdfghjkl;'", bottom: "zxcvbnm,./" };
/** ЙЦУКЕН, the standard Russian layout */
const ROWS_RU: Rows = { digits: "ё1234567890-=", top: "йцукенгшщзхъ", home: "фывапролджэ", bottom: "ячсмитьбю." };

const KEY = 28;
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

function standardKeys(rows: Rows, iso = false): KeyDef[] {
  const { keys, add } = builder();
  const run = (chars: string, row: number, startU: number, fingers: Finger[]) =>
    chars.split("").forEach((ch, i) => add(ch, ch, startU + i, row, 1, fingers[i]!));
  run(rows.digits, 0, 0, ROW_FINGERS);
  add("backspace", "⌫", 13, 0, 2, null);
  add("tab", "Tab", 0, 1, 1.5, null);
  run(rows.top, 1, 1.5, LETTER_FINGERS);
  if (iso) add("enter-top", "", 13.5, 1, 1.5, null);
  else add("\\", "\\", 13.5, 1, 1.5, "rp");
  add("caps", "Caps", 0, 2, 1.75, null);
  run(rows.home, 2, 1.75, LETTER_FINGERS);
  add("enter", "Enter", iso ? 13.75 : 12.75, 2, iso ? 1.25 : 2.25, null);
  add("shift-l", "⇧", 0, 3, iso ? 1.25 : 2.25, "lp");
  run(rows.bottom, 3, iso ? 1.25 : 2.25, iso ? ["lp", ...LETTER_FINGERS] : LETTER_FINGERS);
  add("shift-r", "⇧", 12.25, 3, 2.75, "rp");
  // Ctrl, Win, Alt, Space 6.25 u, Alt, Win, Menu, Ctrl
  ["ctrl-l", "win-l", "alt-l"].forEach((id, i) => add(id, modLabel(id), i * 1.25, 4, 1.25, null));
  add(" ", "", 3.75, 4, 6.25, "th");
  ["alt-r", "win-r", "menu", "ctrl-r"].forEach((id, i) => add(id, modLabel(id), 10 + i * 1.25, 4, 1.25, null));
  return keys;
}

/** the finger of each of the 14 columns of the matrix: the ANSI zones with the stagger taken out */
const COLUMN_FINGERS: Finger[] = ["lp", "lp", "lr", "lm", "li", "li", "ri", "ri", "rm", "rr", "rp", "rp", "rp", "rp"];

/**
 * Ortholinear (matrix): the same keys in a straight grid of 14 x 5 columns of 1 u, as on TypeMatrix-style boards: Q sits right above A
 * and A above Z. A key keeps the finger of its ANSI zone.
 */
function matrixKeys(rows: Rows): KeyDef[] {
  const { keys, add } = builder();
  const run = (chars: string, row: number, col: number) => chars.split("").forEach((ch, i) => add(ch, ch, col + i, row, 1, COLUMN_FINGERS[col + i]!));
  run(rows.digits, 0, 0);
  add("backspace", "⌫", 13, 0, 1, null);
  add("tab", "Tab", 0, 1, 1, null);
  run(rows.top, 1, 1);
  add("\\", "\\", 13, 1, 1, "rp");
  add("caps", "Caps", 0, 2, 1, null);
  run(rows.home, 2, 1);
  add("enter", "Enter", 12, 2, 2, null);
  add("shift-l", "⇧", 0, 3, 1, "lp");
  run(rows.bottom, 3, 1);
  add("shift-r", "⇧", 11, 3, 3, "rp");
  ["ctrl-l", "win-l", "alt-l"].forEach((id, i) => add(id, modLabel(id), i, 4, 1, null));
  add(" ", "", 3, 4, 7, "th");
  ["alt-r", "win-r", "menu", "ctrl-r"].forEach((id, i) => add(id, modLabel(id), 10 + i, 4, 1, null));
  return keys;
}

/**
 * Column-staggered split, in the manner of the Corne, Lily58 and Sofle boards: the columns of each half are in a straight line and
 * shifted down by the length of the finger that uses them (the middle finger's column highest, the pinky's lowest), with a cluster of
 * thumb keys and a space bar under each thumb. There is no standard: the offsets are the usual Corne-like ones, and the right half has
 * a seventh column for the keys a 6-column board puts on layers ([ ] ' and the Russian х ъ э).
 */
const SPLIT_LEFT_DROP = [0.375, 0.375, 0.125, 0, 0.125, 0.25];
const SPLIT_RIGHT_DROP = [0.25, 0.125, 0, 0.125, 0.375, 0.375, 0.375];
const SPLIT_LEFT_FINGERS: Finger[] = ["lp", "lp", "lr", "lm", "li", "li"];
const SPLIT_RIGHT_FINGERS: Finger[] = ["ri", "ri", "rm", "rr", "rp", "rp", "rp"];
/** where the right half starts, in u: 6 columns of the left half and the gap between the halves */
const SPLIT_RIGHT = 7.25;
const SPLIT_THUMB_ROW = 4.5;

function splitKeys(rows: Rows): KeyDef[] {
  const { keys } = builder();
  const put = (id: string, label: string, side: "l" | "r", col: number, row: number, finger: Finger | null) => {
    const drop = (side === "l" ? SPLIT_LEFT_DROP : SPLIT_RIGHT_DROP)[col]!;
    const u = side === "l" ? col : SPLIT_RIGHT + col;
    keys.push({ id, label, x: u * PITCH, y: (row + drop) * PITCH, w: KEY, finger });
  };
  const half = (chars: string, row: number) => {
    // the left half takes column 0 (an edge key or the first digit) and the five keys after it, the right half the rest
    chars.split("").forEach((ch, i) => (i < 6 ? put(ch, ch, "l", i, row, SPLIT_LEFT_FINGERS[i]!) : put(ch, ch, "r", i - 6, row, SPLIT_RIGHT_FINGERS[i - 6]!)));
  };
  half(rows.digits, 0);
  put("tab", "Tab", "l", 0, 1, null);
  rows.top.split("").forEach((ch, i) => (i < 5 ? put(ch, ch, "l", i + 1, 1, SPLIT_LEFT_FINGERS[i + 1]!) : put(ch, ch, "r", i - 5, 1, SPLIT_RIGHT_FINGERS[i - 5]!)));
  put("caps", "Caps", "l", 0, 2, null);
  rows.home.split("").forEach((ch, i) => (i < 5 ? put(ch, ch, "l", i + 1, 2, SPLIT_LEFT_FINGERS[i + 1]!) : put(ch, ch, "r", i - 5, 2, SPLIT_RIGHT_FINGERS[i - 5]!)));
  put("enter", "⏎", "r", 6, 2, null);
  put("shift-l", "⇧", "l", 0, 3, "lp");
  rows.bottom.split("").forEach((ch, i) => (i < 5 ? put(ch, ch, "l", i + 1, 3, SPLIT_LEFT_FINGERS[i + 1]!) : put(ch, ch, "r", i - 5, 3, SPLIT_RIGHT_FINGERS[i - 5]!)));
  put("\\", "\\", "r", 5, 3, "rp");
  put("shift-r", "⇧", "r", 6, 3, "rp");
  const thumb = (id: string, label: string, u: number, widthU: number, finger: Finger | null) =>
    keys.push({ id, label, x: u * PITCH, y: SPLIT_THUMB_ROW * PITCH, w: widthU * PITCH - GAP, finger });
  thumb("ctrl-l", "Ctrl", 2.5, 1, null);
  thumb("alt-l", "Alt", 3.5, 1, null);
  thumb(" ", "", 4.5, 1.5, "th");
  thumb(SPACE_RIGHT, "", SPLIT_RIGHT, 1.5, "th");
  thumb("backspace", "⌫", SPLIT_RIGHT + 1.5, 1, null);
  thumb("ctrl-r", "Ctrl", SPLIT_RIGHT + 2.5, 1, null);
  return keys;
}
/** the second space bar of a split keyboard, under the right thumb */
const SPACE_RIGHT = "space-r";
const modLabel = (id: string): string => (id.startsWith("ctrl") ? "Ctrl" : id.startsWith("alt") ? "Alt" : "");

const BUILDERS: Record<KeyboardGeometry, (rows: Rows) => KeyDef[]> = { ansi: standardKeys, iso: (rows) => standardKeys(rows, true), matrix: matrixKeys, split: splitKeys };
interface KeyStroke { key: string; shift: boolean; altGraph?: boolean }
interface PhysicalLayout {
  rows: Rows;
  geometries: readonly [KeyboardGeometry, ...KeyboardGeometry[]];
  home: readonly string[];
  shifted?: Readonly<Record<string, string>>;
  altGraph?: Readonly<Record<string, string>>;
  deadKeys?: Readonly<Record<string, KeyStroke>>;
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
    geometries: ["iso"],
    home: ["f", "j"],
    shifted: { "!": "1", '"': "2", "·": "3", "$": "4", "%": "5", "&": "6", "/": "7", "(": "8", ")": "9", "=": "0", "?": "'", "¿": "¡", ";": ",", ":": ".", "_": "-", ">": "<" },
    altGraph: { "@": "2", "#": "3", "~": "4", "€": "e", "[": "`", "]": "+", "{": "´", "}": "ç", "|": "1", "\\": "º" },
    deadKeys: { á: { key: "´", shift: false }, é: { key: "´", shift: false }, í: { key: "´", shift: false }, ó: { key: "´", shift: false }, ú: { key: "´", shift: false }, ü: { key: "´", shift: true } },
  },
};
export const keyboardViews = (lang: TypingLanguage): readonly KeyboardView[] => ["none", ...KEYBOARD_LAYOUTS[lang].geometries];
export function typingKeyboardRows(lang: TypingLanguage): string[] {
  const { top, home, bottom } = KEYBOARD_LAYOUTS[lang].rows;
  return [top, home, bottom].map((row) => [...row].filter((key) => TYPING_PROFILES[lang].alphabet.includes(key)).join(""));
}
const DRAWN = layoutRecord((lang) => {
  const { geometries, rows } = KEYBOARD_LAYOUTS[lang];
  return Object.fromEntries(geometries.map((g) => [g, BUILDERS[g](rows)])) as Partial<Record<KeyboardGeometry, KeyDef[]>>;
});
const LAYOUTS = layoutRecord((lang) => DRAWN[lang][KEYBOARD_LAYOUTS[lang].geometries[0]]!);
const sizeOf = (keys: KeyDef[]) => ({ w: Math.max(...keys.map((k) => k.x + k.w)), h: Math.max(...keys.map((k) => k.y)) + KEY });

/** Physical key sequence for the character produced by the operating system. */
export function keyFor(ch: string | null, lang: TypingLanguage = "en"): (KeyStroke & { prefix?: KeyStroke }) | null {
  const keys = LAYOUTS[lang];
  if (!ch) return null;
  if (ch === " ") return { key: " ", shift: false };
  const lower = ch.toLowerCase();
  const prefix = KEYBOARD_LAYOUTS[lang].deadKeys?.[lower];
  if (prefix) {
    const aliases: Readonly<Record<string, string>> = TYPING_PROFILES[lang].aliases;
    return { key: aliases[lower]!, shift: ch !== lower, prefix };
  }
  if (TYPING_PROFILES[lang].alphabet.includes(lower)) return keys.some((k) => k.id === lower) ? { key: lower, shift: ch !== lower } : null;
  const shifted = KEYBOARD_LAYOUTS[lang].shifted?.[ch];
  if (shifted) return { key: shifted, shift: true };
  const altGraph = KEYBOARD_LAYOUTS[lang].altGraph?.[ch];
  if (altGraph) return { key: altGraph, shift: false, altGraph: true };
  if (keys.some((k) => k.id === ch)) return { key: ch, shift: false };
  return null;
}

export function fingersFor(ch: string | null, lang: TypingLanguage = "en"): Finger[] {
  const hit = keyFor(ch, lang);
  if (!hit) return [];
  const fingers = new Set<Finger>();
  for (const stroke of hit.prefix ? [hit.prefix, hit] : [hit]) {
    const finger = LAYOUTS[lang].find((key) => key.id === stroke.key)?.finger;
    if (!finger) continue;
    fingers.add(finger);
    if (stroke.shift) fingers.add(finger.startsWith("l") ? "rp" : "lp");
    if (stroke.altGraph) fingers.add("th");
  }
  return [...fingers];
}

const HAND_W = 115;
/** the hand drawing is 121 units tall; it rests at the bottom, level with the space bar */
const HAND_H = 121;

// Dorsal (top-down) view, as the typist sees their own hands.
// The left-hand geometry is mirrored for the right hand, keeping both thumbs inward.
const HAND_OUTLINE = [
  "M 32 117",
  "C 28 117 26 114 24 110 C 16 99 12 90 11 77",
  "L 9 58 C 8 51 11 47 16 47 C 21 47 24 51 25 57",
  "L 27 71 Q 28 73 28 69 L 26 38",
  "C 25 31 29 26 35 26 C 41 26 44 30 44 37",
  "L 45 65 Q 46 68 47 65 L 46 27",
  "C 46 20 50 16 56 16 C 62 16 65 21 65 28",
  "L 64 65 Q 65 68 66 65 L 68 36",
  "C 68 29 72 25 78 26 C 84 27 86 32 85 39",
  "L 81 74 C 80 80 81 82 84 80",
  "C 89 76 93 68 99 64 C 105 60 112 62 113 69",
  "C 114 75 109 80 104 85 L 92 98",
  "C 85 105 79 112 71 115 Q 69 117 65 117 Z",
].join(" ");

// Each zone follows its finger down to the rounded base, without colouring neighbours.
const FINGER_SHAPES = [
  "M 5 44 H 25 L 28 78 Q 19 84 11 77 L 5 65 Z",
  "M 24 23 H 45 L 46 76 Q 37 83 28 77 Z",
  "M 45 13 H 66 L 66 76 Q 56 83 46 76 Z",
  "M 67 23 H 89 L 81 76 Q 74 83 66 76 Z",
];
const THUMB_SHAPE = "M 94 54 H 119 V 85 L 92 111 H 67 L 81 80 Z";
const FINGER_FADE: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 54, 0, 76], [0, 35, 0, 78], [0, 25, 0, 78], [0, 35, 0, 77],
];

// Small, softly rounded nail plates indicate the back of the hand, not its palm.
const NAILS = [
  { x: 13, y: 51, w: 8, h: 10, angle: -6 },
  { x: 30, y: 30, w: 10, h: 12, angle: -3 },
  { x: 50, y: 20, w: 11, h: 13, angle: 1 },
  { x: 72, y: 30, w: 10, h: 12, angle: 5 },
  { x: 101, y: 63, w: 8, h: 11, angle: 47 },
];

function Hand({ side, active }: { side: "l" | "r"; active: Finger[] }) {
  const mirror = side === "l" ? undefined : `translate(${HAND_W} 0) scale(-1 1)`;
  const uid = useId();
  const clipId = `${uid}-hand-clip`;
  const skinId = `${uid}-hand-skin`;
  const sheenId = `${uid}-hand-sheen`;
  const fingers: Finger[] = [`${side}p`, `${side}r`, `${side}m`, `${side}i`] as Finger[];
  const zones = fingers.map((finger, index) => ({ finger, path: FINGER_SHAPES[index]!, fade: FINGER_FADE[index]! }));
  zones.push({ finger: "th", path: THUMB_SHAPE, fade: [109, 68, 79, 100] });
  const highlighted = zones.filter(({ finger }) => active.includes(finger));
  return (
    <g transform={mirror}>
      <defs>
        <clipPath id={clipId}><path d={HAND_OUTLINE} /></clipPath>
        <linearGradient id={skinId} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0%" stopColor="#8298b2" />
          <stop offset="45%" stopColor="#566b85" />
          <stop offset="100%" stopColor="#344359" />
        </linearGradient>
        <linearGradient id={sheenId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#e1efff" stopOpacity="0.19" />
          <stop offset="65%" stopColor="#e1efff" stopOpacity="0.02" />
          <stop offset="100%" stopColor="#152238" stopOpacity="0.12" />
        </linearGradient>
        {highlighted.map(({ finger, fade: [x1, y1, x2, y2] }) => (
          <linearGradient key={finger} id={`${uid}-${finger}`} gradientUnits="userSpaceOnUse" x1={x1} y1={y1} x2={x2} y2={y2}>
            <stop offset="0%" stopColor={COLORS[finger]} stopOpacity={0.68} />
            <stop offset="40%" stopColor={COLORS[finger]} stopOpacity={0.62} />
            <stop offset="76%" stopColor={COLORS[finger]} stopOpacity={0.22} />
            <stop offset="100%" stopColor={COLORS[finger]} stopOpacity={0} />
          </linearGradient>
        ))}
      </defs>
      <path d={HAND_OUTLINE} fill={`url(#${skinId})`} />
      <g clipPath={`url(#${clipId})`}>
        {highlighted.map(({ finger, path }) => (
          <path key={finger} d={path} className="tk-finger on" fill={`url(#${uid}-${finger})`} />
        ))}
        <path d={HAND_OUTLINE} fill={`url(#${sheenId})`} pointerEvents="none" />
        {NAILS.map(({ x, y, w, h, angle }, i) => (
          <rect key={i} x={x} y={y} width={w} height={h} rx={w / 2}
            transform={`rotate(${angle} ${x + w / 2} ${y + h / 2})`}
            fill="#e2edff" fillOpacity={0.16} pointerEvents="none" />
        ))}
      </g>
      <path d={HAND_OUTLINE} fill="none" stroke="#aabed9" strokeOpacity={0.55}
        strokeWidth={1.2} strokeLinejoin="round" pointerEvents="none" />
    </g>
  );
}

/** the space bar takes the thumb of the hand that did not type the character before it; the right one when that is unknown */
export function thumbFor(prev: string | null, lang: TypingLanguage = "en"): "l" | "r" {
  return fingersFor(prev, lang)[0]?.startsWith("r") ? "l" : "r";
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
    if (saved && LEGACY_KEYBOARD_VIEWS.includes(saved)) return keyboardViews(lang).includes(saved) ? saved : KEYBOARD_LAYOUTS[lang].geometries[0]!;
    return localStorage.getItem(KEYBOARD_VISIBILITY_KEY) === "0" ? "none" : KEYBOARD_LAYOUTS[lang].geometries[0]!;
  } catch { return KEYBOARD_LAYOUTS[lang].geometries[0]!; }
};
export const saveKeyboardView = (view: KeyboardView, lang: TypingLanguage = "en"): void => { try { localStorage.setItem(KEYBOARD_LAYOUTS[lang].geometries.includes("ansi") ? KEYBOARD_VIEW_KEY : KEYBOARD_VIEW_KEY + "." + lang, view); } catch { /* unavailable */ } };

/** the widest drawing (ANSI) fills 880 px; the narrower shapes keep the same key size */
const ANSI_WIDTH = HAND_W * 2 + 20 + sizeOf(LAYOUTS.en).w;
const MAX_WIDTH_PX = 880;

export function TypingKeyboard({ next, prev = null, lang = "en", geometry = "ansi" }: { next: string | null; prev?: string | null; lang?: TypingLanguage; geometry?: KeyboardGeometry }) {
  const actualGeometry = KEYBOARD_LAYOUTS[lang].geometries.includes(geometry) ? geometry : KEYBOARD_LAYOUTS[lang].geometries[0]!;
  const keys = DRAWN[lang][actualGeometry]!;
  const { w: KEYBOARD_W, h: KEYBOARD_H } = sizeOf(keys);
  const hit = keyFor(next, lang);
  const lit = new Set<string>();
  if (hit) for (const stroke of hit.prefix ? [hit.prefix, hit] : [hit]) {
    lit.add(stroke.key);
    if (stroke.shift) lit.add(keys.find((k) => k.id === stroke.key)?.finger?.startsWith("l") ? "shift-r" : "shift-l");
    if (stroke.altGraph) lit.add("alt-r");
  }
  const fingers = fingersFor(next, lang);
  const thumb = thumbFor(prev, lang);
  // a split keyboard has a space bar under each thumb: light the one of the thumb that presses it
  if (lit.has(" ") && actualGeometry === "split" && thumb === "r") { lit.delete(" "); lit.add(SPACE_RIGHT); }
  const [size] = useState(readKeyboardSize);
  const gap = 10;
  const totalW = HAND_W + gap + KEYBOARD_W + gap + HAND_W;
  return (
    <div className="typing-keyboard" aria-hidden="true" data-testid="typing-keyboard" data-geometry={actualGeometry} data-next={next ?? ""} style={{ maxWidth: `${Math.round((totalW / ANSI_WIDTH) * MAX_WIDTH_PX * (size / 100))}px` }}>
      <svg viewBox={`0 0 ${totalW} ${KEYBOARD_H}`} className="tk-svg">
        <g transform={`translate(0 ${KEYBOARD_H - HAND_H})`}>
          <Hand side="l" active={fingers.filter((f) => f.startsWith("l") || (f === "th" && thumb === "l"))} />
        </g>
        <g transform={`translate(${HAND_W + gap} 0)`}>
          {keys.map((k) => {
            const on = lit.has(k.id);
            const color = k.finger ? COLORS[k.finger] : null;
            const style = !color ? undefined : on ? { fill: color, filter: `drop-shadow(0 0 6px ${color})` } : { fill: `${color}26`, stroke: `${color}66` };
            const textClass = `tk-text${on ? " on" : ""}${k.label.length > 1 ? " tk-mod" : ""}`;
            return (
              <g key={k.id}>
                <rect x={k.x} y={k.y} width={k.w} height={KEY} rx={5} className={on ? "tk-key on" : "tk-key"} style={style} />
                {hit?.prefix && (k.id === hit.prefix.key || k.id === hit.key) && <text x={k.x + 3} y={k.y + 9} className="tk-text on" style={{ fontSize: 8 }}>{k.id === hit.prefix.key ? "1" : "2"}</text>}
                {k.label && <text x={k.x + k.w / 2} y={k.y + KEY / 2 + 4} textAnchor="middle" className={textClass}>{k.label}</text>}
              </g>
            );
          })}
          {/* home-row bumps on F and J */}
          {KEYBOARD_LAYOUTS[lang].home.map((id) => {
            const k = keys.find((x) => x.id === id)!;
            return <rect key={id} x={k.x + KEY / 2 - 4} y={k.y + KEY - 6} width={8} height={2} rx={1} className="tk-bump" />;
          })}
        </g>
        <g transform={`translate(${HAND_W + gap + KEYBOARD_W + gap} ${KEYBOARD_H - HAND_H})`}>
          <Hand side="r" active={fingers.filter((f) => f.startsWith("r") || (f === "th" && thumb === "r"))} />
        </g>
      </svg>
    </div>
  );
}
