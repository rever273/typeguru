import { AdminActivity } from './AdminActivity';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TEST_FILTERS, TEST_KINDS, TEST_TOP_MIN_ACCURACY, TOP_MIN_LESSONS, type BuilderOrder, type PracticeOrder, type TestFilter, type TestKind, type TestScore, type TypingLanguage } from '@typeguru/contracts';
import * as api from '../api';
import i18n from '../i18n';
import { errorNote, type Note } from '../i18n/errors';
import type { BuilderRow, BuildersResponse, PracticeBoard, PracticeRow, TestBoard, TestRow } from '../api';
import { Avatar } from '../components/Avatar';
import { LayoutSelect } from '../components/LayoutSelect';
import { LevelEmblem, levelTitle } from '../components/XpBadge';
import { TypingSwitch } from '../components/typingLanguages';
import { useOutsideClose } from '../components/outside';
import { testAverage, testCell } from '../components/topOrder';
import { TopBoard, usePersonColumns, type BoardColumn } from '../components/TopBoard';
import { usePhone } from '../components/TopList';
import { StatsSummary } from '../components/StatsSummary';
import { KeyBuilderCharts } from './Statistics';
import { fmtSpeed, useSpeedUnit, type SpeedUnit } from '../components/KeyMeters';
import { SpeedUnitSwitch } from '../components/SpeedUnitSwitch';

/** time spent, from milliseconds: "2 h 05 min" or "35 min" */
const timeText = (ms: number): string => {
    const minutes = Math.floor(ms / 60000);
    return minutes >= 60 ? i18n.t('top.timeHm', { h: Math.floor(minutes / 60), m: minutes % 60 }) : i18n.t('top.timeM', { m: minutes });
};

/** which text a test had: small letters alone, or with capitals, punctuation or numbers */
function TextBadge({ extra }: { extra: boolean }) {
    const { t } = useTranslation();
    return <small className={`top-text${extra ? ' top-text-extra' : ''}`} title={t(extra ? 'top.extraTip' : 'top.plainTip')}>{extra ? 'Aa1' : 'abc'}</small>;
}

/** the boards loaded lately: a tab opened again shows at once and is read again only after a minute */
const KEEP_MS = 60_000;
const kept = new Map<string, { at: number; data: unknown }>();
/** one request for a board at a time: the mouse over a tab and the click on it share it */
const asking = new Map<string, Promise<unknown>>();
// a lesson, a sign-in or a rename changes the own row
// (an answer asked for before that is of the person before and is not kept)
let keptSince = 0;
for (const event of ['tg:auth', 'tg:xp']) window.addEventListener(event, () => { kept.clear(); asking.clear(); keptSince++; });

function read<T>(key: string, load: () => Promise<T>): Promise<T> {
    const running = asking.get(key) as Promise<T> | undefined;
    if (running) return running;
    const since = keptSince;
    const made = load()
        .then((data) => { if (since === keptSince) kept.set(key, { at: Date.now(), data }); return data; })
        .finally(() => { if (asking.get(key) === made) asking.delete(key); });
    asking.set(key, made);
    return made;
}
/** the mouse or the focus is on a tab: its board is read before the click */
function warm(key: string, load: () => Promise<unknown>): void {
    const hit = kept.get(key);
    if (!hit || Date.now() - hit.at >= KEEP_MS) read(key, load).catch(() => {});
}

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
        read(key, () => loader.current())
            .then((data) => { if (!off) setState({ key, data }); })
            // a board that is on the screen stays when it cannot be read again
            .catch((e) => { if (!off && !hit) setError(errorNote(e)); });
        return () => { off = true; };
    }, [key]);
    return { data: state?.data ?? null, stale: state !== null && state.key !== key, error };
}

const practiceKey = (hideGuests: boolean, layout?: TypingLanguage) => `practice|${hideGuests}|${layout ?? ''}`;
const testKey = (layout?: TypingLanguage) => `test|${layout ?? ''}`;

