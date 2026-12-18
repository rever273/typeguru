import { useId, useState, type CSSProperties } from "react";
import { readKeyboardHands, readKeyboardSize } from "./keyboardSize";
import { type TypingLanguage } from "@typeguru/contracts";
import { drawn, fingersFor, firstGeometry, KEY, keyFor, keyOn, readKeyboardLayout, readKeyboardView, resolveLayout, sizeOf, SPACE_RIGHT, STANDARD_LAYOUT, thumbFor, type Finger, type KeyboardGeometry, type KeyDef } from "./keyboardGeometry";

export * from "./keyboardGeometry";
/**
 * Compact QWERTY hint for touch typing: the key to press next lights up and so does the finger that should press it.
 * It only reads the next character; it never takes input and has no effect on the games.
 * The finger zones follow the standard touch-typing scheme used by vkeyboardhand (MIT,
 * https://github.com/ayuday/vkeyboardhand); the keyboard and hands are drawn here as plain SVG so nothing else is shipped.
 * Colours mirror across the hands: the same finger has the same colour on both, the two index fingers differ slightly
 * so the middle columns do not merge, and no two different fingers share a colour.
 */

const COLORS: Record<Finger, string> = {
  lp: "#ff9f43",
  lr: "#f368e0",
  lm: "#a29bfe",
  li: "#1dd1a1",
  ri: "#17c0eb",
  rm: "#a29bfe",
  rr: "#f368e0",
  rp: "#ff9f43",
  th: "#8fa3b8",
};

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
          <stop offset="0%" stopColor="var(--hand-1)" />
          <stop offset="45%" stopColor="var(--hand-2)" />
          <stop offset="100%" stopColor="var(--hand-3)" />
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
      <path d={HAND_OUTLINE} fill="none" stroke="var(--hand-edge)" strokeOpacity={0.55}
        strokeWidth={1.2} strokeLinejoin="round" pointerEvents="none" />
    </g>
  );
}

/** a key's outline: a rounded rectangle, or its own path (the ISO Enter) */
const KeyOutline = ({ k, className, style }: { k: KeyDef; className: string; style?: CSSProperties }) =>
  k.d ? <path d={k.d} className={className} style={style} /> : <rect x={k.x} y={k.y} width={k.w} height={KEY} rx={5} className={className} style={style} />;

/** one right hand on its own, as the keyboard draws it beside the keys: the settings show it next to their preview */
export function HandSample() {
  return (
    <svg viewBox={`0 0 ${HAND_W} ${HAND_H}`} className="tk-svg tk-hand-sample" aria-hidden="true">
      <Hand side="r" active={[]} />
    </svg>
  );
}

/** a key the lessons never ask for (Tab, Caps Lock, Enter, Ctrl...): drawn faint, only for the shape; AltGr counts where it types letters */
const idle = (k: KeyDef): boolean => !k.finger && k.label !== "AltGr";

/** the widest drawing (ANSI) fills 880 px; the narrower shapes keep the same key size */
const ANSI_WIDTH = HAND_W * 2 + 20 + sizeOf(drawn("en", STANDARD_LAYOUT, firstGeometry("en"))).w;
const MAX_WIDTH_PX = 880;

/** a letter to point at for a moment (a click on its chip): it replaces the lesson's next key; `at` restarts the animation */
export interface KeyPeek { letter: string; at: number }

