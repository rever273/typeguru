import type { Dispatch, RefObject, SetStateAction } from 'react';
import { BLOCK_TYPES } from '@typeguru/core';
import type { WorldEngine } from '../engine';
import { nextIcon, type IconWish } from '../iconOrder';

/** the pictures of the palette's cards, drawn by the engine one after another while the page is open: those wanted now first */
export function startIconPictures({ engine, wish, inView, setIcons }: {
    engine: WorldEngine;
    wish: RefObject<IconWish>;
    inView: RefObject<Set<string>>;
    setIcons: Dispatch<SetStateAction<Record<string, string>>>;
}): { wake: () => void; stop: () => void } {
    let closed = false;
    // Render one picture per task to keep GPU readbacks from blocking a whole batch.
    let iconTimer: ReturnType<typeof setTimeout> | null = null;
    const remaining = new Set(BLOCK_TYPES.map((b) => b.id));
    let made: Record<string, string> = {};
    let madeCount = 0;
    const next = () => {
        iconTimer = null;
        if (closed) return;
        if (document.visibilityState === 'hidden') return;
        // the world first: while the loaded area is still being drawn (the first opening) the pictures wait, a readback each
        if (engine.rebuilding) {
            iconTimer = setTimeout(next, 120);
            return;
        }
        const wanted = () => nextIcon(wish.current, inView.current, remaining);
        const id = wanted();
        if (!id) {
            if (madeCount) {
                const batch = made;
                made = {};
                madeCount = 0;
                setIcons((m) => ({ ...m, ...batch }));
            }
            return;
        }
        remaining.delete(id);
        made[id] = engine.icon(id);
        madeCount++;
        const more = wanted();
        // four at a time, and at once when the screen has all of its own
        if (madeCount === 4 || !more || (inView.current.has(id) && !inView.current.has(more))) {
            const batch = made;
            made = {};
            madeCount = 0;
            setIcons((m) => ({ ...m, ...batch }));
        }
        if (more) iconTimer = setTimeout(next, 0);
    };
    const wake = () => { if (!closed && !iconTimer) iconTimer = setTimeout(next, 0); };
    document.addEventListener('visibilitychange', wake);
    iconTimer = setTimeout(next, 50);
    return {
        wake,
        stop: () => {
            closed = true;
            document.removeEventListener('visibilitychange', wake);
            if (iconTimer) clearTimeout(iconTimer);
        },
    };
}
