import { AdminActivity } from './AdminActivity';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PRACTICE_MIN_LESSONS, TEST_FILTERS, TEST_KINDS, TEST_TOP_MIN_ACCURACY, type PracticeOrder, type TestFilter, type TestKind, type TestScore, type TypingLanguage } from '@typeguru/contracts';
import * as api from '../api';
import i18n from '../i18n';
import { errorNote, type Note } from '../i18n/errors';
import type { BuilderRow, BuildersResponse, PracticeBoard, PracticeRow, TestBoard, TestRow } from '../api';
import { Avatar } from '../components/Avatar';
import { AdminBadge, useAdminSeeds } from '../components/AdminBadge';
import { Flag } from '../components/Flag';
import { LayoutSelect } from '../components/LayoutSelect';
import { LevelEmblem, levelTitle } from '../components/XpBadge';
import { TYPING, TypingSwitch } from '../components/typingLanguages';
import { inOrder, ownLast, testAverage, testCell } from '../components/topOrder';
import { TopList, usePhone, type ListRow } from '../components/TopList';
import { StatsSummary } from '../components/StatsSummary';
import { KeyBuilderCharts } from './Statistics';
import { fmtSpeed, useSpeedUnit, type SpeedUnit } from '../components/KeyMeters';
import { SpeedUnitSwitch } from '../components/SpeedUnitSwitch';

/** time spent, from milliseconds: "2 h 05 min" or "35 min" */
const timeText = (ms: number): string => {
    const minutes = Math.floor(ms / 60000);
    return minutes >= 60 ? i18n.t('top.timeHm', { h: Math.floor(minutes / 60), m: minutes % 60 }) : i18n.t('top.timeM', { m: minutes });
};

/** the typing languages of a row as flags */
function LayoutsCell({ langs }: { langs: readonly TypingLanguage[] }) {
    return (
        <td>
            <span className="top-layouts">
                {langs.map((l) => (
                    <span key={l} title={TYPING[l].name}>
                        <Flag code={TYPING[l].flag} decorative />
                        <span className="visually-hidden">{TYPING[l].name}</span>
                    </span>
                ))}
            </span>
        </td>
    );
}
function LevelCell({ level }: { level: number }) {
    return (
        <td className="top-level">
            <LevelEmblem level={level} />
            <span className="visually-hidden">{level}</span>
        </td>
    );
}

/** which text a test had: small letters alone, or with capitals, punctuation or numbers */
function TextBadge({ extra }: { extra: boolean }) {
    const { t } = useTranslation();
    return <small className={`top-text${extra ? ' top-text-extra' : ''}`} title={t(extra ? 'top.extraTip' : 'top.plainTip')}>{extra ? 'Aa1' : 'abc'}</small>;
}

/** the boards loaded lately: a tab opened again shows at once and is read again only after a minute */
const KEEP_MS = 60_000;
const kept = new Map<string, { at: number; data: unknown }>();
// a lesson, a sign-in or a rename changes the own row
// (an answer asked for before that is of the person before and is not kept)
let keptSince = 0;
for (const event of ['tg:auth', 'tg:xp']) window.addEventListener(event, () => { kept.clear(); keptSince++; });

/** a board by its key; while another one of the same table loads, the last one stays (`stale`) */
function useBoard<T>(key: string, load: () => Promise<T>): { data: T | null; stale: boolean; error: Note | null } {
    const [state, setState] = useState<{ key: string; data: T } | null>(() => (kept.has(key) ? { key, data: kept.get(key)!.data as T } : null));
    const [error, setError] = useState<Note | null>(null);
    const loader = useRef(load);
    loader.current = load;
    useEffect(() => {
        let off = false;
        setError(null);
        const hit = kept.get(key);
        if (hit) setState({ key, data: hit.data as T });
        if (hit && Date.now() - hit.at < KEEP_MS) return;
        const asked = keptSince;
        loader.current()
            .then((data) => { if (asked === keptSince) kept.set(key, { at: Date.now(), data }); if (!off) setState({ key, data }); })
            // a board that is on the screen stays when it cannot be read again
            .catch((e) => { if (!off && !hit) setError(errorNote(e)); });
        return () => { off = true; };
    }, [key]);
    return { data: state?.data ?? null, stale: state !== null && state.key !== key, error };
}