/** Builders of TypeWorld */
function BuildersTable({ onCard }: { onCard: (row: CardRow) => void }) {
    const { t } = useTranslation();
    const person = usePersonColumns();
    const blocks = (r: BuilderRow) => `${r.blocks} ${t('top.blocks')}`;
    const pace = (r: BuilderRow) => (r.pace === null ? '' : `${r.pace.toFixed(1)} ${t('top.pace')}`);
    const columns: BoardColumn<BuilderRow, BuilderOrder>[] = [
        { key: 'blocks', order: 'blocks', head: t('top.blocks'), value: (r) => r.blocks, cell: (r) => r.blocks, phone: { note: () => t('top.blocks'), about: (r) => [timeText(r.buildMs), pace(r)].filter(Boolean).join(' · ') } },
        { key: 'time', order: 'time', head: t('top.buildTime'), value: (r) => r.buildMs, cell: (r) => timeText(r.buildMs), phone: { note: blocks, about: pace } },
        { key: 'pace', head: t('top.pace'), title: t('top.paceTip'), cell: (r) => (r.pace === null ? '—' : r.pace.toFixed(1)) },
        person.layout, person.level,
    ];
    return <TopBoard board={useBoard<BuildersResponse>('builders', api.fetchBuilders)} columns={columns} first="blocks" personHead={t('top.boardBuilders')} empty={t('top.emptyBuilders')} testId="builders-table" onOpen={onCard} />;
}

/** a speed of the board (sent in WPM) in the chosen unit */
const topSpeed = (wpm: number | null, unit: SpeedUnit): string => (wpm === null ? '—' : fmtSpeed(wpm * 5, unit, false));
const percentText = (v: number | null): string => (v === null ? '—' : `${v.toFixed(1)}%`);

type CardRow = PracticeRow | TestRow | BuilderRow;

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
    const outside = useOutsideClose(onClose);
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
        <div className="top-card-backdrop" {...outside}>
            <div className="card top-card" role="dialog" aria-modal="true" aria-label={row.name} data-testid="top-card">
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

interface BoardProps { layout: TypingLanguage | undefined; unit: SpeedUnit; onCard: (row: CardRow) => void }

/** Practice: the totals of everybody; ordered by layout, the speed decides inside one */
function PracticeTable({ layout, unit, hideGuests, onCard }: BoardProps & { hideGuests: boolean }) {
    const { t } = useTranslation();
    const person = usePersonColumns();
    const board = useBoard<PracticeBoard>(practiceKey(hideGuests, layout), () => api.fetchPracticeBoard(hideGuests, layout));
    const xp = (r: PracticeRow) => `${r.xp} XP`;
    const time = (r: PracticeRow) => timeText(r.activeMs);
    const speed = (r: PracticeRow) => topSpeed(r.wpm, unit);
    const percent = (r: PracticeRow) => percentText(r.accuracy);
    const lessons = (r: PracticeRow) => t('top.lessonsCount', { value: r.lessons });
    const columns: BoardColumn<PracticeRow, PracticeOrder>[] = [
        person.level,
        { key: 'xp', order: 'xp', head: 'XP', value: (r) => r.xp, cell: (r) => r.xp, phone: { note: () => 'XP', about: time } },
        { key: 'time', order: 'time', head: t('top.practiceTime'), value: (r) => r.activeMs, cell: time, phone: { label: t('top.time'), note: lessons, about: xp } },
        { key: 'speed', order: 'speed', head: unit.toUpperCase(), value: (r) => r.wpm, cell: speed, phone: { note: () => unit.toUpperCase(), about: (r) => `${percent(r)} · ${lessons(r)}` } },
        { key: 'accuracy', order: 'accuracy', head: t('common.accuracy'), value: (r) => r.accuracy, cell: percent, phone: { note: (r) => `${speed(r)} ${unit.toUpperCase()}`, about: lessons } },
        { key: 'lessons', order: 'lessons', head: t('top.lessons'), value: (r) => r.lessons, cell: (r) => r.lessons, phone: { note: () => t('top.lessons'), about: (r) => `${time(r)} · ${xp(r)}` } },
        person.layout,
    ];
    return <TopBoard board={board} columns={columns} first="xp" insideLayout="speed" personHead={t('top.typist')} empty={t(hideGuests ? 'top.emptyRegistered' : 'top.emptyLevel')} testId="practice-table" onOpen={onCard} />;
}

