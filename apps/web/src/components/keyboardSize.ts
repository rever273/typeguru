/** the size of the drawn typing keyboard on this device, percent of its usual width */
const KEY = 'tg_keyboard_size';
export const MIN_KEYBOARD_SIZE = 50;
export const MAX_KEYBOARD_SIZE = 150;
export const KEYBOARD_SIZE_STEP = 10;
const DEFAULT_KEYBOARD_SIZE = 100;

const valid = (value: number): boolean => Number.isInteger(value) && value >= MIN_KEYBOARD_SIZE && value <= MAX_KEYBOARD_SIZE;

export function readKeyboardSize(): number {
    try {
        const value = Number(localStorage.getItem(KEY));
        return valid(value) ? value : DEFAULT_KEYBOARD_SIZE;
    } catch {
        return DEFAULT_KEYBOARD_SIZE;
    }
}

export function saveKeyboardSize(value: number): void {
    if (!valid(value)) return;
    try {
        localStorage.setItem(KEY, String(value));
    } catch {
        /* unavailable */
    }
}

/** whether the drawn keyboard has the hands on its sides, on this device; shown by default */
const HANDS_KEY = 'tg_keyboard_hands';
export function readKeyboardHands(): boolean {
    try {
        return localStorage.getItem(HANDS_KEY) !== '0';
    } catch {
        return true;
    }
}
export function saveKeyboardHands(on: boolean): void {
    try {
        localStorage.setItem(HANDS_KEY, on ? '1' : '0');
    } catch {
        /* unavailable */
    }
}

/** whether the drawn keyboard lights the next key and finger, on this device; on by default. Off, it is a still picture of the layout. */
const HIGHLIGHT_KEY = 'tg_keyboard_highlight';
export function readKeyboardHighlight(): boolean {
    try {
        return localStorage.getItem(HIGHLIGHT_KEY) !== '0';
    } catch {
        return true;
    }
}
export function saveKeyboardHighlight(on: boolean): void {
    try {
        localStorage.setItem(HIGHLIGHT_KEY, on ? '1' : '0');
    } catch {
        /* unavailable */
    }
}
