const KEY = 'tg_typing_text_size';
export const MIN_TEXT_SIZE = 75;
export const MAX_TEXT_SIZE = 250;
export const DEFAULT_TEXT_SIZE = 100;

export function readTypingTextSize(): number {
    try {
        const value = Number(localStorage.getItem(KEY));
        return Number.isInteger(value) && value >= MIN_TEXT_SIZE && value <= MAX_TEXT_SIZE ? value : DEFAULT_TEXT_SIZE;
    } catch {
        return DEFAULT_TEXT_SIZE;
    }
}

export function saveTypingTextSize(value: number): void {
    if (!Number.isInteger(value) || value < MIN_TEXT_SIZE || value > MAX_TEXT_SIZE) return;
    try {
        localStorage.setItem(KEY, String(value));
    } catch {
        /* unavailable */
    }
}
