import { lazy, Suspense, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { dailyCount } from './dailyProgress';
import { previewDaily, type useDailyTask } from './useDailyTask';
const Preview = import.meta.env.DEV ? lazy(() => import('../GoalPreviewPanel')) : null;

export function WorldDailyTask({ daily, find, filtered }: { daily: ReturnType<typeof useDailyTask>; find: () => void; filtered: boolean }) {
    const { t } = useTranslation();
    const s = daily.task;
    const n = useMemo(() => s ? dailyCount(s) : 0, [s]);
    // a finished task leaves the palette until tomorrow (only its filter stays while it is on)
    if (!s || (s.done && !filtered && !previewDaily)) return null;
    return <section className="world-daily" data-testid="world-daily-task">
        <button type="button" className="world-daily-toggle" aria-expanded={!s.folded} onClick={daily.toggle}>
            <i className={s.done ? 'pi pi-check-circle' : 'pi pi-calendar'} aria-hidden="true" />
            {t('world.daily.title')}
            <span aria-live="polite">{s.done ? t('world.daily.done') : n + '/' + s.rule.count}</span>
            <i className={s.folded ? 'pi pi-chevron-down' : 'pi pi-chevron-up'} aria-hidden="true" />
        </button>
        {filtered ? <button type="button" className="btn btn-sm world-task-filter" onClick={find}>
            {t('world.daily.' + s.rule.group)} <i className="pi pi-times" aria-hidden="true" />
        </button> : !s.folded && <div className="world-daily-actions">
            <span>{t('world.daily.' + s.rule.group)}</span>
            {!s.done && <button type="button" className="btn btn-sm" title={t('world.daily.find')} aria-label={t('world.daily.find')} onClick={find}>
                <i className="pi pi-search" aria-hidden="true" />
            </button>}
            {daily.swap && <button type="button" className="btn btn-sm" aria-label={t('world.daily.swap')}
                title={t('world.daily.swap')} onClick={daily.swap}><i className="pi pi-refresh" aria-hidden="true" /></button>}
        </div>}
        {previewDaily && Preview && <Suspense fallback={null}><Preview reset={daily.reset} finish={daily.finish} /></Suspense>}
    </section>;
}
