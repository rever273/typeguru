import { useTranslation } from 'react-i18next';
import type { WorldAdminRemover, WorldAdminUser, WorldPerfReportRow } from '@typeguru/contracts';
import { currentLocale } from '../../i18n';
import type { WorldAdminActions } from './useWorldAdmin';

/** the rows of the administrator's window: a person who removed blocks, an account or guest, a lag report */

const fmt = (n: number) => n.toLocaleString(currentLocale());
const at = (iso: string) => new Date(iso).toLocaleString(currentLocale(), { dateStyle: 'medium', timeStyle: 'short' });

/** D209: the question before all blocks of a person are deleted, and how far that is */
function ClearQuestion({ u, actions: { clearing, setClearing, busy, runClear } }: { u: WorldAdminUser; actions: WorldAdminActions }) {
    const { t } = useTranslation();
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
}

function AllowButton({ u, actions: { busy, allow } }: { u: { id: string | null; paused?: boolean }; actions: WorldAdminActions }) {
    const { t } = useTranslation();
    if (!u.paused || u.id === null) return null;
    return (
        <button type="button" className="btn" disabled={busy} title={t('world.admin.pausedHint')} onClick={() => void allow(u.id!)}>
            <i className="pi pi-check" aria-hidden="true" /> {t('world.admin.allow')}
        </button>
    );
}

function BanButton({ u, actions: { busy, change } }: { u: { id: string; banned: boolean; admin?: boolean }; actions: WorldAdminActions }) {
    const { t } = useTranslation();
    return (
        <button type="button" className={`btn ${u.banned ? '' : 'btn-danger'}`} disabled={busy || (u.admin && !u.banned)} title={u.admin ? t('world.admin.isAdmin') : undefined} onClick={() => void change(u, !u.banned)}>
            <i className={`pi ${u.banned ? 'pi-check-circle' : 'pi-ban'}`} aria-hidden="true" /> {t(u.banned ? 'world.admin.unban' : 'world.admin.ban')}
        </button>
    );
}

export function RemoverRow({ r, actions }: { r: WorldAdminRemover; actions: WorldAdminActions }) {
    const { t } = useTranslation();
    const { busy, putBack, restoreAll } = actions;
    return (
        <li className="world-admin-row">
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
            <AllowButton u={r} actions={actions} />
            {r.id !== null && <BanButton u={{ id: r.id, banned: r.banned, admin: r.admin }} actions={actions} />}
        </li>
    );
}

export function UserRow({ u, actions }: { u: WorldAdminUser; actions: WorldAdminActions }) {
    const { t } = useTranslation();
    const { busy, askClear } = actions;
    return (
        <li className="world-admin-row">
            <span className="world-admin-name">
                <strong>{u.name || '—'}</strong>
                <span className="muted">
                    {u.guest && <>{t('world.admin.guest')} · </>}
                    {t('world.admin.built', { n: fmt(u.built) })}
                    {u.since && <> · {t('world.admin.since', { date: new Date(u.since).toLocaleDateString(currentLocale()) })}</>}
                    {u.paused && <> · {t('world.admin.paused')}</>}
                </span>
                <ClearQuestion u={u} actions={actions} />
            </span>
            <AllowButton u={u} actions={actions} />
            <button type="button" className="btn" disabled={busy || !u.built || u.admin} title={u.admin ? t('world.admin.isAdmin') : undefined} onClick={() => void askClear(u)}>
                <i className="pi pi-trash" aria-hidden="true" /> {t('world.admin.clear')}
            </button>
            <BanButton u={u} actions={actions} />
        </li>
    );
}

/** D157: a lag report somebody sent */
export function ReportRow({ r }: { r: WorldPerfReportRow }) {
    const { t } = useTranslation();
    const p = r.report;
    // the slowest request the report remembers, with the server's own share of it
    const worst = p?.requests.reduce<(typeof p.requests)[number] | null>((a, b) => (!a || b.ms > a.ms ? b : a), null);
    return (
        <li className="world-admin-report">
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
}
