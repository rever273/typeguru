/** how long the buttons stay busy when the browser does not leave after all (the navigation was stopped) */
export const LEAVE_WAIT_MS = 8000;

/**
 * Opens another site's page (a provider's sign-in) and calls `release` when this page is still in use: restored from the back-forward cache
 * after Back (it keeps its state, busy buttons included), or never left. Returns a function that stops waiting.
 */
export function leaveSite(url: string, release: () => void): () => void {
    const stop = () => {
        window.removeEventListener('pageshow', onShow);
        window.clearTimeout(timer);
    };
    const done = () => {
        stop();
        release();
    };
    const onShow = (event: PageTransitionEvent) => {
        if (event.persisted) done();
    };
    window.addEventListener('pageshow', onShow);
    const timer = window.setTimeout(done, LEAVE_WAIT_MS);
    window.location.assign(url);
    return stop;
}
