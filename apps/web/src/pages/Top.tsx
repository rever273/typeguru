import { AdminActivity } from './AdminActivity';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TOP_ACCURACY_MIN_WPM, TOP_MIN_OPEN, TOP_WINDOW } from '@typeguru/core';
import { TEST_TOP_MIN_ACCURACY } from '@typeguru/contracts';
import * as api from '../api';
import i18n, { currentLocale } from '../i18n';
import { errorNote, type Note } from '../i18n/errors';
import type { TopBoard, TopResponse, TopRow } from '../api';
import { Avatar } from '../components/Avatar';
import { Flag } from '../components/Flag';
import { LevelEmblem } from '../components/XpBadge';
import { TYPING, TypingSwitch } from '../components/typingLanguages';
import type { TypingLanguage } from '@typeguru/contracts';
import { StatsSummary } from '../components/StatsSummary';
import { KeyBuilderCharts } from './Statistics';
import { fmtSpeed, useSpeedUnit, type SpeedUnit } from '../components/KeyMeters';
import { SpeedUnitSwitch } from '../components/SpeedUnitSwitch';

const BOARDS: Array<{ id: TopBoard; label: string; hint: string; icon: string }> = [
    { id: 'level', label: 'common.level', icon: 'pi-star', hint: 'top.hintLevel' },
    { id: 'speed', label: 'top.speed', icon: 'pi-bolt', hint: 'top.hintSpeed' },
    { id: 'accuracy', label: 'common.accuracy', icon: 'pi-bullseye', hint: 'top.hintAccuracy' },
    { id: 'test', label: 'nav.test', icon: 'pi-stopwatch', hint: 'top.hintTest' },
];

const fmtNum = (v: number | null, digits = 1) => (v === null ? '—' : v.toFixed(digits));

/** a speed of the board (sent in WPM) in the chosen unit */
const topSpeed = (wpm: number | null, unit: SpeedUnit, withUnit = true): string => (wpm === null ? '—' : fmtSpeed(wpm * 5, unit, withUnit));

const yourBest = (board: TopBoard, r: TopRow, unit: SpeedUnit): string =>
    board === 'level'
        ? i18n.t('top.bestLevel', { xp: r.xp, level: r.level })
        : board === 'speed' || board === 'test'
          ? topSpeed(r.wpm, unit)
          : i18n.t('top.bestAccuracy', { value: fmtNum(r.accuracy) });
const entryText = (board: TopBoard, v: number, unit: SpeedUnit): string =>
    board === 'level'
        ? i18n.t('top.entryLevel', { value: v })
        : board === 'speed' || board === 'test'
          ? i18n.t('top.entrySpeed', { value: topSpeed(v, unit) })
          : i18n.t('top.entryAccuracy', { value: v.toFixed(1) });

type SortColumn = 'rank' | 'name' | 'langs' | 'level' | 'xp' | 'wpm' | 'accuracy' | 'open';
type Sort = { column: SortColumn; ascending: boolean };

const rankSort: Sort = { column: 'rank', ascending: true };
const qualification = { open: TOP_MIN_OPEN, lessons: TOP_WINDOW, accuracy: TEST_TOP_MIN_ACCURACY };

/** the short card of a typist: the totals of the Statistics page without the letter-level detail */
function TopCard({ row, board, onClose }: { row: TopRow; board: TopBoard; onClose: () => void }) {
    const { t } = useTranslation();
    const [profile, setProfile] = useState<api.TopProfile | null>(null);
    const [failed, setFailed] = useState(false);
    // one layout at a time, like Statistics: the row's own on Speed and Accuracy, else English when practised
    const [lang, setLang] = useState<TypingLanguage>(board === 'level' && row.langs.includes('en') ? 'en' : (row.langs[0] ?? 'en'));
    // the layouts the person practises, as the server last said (the switch stays while another layout loads)
    const [layouts, setLayouts] = useState<TypingLanguage[]>(row.langs);
    const [unit] = useSpeedUnit();
    const closeRef = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        let off = false;
        setProfile(null);
        setFailed(false);
        api.fetchTopProfile(row.seed, lang)
            .then((p) => {
                if (!off) { setProfile(p); setLayouts(p.languages); }
            })
            .catch(() => {
                if (!off) setFailed(true);
            });
        return () => {
            off = true;
        };
    }, [row.seed, lang]);
    useEffect(() => {
        closeRef.current?.focus();
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);
    return (
        <div className="top-card-backdrop" onClick={onClose}>
            <div className="card top-card" role="dialog" aria-modal="true" aria-label={row.name} onClick={(e) => e.stopPropagation()} data-testid="top-card">
                <div className="top-card-head">
                    <Avatar seed={row.seed} hasAvatar={row.hasAvatar} />
                    <strong>
                        {row.name}
                    </strong>
                    <LevelEmblem level={row.level} />
                    <span className="muted small">
                        {t('common.level')} {row.level} · {row.xp} XP
                    </span>
                    <button ref={closeRef} type="button" className="btn top-card-close" onClick={onClose} aria-label={t('top.cardClose')}>
                        <i className="pi pi-times" aria-hidden="true" />
                    </button>
                </div>
                {layouts.length > 1 && <TypingSwitch value={lang} onChange={setLang} label={t('settings.layout')} group="top-card-lang" languages={layouts} />}
                {!profile && !failed && <p className="muted">{t('common.loading')}</p>}
                {failed && <p className="muted">{t('top.cardUnavailable')}</p>}
                {profile && (
          <>
            <StatsSummary figures={profile} unit={unit} />
            <KeyBuilderCharts series={profile.keyProgress} perDay={false} speedUnit={unit} letters={profile.totalKeys} speedOnly />
          </>
        )}
            </div>
        </div>
    );
}

