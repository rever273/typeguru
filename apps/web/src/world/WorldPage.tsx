import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { isTouchDevice } from '../components/touchTyping';
import type { CommunityLand, CommunityStatus, WorldActionResult, WorldBlockInfo, WorldChanges, WorldFigures, WorldState, WorldWallet } from '@typeguru/contracts';
import {
    BLOCK_CATEGORIES,
    BLOCK_TYPES,
    blockType,
    buildFactor,
    buildPrice,
    destroyPrice,
    findShore,
    isSpecial,
    isUnlocked,
    isWallDecor,
    pickCoastChunk,
    placementError,
    removalError,
    removalKind,
    removalPrice,
    REMOVAL_FACTOR,
    wallRot,
    wallRotAt,
    WORLD,
    type BlockCategory,
    type NeighbourAt,
    type UnlockProgress,
} from '@typeguru/core';
import { ApiRequestError, fetchCommunity, fetchCommunityLand, fetchSettings, fetchWorldBlock, fetchWorldChanges, fetchWorldChunks, fetchWorldTile, fetchWorldTileIndex, fetchWorldState, worldBuild, worldPresence, worldDestroy, worldUndo } from '../api';
import { playGreeting } from '../practiceSounds';
import { placementSound, playBlockSound } from './blockSounds';
import { currentLocale } from '../i18n';
import { WorldEngine, type Block, type CameraView, type Hover } from './engine';
import { lockShort, lockText } from './locks';
import { isPendingId, PENDING_BASE, WorldSync, type SyncBlock } from './sync';
import { WorldAdmin } from './WorldAdmin';
import { WorldIdeas } from './WorldIdeas';
import { WorldMiniMap } from './WorldMiniMap';
import { buildReport, RequestLog } from './perfReport';
import { WorldReport } from './WorldReport';
import '../styles/08-world.css';

/**
 * TypeWorld (D126): the shared building world. Points come from ordinary lessons; here they buy single blocks. This page is loaded only
 * when it is opened (its own bundle with Three.js), and it stops drawing and asking the server when it is closed or hidden.
 */

type Mode = 'build' | 'destroy';
/** rot: the turn to build with (wall decor turns itself to face away from its wall) */
type Target = { kind: 'build'; x: number; y: number; z: number; rot: number } | { kind: 'destroy'; block: Block };
interface Notice {
    key: string;
    values?: Record<string, unknown>;
    tone: 'info' | 'bad';
    practice?: boolean;
    login?: boolean;
}

