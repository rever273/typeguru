import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultRecipe, planHome, recipeProblem } from '@typeguru/core';
import { canOfferHome, markHomeToast, markWorldVisited, OFFER_COST, OFFER_HOME } from '../src/components/worldInvites';
import { IDEAS_DELAY, pickIdea, scheduleIdeaHint } from '../src/world/worldNotices';

const wallet = { balance: 5000, built: 0, buildSpent: 0 };
beforeEach(() => {
    vi.useFakeTimers();
    const values = new Map<string,string>();
    vi.stubGlobal('localStorage', {
        setItem: (key:string, value:string) => values.set(key,value),
        getItem: (key:string) => values.get(key) ?? null,
    });
    vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
    vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('World invitations', () => {
    it('quotes the exact preview with all required land', () => {
        const recipe = defaultRecipe(OFFER_HOME);
        expect(recipeProblem(recipe)).toBeNull();
        expect(planHome(recipe).cost.total).toBe(OFFER_COST);
        expect(canOfferHome({...wallet,balance:OFFER_COST-1})).toBe(false);
        expect(canOfferHome({...wallet,balance:OFFER_COST})).toBe(true);
    });
    it('never offers the home twice, to a builder, or to a known visitor', () => {
        expect(canOfferHome({...wallet,built:1})).toBe(false);
        expect(canOfferHome({...wallet,buildSpent:1})).toBe(false);
        markHomeToast();
        expect(canOfferHome(wallet)).toBe(false);
        localStorage.setItem('tg_world_home_toast','');
        markWorldVisited();
        expect(canOfferHome(wallet)).toBe(false);
    });
    it('respects previous opt-outs and blocked storage', () => {
        localStorage.setItem('tg_world_home_invite','true');
        expect(canOfferHome(wallet)).toBe(false);
        vi.stubGlobal('localStorage',null);
        expect(canOfferHome(wallet)).toBe(false);
        expect(() => scheduleIdeaHint('a', vi.fn())()).not.toThrow();
    });
    it('uses real cards from both catalogues', () => {
        expect(pickIdea(()=>0).effort).toBe('simple');
        expect(pickIdea(()=>0.99999).effort).toBe('complex');
    });
    it('counts only visible time and resumes after leaving the map', () => {
        const deliver = vi.fn();
        const leave = scheduleIdeaHint('home', deliver);
        vi.advanceTimersByTime(20000);
        Object.assign(document,{hidden:true});
        document.dispatchEvent(new Event('visibilitychange'));
        vi.advanceTimersByTime(IDEAS_DELAY);
        expect(deliver).not.toHaveBeenCalled();
        Object.assign(document,{hidden:false});
        document.dispatchEvent(new Event('visibilitychange'));
        vi.advanceTimersByTime(30000);
        leave();
        vi.advanceTimersByTime(IDEAS_DELAY);
        const stop = scheduleIdeaHint('home',deliver);
        vi.advanceTimersByTime(39999);
        expect(deliver).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(deliver).toHaveBeenCalledTimes(1);
        stop();
    });
    it('does not repeat an invitation seen in another tab or after visiting Ideas', () => {
        const deliver = vi.fn();
        const leave = scheduleIdeaHint('home',deliver);
        localStorage.setItem('home','0');
        vi.advanceTimersByTime(IDEAS_DELAY);
        leave();
        const stop = scheduleIdeaHint('home', deliver);
        vi.advanceTimersByTime(IDEAS_DELAY);
        stop();
        expect(deliver).not.toHaveBeenCalled();
    });
});
