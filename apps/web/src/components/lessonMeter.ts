/**
 * The characters of the lessons as the strip of the community build counts them: those typed in the lesson on the screen, and those of
 * finished lessons that no reading of the server includes yet. So the strip follows every key and never waits for the server; a reading
 * later only confirms the count. Kept outside React: the strip comes and goes between lessons, and a key must not redraw the page.
 */
interface Meter {
    /** right characters in the lesson on the screen (an unfinished lesson pays for nothing: a new one begins at 0) */
    typed: number;
    /** characters of finished lessons that the last reading does not include */
    finished: number;
}
let meter: Meter = { typed: 0, finished: 0 };
/** `finished` as the server has confirmed it by saving the lessons */
let saved = true;
const listeners = new Set<() => void>();
const set = (next: Meter) => {
    if (next.typed === meter.typed && next.finished === meter.finished) return;
    meter = next;
    for (const listener of listeners) listener();
};

export const lessonMeter = {
    get: (): Meter => meter,
    subscribe: (listener: () => void): (() => void) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
    },
    /** the place in the lesson on the screen */
    at: (typed: number): void => set({ ...meter, typed }),
    /** the lesson is typed to its end; it pays for its whole text, like on the server */
    finish: (chars: number): void => {
        saved = false;
        set({ typed: 0, finished: meter.finished + chars });
    },
    /** whether a reading asked for now includes every finished lesson */
    settled: (): boolean => saved,
    /** a reading that includes the finished lessons has come */
    counted: (): void => set({ ...meter, finished: 0 }),
    /** somebody else is signed in: the lessons went with the account's own figures */
    reset: (): void => {
        saved = true;
        set({ typed: 0, finished: 0 });
    },
};

// said after every saved lesson, also one from the queue, and whether the strip is on the page or not
if (typeof window !== 'undefined')
    window.addEventListener('tg:xp', () => {
        saved = true;
    });
