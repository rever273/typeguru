import { useCallback, useEffect, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import type { CommunityIdeaState } from '@typeguru/contracts';
import { communityOptIn, communityOptOut, fetchCommunityCells, fetchCommunityIdeas } from '../api';
import { currentLocale } from '../i18n';
import type { WorldEngine } from './engine';
import { GUIDE_MODES, type GuideMode } from './guide';
import { communityView, setActiveCommunity, setFinishedCommunity, type CommunityView } from './communityView';
import { seedOf, store } from './worldPageConfig';
import { wheelLayer } from './wheelGuard';

const SETTINGS_KEY = 'tg_world_community';
const REFRESH_MS = 60_000;
const LOOK_MS = 1000;
const CELLS_MS = 120_000;

interface Settings {
    mode: GuideMode;
    layer: number | null;
    collapsed: boolean;
}

/**
 * D211: the community idea (a blueprint everybody builds together). It is on the map for everybody until the server says it is finished or the
 * person leaves it: translucent ghosts of what is still missing, drawn in their own slot next to a personal guide's. The list comes from the
 * server when the page opens and once a minute (a few rows); the screen itself is read from the loaded world once a second while shown.
 */
export function useCommunityIdea(engineRef: { current: WorldEngine | null }, known: (x: number, z: number) => boolean, ready: boolean) {
    const [ideas, setIdeas] = useState<CommunityIdeaState[]>([]);
    const [loaded, setLoaded] = useState(false);
    const [settings, setSettingsState] = useState<Settings>(() => store.get<Settings>(SETTINGS_KEY, { mode: 'missing', layer: null, collapsed: true }));
    const [view, setView] = useState<CommunityView | null>(null);
    const knownRef = useRef(known);
    knownRef.current = known;

    const refresh = useCallback(() => {
        fetchCommunityIdeas()
            .then((r) => {
                setIdeas(r.ideas);
                setFinishedCommunity(r.finished ?? []);
                setLoaded(true);
            })
            .catch(() => {});
    }, []);
    useEffect(() => {
        refresh();
        const timer = setInterval(() => !document.hidden && refresh(), REFRESH_MS);
        return () => clearInterval(timer);
    }, [refresh]);

    // the cells that do not stand, as the server has them (the whole blueprint, loaded or not): the panel has its numbers and its next block at once
    const [cells, setCells] = useState<{ id: string; missing: Set<number> } | null>(null);
    const cellsFor = ideas[0] && !ideas[0].optedOut ? ideas[0].id : null;
    useEffect(() => {
        if (!cellsFor) return;
        let off = false;
        const read = () => {
            if (document.hidden) return;
            fetchCommunityCells()
                .then((r) => !off && r.id === cellsFor && setCells({ id: r.id, missing: new Set(r.missing) }))
                .catch(() => {});
        };
        read();
        const timer = setInterval(read, CELLS_MS);
        return () => {
            off = true;
            clearInterval(timer);
        };
    }, [cellsFor]);
    const cellsRef = useRef(cells);
    cellsRef.current = cells;

    const setSettings = (patch: Partial<Settings>) => {
        const next = { ...settings, ...patch };
        store.set(SETTINGS_KEY, next);
        setSettingsState(next);
    };

    // an idea this person declined is still known (the Ideas window offers it back) but draws nothing
    const listed = ideas[0] ?? null;
    const idea = listed && !listed.optedOut ? listed : null;
    setActiveCommunity(listed);
    useEffect(() => {
        const engine = engineRef.current;
        if (!engine || !ready) return;
        if (!idea) {
            engine.setPlanGhost(null, 'community');
            setView(null);
            return;
        }
        let last = '';
        const look = () => {
            const v = communityView(idea, (x, y, z) => engine.blockAt(x, y, z), (x, z) => knownRef.current(x, z), settings.mode, settings.layer, cellsRef.current?.id === idea.id ? cellsRef.current.missing : null, seedOf());
            if (!v) return;
            const key = `${v.have}|${v.ghost.length}|${v.next ? `${v.next.x},${v.next.y},${v.next.z}` : ''}|${v.layer}|${v.loading}`;
            if (key === last) return;
            last = key;
            engine.setPlanGhost({ blocks: v.ghost, marks: [], tone: 'ok' }, 'community');
            setView(v);
        };
        look();
        const timer = setInterval(look, LOOK_MS);
        return () => {
            clearInterval(timer);
            engine.setPlanGhost(null, 'community');
        };
    }, [idea?.id, idea?.x, idea?.z, settings.mode, settings.layer, ready, cells]);

    const decide = async (declined: boolean) => {
        if (!listed) return;
        setIdeas((list) => list.map((i) => (i.id === listed.id ? { ...i, optedOut: declined } : i)));
        try {
            await (declined ? communityOptOut : communityOptIn)(listed.id);
        } catch {
            refresh();
        }
    };
    return { loaded, idea, known: listed, view, settings, setSettings, decline: () => decide(true), takeBack: () => decide(false) };
}

type Community = ReturnType<typeof useCommunityIdea>;

/** the collapsed hint and the panel: the same box as the personal guide's, always there while the idea is active */
export function WorldCommunityPanel({ community, engine, onPick, onMaterial }: { community: Community; engine: WorldEngine | null; onPick: (type: string, rot: number) => void; onMaterial: (label: string) => void }) {
    const { t } = useTranslation();
    const { idea, view, settings, setSettings } = community;
    if (!idea || !view) return null;
    const n = (v: number) => v.toLocaleString();
    const name = t(`world.community.items.${idea.id}.name`);
    const total = idea.total || view.total;
    const placed = Math.min(total, Math.max(idea.placed, view.have));
    const pct = percent(placed, total);
    const next = view.next;
    const show = () => {
        if (!next) return;
        engine?.setView({ x: next.x, z: next.z });
        engine?.flash({ x: next.x, y: next.y, z: next.z });
        onPick(next.type, next.rot);
    };
    const material = t(`worldBlocks.${next?.type ?? ''}`);
    return (
        <div className={`world-guide world-community ${settings.collapsed ? 'collapsed' : ''}`} role="region" aria-label={t('world.community.label')}>
            <div className="world-guide-head">
                <strong>
                    <i className="pi pi-users" aria-hidden="true" /> {name} · {pct}%
                </strong>
                <span className="world-guide-head-actions">
                    <button type="button" className="btn" onClick={() => setSettings({ collapsed: !settings.collapsed })} aria-expanded={!settings.collapsed} aria-label={t(settings.collapsed ? 'world.guide.expand' : 'world.guide.collapse')} title={t(settings.collapsed ? 'world.guide.expand' : 'world.guide.collapse')}>
                        <i className={`pi ${settings.collapsed ? 'pi-chevron-up' : 'pi-chevron-down'}`} aria-hidden="true" />
                    </button>
                </span>
            </div>
            {!settings.collapsed && (
                <>
                    <p className="muted world-guide-note">{t('world.community.shared')}</p>
                    <ul className="world-guide-phases">
                        <li>
                            <span>{t('world.community.progress')}</span>
                            <span className="world-guide-bar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={placed} aria-label={t('world.community.progress')}>
                                <i style={{ width: `${pct}%` }} />
                            </span>
                            <span className="muted">
                                {n(placed)}/{n(total)}
                            </span>
                        </li>
                    </ul>
                    <p className="world-guide-next" role="status" aria-live="polite">
                        <strong>{t('world.guide.next')}</strong>{' '}
                        {next ? (
                            <>
                                <Trans i18nKey="world.guide.nextBlock" values={{ name: material, x: next.x, y: next.y, z: next.z }} components={{ material: <button type="button" className="world-guide-material" title={t('world.guide.findMaterial')} onClick={() => onMaterial(material)} /> }} />{' '}
                                <button type="button" className="btn" onClick={show}>
                                    {t('world.guide.show')}
                                </button>
                            </>
                        ) : view.loading ? (
                            '…'
                        ) : (
                            t('world.guide.nextDone')
                        )}
                    </p>
                    <p className="muted world-guide-note">{t('world.community.exact')}</p>
                    <div className="world-guide-modes" role="group" aria-label={t('world.guide.modes')}>
                        {GUIDE_MODES.map((m) => (
                            <button key={m} type="button" className={`btn ${settings.mode === m ? 'btn-primary' : ''}`} aria-pressed={settings.mode === m} onClick={() => setSettings({ mode: m })}>
                                {t(`world.guide.mode.${m}`)}
                            </button>
                        ))}
                        {settings.mode === 'layer' && view.layers.length > 0 && (
                            <select value={view.layer ?? ''} data-wheel-step onWheel={(e) => wheelLayer(e.deltaY, view.layers, view.layer, (layer) => setSettings({ layer }))} onChange={(e) => setSettings({ layer: Number(e.target.value) })} aria-label={t('world.guide.layer')}>
                                {view.layers.map((y) => (
                                    <option key={y} value={y}>
                                        {t('world.guide.layerN', { n: y })}
                                    </option>
                                ))}
                            </select>
                        )}
                    </div>
                </>
            )}
        </div>
    );
}

/** progress as a percent with one decimal, rounded down so the last block alone shows the finish */
const percent = (placed: number, total: number): string => (Math.floor((placed / Math.max(1, total)) * 1000) / 10).toLocaleString(currentLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/**
 * the card in the Ideas window: what the idea is, how far it is, the way to try it on the map, and the choice to decline it (asked twice) or,
 * once declined, to take it back. A declined idea is the first of the Complex ideas; an active one tops every list.
 */
export function CommunityCard({ community, onShow }: { community: Community; onShow: () => void }) {
    const { t } = useTranslation();
    const { known, decline, takeBack } = community;
    const [sure, setSure] = useState(false);
    if (!known) return null;
    const pct = percent(known.placed, known.total);
    return (
        <div className="world-community-card" role="region" aria-label={t('world.community.label')}>
            <strong>
                <i className="pi pi-users" aria-hidden="true" /> {t('world.community.title')}: {t(`world.community.items.${known.id}.name`)} ({pct}%)
            </strong>
            <span>{t(`world.community.items.${known.id}.desc`)}</span>
            <span className="muted">{t('world.community.shared')}</span>
            <span className="world-community-actions">
                {known.optedOut ? (
                    <button type="button" className="btn btn-primary" onClick={() => void takeBack()} title={t('world.community.backHint')}>
                        <i className="pi pi-replay" aria-hidden="true" /> {t('world.community.back')}
                    </button>
                ) : (
                    <>
                        <button type="button" className="btn" onClick={onShow}>
                            <i className="pi pi-map" aria-hidden="true" /> {t('world.ideas.stats.try')}
                        </button>
                        {sure ? (
                            <>
                                <span role="alert">{t('world.community.leaveAsk')}</span>
                                <button type="button" className="btn btn-danger" onClick={() => void decline().then(() => setSure(false))}>
                                    {t('world.community.leaveYes')}
                                </button>
                                <button type="button" className="btn" onClick={() => setSure(false)}>
                                    {t('world.community.leaveNo')}
                                </button>
                            </>
                        ) : (
                            <button type="button" className="btn" onClick={() => setSure(true)} title={t('world.community.leaveHint')}>
                                <i className="pi pi-eye-off" aria-hidden="true" /> {t('world.community.leave')}
                            </button>
                        )}
                    </>
                )}
            </span>
        </div>
    );
}
