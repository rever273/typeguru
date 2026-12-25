import { useEffect, useRef, useState, type RefObject } from 'react';
import { reportHomeVisit, worldPresence } from '../../api';
import type { WorldEngine } from '../engine';
import { visitDay } from '../walkers';
import { seedOf } from '../worldPageConfig';

/** the heartbeat of the open page: how many people are here (the crowd in the engine follows it), and the visits of homes it reports */
export function useWorldPresence(engineRef: RefObject<WorldEngine | null>) {
    // people online: a heartbeat of this open page once a minute while the tab is visible. The id is random, kept only in this
    // tab's sessionStorage so a reload is the same page (not a second one for 150 seconds); its last two hex digits are the look code
    const [online, setOnline] = useState<number | null>(null);
    const refreshCrowd = useRef<() => void>(() => {});
    const onlineRef = useRef<Awaited<ReturnType<typeof worldPresence>>>({ online: 0 });
    const recordHomeVisit = useRef<(key: string) => void>(() => {});
    useEffect(() => {
        const look = (seedOf() % 100).toString(16).padStart(2, '0');
        let kept: string | null = null;
        try { kept = sessionStorage.getItem('tg_world_viewer'); } catch { /* storage off */ }
        const viewer = kept && /^[0-9a-f]{24}$/.test(kept.slice(0, 24)) && kept.length === 26 ? kept.slice(0, 24) + look
            : Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('') + look;
        try { sessionStorage.setItem('tg_world_viewer', viewer); } catch { /* storage off */ }
        let off = false;
        const visits = new Map<string, { day: number; attempts: number; sending: boolean }>();
        const sendVisit = async (key: string, visit: { day: number; attempts: number; sending: boolean }, afterHeartbeat: boolean) => {
            if (visit.sending) return;
            if (visit.day !== visitDay(Date.now())) {
                visits.delete(key);
                return;
            }
            visit.sending = true;
            visit.attempts++;
            try {
                const result = await reportHomeVisit(key, viewer);
                if ((result.counted || afterHeartbeat) && visits.get(key) === visit) visits.delete(key);
            } catch {
                if (visit.attempts >= 3 && visits.get(key) === visit) visits.delete(key);
            } finally {
                visit.sending = false;
            }
        };
        recordHomeVisit.current = (key) => {
            const visit = { day: visitDay(Date.now()), attempts: 0, sending: false };
            visits.set(key, visit);
            void sendVisit(key, visit, false);
        };
        const clearVisits = () => visits.clear();
        const beat = () => {
            if (document.visibilityState === 'hidden') return;
            worldPresence(viewer).then((r) => {
                if (off) return;
                onlineRef.current = r;
                engineRef.current?.setOnline(r);
                setOnline(r.online);
                for (const [key, visit] of visits) void sendVisit(key, visit, true);
            }).catch(() => {});
        };
        refreshCrowd.current = beat;
        beat();
        const timer = window.setInterval(beat, 60_000);
        document.addEventListener('visibilitychange', beat);
        window.addEventListener('tg:auth', clearVisits);
        return () => {
            off = true;
            clearVisits();
            recordHomeVisit.current = () => {};
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', beat);
            window.removeEventListener('tg:auth', clearVisits);
        };
    }, []);
    return { online, onlineRef, refreshCrowd, recordHomeVisit };
}
