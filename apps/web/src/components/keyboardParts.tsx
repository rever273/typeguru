/** What every drawing of a keyboard shares: the colours of the fingers and the outline of a key. */
import type { CSSProperties } from 'react';
import { KEY, type Finger, type KeyDef } from './keyboardGeometry';

export const FINGER_COLORS: Record<Finger, string> = {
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

/** a key's outline: a rounded rectangle, or its own path (the ISO Enter) */
export const KeyOutline = ({ k, className, style }: { k: KeyDef; className: string; style?: CSSProperties }) =>
    k.d ? <path d={k.d} className={className} style={style} /> : <rect x={k.x} y={k.y} width={k.w} height={KEY} rx={5} className={className} style={style} />;

/** a key the lessons never ask for (Tab, Caps Lock, Enter, Ctrl...): drawn faint, only for the shape; AltGr counts where it types letters */
export const idle = (k: KeyDef): boolean => !k.finger && k.label !== 'AltGr';
