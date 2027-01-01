/**
 * Whether the banner of the owner's game stands on the practice page (D276): an administrator switched it on and the person has finished three
 * lessons (the server's answer comes with the figures of the community build, communityAhead.ts) and the person did not send it away in this browser.
 */
const HIDE_KEY = 'tg_game_banner_hidden';
const listeners = new Set<() => void>();
let on = false;
/** also for a browser that keeps nothing: then for this visit only */
let hidden = false;
try {
    hidden = localStorage.getItem(HIDE_KEY) === '1';
} catch {
    /* unavailable */
}
const tell = (): void => {
    for (const changed of listeners) changed();
};

export const gameBannerShown = (): boolean => on && !hidden;
export function followGameBanner(changed: () => void): () => void {
    listeners.add(changed);
    return () => void listeners.delete(changed);
}
export function switchGameBanner(next: boolean): void {
    if (on === next) return;
    on = next;
    tell();
}
export function hideGameBanner(): void {
    hidden = true;
    try {
        localStorage.setItem(HIDE_KEY, '1');
    } catch {
        /* unavailable */
    }
    tell();
}
