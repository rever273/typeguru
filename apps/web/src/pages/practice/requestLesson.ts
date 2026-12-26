/** Asks the server for the next lesson: the same way for the practice page and for the lesson over TypeWorld. */
import { startTypingKeys, type TypingKeysStartResponse } from '../../api';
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
            return await startTypingKeys();
        } finally {
            starting = null;
        }
    })();
    return starting;
}
