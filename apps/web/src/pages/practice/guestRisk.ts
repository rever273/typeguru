/** After which lessons a guest is told that the progress lives only in this browser. */

/**
 * When a guest is warned that the progress lives only in this browser (D137): after 5, 10, 15, 21, 28, 36 … lessons (the step grows by one
 * after 10), and from GUEST_RISK_DAILY_FROM lessons on also at the first lesson of every new day.
 */
const GUEST_RISK_DAILY_FROM = 15;
const RISK_DAY_KEY = 'tg_guest_risk_day';

function isGuestRiskLesson(lessons: number): boolean {
    let at = 5;
    let step = 5;
    while (at < lessons) {
        at += step;
        if (at > 10) step++;
    }
    return at === lessons;
}

export function shouldWarnGuest(lessons: number, today = new Date().toDateString()): boolean {
    let last: string | null = null;
    try {
        last = localStorage.getItem(RISK_DAY_KEY);
    } catch {
        /* unavailable */
    }
    const newDay = lessons >= GUEST_RISK_DAILY_FROM && last !== today;
    if (!newDay && !isGuestRiskLesson(lessons)) return false;
    try {
        localStorage.setItem(RISK_DAY_KEY, today);
    } catch {
        /* unavailable */
    }
    return true;
}
