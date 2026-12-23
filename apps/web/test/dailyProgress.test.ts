import { describe, expect, it } from 'vitest';
import { addPlacement, chooseDaily, dailyCount, localDay, removePlacement, restoreDaily, rules, type Daily } from '../src/world/goals/dailyProgress';
import { groupKeys, matchesGroup, minimumCost } from '../src/world/goals/blockGroups';

function start(id: string): Daily {
    return { rule: rules.find(r => r.id === id)!, day: '2026-12-17', blocks: [], folded: false, others: [], done: false };
}
const tile = (id: number, x: number, z = 0, type = 'sidewalk', y = 1) => ({id,x,y,z,type});

describe('daily tasks', () => {
    it('offers real purchasable groups and no rare or secret pieces', () => {
        expect(rules.length).toBeGreaterThanOrEqual(50);
        for (const g of groupKeys) {
            expect(Number.isFinite(minimumCost.get(g)),g).toBe(true);
            expect(matchesGroup('keyboard_statue',g) || matchesGroup('magic_lamp',g)).toBe(false);
        }
    });
    it('respects guest slots and funds', () => {
        expect(chooseDaily('a','day',100,0)).toBeUndefined();
        expect(chooseDaily('a','day',9,15)).toBeUndefined();
        expect(chooseDaily('a','day',10,1)?.rule.id).toBe('earth-1');
    });
    it('cycles three distinct options and uses the local calendar', () => {
        const today = localDay(new Date(2026,11,17,23,59));
        const a = chooseDaily('a',today,100,8)!;
        expect(chooseDaily('a',today,100,8)).toEqual(a);
        const b = chooseDaily('a',today,100,8,a)!;
        expect(b.rule.group).not.toBe(a.rule.group);
        const c = chooseDaily('a',today,100,8,b)!;
        expect(new Set([a.rule.group,b.rule.group,c.rule.group]).size).toBe(3);
        expect(chooseDaily('a',today,100,8,restoreDaily(JSON.stringify(c)))?.rule).toEqual(a.rule);
        const next = chooseDaily('a',localDay(new Date(2026,11,18,0,0)),100,8,b)!;
        expect(next.others).toEqual([]);
        expect(next.rule.group).not.toBe(b.rule.group);
    });
    it('returns to partial work and still applies undo to a hidden option', () => {
        const a = addPlacement(start('path-3'), tile(5,0));
        const cycle = (prev:Daily) => chooseDaily('a',a.day,500,15,prev)!;
        const b = cycle(a);
        expect(dailyCount(cycle(cycle(b)))).toBe(1);
        expect(dailyCount(cycle(cycle(removePlacement(b,5))))).toBe(0);
    });
    it('accepts turns and a bridge between mixed path segments, ignores replay and height changes', () => {
        let s = start('path-5');
        for (const b of [tile(1,0),tile(2,1,0,'garden_path'),tile(3,2,1,'paving_red'),tile(4,3,1),
            tile(1,2),tile(5,2,0,'paving_grey',2)]) s = addPlacement(s,b);
        expect(dailyCount(s)).toBe(2);
        s = addPlacement(s,tile(6,2,0,'cobble_pavers'));
        expect(s.done && s.folded).toBe(true);
        expect(removePlacement(s,6)).toBe(s);
        expect(addPlacement(s,tile(7,4))).toBe(s);
    });
    it('undo removes partial progress and duplicate positions cannot inflate it', () => {
        let s = start('path-3');
        s = addPlacement(addPlacement(s,tile(1,0)),tile(2,0));
        expect(dailyCount(s)).toBe(1);
        expect(dailyCount(removePlacement(s,2))).toBe(0);
        expect(restoreDaily(JSON.stringify(s))).toEqual(s);
        expect(restoreDaily('broken')).toBeUndefined();
    });
    it('requires a compact garden with distinct sites', () => {
        let s = start('garden-3');
        for (const b of [tile(1,0,4,'flowers_red'),tile(2,4,0,'flowers_yellow'),tile(3,5,5,'flowers_red')]) s = addPlacement(s,b);
        expect(dailyCount(s)).toBe(2);
        expect(addPlacement(s,tile(4,2,2,'flowers_red')).done).toBe(true);
    });
    it('rejects scattered blocks and a single pole, accepts a corner', () => {
        let s = start('structure-5');
        for (let i = 1; i <= 5; i++) s = addPlacement(s,tile(i,i*3,0,'red_brick'));
        expect(dailyCount(s)).toBe(1);
        for (let i = 2; i <= 5; i++) s = addPlacement(s,tile(10+i,3,0,'red_brick',i));
        expect(s.done).toBe(false);
        expect(addPlacement(s,tile(21,4,0,'oak_planks')).done).toBe(true);
    });
    it('only ground expands the shore', () => {
        const s = start('earth-1');
        expect(addPlacement(s,tile(1,0,0,'grass'))).toBe(s);
        expect(addPlacement(s,tile(1,0,0,'grass',0)).done).toBe(true);
    });
    it('bounds history while preserving the strongest connected part', () => {
        let s = addPlacement(addPlacement(start('path-3'),tile(1,0)),tile(2,1));
        for (let i=3;i<90;i++) s=addPlacement(s,tile(i,i*3));
        expect(s.blocks).toHaveLength(64);
        expect(addPlacement(s,tile(90,2)).done).toBe(true);
    });
    it('gives a newcomer the shared building first, and only tasks that cannot spoil the map', () => {
        const who = { newcomer: true, community: true };
        const calm = ['garden','trees','shrubs','seat','path','lamp','rock','boats'];
        for (const tag of ['a','b','c','d']) {
            const a = chooseDaily(tag,'day',500,15,undefined,who)!;
            expect(a.rule.group).toBe('community');
            expect(chooseDaily(tag,'next day',500,15,{...a,done:true},who)!.rule.group).toBe('community');
            const b = chooseDaily(tag,'day',500,15,a,who)!;
            expect(calm).toContain(b.rule.group);
            // every shared building is finished: the task is no longer offered to anybody
            expect(calm).toContain(chooseDaily(tag,'day',500,15,undefined,{ newcomer: true, community: false })!.rule.group);
            expect(chooseDaily(tag,'day',500,15)!.rule.group).not.toBe('community');
        }
        let s = chooseDaily('a','day',500,15,undefined,who)!;
        for (const b of [tile(1,0,0,'stone_bricks'),tile(2,9,9,'white_brick',7),tile(3,-4,3,'stone_bricks')]) s = addPlacement(s,b);
        expect(s.done).toBe(true);
    });
});