/** Test: the best tests of the accounts on random words and on books, side by side; one row per person and layout */
function TestTable({ layout, unit, filter, onCard, onNavigate }: BoardProps & { filter: TestFilter; onNavigate: (path: string) => void }) {
    const { t } = useTranslation();
    const person = usePersonColumns('');
    const board = useBoard<TestBoard>(testKey(layout), () => api.fetchTestBoard(layout));
    const average = (r: TestRow) => testAverage(r.tests, filter);
    const speed = (wpm: number | undefined) => topSpeed(wpm ?? null, unit);
    const kinds = (r: TestRow) => TEST_KINDS.flatMap((k) => { const c = testCell(r.tests[k], filter); return c ? [`${t(`top.${k}`)} ${speed(c.wpm)}`] : []; }).join(' · ');
    const ofKind = (k: TestKind): BoardColumn<TestRow, TestScore>[] => {
        const cell = (r: TestRow) => testCell(r.tests[k], filter);
        const badge = (r: TestRow) => { const c = cell(r); return c && filter === 'all' && <TextBadge extra={c.extra} />; };
        const percent = (r: TestRow) => percentText(cell(r)?.accuracy ?? null);
        const about = (r: TestRow) => <>{badge(r)} {t('top.testsCount', { value: cell(r)?.tests ?? 0 })}</>;
        const group = t(`top.${k}`);
        return [
            { key: k, order: k, group, head: unit.toUpperCase(), className: 'top-group', value: (r) => cell(r)?.wpm ?? null, cell: (r) => <>{speed(cell(r)?.wpm)}{badge(r)}</>, phone: { label: group, value: (r) => speed(cell(r)?.wpm), note: (r) => cell(r) && percent(r), about } },
            { key: `${k}Accuracy`, order: `${k}Accuracy`, group, head: t('common.accuracy'), value: (r) => cell(r)?.accuracy ?? null, cell: percent, phone: { label: `${group} %`, note: (r) => cell(r) && `${speed(cell(r)?.wpm)} ${unit.toUpperCase()}`, about } },
        ];
    };
    const columns: BoardColumn<TestRow, TestScore>[] = [
        { key: 'average', order: 'average', head: t('top.average'), title: t('top.averageTip'), value: (r) => average(r)?.wpm ?? null, cell: (r) => speed(average(r)?.wpm), phone: { note: (r) => percentText(average(r)?.accuracy ?? null), about: kinds } },
        ...TEST_KINDS.flatMap(ofKind),
        { key: 'tests', order: 'tests', head: t('top.tests'), title: t('top.testsTip'), className: 'top-group', value: (r) => average(r)?.tests ?? null, cell: (r) => average(r)?.tests, cellTitle: (r) => TEST_KINDS.map((k) => `${t(`top.${k}`)}: ${testCell(r.tests[k], filter)?.tests ?? 0}`).join(', '), phone: { note: () => t('top.tests'), about: kinds } },
        person.level, person.layout,
    ];
    return (
        <>
            {board.data && !board.data.mySeed && <GuestHint onNavigate={onNavigate} />}
            <TopBoard board={board} columns={columns} first="average" rankOf={(o) => `${o}-${filter}`} personHead={t('top.typist')} empty={t('top.emptyTest', { accuracy: TEST_TOP_MIN_ACCURACY })} testId="test-table" onOpen={onCard} />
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
    const hint = t(TABS.find((b) => b.id === tab)!.hint, { accuracy: TEST_TOP_MIN_ACCURACY, lessons: TOP_MIN_LESSONS });
    const closeCard = useCallback(() => setCard(null), []);
    const ahead = (id: (typeof TABS)[number]['id']) => {
        if (id === 'practice') warm(practiceKey(hideGuests, layout), () => api.fetchPracticeBoard(hideGuests, layout));
        else if (id === 'test') warm(testKey(layout), () => api.fetchTestBoard(layout));
        else warm('builders', api.fetchBuilders);
    };
    return (
        <section aria-label={t('nav.top')} className="top-page ym-hide-content">
            {admin && activityOpen && <AdminActivity onClose={() => setActivityOpen(false)} />}
            <div className="tab-group" role="tablist" aria-label={t('top.board')}>
                {TABS.map((b) => (
                    <button key={b.id} type="button" role="tab" aria-selected={tab === b.id} className={`tab${tab === b.id ? ' tab-on' : ''}`} onClick={() => setTab(b.id)} onPointerEnter={() => ahead(b.id)} onFocus={() => ahead(b.id)} data-testid={`top-tab-${b.id}`}>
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
            {tab === 'builders' && <BuildersTable onCard={setCard} />}
            {card && <TopCard row={card} onClose={closeCard} />}
        </section>
    );
}
