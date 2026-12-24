import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { nextHandSkin, useHandSkin, type HandSkin } from './handSkin';
import { pressVoxel, VoxelHand } from './handSkins';
import { readKeyboardHands, readKeyboardHighlight, readKeyboardSize } from './keyboardSize';
import { type TypingLanguage } from '@typeguru/contracts';
import {
    defaultAngleMod,
    digitKeyMarks,
    drawn,
    fingersFor,
    firstGeometry,
    isMark,
    KEY,
    keyFor,
    keyOn,
    readKeyboardLayout,
    readKeyboardView,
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

export * from './keyboardGeometry';
/**
 * Compact QWERTY hint for touch typing: the key to press next lights up and so does the finger that should press it.
 * It only reads the next character; it never takes input and has no effect on the games.
 * The finger zones follow the standard touch-typing scheme used by vkeyboardhand (MIT,
 * https://github.com/ayuday/vkeyboardhand); the keyboard and hands are drawn here as plain SVG so nothing else is shipped.
 * Colours mirror across the hands: the same finger has the same colour on both, the two index fingers differ slightly
 * so the middle columns do not merge, and no two different fingers share a colour.
 */

const COLORS: Record<Finger, string> = {
    lp: '#ff9f43',
    lr: '#f368e0',
    lm: '#a29bfe',
    li: '#1dd1a1',
    ri: '#17c0eb',
    rm: '#a29bfe',
    rr: '#f368e0',
    rp: '#ff9f43',
    th: '#8fa3b8',
};

const HAND_W = 115;
/** the hand drawing is 121 units tall; it rests at the bottom, level with the space bar */
const HAND_H = 121;

// Dorsal (top-down) view, as the typist sees their own hands.
// The left-hand geometry is mirrored for the right hand, keeping both thumbs inward.
// Keep the webs fixed as each fingertip curls towards the palm.
const DIGITS = [
    'C 11 71 7 59 6 50 C 5 41 16 39 19 47 C 21 53 22 61 25 70',
    'C 27 61 24 39 24 28 C 24 17 37 16 39 26 C 41 36 41 52 43 63',
    'C 47 50 46 26 48 17 C 50 7 63 8 63 19 C 64 31 62 50 63 62',
    'C 67 50 69 34 72 26 C 75 16 88 19 87 30 C 86 41 81 59 81 73',
    'C 91 73 96 62 103 61 C 110 60 115 67 110 74 C 105 81 98 87 92 96',
];
const PALM = [
    'M 34 117 C 28 117 29 112 23 105 C 16 97 14 88 12 77',
    'Q 28 76 27 67',
    'Q 45 70 46 62',
    'Q 64 69 66 62',
    'C 80 80 83 82 87 77',
    'C 85 105 78 108 74 114 Q 73 117 68 117 Z',
];
function outline(pressed: number) {
    return (
        DIGITS.map((digit, i) => {
            if (i === pressed) {
                const points = digit.split(' ');
                // Move the tip most, easing to zero at the base of the finger.
                for (const [j, weight] of [0, 0.55, 1, 1, 1, 1, 0.55, 0.25, 0].entries()) {
                    const x = 1 + Math.floor(j / 3) * 7 + (j % 3) * 2;
                    points[x] = String(Number(points[x]) + weight * NAILS[i]!.dx);
                    points[x + 1] = String(Number(points[x + 1]) + weight * NAILS[i]!.dy);
                }
                digit = points.join(' ');
            }
            return PALM[i] + ' ' + digit;
        }).join(' ') +
        ' ' +
        PALM[5]
    );
}

// Each zone follows its finger down to the rounded base, without colouring neighbours.
const FINGER_SHAPES = [
    'M 2 38 H 23 L 28 78 Q 19 84 11 77 L 5 65 Z',
    'M 22 15 H 44 L 45 76 Q 37 83 28 77 Z',
    'M 44 6 H 65 V 76 Q 56 83 45 76 Z',
    'M 65 15 H 90 L 81 76 Q 74 83 65 76 Z',
];
const THUMB_SHAPE = 'M 84 54 H 119 V 112 H 60 V 78 H 84 Z';
const FINGER_FADE: ReadonlyArray<readonly [number, number, number, number]> = [
    [0, 54, 0, 76],
    [0, 35, 0, 78],
    [0, 25, 0, 78],
    [0, 35, 0, 77],
];

// Small, softly rounded nail plates indicate the back of the hand, not its palm.
const NAILS = [
    { x: 9, y: 45, w: 7, h: 8, angle: -14, dx: 0.35, dy: 1 },
    { x: 28, y: 22, w: 8, h: 10, angle: -6, dx: 0.15, dy: 1.35 },
    { x: 51, y: 13, w: 9, h: 11, angle: 2, dx: 0, dy: 1.5 },
    { x: 75, y: 23, w: 9, h: 10, angle: 10, dx: -0.15, dy: 1.35 },
    { x: 99, y: 64, w: 9, h: 11, angle: 44, dx: -0.85, dy: 0.85 },
];
const HAND_OUTLINE = outline(-1);
const pressedOutlines = DIGITS.map((_, i) => outline(i));

interface HandProps {
    position?: number;
    side: 'l' | 'r';
    active: Finger[];
}
/** each look is a drawing of its own: a click puts in a new one with new ids, so nothing of the old one's colours or motion is left over */
function Hand(props: HandProps) {
    const skin = useHandSkin();
    return <DrawnHand key={skin} skin={skin} {...props} />;
}

function DrawnHand({ side, active, position = 0, skin }: HandProps & { skin: HandSkin }) {
    const mirror = side === 'l' ? undefined : `translate(${HAND_W} 0) scale(-1 1)`;
    const uid = useId();
    const clipId = `${uid}-hand-clip`;
    const skinId = `${uid}-hand-skin`;
    const sheenId = `${uid}-hand-sheen`;
    const fingers: Finger[] = [`${side}p`, `${side}r`, `${side}m`, `${side}i`] as Finger[];
    const zones = fingers.map((finger, index) => ({ finger, path: FINGER_SHAPES[index]!, fade: FINGER_FADE[index]! }));
    zones.push({ finger: 'th', path: THUMB_SHAPE, fade: [109, 68, 79, 100] });
    const highlighted = zones.filter(({ finger }) => active.includes(finger));
    const hand = useRef<SVGGElement>(null);
    const previous = useRef({ position, active });
    const animations = useRef<Animation[]>([]);
    useLayoutEffect(() => {
        const last = previous.current;
        previous.current = { position, active };
        if (position === last.position) return;
        animations.current.forEach((a) => a.cancel());
        animations.current = [];
        if (position !== last.position + 1 || !hand.current || !last.active.length || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const i = zones.findIndex((zone) => last.active.includes(zone.finger));
        if (i < 0) return;
        const timing = { duration: 175, easing: 'ease-in-out' };
        if (skin === 'voxel') {
            animations.current = pressVoxel(hand.current, i, timing);
            return;
        }
        const rest = 'path("' + HAND_OUTLINE + '")';
        const down = 'path("' + pressedOutlines[i] + '")';
        hand.current.querySelectorAll('[data-outline]').forEach((path) => {
            animations.current.push(path.animate({ d: [rest, down, rest] }, timing));
        });
        const { dx, dy } = NAILS[i]!;
        const nail = hand.current.querySelectorAll('[data-nail]')[i]!;
        animations.current.push(
            nail.animate(
                {
                    transform: ['none', 'translate(' + dx + 'px,' + dy + 'px)', 'none'],
                },
                timing,
            ),
        );
    });
    // a click changes the look of the hands; it takes no focus from the typing field
    const click = { onMouseDown: (e: { preventDefault: () => void }) => e.preventDefault(), onClick: nextHandSkin, style: { cursor: 'pointer' } };
    if (skin === 'voxel')
        return (
            <g ref={hand} transform={mirror} data-skin={skin} {...click}>
                <VoxelHand colors={[...fingers, 'th' as Finger].map((finger) => (active.includes(finger) ? COLORS[finger] : undefined))} />
            </g>
        );
    return (
        <g ref={hand} transform={mirror} data-skin={skin} {...click}>
            <defs>
                <clipPath id={clipId}>
                    <path data-outline="" d={HAND_OUTLINE} />
                </clipPath>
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
                {active.includes('th') && (
                    <>
                        <linearGradient id={`${uid}-web`} gradientUnits="userSpaceOnUse" x1="82" y1="78" x2="92" y2="84">
                            <stop stopColor="white" stopOpacity="0" />
                            <stop offset="100%" stopColor="white" />
                        </linearGradient>
                        <mask id={`${uid}-thumb-mask`}>
                            <path d={THUMB_SHAPE} fill={`url(#${uid}-web)`} />
                        </mask>
                    </>
                )}
                {highlighted.map(({ finger, fade: [x1, y1, x2, y2] }) => (
                    <linearGradient key={finger} id={`${uid}-${finger}`} gradientUnits="userSpaceOnUse" x1={x1} y1={y1} x2={x2} y2={y2}>
                        <stop offset="0%" stopColor={COLORS[finger]} stopOpacity={0.68} />
                        <stop offset="40%" stopColor={COLORS[finger]} stopOpacity={0.62} />
                        <stop offset="76%" stopColor={COLORS[finger]} stopOpacity={0.22} />
                        <stop offset="100%" stopColor={COLORS[finger]} stopOpacity={0} />
                    </linearGradient>
                ))}
            </defs>
            <path data-outline="" d={HAND_OUTLINE} fill={`url(#${skinId})`} />
            <g clipPath={`url(#${clipId})`}>
                {highlighted.map(({ finger, path }) => (
                    <path
                        key={finger}
                        d={path}
                        className="tk-finger on"
                        fill={`url(#${uid}-${finger})`}
                        mask={finger === 'th' ? `url(#${uid}-thumb-mask)` : undefined}
                    />
                ))}
                <path data-outline="" d={HAND_OUTLINE} fill={`url(#${sheenId})`} pointerEvents="none" />
                {NAILS.map(({ x, y, w, h, angle }, i) => (
                    <g key={i} data-nail="">
                        <rect
                            x={x}
                            y={y}
                            width={w}
                            height={h}
                            rx={w * 0.35}
                            transform={`rotate(${angle} ${x + w / 2} ${y + h / 2})`}
                            fill="#e2d9c6"
                            fillOpacity={0.54}
                            stroke="#71665e"
                            strokeOpacity={0.38}
                            strokeWidth={0.2}
                            pointerEvents="none"
                        />
                    </g>
                ))}
            </g>
            <path
                data-outline=""
                d={HAND_OUTLINE}
                fill="none"
                stroke="var(--hand-edge)"
                strokeOpacity={0.55}
                strokeWidth={1.2}
                strokeLinejoin="round"
                pointerEvents="none"
            />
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
const idle = (k: KeyDef): boolean => !k.finger && k.label !== 'AltGr';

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
                        const color = k.finger ? COLORS[k.finger] : null;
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

/**
 * The two keys of a letter pair on the keyboard the person chose for practice (the standard one if they practise without it): just the
 * keys, no hands, with the first and the second letter lit and numbered. Used as a hover hint in the statistics.
 */
export function PairKeyboard({ pair, lang = 'en' }: { pair: string; lang?: TypingLanguage }) {
    const chosen = readKeyboardView(lang);
    const geometry = chosen === 'none' ? firstGeometry(lang, readKeyboardLayout(lang)) : chosen;
    const keys = drawn(lang, readKeyboardLayout(lang), geometry);
    const { w, h } = sizeOf(keys);
    const lit = new Map<string, number>();
    [...pair].slice(0, 2).forEach((ch, i) => {
        const hit = keyFor(ch, lang);
        if (!hit) return;
        for (const stroke of hit.prefix ? [hit.prefix, hit] : [hit]) {
            if (!lit.has(stroke.key)) lit.set(stroke.key, i + 1);
            if (stroke.shift) {
                const shift = keyOn(keys, stroke.key)?.finger?.startsWith('l') ? 'shift-r' : 'shift-l';
                if (!lit.has(shift)) lit.set(shift, i + 1);
            }
            if (stroke.altGraph && !lit.has('alt-r')) lit.set('alt-r', i + 1);
        }
    });
    return (
        <svg viewBox={`0 0 ${w} ${h}`} className="tk-svg tk-pair" role="img" aria-label={pair} data-testid="pair-keyboard">
            {keys.map((k) => {
                const order = lit.get(k.id);
                const color = k.finger ? COLORS[k.finger] : '#8aa0c8';
                const style = order ? { fill: color, filter: `drop-shadow(0 0 5px ${color})` } : { fill: `${color}1f`, stroke: `${color}55` };
                return (
                    <g key={k.id}>
                        <KeyOutline k={k} className={order ? 'tk-key on' : idle(k) ? 'tk-key tk-idle' : 'tk-key'} style={style} />
                        {k.label && (
                            <text
                                x={k.x + k.w / 2}
                                y={k.y + KEY / 2 + 4}
                                textAnchor="middle"
                                className={`tk-text${order ? ' on' : idle(k) ? ' tk-idle' : ''}${k.label.length > 1 ? ' tk-mod' : ''}`}
                            >
                                {k.label}
                            </text>
                        )}
                        {order && (
                            <text x={k.x + 3} y={k.y + 9} className="tk-text on" style={{ fontSize: 8 }}>
                                {order}
                            </text>
                        )}
                    </g>
                );
            })}
        </svg>
    );
}

/** the colour of a finger zone, for a legend beside a drawing */
export const fingerColor = (finger: Finger): string => COLORS[finger];

/**
 * A keyboard without hands for the blog's figures: every key in its finger zone's colour (or plain), some keys lit with an optional mark
 * (the order in a traced word), the letters shown or left blank. It only draws; the figure around it gives the text equivalent.
 */
export function KeyMap({
    layout,
    geometry = 'ansi',
    lit,
    zones = true,
    blank = false,
    shifted,
    label,
}: {
    layout: string;
    geometry?: KeyboardGeometry;
    /** the lit keys (by key id) and the small mark in their corner, if any */
    lit: ReadonlyMap<string, string>;
    /** colour every key by its finger zone */
    zones?: boolean;
    /** hide the letters (the bumps on the home keys stay) */
    blank?: boolean;
    /** the Shift layer: the label each key shows instead of its own (a letter key shows its capital) */
    shifted?: ReadonlyMap<string, string>;
    label: string;
}) {
    const { id, layout: physical } = resolveLayout('en', layout);
    const at = physical.geometries.includes(geometry) ? geometry : physical.geometries[0];
    const keys = drawn('en', id, at, 'standard', defaultAngleMod('en', id));
    const { w, h } = sizeOf(keys);
    return (
        <svg viewBox={`-2 -2 ${w + 4} ${h + 4}`} className="tk-svg tk-map" role="img" aria-label={label} data-layout={id}>
            {keys.map((k) => {
                const mark = lit.get(k.id);
                const on = mark !== undefined;
                const color = k.finger ? COLORS[k.finger] : '#8aa0c8';
                const style = on ? { fill: color, filter: `drop-shadow(0 0 5px ${color})` } : zones && k.finger ? { fill: `${color}26`, stroke: `${color}66` } : undefined;
                return (
                    <g key={k.id}>
                        <KeyOutline k={k} className={on ? 'tk-key on' : idle(k) ? 'tk-key tk-idle' : 'tk-key'} style={style} />
                        {k.label && (!blank || idle(k)) && (
                            <text
                                x={k.x + k.w / 2}
                                y={k.y + KEY / 2 + 4}
                                textAnchor="middle"
                                className={`tk-text${on ? ' on' : idle(k) ? ' tk-idle' : ''}${k.label.length > 1 ? ' tk-mod' : ''}`}
                            >
                                {shifted && !idle(k) ? (shifted.get(k.id) ?? k.label.toUpperCase()) : k.label}
                            </text>
                        )}
                        {mark && (
                            <text x={k.x + 3} y={k.y + 9} className="tk-text on" style={{ fontSize: 8 }}>
                                {mark}
                            </text>
                        )}
                    </g>
                );
            })}
            {physical.home.map((home) => {
                const k = keyOn(keys, home);
                return !k ? null : <rect key={home} x={k.x + KEY / 2 - 4} y={k.y + KEY - 6} width={8} height={2} rx={1} className="tk-bump" />;
            })}
        </svg>
    );
}
