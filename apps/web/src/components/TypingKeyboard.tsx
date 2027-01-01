import { letterClass } from './letterCase';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { readKeyboardHands, readKeyboardHighlight, readKeyboardSize } from './keyboardSize';
import type { TypingLanguage } from '@typeguru/contracts';
import {
    digitKeyMarks,
    drawn,
    fingersFor,
    firstGeometry,
    isMark,
    KEY,
    keyFor,
    keyOn,
    readKeyboardLayout,
    resolveLayout,
    sizeOf,
    SPACE_RIGHT,
    STANDARD_LAYOUT,
    thumbFor,
    type Finger,
    type KeyboardGeometry,
    type KeyDef,
    type KeyZones,
    thirdLevelKey,
} from './keyboardGeometry';
import { Hand, HAND_H, HAND_W } from './drawnHands';
import { setKeyboardHeat, type KeyHeat } from './keyboardHeat';
import { keyTone } from './keyTone';
import { FINGER_COLORS, idle, KeyOutline } from './keyboardParts';

export * from './keyboardGeometry';
export { HandSample } from './drawnHands';
export { KeyMap, PairKeyboard } from './keyboardMaps';

/**
 * Compact QWERTY hint for touch typing: the key to press next lights up and so does the finger that should press it.
 * It only reads the next character; it never takes input and has no effect on the games.
 * The finger zones follow the standard touch-typing scheme used by vkeyboardhand (MIT,
 * https://github.com/ayuday/vkeyboardhand); the keyboard and hands are drawn here as plain SVG so nothing else is shipped.
 * Colours mirror across the hands: the same finger has the same colour on both, the two index fingers differ slightly
 * so the middle columns do not merge, and no two different fingers share a colour.
 */

/** the widest drawing (ANSI) fills 880 px; the narrower shapes keep the same key size */
const ANSI_WIDTH = HAND_W * 2 + 20 + sizeOf(drawn('en', STANDARD_LAYOUT, firstGeometry('en'))).w;
const MAX_WIDTH_PX = 880;

/** a letter to point at for a moment (a click on its chip): it replaces the lesson's next key; `at` restarts the animation */
export interface KeyPeek {
    letter: string;
    at: number;
}

/** the next key and its finger on a keyboard coloured by progress: blue, which the scale from red to green does not have */
const HEAT_NEXT = '#5aa9ff';
/** a key by its letter's progress, softly; a key that is not open keeps the plain grey */
const heatStyle = (percent: number | null | undefined) => {
    if (percent === undefined) return undefined;
    if (percent === null) return { stroke: 'var(--muted)', strokeDasharray: '3 2' };
    const tone = keyTone(percent);
    return { fill: `color-mix(in srgb, ${tone} 42%, transparent)`, stroke: `color-mix(in srgb, ${tone} 75%, transparent)` };
};

/** the pictures of the switch: growing bars for the progress, a hand with its fingers in their colours for the zones */
const HEAT_BARS = [[-8.4, 6, 0], [-2.3, 11, 60], [3.8, 16, 100]] as const;
const HEAT_FINGERS = [[-7, -5, 'lp'], [-3.9, -8, 'lr'], [-0.8, -9, 'lm'], [2.3, -7, 'li']] as const;
/** The switch over the right hand; its picture is the colouring in use: the colours of the fingers or the person's progress. The settings have the same choice for the keyboard. */
function HeatSwitch({ on, x, y }: { on: boolean; x: number; y: number }) {
    const { t } = useTranslation();
    return (
        <g
            transform={`translate(${x} ${y}) scale(0.8)`}
            className={`tk-heat-switch${on ? ' on' : ''}`}
            // it takes no focus from the typing field
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setKeyboardHeat(!on)}
            data-testid="keyboard-heat"
        >
            <title>{t(on ? 'game.heatOff' : 'game.heatOn')}</title>
            <rect x={-24} y={-17} width={48} height={34} className="tk-heat-area" />
            <rect x={-16} y={-13} width={32} height={26} rx={7} className="tk-heat-face" />
            {on
                ? HEAT_BARS.map(([x, h, percent]) => <rect key={x} x={x} y={8 - h} width={4.6} height={h} rx={1.4} fill={keyTone(percent)} />)
                : (
                    <>
                        <path d="M -7 0 H 4.6 L 8 -1.5 Q 10 -1.5 9.4 0.6 L 5.4 6.2 Q 4 8.5 1 8.5 H -3 Q -7 8.5 -7 4.5 Z" className="tk-heat-palm" />
                        {HEAT_FINGERS.map(([x, top, finger]) => <rect key={finger} x={x} y={top} width={2.6} height={3 - top} rx={1.3} fill={FINGER_COLORS[finger]} />)}
                    </>
                )}
        </g>
    );
}

