import { useEffect, useMemo, useRef, useState } from 'react';
import { CARE, WORLD_GUEST_BUILD_LIMIT } from '@typeguru/core';
import type { WorldState } from '@typeguru/contracts';
import { addPlacement, allowedGroup, chooseDaily, localDay, removePlacement, restoreDaily, rules, type Daily } from './dailyProgress';
import { matchesGroup } from './blockGroups';
import { inActiveCommunity } from '../communityView';
import type { SyncBlock } from '../sync';

const scenario = import.meta.env.DEV ? new URLSearchParams(location.search).get('goalPreview') : null;
export const previewDaily = scenario === 'daily-path' || scenario === 'daily-last-slot' || scenario === 'daily-done';
function previewState(): Daily {
    const rule = rules.find(r => r.id === (scenario === 'daily-last-slot' ? 'garden-1' : 'path-5'))!;
    const n = scenario === 'daily-last-slot' ? 0 : scenario === 'daily-done' ? 4 : 2;
    return { day: localDay(), rule, others: [], folded: false, done: false,
        blocks: Array.from({ length: n }, (_, x) => ({ x, y: 1, z: 0, id: x+1, type: 'sidewalk' })) };
}

export function useDailyTask(state: WorldState | null, viewer: string | null | undefined, admin: boolean, celebrate: (b?: SyncBlock) => void,
    /** D226: is a shared building being built that this person takes part in (undefined: not known yet) */
    shared: boolean | undefined) {
    const [task, setTask] = useState<Daily>();
    const current = useRef<Daily | undefined>(undefined);
    const key = useRef('');
    const enabled = !!state?.canEdit && state.mode !== 'read_only' && !admin;
    const slots = previewDaily ? (scenario === 'daily-last-slot' ? 1 : 15)
        : state?.signedIn ? Infinity : WORLD_GUEST_BUILD_LIMIT - (state?.wallet.built ?? 0);
    const balance = previewDaily ? 500 : state?.wallet.balance ?? 0;
    const newcomer = !state?.signedIn || state.wallet.built < CARE.landUntil;
    const who = useMemo(() => ({ newcomer, community: shared === true }), [newcomer, shared]);
    const known = previewDaily || shared !== undefined;
    const resources = useRef({ balance, slots, who, known });
    resources.current = { balance, slots, who, known };
    const refreshDay = useRef<(() => void) | undefined>(undefined);
    const save = (next: Daily | undefined) => {
        current.current = next;
        setTask(next);
        if (!key.current || !next) return;
        try { localStorage.setItem(key.current, JSON.stringify(next)); } catch { key.current = ''; }
    };
    const read = () => {
        if (key.current) {
            try { return restoreDaily(localStorage.getItem(key.current)) ?? current.current; } catch { key.current = ''; }
        }
        return current.current;
    };
    useEffect(() => {
        if (previewDaily) { save(previewState()); return; }
        if (!enabled || viewer === undefined) return;
        let active = true;
        let timer: number | undefined;
        let ready = false;
        const refresh = () => {
            if (!ready || !active) return;
            let prev = read();
            const today = localDay();
            // Local testing starts the new carousel once with a clean checklist. Never reset production data.
            if (import.meta.env.DEV && !scenario && prev?.day === today && !prev.others && key.current
                && ['localhost', '127.0.0.1'].includes(location.hostname)) {
                try {
                    if (!localStorage.getItem('tg_daily_cycle_started')) {
                        localStorage.setItem('tg_daily_cycle_started', '1');
                        localStorage.removeItem(key.current);
                        prev = undefined;
                    }
                } catch { /* optional local reset */ }
            }
            const { balance, slots, who, known } = resources.current;
            // a task this person should not have (the shared building is finished, or it is not for a newcomer and not begun) is replaced
            const wrong = known && prev?.day === today && !prev.done && !allowedGroup(prev.rule.group, who) && (prev.rule.group === 'community' || !prev.blocks.length);
            if (wrong) save(chooseDaily(key.current, today, balance, slots, undefined, who));
            else if (prev?.day === today) {
                current.current = prev;
                setTask(prev);
            } else if (known) save(chooseDaily(key.current, today, balance, slots, prev, who));
            const midnight = new Date();
            midnight.setHours(24,0,0,0);
            window.clearTimeout(timer);
            timer = window.setTimeout(refresh, Math.max(1, midnight.getTime() - Date.now()));
        };
        const sync = (e: StorageEvent) => { if (e.key === key.current) refresh(); };
        const init = (tag?: string | null) => {
            if (!active) return;
            key.current = tag ? 'tg_daily_v1.' + tag : '';
            ready = true;
            refresh();
        };
        init(viewer === 'visitor' ? null : viewer);
        refreshDay.current = refresh;
        document.addEventListener('visibilitychange', refresh);
        window.addEventListener('storage', sync);
        return () => {
            active = false;
            refreshDay.current = undefined;
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', refresh);
            window.removeEventListener('storage', sync);
            key.current = '';
            current.current = undefined;
            setTask(undefined);
        };
    }, [enabled, viewer]);

    useEffect(() => {
        if (!current.current && balance > 0 && slots > 0) refreshDay.current?.();
    }, [balance, slots]);
    useEffect(() => { refreshDay.current?.(); }, [who, known]);

    const change = (transform: (prev: Daily) => Daily, block?: SyncBlock) => {
        const prev = read();
        if (!prev || prev.day !== localDay()) return;
        const next = transform(prev);
        if (next === prev) return;
        save(next);
        if (!prev.done && next.done && !document.hidden) celebrate(block);
    };
    const alternative = useMemo(() => task && !task.done && chooseDaily(key.current, task.day, balance, slots, task, who),
        [task, balance, slots, who]);
    return {
        task: enabled || previewDaily ? task : undefined,
        capture: () => current.current,
        placed: (b: SyncBlock, before: Daily | undefined, gone: (p: Daily['blocks'][number]) => boolean) => {
            if (previewDaily || !before || before.done || !matchesGroup(b.type, before.rule.group)) return;
            if (before.rule.group === 'community' && !inActiveCommunity(b.x, b.z)) return;
            if (current.current?.day === before.day && current.current.rule.id === before.rule.id)
                change(s => s.rule.id === before.rule.id && !s.done
                    ? addPlacement({ ...s, blocks: s.blocks.filter(p => !gone(p)) }, b) : s, b);
        },
        removed: (id: number) => {
            if (!previewDaily && (current.current?.blocks.some(b => b.id === id)
                || current.current?.others?.some(o => o.blocks.some(b => b.id === id)))) change(s => removePlacement(s,id));
        },
        toggle: () => change(s => ({ ...s, folded: !s.folded })),
        swap: alternative ? () => change(s => chooseDaily(key.current, s.day, balance, slots, s, who) ?? s) : undefined,
        reset: () => { if (previewDaily) save(previewState()); },
        finish: () => { if (previewDaily) change(s => ({ ...s, done: true, folded: true, blocks: [] })); },
    };
}
