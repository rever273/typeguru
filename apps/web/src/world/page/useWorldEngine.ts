import { useCallback, useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { CommunityLand, CommunityStatus, WorldChanges, WorldState } from '@typeguru/contracts';
import { fetchSettings, fetchWorldChanges, fetchWorldChunks, fetchWorldSignTexts, fetchWorldTile, fetchWorldTileIndex, keptWorldTile } from '../../api';
import { playGreeting } from '../../practiceSounds';
import { WorldEngine, type Hover } from '../engine';
import { explorer } from '../explorer';
import { openFirstView, showProgress, type OpeningRun } from './firstView';
import type { useDailyTask } from '../goals/useDailyTask';
import type { IconWish } from '../iconOrder';
import { startIconPictures } from './iconPictures';
import { buildReport, RequestLog } from '../perfReport';
import { SignTextLoader } from '../signTexts';
import { WorldSync } from '../sync';
import type { useWorldPresence } from './useWorldPresence';
import type { WorldWallets } from './useWorldWallet';
import { ViewLoader } from '../viewLoader';
import { startMeasurements } from './worldMeasurements';
import { CAMERA_KEY, DEBUG_PANEL, HOME_TILES_KEY, store, TILES_KEY, type LiveView, type Notice, type Opening } from '../worldPageConfig';
import { playClickSound } from '../worldSounds';

type Daily = ReturnType<typeof useDailyTask>;

/** what the engine and the map tell the page: refs filled in by the hooks that come after, always read when called */
function useWorldListeners() {
    const onHover = useRef<(h: Hover, at?: { x: number; y: number }, tree?: {x: number; z: number}) => void>(() => {});
    const onClick = useRef<(h: Hover, touch: boolean, tree?: { x: number; z: number }) => void>(() => {});
    /** the frame over the monument and the names of builders follow the view */
    const placeMonument = useRef<() => void>(() => {});
    const placeActivity = useRef<() => void>(() => {});
    const showActivity = useRef<(c: WorldChanges) => void>(() => {});
    /** the outline of the monuments' land, kept for an engine made later */
    const reservedRuns = useRef<CommunityLand['runs'] | null>(null);
    /** the zone of the monument being built now: the building machines stay there (they leave a finished one) */
    const activeZone = useRef<NonNullable<NonNullable<CommunityStatus['active']>['zone']> | null>(null);
    return { onHover, onClick, placeMonument, placeActivity, showActivity, reservedRuns, activeZone };
}
export type WorldListeners = ReturnType<typeof useWorldListeners>;

/** the loader of the map: tiles, chunks and the changes of others, the newest answer about the points with them */
function connectSync({ engine, mine, wallets: { seq, applyServer }, showActivity, restoreProject, daily }: {
    engine: WorldEngine;
    mine: RefObject<Set<number>>;
    wallets: WorldWallets;
    showActivity: WorldListeners['showActivity'];
    restoreProject: RefObject<(id: number) => void>;
    daily: Daily;
}): WorldSync {
    return new WorldSync(
        engine,
        {
            chunks: (keys) =>
                fetchWorldChunks(keys).then((r) => {
                    for (const id of r.mine ?? []) mine.current.add(id);
                    return r;
                }),
            // the cacheable map: tiles kept by the browser and the edge; the keys tell which are current
            tileIndex: (tiles) =>
                fetchWorldTileIndex(tiles).then((r) => {
                    for (const id of r.mine ?? []) mine.current.add(id);
                    return r;
                }),
            tile: fetchWorldTile,
            keptTile: keptWorldTile,
            changes: (since) => {
                const stamp = ++seq.current.sent;
                return fetchWorldChanges(since).then((c) => {
                    for (const id of c.mine ?? []) mine.current.add(id);
                    return Object.assign(c, { stamp });
                });
            },
        },
        (c) => {
            applyServer((c as WorldChanges & { stamp?: number }).stamp ?? 0, c.wallet, c.figures);
            showActivity.current(c);
            for (const ch of c.changes) if (ch[1] === 'destroy') {
                restoreProject.current(ch[7]);
                daily.removed(ch[7]);
            }
            // the machines go to the monument's new blocks (engine: only those on its land)
            engine.construction(c.changes.filter((ch) => ch[1] === 'build').map((ch) => ({ x: ch[2], y: ch[3], z: ch[4] })));
        },
    );
}

/**
 * Makes the engine and everything that lives as long as it does: the map's loader, the sign texts, the first opening, the remembered view, the
 * pictures of the palette and the measurements. All of it ends when the page is left.
 */
export function useWorldEngine({ host, engineRef, syncRef, live, soundRef, presence, homeKeyRef, wallets, daily, restoreProject, refreshPlots, onLetter, show, offer, directLink, debugEl, setState, setFailed, setLoading, openHomeIdeas }: {
    host: RefObject<HTMLDivElement | null>;
    engineRef: RefObject<WorldEngine | null>;
    syncRef: RefObject<WorldSync | null>;
    live: RefObject<LiveView>;
    soundRef: RefObject<boolean>;
    presence: ReturnType<typeof useWorldPresence>;
    homeKeyRef: RefObject<string | undefined>;
    wallets: WorldWallets;
    daily: Daily;
    restoreProject: RefObject<(id: number) => void>;
    refreshPlots: RefObject<(force?: boolean) => void>;
    onLetter: RefObject<(id: number) => void>;
    show: (n: Notice | null) => void;
    /** opened from the offer of a home on another page */
    offer: boolean;
    directLink: RefObject<boolean>;
    debugEl: RefObject<HTMLElement | null>;
    setState: Dispatch<SetStateAction<WorldState | null>>;
    setFailed: Dispatch<SetStateAction<'webgl' | 'load' | null>>;
    setLoading: Dispatch<SetStateAction<Opening | null>>;
    openHomeIdeas: () => void;
}) {
    const listeners = useWorldListeners();
    const { onHover, onClick, placeMonument, placeActivity, showActivity, reservedRuns, activeZone } = listeners;
    const { onlineRef, recordHomeVisit } = presence;
    const { applyServer, serverWallet } = wallets;
    // D157: the timings of recent world requests and the opening time, for a lag report (kept in the page, sent only from its button)
    const requestLog = useRef<RequestLog | null>(null);
    const openedAt = useRef(performance.now());
    // D151: the blocks this person built (from the chunks and their own builds): prices depend on whose blocks are around
    const mine = useRef(new Set<number>());
    const signLoader = useRef<SignTextLoader | null>(null);
    const [icons, setIcons] = useState<Record<string, string>>({});
    const iconWish = useRef<IconWish>({ first: [], list: [] });
    /** the block cards on the screen now: their pictures are drawn first */
    const cardsInView = useRef(new Set<string>());
    const wakeIcons = useRef<() => void>(() => {});
    const mapDraw = useRef<(() => void) | null>(null);
    const subscribeMap = useCallback((draw: (() => void) | null) => {
        mapDraw.current = draw;
    }, []);
    const onView = useRef<() => void>(() => {});
    useEffect(() => {
        if (!host.current) return;
        let engine: WorldEngine;
        try {
            let soundEnabled: Promise<boolean> | undefined;
            engine = new WorldEngine(host.current, {
                onGreet: (voice) => {
                    explorer.click('greet');
                    if (!soundRef.current) return;
                    soundEnabled ??= fetchSettings().then(s => s.values.typingSoundsEnabled ?? true).catch(() => false);
                    playGreeting(voice, soundEnabled);
                },
                onHover: (h, at, tree) => onHover.current(h, at, tree),
                onClick: (h, touch, tree) => onClick.current(h, touch, tree),
                onLetter: (id) => onLetter.current(id),
                onHonk: () => {
                    explorer.click('horn');
                    if (soundRef.current) playClickSound('horn');
                },
                canGreet: () => live.current.mode === 'build' && !live.current.typeId,
                onView: () => onView.current(),
            });
        } catch {
            setFailed('webgl');
            return;
        }
        engineRef.current = engine;
        engine.setOnline(onlineRef.current);
        engine.setOwnHome(homeKeyRef.current);
        // guests: this page's own walker went into a finished home it passed; the server counts one per visitor, home and day
        engine.onHomeVisit = (key) => recordHomeVisit.current(key);
        const signs = new SignTextLoader(engine, fetchWorldSignTexts);
        signs.start();
        signLoader.current = signs;
        engine.onBoardsChange = () => signs.boardsChanged();
        if (reservedRuns.current) engine.setReserved(reservedRuns.current);
        engine.setMachineZone(activeZone.current);
        const log = new RequestLog();
        log.start();
        requestLog.current = log;
        openedAt.current = performance.now();
        // development, or ?worldDebug on any build: the measurements (docs/internal/typeworld-plan.md) read the renderer and the sync from here
        const debug = import.meta.env.DEV || new URLSearchParams(window.location.search).has('worldDebug');
        if (debug) (window as unknown as { __world?: WorldEngine }).__world = engine;
        const sync = connectSync({ engine, mine, wallets, showActivity, restoreProject, daily });
        syncRef.current = sync;
        if (debug) (window as unknown as { __worldSync?: WorldSync }).__worldSync = sync;
        const run: OpeningRun = { closed: false, phase: 'connect', placed: false, atHome: false };
        const progress = showProgress({ engine, sync, run, setLoading, onDrawn: () => keepTiles(run.atHome ? HOME_TILES_KEY : TILES_KEY) });
        let saveTimer: ReturnType<typeof setTimeout> | null = null;
        // somebody who saves data, a slow connection or a small device loads only what is on the screen
        const device = navigator as { deviceMemory?: number; connection?: { saveData?: boolean; effectiveType?: string } };
        const readsAhead = !device.connection?.saveData && (device.connection?.effectiveType ?? '4g') === '4g' && (device.deviceMemory ?? 8) > 4;
        const loader = new ViewLoader({
            view: () => engine.wantedChunks(),
            // nearest first; what was read before stays known, so only new ground is asked for
            load: (chunks) => sync.ensure(chunks),
            ahead: () => (readsAhead && sync.roomy && document.visibilityState === 'visible' ? engine.chunksAhead() : null),
            still: () => refreshPlots.current(false),
            loaded: () => engine.constructionFromNewest(),
        });
        let walked: { x: number; z: number } | null = null;
        onView.current = () => {
            // the way the view travelled; a jump (the map, a link, a search) is no walk
            const v = engine.view;
            if (walked) {
                const d = Math.hypot(v.x - walked.x, v.z - walked.z);
                if (d < 40) explorer.move(d);
            }
            walked = { x: v.x, z: v.z };
            loader.moved();
            placeMonument.current();
            placeActivity.current();
            mapDraw.current?.();
            if (saveTimer) clearTimeout(saveTimer);
            // only a view somebody has seen is remembered, never the engine's own before the first one is placed
            saveTimer = setTimeout(() => {
                if (!run.placed) return;
                store.set(CAMERA_KEY, engine.view);
                keepTiles();
            }, 800);
        };
        // the tiles of the view on the screen, for a quick start of the next visit (their keys are known once they are loaded)
        const keepTiles = (key = TILES_KEY) => {
            const tiles = sync.keysOf(engine.visibleChunks());
            if (tiles.length) store.set(key, tiles.slice(0, 64));
        };
        openFirstView({ engine, sync, run, progress, host, offer, directLink, serverWallet, setState, setLoading, setFailed, show, openHomeIdeas });
        const pictures = startIconPictures({ engine, wish: iconWish, inView: cardsInView, setIcons });
        wakeIcons.current = pictures.wake;
        const debugTimer = DEBUG_PANEL ? startMeasurements(engine, sync, debugEl) : null;
        return () => {
            run.closed = true;
            clearInterval(progress);
            wakeIcons.current = () => {};
            pictures.stop();
            sync.stop();
            signs.stop();
            signLoader.current = null;
            loader.stop();
            if (saveTimer) clearTimeout(saveTimer);
            if (debugTimer) clearInterval(debugTimer);
            log.stop();
            requestLog.current = null;
            if (run.placed) store.set(CAMERA_KEY, engine.view);
            engine.dispose();
            engineRef.current = null;
            syncRef.current = null;
        };
    }, [applyServer]);

    /** D157: the lag report of this moment (null while the world is not drawn) */
    const collectReport = useCallback(() => {
        const engine = engineRef.current;
        const sync = syncRef.current;
        if (!engine || !sync) return null;
        const now = performance.now();
        return buildReport({
            openedAt: openedAt.current,
            now,
            perf: engine.perf,
            lastRebuildMs: engine.lastRebuildMs,
            render: engine.renderer.info.render,
            meshes: engine.meshCount,
            blocks: engine.blockCount,
            drawn: engine.drawnCount,
            quality: engine.look,
            shadows: engine.renderer.shadowMap.enabled,
            pixelRatio: engine.renderer.getPixelRatio(),
            gpu: engine.gpu,
            software: engine.softwareRendering,
            chunks: sync.loadedChunks,
            chunkRequests: sync.requests,
            requests: requestLog.current?.requests(now) ?? [],
        });
    }, []);

    return { ...listeners, collectReport, icons, iconWish, cardsInView, wakeIcons, mine, signLoader, subscribeMap };
}
