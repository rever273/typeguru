import { useId } from "react";
import type { TypingLanguage } from "@typeguru/contracts";
import { isKeyLetter } from "@typeguru/core";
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
  finger: Finger;
}

const ROWS: Array<{ keys: string; fingers: Finger[]; x: number }> = [
  { keys: "qwertyuiop-", fingers: ["lp", "lr", "lm", "li", "li", "ri", "ri", "rm", "rr", "rp", "rp"], x: 0.6 },
  { keys: "asdfghjkl;'", fingers: ["lp", "lr", "lm", "li", "li", "ri", "ri", "rm", "rr", "rp", "rp"], x: 0.9 },
  { keys: "zxcvbnm,./", fingers: ["lp", "lr", "lm", "li", "li", "ri", "ri", "rm", "rr", "rp"], x: 1.8 },
];

/** ЙЦУКЕН, the standard Russian layout (ё sits apart and is not part of the lessons) */
const ROWS_RU: typeof ROWS = [
  { keys: "йцукенгшщзхъ", fingers: ["lp", "lr", "lm", "li", "li", "ri", "ri", "rm", "rr", "rp", "rp", "rp"], x: 0.6 },
  { keys: "фывапролджэ", fingers: ["lp", "lr", "lm", "li", "li", "ri", "ri", "rm", "rr", "rp", "rp"], x: 0.9 },
  { keys: "ячсмитьбю.", fingers: ["lp", "lr", "lm", "li", "li", "ri", "ri", "rm", "rr", "rp"], x: 1.8 },
];

const KEY = 28;
const PITCH = 31;
const layoutKeys = (rows: typeof ROWS): KeyDef[] => [
  ...rows.flatMap((r, row) => r.keys.split("").map((ch, i): KeyDef => ({ id: ch, label: ch, x: (r.x + i) * PITCH, y: row * PITCH, w: KEY, finger: r.fingers[i]! }))),
  { id: "shift-l", label: "⇧", x: 0, y: 2 * PITCH, w: 1.7 * PITCH - 3, finger: "lp" },
  { id: "shift-r", label: "⇧", x: 11.8 * PITCH, y: 2 * PITCH, w: 1.5 * PITCH - 3, finger: "rp" },
  { id: " ", label: "", x: 3.2 * PITCH, y: 3 * PITCH, w: 6.4 * PITCH - 3, finger: "th" },
];
const LAYOUTS: Record<TypingLanguage, KeyDef[]> = { en: layoutKeys(ROWS), ru: layoutKeys(ROWS_RU) };
/** the marks a Russian layout types with Shift on a key that is drawn (the others are on the number row, which is not) */
const SHIFTED_RU: Record<string, string> = { ",": "." };
/** the keys with the bumps of the index fingers */
const HOME: Record<TypingLanguage, string[]> = { en: ["f", "j"], ru: ["а", "о"] };
const KEYBOARD_W = 13.3 * PITCH;
const KEYBOARD_H = 4 * PITCH - 3;

const SHIFTED: Record<string, string> = { "?": "/", ":": ";", '"': "'", "_": "-", "<": ",", ">": "." };

/** which key (and shift, if any) types this character; null for characters this compact keyboard does not show */
export function keyFor(ch: string | null, lang: TypingLanguage = "en"): { key: string; shift: boolean } | null {
  const keys = LAYOUTS[lang];
  if (!ch) return null;
  if (ch === " ") return { key: " ", shift: false };
  const lower = ch.toLowerCase();
  if (isKeyLetter(lower)) return keys.some((k) => k.id === lower) ? { key: lower, shift: ch !== lower } : null;
  const shifted = (lang === "ru" ? SHIFTED_RU : SHIFTED)[ch];
  if (shifted) return { key: shifted, shift: true };
  if (keys.some((k) => k.id === ch)) return { key: ch, shift: false };
  return null;
}

export function fingersFor(ch: string | null, lang: TypingLanguage = "en"): Finger[] {
  const hit = keyFor(ch, lang);
  if (!hit) return [];
  const key = LAYOUTS[lang].find((k) => k.id === hit.key);
  if (!key) return [];
  const fingers: Finger[] = [key.finger];
  if (hit.shift) fingers.push(key.finger.startsWith("l") ? "rp" : "lp");
  return fingers;
}

const HAND_W = 115;
const HAND_H = KEYBOARD_H;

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

const KEYBOARD_VISIBILITY_KEY = "tg_show_typing_keyboard";
/** A display preference on this browser; the keyboard is visible by default. */
export const readShowKeyboard = (): boolean => { try { return localStorage.getItem(KEYBOARD_VISIBILITY_KEY) !== "0"; } catch { return true; } };
export const saveShowKeyboard = (show: boolean): void => { try { localStorage.setItem(KEYBOARD_VISIBILITY_KEY, show ? "1" : "0"); } catch { /* unavailable */ } };

export function TypingKeyboard({ next, prev = null, lang = "en" }: { next: string | null; prev?: string | null; lang?: TypingLanguage }) {
  const keys = LAYOUTS[lang];
  const hit = keyFor(next, lang);
  const lit = new Set<string>();
  if (hit) {
    lit.add(hit.key);
    if (hit.shift) lit.add(keys.find((k) => k.id === hit.key)!.finger.startsWith("l") ? "shift-r" : "shift-l");
  }
  const fingers = fingersFor(next, lang);
  const thumb = thumbFor(prev, lang);
  const gap = 10;
  const totalW = HAND_W + gap + KEYBOARD_W + gap + HAND_W;
  return (
    <div className="typing-keyboard" aria-hidden="true" data-testid="typing-keyboard" data-next={next ?? ""}>
      <svg viewBox={`0 0 ${totalW} ${HAND_H}`} className="tk-svg">
        <Hand side="l" active={fingers.filter((f) => f.startsWith("l") || (f === "th" && thumb === "l"))} />
        <g transform={`translate(${HAND_W + gap} 0)`}>
          {keys.map((k) => {
            const on = lit.has(k.id);
            const color = COLORS[k.finger];
            return (
              <g key={k.id}>
                <rect x={k.x} y={k.y} width={k.w} height={KEY} rx={5} className={on ? "tk-key on" : "tk-key"} style={on ? { fill: color, filter: `drop-shadow(0 0 6px ${color})` } : { fill: `${color}26`, stroke: `${color}66` }} />
                {k.label && <text x={k.x + k.w / 2} y={k.y + KEY / 2 + 4} textAnchor="middle" className={on ? "tk-text on" : "tk-text"}>{k.label}</text>}
              </g>
            );
          })}
          {/* home-row bumps on F and J */}
          {HOME[lang].map((id) => {
            const k = keys.find((x) => x.id === id)!;
            return <rect key={id} x={k.x + KEY / 2 - 4} y={k.y + KEY - 6} width={8} height={2} rx={1} className="tk-bump" />;
          })}
        </g>
        <g transform={`translate(${HAND_W + gap + KEYBOARD_W + gap} 0)`}>
          <Hand side="r" active={fingers.filter((f) => f.startsWith("r") || (f === "th" && thumb === "r"))} />
        </g>
      </svg>
    </div>
  );
}
