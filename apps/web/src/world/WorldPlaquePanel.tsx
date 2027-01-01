import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { WorldHomePlaque } from '@typeguru/contracts';
import { fetchHomePlaque } from '../api';
import { currentLocale } from '../i18n';

/**
 * TG_013 stage 7: what a home's plaque shows to anybody: a display name where the leaderboard would show one (otherwise a generic plaque),
 * the day the home was finished and, only with the owner's consent, typing highlights. Read-only: it never changes ownership or the world.
 */
export function WorldPlaquePanel({ homeKey, onGo, onCopy, onClose }: { homeKey: string; onGo: (p: WorldHomePlaque) => void; onCopy: (key: string) => void; onClose: () => void }) {
    const { t, i18n } = useTranslation();
    const [plaque, setPlaque] = useState<WorldHomePlaque | 'gone' | null>(null);
    useEffect(() => {
        let stale = false;
        setPlaque(null);
        fetchHomePlaque(homeKey)
            .then((p) => !stale && setPlaque(p))
            .catch(() => !stale && setPlaque('gone'));
        return () => {
            stale = true;
        };
    }, [homeKey]);
    const date = (iso: string) => new Date(iso).toLocaleDateString(i18n.language, { year: 'numeric', month: 'long', day: 'numeric' });
    return (
        <div className="world-guide world-plaque-panel" role="dialog" aria-label={t('world.plaque.title')}>
            <div className="world-guide-head">
                <strong>{t('world.plaque.title')}</strong>
                <button type="button" className="btn" onClick={onClose} aria-label={t('world.close')}>
                    <i className="pi pi-times" aria-hidden="true" />
                </button>
            </div>
            {plaque === null && <p className="muted">{t('world.plaque.loading')}</p>}
            {plaque === 'gone' && <p>{t('world.plaque.gone')}</p>}
            {plaque && plaque !== 'gone' && (
                <>
                    <p>
                        <strong>{plaque.name ? t('world.plaque.homeOf', { name: plaque.name }) : t('world.plaque.generic')}</strong>
                    </p>
                    <p className="muted">{t('world.plaque.finished', { date: date(plaque.completedAt) })}</p>
                    {plaque.guests && (plaque.guests.today > 0 || plaque.guests.total > 0) && (
                        <p>
                            <i className="pi pi-users" aria-hidden="true" /> {t('world.plaque.guests', { today: plaque.guests.today.toLocaleString(currentLocale()), total: plaque.guests.total.toLocaleString(currentLocale()) })}
                        </p>
                    )}
                    {plaque.letters > 0 && (
                        <p>
                            <i className="pi pi-book" aria-hidden="true" /> {t('world.plaque.letters', { n: plaque.letters.toLocaleString(currentLocale()) })}
                        </p>
                    )}
                    {plaque.stats && (
                        <ul className="world-try-lines">
                            <li>{t('world.plaque.chars', { n: plaque.stats.chars.toLocaleString(currentLocale()) })}</li>
                            {plaque.stats.wpm !== null && <li>{t('world.plaque.wpm', { n: plaque.stats.wpm })}</li>}
                            {plaque.stats.accuracy !== null && <li>{t('world.plaque.accuracy', { n: plaque.stats.accuracy })}</li>}
                            {plaque.stats.level !== null && <li>{t('world.plaque.level', { n: plaque.stats.level })}</li>}
                        </ul>
                    )}
                    <div className="world-try-actions">
                        <button type="button" className="btn" onClick={() => onGo(plaque)}>
                            <i className="pi pi-compass" aria-hidden="true" /> {t('world.plaque.visit')}
                        </button>
                        <button type="button" className="btn" onClick={() => onCopy(plaque.key)}>
                            <i className="pi pi-link" aria-hidden="true" /> {t('world.myHome.copy')}
                        </button>
                    </div>
                </>
            )}
        </div>
    );
}
