import { describe, expect, it } from 'vitest';
import { TYPING_PROFILES, TYPING_LANGUAGES } from '@typeguru/contracts';
import {
    completeLesson,
    currentKeysOf,
    emptyKeyAcc,
    emptyState,
    foldKey,
    lessonText,
    LETTER_ORDERS,
    offlineLessonTokens,
    ownerLetterOrder,
    planLesson,
    statsFrom,
    type ActiveLesson,
    type OwnerState,
} from '../src/index.js';
import { loadData, seeded } from './helpers.js';

const data = loadData();
const T0 = Date.parse('2026-03-02T12:00:00Z');
const oldWayLetters = data.lettersByFrequency;
const open = (state: OwnerState, settings = {}) =>
    currentKeysOf(data, settings, state)
        .keys.filter((k) => k.included)
        .map((k) => k.letter);

/** a state that has had `letters` open, every one of them at speed (or none, with `fast` false) */
function stateWith(letters: readonly string[], fast = true): OwnerState {
    const state = emptyState();
    state.openEver = [...letters];
    state.mostOpen = letters.length;
    if (fast)
        for (const letter of letters) {
            const key = (state.keys[letter] = emptyKeyAcc());
            for (let i = 0; i < 13; i++) foldKey(key, { lessonIndex: i, at: T0 + i * 60000, open: letters.length, hits: 20, misses: 0, meanMs: 100 });
        }
    return state;
}

describe('letter order (D160)', () => {
    it("every language's order is its whole alphabet, each letter once", () => {
        for (const lang of TYPING_LANGUAGES) expect([...LETTER_ORDERS[lang]].sort()).toEqual([...TYPING_PROFILES[lang].alphabet].sort());
        expect(data.letterOrder.join('')).toBe(LETTER_ORDERS.en);
    });

    it("a learner's order: the letters they have had open first, then the rest in the new order", () => {
        const order = ['a', 'b', 'c', 'd', 'e'];
        expect(ownerLetterOrder(order, [])).toEqual(order);
        expect(ownerLetterOrder(order, ['d', 'b', 'd', 'x'])).toEqual(['d', 'b', 'a', 'c', 'e']);
    });

    it('a new learner starts with the first six letters of the new order', () => {
        expect(open(emptyState())).toEqual([...LETTER_ORDERS.en.slice(0, 6)]);
        expect(planLesson(data, {}, [], seeded(5)).open).toEqual([...LETTER_ORDERS.en.slice(0, 6)]);
    });

    it('a beginner on the old order keeps exactly the six letters they have: the new start letters do not open by themselves', () => {
        const old = oldWayLetters.slice(0, 6);
        expect(old).not.toEqual([...LETTER_ORDERS.en.slice(0, 6)]);
        expect(open(stateWith(old, false))).toEqual(old);
    });

    it('a learner halfway keeps every key, and the next letter comes from the new order', () => {
        const old = oldWayLetters.slice(0, 10);
        const next = [...LETTER_ORDERS.en].find((letter) => !old.includes(letter))!;
        expect(next).not.toBe(oldWayLetters[10]);
        const waiting = currentKeysOf(data, {}, stateWith(old, false));
        expect(waiting.keys.filter((k) => k.included).map((k) => k.letter)).toEqual(old);
        expect(waiting.keys.find((k) => !k.included)?.letter).toBe(next);
        // every open key at speed: exactly that letter opens
        expect(open(stateWith(old))).toEqual([...old, next]);
    });

    it('a learner with every letter open is not affected', () => {
        const all = stateWith(oldWayLetters, false);
        expect(open(all).sort()).toEqual([...oldWayLetters].sort());
    });

    it("statistics list the keys in the learner's order", () => {
        const old = oldWayLetters.slice(0, 10);
        const stats = statsFrom(
            data,
            {},
            { state: stateWith(old), recent: [], daily: null, rebuilding: false },
            { days: null, timezone: 'UTC', now: new Date(T0) },
        );
        expect(stats.keyboard.keys.map((k) => k.letter)).toEqual(ownerLetterOrder(data.letterOrder, old));
    });

    it("the source app's rule keeps its own order", () => {
        expect(open(emptyState(), { guidedRule: 'keys-guided-v4' })).toEqual(oldWayLetters.slice(0, 6));
    });

    it('a first lesson issued on the old order reports no new letters when it is completed', () => {
        const old = oldWayLetters.slice(0, 6);
        const tokens = offlineLessonTokens(data, old, old[5]!, seeded(3));
        const text = lessonText(tokens);
        const counts = new Map<string, number>();
        for (const ch of text) if (ch !== ' ') counts.set(ch, (counts.get(ch) ?? 0) + 1);
        const active: ActiveLesson = {
            id: 'a1',
            targetCpm: 175,
            open: old,
            focused: old[5]!,
            tokens,
            startedAt: new Date(T0).toISOString(),
            activeMs: 0,
            charsTyped: 0,
            errors: 0,
        };
        const req = {
            activeMs: text.length * 600,
            charsTyped: text.length,
            errors: 0,
            keys: [...counts].map(([letter, hits]) => ({ letter, hits, misses: 0, meanMs: 600 })),
            wordErrors: tokens.map(() => 0),
        };
        const done = completeLesson(data, {}, [], active, req, T0 + req.activeMs + 500, 'UTC');
        expect(done.result.newKeys).toEqual([]);
        expect(planLesson(data, {}, [done.record], seeded(6)).open).toEqual(old);
    });
});
