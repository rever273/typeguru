import { useEffect, useRef, type RefObject } from 'react';

/**
 * D218: a one-row list scrolled sideways: a finger scrolls it by itself, a mouse pulls it or turns the wheel over it. A pull of a few pixels
 * is a scroll, so the button under the pointer is not pressed when it ends.
 */
export function useDragScroll<T extends HTMLElement>(): RefObject<T | null> {
    const ref = useRef<T | null>(null);
    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        let from: { x: number; left: number } | null = null;
        let pulled = false;
        const move = (e: PointerEvent) => {
            if (!from) return;
            if (Math.abs(e.clientX - from.x) > 5) pulled = true;
            if (pulled) el.scrollLeft = from.left - (e.clientX - from.x);
        };
        const up = () => {
            from = null;
            // the click that ends a pull comes right after it; released outside the row there is none, and the next press is a real one
            if (pulled) setTimeout(() => (pulled = false), 0);
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', up);
        };
        const down = (e: PointerEvent) => {
            pulled = false;
            // the scrollbar itself (below the row's content) moves in its own way
            if (e.pointerType !== 'mouse' || e.button !== 0 || e.offsetY > el.clientHeight && e.target === el) return;
            from = { x: e.clientX, left: el.scrollLeft };
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up);
            window.addEventListener('pointercancel', up);
        };
        const click = (e: MouseEvent) => {
            if (!pulled) return;
            pulled = false;
            e.preventDefault();
            e.stopPropagation();
        };
        const noDrag = (e: Event) => e.preventDefault();
        // the row or the list it stands in, never both; at its end the wheel goes on to the list
        const wheel = (e: WheelEvent) => {
            if (e.ctrlKey || el.scrollWidth <= el.clientWidth || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
            const before = el.scrollLeft;
            el.scrollLeft += e.deltaY;
            if (el.scrollLeft !== before) e.preventDefault();
        };
        el.addEventListener('pointerdown', down);
        el.addEventListener('click', click, true);
        el.addEventListener('dragstart', noDrag);
        el.addEventListener('wheel', wheel, { passive: false });
        return () => {
            up();
            el.removeEventListener('pointerdown', down);
            el.removeEventListener('click', click, true);
            el.removeEventListener('dragstart', noDrag);
            el.removeEventListener('wheel', wheel);
        };
    }, []);
    return ref;
}
