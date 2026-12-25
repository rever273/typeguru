/** The checks of what the browser claims about a lesson: the counters, the keys, the pairs and the words must fit the issued text. */
import { typingGoal, type TypingKeysCompleteRequest, type TypingLanguage } from '@typeguru/contracts';
import { isKeyLetter } from '../textExtras.js';
import { ACTIVE_SLACK_MS, LessonRuleError, type ActiveLesson } from './records.js';

/** The counters kept when an active lesson is abandoned: they only grow, and the time cannot exceed the time the lesson was open. */
export function abortCounters(
    row: Pick<ActiveLesson, 'startedAt' | 'activeMs' | 'charsTyped' | 'errors'> & { tokens?: ActiveLesson['tokens'] },
    c: { activeMs?: number; charsTyped?: number; errors?: number },
    nowMs: number,
): { activeMs: number; charsTyped: number; errors: number } {
    if (row.tokens) {
        const length = lessonText(row.tokens).length;
        // nobody types more than a few mistakes per character of the text
        if ((c.errors ?? 0) > MAX_ERRORS_PER_CHAR * length || (c.charsTyped ?? 0) > (MAX_ERRORS_PER_CHAR + 1) * length)
            throw new LessonRuleError('VALIDATION_ERROR', 'The counters do not fit the text');
    }
    return {
        activeMs: Math.max(row.activeMs, Math.min(c.activeMs ?? 0, Math.max(0, nowMs - Date.parse(row.startedAt)) + ACTIVE_SLACK_MS)),
        charsTyped: Math.max(row.charsTyped, c.charsTyped ?? 0),
        errors: Math.max(row.errors, c.errors ?? 0),
    };
}

/** the most wrong keys per character of the text that a lesson may report */
export const MAX_ERRORS_PER_CHAR = 10;

/** The text of a lesson as it is typed: words separated by one space. */
export const lessonText = (tokens: ReadonlyArray<{ text: string }>): string => tokens.map((t) => t.text).join(' ');

/**
 * Checks a completion request against the text the server issued; throws LessonRuleError. Everything the client sends is a claim:
 * the counters must fit the text, every letter of the text must be reported exactly once with the number of presses the text has, and
 * the pair facts must be pairs of the text. The client can never report a key it did not have to type.
 */
export function validateCompletion(tokens: ReadonlyArray<{ text: string }>, req: TypingKeysCompleteRequest, lang?: TypingLanguage): void {
    const goal = (ch: string) => (lang ? typingGoal(lang, ch) : isKeyLetter(ch) ? ch : null);
    const text = lessonText(tokens);
    const required = text.length;
    // a wrong key is never accepted, so a whole text is exactly its length in correct presses
    if (req.charsTyped - req.errors !== required) throw new LessonRuleError('LESSON_INCOMPLETE', 'The whole text must be typed to complete the lesson');
    if (req.errors > MAX_ERRORS_PER_CHAR * required) throw new LessonRuleError('VALIDATION_ERROR', 'Too many wrong keys for this text');
    if (req.activeMs < 1000) throw new LessonRuleError('LESSON_INVALID', 'The lesson time is too short');
    const occurrences = new Map<string, number>();
    // capitals, punctuation and numbers are typed but are not presses of a letter key (textExtras.ts)
    for (const ch of text) {
        const key = goal(ch);
        if (key) occurrences.set(key, (occurrences.get(key) ?? 0) + 1);
    }
    const seen = new Set<string>();
    let misses = 0;
    // key facts are permanent and open keys for good: every letter of the text exactly once, hit as often as the text has it
    for (const k of req.keys) {
        if (seen.has(k.letter)) throw new LessonRuleError('VALIDATION_ERROR', `Key ${k.letter} is reported twice`);
        seen.add(k.letter);
        if (k.hits !== (occurrences.get(k.letter) ?? 0) || k.hits === 0)
            throw new LessonRuleError('VALIDATION_ERROR', `Key ${k.letter} does not match the text`);
        misses += k.misses;
    }
    if (seen.size !== occurrences.size) throw new LessonRuleError('VALIDATION_ERROR', 'Every letter of the text must be reported');
    if (misses > req.errors) throw new LessonRuleError('VALIDATION_ERROR', 'More key misses than wrong keys');
    // letter pairs inside the words of the text: never more correct pairs than the text has, never more pair errors than wrong keys
    const pairsInText = new Map<string, number>();
    for (const t of tokens) {
        for (let i = 1; i < t.text.length; i++) {
            const a = goal(t.text[i - 1]!),
                b = goal(t.text[i]!);
            if (!a || !b) continue;
            const pair = a + b;
            pairsInText.set(pair, (pairsInText.get(pair) ?? 0) + 1);
        }
    }
    let pairErrors = 0;
    const pairs = new Set<string>();
    for (const p of req.keyStats ?? []) {
        if (pairs.has(p.pair) || !pairsInText.has(p.pair) || p.count > pairsInText.get(p.pair)!)
            throw new LessonRuleError('VALIDATION_ERROR', `Pair ${p.pair} does not match the text`);
        pairs.add(p.pair);
        pairErrors += p.errors;
    }
    if (pairErrors > req.errors) throw new LessonRuleError('VALIDATION_ERROR', 'More pair errors than wrong keys');
    if ((req.bestCharStreak ?? 0) > required) throw new LessonRuleError('VALIDATION_ERROR', 'The streak is longer than the text');
    validateWordErrors(tokens, req.wordErrors, req.errors);
    validateWordMisses(tokens, req.wordErrors, req.keys, goal);
}