/** the name cell: the name, and under it the country and the title of the level; with `onOpen` it opens the person's card */
function Person({ row: r, mine, onOpen }: { row: Pick<PracticeRow, 'seed' | 'hasAvatar' | 'name' | 'country' | 'level'> & { demo?: boolean }; mine: boolean; onOpen?: () => void }) {
    const { t } = useTranslation();
    const admins = useAdminSeeds();
    const inner = (
        <>
            <Avatar seed={r.seed} hasAvatar={r.hasAvatar} size={36} />
            <span className="top-person-lines">
                <span className="top-person-name">
                    <span>{r.name}</span>
                    {admins.has(r.seed) && <AdminBadge />}
                    {mine && <small className="badge top-you">{t('top.you')}</small>}
                    {r.demo && !r.name.endsWith(' (Demo)') && <small className="badge muted">{t('top.demo')}</small>}
                </span>
                <span className="top-person-about">
                    {r.country ? <Flag code={r.country} /> : <span className="top-no-flag" title={t('top.noCountry')}><i className="pi pi-globe" aria-hidden="true" /></span>}
                    <span>{levelTitle(r.level)}</span>
                </span>
            </span>
        </>
    );
    return (
        <td className="top-person">
            {onOpen ? <button type="button" className="top-person-button" onClick={onOpen} title={t('top.cardOpen', { name: r.name })} data-testid="top-person">{inner}</button> : <span className="top-person-button">{inner}</span>}
        </td>
    );
}

