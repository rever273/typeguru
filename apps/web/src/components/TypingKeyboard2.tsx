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

const HAND_W = 100;
const HAND_H = KEYBOARD_H;

// A single hand silhouette keeps the palm and fingers connected. Coloured overlays are clipped to its outline.
const HAND_OUTLINE = "M 25 120 C 22 111 17 105 13 98 C 8 90 6 83 6 74 L 5 56 C 5 51 7 48 11 48 C 15 48 17 51 18 56 L 20 72 L 19 39 C 19 33 21 30 25 30 C 29 30 31 33 32 39 L 34 69 L 34 26 C 34 20 37 17 41 17 C 45 17 47 20 47 26 L 48 68 L 50 36 C 50 30 53 27 57 27 C 61 27 63 30 63 36 L 63 72 C 67 69 69 66 72 64 C 77 60 82 61 85 65 C 88 69 87 73 84 77 L 75 90 C 72 95 70 101 68 106 L 64 120 Z";
const FINGER_SHAPES = [
  "M -5 43 H 19 L 20 73 Q 13 77 6 73 L -5 73 Z",
  "M 18 28 H 33 L 35 78 Q 28 82 21 77 Z",
  "M 33 15 H 48 L 50 78 Q 43 82 35 77 Z",
  "M 49 25 H 65 L 64 78 Q 58 82 50 77 Z",
];

/** The right hand is mirrored; the thumb on the right indicates the space bar. */
function Hand({ side, active }: { side: "l" | "r"; active: Finger[] }) {
  const mirror = side === "l" ? undefined : `translate(${HAND_W} 0) scale(-1 1)`;
  const clipId = `hand-outline-${side}`;
  const skinId = `hand-shading-${side}`;
  const fingers: Finger[] = [`${side}p`, `${side}r`, `${side}m`, `${side}i`] as Finger[];
  return (
    <g transform={mirror}>
      <defs>
        <clipPath id={clipId}><path d={HAND_OUTLINE} /></clipPath>
        <linearGradient id={skinId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#65717d" />
          <stop offset="42%" stopColor="#46515e" />
          <stop offset="100%" stopColor="#303a47" />
        </linearGradient>
      </defs>
      <path d={HAND_OUTLINE} fill={`url(#${skinId})`} />
      <g clipPath={`url(#${clipId})`}>
        {fingers.map((finger, i) => active.includes(finger) && (
          <path key={finger} d={FINGER_SHAPES[i]} className="tk-finger on" style={{ fill: COLORS[finger], filter: `drop-shadow(0 0 5px ${COLORS[finger]})` }} />
        ))}
        {active.includes("th") && <path d="M 61 69 Q 75 55 90 62 L 91 82 L 70 100 L 61 91 Z" className="tk-finger on" style={{ fill: COLORS.th, filter: `drop-shadow(0 0 5px ${COLORS.th})` }} />}
      </g>
      <g clipPath={`url(#${clipId})`}>
        {/* Nails and knuckle creases make the top-down pose legible without hiding the active colour. */}
        <g className="tk-hand-nail">
          <path d="M 8 53 Q 11 49 14 53 L 15 59 Q 12 61 9 59 Z" />
          <path d="M 22 35 Q 25 32 28 35 L 29 42 Q 25 44 22 42 Z" />
          <path d="M 37 22 Q 41 19 44 22 L 45 30 Q 41 32 37 30 Z" />
          <path d="M 53 32 Q 57 29 60 32 L 60 39 Q 57 41 53 39 Z" />
          <path d="M 76 65 Q 81 63 83 67 L 80 72 Q 77 72 74 69 Z" />
        </g>
        <path d="M 8 66 Q 12 64 16 66 M 9 69 Q 12 68 16 69 M 22 51 Q 26 49 30 51 M 22 54 Q 26 52 30 54 M 37 40 Q 41 38 45 40 M 37 43 Q 41 41 45 43 M 52 49 Q 56 47 61 49 M 52 52 Q 56 50 61 52 M 72 76 Q 76 77 78 80" className="tk-hand-crease" />
        <path d="M 17 78 Q 22 82 28 79 M 30 74 Q 36 78 42 75 M 45 75 Q 51 78 57 75 M 63 72 Q 60 79 63 84 M 17 87 Q 22 99 29 104 M 57 97 Q 51 106 40 109 M 68 96 Q 64 103 63 110" className="tk-hand-detail" />
      </g>
      <path d={HAND_OUTLINE} className="tk-hand-outline" />
    </g>
  );
}

const KEYBOARD_VISIBILITY_KEY = "tg_show_typing_keyboard";
/** A display preference on this browser; the keyboard is visible by default. */
export const readShowKeyboard = (): boolean => { try { return localStorage.getItem(KEYBOARD_VISIBILITY_KEY) !== "0"; } catch { return true; } };
export const saveShowKeyboard = (show: boolean): void => { try { localStorage.setItem(KEYBOARD_VISIBILITY_KEY, show ? "1" : "0"); } catch { /* unavailable */ } };

export function TypingKeyboard({ next, lang = "en" }: { next: string | null; lang?: TypingLanguage }) {
  const keys = LAYOUTS[lang];
  const hit = keyFor(next, lang);
  const lit = new Set<string>();
  if (hit) {
    lit.add(hit.key);
    if (hit.shift) lit.add(keys.find((k) => k.id === hit.key)!.finger.startsWith("l") ? "shift-r" : "shift-l");
  }
  const fingers = fingersFor(next, lang);
  const gap = 10;
  const totalW = HAND_W + gap + KEYBOARD_W + gap + HAND_W;
  return (
    <div className="typing-keyboard" aria-hidden="true" data-testid="typing-keyboard" data-next={next ?? ""}>
      <svg viewBox={`0 0 ${totalW} ${HAND_H}`} className="tk-svg">
        <Hand side="l" active={fingers.filter((f) => f.startsWith("l"))} />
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
          <Hand side="r" active={fingers.filter((f) => f.startsWith("r") || f === "th")} />
        </g>
      </svg>
    </div>
  );
}
