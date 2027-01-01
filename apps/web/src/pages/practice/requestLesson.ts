/** Asks the server for the next lesson: the same way for the practice page and for the lesson over TypeWorld. */
import { personCount, startTypingKeys, type TypingKeysStartResponse } from '../../api';
import { flushPending } from '../../queue/queueRuntime';

/** a start already on its way: Enter pressed again meanwhile joins it instead of starting (and interrupting) another lesson */
let starting: Promise<TypingKeysStartResponse> | null = null;
export const lessonOnItsWay = (): Promise<TypingKeysStartResponse> | null => starting;

/** `before`: what must be settled first (the typing language of a newcomer); its failure does not stop the lesson */
export function requestLesson(before?: () => Promise<unknown>): Promise<TypingKeysStartResponse> {
    starting ??= (async () => {
        try {
            await flushPending().catch(() => undefined);
            await before?.().catch(() => undefined);
            const person = personCount();
            const plan = await startTypingKeys();
            // somebody else came while it was on its way: that plan is the previous person's, ask once more
            return person === personCount() ? plan : await startTypingKeys();
        } finally {
            starting = null;
        }
    })();
    return starting;
}