/**
 * The wrong keys per word of the issued text (typing-keys-xp-v2). One number per word in order; a space belongs to the word that follows it
 * (as in the typing view), so the words hold every wrong key of the lesson: each number is 0..MAX_ERRORS_PER_CHAR times the characters of its
 * word (its space included) and the sum is exactly the lesson's wrong keys.
 */
export function validateWordErrors(tokens: ReadonlyArray<{ text: string }>, wordErrors: readonly number[], errors: number): void {
    if (wordErrors.length !== tokens.length) throw new LessonRuleError('VALIDATION_ERROR', 'wordErrors must have one number per word of the text');
    let sum = 0;
    tokens.forEach((t, i) => {
        const n = wordErrors[i]!;
        if (!Number.isInteger(n) || n < 0 || n > MAX_ERRORS_PER_CHAR * (t.text.length + (i > 0 ? 1 : 0)))
            throw new LessonRuleError('VALIDATION_ERROR', 'A word has an impossible number of wrong keys');
        sum += n;
    });
    if (sum !== errors) throw new LessonRuleError('VALIDATION_ERROR', "The wrong keys of the words do not add up to the lesson's wrong keys");
}

/**
 * A cross-check of where the wrong keys were put (D77). The browser records a miss of a letter once per position (however many wrong keys that
 * position took), so the misses of a letter are the number of its positions that had a wrong key, and every such position lies in a word that has
 * wrong keys. Hence for every letter: its misses cannot exceed the occurrences of that letter in the words that report wrong keys. An honest lesson
 * always satisfies it (a wrong key on a space is not a miss of any letter and is only allowed as extra); a client that crams its wrong keys into
 * one word to lose less XP is refused, because the letters it missed are not in that word.
 */
export function validateWordMisses(
    tokens: ReadonlyArray<{ text: string }>,
    wordErrors: readonly number[],
    keys: ReadonlyArray<{ letter: string; misses: number }>,
    goal: (ch: string) => string | null = (ch) => ch,
): void {
    const room = new Map<string, number>();
    tokens.forEach((t, i) => {
        if (wordErrors[i]! > 0)
            for (const ch of t.text) {
                const key = goal(ch);
                if (key) room.set(key, (room.get(key) ?? 0) + 1);
            }
    });
    for (const k of keys)
        if (k.misses > (room.get(k.letter) ?? 0)) throw new LessonRuleError('VALIDATION_ERROR', 'The wrong keys of the words do not match the missed letters');
}
