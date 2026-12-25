import { useMemo, useState } from 'react';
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
} from './keyboardGeometry';
import { Hand, HAND_H, HAND_W } from './drawnHands';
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
            if (stroke.altGraph) lit.add('alt-r');
        }
    const digitMarks = useMemo(() => digitKeyMarks(text, lang, layoutId), [text, lang, layoutId]);
    // the lit key shows the very mark to type (Shift and AltGr included), whatever else is on it
    const labelOf = (k: KeyDef) => (shown && isMark(shown) && k.id === hit?.key ? shown : (digitMarks?.get(k.id) ?? k.label));
    const fingers = peek || !highlight ? [] : fingersFor(next, lang, layoutId, actualGeometry, zones, angle);
    const thumb = thumbFor(prev, lang, layoutId);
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
            style={{ maxWidth: `${Math.round((totalW / ANSI_WIDTH) * MAX_WIDTH_PX * (size / 100))}px` }}
        >
            <svg viewBox={`0 0 ${totalW} ${KEYBOARD_H}`} className="tk-svg">
                {hands && (
                    <g transform={`translate(0 ${KEYBOARD_H - HAND_H})`}>
                        <Hand side="l" position={position} active={fingers.filter((f) => f.startsWith('l') || (f === 'th' && thumb === 'l'))} />
                    </g>
                )}
                <g transform={`translate(${handW} 0)`}>
                    {keys.map((k) => {
                        const on = lit.has(k.id);
                        const color = k.finger ? FINGER_COLORS[k.finger] : null;
                        // a peeked key takes its colour from the animation: a soft silver-white, which no finger zone has
                        const style =
                            !color || (on && peek)
                                ? undefined
                                : on
                                  ? { fill: color, filter: `drop-shadow(0 0 6px ${color})` }
                                  : { fill: `${color}26`, stroke: `${color}66` };
                        const textClass = `tk-text${on ? (peek ? ' tk-peek-text' : ' on') : idle(k) ? ' tk-idle' : ''}${k.label.length > 1 ? ' tk-mod' : ''}`;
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
                                        className={`tk-text${on ? (peek ? ' tk-peek-text' : ' on') : ''}`}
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
                        <Hand side="r" position={position} active={fingers.filter((f) => f.startsWith('r') || (f === 'th' && thumb === 'r'))} />
                    </g>
                )}
            </svg>
        </div>
    );
}

/** the colour of a finger zone, for a legend beside a drawing */
export const fingerColor = (finger: Finger): string => FINGER_COLORS[finger];
