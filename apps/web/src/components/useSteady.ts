import { useLayoutEffect, useState } from 'react';

/** how long the strip's place has to hold still before it shows again */
const SETTLE_MS = 300;

/** a block above was folded, opened or closed with a click: what moves this soon after it moves because of that */
const BY_HAND_MS = 500;
let byHand = Number.NEGATIVE_INFINITY;
/** call it right before the click changes the page: what stands below then glides to its new place in sight instead of hiding */
export const movesByHand = (): void => {
    byHand = performance.now();
};

/**
 * For what stands under the keyboard (the strip of the community build, the banner of the game).
 * The strip stands in the page under the keyboard, whose size changes: a lesson loads, the person signs out, the layout, the keyboard or
 * the text changes size. Instead of guessing every such moment, the strip watches its own place on the page: whenever that place moves
 * it is hidden at once, and it fades in again once the place has held still for SETTLE_MS. So it may move, but it never visibly jumps.
 * It also starts hidden, so a page load shows it only where it stays.
 * `inBox`: its place in the box around it counts, not the one on the page: a card beside the words may move together with them.
 */
export function useSteady(el: HTMLElement | null, inBox: boolean): boolean {
    const [steady, setSteady] = useState(false);
    useLayoutEffect(() => {
        if (!el) return;
        let last = Number.NaN;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let settled = false;
        let glide: Animation | undefined;
        // focus mode lays the page out anew and hides the strip: its place there says nothing, so it is neither measured nor re-settled; the
        // strip comes back exactly as it left, unless its place really moved meanwhile
        const focused = () => document.body.classList.contains('typing-focus');
        const check = () => {
            if (focused()) return;
            // the place on the page, not in the window: scrolling does not move it
            const from = inBox ? el.parentElement?.getBoundingClientRect().top : undefined;
            // a glide under way is a picture of a move, not the place itself
            const shift = glide?.playState === 'running' ? new DOMMatrix(getComputedStyle(el).transform).m42 : 0;
            const top = el.getBoundingClientRect().top - shift - (from ?? -window.scrollY);
            if (Math.abs(top - last) < 1) return;
            const before = last + shift;
            last = top;
            if (settled && performance.now() - byHand < BY_HAND_MS) {
                glide?.cancel();
                if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) glide = el.animate([{ transform: `translateY(${before - top}px)` }, { transform: 'none' }], { duration: 280, easing: 'ease-out' });
                return;
            }
            settled = false;
            setSteady(false);
            clearTimeout(timer);
            timer = setTimeout(() => {
                settled = true;
                setSteady(true);
            }, SETTLE_MS);
        };
        check();
        // anything above the strip that changes size changes the size of its section and of the page
        const watch = new ResizeObserver(check);
        watch.observe(document.documentElement);
        if (el.parentElement) watch.observe(el.parentElement);
        window.addEventListener('resize', check);
        const mode = new MutationObserver(() => !focused() && requestAnimationFrame(check));
        mode.observe(document.body, { attributes: true, attributeFilter: ['class'] });
        return () => {
            mode.disconnect();
            clearTimeout(timer);
            glide?.cancel();
            watch.disconnect();
            window.removeEventListener('resize', check);
        };
    }, [el, inBox]);
    return steady;
}
