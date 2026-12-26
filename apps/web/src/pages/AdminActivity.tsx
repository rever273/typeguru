import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { currentLocale } from '../i18n';
import { fetchAdminActivity, type AdminActivityReport } from '../api';
import { useOutsideClose } from '../components/outside';

export function AdminActivity({ onClose }: { onClose: () => void }) {
    const { t } = useTranslation();
    const [report, setReport] = useState<AdminActivityReport | null>(null);
    const [failed, setFailed] = useState(false);
    const close = useRef<HTMLButtonElement>(null);
    const outside = useOutsideClose(onClose);
    useEffect(() => { let live = true; fetchAdminActivity().then((r) => { if (live) setReport(r); }).catch(() => { if (live) setFailed(true); }); return () => { live = false; }; }, []);
    useEffect(() => { close.current?.focus(); const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, [onClose]);
    const summary = report?.summary;
    const days = report ? Array.from({ length: 30 }, (_, i) => { const day = new Date(Date.parse(report.today + 'T00:00:00Z') - (29 - i) * 86400000).toISOString().slice(0, 10); return report.daily.find((d) => d.day === day) ?? { day, people: 0, lessons: 0, activeMs: 0 }; }) : [];
    const max = Math.max(1, ...days.map((d) => d.people));
    const maxLessons = Math.max(1, ...days.map((d) => d.lessons));
    const maxHours = Math.max(0.01, ...days.map((d) => d.activeMs / 3600000));
    const x = (index: number) => 30 + index * 420 / 29;
    const y = (ms: number) => 130 - 110 * (ms / 3600000) / maxHours;
    const card = (key: 'total' | 'guests' | 'users' | 'activeNow' | 'activeHour' | 'active1' | 'active7' | 'active30') => <div className="activity-metric" key={key}><span>{t(`activity.${key}`)}</span><strong>{(summary?.[key] ?? 0).toLocaleString(currentLocale())}</strong>{key === 'guests' && <small>{t('activityGuestsCompleted', { count: (summary!.guestsCompleted ?? 0).toLocaleString(currentLocale()) })}</small>}</div>;
    return <div className="top-card-backdrop" {...outside}><div className="card activity-dialog" role="dialog" aria-modal="true" aria-label={t('activity.title')}>
        <div className="activity-heading"><h2>{t('activity.title')}</h2><button ref={close} className="btn top-card-close" type="button" onClick={onClose} aria-label={t('activity.close')}><i className="pi pi-times" aria-hidden="true" /></button></div>
        {failed ? <p role="alert">{t('activity.error')}</p> : !report ? <p>{t('activity.loading')}</p> : <><div className="activity-grid">{(['total', 'guests', 'users'] as const).map(card)}</div><div className="activity-grid activity-grid-active">{(['activeNow', 'activeHour', 'active1', 'active7', 'active30'] as const).map(card)}</div><p>{t('activity.last')}: <strong>{summary?.lastSeen ? new Date(summary.lastSeen).toLocaleString(currentLocale()) : '—'}</strong></p>
        <h3>{t('activity.chart')}</h3>{report.daily.length === 0 ? <p>{t('activity.none')}</p> : <><p className="activity-legend small muted"><span><i className="activity-key-people" aria-hidden="true" /> {t('activity.people')} (0–{max.toLocaleString(currentLocale())})</span><span><i className="activity-key-lessons" aria-hidden="true" /> {t('activity.lessons')} (0–{maxLessons.toLocaleString(currentLocale())})</span></p>
        {/* the owner's choice: lessons as a line over the bars, each to its own top (the legend names both) */}
        <div className="activity-chart" role="list">{days.map((d) => <div className="activity-bar-wrap" role="listitem" key={d.day} title={`${d.day}: ${d.people} ${t('activity.people')}, ${d.lessons} ${t('activity.lessons')}`} aria-label={`${d.day}: ${d.people} ${t('activity.people')}, ${d.lessons} ${t('activity.lessons')}`}><div className="activity-bar" style={{ height: `${100 * d.people / max}%` }} /></div>)}
            <svg className="activity-lessons" viewBox="0 0 30 100" preserveAspectRatio="none" aria-hidden="true"><polyline points={days.map((d, i) => `${i + 0.5},${100 - 100 * d.lessons / maxLessons}`).join(' ')} /></svg></div></>}{report.daily.length > 0 && <div className="activity-heading small muted"><span>{days[0]?.day}</span><span>{days[29]?.day}</span></div>}
        <h3>{t('activity.hourly')}</h3>
        <p className="muted small">{t('activity.hourlyNote')}</p>
        <svg className="activity-line-chart" viewBox="0 0 480 160" role="img" aria-label={t('activity.hourly')}>
            <line x1="30" y1="130" x2="450" y2="130" stroke="currentColor" opacity=".4" />
            <polyline fill="none" stroke="#6384d9" strokeWidth="3" points={days.map((d, i) => `${x(i)},${y(d.activeMs)}`).join(' ')} />
            {days.map((d, i) => <g key={d.day}><title>{`${d.day}: ${(d.activeMs / 3600000).toLocaleString(currentLocale(), { maximumFractionDigits: 2 })} ${t('activity.hours')}`}</title><circle cx={x(i)} cy={y(d.activeMs)} r="3" fill="#6384d9" />{(i % 5 === 0 || i === 29) && <text x={x(i)} y="150" textAnchor="middle">{d.day.slice(5)}</text>}</g>)}
            <text x="30" y="13">{maxHours.toLocaleString(currentLocale(), { maximumFractionDigits: 2 })} {t('activity.hours')}</text>
        </svg>
        <ul className="visually-hidden">{days.map((d) => <li key={d.day}>{d.day}: {(d.activeMs / 3600000).toLocaleString(currentLocale(), { maximumFractionDigits: 2 })} {t('activity.hours')}</li>)}</ul>
        <p className="muted small">{t('activity.note')}</p></>}
    </div></div>;
}
