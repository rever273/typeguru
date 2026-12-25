import { useEffect, useRef, useState, type RefObject } from 'react';
import type { CommunityStatus } from '@typeguru/contracts';
import { WORLD } from '@typeguru/core';
import { fetchCommunity, fetchCommunityLand } from '../../api';
import { setSharedLand } from '../communityView';
import type { WorldEngine } from '../engine';
import type { WorldListeners } from './useWorldEngine';

/** what everybody shares on the map, drawn over it in the page and moved with the view: the builders of this moment and the monument */

/** the names over the newest blocks of other people */
export function useActivityNames(engineRef: RefObject<WorldEngine | null>, { placeActivity, showActivity }: Pick<WorldListeners, 'placeActivity' | 'showActivity'>) {
    // other people building right now: their new blocks flash in the engine and their name floats over the newest one for a few seconds
    const activityLayer = useRef<HTMLDivElement>(null);
    const activity = useRef(new Map<string, { el: HTMLSpanElement; at: [number, number, number]; timer: ReturnType<typeof setTimeout> }>());
    placeActivity.current = () => {
        for (const a of activity.current.values()) {
            const p = engineRef.current?.screenOf(a.at[0], a.at[1] + 1.4, a.at[2]);
            a.el.style.display = p ? '' : 'none';
            if (p) a.el.style.transform = `translate(${Math.round(p.left)}px, ${Math.round(p.top)}px) translate(-50%, -100%)`;
        }
    };
    showActivity.current = (c) => {
        const engine = engineRef.current;
        const layer = activityLayer.current;
        // a burst too big for one answer reloads the map instead: nothing to point at
        if (!engine || !layer || !c.who || c.more) return;
        const byRevision = new Map(c.changes.map((ch) => [ch[0], ch]));
        for (const [revision, name] of c.who) {
            const ch = byRevision.get(revision);
            // only a block this page draws (its chunk is loaded) and that still stands
            if (!ch || !engine.has(ch[2], ch[3], ch[4])) continue;
            engine.flash({ x: ch[2], y: ch[3], z: ch[4] });
            if (!name) continue;
            const known = activity.current.get(name);
            if (known) clearTimeout(known.timer);
            const el = known?.el ?? document.createElement('span');
            if (!known) {
                el.className = 'world-activity-name';
                el.textContent = name;
                layer.appendChild(el);
            } else {
                // a new block of the same person: the label moves there and starts its life again
                el.style.animation = 'none';
                void el.offsetWidth;
                el.style.animation = '';
            }
            const timer = setTimeout(() => {
                el.remove();
                activity.current.delete(name);
            }, 7000);
            activity.current.set(name, { el, at: [ch[2], ch[3], ch[4]], timer });
        }
        placeActivity.current();
    };
    useEffect(
        () => () => {
            for (const a of activity.current.values()) clearTimeout(a.timer);
            activity.current.clear();
        },
        [],
    );
    return { activityLayer };
}

export function useSharedMonument(engineRef: RefObject<WorldEngine | null>, { placeMonument, reservedRuns, activeZone }: Pick<WorldListeners, 'placeMonument' | 'reservedRuns' | 'activeZone'>) {
    // D168: the shared monument being built, with its progress in a floating frame above it (refreshed every minute while open)
    const [monumentNow, setMonumentNow] = useState<CommunityStatus['active']>(null);
    const monumentLabel = useRef<HTMLDivElement>(null);
    placeMonument.current = () => {
        const el = monumentLabel.current;
        const at = monumentNow && engineRef.current?.screenOf(monumentNow.centre[0], WORLD.maxY + 4, monumentNow.centre[1]);
        if (!el) return;
        el.style.display = at ? '' : 'none';
        if (at) el.style.transform = `translate(${Math.round(at.left)}px, ${Math.round(at.top)}px) translate(-50%, -100%)`;
    };
    useEffect(() => {
        let off = false;
        let reading = false;
        let outlined: string | null | undefined;
        const read = async () => {
            if (reading || document.visibilityState === 'hidden') return;
            reading = true;
            try {
                const status = await fetchCommunity();
                if (off) return;
                setMonumentNow(status.active);
                const active = status.active?.slug ?? null;
                activeZone.current = status.active?.zone ?? null;
                engineRef.current?.setMachineZone(activeZone.current);
                if (outlined === active) return;
                const land = await fetchCommunityLand();
                if (off) return;
                outlined = active;
                reservedRuns.current = land.runs;
                setSharedLand(land);
                engineRef.current?.setReserved(land.runs);
                engineRef.current?.constructionFromNewest();
            } catch { /* retry on the next refresh */ }
            finally { reading = false; }
        };
        void read();
        const timer = setInterval(read, 60_000);
        document.addEventListener('visibilitychange', read);
        return () => {
            off = true;
            clearInterval(timer);
            document.removeEventListener('visibilitychange', read);
        };
    }, []);
    useEffect(() => placeMonument.current(), [monumentNow]);
    return { monumentNow, monumentLabel };
}
