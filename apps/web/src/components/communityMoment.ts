import type { CommunityStatus } from '@typeguru/contracts';
import { readGoal, type GoalQuote } from './worldGoal';

type Active = CommunityStatus['active'];

export interface NextBlock {
    /** how many blocks this person's characters have paid for so far: those that stand and those that wait for the server's run */
    count: number;
    /** the type of the block that is paid for now; undefined when none is left */
    type: string | undefined;
    color: string | undefined;
    /** the type of the last block paid for by the characters counted here, if any */
    before: string | undefined;
    /** how much of it is paid for, 0..1 */
    fill: number;
    /** the characters that are missing */
    left: number;
}

/** the block of this person after `chars` more characters than the last reading of the server knows */
export function nextBlock(a: NonNullable<Active>, chars: number): NextBlock {
    const price = Math.max(1, a.price);
    const paid = a.paid + chars;
    const waiting = Math.floor(paid / price);
    const rest = paid % price;
    return { count: a.mine + waiting, type: a.next[waiting]?.type, color: a.next[waiting]?.color, before: a.next[waiting - 1]?.type, fill: rest / price, left: price - rest };
}

/** round numbers of one's own blocks in a building, and shares of it in percent, that are worth a word */
const BLOCK_MARKS = [1, 5, 10, 25, 50, 75, 100, 150, 200, 300, 400, 500, 750, 1000, 1500, 2000, 3000, 5000, 7500, 10_000];
const SHARE_MARKS = [0.1, 0.25, 0.5, 1, 2, 3, 5, 7.5, 10, 15, 20, 25, 50];

export interface Mark {
    kind: 'blocks' | 'share';
    value: number;
    /** the blocks it takes in this building */
    need: number;
}

/** the latest mark a person with `count` blocks of a building of `total` has passed; every building begins anew. A share goes before a number */
export function latestMark(count: number, total: number): Mark | null {
    const marks: Mark[] = [
        ...BLOCK_MARKS.map((value) => ({ kind: 'blocks' as const, value, need: value })),
        // the thousandth guards against a share that floating point puts a hair above a whole block
        ...SHARE_MARKS.map((value) => ({ kind: 'share' as const, value, need: Math.max(1, Math.ceil((total * value) / 100 - 0.001)) })),
    ];
    let best: Mark | null = null;
    for (const mark of marks) if (mark.need <= count && (!best || mark.need >= best.need)) best = mark;
    return best;
}

/** the smallest project of the Ideas window; a test compares the points with the plan */
export const BENCH: GoalQuote = { project: { kind: 'idea', id: 'gardenSeat' }, points: 60 };
const OFFER_DAY = 'tg_world_bench_day';
const today = (): string => new Date().toDateString();

/**
 * The offer to build a first bench: at most once a day, only to somebody who has a block in the shared building, has built nothing by hand,
 * has chosen no goal and has the points.
 */
export function benchDue(a: Active, goalTag: string | undefined): boolean {
    if (!a || !goalTag || !a.mine || a.unspent === null || a.unspent < BENCH.points || readGoal(goalTag)) return false;
    try {
        return localStorage.getItem(OFFER_DAY) !== today();
    } catch {
        // it could not be remembered: no offer, rather than one after every lesson
        return false;
    }
}
export function markBenchOffered(): void {
    try {
        localStorage.setItem(OFFER_DAY, today());
    } catch {
        /* unavailable */
    }
}
