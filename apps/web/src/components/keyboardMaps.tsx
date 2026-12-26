/** Keyboards without hands: a letter pair for the statistics, and the figures of the blog. */
import { letterClass } from './letterCase';
import type { TypingLanguage } from '@typeguru/contracts';
import {
    defaultAngleMod,
    drawn,
    firstGeometry,
    KEY,
    keyFor,
    keyOn,
    readKeyboardLayout,
    readKeyboardView,
    resolveLayout,
    sizeOf,
    type KeyboardGeometry,
    thirdLevelKey,
} from './keyboardGeometry';
import { FINGER_COLORS, idle, KeyOutline } from './keyboardParts';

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
            const third = thirdLevelKey(lang, readKeyboardLayout(lang), keyOn(keys, stroke.key)?.finger);
            if (stroke.altGraph && !lit.has(third)) lit.set(third, i + 1);
        }
    });
    return (
        <svg viewBox={`0 0 ${w} ${h}`} className="tk-svg tk-pair" role="img" aria-label={pair} data-testid="pair-keyboard">
            {keys.map((k) => {
                const order = lit.get(k.id);
                const color = k.finger ? FINGER_COLORS[k.finger] : '#8aa0c8';
                const style = order ? { fill: color, filter: `drop-shadow(0 0 5px ${color})` } : { fill: `${color}1f`, stroke: `${color}55` };
                return (
                    <g key={k.id}>
                        <KeyOutline k={k} className={order ? 'tk-key on' : idle(k) ? 'tk-key tk-idle' : 'tk-key'} style={style} />
                        {k.label && (
                            <text
                                x={k.x + k.w / 2}
                                y={k.y + KEY / 2 + 4}
                                textAnchor="middle"
                                className={`tk-text${order ? ' on' : idle(k) ? ' tk-idle' : ''}${k.label.length > 1 ? ' tk-mod' : letterClass(k.label)}`}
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

/**
 * A keyboard without hands for the blog's figures: every key in its finger zone's colour (or plain), some keys lit with an optional mark
 * (the order in a traced word), the letters shown or left blank. It only draws; the figure around it gives the text equivalent.
 */
export function KeyMap({
    layout,
    lang = 'en',
    geometry = 'ansi',
    lit,
    zones = true,
    blank = false,
    shifted,
    label,
}: {
    layout: string;
    lang?: TypingLanguage;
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
    const { id, layout: physical } = resolveLayout(lang, layout);
    const at = physical.geometries.includes(geometry) ? geometry : physical.geometries[0];
    const keys = drawn(lang, id, at, 'standard', defaultAngleMod(lang, id));
    const { w, h } = sizeOf(keys);
    return (
        <svg viewBox={`-2 -2 ${w + 4} ${h + 4}`} className="tk-svg tk-map" role="img" aria-label={label} data-layout={id}>
            {keys.map((k) => {
                const mark = lit.get(k.id);
                const on = mark !== undefined;
                const color = k.finger ? FINGER_COLORS[k.finger] : '#8aa0c8';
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