function BuildersTable() {
    const { t } = useTranslation();
    const { data, error } = useBoard<BuildersResponse>('builders', api.fetchBuilders);
    const phone = usePhone();
    const line = (r: BuilderRow, mine: boolean) => (
        <tr key={`${r.rank}-${r.seed}`} className={mine ? 'top-me' : undefined} data-testid={mine ? 'builder-row-me' : 'builder-row'}>
            <td>{r.rank > 0 ? r.rank : '—'}</td>
            <Person row={{ ...r, hasAvatar: r.hasAvatar ?? false }} mine={mine} />
            <td>{r.blocks}</td>
            <td>{timeText(r.buildMs)}</td>
            <td>{r.pace === null ? '—' : r.pace.toFixed(1)}</td>
            <LayoutsCell langs={r.langs} />
            <LevelCell level={r.level} />
        </tr>
    );
    if (error) return <p role="alert">{error.text()}</p>;
    if (!data) return <p className="muted">{t('common.loading')}</p>;
    if (data.rows.length === 0) return <p className="card muted" data-testid="builders-empty">{t('top.emptyBuilders')}</p>;
    if (phone) {
        const item = (r: BuilderRow, mine: boolean): ListRow => ({ ...r, key: r.seed, hasAvatar: r.hasAvatar ?? false, mine, value: r.blocks, note: t('top.blocks'), about: `${timeText(r.buildMs)}${r.pace === null ? '' : ` · ${r.pace.toFixed(1)} ${t('top.pace')}`}` });
        return <TopList rows={data.rows.map((r) => item(r, r.seed === data.mySeed))} last={data.me && item(data.me, true)} />;
    }
    return (
        <>
            <div className="card top-table-card">
                <table className="data-table top-table" data-testid="builders-table">
                    <thead>
                        <tr>
                            <th scope="col">#</th>
                            <th scope="col">{t('top.boardBuilders')}</th>
                            <th scope="col">{t('top.blocks')}</th>
                            <th scope="col">{t('top.buildTime')}</th>
                            <th scope="col" title={t('top.paceTip')}>{t('top.pace')}</th>
                            <th scope="col">{t('top.layout')}</th>
                            <th scope="col">{t('common.level')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {data.rows.map((r) => line(r, r.seed === data.mySeed))}
                        {data.me && line(data.me, true)}
                    </tbody>
                </table>
            </div>
        </>
    );
}

/** a speed of the board (sent in WPM) in the chosen unit */
const topSpeed = (wpm: number | null, unit: SpeedUnit): string => (wpm === null ? '—' : fmtSpeed(wpm * 5, unit, false));
const percentText = (v: number | null): string => (v === null ? '—' : `${v.toFixed(1)}%`);

type CardRow = PracticeRow | TestRow;

/** the short card of a typist: the totals of the Statistics page without the letter-level detail */
function TopCard({ row, onClose }: { row: CardRow; onClose: () => void }) {
    const { t } = useTranslation();
    const [profile, setProfile] = useState<api.TopProfile | null>(null);
    const [failed, setFailed] = useState(false);
    // one layout at a time, like Statistics: English when the row has it
    const [lang, setLang] = useState<TypingLanguage>(row.langs.includes('en') ? 'en' : (row.langs[0] ?? 'en'));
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
                    <span className="top-card-level">
                        <strong>{levelTitle(row.level)}</strong>
                        <span className="muted small">{t('common.level')} {row.level} · {row.totalXp} XP</span>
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

/** the head of a column that orders the board: the first place on top, a second click turns the list over */
function SortHead({ label, rowSpan, title, on, ascending, onSort, id }: { label: string; rowSpan?: number; title?: string; on: boolean; ascending: boolean; onSort: () => void; id: string }) {
    return (
        <th scope="col" rowSpan={rowSpan} aria-sort={on ? (ascending ? 'ascending' : 'descending') : undefined}>
            <button type="button" className="top-sort" onClick={onSort} title={title} data-testid={`top-sort-${id}`}>
                {label} <i className={`pi ${on ? (ascending ? 'pi-sort-up' : 'pi-sort-down') : 'pi-sort-alt'}`} aria-hidden="true" />
            </button>
        </th>
    );
}

/** the column a table is ordered by; the same column again turns it over */
function useSort<C extends string>(first: C): { column: C; ascending: boolean; by: (column: C) => void } {
    const [sort, setSort] = useState({ column: first, ascending: false });
    const by = (column: C) => setSort((s) => ({ column, ascending: s.column === column && !s.ascending }));
    return { ...sort, by };
}

const layoutName = (lang: string): string => TYPING[lang as TypingLanguage].name;

interface BoardProps { layout: TypingLanguage | undefined; unit: SpeedUnit; onCard: (row: CardRow) => void }

/** Practice: the totals of everybody, in four orders; ordered by layout, the speed decides inside one */
function PracticeTable({ layout, unit, hideGuests, onCard }: BoardProps & { hideGuests: boolean }) {
    const { t } = useTranslation();
    const { column: sort, ascending, by } = useSort<PracticeOrder | 'layout'>('xp');
    const phone = usePhone();
    const { data, stale, error } = useBoard<PracticeBoard>(`practice|${hideGuests}|${layout ?? ''}`, () => api.fetchPracticeBoard(hideGuests, layout));
    if (error) return <p role="alert">{error.text()}</p>;
    if (!data) return <p className="muted">{t('common.loading')}</p>;
    const order = sort === 'layout' ? 'speed' : sort;
    const rows = inOrder(data.rows, order, { ascending, layoutName: sort === 'layout' ? layoutName : undefined });
    const last = ownLast(rows, data.me ? [data.me] : [], order, data.mySeed);
    if (data.rows.length === 0 && !last) return <p className="card muted" data-testid="top-empty">{t(hideGuests ? 'top.emptyRegistered' : 'top.emptyLevel')}</p>;
    const head = (id: PracticeOrder | 'layout', label: string, title?: string) => <SortHead id={id} label={label} title={title} on={sort === id} ascending={ascending} onSort={() => by(id)} />;
    const from = t('top.rankFrom', { lessons: PRACTICE_MIN_LESSONS });
    // a place by speed or accuracy needs some lessons: said under the list to whoever it concerns
    const note = rows.length === 0
        ? <p className="muted small" data-testid="top-nobody">{t('top.nobodyYet', { lessons: PRACTICE_MIN_LESSONS })}</p>
        : last && last.ranks[order] === undefined ? <p className="muted small" data-testid="top-lessons-left">{t('top.lessonsLeft', { value: Math.max(1, PRACTICE_MIN_LESSONS - last.lessons) })}</p> : null;
    if (phone) {
        const speed = (r: PracticeRow) => `${topSpeed(r.wpm, unit)} ${unit.toUpperCase()}`;
        const lessons = (r: PracticeRow) => t('top.lessonsCount', { value: r.lessons });
        // the figure of the order stands on the right, what says most about it beside
        const item = (r: PracticeRow, mine: boolean): ListRow => ({
            ...r, key: r.seed, rank: r.ranks[order], mine, onOpen: () => onCard(r),
            ...(order === 'xp' ? { value: r.xp, note: 'XP', about: timeText(r.activeMs) }
                : order === 'time' ? { value: timeText(r.activeMs), note: lessons(r), about: `${r.xp} XP` }
                    : order === 'speed' ? { value: topSpeed(r.wpm, unit), note: unit.toUpperCase(), about: `${percentText(r.accuracy)} · ${lessons(r)}` }
                        : { value: percentText(r.accuracy), note: speed(r), about: lessons(r) }),
        });
        const orders = ([['xp', 'XP'], ['time', t('top.time')], ['speed', unit.toUpperCase()], ['accuracy', t('common.accuracy')]] as const).map(([id, label]) => ({ id, label, on: order === id, onSort: () => by(id) }));
        return <><TopList rows={rows.map((r) => item(r, r.seed === data.mySeed))} last={last && item(last, true)} orders={orders} ascending={ascending} stale={stale} />{note}</>;
    }
    const line = (r: PracticeRow, mine: boolean, foot = false) => (
        <tr key={foot ? 'me' : r.seed} className={mine ? 'top-me' : undefined} data-testid={foot ? 'top-row-me' : 'top-row'}>
            <td title={r.ranks[order] === undefined ? from : undefined}>{r.ranks[order] ?? '—'}</td>
            <Person row={r} mine={mine} onOpen={() => onCard(r)} />
            <LevelCell level={r.level} />
            <td>{r.xp}</td>
            <td>{timeText(r.activeMs)}</td>
            <td>{topSpeed(r.wpm, unit)}</td>
            <td>{percentText(r.accuracy)}</td>
            <td data-testid="top-lessons">{r.lessons}</td>
            <LayoutsCell langs={r.langs} />
        </tr>
    );
    return (
        <>
        <div className={`card top-table-card${stale ? ' top-stale' : ''}`} aria-busy={stale}>
            <table className="data-table top-table" data-testid="practice-table">
                <thead>
                    <tr>
                        <th scope="col">#</th>
                        <th scope="col">{t('top.typist')}</th>
                        <th scope="col">{t('common.level')}</th>
                        {head('xp', 'XP')}
                        {head('time', t('top.practiceTime'))}
                        {head('speed', unit.toUpperCase(), from)}
                        {head('accuracy', t('common.accuracy'), from)}
                        <th scope="col">{t('top.lessons')}</th>
                        {head('layout', t('top.layout'))}
                    </tr>
                </thead>
                <tbody>
                    {rows.map((r) => line(r, r.seed === data.mySeed))}
                    {last && line(last, true, true)}
                </tbody>
            </table>
        </div>
        {note}
        </>
    );
}

/** Test: the best tests of the accounts on random words and on books, side by side; one row per person and layout */
function TestTable({ layout, unit, filter, onCard, onNavigate }: BoardProps & { filter: TestFilter; onNavigate: (path: string) => void }) {
    const { t } = useTranslation();
    const { column, ascending, by } = useSort<TestScore | 'layout'>('average');
    // ordered by layout, the figure chosen last decides inside one
    const [score, setScore] = useState<TestScore>('average');
    const byLayout = column === 'layout';
    const phone = usePhone();
    const { data, stale, error } = useBoard<TestBoard>(`test|${layout ?? ''}`, () => api.fetchTestBoard(layout));
    if (error) return <p role="alert">{error.text()}</p>;
    if (!data) return <p className="muted">{t('common.loading')}</p>;
    const order = `${score}-${filter}` as const;
    const scoreHead = (id: TestScore, label: string, more?: { rowSpan?: number; title?: string }) => <SortHead id={id} label={label} {...more} on={column === id} ascending={ascending} onSort={() => { setScore(id); by(id); }} />;
    const rows = inOrder(data.rows, order, { ascending, layoutName: byLayout ? layoutName : undefined });
    // a person without a test of this kind has no line at all
    const last = ownLast(rows, data.me.filter((r) => r.ranks[order] !== undefined), order, data.mySeed);
    if (phone) {
        const item = (r: TestRow, mine: boolean): ListRow => {
            const cell = score === 'average' ? null : testCell(r.tests[score], filter);
            const mean = testAverage(r.tests, filter);
            const shown = cell ?? mean;
            return {
                ...r, key: `${r.seed}-${r.langs.join()}`, rank: r.ranks[order], mine, onOpen: () => onCard(r), value: topSpeed(shown?.wpm ?? null, unit), note: percentText(shown?.accuracy ?? null),
                about: score === 'average'
                    ? TEST_KINDS.flatMap((k) => { const c = testCell(r.tests[k], filter); return c ? [`${t(`top.${k}`)} ${topSpeed(c.wpm, unit)}`] : []; }).join(' · ')
                    : <>{cell && filter === 'all' && <TextBadge extra={cell.extra} />} {t('top.testsCount', { value: cell?.tests ?? 0 })}</>,
            };
        };
        const orders = ([['average', t('top.average')], ['words', t('top.words')], ['books', t('top.books')]] as const).map(([id, label]) => ({ id, label, on: score === id, onSort: () => { setScore(id); by(id); } }));
        return <>{!data.mySeed && <GuestHint onNavigate={onNavigate} />}<TopList rows={rows.map((r) => item(r, r.seed === data.mySeed))} last={last && item(last, true)} orders={orders} ascending={ascending} stale={stale} />{rows.length === 0 && !last && <p className="muted small" data-testid="top-empty">{t('top.emptyTest', { accuracy: TEST_TOP_MIN_ACCURACY })}</p>}</>;
    }
    const cells = (r: TestRow, k: TestKind) => {
        const cell = testCell(r.tests[k], filter);
        return (
            <>
                <td className="top-group">{topSpeed(cell?.wpm ?? null, unit)}{cell && filter === 'all' && <TextBadge extra={cell.extra} />}</td>
                <td>{percentText(cell?.accuracy ?? null)}</td>
            </>
        );
    };
    const line = (r: TestRow, mine: boolean, foot = false) => (
        <tr key={foot ? 'me' : `${r.seed}-${r.langs.join()}`} className={mine ? 'top-me' : undefined} data-testid={foot ? 'top-row-me' : 'top-row'}>
            <td>{r.ranks[order]}</td>
            <Person row={r} mine={mine} onOpen={() => onCard(r)} />
            <td>{topSpeed(testAverage(r.tests, filter)?.wpm ?? null, unit)}</td>
            {TEST_KINDS.map((k) => <Fragment key={k}>{cells(r, k)}</Fragment>)}
            <td className="top-group" title={TEST_KINDS.map((k) => `${t(`top.${k}`)}: ${testCell(r.tests[k], filter)?.tests ?? 0}`).join(', ')}>{testAverage(r.tests, filter)?.tests}</td>
            <LevelCell level={r.level} />
            <LayoutsCell langs={r.langs} />
        </tr>
    );
    return (
        <>
            {!data.mySeed && <GuestHint onNavigate={onNavigate} />}
            <div className={`card top-table-card${stale ? ' top-stale' : ''}`} aria-busy={stale}>
                <table className="data-table top-table" data-testid="test-table">
                    <thead>
                        <tr>
                            <th scope="col" rowSpan={2}>#</th>
                            <th scope="col" rowSpan={2}>{t('top.typist')}</th>
                            {scoreHead('average', t('top.average'), { rowSpan: 2, title: t('top.averageTip') })}
                            {TEST_KINDS.map((k) => <th key={k} scope="colgroup" colSpan={2} className="top-group">{t(`top.${k}`)}</th>)}
                            <th scope="col" rowSpan={2} className="top-group" title={t('top.testsTip')}>{t('top.tests')}</th>
                            <th colSpan={2} />
                        </tr>
                        <tr>
                            {TEST_KINDS.map((k) => (
                                <Fragment key={k}>
                                    {scoreHead(k, unit.toUpperCase())}
                                    <th scope="col">{t('common.accuracy')}</th>
                                </Fragment>
                            ))}
                            <th scope="col">{t('common.level')}</th>
                            <SortHead id="layout" label={t('top.layout')} on={byLayout} ascending={ascending} onSort={() => by('layout')} />
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((r) => line(r, r.seed === data.mySeed))}
                        {last && line(last, true, true)}
                        {rows.length === 0 && !last && <tr><td colSpan={10} className="muted" data-testid="top-empty">{t('top.emptyTest', { accuracy: TEST_TOP_MIN_ACCURACY })}</td></tr>}
                    </tbody>
                </table>
            </div>
        </>
    );
}

/** only accounts are on the Test board */
function GuestHint({ onNavigate }: { onNavigate: (path: string) => void }) {
    const { t } = useTranslation();
    return <p className="small" data-testid="top-guest-hint">{t('top.guestHint')} <a href="/login" onClick={(e) => { e.preventDefault(); onNavigate('/login'); }}>{t('common.logIn')}</a></p>;
}

const TABS = [
    { id: 'practice', label: 'top.practice', icon: 'pi-star', hint: 'top.hintPractice' },
    { id: 'test', label: 'nav.test', icon: 'pi-stopwatch', hint: 'top.hintTest' },
    { id: 'builders', label: 'top.boardBuilders', icon: 'pi-th-large', hint: 'top.hintBuilders' },
] as const;
const FILTER_LABEL: Record<TestFilter, string> = { all: 'top.filterAll', plain: 'top.filterPlain', extra: 'top.filterExtra' };

/** Top (D246): Practice, Test and Builders */
export function Top({ onNavigate }: { onNavigate: (path: string) => void }) {
    const [admin, setAdmin] = useState(false);
    const [activityOpen, setActivityOpen] = useState(false);
    // asked again after a sign-in or sign-out on this page; the server guards the figures themselves
    useEffect(() => {
        let asked = 0;
        const ask = () => {
            const mine = ++asked;
            setAdmin(false);
            api.fetchActivityAccess().then((s) => { if (mine === asked) setAdmin(s.admin); }).catch(() => {});
        };
        ask();
        window.addEventListener('tg:auth', ask);
        return () => { asked = -1; window.removeEventListener('tg:auth', ask); };
    }, []);
    const [tab, setTab] = useState<(typeof TABS)[number]['id']>('practice');
    const [hideGuests, setHideGuests] = useState(false);
    const [layout, setLayout] = useState<TypingLanguage>();
    const [filter, setFilter] = useState<TestFilter>('all');
    const [card, setCard] = useState<CardRow | null>(null);
    const { t } = useTranslation();
    const [unit] = useSpeedUnit();
    const phone = usePhone();
    const hint = t(TABS.find((b) => b.id === tab)!.hint, { accuracy: TEST_TOP_MIN_ACCURACY, lessons: PRACTICE_MIN_LESSONS });
    const closeCard = useCallback(() => setCard(null), []);
    return (
        <section aria-label={t('nav.top')} className="top-page ym-hide-content">
            {admin && activityOpen && <AdminActivity onClose={() => setActivityOpen(false)} />}
            <div className="tab-group" role="tablist" aria-label={t('top.board')}>
                {TABS.map((b) => (
                    <button key={b.id} type="button" role="tab" aria-selected={tab === b.id} className={`tab${tab === b.id ? ' tab-on' : ''}`} onClick={() => setTab(b.id)} data-testid={`top-tab-${b.id}`}>
                        <i className={`pi ${b.icon}`} aria-hidden="true" /> {t(b.label)}
                    </button>
                ))}
            </div>
            {phone
                ? <details className="top-how small"><summary>{t('top.how')}</summary><p className="muted">{hint}</p></details>
                : <p className="muted small">{hint}</p>}
            {tab !== 'builders' && (
                <div className="top-toolbar">
                    {admin && <button type="button" className="btn" onClick={() => setActivityOpen(true)}>{t('activity.open')}</button>}
                    {tab === 'practice' && (
                        <button type="button" className={`top-icon${hideGuests ? ' on' : ''}`} aria-pressed={hideGuests} aria-label={t('top.hideGuests')} title={t('top.hideGuests')} onClick={() => setHideGuests(!hideGuests)} data-testid="top-hide-guests">
                            <i className="pi pi-user-minus" aria-hidden="true" />
                        </button>
                    )}
                    {tab === 'test' && (
                        <div className="segmented" role="radiogroup" aria-label={t('top.filter')}>
                            {TEST_FILTERS.map((f) => (
                                <label key={f} className={filter === f ? 'on' : ''}>
                                    <input type="radio" name="top-test-filter" checked={filter === f} onChange={() => setFilter(f)} data-testid={`top-filter-${f}`} /> {f !== 'all' && <TextBadge extra={f === 'extra'} />} {t(FILTER_LABEL[f])}
                                </label>
                            ))}
                        </div>
                    )}
                    <LayoutSelect value={layout} onChange={setLayout} />
                    <SpeedUnitSwitch variant="segmented" />
                </div>
            )}
            {tab === 'practice' && <PracticeTable layout={layout} unit={unit} hideGuests={hideGuests} onCard={setCard} />}
            {tab === 'test' && <TestTable layout={layout} unit={unit} filter={filter} onCard={setCard} onNavigate={onNavigate} />}
            {tab === 'builders' && <BuildersTable />}
            {card && <TopCard row={card} onClose={closeCard} />}
        </section>
    );
}