/** The three boards of the accounts: Level, Speed and Accuracy. A guest sees them too and is told how to appear. */
export function Top({ onNavigate }: { onNavigate: (path: string) => void }) {
    const [admin, setAdmin] = useState(false);
    const [activityOpen, setActivityOpen] = useState(false);
    useEffect(() => { let live = true; api.fetchActivityAccess().then((s) => { if (live) setAdmin(s.admin); }).catch(() => {}); return () => { live = false; }; }, []);
    const [board, setBoard] = useState<TopBoard>('level');
    const [hideGuests, setHideGuests] = useState(false);
    const [layout, setLayout] = useState<TypingLanguage>();
    const [data, setData] = useState<TopResponse | null>(null);
    const [error, setError] = useState<Note | null>(null);
    const [card, setCard] = useState<TopRow | null>(null);
    const [sorts, setSorts] = useState<Partial<Record<TopBoard, Sort>>>({});
    const { t } = useTranslation();
    const [unit] = useSpeedUnit();

    useEffect(() => {
        let off = false;
        setData(null);
        setError(null);
        api.fetchTop(board, hideGuests, layout)
            .then((r) => {
                if (!off) setData(r);
            })
            .catch((e) => {
                if (!off) setError(errorNote(e));
            });
        return () => {
            off = true;
        };
    }, [board, hideGuests, layout]);

    const current = BOARDS.find((b) => b.id === board)!;
    const withOpen = board === 'speed' || board === 'accuracy';
    const sort = sorts[board] ?? rankSort;
    const sortValue = (row: TopRow) => (sort.column === 'langs' ? row.langs.map((language) => TYPING[language].name).join(', ') : row[sort.column]);
    const rows = data?.rows.slice().sort((a, b) => {
        const av = sortValue(a);
        const bv = sortValue(b);
        if (av == null) return bv == null ? a.rank - b.rank : 1;
        if (bv == null) return -1;
        const order = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv), currentLocale());
        return order === 0 ? a.rank - b.rank : order * (sort.ascending ? 1 : -1);
    });
    const header = (column: SortColumn, label: string, title?: string) => {
        const active = sort.column === column;
        const ascending = active ? !sort.ascending : column === 'rank' || column === 'name' || column === 'langs';
        return (
            <th scope="col" aria-sort={active ? (sort.ascending ? 'ascending' : 'descending') : undefined}>
                <button
                    type="button"
                    className="top-sort"
                    onClick={() => setSorts((previous) => ({ ...previous, [board]: { column, ascending } }))}
                    title={title}
                >
                    {label} <i className={`pi ${active ? (sort.ascending ? 'pi-sort-up' : 'pi-sort-down') : 'pi-sort-alt'}`} aria-hidden="true" />
                </button>
            </th>
        );
    };
    const line = (r: TopRow, mine: boolean) => (
        <tr key={`${r.rank}-${r.seed}-${r.langs.join()}`} className={mine ? 'top-me' : undefined} data-testid={mine ? 'top-row-me' : 'top-row'}>
            <td>{r.rank > 0 ? r.rank : '—'}</td>
            <td className="top-person">
                <button
                    type="button"
                    className="top-person-button"
                    onClick={() => setCard(r)}
                    title={t('top.cardOpen', { name: r.name })}
                    data-testid="top-person"
                >
                    <Avatar seed={r.seed} hasAvatar={r.hasAvatar} />{' '}
                    <span>
                        {r.name}
                    </span>
                    {mine && <small className="badge top-you">{t('top.you')}</small>}{' '}
                </button>
                {r.demo && !r.name.endsWith(' (Demo)') && <small className="badge muted">{t('top.demo')}</small>}
                {r.country && <Flag code={r.country} />}
            </td>
            <td>
                <span className="top-layouts">
                    {r.langs.map((l) => (
                        <span key={l} title={TYPING[l].name}>
                            <Flag code={TYPING[l].flag} decorative />
                            <span className="visually-hidden">{TYPING[l].name}</span>
                        </span>
                    ))}
                </span>
            </td>
            <td className="top-level">
                <LevelEmblem level={r.level} />
                <span className="visually-hidden">{r.level}</span>
            </td>
            {board === 'level' && <td>{r.xp}</td>}
            <td>{topSpeed(r.wpm, unit, false)}</td>
            <td>{r.accuracy === null ? '—' : `${r.accuracy.toFixed(1)}%`}</td>
            {withOpen && <td>{r.open ?? '—'}</td>}
        </tr>
    );

    return (
        <section aria-label={t('nav.top')} className="top-page ym-hide-content">
            {admin && activityOpen && <AdminActivity onClose={() => setActivityOpen(false)} />}
            <div className="tab-group" role="tablist" aria-label={t('top.board')}>
                {BOARDS.map((b) => (
                    <button
                        key={b.id}
                        type="button"
                        role="tab"
                        aria-selected={board === b.id}
                        className={`tab${board === b.id ? ' tab-on' : ''}`}
                        onClick={() => setBoard(b.id)}
                        data-testid={`top-tab-${b.id}`}
                    >
                        <i className={`pi ${b.icon}`} aria-hidden="true" /> {t(b.label)}
                    </button>
                ))}
            </div>
            <p className="muted small">{t(current.hint, { ...qualification, minSpeed: topSpeed(TOP_ACCURACY_MIN_WPM, unit) })}</p>
            {data && board !== 'level' && !data.mySeed && (
                <p className="small" data-testid="top-guest-hint">
                    {t('top.guestHint')}{' '}
                    <a
                        href="/login"
                        onClick={(e) => {
                            e.preventDefault();
                            onNavigate('/login');
                        }}
                    >
                        {t('common.logIn')}
                    </a>
                </p>
            )}
            {error && <p role="alert">{error.text()}</p>}
            {!data && !error && <p className="muted">{t('common.loading')}</p>}
            <div className="top-toolbar">
                {admin && <button type="button" className="btn" onClick={() => setActivityOpen(true)}>{t('activity.open')}</button>}
                {board === 'level' && (
                    <label className="top-filter">
                        <input type="checkbox" checked={hideGuests} onChange={(e) => setHideGuests(e.target.checked)} /> {t('top.hideGuests')}
                    </label>
                )}
                {board !== 'level' && (
                    <label className="top-filter">
                        {t('top.layout')}{' '}
                        <select value={layout ?? ''} onChange={(e) => setLayout((e.target.value || undefined) as TypingLanguage | undefined)}>
                            <option value="">{t('top.allLayouts')}</option>
                            {Object.entries(TYPING).map(([id, profile]) => <option key={id} value={id}>{profile.name}</option>)}
                        </select>
                    </label>
                )}
                <SpeedUnitSwitch variant="segmented" />
            </div>
            {rows?.length === 0 && (
                <p className="card muted" data-testid="top-empty">
                    {t(board === 'level' ? (hideGuests ? 'top.emptyRegistered' : 'top.emptyLevel') : board === 'test' ? 'top.emptyTest' : 'top.empty', qualification)}
                </p>
            )}
            {data && data.rows.length > 0 && (
                <div className="card top-table-card">
                    <table className="data-table top-table">
                        <thead>
                            <tr>
                                {header('rank', '#')}
                                {header('name', t('top.typist'))}
                                {header('langs', t('top.layout'))}
                                {header('level', t('common.level'))}
                                {board === 'level' && header('xp', 'XP')}
                                {header('wpm', unit.toUpperCase())}
                                {header('accuracy', t('common.accuracy'))}
                                {withOpen && header('open', t('top.openKeys'), t('top.openKeysTip'))}
                            </tr>
                        </thead>
                        <tbody>
                            {rows?.map((r) => line(r, r.seed === data.mySeed))}
                            {data.me && line(data.me.row, true)}
                        </tbody>
                    </table>
                </div>
            )}
            {card && <TopCard row={card} board={board} onClose={() => setCard(null)} />}
            {data && data.me && (
                <p className="small muted" data-testid="top-entry">
                    {t('top.yourBest', { value: yourBest(board, data.me.row, unit) })}{' '}
                    {data.me.entryRequirement === null ? t('top.freePlaces') : t('top.toEnter', { value: entryText(board, data.me.entryRequirement, unit) })}
                </p>
            )}
        </section>
    );
}