const CAMERA_KEY = 'tg_world_camera';
/** the loading line of the first opening goes away after this long at the latest */
const OPENING_MS = 30_000;
const RECENT_KEY = 'tg_world_recent';
const DESTROY_KEY = 'tg_world_destroy_ok';
const SEED_KEY = 'tg_world_seed';
const DRAG_KEY = 'tg_world_drag_rotate';
const SOUND_KEY = 'tg_world_sound';
// D145: a new key, so the plain look saved as a phone's old default is not kept; only a choice (or a slow device) is saved
const QUALITY_KEY = 'tg_world_quality_v2';
/** ?worldDebug in the address: the measurements panel over the map (technical, not translated; nothing is sent anywhere) */
const DEBUG_PANEL = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('worldDebug');
/** two small plain values (a hover line, a price tag) are the same */
const sameValue = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);
// D151: an administrator's switch between admin mode and ordinary play, and the one-time note after a person's first block
const ADMIN_KEY = 'tg_world_admin_mode';
const FIRST_KEY = 'tg_world_first_block';
/** D153: whether the small map is shown */
const MAP_KEY = 'tg_world_map';
const UNDO_SECONDS = 5;
/** D152: the last own builds that the Undo button takes back, newest first, one per press */
const UNDO_BUILDS = 5;
/** D152: how long the button stays after the last build or undo (each entry must also be under a minute old: the server's limit) */
const BUILD_UNDO_SECONDS = 8;
const store = {
    get<T>(key: string, fallback: T): T {
        try {
            const v = localStorage.getItem(key);
            return v == null ? fallback : (JSON.parse(v) as T);
        } catch {
            return fallback;
        }
    },
    set(key: string, value: unknown): void {
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch {
            /* unavailable */
        }
    },
};
const requestId = (): string => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`);
const seedOf = (): number => {
    let s = store.get<number>(SEED_KEY, 0);
    if (!s) store.set(SEED_KEY, (s = 1 + Math.floor(Math.random() * 1_000_000)));
    return s;
};

const CATEGORY_ICONS: Record<BlockCategory | 'all', string> = {
    all: 'pi-th-large',
    terrain: 'pi-terrain',
    roads: 'pi-road',
    construction: 'pi-brick',
    architecture: 'pi-landmark',
    decor: 'pi-image',
    stone: 'pi-stone',
    wood: 'pi-wood',
    colors: 'pi-palette',
    nature: 'pi-tree',
    letters: 'pi-key-a',
    fantasy: 'pi-castle',
    space: 'pi-planet',
    street: 'pi-car',
    harbor: 'pi-anchor',
    winter: 'pi-snowflake',
    unique: 'pi-crown',
};

/** the short controls list: a phone gets only what a finger does; the full rules are in the description of TypeWorld */
const HELP_MOUSE = [
    ['click', 'pi-plus-circle'],
    ['under', 'pi-arrow-down'],
    ['drag', 'pi-arrows-alt'],
    ['pan', 'pi-sync'],
    ['zoom', 'pi-search-plus'],
    ['keys', 'pi-keyboard'],
    ['look', 'pi-eye'],
    ['rules', 'pi-info-circle'],
] as const;
const HELP_TOUCH = [
    ['touch', 'pi-mobile'],
    ['look', 'pi-eye'],
    ['rules', 'pi-info-circle'],
] as const;

const EMPTY_WALLET: WorldWallet = { balance: 0, earned: 0, buildSpent: 0, destroySpent: 0, built: 0, destroyed: 0 };
const NO_PROGRESS: UnlockProgress = { letters: 0, lessons: 0 };

export function WorldPage({ onNavigate }: { onNavigate: (path: string) => void }) {
    const { t } = useTranslation();
    const host = useRef<HTMLDivElement>(null);
    const engineRef = useRef<WorldEngine | null>(null);
    const syncRef = useRef<WorldSync | null>(null);
    // D157: the timings of recent world requests and the opening time, for a lag report (kept in the page, sent only from its button)
    const requestLog = useRef<RequestLog | null>(null);
    const openedAt = useRef(performance.now());
    const [state, setState] = useState<WorldState | null>(null);
    // people online: a heartbeat of this open page once a minute while the tab is visible. The id is random, kept only in this
    // tab's sessionStorage so a reload is the same page (not a second one for 150 seconds); its last two hex digits are the look code
    const [online, setOnline] = useState<number | null>(null);
    const onlineRef = useRef<Awaited<ReturnType<typeof worldPresence>>>({ online: 0 });
    useEffect(() => {
        const look = (seedOf() % 100).toString(16).padStart(2, '0');
        let kept: string | null = null;
        try { kept = sessionStorage.getItem('tg_world_viewer'); } catch { /* storage off */ }
        const viewer = kept && /^[0-9a-f]{24}$/.test(kept.slice(0, 24)) && kept.length === 26 ? kept.slice(0, 24) + look
            : Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('') + look;
        try { sessionStorage.setItem('tg_world_viewer', viewer); } catch { /* storage off */ }
        let off = false;
        const beat = () => {
            if (document.visibilityState === 'hidden') return;
            worldPresence(viewer).then((r) => {
                if (off) return;
                onlineRef.current = r;
                engineRef.current?.setOnline(r);
                setOnline(r.online);
            }).catch(() => {});
        };
        beat();
        const timer = window.setInterval(beat, 60_000);
        document.addEventListener('visibilitychange', beat);
        return () => { off = true; window.clearInterval(timer); document.removeEventListener('visibilitychange', beat); };
    }, []);
    const [failed, setFailed] = useState<'webgl' | 'load' | null>(null);
    // the first opening, step by step: the state, then the map around the first view, then its drawing (share: the bar, 0..1)
    const [loading, setLoading] = useState<{ step: 'connect' | 'map' | 'draw'; share: number } | null>({ step: 'connect', share: 0.05 });
    const [mode, setMode] = useState<Mode>('build');
    // no block is chosen at first: the cursor only looks around (D133); a click on the chosen card lets go of it again
    const [typeId, setTypeId] = useState<string | null>(null);
    // the block under the cursor: who built it and when (fetched after a short pause, once per block)
    const [tipId, setTipId] = useState<number | null>(null);
    const tipPos = useRef({ x: 0, y: 0 });
    const tipEl = useRef<HTMLDivElement | null>(null);
    const [infos, setInfos] = useState<Record<number, WorldBlockInfo | 'gone'>>({});
    const infosRef = useRef(infos);
    infosRef.current = infos;
    const stage = useRef<HTMLDivElement>(null);
    const asked = useRef(new Set<number>());
    const [rot, setRot] = useState(0);
    const [category, setCategory] = useState<BlockCategory | 'all'>('terrain');
    const [search, setSearch] = useState('');
    const [recent, setRecent] = useState<string[]>(() => store.get<string[]>(RECENT_KEY, []).filter((id) => blockType(id)));
    const [icons, setIcons] = useState<Record<string, string>>({});
    const [hoverLine, setHoverLineState] = useState<{ key: string; values?: Record<string, unknown>; bad: boolean; at?: [number, number, number] } | null>(null);
    // the pointer moves many times a second: an unchanged line or price keeps the page as it is (no re-render of the whole World page)
    const setHoverLine = useCallback((v: typeof hoverLine) => setHoverLineState((p) => (sameValue(p, v) ? p : v)), []);
    const [pending, setPending] = useState<Target | null>(null);
    const [notice, setNotice] = useState<Notice | null>(null);
    const [details, setDetails] = useState(false);
    const [help, setHelp] = useState(false);
    const [touch] = useState(isTouchDevice);
    const [warnDestroy, setWarnDestroy] = useState(false);
    const [paletteOpen, setPaletteOpen] = useState(true);
    const iconPriority = useRef<string[]>([]);
    const wakeIcons = useRef<() => void>(() => {});
    // the main button moves the view; while this is on, it turns the view (D127)
    const [dragRotate, setDragRotate] = useState(() => store.get<boolean>(DRAG_KEY, false));
    const [soundOn, setSoundOn] = useState(() => store.get<boolean>(SOUND_KEY, true));
    const soundRef = useRef(soundOn);
    const toggleSound = () => {
        const enabled = !soundRef.current;
        soundRef.current = enabled;
        setSoundOn(enabled);
        store.set(SOUND_KEY, enabled);
        if (enabled) playBlockSound('wood');
    };
    // D145: shadows and relief by default on every device; one that really cannot keep up falls back to the plain look by itself
    const [quality, setQualityState] = useState<'beautiful' | 'simple'>(() => store.get<'beautiful' | 'simple'>(QUALITY_KEY, 'beautiful'));
    const softwareChecked = useRef(false);
    const setQuality = useCallback((q: 'beautiful' | 'simple') => {
        store.set(QUALITY_KEY, q);
        setQualityState(q);
    }, []);
    // the last own build can be taken back for a few seconds (D127)
    // D144: and the last removal, which waits that long before it is sent (actionId: the block id)
    // D152: up to UNDO_BUILDS own builds are taken back one after another (count: how many are left)
    const [undo, setUndo] = useState<{ kind: 'build' | 'destroy'; actionId: number; left: number; count?: number } | null>(null);
    const undoable = useRef<Array<{ block: SyncBlock; at: number }>>([]);
    // D152: changes go to the server one after another (a block on a block just placed needs that one stored first); the page shows them at
    // once. `owed`: the prices of builds shown but not yet answered, kept off every wallet the server sends meanwhile
    const queue = useRef<Promise<unknown>>(Promise.resolve());
    const owed = useRef(0);
    /** the newest wallet the server sent; the balance shown is it minus `owed` */
    const serverWallet = useRef<WorldWallet | null>(null);
    const showBalance = () => {
        const w = serverWallet.current;
        if (w) setState((s) => (s ? { ...s, wallet: { ...w, balance: Math.max(0, w.balance - owed.current) } } : s));
    };
    const unanswered = useRef(0);
    const pendingSeq = useRef(0);
    // D151: admin mode (administrators only): no points, land anywhere, blocks signed "admin"
    const [adminMode, setAdminModeState] = useState(() => store.get<boolean>(ADMIN_KEY, true));
    const setAdminMode = (on: boolean) => {
        store.set(ADMIN_KEY, on);
        setAdminModeState(on);
    };
    const adminOn = Boolean(state?.admin && adminMode);
    const [adminOpen, setAdminOpen] = useState(false);
    const [ideasOpen, setIdeasOpen] = useState(false);
    const [reportOpen, setReportOpen] = useState(false);
    // D153: the small map of the world; it redraws its frame when the view moves
    const [mapOpen, setMapOpenState] = useState(() => store.get<boolean>(MAP_KEY, false));
    const setMapOpen = (on: boolean) => {
        store.set(MAP_KEY, on);
        setMapOpenState(on);
    };
    const mapDraw = useRef<(() => void) | null>(null);
    const subscribeMap = useCallback((draw: (() => void) | null) => {
        mapDraw.current = draw;
    }, []);
    const [firstBlock, setFirstBlock] = useState(false);
    // D151: the price next to the pointer (with its multiplier)
    const debugEl = useRef<HTMLPreElement | null>(null);
    const [priceTag, setPriceTagState] = useState<{ text: string; bad: boolean } | null>(null);
    const setPriceTag = useCallback((v: typeof priceTag) => setPriceTagState((p) => (sameValue(p, v) ? p : v)), []);
    const tagEl = useRef<HTMLDivElement | null>(null);
    const cursor = useRef<{ x: number; y: number } | null>(null);
    // D151: the blocks this person built (from the chunks and their own builds): prices depend on whose blocks are around
    const mine = useRef(new Set<number>());
    // the newest answer wins: wallet and figures from an older request never replace newer ones
    const seq = useRef({ sent: 0, applied: 0 });
    const live = useRef({ mode, typeId, rot, state, adminOn });
    live.current = { mode, typeId, rot, state, adminOn };
    /** D167/D172: the notice for a special piece this person has not opened yet, or null (open, not special, or admin mode) */
    const lockOf = (id: string | null | undefined, s: { progress?: UnlockProgress } | null = live.current.state): Notice | null => {
        const b = id ? blockType(id) : undefined;
        const have = s?.progress ?? NO_PROGRESS;
        if (!b || !isSpecial(b) || live.current.adminOn || isUnlocked(b, have)) return null;
        return {
            ...lockText(b, have, t(`worldBlocks.${b.id}`), (v) => v.toLocaleString(currentLocale()), (key, values) => t(key, values)),
            tone: 'info',
            practice: true,
        };
    };
    const inFlight = useRef(new Set<string>());
    const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const lastNotice = useRef({ text: '', at: 0 });
    const fmt = useCallback((n: number) => n.toLocaleString(currentLocale()), []);

    const show = useCallback((n: Notice | null) => {
        if (noticeTimer.current) clearTimeout(noticeTimer.current);
        if (!n) {
            setNotice(null);
            return;
        }
        // the same message again within two seconds is not shown twice
        const text = `${n.key}|${JSON.stringify(n.values ?? {})}`;
        const now = Date.now();
        if (lastNotice.current.text === text && now - lastNotice.current.at < 2000) return;
        lastNotice.current = { text, at: now };
        setNotice(n);
        noticeTimer.current = setTimeout(() => setNotice(null), n.practice || n.login ? 9000 : 4500);
    }, []);

    const applyServer = useCallback((stamp: number, wallet: WorldWallet, figures: WorldFigures) => {
        if (stamp < seq.current.applied) return;
        seq.current.applied = stamp;
        serverWallet.current = wallet;
        const balance = Math.max(0, wallet.balance - owed.current);
        setState((s) => (s ? { ...s, wallet: { ...wallet, balance }, figures } : s));
    }, []);

    // ---------- the view, the map and the timer ----------

    const refreshChunks = useRef<() => void>(() => {});
    useEffect(() => {
        if (!host.current) return;
        let engine: WorldEngine;
        try {
            let soundEnabled: Promise<boolean> | undefined;
            engine = new WorldEngine(host.current, {
                onGreet: (voice) => {
                    if (!soundRef.current) return;
                    soundEnabled ??= fetchSettings().then(s => s.values.typingSoundsEnabled ?? true).catch(() => false);
                    playGreeting(voice, soundEnabled);
                },
                onHover: (h, at) => onHover.current(h, at),
                onClick: (h, touch) => onClick.current(h, touch),
                canGreet: () => live.current.mode === 'build' && !live.current.typeId,
                onView: () => onView.current(),
            });
        } catch {
            setFailed('webgl');
            return;
        }
        engineRef.current = engine;
        engine.setOnline(onlineRef.current);
        if (reservedRuns.current) engine.setReserved(reservedRuns.current);
        const log = new RequestLog();
        log.start();
        requestLog.current = log;
        openedAt.current = performance.now();
        // development, or ?worldDebug on any build: the measurements (docs/internal/typeworld-plan.md) read the renderer and the sync from here
        const debug = import.meta.env.DEV || new URLSearchParams(window.location.search).has('worldDebug');
        if (debug) (window as unknown as { __world?: WorldEngine }).__world = engine;
        const sync = new WorldSync(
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
                changes: (since) => {
                    const stamp = ++seq.current.sent;
                    return fetchWorldChanges(since).then((c) => (((c as WorldChanges & { stamp?: number }).stamp = stamp), c));
                },
            },
            (c) => {
                applyServer((c as WorldChanges & { stamp?: number }).stamp ?? 0, c.wallet, c.figures);
                showActivity.current(c);
                // the machines go to the monument's new blocks (engine: only those on its land)
                engine.construction(c.changes.filter((ch) => ch[1] === 'build').map((ch) => ({ x: ch[2], y: ch[3], z: ch[4] })));
            },
        );
        syncRef.current = sync;
        if (debug) (window as unknown as { __worldSync?: WorldSync }).__worldSync = sync;
        let closed = false;
        // the loading line: 'connect' until the state, 'map' until the chunks in view are known (after the first view is placed),
        // 'draw' until their meshes are built; given up after OPENING_MS whatever happens (a failed chunk waits for its retry)
        let phase: 'connect' | 'map' | 'draw' = 'connect';
        let placed = false;
        let mostLeft = 0;
        const openedAtMs = performance.now();
        const show = (step: 'connect' | 'map' | 'draw', share: number) =>
            setLoading((prev) => (prev && prev.step === step && Math.abs(prev.share - share) < 0.02 ? prev : { step, share }));
        const openingTimer = setInterval(() => {
            if (closed) return;
            const late = performance.now() - openedAtMs > OPENING_MS;
            if (phase === 'connect') return show('connect', 0.08);
            if (phase === 'map') {
                if (!placed && !late) return show('map', 0.15);
                const keys = engine.visibleChunks();
                const known = keys.filter(([cx, cz]) => sync.isLoaded(cx, cz)).length;
                if (known < keys.length && !late) return show('map', 0.15 + (0.55 * known) / keys.length);
                phase = 'draw';
            }
            const left = engine.pendingRebuild;
            mostLeft = Math.max(mostLeft, left);
            if (!engine.rebuilding || late) {
                clearInterval(openingTimer);
                setLoading(null);
                engine.constructionFromNewest();
                return;
            }
            show('draw', 0.7 + 0.3 * (mostLeft ? 1 - left / mostLeft : 1));
        }, 120);
        let loadTimer: ReturnType<typeof setTimeout> | null = null;
        let saveTimer: ReturnType<typeof setTimeout> | null = null;
        const load = () => {
            if (loadTimer) clearTimeout(loadTimer);
            loadTimer = setTimeout(() => {
                // nearest first; what was read before stays known, so only new ground is asked for
                sync
                    .ensure(engine.visibleChunks())
                    .then(() => engine.constructionFromNewest())
                    .catch(() => {});
            }, 250);
        };
        refreshChunks.current = load;
        onView.current = () => {
            load();
            placeMonument.current();
            placeActivity.current();
            mapDraw.current?.();
            if (saveTimer) clearTimeout(saveTimer);
            saveTimer = setTimeout(() => store.set(CAMERA_KEY, engine.view), 800);
        };
        const saved = store.get<CameraView | null>(CAMERA_KEY, null);
        (async () => {
            try {
                const s = await fetchWorldState(!saved);
                if (closed) return;
                sync.since = s.revision;
                serverWallet.current = s.wallet;
                setState(s);
                phase = 'map';
                // D168: "Look" on the practice page opens the world at a shared monument (?x=..&z=..)
                const asked = new URLSearchParams(window.location.search);
                const ax = Number(asked.get('x'));
                const az = Number(asked.get('z'));
                const ay = Number(asked.get('y'));
                const inWorld = (v: number) => Number.isSafeInteger(v) && Math.abs(v) <= WORLD.maxXZ;
                // the place is used once: a reload opens the saved view again
                if (asked.has('x') || asked.has('z')) window.history.replaceState(window.history.state, '', window.location.pathname);
                if (asked.has('x') && asked.has('z') && inWorld(ax) && inWorld(az)) {
                    await goHome(engine, sync, [ax, az]);
                    // the person's own block: framed in gold until the page closes
                    if (asked.has('y') && Number.isSafeInteger(ay) && ay >= 0 && ay <= WORLD.maxY) engine.mark({ x: ax, y: ay, z: az });
                }
                else if (saved && Number.isFinite(saved.x)) engine.setView(saved);
                // D151: a builder's first view opens at their newest block, wherever the world has grown since
                else if (s.home) await goHome(engine, sync, s.home);
                else await goCoast(engine, sync, s, seedOf());
                placed = true;
                sync.start();
            } catch {
                clearInterval(openingTimer);
                if (!closed) {
                    setLoading(null);
                    setFailed('load');
                }
            }
        })();
        // Render one picture per task to keep GPU readbacks from blocking a whole batch.
        let iconTimer: ReturnType<typeof setTimeout> | null = null;
        const remaining = new Set(BLOCK_TYPES.map((b) => b.id));
        let made: Record<string, string> = {};
        let madeCount = 0;
        const next = () => {
            iconTimer = null;
            if (closed) return;
            if (document.visibilityState === 'hidden') return;
            // the world first: while the loaded area is still being drawn (the first opening) the pictures wait, a readback each
            if (engine.rebuilding) {
                iconTimer = setTimeout(next, 120);
                return;
            }
            const id = iconPriority.current.find((candidate) => remaining.has(candidate));
            if (!id) {
                if (madeCount) {
                    const batch = made;
                    made = {};
                    madeCount = 0;
                    setIcons((m) => ({ ...m, ...batch }));
                }
                return;
            }
            remaining.delete(id);
            made[id] = engine.icon(id);
            madeCount++;
            if (madeCount === 4 || !iconPriority.current.some((candidate) => remaining.has(candidate))) {
                const batch = made;
                made = {};
                madeCount = 0;
                setIcons((m) => ({ ...m, ...batch }));
            }
            if (iconPriority.current.some((candidate) => remaining.has(candidate))) iconTimer = setTimeout(next, 0);
        };
        const wake = () => { if (!closed && !iconTimer) iconTimer = setTimeout(next, 0); };
        wakeIcons.current = wake;
        document.addEventListener('visibilitychange', wake);
        iconTimer = setTimeout(next, 50);
        // ?worldDebug: the measurements panel (docs/internal/typeworld-performance-plan.md, Phase 0), written straight into its element
        let debugTimer: ReturnType<typeof setInterval> | null = null;
        if (DEBUG_PANEL) {
            let frames = engine.frames;
            let at = performance.now();
            debugTimer = setInterval(() => {
                const el = debugEl.current;
                if (!el) return;
                const now = performance.now();
                const fps = ((engine.frames - frames) * 1000) / (now - at);
                frames = engine.frames;
                at = now;
                const info = engine.renderer.info;
                const calls = (path: string) => {
                    const list = performance.getEntriesByType('resource').filter((e) => e.name.includes(path)) as PerformanceResourceTiming[];
                    const e = list[list.length - 1];
                    if (!e) return '-';
                    const server = e.serverTiming?.map((s) => `${s.name} ${Math.round(s.duration)}${s.description ? ` (${s.description})` : ''}`).join(', ');
                    return `${Math.round(e.duration)} ms${server ? ` [${server}]` : ''} x${list.length}`;
                };
                el.textContent = [
                    `fps ${fps.toFixed(0)} (frames drawn only while something changes)`,
                    `draw calls ${info.render.calls}, triangles ${info.render.triangles}, meshes ${engine.meshCount}`,
                    `blocks ${engine.blockCount}, drawn ${engine.drawnCount}, last rebuild ${engine.lastRebuildMs.toFixed(1)} ms`,
                    `pixel ratio ${engine.renderer.getPixelRatio()}, shadows ${engine.renderer.shadowMap.enabled ? 'on' : 'off'}`,
                    `gpu ${engine.gpu || '?'}${engine.softwareRendering ? ' (SOFTWARE)' : ''}`,
                    `chunks ${sync.loadedChunks}, chunk requests ${sync.requests}`,
                    `last tile keys ${calls('/world/tiles')}`,
                    `last tile ${calls('/world/tile/')}`,
                    `last build ${calls('/world/build')}`,
                    `last poll ${calls('/world/changes')}`,
                ].join('\n');
            }, 500);
        }
        return () => {
            closed = true;
            clearInterval(openingTimer);
            wakeIcons.current = () => {};
            document.removeEventListener('visibilitychange', wake);
            sync.stop();
            for (const timer of [loadTimer, saveTimer, iconTimer]) if (timer) clearTimeout(timer);
            if (debugTimer) clearInterval(debugTimer);
            log.stop();
            requestLog.current = null;
            store.set(CAMERA_KEY, engine.view);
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

    // ---------- hover, click and the paid change ----------

    const targetOf = (h: Hover): Target | null => {
        const { mode: m } = live.current;
        if (!h) return null;
        if (m === 'build' && !live.current.typeId) return null;
        if (m === 'destroy') return h.kind === 'block' ? { kind: 'destroy', block: h.block } : null;
        const { rot: r, typeId: id } = live.current;
        if (h.kind === 'water') return { kind: 'build', x: h.x, y: 0, z: h.z, rot: r };
        const cell = (x: number, y: number, z: number, facing: number | null): Target => {
            // D143: wall decor faces away from the wall it was pointed at, or turns to a wall next to the cell
            const engine = engineRef.current;
            if (!isWallDecor(id ?? undefined) || !engine) return { kind: 'build', x, y, z, rot: r };
            const map = { has: engine.has, typeAt: (a: number, b: number, c: number) => engine.blockAt(a, b, c)?.type };
            return { kind: 'build', x, y, z, rot: facing ?? wallRotAt(map, x, y, z, r) };
        };
        // Shift: the cell under the block (under a canopy, which the camera cannot see from below)
        if (shiftRef.current) return h.block.y >= 2 ? cell(h.block.x, h.block.y - 1, h.block.z, null) : null;
        const [nx, ny, nz] = h.normal;
        const y = h.block.y + ny;
        if (y < 0 || y > WORLD.maxY) return null;
        return cell(h.block.x + nx, y, h.block.z + nz, ny === 0 ? wallRot(nx, nz) : null);
    };

    /** why the target cannot be done (null: it can), from what this page knows; the server decides */
    const refusal = (target: Target): string | null => {
        const engine = engineRef.current;
        const { typeId: id, state: s } = live.current;
        if (!engine || !s) return 'LOADING';
        if (target.kind === 'build' && !id) return 'LOADING';
        // D168: a monument's land is kept for it (the administrator included)
        if (target.kind === 'build' ? engine.isReserved(target.x, target.z) : engine.isReserved(target.block.x, target.block.z)) return 'ZONE_RESERVED';
        const map = {
            has: engine.has,
            land: s.figures.land,
            typeAt: (x: number, y: number, z: number) => engine.blockAt(x, y, z)?.type,
            rotAt: (x: number, y: number, z: number) => engine.blockAt(x, y, z)?.rot,
            decorRots: engine.decorRots,
        };
        if (target.kind === 'build') return placementError(map, id!, target.x, target.y, target.z, blockType(id!)?.rotatable ? target.rot : 0, live.current.adminOn);
        return removalError(map, target.block.x, target.block.y, target.block.z);
    };
    /** D148: one's own block of the last minute is taken back for free (the server allows a little more, for the wait before sending) */
    const ownBuilt = useRef(new Map<number, number>());
    const revisedRemovalPrices = useRef(new Map<number, number>());
    const freeRemoval = (block: Block): boolean => {
        const built = ownBuilt.current.get(block.id);
        if (built !== undefined) return Date.now() - built < WORLD.freeRemovalMs;
        const known = infosRef.current[block.id];
        return Boolean(known && known !== 'gone' && known.mine && Date.now() - Date.parse(known.createdAt) < WORLD.freeRemovalMs);
    };
    const isMine = (id: number): boolean => {
        if (mine.current.has(id) || ownBuilt.current.has(id)) return true;
        const known = infosRef.current[id];
        return Boolean(known && known !== 'gone' && known.mine);
    };
    /** D151: the blocks around a change as this person sees them (whose they are and in which order they were built) */
    const neighbours: NeighbourAt = (x, y, z) => {
        const b = engineRef.current?.blockAt(x, y, z);
        return b ? { id: b.id, mine: isMine(b.id) } : undefined;
    };
    /** the price this page expects and its multiplier of the build price (null: free or admin, no multiplier shown) */
    const quoteOf = (target: Target): { price: number; factor: number | null } => {
        if (live.current.adminOn) return { price: 0, factor: null };
        if (target.kind === 'destroy') {
            const bt = blockType(target.block.type);
            if (freeRemoval(target.block)) return { price: 0, factor: null };
            if (!bt) return { price: 0, factor: null };
            const revised = revisedRemovalPrices.current.get(target.block.id);
            if (revised !== undefined) return { price: revised, factor: null };
            const kind = removalKind(target.block, isMine(target.block.id), neighbours);
            return { price: removalPrice(bt, kind), factor: REMOVAL_FACTOR[kind] };
        }
        const bt = live.current.typeId ? blockType(live.current.typeId) : undefined;
        if (!bt) return { price: 0, factor: null };
        const factor = buildFactor(bt.id, target.x, target.y, target.z, bt.rotatable ? target.rot : 0, neighbours);
        return { price: buildPrice(bt) * factor, factor };
    };
    const priceOf = (target: Target): number => quoteOf(target).price;
    const factorText = (f: number) => (f === 0.5 ? '½' : String(f));
    const placeTag = (el: HTMLElement) => {
        const at = cursor.current;
        if (!at) return;
        el.style.transform = `translate(${at.x + 14}px, ${at.y + 14}px)`;
    };

    const preview = (target: Target | null) => {
        const engine = engineRef.current;
        if (!engine) return;
        if (!target) {
            engine.setGhost(null);
            setHoverLine(null);
            setPriceTag(null);
            return;
        }
        const why = refusal(target);
        const { price, factor } = quoteOf(target);
        const short = (live.current.state?.wallet.balance ?? 0) < price;
        // D151: the real price at the pointer, the multiplier in brackets (an admin's change shows "admin")
        setPriceTag(
            why || !cursor.current
                ? null
                : { text: `${fmt(price)}${live.current.adminOn ? ' (admin)' : factor !== null ? ` (×${factorText(factor)})` : ''}`, bad: short },
        );
        if (target.kind === 'build') {
            engine.setGhost({
                x: target.x,
                y: target.y,
                z: target.z,
                type: live.current.typeId ?? undefined,
                rot: target.rot,
                tone: why || short ? 'bad' : 'ok',
            });
            setHoverLine(
                why
                    ? { key: `world.errors.${why}`, bad: true, at: [target.x, target.y, target.z] }
                    : {
                          key: 'world.hover.build',
                          values: { name: t(`worldBlocks.${live.current.typeId ?? ''}`), price: fmt(price), x: target.x, y: target.y, z: target.z },
                          bad: short,
                      },
            );
        } else {
            const b = target.block;
            engine.setGhost({ x: b.x, y: b.y, z: b.z, rot: b.rot, tone: why ? 'bad' : 'destroy' });
            setHoverLine(
                why
                    ? { key: `world.errors.${why}`, bad: true, at: [b.x, b.y, b.z] }
                    : price === 0
                      ? { key: 'world.hover.destroyFree', values: { name: t(`worldBlocks.${b.type}`), x: b.x, y: b.y, z: b.z }, bad: false }
                      : { key: 'world.hover.destroy', values: { name: t(`worldBlocks.${b.type}`), price: fmt(price), x: b.x, y: b.y, z: b.z }, bad: true },
            );
        }
    };

    const act = async (target: Target) => {
        const engine = engineRef.current;
        const sync = syncRef.current;
        const s = live.current.state;
        if (!engine || !sync || !s) return;
        // D152: a block shown before the server answered cannot be removed yet (Undo takes it back once it is stored)
        if (target.kind === 'destroy' && (isPendingId(target.block.id) || !engine.blockById(target.block.id))) return;
        if (!s.signedIn) return show({ key: 'world.signIn', tone: 'info', login: true });
        if (!s.canEdit) return show({ key: s.mode === 'read_only' ? 'world.errors.WORLD_READ_ONLY' : 'world.errors.WORLD_BLOCKED', tone: 'bad' });
        if (target.kind === 'destroy' && s.mode === 'no_destroy') return show({ key: 'world.errors.WORLD_DESTROY_OFF', tone: 'bad' });
        if (target.kind === 'destroy' && !store.get<boolean>(DESTROY_KEY, false)) {
            setWarnDestroy(true);
            return;
        }
        if (target.kind === 'build') {
            const waiting = pendingDestroy.current?.block;
            const flushing = flushDestroy();
            if (waiting && Math.abs(waiting.x - target.x) <= 1 && Math.abs(waiting.z - target.z) <= 1) {
                if ((await flushing) === false || syncRef.current !== sync) return;
            }
        }
        const why = refusal(target);
        if (why) return show({ key: `world.errors.${why}`, tone: 'bad' });
        // Tile snapshots already supply owned IDs. The ordered server request validates the
        // quoted price and can recognise a free removal even if the block details were never opened.
        if (target.kind === 'destroy') return deferDestroy(target.block, priceOf(target), live.current.adminOn);
        // D167: a special piece needs its letters first (the server checks again).
        const lock = lockOf(live.current.typeId);
        if (lock) return show(lock);
        const price = priceOf(target);
        if (!live.current.adminOn && s.wallet.balance < price)
            return show({
                key: 'world.notEnough',
                values: { price: fmt(price), balance: fmt(s.wallet.balance), missing: fmt(price - s.wallet.balance) },
                tone: 'bad',
                practice: true,
            });
        await commit(target, price, live.current.typeId);
    };


    /**
     * D144: a removal waits UNDO_SECONDS before it is sent, so a mistake is taken back for free: the block only disappears from this page
     * meanwhile. The next change, leaving the page or hiding it sends it at once (so later changes see the map the server will have).
     */
    const pendingDestroy = useRef<{ block: Block; price: number; admin: boolean; timer: ReturnType<typeof setTimeout> } | null>(null);
    const deferDestroy = (block: Block, price: number, admin: boolean) => {
        const sync = syncRef.current;
        if (!sync) return;
        // a removal still waiting is sent first: replacing it would leave its block hidden here and never removed (two quick removals)
        if (pendingDestroy.current) void flushDestroy();
        sync.hide(block.id);
        if (soundRef.current) playBlockSound('remove');
        const timer = setTimeout(() => void flushDestroy(), UNDO_SECONDS * 1000);
        pendingDestroy.current = { block, price, admin, timer };
        setUndo({ kind: 'destroy', actionId: block.id, left: UNDO_SECONDS });
        onHover.current(lastHover.current);
    };
    /** true: the removal went through; false: refused (its block is back); undefined: nothing was waiting */
    const flushDestroy = async (): Promise<boolean | undefined> => {
        const p = pendingDestroy.current;
        if (!p) return;
        pendingDestroy.current = null;
        clearTimeout(p.timer);
        setUndo((u) => (u?.kind === 'destroy' && u.actionId === p.block.id ? null : u));
        return commit({ kind: 'destroy', block: p.block }, p.price, null, p.admin);
    };
    const flushRef = useRef(flushDestroy);
    flushRef.current = flushDestroy;
    // leaving or hiding the page sends a waiting removal at once
    useEffect(() => {
        const onHide = () => {
            if (document.visibilityState === 'hidden') void flushRef.current();
        };
        const onLeave = () => void flushRef.current();
        document.addEventListener('visibilitychange', onHide);
        window.addEventListener('pagehide', onLeave);
        return () => {
            document.removeEventListener('visibilitychange', onHide);
            window.removeEventListener('pagehide', onLeave);
            void flushRef.current();
        };
    }, []);

    /** D152: runs the server part of changes one after another, in the order they were made */
    const enqueue = <T,>(job: () => Promise<T>): Promise<T> => {
        const next = queue.current.then(job, job);
        queue.current = next.catch(() => {});
        return next;
    };

    /**
     * sends one change and applies the answer. D152: a build is shown at once (a block with a temporary id, its price taken off the balance)
     * and goes only if the server refuses it; a refused removal brings its block back
     */
    const commit = async (target: Target, price: number, tid: string | null, admin = live.current.adminOn): Promise<boolean> => {
        // read after the answer: a removal sent while the page closes still goes through when the map is already gone
        const syncNow = () => syncRef.current;
        if (target.kind === 'build' && !tid) return false;
        // Distinct wall decorations can share a cell. Each removal still has its own block ID.
        const actionKey = target.kind === 'build' ? `${target.x},${target.y},${target.z}` : `destroy:${target.block.id}`;
        if (inFlight.current.has(actionKey)) {
            // a removal that cannot be sent now must not stay hidden as if it were done
            if (target.kind === 'destroy') syncNow()?.unhide(target.block);
            return false;
        }
        inFlight.current.add(actionKey);
        const id = requestId();
        // D151: an admin change names the plain price (the server charges nothing for it)
        const rot = target.kind === 'build' && blockType(tid!)?.rotatable ? target.rot : 0;
        // D152: the build appears now; the server's answer replaces it with the stored block or takes it away
        let shown: SyncBlock | null = null;
        const debit = target.kind === 'build' && !admin ? price : 0;
        if (target.kind === 'build') {
            shown = { id: PENDING_BASE + ++pendingSeq.current, x: target.x, y: target.y, z: target.z, type: tid!, rot };
            syncNow()?.addPending(shown);
            if (soundRef.current) playBlockSound(placementSound(shown.type));
            unanswered.current++;
            if (debit) {
                if (!serverWallet.current && live.current.state) serverWallet.current = { ...live.current.state.wallet, balance: live.current.state.wallet.balance + owed.current };
                owed.current += debit;
                showBalance();
            }
            onHover.current(lastHover.current);
        }
        // once per build, whichever way its answer went (the balance shown follows the newest server wallet)
        let settled = false;
        // the temporary id (the shown block may take its real id in place, see confirmPending)
        const shownId = shown?.id ?? 0;
        const settle = () => {
            if (!shown || settled) return;
            settled = true;
            syncNow()?.dropPending(shownId);
            unanswered.current--;
            owed.current -= debit;
            if (debit) showBalance();
        };
        const send = (quotedPrice = price): Promise<WorldActionResult> =>
            target.kind === 'build'
                ? worldBuild({
                      requestId: id,
                      x: target.x,
                      y: target.y,
                      z: target.z,
                      type: tid!,
                      rot,
                      price: admin ? buildPrice(blockType(tid!)!) : price,
                      ...(admin ? { admin: true } : {}),
                  })
                : admin
                  ? worldDestroy({ requestId: id, blockId: target.block.id, x: target.block.x, y: target.block.y, z: target.block.z, price: blockType(target.block.type)?.cost ?? 1, admin: true })
                  : // a free removal (D148) still names the own price: the server takes it back for free, or charges that if the minute has passed
                    worldDestroy({ requestId: id, blockId: target.block.id, x: target.block.x, y: target.block.y, z: target.block.z, price: quotedPrice || destroyPrice(blockType(target.block.type)!, true) });
        return enqueue(async () => {
            const stamp = ++seq.current.sent;
            const balanceBefore = serverWallet.current?.balance;
            let attemptedPrice = price;
            try {
                const sendWithRetry = async (quotedPrice: number): Promise<WorldActionResult> => {
                    try {
                        return await send(quotedPrice);
                    } catch (e) {
                        // A lost answer can be replayed with the same request ID.
                        if (!(e instanceof ApiRequestError) || e.status !== 0) throw e;
                        await new Promise((ok) => setTimeout(ok, 1500));
                        return send(quotedPrice);
                    }
                };
                const res = await sendWithRetry(price).catch((e: unknown) => {
                    const revised = e instanceof ApiRequestError && e.code === 'PRICE_CHANGED'
                        ? (e.details as { price?: unknown } | null)?.price
                        : undefined;
                    // A fresh quote may be cheaper when an owned block arrived through the poll.
                    // A higher price needs a new click with that price visible.
                    if (target.kind === 'destroy' && !admin && typeof revised === 'number' && Number.isSafeInteger(revised) && revised > 0 && revised < price) {
                        attemptedPrice = revised;
                        return sendWithRetry(revised);
                    }
                    throw e;
                });
                // the block shown at once becomes the stored one in place (no second rebuild of the map)
                if (shown) syncNow()?.confirmPending(shownId, res.change);
                settle();
                const sync = syncNow();
                if (!sync) return true;
                sync.applyOwn(res.change);
                applyServer(stamp, res.wallet, res.figures);
                if (target.kind === 'build') {
                    const blockId = res.change[7];
                    ownBuilt.current.set(blockId, Date.now());
                    mine.current.add(blockId);
                    if (!res.replayed) {
                        // D152: one more build the Undo button can take back (the oldest of more than UNDO_BUILDS drops out)
                        const block: SyncBlock = { id: blockId, x: res.change[2], y: res.change[3], z: res.change[4], type: res.change[5], rot: res.change[6] };
                        undoable.current = [...undoable.current.filter((u) => u.block.id !== blockId), { block, at: Date.now() }].slice(-UNDO_BUILDS);
                        showBuildUndo();
                    }
                    // D151: after a person's very first block, a word about points and about other people's buildings (once)
                    if (!res.replayed && !admin && res.wallet.built === 1 && !store.get<boolean>(FIRST_KEY, false)) {
                        store.set(FIRST_KEY, true);
                        setFirstBlock(true);
                    }
                }
                if (target.kind === 'destroy') {
                    sync.forget(target.block.id);
                    ownBuilt.current.delete(target.block.id);
                    revisedRemovalPrices.current.delete(target.block.id);
                    dropUndoable(target.block.id);
                    // the refund as the server made it (the price once paid), not as this page guessed it (builds still unanswered left aside)
                    const refund = res.wallet.balance - (balanceBefore ?? res.wallet.balance);
                    if (!res.replayed && refund > 0) show({ key: 'world.freeRemoved', values: { points: fmt(refund) }, tone: 'info' });
                }
                if (target.kind === 'build') {
                    setRecent((list) => {
                        const next = [tid!, ...list.filter((x) => x !== tid)].slice(0, 8);
                        store.set(RECENT_KEY, next);
                        return next;
                    });
                }
                onHover.current(lastHover.current);
                return true;
            } catch (e) {
                settle();
                const sync = syncNow();
                if (!sync) return false;
                const code = e instanceof ApiRequestError ? e.code : 'NETWORK';
                const d = (e instanceof ApiRequestError ? e.details : null) as { balance?: number; retryAt?: string; price?: number } | null;
                if (target.kind === 'destroy') {
                    if (code === 'PRICE_CHANGED' && typeof d?.price === 'number' && Number.isSafeInteger(d.price) && d.price > 0)
                        revisedRemovalPrices.current.set(target.block.id, d.price);
                    sync.unhide(target.block);
                }
                onHover.current(lastHover.current);
                if (code === 'NOT_ENOUGH_POINTS')
                    show({
                        key: 'world.notEnough',
                        values: { price: fmt(attemptedPrice), balance: fmt(d?.balance ?? 0), missing: fmt(attemptedPrice - (d?.balance ?? 0)) },
                        tone: 'bad',
                        practice: true,
                    });
                else if (code === 'DESTROY_LIMIT')
                    show({
                        key: 'world.errors.DESTROY_LIMIT_AT',
                        values: {
                            time: d?.retryAt
                                ? new Date(d.retryAt).toLocaleString(currentLocale(), { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })
                                : '—',
                        },
                        tone: 'bad',
                    });
                else if (code === 'SIGN_IN_REQUIRED') show({ key: 'world.signIn', tone: 'info', login: true });
                else if (code === 'BLOCK_LOCKED') {
                    const lockInfo = e instanceof ApiRequestError ? (e.details as { progress?: UnlockProgress } | null) : null;
                    const known = lockInfo?.progress;
                    if (known) setState((s) => (s ? { ...s, progress: known } : s));
                    show(lockOf(tid, { progress: lockInfo?.progress ?? NO_PROGRESS }) ?? { key: 'world.errors.BLOCK_LOCKED', tone: 'bad' });
                }
                else show({ key: t(`world.errors.${code}`, { defaultValue: '' }) ? `world.errors.${code}` : 'world.errors.generic', tone: 'bad' });
                // the map was not what this page thought: catch up
                if (
                    ['CELL_OCCUPIED', 'STALE_TARGET', 'FOUNDATION_IN_USE', 'NO_ADJACENT_LAND', 'NO_FOUNDATION', 'NO_SUPPORT', 'FIRST_BLOCK_AT_CENTRE'].includes(
                        code,
                    )
                )
                    void sync.poll().catch(() => {});
                // D151: the price depends on whose blocks are around; a mismatch means this page missed something: learn the map again
                if (code === 'PRICE_CHANGED') void sync.poll().catch(() => {});
                if (code === 'PRICE_CHANGED' || code === 'NOT_ENOUGH_POINTS') {
                    const again = ++seq.current.sent;
                    void fetchWorldState()
                        .then((st) => applyServer(again, st.wallet, st.figures))
                        .catch(() => {});
                }
                return false;
            } finally {
                inFlight.current.delete(actionKey);
            }
        });
    };

    /** D152: the Undo button for the builds that can still be taken back (under a minute old), or none */
    const showBuildUndo = () => {
        const now = Date.now();
        undoable.current = undoable.current.filter((u) => now - u.at < WORLD.freeRemovalMs);
        const top = undoable.current[undoable.current.length - 1];
        // a removal waiting for its own seconds keeps the button
        if (pendingDestroy.current) return;
        setUndo(top ? { kind: 'build', actionId: top.block.id, left: BUILD_UNDO_SECONDS, count: undoable.current.length } : null);
    };
    const dropUndoable = (blockId: number) => {
        if (!undoable.current.some((u) => u.block.id === blockId)) return;
        undoable.current = undoable.current.filter((u) => u.block.id !== blockId);
        setUndo((u) => (u?.kind === 'build' ? (undoable.current.length ? { ...u, count: undoable.current.length } : null) : u));
    };

    const lastHover = useRef<Hover>(null);
    const shiftRef = useRef(false);
    const toDestroyRef = useRef<() => void>(() => {});
    const releaseRef = useRef<() => void>(() => {});
    const onHover = useRef<(h: Hover, at?: { x: number; y: number }) => void>(() => {});
    const onClick = useRef<(h: Hover, touch: boolean) => void>(() => {});
    const onView = useRef<() => void>(() => {});
    // D168: the shared monument being built, with its progress in a floating frame above it (refreshed every minute while open)
    const [monumentNow, setMonumentNow] = useState<CommunityStatus['active']>(null);
    /** the outline of the monuments' land, kept for an engine made later */
    const reservedRuns = useRef<CommunityLand['runs'] | null>(null);
    const monumentLabel = useRef<HTMLDivElement>(null);
    const placeMonument = useRef<() => void>(() => {});
    // other people building right now: their new blocks flash in the engine and their name floats over the newest one for a few seconds
    const activityLayer = useRef<HTMLDivElement>(null);
    const activity = useRef(new Map<string, { el: HTMLSpanElement; at: [number, number, number]; timer: ReturnType<typeof setTimeout> }>());
    const placeActivity = useRef<() => void>(() => {});
    placeActivity.current = () => {
        for (const a of activity.current.values()) {
            const p = engineRef.current?.screenOf(a.at[0], a.at[1] + 1.4, a.at[2]);
            a.el.style.display = p ? '' : 'none';
            if (p) a.el.style.transform = `translate(${Math.round(p.left)}px, ${Math.round(p.top)}px) translate(-50%, -100%)`;
        }
    };
    const showActivity = useRef<(c: WorldChanges) => void>(() => {});
    showActivity.current = (c) => {
        const engine = engineRef.current;
        const layer = activityLayer.current;
        // a burst too big for one answer reloads the map instead: nothing to point at
        if (!engine || !layer || !c.who || c.more) return;
        const byRevision = new Map(c.changes.map((ch) => [ch[0], ch]));
        for (const [revision, name] of c.who) {
            const ch = byRevision.get(revision);
            // only a block this page draws (its chunk is loaded) and that still stands
            if (!ch || !engine.has(ch[2], ch[3], ch[4])) continue;
            engine.flash({ x: ch[2], y: ch[3], z: ch[4] });
            if (!name) continue;
            const known = activity.current.get(name);
            if (known) clearTimeout(known.timer);
            const el = known?.el ?? document.createElement('span');
            if (!known) {
                el.className = 'world-activity-name';
                el.textContent = name;
                layer.appendChild(el);
            } else {
                // a new block of the same person: the label moves there and starts its life again
                el.style.animation = 'none';
                void el.offsetWidth;
                el.style.animation = '';
            }
            const timer = setTimeout(() => {
                el.remove();
                activity.current.delete(name);
            }, 7000);
            activity.current.set(name, { el, at: [ch[2], ch[3], ch[4]], timer });
        }
        placeActivity.current();
    };
    useEffect(
        () => () => {
            for (const a of activity.current.values()) clearTimeout(a.timer);
            activity.current.clear();
        },
        [],
    );
    placeMonument.current = () => {
        const el = monumentLabel.current;
        const at = monumentNow && engineRef.current?.screenOf(monumentNow.centre[0], WORLD.maxY + 4, monumentNow.centre[1]);
        if (!el) return;
        el.style.display = at ? '' : 'none';
        if (at) el.style.transform = `translate(${Math.round(at.left)}px, ${Math.round(at.top)}px) translate(-50%, -100%)`;
    };
    useEffect(() => {
        let off = false;
        void fetchCommunityLand()
            .then((r) => {
                if (off) return;
                reservedRuns.current = r.runs;
                engineRef.current?.setReserved(r.runs);
            })
            .catch(() => {});
        const read = () => void fetchCommunity().then((r) => !off && setMonumentNow(r.active)).catch(() => {});
        read();
        const timer = setInterval(() => document.visibilityState === 'visible' && read(), 60_000);
        return () => {
            off = true;
            clearInterval(timer);
        };
    }, []);
    useEffect(() => placeMonument.current(), [monumentNow]);
    onHover.current = (h, at) => {
        lastHover.current = h;
        if (at) {
            const rect = stage.current?.getBoundingClientRect();
            cursor.current = { x: at.x - (rect?.left ?? 0), y: at.y - (rect?.top ?? 0) };
            if (tagEl.current) placeTag(tagEl.current);
        } else if (!h) cursor.current = null;
        // looking around (no block chosen): the block under the cursor tells who built it and when
        // a hover re-run by the page (no pointer position, e.g. when the block's details arrive) keeps the tip where it is
        if (live.current.mode === 'build' && !live.current.typeId && h?.kind === 'block' && (at || cursor.current)) {
            if (at) {
                const rect = stage.current?.getBoundingClientRect();
                tipPos.current = { x: at.x - (rect?.left ?? 0), y: at.y - (rect?.top ?? 0) };
            }
            if (tipEl.current) placeTip(tipEl.current);
            setTipId((v) => (v === h.block.id ? v : h.block.id));
        } else setTipId((v) => (v === null ? v : null));
        if (pending) return;
        preview(targetOf(h));
        // looking around (no block chosen): the cell under the pointer is named by its coordinates, to find a place by number
        if (live.current.mode === 'build' && !live.current.typeId) {
            setHoverLine(
                h?.kind === 'block'
                    ? { key: 'world.hover.look', values: { name: t(`worldBlocks.${h.block.type}`), x: h.block.x, y: h.block.y, z: h.block.z }, bad: false }
                    : h?.kind === 'water'
                      ? { key: 'world.hover.lookWater', values: { x: h.x, z: h.z }, bad: false }
                      : null,
            );
        }
    };
    const placeTip = (el: HTMLElement) => {
        const { x, y } = tipPos.current;
        const wide = (stage.current?.clientWidth ?? 0) - x < 260;
        el.style.transform = `translate(${wide ? x - 250 : x + 16}px, ${y + 18}px)`;
    };
    onClick.current = (h, touch) => {
        // a tap with nothing chosen looks at the block (touch has no pointer to hover with)
        if (touch && live.current.mode === 'build' && !live.current.typeId) {
            setTipId(h?.kind === 'block' ? h.block.id : null);
            return;
        }
        const target = targetOf(h);
        if (!target) return;
        if (touch) {
            // a tap only chooses; the button below confirms (no accidental change while moving the view)
            setPending(target);
            preview(target);
            return;
        }
        void act(target);
    };

    // the block under the cursor: its author and time, asked for once per block after a short pause
    useEffect(() => {
        if (tipId === null || isPendingId(tipId) || infos[tipId] || asked.current.has(tipId)) return;
        const timer = setTimeout(() => {
            asked.current.add(tipId);
            fetchWorldBlock(tipId)
                .then((info) => setInfos((m) => ({ ...m, [tipId]: info })))
                .catch((e) => {
                    if (e instanceof ApiRequestError && e.status === 404) setInfos((m) => ({ ...m, [tipId]: 'gone' }));
                    else asked.current.delete(tipId);
                });
        }, 220);
        return () => clearTimeout(timer);
    }, [tipId, infos]);

    // the preview follows a change of tool, block or rotation
    useEffect(() => {
        if (pending) preview(pending);
        else onHover.current(lastHover.current);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mode, typeId, rot, state?.wallet.balance, infos, adminOn]);

    useEffect(() => {
        const engine = engineRef.current;
        if (!engine) return;
        // a browser drawing on the CPU (hardware acceleration off): simple graphics unless the person chose a look, and a word on why it is slow
        if (!softwareChecked.current) {
            softwareChecked.current = true;
            if (engine.softwareRendering) {
                show({ key: 'world.softwareRender', tone: 'info' });
                if (store.get<string | null>(QUALITY_KEY, null) === null && quality === 'beautiful') {
                    setQuality('simple');
                    return;
                }
            }
        }
        engine.setQuality(quality);
        engine.onSlow = () => {
            setQuality('simple');
            show({ key: 'world.slowSwitched', tone: 'info' });
        };
    }, [quality, state, show, setQuality]);

    useEffect(() => {
        engineRef.current?.setDragMode(dragRotate ? 'rotate' : 'pan');
        store.set(DRAG_KEY, dragRotate);
    }, [dragRotate, state]);

    // the undo button counts down and goes
    useEffect(() => {
        if (!undo) return;
        const timer = setTimeout(() => setUndo((u) => (u && u.actionId === undo.actionId ? (u.left > 1 ? { ...u, left: u.left - 1 } : null) : u)), 1000);
        return () => clearTimeout(timer);
    }, [undo]);
    const takeBack = async () => {
        const u = undo;
        const sync = syncRef.current;
        if (!u || !sync) return;
        setUndo(null);
        if (u.kind === 'destroy') {
            const p = pendingDestroy.current;
            if (!p || p.block.id !== u.actionId) return;
            pendingDestroy.current = null;
            clearTimeout(p.timer);
            sync.unhide(p.block);
            if (soundRef.current) playBlockSound(placementSound(p.block.type));
            onHover.current(lastHover.current);
            showBuildUndo();
            return;
        }
        // D152: the newest own build first; one still waiting for its answer is waited for (it is the newest)
        if (unanswered.current > 0) await queue.current;
        const entry = undoable.current.pop();
        if (!entry) return;
        if (Date.now() - entry.at >= WORLD.freeRemovalMs) {
            undoable.current = [];
            return show({ key: 'world.errors.UNDO_EXPIRED', tone: 'bad' });
        }
        // the next one is offered at once; this block goes now and comes back only if the server refuses
        showBuildUndo();
        sync.hide(entry.block.id);
        if (soundRef.current) playBlockSound('remove');
        onHover.current(lastHover.current);
        await enqueue(async () => {
            const stamp = ++seq.current.sent;
            try {
                const res = await worldUndo({ requestId: requestId(), actionId: entry.block.id });
                sync.forget(entry.block.id);
                sync.applyOwn(res.change);
                ownBuilt.current.delete(entry.block.id);
                applyServer(stamp, res.wallet, res.figures);
            } catch (e) {
                sync.unhide(entry.block);
                const code = e instanceof ApiRequestError ? e.code : 'NETWORK';
                show({ key: t(`world.errors.${code}`, { defaultValue: '' }) ? `world.errors.${code}` : 'world.errors.generic', tone: 'bad' });
            }
            onHover.current(lastHover.current);
        });
    };

    // D163: Ctrl+Z (Cmd+Z) presses the Undo button while it is shown
    const takeBackRef = useRef<() => boolean>(() => false);
    takeBackRef.current = () => {
        if (!undo) return false;
        void takeBack();
        return true;
    };

    // keys: R turns the block, B and X switch the tool, Escape drops a chosen cell, Ctrl+Z undoes
    useEffect(() => {
        // Shift changes the build target to the cell under the block: the preview follows it at once
        const onShift = (e: KeyboardEvent) => {
            if (e.key !== 'Shift' || shiftRef.current === (e.type === 'keydown')) return;
            shiftRef.current = e.type === 'keydown';
            onHover.current(lastHover.current);
        };
        window.addEventListener('keydown', onShift);
        window.addEventListener('keyup', onShift);
        const onKey = (e: KeyboardEvent) => {
            if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || (e.target instanceof HTMLElement && e.target.isContentEditable)) return;
            // by the key's place, so it works in any keyboard layout
            if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyZ') {
                if (takeBackRef.current()) e.preventDefault();
                return;
            }
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            const k = e.key.toLowerCase();
            if (k === 'r' && live.current.typeId && blockType(live.current.typeId)?.rotatable) setRot((v) => (v + 1) % 4);
            else if (k === 'b') setMode('build');
            else if (k === 'x') toDestroyRef.current();
            else if (k === 'escape') {
                // Esc lets go of everything: back to the looking cursor
                setPending(null);
                engineRef.current?.setGhost(null);
                releaseRef.current();
            } else return;
            e.preventDefault();
        };
        window.addEventListener('keydown', onKey);
        return () => {
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('keydown', onShift);
            window.removeEventListener('keyup', onShift);
        };
    }, []);

    // ---------- the palette ----------

    const name = useCallback((id: string) => t(`worldBlocks.${id}`), [t]);
    const shown = useMemo(() => {
        const q = search.trim().toLowerCase();
        return BLOCK_TYPES.filter(
            (b) =>
                b.sale !== false &&
                // a secret block shows only for its exact word (the TypeGuru Easter egg)
                (b.secret ? q === b.secret : q ? name(b.id).toLowerCase().includes(q) || b.id.includes(q) : category === 'all' || b.cat === category),
        );
    }, [search, category, name]);
    useEffect(() => {
        iconPriority.current = [
            ...(typeId ? [typeId] : []),
            ...(paletteOpen ? [...recent, ...shown.map((block) => block.id)] : []),
        ];
        wakeIcons.current();
    }, [typeId, paletteOpen, recent, shown]);
    const selected = typeId ? blockType(typeId) : undefined;
    const wallet = state?.wallet ?? EMPTY_WALLET;
    // the block cards change only with the list, the choice, the pictures or the balance: not on every move of the pointer over the map
    const chooseRef = useRef<(id: string) => void>(() => {});
    const balance = wallet.balance;
    const progress = state?.progress ?? NO_PROGRESS;
    const grid = useMemo(
        () => (
            <div className="world-grid" role="listbox" aria-label={t('world.blocksLabel')}>
                {shown.map((b, i) => (
                    <Fragment key={b.id}>
                        {/* D144: wall decor in two groups, for the facade and for a room */}
                        {b.place && !search && b.place !== shown[i - 1]?.place && (
                            <div className="world-subcat" role="presentation">
                                {t(`world.place.${b.place}`)}
                            </div>
                        )}
                        <button
                            type="button"
                            role="option"
                            aria-selected={b.id === typeId}
                            className={`world-card${b.id === typeId && mode === 'build' ? ' on' : ''}${isSpecial(b) && !adminOn && !isUnlocked(b, progress) ? ' locked' : ''}`}
                            onClick={() => chooseRef.current(b.id)}
                            data-testid={`block-${b.id}`}
                        >
                            {icons[b.id] ? <img src={icons[b.id]} alt="" /> : <span className="world-icon-empty" />}
                            <span className="world-card-name">{name(b.id)}</span>
                            {isSpecial(b) && !adminOn && !isUnlocked(b, progress) ? (
                                <span className="world-card-price world-card-lock">
                                    <i className="pi pi-lock" aria-hidden="true" /> {(({ key, values }) => t(key, values))(lockShort(b, fmt))}
                                </span>
                            ) : (
                                <span className={`world-card-price${balance < b.cost ? ' short' : ''}`}>{fmt(b.cost)}</span>
                            )}
                        </button>
                    </Fragment>
                ))}
                {shown.length === 0 && <p className="muted">{t('world.searchEmpty')}</p>}
            </div>
        ),
        [shown, search, typeId, mode, icons, name, balance, progress, adminOn, fmt, t],
    );
    const figures = state?.figures;

    // the first switch to destroying explains its price and limit once
    const toDestroy = () => {
        setMode('destroy');
        if (!store.get<boolean>(DESTROY_KEY, false)) setWarnDestroy(true);
    };
    toDestroyRef.current = toDestroy;
    /** back to looking around; the card keeps no focus ring (a key press would otherwise show it as if still chosen) */
    const release = () => {
        setTypeId(null);
        setMode('build');
        const el = document.activeElement;
        if (el instanceof HTMLElement && el.closest('.world-palette')) el.blur();
    };
    releaseRef.current = release;
    // a click on the chosen block lets go of it (back to looking around)
    chooseRef.current = (id: string) => choose(id);
    const choose = (id: string) => {
        if (id === live.current.typeId && live.current.mode === 'build') {
            release();
            return;
        }
        // D167: a locked piece is not taken in hand: the notice says what opens it. The progress may have grown in another tab since the
        // page opened: it is read again once (two rows) before saying no
        const lock = lockOf(id);
        if (lock) {
            void fetchWorldState()
                .then((fresh) => {
                    setState((s) => (s ? { ...s, progress: fresh.progress } : s));
                    const still = lockOf(id, fresh);
                    if (still) return show(still);
                    // the ref follows the state only on the next render: set it now, so the choice below sees the piece open
                    if (live.current.state) live.current.state = { ...live.current.state, progress: fresh.progress };
                    choose(id);
                })
                .catch(() => show(lock));
            return;
        }
        setTypeId(id);
        setMode('build');
        if (!blockType(id)?.rotatable) setRot(0);
    };

    const centre = () => engineRef.current?.setView({ x: 0, z: 0 });
    const coastCount = useRef(0);
    const coast = async () => {
        const engine = engineRef.current;
        const sync = syncRef.current;
        if (!engine || !sync) return;
        try {
            const s = await fetchWorldState(true);
            await goCoast(engine, sync, s, seedOf() + ++coastCount.current);
        } catch {
            show({ key: 'world.errors.NETWORK', tone: 'bad' });
        }
    };

    if (failed === 'webgl') {
        return (
            <section className="card world-fallback" data-testid="world-no-webgl">
                <h2>{t('world.title')}</h2>
                <p className="muted">{t('world.noWebgl')}</p>
                <p>
                    <button type="button" className="btn btn-primary" onClick={() => onNavigate('/')}>
                        {t('world.toPractice')}
                    </button>
                </p>
            </section>
        );
    }

    return (
        <section className="world" data-testid="world">
            <header className="world-bar">
                <h1 className="world-title">{t('world.title')}</h1>
                <dl className="world-figures" aria-label={t('world.figuresLabel')}>
                    {figures &&
                        (
                            [
                                ['land', 'pi-map'],
                                ['blocks', 'pi-blocks'],
                                ['typed', 'pi-keyboard'],
                                ['builders', 'pi-users'],
                            ] as const
                        ).map(([k, icon]) => (
                            <div key={k} title={t(`world.figureHint.${k}`)}>
                                <dt>
                                    <i className={`pi ${icon}`} aria-hidden="true" /> {t(`world.figure.${k}`)}
                                </dt>
                                <dd>{fmt(figures[k])}</dd>
                            </div>
                        ))}
                    {online !== null && (
                        <div title={t('world.figureHint.online')} data-testid="world-online">
                            <dt>
                                <span className="world-online-dot" aria-hidden="true" /> {t('world.figure.online')}
                            </dt>
                            <dd>{fmt(online)}</dd>
                        </div>
                    )}
                </dl>
                <div className="world-wallet">
                    <button
                        type="button"
                        className="btn world-points"
                        onClick={() => setDetails((v) => !v)}
                        aria-expanded={details}
                        title={t('world.detailsShow')}
                    >
                        <i className="pi pi-star-fill" aria-hidden="true" />
                        <span>{t('world.yourPoints')}</span>
                        <strong data-testid="world-balance">{fmt(wallet.balance)}</strong>
                    </button>
                    <button type="button" className="btn btn-primary" onClick={() => onNavigate('/')}>
                        <i className="pi pi-play-circle" aria-hidden="true" /> {t('world.practice')}
                    </button>
                </div>
                {details && (
                    <dl className="world-details">
                        {(
                            [
                                ['earned', 'pi-wallet'],
                                ['buildSpent', 'pi-hammer'],
                                ['destroySpent', 'pi-pickaxe'],
                                ['built', 'pi-plus-circle'],
                                ['destroyed', 'pi-minus-circle'],
                            ] as const
                        ).map(([k, icon]) => (
                            <div key={k}>
                                <dt>
                                    <i className={`pi ${icon}`} aria-hidden="true" /> {t(`world.detail.${k}`)}
                                </dt>
                                <dd>{fmt(wallet[k])}</dd>
                            </div>
                        ))}
                        {figures && (
                            <>
                                <div>
                                    <dt>
                                        <i className="pi pi-building" aria-hidden="true" /> {t('world.figure.builtTotal')}
                                    </dt>
                                    <dd>{fmt(figures.builtTotal)}</dd>
                                </div>
                                <div>
                                    <dt>
                                        <i className="pi pi-trash" aria-hidden="true" /> {t('world.figure.destroyedTotal')}
                                    </dt>
                                    <dd>{fmt(figures.destroyedTotal)}</dd>
                                </div>
                            </>
                        )}
                        {/* <p className="muted world-earn">{t("world.earnHint")}</p> */}
                    </dl>
                )}
            </header>

            <div className={`world-main${paletteOpen ? '' : ' world-main-wide'}`}>
                <aside className="world-palette" aria-label={t('world.paletteLabel')}>
                    <div className="world-modes" role="radiogroup" aria-label={t('world.modeLabel')}>
                        <button
                            type="button"
                            role="radio"
                            aria-checked={mode === 'build'}
                            className={`world-mode${mode === 'build' ? ' on' : ''}`}
                            onClick={() => setMode('build')}
                        >
                            <i className="pi pi-hammer" aria-hidden="true" /> {t('world.build')}
                        </button>
                        <button
                            type="button"
                            role="radio"
                            aria-checked={mode === 'destroy'}
                            className={`world-mode world-mode-destroy${mode === 'destroy' ? ' on' : ''}`}
                            onClick={toDestroy}
                        >
                            <i className="pi pi-pickaxe" aria-hidden="true" /> {t('world.destroy')}
                        </button>
                        <button
                            type="button"
                            className="world-collapse"
                            onClick={() => setPaletteOpen((v) => !v)}
                            aria-expanded={paletteOpen}
                            aria-label={t('world.togglePalette')}
                        >
                            <i className={`pi ${paletteOpen ? 'pi-chevron-up' : 'pi-chevron-down'}`} aria-hidden="true" />
                        </button>
                    </div>
                    {paletteOpen && (
                        <>
                            <input
                                className="world-search"
                                type="search"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder={t('world.search')}
                                aria-label={t('world.search')}
                            />
                            <div className="world-cats">
                                {(['all', ...BLOCK_CATEGORIES] as const).map((c) => (
                                    <button
                                        key={c}
                                        type="button"
                                        className={`world-cat${category === c && !search ? ' on' : ''}`}
                                        onClick={() => {
                                            setCategory(c);
                                            setSearch('');
                                        }}
                                    >
                                        <i className={`pi ${CATEGORY_ICONS[c]}`} aria-hidden="true" /> {t(`world.cat.${c}`)}
                                    </button>
                                ))}
                            </div>
                            {recent.length > 0 && !search && (
                                <div className="world-recent" aria-label={t('world.recent')}>
                                    {recent.map((id) => (
                                        <button
                                            key={id}
                                            type="button"
                                            className={`world-chip${id === typeId && mode === 'build' ? ' on' : ''}`}
                                            onClick={() => choose(id)}
                                            title={name(id)}
                                        >
                                            {icons[id] ? <img src={icons[id]} alt="" /> : <span className="world-icon-empty" />}
                                        </button>
                                    ))}
                                </div>
                            )}
                            {grid}
                        </>
                    )}
                </aside>

                <div className="world-stage" ref={stage}>
                    <div className="world-activity" ref={activityLayer} aria-hidden="true" />
                    {monumentNow && (
                        <div className="world-monument" ref={monumentLabel} aria-hidden="true">
                            <span className="world-monument-name">{t('community.title')}</span>
                            <span className="world-monument-bar">
                                <span style={{ width: `${Math.min(100, (monumentNow.placed / monumentNow.total) * 100)}%` }} />
                            </span>
                            <span className="world-monument-pct">{((monumentNow.placed / monumentNow.total) * 100).toFixed(2)}%</span>
                        </div>
                    )}
                    <div
                        ref={host}
                        className={`world-view${mode === 'destroy' ? ' destroying' : mode === 'build' && !typeId ? ' looking' : ''}`}
                        role="application"
                        aria-label={t('world.viewLabel')}
                    />
                    {ideasOpen && engineRef.current && <div className="world-ideas-backdrop" aria-hidden="true" onClick={() => setIdeasOpen(false)} />}
                    {mapOpen && state && engineRef.current && <WorldMiniMap engine={engineRef.current} subscribe={subscribeMap} onClose={() => setMapOpen(false)} />}
                    {tipId !== null && (
                        <div
                            className="world-tip"
                            role="status"
                            ref={(el) => {
                                tipEl.current = el;
                                if (el) placeTip(el);
                            }}
                        >
                            {(() => {
                                const info = infos[tipId];
                                if (info === 'gone') return <span className="muted">{t('world.info.gone')}</span>;
                                if (!info) return <span className="muted">{t('common.loading')}</span>;
                                return (
                                    <>
                                        <strong>{t(`worldBlocks.${info.type}`)}</strong>
                                        <span>
                                            {info.admin
                                                ? t('world.info.admin')
                                                : info.community
                                                ? info.creatorName
                                                    ? t('world.info.communityBy', { name: info.creatorName })
                                                    : t('world.info.communityGuest')
                                                : info.creatorName
                                                ? t('world.info.by', { name: info.creatorName })
                                                : info.island
                                                  ? t('world.info.island')
                                                  : t('world.info.unknown')}
                                        </span>
                                        {!info.island && (
                                            <span className="muted">
                                                {new Date(info.createdAt).toLocaleString(currentLocale(), { dateStyle: 'medium', timeStyle: 'short' })}
                                            </span>
                                        )}
                                    </>
                                );
                            })()}
                        </div>
                    )}
                    {priceTag && (
                        <div
                            className={`world-price-tag${priceTag.bad ? ' bad' : ''}`}
                            aria-hidden="true"
                            ref={(el) => {
                                tagEl.current = el;
                                if (el) placeTag(el);
                            }}
                        >
                            <i className="pi pi-star-fill" /> {priceTag.text}
                        </div>
                    )}
                    {DEBUG_PANEL && <pre className="world-debug" ref={debugEl} />}
                    {loading && !failed && (
                        <div className="world-overlay world-loading" role="status" aria-live="polite">
                            <span>
                                {loading.step === 'connect'
                                    ? t('world.loadingSteps.connect')
                                    : loading.step === 'map'
                                      ? t('world.loadingSteps.map')
                                      : t('world.loadingSteps.draw')}
                            </span>
                            <span className="world-loading-bar" aria-hidden="true">
                                <span style={{ width: `${Math.round(loading.share * 100)}%` }} />
                            </span>
                        </div>
                    )}
                    {failed === 'load' && <div className="world-overlay">{t('world.errors.NETWORK')}</div>}
                    {state && state.figures.land === 0 && <div className="world-empty">{t('world.empty')}</div>}
                    {state && !state.signedIn && (
                        <div className="world-guest">
                            <span>{t('world.guest', { points: fmt(wallet.balance) })}</span>
                            <button type="button" className="btn btn-primary" onClick={() => onNavigate('/login')}>
                                {t('common.logIn')}
                            </button>
                        </div>
                    )}
                    {state?.blocked && (
                        <div className="world-guest world-banned" role="status">
                            <i className="pi pi-ban" aria-hidden="true" /> <span>{t('world.banned')}</span>
                        </div>
                    )}
                    <div className="world-tools">
                        {state?.admin && (
                            <>
                                <button
                                    type="button"
                                    className={`btn world-toggle${adminMode ? ' on' : ''}`}
                                    aria-pressed={adminMode}
                                    onClick={() => setAdminMode(!adminMode)}
                                    title={t('world.adminModeHint')}
                                >
                                    <i className="pi pi-shield" aria-hidden="true" /> <span className="world-tool-label">{t('world.adminMode')}</span>
                                </button>
                                <button type="button" className="btn" onClick={() => setAdminOpen((v) => !v)} aria-expanded={adminOpen} title={t('world.admin.title')}>
                                    <i className="pi pi-ban" aria-hidden="true" /> <span className="world-tool-label">{t('world.admin.open')}</span>
                                </button>
                            </>
                        )}
                        <button
                            type="button"
                            className={`btn world-toggle${dragRotate ? ' on' : ''}`}
                            aria-pressed={dragRotate}
                            onClick={() => setDragRotate((v) => !v)}
                            title={t(dragRotate ? 'world.dragRotateHint' : 'world.dragPanHint')}
                        >
                            <i className={`pi ${dragRotate ? 'pi-sync' : 'pi-arrows-alt'}`} aria-hidden="true" />{' '}
                            <span className="world-tool-label">{t(dragRotate ? 'world.dragRotate' : 'world.dragPan')}</span>
                        </button>
                        {mode === 'build' && selected?.rotatable && (
                            <button type="button" className="btn" onClick={() => setRot((v) => (v + 1) % 4)} title={t('world.rotateHint')}>
                                <i className="pi pi-replay" aria-hidden="true" /> <span className="world-tool-label">{t('world.rotate')}</span>
                            </button>
                        )}
                        {/* D145: the button names the look a click switches to */}
                        <button
                            type="button"
                            className="btn"
                            onClick={() => setQuality(quality === 'beautiful' ? 'simple' : 'beautiful')}
                            title={t(quality === 'beautiful' ? 'world.qualitySimpleHint' : 'world.qualityBeautifulHint')}
                        >
                            <i className={`pi ${quality === 'beautiful' ? 'pi-image' : 'pi-sparkles'}`} aria-hidden="true" />{' '}
                            <span className="world-tool-label">{t(quality === 'beautiful' ? 'world.qualitySimple' : 'world.qualityBeautiful')}</span>
                        </button>
                        <button type="button" className="btn" onClick={centre} title={t('world.centre')}>
                            <i className="pi pi-compass" aria-hidden="true" /> <span className="world-tool-label">{t('world.centre')}</span>
                        </button>
                        <button type="button" className="btn" onClick={() => void coast()} title={t('world.coast')}>
                            <i className="pi pi-ocean" aria-hidden="true" /> <span className="world-tool-label">{t('world.coast')}</span>
                        </button>
                        <button type="button" className="btn" onClick={() => setIdeasOpen((v) => !v)} aria-expanded={ideasOpen} title={t('world.ideas.title')}>
                            <i className="pi pi-lightbulb" aria-hidden="true" /> <span className="world-tool-label">{t('world.ideas.button')}</span>
                        </button>
                        <button type="button" className="btn" onClick={() => setMapOpen(!mapOpen)} aria-pressed={mapOpen} title={t(mapOpen ? 'world.map.hide' : 'world.map.show')}>
                            <i className="pi pi-map" aria-hidden="true" /> <span className="world-tool-label">{t(mapOpen ? 'world.map.hide' : 'world.map.show')}</span>
                        </button>
                        <button type="button" className="btn" onClick={toggleSound} aria-pressed={soundOn} title={t('world.sound')} aria-label={t('world.sound')}>
                            <i className={soundOn ? 'pi pi-volume-up' : 'pi pi-volume-off'} aria-hidden="true" />
                        </button>
                        <button type="button" className="btn" onClick={() => setReportOpen((v) => !v)} aria-expanded={reportOpen} title={t('world.report.hint')} aria-label={t('world.report.open')}>
                            <i className="pi pi-exclamation-triangle" aria-hidden="true" />
                        </button>
                        <button type="button" className="btn" onClick={() => setHelp((v) => !v)} aria-expanded={help} title={t('world.help')}>
                            <i className="pi pi-question-circle" aria-hidden="true" /> <span className="world-tool-label">{t('world.help')}</span>
                        </button>
                    </div>
                    {help && (
                        <div className="world-help" role="note">
                            <ul>
                                {(touch ? HELP_TOUCH : HELP_MOUSE).map(([k, icon]) => (
                                    <li key={k}>
                                        <i className={`pi ${icon}`} aria-hidden="true" />
                                        <span>{t(`world.helpText.${k}`)}</span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                    {warnDestroy && (
                        <div className="world-warn" role="alertdialog" aria-label={t('world.destroyWarnTitle')}>
                            <strong>{t('world.destroyWarnTitle')}</strong>
                            <p>{t('world.destroyWarnText', { limit: state?.foreignDestroyLimit ?? 30 })}</p>
                            <div>
                                <button
                                    type="button"
                                    className="btn btn-danger"
                                    onClick={() => {
                                        store.set(DESTROY_KEY, true);
                                        setWarnDestroy(false);
                                    }}
                                >
                                    {t('world.gotIt')}
                                </button>
                                <button
                                    type="button"
                                    className="btn"
                                    onClick={() => {
                                        setWarnDestroy(false);
                                        setMode('build');
                                    }}
                                >
                                    {t('common.cancel')}
                                </button>
                            </div>
                        </div>
                    )}
                    {adminOpen && state?.admin && <WorldAdmin onClose={() => setAdminOpen(false)} />}
                    {reportOpen && <WorldReport collect={collectReport} onClose={() => setReportOpen(false)} />}
                    {ideasOpen && engineRef.current && <WorldIdeas engine={engineRef.current} onClose={() => setIdeasOpen(false)} />}
                    {firstBlock && (
                        <div className="world-warn world-first" role="alertdialog" aria-label={t('world.firstBlock.title')}>
                            <strong>{t('world.firstBlock.title')}</strong>
                            <p>{t('world.firstBlock.points')}</p>
                            <p>{t('world.firstBlock.respect')}</p>
                            <div>
                                <button type="button" className="btn btn-primary" onClick={() => setFirstBlock(false)}>
                                    {t('world.gotIt')}
                                </button>
                            </div>
                        </div>
                    )}
                    {undo && (
                        <div className="world-undo" role="status">
                            <button type="button" className="btn" onClick={() => void takeBack()} title="Ctrl+Z">
                                <i className="pi pi-undo" aria-hidden="true" />{' '}
                                {undo.kind === 'destroy'
                                    ? t('world.undoDestroy', { seconds: undo.left })
                                    : (undo.count ?? 1) > 1
                                      ? t('world.undoMany', { seconds: undo.left, count: undo.count })
                                      : t('world.undo', { seconds: undo.left })}
                            </button>
                        </div>
                    )}
                    {notice && (
                        <div className={`world-notice ${notice.tone}`} role="status" aria-live="polite">
                            <span>{t(notice.key, notice.values ?? {})}</span>
                            {notice.practice && (
                                <button type="button" className="btn btn-primary" onClick={() => onNavigate('/')}>
                                    {t('world.practice')}
                                </button>
                            )}
                            {notice.login && (
                                <button type="button" className="btn btn-primary" onClick={() => onNavigate('/login')}>
                                    {t('common.logIn')}
                                </button>
                            )}
                            <button type="button" className="world-notice-close" onClick={() => show(null)} aria-label={t('world.close')}>
                                ×
                            </button>
                        </div>
                    )}
                </div>
            </div>

            <footer className="world-status">
                <span className="world-selected">
                    {mode === 'build' && typeId && selected ? (
                        <>
                            {icons[typeId] && <img src={icons[typeId]} alt="" />}
                            <strong>{name(typeId)}</strong> · {t('world.priceBuild', { price: fmt(buildPrice(selected)) })} ·{' '}
                            {t('world.priceDestroy', { own: fmt(destroyPrice(selected, true)), price: fmt(destroyPrice(selected)) })}
                            {selected.rotatable && <> · {t('world.rotation', { deg: rot * 90 })}</>}
                        </>
                    ) : mode === 'build' ? (
                        <strong>{t('world.lookingAround')}</strong>
                    ) : (
                        <strong className="world-destroy-label">{t('world.destroyMode')}</strong>
                    )}
                </span>
                {pending ? (
                    <span className="world-confirm">
                        <button
                            type="button"
                            className={`btn ${pending.kind === 'destroy' ? 'btn-danger' : 'btn-primary'}`}
                            onClick={() => {
                                const p = pending;
                                setPending(null);
                                void act(p);
                            }}
                        >
                            {t(pending.kind === 'destroy' ? 'world.confirmDestroy' : 'world.confirmBuild')}
                        </button>
                        <button
                            type="button"
                            className="btn"
                            onClick={() => {
                                setPending(null);
                                engineRef.current?.setGhost(null);
                            }}
                        >
                            {t('common.cancel')}
                        </button>
                    </span>
                ) : (
                    <span className={`world-hover${hoverLine?.bad ? ' bad' : ''}`}>
                        {hoverLine
                            ? t(hoverLine.key, hoverLine.values ?? {}) + (hoverLine.at ? ` · ${hoverLine.at.join(', ')}` : '')
                            : t(mode === 'build' ? (typeId ? 'world.hintBuild' : 'world.hintLook') : 'world.hintDestroy', {
                                  drag: t(dragRotate ? 'world.dragTurns' : 'world.dragMoves'),
                              })}
                    </span>
                )}
            </footer>
        </section>
    );
}

/** D151: moves the camera to a builder's newest block (its chunks first, so the view does not open on an empty sea) */
async function goHome(engine: WorldEngine, sync: WorldSync, [x, z]: [number, number]): Promise<void> {
    const cx = Math.floor(x / WORLD.chunk);
    const cz = Math.floor(z / WORLD.chunk);
    const around: Array<[number, number]> = [];
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) around.push([cx + dx, cz + dz]);
    await sync.ensure(around, [cx, cz]).catch(() => {});
    engine.setView({ x, z, zoom: 1.4 });
}

/** moves the camera to a real coast: the less built side of the centre, a shore cell of a loaded chunk, with water in view */
async function goCoast(engine: WorldEngine, sync: WorldSync, s: WorldState, seed: number): Promise<void> {
    const pick = pickCoastChunk(
        (s.landChunks ?? []).map(([cx, cz, land]) => ({ cx, cz, land })),
        seed,
    );
    if (!pick) {
        engine.setView({ x: 0, z: 0, zoom: 1.4 });
        return;
    }
    const around: Array<[number, number]> = [];
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) around.push([pick.cx + dx, pick.cz + dz]);
    await sync.ensure(around, [pick.cx, pick.cz]);
    const shore = findShore(engine, pick.cx, pick.cz, pick.dir);
    const x = shore ? shore.x + pick.dir[0] * 5 : pick.cx * WORLD.chunk + 8;
    const z = shore ? shore.z + pick.dir[1] * 5 : pick.cz * WORLD.chunk + 8;
    engine.setView({ x, z, zoom: 1.2 });
}