export function TypingKeyboard({
    position,
    next,
    text = '',
    prev = null,
    lang = 'en',
    geometry = 'ansi',
    layout,
    hands = readKeyboardHands(),
    highlight = readKeyboardHighlight(),
    peek = null,
    zones,
    angle,
    size: fixedSize,
    heat = null,
    heatSwitch = false,
}: {
    position?: number;
    next: string | null;
    /** the whole text: when it has marks of the digit keys and no digits, those keys show the marks */
    text?: string;
    prev?: string | null;
    lang?: TypingLanguage;
    geometry?: KeyboardGeometry;
    layout?: string;
    hands?: boolean;
    /** off: the next key and finger are not lit (a letter the person clicks to look up still is) */
    highlight?: boolean;
    peek?: KeyPeek | null;
    /** the finger zones to draw (the person's choice when absent); the blog's figures always use the standard ones */
    zones?: KeyZones;
    /** the angle mod (the person's choice for the layout when absent) */
    angle?: boolean;
    /** the drawing's size in percent (the person's choice when absent) */
    size?: number;
    /** the keys by the person's progress (keyboardHeat.ts) in place of the finger zones */
    heat?: KeyHeat | null;
    /** the switch between the two over the right hand */
    heatSwitch?: boolean;
}) {
    const { id: layoutId, layout: physical } = resolveLayout(lang, layout ?? readKeyboardLayout(lang));
    const actualGeometry = physical.geometries.includes(geometry) ? geometry : physical.geometries[0];
    const flat = actualGeometry === 'matrix';
    const keys = drawn(lang, layoutId, actualGeometry, zones, angle);
    const { w: KEYBOARD_W, h: KEYBOARD_H } = sizeOf(keys);
    const shown = peek ? peek.letter : highlight ? next : null;
    const hit = keyFor(shown, lang, layoutId);
    const lit = new Set<string>();
    if (hit)
        for (const stroke of hit.prefix ? [hit.prefix, hit] : [hit]) {
            lit.add(stroke.key);
            if (stroke.shift) lit.add(keyOn(keys, stroke.key)?.finger?.startsWith('l') ? 'shift-r' : 'shift-l');
            if (stroke.altGraph) lit.add(thirdLevelKey(lang, layoutId, keyOn(keys, stroke.key)?.finger));
        }
    const digitMarks = useMemo(() => digitKeyMarks(text, lang, layoutId), [text, lang, layoutId]);
    // the lit key shows the very mark to type (Shift and AltGr included), whatever else is on it
    const labelOf = (k: KeyDef) => (shown && (isMark(shown) || /^\d$/.test(shown)) && k.id === (hit?.prefix ?? hit)?.key ? shown : (digitMarks?.get(k.id) ?? k.label));
    const fingers = peek || !highlight ? [] : fingersFor(next, lang, layoutId, actualGeometry, zones, angle);
    const thumb = thumbFor(prev, lang, layoutId);
    // AltGr is under the right thumb whatever the space bar takes; the space bar takes the thumb chosen above
    const strokes = hit ? [hit, ...(hit.prefix ? [hit.prefix] : [])] : [];
    const altGr = strokes.some((s) => s.altGraph);
    const space = strokes.some((s) => s.key === ' ');
    // the ergonomic view has a space key under each thumb: both light, as one key
    if (lit.has(' ') && flat) lit.add(SPACE_RIGHT);
    const [savedSize] = useState(readKeyboardSize);
    const size = fixedSize ?? savedSize;
    const gap = 10;
    const handW = hands ? HAND_W + gap : 0;
    const totalW = handW + KEYBOARD_W + handW;
    return (
        <div
            className="typing-keyboard"
            aria-hidden="true"
            data-testid="typing-keyboard"
            data-geometry={actualGeometry}
            data-layout={layoutId}
            data-next={next ?? ''}
            data-peek={peek?.letter ?? ''}
            data-heat={heat ? '' : undefined}
            style={{ maxWidth: `${Math.round((totalW / ANSI_WIDTH) * MAX_WIDTH_PX * (size / 100))}px` }}
        >
            <svg viewBox={`0 0 ${totalW} ${KEYBOARD_H}`} className="tk-svg">
                {hands && (
                    <g transform={`translate(0 ${KEYBOARD_H - HAND_H})`}>
                        <Hand side="l" position={position} color={heat ? HEAT_NEXT : undefined} active={fingers.filter((f) => f.startsWith('l') || (f === 'th' && thumb === 'l' && (space || !altGr)))} />
                    </g>
                )}
                <g transform={`translate(${handW} 0)`}>
                    {keys.map((k) => {
                        const on = lit.has(k.id);
                        const color = k.finger ? (heat && on ? HEAT_NEXT : FINGER_COLORS[k.finger]) : null;
                        // a peeked key takes its colour from the animation: a soft silver-white, which no finger zone has
                        const style =
                            !color || (on && peek)
                                ? undefined
                                : on
                                  ? { fill: color, filter: `drop-shadow(0 0 6px ${color})` }
                                  : heat
                                    ? heatStyle(heat.get(k.id))
                                    : { fill: `${color}26`, stroke: `${color}66` };
                        const textClass = `tk-text${on ? (peek ? ' tk-peek-text' : ' on') : idle(k) ? ' tk-idle' : heat?.has(k.id) ? ' tk-open' : ''}${k.label.length > 1 ? ' tk-mod' : letterClass(k.label)}`;
                        return (
                            <g key={on && peek ? `${k.id}@${peek.at}` : k.id}>
                                <KeyOutline
                                    k={k}
                                    className={on ? (peek ? 'tk-key on tk-peek' : 'tk-key on') : idle(k) ? 'tk-key tk-idle' : 'tk-key'}
                                    style={style}
                                />
                                {hit?.prefix && (k.id === hit.prefix.key || k.id === hit.key) && (
                                    <text x={k.x + 3} y={k.y + 9} className="tk-text on" style={{ fontSize: 8 }}>
                                        {k.id === hit.prefix.key ? '1' : '2'}
                                    </text>
                                )}
                                {k.label && (
                                    <text x={k.x + k.w / 2} y={k.y + KEY / 2 + 4} textAnchor="middle" className={textClass}>
                                        {labelOf(k)}
                                    </text>
                                )}
                                {k.alt && (
                                    <text
                                        x={k.x + k.w - 3}
                                        y={k.y + 9}
                                        textAnchor="end"
                                        className={`tk-text${on ? (peek ? ' tk-peek-text' : ' on') : ''}${letterClass(k.alt)}`}
                                        style={{ fontSize: 8 }}
                                    >
                                        {k.alt}
                                    </text>
                                )}
                            </g>
                        );
                    })}
                    {/* home-row bumps on F and J */}
                    {physical.home.map((id) => {
                        const k = keyOn(keys, id);
                        return !k ? null : <rect key={id} x={k.x + KEY / 2 - 4} y={k.y + KEY - 6} width={8} height={2} rx={1} className="tk-bump" />;
                    })}
                </g>
                {hands && (
                    <g transform={`translate(${handW + KEYBOARD_W + gap} ${KEYBOARD_H - HAND_H})`}>
                        <Hand side="r" position={position} color={heat ? HEAT_NEXT : undefined} active={fingers.filter((f) => f.startsWith('r') || (f === 'th' && (altGr || thumb === 'r')))} />
                    </g>
                )}
                {/* the split keyboard is lower, with no room over the hand: there it stands in the free corner beside the right space key */}
                {hands && heatSwitch && (flat
                    ? <HeatSwitch on={heat !== null} x={handW + KEYBOARD_W - 24} y={KEYBOARD_H - KEY / 2} />
                    : <HeatSwitch on={heat !== null} x={handW + KEYBOARD_W + gap + HAND_W / 2} y={KEYBOARD_H - HAND_H - 18} />)}
            </svg>
        </div>
    );
}

/** the colour of a finger zone, for a legend beside a drawing */
export const fingerColor = (finger: Finger): string => FINGER_COLORS[finger];
