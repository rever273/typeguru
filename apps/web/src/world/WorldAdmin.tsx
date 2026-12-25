import { useTranslation } from 'react-i18next';
import { worldAdminReports } from '../api';
import { useWorldAdmin } from './page/useWorldAdmin';
import { RemoverRow, ReportRow, UserRow } from './page/WorldAdminRows';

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
    const actions = useWorldAdmin(place, onChanged);
    const { query, setQuery, found, bans, setBans, loadBans, reports, setReports, setError, removers, error } = actions;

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
                    {removers.length ? removers.map((r) => <RemoverRow key={r.id ?? 'gone'} r={r} actions={actions} />) : <li className="muted">{t('world.admin.placeNobody')}</li>}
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
                    {found.length ? found.map((u) => <UserRow key={u.id} u={u} actions={actions} />) : <li className="muted">{t('world.admin.noMatch')}</li>}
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
                    {bans.length ? bans.map((u) => <UserRow key={u.id} u={u} actions={actions} />) : <li className="muted">{t('world.admin.noBans')}</li>}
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
                    {reports.length ? reports.map((r) => <ReportRow key={r.id} r={r} />) : <li className="muted">{t('world.admin.noReports')}</li>}
                </ul>
            )}
            {error && <p className="world-admin-error">{t('world.errors.generic')}</p>}
        </div>
    );
}
