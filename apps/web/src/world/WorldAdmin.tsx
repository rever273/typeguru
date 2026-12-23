import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { WorldAdminRemover, WorldAdminUser, WorldPerfReportRow } from '@typeguru/contracts';
import { worldAdminAllow, worldAdminBan, worldAdminBans, worldAdminRemovals, worldAdminRestore, worldAdminClearBlocks, worldAdminReports, worldAdminUsers } from '../api';
import { currentLocale } from '../i18n';

/**
 * D151: the administrator's ban window of TypeWorld. A name typed here shows the matching accounts (the busiest builders first); a banned
 * account keeps looking at the world but can no longer build or remove. The list of banned accounts opens with its own button.
 */
export function WorldAdmin({ place, onChanged, onClose }: {
    /** D226: the column of the last click on the map while this window is open: who removed other people's blocks round it */
    place: { x: number; z: number } | null;
    onChanged: () => void;
    onClose: () => void;
}) {
    const { t } = useTranslation();
    const [query, setQuery] = useState('');
    const [found, setFound] = useState<WorldAdminUser[]>([]);
    const [bans, setBans] = useState<WorldAdminUser[] | null>(null);
    // D157: the lag reports people sent (the newest 100)
    const [reports, setReports] = useState<WorldPerfReportRow[] | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(false);
    // D209: the "delete all their blocks" button asks first (how many blocks), runs only on the second click, never by itself
    const [clearing, setClearing] = useState<{ id: string; blocks: number; removed: number; kept: number; running: boolean } | null>(null);
    const fmt = (n: number) => n.toLocaleString(currentLocale());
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

    const clearBox = (u: WorldAdminUser) => {
        if (clearing?.id !== u.id) return null;
        const done = !clearing.running && clearing.removed > 0;
        return (
            <span className="world-admin-clear" role="group" aria-label={t('world.admin.clear')}>
                {done || (!clearing.running && !clearing.blocks) ? (
                    <span>{t('world.admin.clearDone', { n: fmt(clearing.removed), kept: fmt(clearing.kept) })}</span>
                ) : (
                    <>
                        <span>{t('world.admin.clearAsk', { n: fmt(clearing.blocks), name: u.name || '—' })}</span>
                        <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void runClear(u)}>
                            <i className="pi pi-trash" aria-hidden="true" /> {t('world.admin.clearYes')}
                        </button>
                        <button type="button" className="btn" disabled={busy} onClick={() => setClearing(null)}>
                            {t('world.admin.clearNo')}
                        </button>
                    </>
                )}
            </span>
        );
    };

    const allowButton = (u: { id: string | null; paused?: boolean }) =>
        u.paused && u.id !== null ? (
            <button type="button" className="btn" disabled={busy} title={t('world.admin.pausedHint')} onClick={() => void allow(u.id!)}>
                <i className="pi pi-check" aria-hidden="true" /> {t('world.admin.allow')}
            </button>
        ) : null;
    const banButton = (u: { id: string; banned: boolean; admin?: boolean }) => (
        <button type="button" className={`btn ${u.banned ? '' : 'btn-danger'}`} disabled={busy || (u.admin && !u.banned)} title={u.admin ? t('world.admin.isAdmin') : undefined} onClick={() => void change(u, !u.banned)}>
            <i className={`pi ${u.banned ? 'pi-check-circle' : 'pi-ban'}`} aria-hidden="true" /> {t(u.banned ? 'world.admin.unban' : 'world.admin.ban')}
        </button>
    );
    const at = (iso: string) => new Date(iso).toLocaleString(currentLocale(), { dateStyle: 'medium', timeStyle: 'short' });
    const remover = (r: WorldAdminRemover) => (
        <li key={r.id ?? 'gone'} className="world-admin-row">
            <span className="world-admin-name">
                <strong>{r.name || t('world.admin.deleted')}</strong>
                <span className="muted">
                    {t('world.admin.removedLine', { n: fmt(r.removed), holes: fmt(r.holes) })} · {r.first === r.last ? at(r.last) : `${at(r.first)} – ${at(r.last)}`} · {t('world.admin.built', { n: fmt(r.built) })}
                    {r.paused && <> · {t('world.admin.paused')}</>}
                </span>
                {putBack?.id === r.id && <span>{t('world.admin.putBackDone', { n: fmt(putBack.restored), left: fmt(putBack.left) })}</span>}
            </span>
            <button type="button" className="btn" disabled={busy || (!r.holes && r.id === null)} onClick={() => void restoreAll(r)}>
                <i className="pi pi-undo" aria-hidden="true" /> {t(r.id === null ? 'world.admin.putBackHere' : 'world.admin.putBack')}
            </button>
            {allowButton(r)}
            {r.id !== null && banButton({ id: r.id, banned: r.banned, admin: r.admin })}
        </li>
    );

    const row = (u: WorldAdminUser) => (
        <li key={u.id} className="world-admin-row">
            <span className="world-admin-name">
                <strong>{u.name || '—'}</strong>
                <span className="muted">
                    {u.guest && <>{t('world.admin.guest')} · </>}
                    {t('world.admin.built', { n: fmt(u.built) })}
                    {u.since && <> · {t('world.admin.since', { date: new Date(u.since).toLocaleDateString(currentLocale()) })}</>}
                    {u.paused && <> · {t('world.admin.paused')}</>}
                </span>
                {clearBox(u)}
            </span>
            {allowButton(u)}
            <button type="button" className="btn" disabled={busy || !u.built || u.admin} title={u.admin ? t('world.admin.isAdmin') : undefined} onClick={() => void askClear(u)}>
                <i className="pi pi-trash" aria-hidden="true" /> {t('world.admin.clear')}
            </button>
            {banButton(u)}
        </li>
    );

    const reportRow = (r: WorldPerfReportRow) => {
        const p = r.report;
        // the slowest request the report remembers, with the server's own share of it
        const worst = p?.requests.reduce<(typeof p.requests)[number] | null>((a, b) => (!a || b.ms > a.ms ? b : a), null);
        return (
            <li key={r.id} className="world-admin-report">
                <span className="world-admin-name">
                    <strong>
                        {r.id} · {r.name || t(r.kind === 'guest' ? 'world.admin.guest' : 'world.admin.visitor')}
                    </strong>
                    <span className="muted">
                        {new Date(r.at).toLocaleString(currentLocale())} · {r.country ?? '?'} · {r.colo ?? '?'}
                    </span>
                    {p && (
                        <span>
                            {t('world.admin.reportLine', { p50: fmt(p.frameP50), p90: fmt(p.frameP90), rebuild: fmt(p.rebuildMax) })}
                            {worst && <> · {t('world.admin.reportWorst', { route: worst.route, ms: fmt(worst.ms), server: worst.app === undefined ? '?' : fmt(worst.app) })}</>}
                            {' · '}
                            {p.gpu || '?'}
                            {p.software && ' (software)'}
                        </span>
                    )}
                </span>
                {p && (
                    <details>
                        <summary>{t('world.admin.reportAll')}</summary>
                        <pre>{JSON.stringify(p, null, 1)}</pre>
                    </details>
                )}
            </li>
        );
    };

    return (
        <div className="world-admin" role="dialog" aria-label={t('world.admin.title')}>
            <div className="world-admin-head">
                <strong>
                    <i className="pi pi-shield" aria-hidden="true" /> {t('world.admin.title')}
                </strong>
                <button type="button" className="world-notice-close" onClick={onClose} aria-label={t('world.close')}>
                    ×
                </button>
            </div>
            <strong>{place ? t('world.admin.place', { x: place.x, z: place.z }) : t('world.admin.placeTitle')}</strong>
            <p className="muted">{t('world.admin.placeHint')}</p>
            {place && removers && (
                <ul className="world-admin-list" aria-label={t('world.admin.placeTitle')}>
                    {removers.length ? removers.map(remover) : <li className="muted">{t('world.admin.placeNobody')}</li>}
                </ul>
            )}
            <p className="muted">{t('world.admin.lead')}</p>
            <input
                className="world-search"
                type="search"
                value={query}
                autoFocus
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('world.admin.search')}
                aria-label={t('world.admin.search')}
            />
            {query.trim() && (
                <ul className="world-admin-list" aria-label={t('world.admin.found')}>
                    {found.length ? found.map(row) : <li className="muted">{t('world.admin.noMatch')}</li>}
                </ul>
            )}
            <button
                type="button"
                className="btn"
                onClick={() => {
                    if (bans) setBans(null);
                    else void loadBans();
                }}
                aria-expanded={bans !== null}
            >
                <i className="pi pi-list" aria-hidden="true" /> {t(bans ? 'world.admin.hideBanned' : 'world.admin.showBanned')}
            </button>
            {bans && (
                <ul className="world-admin-list" aria-label={t('world.admin.banned')}>
                    {bans.length ? bans.map(row) : <li className="muted">{t('world.admin.noBans')}</li>}
                </ul>
            )}
            <button
                type="button"
                className="btn"
                onClick={() => {
                    if (reports) setReports(null);
                    else
                        worldAdminReports()
                            .then((r) => setReports(r.reports))
                            .catch(() => setError(true));
                }}
                aria-expanded={reports !== null}
            >
                <i className="pi pi-exclamation-triangle" aria-hidden="true" /> {t(reports ? 'world.admin.hideReports' : 'world.admin.showReports')}
            </button>
            {reports && (
                <ul className="world-admin-list" aria-label={t('world.admin.reports')}>
                    {reports.length ? reports.map(reportRow) : <li className="muted">{t('world.admin.noReports')}</li>}
                </ul>
            )}
            {error && <p className="world-admin-error">{t('world.errors.generic')}</p>}
        </div>
    );
}
