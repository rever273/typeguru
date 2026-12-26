/**
 * Focus mode: a click on the text hides everything but the text and the drawn keyboard (as a phone does while its keyboard is open); a
 * click outside the lesson brings the page back. It lasts from one lesson to the next, and ends when the page has no lesson any more.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { isTouchDevice } from '../../components/touchTyping';

let focusModeOn = false;
export const FOCUS_CLASS = 'typing-focus';
/** focus mode: how far the person moved the text and keyboard up or down, a share of the window height, kept in this browser */
const FOCUS_SHIFT_KEY = 'tg_focus_shift';
const readFocusShift = (): number => {
    try {
        const value = Number(localStorage.getItem(FOCUS_SHIFT_KEY));
        return Number.isFinite(value) && Math.abs(value) < 1 ? value : 0;
    } catch {
        return 0;
    }
};
/** whether the next lesson opens in the mode: it was on in the lesson before */
export const startsInFocusMode = (): boolean => focusModeOn && !isTouchDevice();
/** a shortcut of the menu leaves the page: the next one opens with its menu, as after a click on the menu */
export const endFocusMode = (): void => { focusModeOn = false; };

/** the page's side of the mode and the place of the lesson in the window */
export function useFocusMode(focusMode: boolean, setFocusMode: (on: boolean) => void) {
    const gameRef = useRef<HTMLDivElement>(null);
    const [focusShift, setFocusShift] = useState(readFocusShift);
    // a shift saved in a taller window must not push the lesson out of a smaller one: on entering focus mode it is pulled back in
    useLayoutEffect(() => {
        const game = gameRef.current;
        if (!focusMode || !focusShift || !game) return;
        const over = game.getBoundingClientRect().bottom - (window.innerHeight - 8);
        if (over > 0) setFocusShift(Math.max(0, focusShift * window.innerHeight - over) / window.innerHeight);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [focusMode]);
    // the handle above the text moves the whole lesson up or down; it never leaves the window
    const dragFocus = (down: React.PointerEvent<HTMLButtonElement>) => {
        const game = gameRef.current;
        if (!game || down.button !== 0) return;
        down.preventDefault();
        const handle = down.currentTarget;
        handle.setPointerCapture(down.pointerId);
        const rect = game.getBoundingClientRect();
        const startY = down.clientY;
        const startPx = focusShift * window.innerHeight;
        const margin = 8;
        const min = startPx - (rect.top - margin);
        const max = startPx + (window.innerHeight - rect.bottom - margin);
        let shift = focusShift;
        const move = (ev: PointerEvent) => {
            const px = Math.min(Math.max(startPx + ev.clientY - startY, Math.min(min, 0)), Math.max(max, 0));
            shift = px / window.innerHeight;
            setFocusShift(shift);
        };
        const up = () => {
            handle.removeEventListener('pointermove', move);
            handle.removeEventListener('pointerup', up);
            handle.removeEventListener('pointercancel', up);
            try {
                localStorage.setItem(FOCUS_SHIFT_KEY, shift.toFixed(4));
            } catch {
                /* unavailable: for this visit only */
            }
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', up);
        handle.addEventListener('pointercancel', up);
    };
    // before the browser paints, so nothing that reacts to the class (the community strip) shows for a frame in the old layout
    useLayoutEffect(() => {
        document.body.classList.toggle(FOCUS_CLASS, focusMode);
    }, [focusMode]);
    useEffect(() => {
        focusModeOn = focusMode;
        document.body.classList.toggle(FOCUS_CLASS, focusMode);
        if (!focusMode) return;
        const leave = (ev: PointerEvent) => {
            if (!(ev.target as Element | null)?.closest?.('.typing-game')) setFocusMode(false);
        };
        document.addEventListener('pointerdown', leave);
        return () => document.removeEventListener('pointerdown', leave);
    }, [focusMode]);
    // between two lessons the next one keeps the mode; on a page without a lesson it ends
    useEffect(
        () => () => {
            window.setTimeout(() => {
                if (document.querySelector('.keys-game')) return;
                focusModeOn = false;
                document.body.classList.remove(FOCUS_CLASS);
            }, 1500);
        },
        [],
    );
    const resetShift = () => {
        setFocusShift(0);
        try {
            localStorage.removeItem(FOCUS_SHIFT_KEY);
        } catch {
            /* unavailable */
        }
    };
    return { gameRef, focusShift, dragFocus, resetShift };
}
