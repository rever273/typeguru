import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { MONUMENTS, monumentCells } from '@typeguru/core/community';
import type { CommunityStatus } from '@typeguru/contracts';
import { BENCH, benchDue, latestMark, markBenchOffered, nextBlock } from '../src/components/communityMoment';
import { lessonMeter } from '../src/components/lessonMeter';
import { saveGoal } from '../src/components/worldGoal';
import { IDEAS, ideaCost } from '../src/world/ideas';

const block = (type: string) => ({ type, color: `#${type}` });
const at = (mine: number, paid: number, more: Partial<NonNullable<CommunityStatus['active']>> = {}): NonNullable<CommunityStatus['active']> => ({
    slug: 'site_2', ord: 2, count: 6, placed: 100, total: 1000, mine, paid, charsToNext: Math.max(0, 400 - paid), price: 400, next: ['stone', 'clay', 'torch'].map(block), unspent: 5000, centre: [0, 0], last: null, ...more,
});

describe('the block a lesson pays for', () => {
    it('fills with every character and gives way to the one after it', () => {
        expect(nextBlock(at(3, 0), 0)).toEqual({ count: 3, type: 'stone', color: '#stone', before: undefined, fill: 0, left: 400 });
        expect(nextBlock(at(3, 250), 50)).toMatchObject({ count: 3, type: 'stone', fill: 0.75, left: 100 });
        expect(nextBlock(at(3, 250), 149)).toMatchObject({ count: 3, left: 1 });
        // paid for in the middle of a lesson: at once the next one, from its beginning
        expect(nextBlock(at(3, 250), 150)).toEqual({ count: 4, type: 'clay', color: '#clay', before: 'stone', fill: 0, left: 400 });
        expect(nextBlock(at(3, 250), 560)).toMatchObject({ count: 5, type: 'torch', before: 'clay' });
    });
    it('is the same block whether the server has counted the lesson, or has placed its block, or not', () => {
        const own = nextBlock(at(3, 250), 200);
        // the lesson waits in the queue
        expect(nextBlock(at(3, 450), 0)).toEqual(own);
        // its block stands
        expect(nextBlock(at(4, 50, { next: ['clay', 'torch'].map(block) }), 0)).toEqual({ ...own, before: undefined });
    });
    it('is unknown after the last one', () => {
        expect(nextBlock(at(3, 0, { next: [] }), 10)).toMatchObject({ type: undefined, left: 390 });
    });
    it('counts the lessons that no reading includes yet; an unfinished lesson gives its characters back', () => {
        lessonMeter.at(40);
        expect(lessonMeter.get()).toEqual({ typed: 40, finished: 0 });
        lessonMeter.at(0);
        expect(lessonMeter.get()).toEqual({ typed: 0, finished: 0 });
        expect(lessonMeter.settled()).toBe(true);
        lessonMeter.finish(150);
        lessonMeter.at(10);
        // not saved yet: a reading would not know whether it includes the lesson
        expect(lessonMeter.settled()).toBe(false);
        expect(lessonMeter.get()).toEqual({ typed: 10, finished: 150 });
        lessonMeter.counted();
        expect(lessonMeter.get()).toEqual({ typed: 10, finished: 0 });
        lessonMeter.reset();
        expect(lessonMeter.settled()).toBe(true);
    });
    it('passes round numbers and shares; the one that took more blocks is the latest', () => {
        expect(latestMark(0, 16_876)).toBeNull();
        expect(latestMark(1, 16_876)).toEqual({ kind: 'blocks', value: 1, need: 1 });
        // 0.1% of 16 876 is 17 blocks, 0.25% is 43
        expect(latestMark(16, 16_876)).toMatchObject({ kind: 'blocks', value: 10 });
        expect(latestMark(17, 16_876)).toEqual({ kind: 'share', value: 0.1, need: 17 });
        expect(latestMark(25, 16_876)).toMatchObject({ kind: 'blocks', value: 25 });
        expect(latestMark(45, 16_876)).toMatchObject({ kind: 'share', value: 0.25 });
        // both at once: the share
        expect(latestMark(100, 10_000)).toEqual({ kind: 'share', value: 1, need: 100 });
    });
    it('has a picture, whatever the wonder', () => {
        const types = new Set(MONUMENTS.flatMap((m) => monumentCells(m.slug).map((c) => c.type)));
        expect([...types].filter((type) => !existsSync(new URL(`../public/blocks/${type}.webp`, import.meta.url)))).toEqual([]);
    });
});

describe('the offer of a first bench', () => {
    beforeEach(() => {
        const values = new Map<string, string>();
        vi.stubGlobal('localStorage', {
            setItem: (key: string, value: string) => values.set(key, value),
            getItem: (key: string) => values.get(key) ?? null,
            removeItem: (key: string) => values.delete(key),
        });
    });
    afterEach(() => vi.unstubAllGlobals());
    it('quotes the plan of the Ideas window', () => {
        const idea = IDEAS.find((i) => BENCH.project.kind === 'idea' && i.id === BENCH.project.id)!;
        expect(BENCH.points).toBe(ideaCost(idea).points);
    });
    it('comes once a day to somebody with the points, a block and no goal, who has built nothing', () => {
        expect(benchDue(at(1, 90), 'a')).toBe(true);
        expect(benchDue(at(1, 90), undefined)).toBe(false);
        expect(benchDue(at(0, 90), 'a')).toBe(false);
        expect(benchDue(at(1, 90, { unspent: null }), 'a')).toBe(false);
        expect(benchDue(at(1, 90, { unspent: BENCH.points - 1 }), 'a')).toBe(false);
        saveGoal('b', BENCH);
        expect(benchDue(at(1, 90), 'b')).toBe(false);
        markBenchOffered();
        expect(benchDue(at(1, 90), 'a')).toBe(false);
    });
    it('stays away when the browser keeps nothing', () => {
        vi.stubGlobal('localStorage', undefined);
        expect(benchDue(at(1, 90), 'a')).toBe(false);
    });
});
