/**
 * What kind of screen the page is on. The same queries stand in the styles (search for "phone.ts"): change them together.
 *
 * A phone is told by its finger (`pointer: coarse`), not by its width: a narrow window of a computer keeps its keyboard and its layout.
 * A browser's own preview of phone sizes does not always imitate the finger, so a window no computer browser can be dragged to (480 px) counts too.
 */
import { useSyncExternalStore } from 'react';

/** typed by touch: the button that opens the on-screen keyboard */
export const TOUCH_QUERY = '(pointer: coarse), (max-width: 480px)';
/** a phone, upright or turned: the words first, the figures under them */
export const PHONE_QUERY = '(max-width: 640px) and (pointer: coarse), (max-height: 500px) and (pointer: coarse), (max-width: 480px)';
/** a phone or a small tablet: its own keyboard takes the place of the drawn one */
export const NO_DRAWN_QUERY = '(max-width: 900px) and (pointer: coarse), (max-height: 500px) and (pointer: coarse), (max-width: 480px)';

export const matches = (query: string): boolean => typeof window !== 'undefined' && Boolean(window.matchMedia?.(query).matches);

/** follows the window: turning the phone or choosing another size in a preview needs no reload */
export function useMedia(query: string): boolean {
    return useSyncExternalStore(
        (changed) => {
            const media = window.matchMedia?.(query);
            media?.addEventListener('change', changed);
            return () => media?.removeEventListener('change', changed);
        },
        () => matches(query),
        () => false,
    );
}

/**
 * A real keyboard connected to a phone or a tablet (by cable or Bluetooth). No browser tells about it, so it is noticed by its first key
 * (useLessonKeys) or chosen in Settings, and kept in this browser. With it the drawn keyboard and its settings are back (`data-real-keys`).
 */
const REAL_KEYS = 'tg_real_keys';
const listeners = new Set<() => void>();
let realKeys = false;
try {
    realKeys = localStorage.getItem(REAL_KEYS) === '1';
} catch {
    /* unavailable: noticed again by the next key */
}
const mark = (): void => {
    if (typeof document !== 'undefined') document.documentElement.toggleAttribute('data-real-keys', realKeys);
};
mark();
export function setRealKeys(on: boolean): void {
    if (realKeys === on) return;
    realKeys = on;
    try {
        if (on) localStorage.setItem(REAL_KEYS, '1');
        else localStorage.removeItem(REAL_KEYS);
    } catch {
        /* unavailable: for this visit only */
    }
    mark();
    for (const changed of listeners) changed();
}
export const useRealKeys = (): boolean =>
    useSyncExternalStore(
        (changed) => {
            listeners.add(changed);
            return () => listeners.delete(changed);
        },
        () => realKeys,
        () => false,
    );

const EDITABLE = 'input, textarea, select, [contenteditable="true"]';
/**
 * Which keyboard a letter came from; null: it cannot be told. The on-screen one opens only for a focused field, so a letter without one is
 * from real keys; with the field focused it is the on-screen one when that visibly covers a part of the window.
 */
export function keyboardOf(focused: Element | null, windowHeight: number, visibleHeight: number | undefined): 'real' | 'screen' | null {
    if (!focused?.matches(EDITABLE)) return 'real';
    return visibleHeight !== undefined && windowHeight - visibleHeight > 120 ? 'screen' : null;
}
/** called with every letter typed on a touch screen */
export function noticeKeyboard(): void {
    if (!matches('(pointer: coarse)')) return;
    const view = window.visualViewport;
    const from = keyboardOf(document.activeElement, window.innerHeight, view && view.scale === 1 ? view.height : undefined);
    if (from) setRealKeys(from === 'real');
}