export function TypingKeyboard({ next, prev = null, lang = "en", geometry = "ansi", layout, hands = readKeyboardHands(), peek = null }: { next: string | null; prev?: string | null; lang?: TypingLanguage; geometry?: KeyboardGeometry; layout?: string; hands?: boolean; peek?: KeyPeek | null }) {
  const { id: layoutId, layout: physical } = resolveLayout(lang, layout ?? readKeyboardLayout(lang));
  const actualGeometry = physical.geometries.includes(geometry) ? geometry : physical.geometries[0];
  const flat = actualGeometry === "matrix";
  const keys = drawn(lang, layoutId, actualGeometry);
  const { w: KEYBOARD_W, h: KEYBOARD_H } = sizeOf(keys);
  const shown = peek ? peek.letter : next;
  const hit = keyFor(shown, lang, layoutId);
  const lit = new Set<string>();
  if (hit) for (const stroke of hit.prefix ? [hit.prefix, hit] : [hit]) {
    lit.add(stroke.key);
    if (stroke.shift) lit.add(keyOn(keys, stroke.key)?.finger?.startsWith("l") ? "shift-r" : "shift-l");
    if (stroke.altGraph) lit.add("alt-r");
  }
  const fingers = peek ? [] : fingersFor(next, lang, layoutId, actualGeometry);
  const thumb = thumbFor(prev, lang, layoutId);
  // the ergonomic view has a space key under each thumb: both light, as one key
  if (lit.has(" ") && flat) lit.add(SPACE_RIGHT);
  const [size] = useState(readKeyboardSize);
  const gap = 10;
  const handW = hands ? HAND_W + gap : 0;
  const totalW = handW + KEYBOARD_W + handW;
  return (
    <div className="typing-keyboard" aria-hidden="true" data-testid="typing-keyboard" data-geometry={actualGeometry} data-layout={layoutId} data-next={next ?? ""} data-peek={peek?.letter ?? ""} style={{ maxWidth: `${Math.round((totalW / ANSI_WIDTH) * MAX_WIDTH_PX * (size / 100))}px` }}>
      <svg viewBox={`0 0 ${totalW} ${KEYBOARD_H}`} className="tk-svg">
        {hands && <g transform={`translate(0 ${KEYBOARD_H - HAND_H})`}>
          <Hand side="l" active={fingers.filter((f) => f.startsWith("l") || (f === "th" && thumb === "l"))} />
        </g>}
        <g transform={`translate(${handW} 0)`}>
          {keys.map((k) => {
            const on = lit.has(k.id);
            const color = k.finger ? COLORS[k.finger] : null;
            // a peeked key takes its colour from the animation: a soft silver-white, which no finger zone has
            const style = !color || (on && peek) ? undefined : on ? { fill: color, filter: `drop-shadow(0 0 6px ${color})` } : { fill: `${color}26`, stroke: `${color}66` };
            const textClass = `tk-text${on ? (peek ? " tk-peek-text" : " on") : idle(k) ? " tk-idle" : ""}${k.label.length > 1 ? " tk-mod" : ""}`;
            return (
              <g key={on && peek ? `${k.id}@${peek.at}` : k.id}>
                <KeyOutline k={k} className={on ? (peek ? "tk-key on tk-peek" : "tk-key on") : idle(k) ? "tk-key tk-idle" : "tk-key"} style={style} />
                {hit?.prefix && (k.id === hit.prefix.key || k.id === hit.key) && <text x={k.x + 3} y={k.y + 9} className="tk-text on" style={{ fontSize: 8 }}>{k.id === hit.prefix.key ? "1" : "2"}</text>}
                {k.label && <text x={k.x + k.w / 2} y={k.y + KEY / 2 + 4} textAnchor="middle" className={textClass}>{k.label}</text>}
                {k.alt && <text x={k.x + k.w - 3} y={k.y + 9} textAnchor="end" className={`tk-text${on ? (peek ? " tk-peek-text" : " on") : ""}`} style={{ fontSize: 8 }}>{k.alt}</text>}
              </g>
            );
          })}
          {/* home-row bumps on F and J */}
          {physical.home.map((id) => {
            const k = keyOn(keys, id);
            return !k ? null : <rect key={id} x={k.x + KEY / 2 - 4} y={k.y + KEY - 6} width={8} height={2} rx={1} className="tk-bump" />;
          })}
        </g>
        {hands && <g transform={`translate(${handW + KEYBOARD_W + gap} ${KEYBOARD_H - HAND_H})`}>
          <Hand side="r" active={fingers.filter((f) => f.startsWith("r") || (f === "th" && thumb === "r"))} />
        </g>}
      </svg>
    </div>
  );
}

/**
 * The two keys of a letter pair on the keyboard the person chose for practice (the standard one if they practise without it): just the
 * keys, no hands, with the first and the second letter lit and numbered. Used as a hover hint in the statistics.
 */
export function PairKeyboard({ pair, lang = "en" }: { pair: string; lang?: TypingLanguage }) {
  const chosen = readKeyboardView(lang);
  const geometry = chosen === "none" ? firstGeometry(lang, readKeyboardLayout(lang)) : chosen;
  const keys = drawn(lang, readKeyboardLayout(lang), geometry);
  const { w, h } = sizeOf(keys);
  const lit = new Map<string, number>();
  [...pair].slice(0, 2).forEach((ch, i) => {
    const hit = keyFor(ch, lang);
    if (!hit) return;
    for (const stroke of hit.prefix ? [hit.prefix, hit] : [hit]) {
      if (!lit.has(stroke.key)) lit.set(stroke.key, i + 1);
      if (stroke.shift) {
        const shift = keyOn(keys, stroke.key)?.finger?.startsWith("l") ? "shift-r" : "shift-l";
        if (!lit.has(shift)) lit.set(shift, i + 1);
      }
      if (stroke.altGraph && !lit.has("alt-r")) lit.set("alt-r", i + 1);
    }
  });
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="tk-svg tk-pair" role="img" aria-label={pair} data-testid="pair-keyboard">
      {keys.map((k) => {
        const order = lit.get(k.id);
        const color = k.finger ? COLORS[k.finger] : "#8aa0c8";
        const style = order ? { fill: color, filter: `drop-shadow(0 0 5px ${color})` } : { fill: `${color}1f`, stroke: `${color}55` };
        return (
          <g key={k.id}>
            <KeyOutline k={k} className={order ? "tk-key on" : idle(k) ? "tk-key tk-idle" : "tk-key"} style={style} />
            {k.label && <text x={k.x + k.w / 2} y={k.y + KEY / 2 + 4} textAnchor="middle" className={`tk-text${order ? " on" : idle(k) ? " tk-idle" : ""}${k.label.length > 1 ? " tk-mod" : ""}`}>{k.label}</text>}
            {order && <text x={k.x + 3} y={k.y + 9} className="tk-text on" style={{ fontSize: 8 }}>{order}</text>}
          </g>
        );
      })}
    </svg>
  );
}
