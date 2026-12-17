import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultRecipe, planHome } from '@typeguru/core';
import { goalProgress, goalViewer, parseGoal, readGoal, saveGoal } from '../src/components/worldGoal';
import { quoteProject } from '../src/world/goals/projectGoal';
import { IDEAS, ideaCost } from '../src/world/ideas';

const target = quoteProject({kind: 'idea', id: 'gardenSeat'})!;
function memoryStore() {
    const data = new Map<string,string>();
    return {getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key,value),
        removeItem: (key: string) => data.delete(key)};
}
afterEach(() => vi.unstubAllGlobals());

describe('savings goal', () => {
    it('quotes the catalogue and the exact design including land', () => {
        for (const idea of IDEAS) {
            expect(quoteProject({kind:'idea', id: idea.id})?.points,idea.id).toBe(ideaCost(idea).points);
        }
        const recipe = defaultRecipe('cottage');
        const q = quoteProject({kind:'home',recipe});
        expect(q?.points).toBe(planHome(recipe).cost.total);
        expect(parseGoal(JSON.stringify(q))).toEqual(q);
    });
    it('rejects obsolete or damaged references', () => {
        expect(quoteProject({kind:'idea',id:'missing'})).toBeNull();
        expect(quoteProject({kind:'home',recipe:{...defaultRecipe('modern'),w: -1}})).toBeNull();
        for (const raw of ['null','[','{}',JSON.stringify({...target,points:-1})]) expect(parseGoal(raw)).toBeNull();
    });
    it('uses the current balance and never reserves funds', () => {
        expect(goalProgress(target,target.points + 50)).toEqual({percent:100,remaining:0});
        expect(goalProgress(target,target.points - 8).remaining).toBe(8);
        expect(goalProgress(target,0).percent).toBe(0);
    });
    it('keeps one target per owner and removes it without touching other owners', () => {
        vi.stubGlobal('localStorage',memoryStore());
        saveGoal('a',target);
        saveGoal('b',target);
        saveGoal('a',quoteProject({kind:'home',recipe:defaultRecipe('castle')}));
        expect(readGoal('a')?.project.kind).toBe('home');
        saveGoal('a',null);
        expect(readGoal('a')).toBeNull();
        expect(readGoal('b')).toEqual(target);
    });
    it('moves the temporary selection only to the first guest and never to an account', () => {
        vi.stubGlobal('sessionStorage',memoryStore());
        vi.stubGlobal('localStorage',memoryStore());
        saveGoal('visitor',target);
        goalViewer({guest:true,ownerTag:'first'});
        expect(readGoal('first')).toEqual(target);
        expect(readGoal('visitor')).toBeNull();
        saveGoal('visitor',target);
        goalViewer({guest:false,ownerTag:'account'});
        expect(readGoal('account')).toBeNull();
        expect(readGoal('visitor')).toBeNull();
    });
    it('ignores blocked storage', () => {
        vi.stubGlobal('localStorage',null);
        expect(readGoal('a')).toBeNull();
        expect(saveGoal('a',target)).toBe(false);
    });
});
