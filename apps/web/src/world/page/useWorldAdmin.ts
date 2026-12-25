import { useEffect, useState } from 'react';
import type { WorldAdminRemover, WorldAdminUser, WorldPerfReportRow } from '@typeguru/contracts';
import { worldAdminAllow, worldAdminBan, worldAdminBans, worldAdminClearBlocks, worldAdminRemovals, worldAdminRestore, worldAdminUsers } from '../../api';

export type WorldAdminActions = ReturnType<typeof useWorldAdmin>;

/** what the administrator's window knows and does: the people found, the banned, those who removed blocks round a place, and the actions on them */
export function useWorldAdmin(place: { x: number; z: number } | null, onChanged: () => void) {
    const [query, setQuery] = useState('');
    const [found, setFound] = useState<WorldAdminUser[]>([]);
    const [bans, setBans] = useState<WorldAdminUser[] | null>(null);
    // D157: the lag reports people sent (the newest 100)
    const [reports, setReports] = useState<WorldPerfReportRow[] | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(false);
    // D209: the "delete all their blocks" button asks first (how many blocks), runs only on the second click, never by itself
    const [clearing, setClearing] = useState<{ id: string; blocks: number; removed: number; kept: number; running: boolean } | null>(null);
    const [removers, setRemovers] = useState<WorldAdminRemover[] | null>(null);
    const [putBack, setPutBack] = useState<{ id: string | null; restored: number; left: number } | null>(null);
    const loadRemovers = (at: { x: number; z: number }) => worldAdminRemovals(at.x, at.z).then((r) => r.people);
    useEffect(() => {
        setRemovers(null);
        setPutBack(null);
        if (!place) return;
        let stale = false;
        loadRemovers(place).then((list) => !stale && setRemovers(list), () => !stale && setError(true));
        return () => { stale = true; };
    }, [place]);

    useEffect(() => {
        const q = query.trim();
        if (!q) {
            setFound([]);
            return;
        }
        let stale = false;
        const timer = setTimeout(() => {
            worldAdminUsers(q)
                .then((r) => !stale && setFound(r.users))
                .catch(() => !stale && setError(true));
        }, 250);
        return () => {
            stale = true;
            clearTimeout(timer);
        };
    }, [query]);

    const loadBans = () =>
        worldAdminBans()
            .then((r) => setBans(r.users))
            .catch(() => setError(true));

    const change = async (u: { id: string }, banned: boolean) => {
        setBusy(true);
        setError(false);
        try {
            await worldAdminBan(u.id, banned);
            setRemovers((list) => list && list.map((x) => (x.id === u.id ? { ...x, banned } : x)));
            setFound((list) => list.map((x) => (x.id === u.id ? { ...x, banned, since: banned ? new Date().toISOString() : undefined } : x)));
            if (bans) await loadBans();
        } catch {
            setError(true);
        } finally {
            setBusy(false);
        }
    };

    /** everything the person removed of others' blocks, anywhere in the world; of a deleted account, only round this place */
    const restoreAll = async (r: WorldAdminRemover) => {
        if (!place) return;
        setBusy(true);
        setError(false);
        const total = { id: r.id, restored: 0, left: 0 };
        try {
            let before: number | undefined;
            for (let i = 0; i < 50; i++) {
                const step = await worldAdminRestore({ userId: r.id, ...(r.id === null ? { at: [place.x, place.z] as [number, number] } : {}), ...(before ? { before } : {}) });
                total.restored += step.restored;
                total.left += step.left;
                if (!step.next) break;
                before = step.next;
            }
            setRemovers(await loadRemovers(place));
        } catch {
            setError(true);
        } finally {
            setPutBack(total);
            setBusy(false);
            onChanged();
        }
    };
    const allow = async (id: string) => {
        setBusy(true);
        setError(false);
        try {
            await worldAdminAllow(id);
            setRemovers((list) => list && list.map((x) => (x.id === id ? { ...x, paused: false } : x)));
            setFound((list) => list.map((x) => (x.id === id ? { ...x, paused: false } : x)));
            if (bans) await loadBans();
        } catch {
            setError(true);
        } finally {
            setBusy(false);
        }
    };

    const askClear = async (u: WorldAdminUser) => {
        setBusy(true);
        setError(false);
        try {
            const r = await worldAdminClearBlocks(u.id, true);
            setClearing({ id: u.id, blocks: r.blocks, removed: 0, kept: 0, running: false });
        } catch {
            setError(true);
        } finally {
            setBusy(false);
        }
    };

    // steps of up to 500 blocks until a step removes nothing (blocks that hold up other people's stay)
    const runClear = async (u: WorldAdminUser) => {
        setBusy(true);
        setError(false);
        let removed = 0;
        let kept = 0;
        try {
            let after: { y: number; id: number } | undefined;
            for (let i = 0; i < 400; i++) {
                const r = await worldAdminClearBlocks(u.id, false, after);
                removed += r.removed;
                kept += r.kept;
                setClearing({ id: u.id, blocks: r.blocks, removed, kept, running: true });
                if (!r.next) break;
                after = r.next;
            }
            setClearing((c) => c && { ...c, running: false });
        } catch {
            setError(true);
            setClearing((c) => c && { ...c, running: false });
        } finally {
            setBusy(false);
        }
    };
    return { query, setQuery, found, bans, setBans, loadBans, reports, setReports, busy, error, setError, clearing, setClearing, removers, putBack, change, restoreAll, allow, askClear, runClear };
}
