/** the size of the drawn typing keyboard on this device, percent of its usual width */
const KEY = 'tg_keyboard_size';
export const MIN_KEYBOARD_SIZE = 50;
export const MAX_KEYBOARD_SIZE = 150;
export const KEYBOARD_SIZE_STEP = 10;
export const DEFAULT_KEYBOARD_SIZE = 100;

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
